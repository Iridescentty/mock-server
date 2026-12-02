import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import { gzipSync } from "node:zlib";
import WebSocket, { WebSocketServer } from "ws";
import { Store } from "../dist/db/state.js";
import { previewLimit } from "../dist/capture/logs.js";
import { decodeFrame, encodeFrame, readDictionary } from "../dist/ndb-codec/frame.js";
import { encodeTable } from "../dist/ndb-codec/table.js";
import { fixture, listen } from "./support.ts";

test("streaming proxy retains first 256KB decompressed text preview for oversized plain and gzip payloads", async (t) => {
  const { api, http: gateway } = await fixture(t);
  const largeItems = Array.from({ length: 6000 }, (_, i) => ({
    code: String(600000 + i).padStart(6, "0") + ".SH",
    name: "测试证券标的_" + i,
    last: "123.45",
  }));
  const rawJson = JSON.stringify({ code: 0, message: "SUCCESS", result: largeItems });
  assert.ok(Buffer.byteLength(rawJson) > previewLimit + 40_000);
  const gzipped = gzipSync(rawJson);

  const upstream =
    "http://" +
    (await listen(
      t,
      http.createServer((req, res) => {
        if (req.url === "/large-gzip") {
          res.writeHead(200, {
            "content-type": "application/json; charset=utf-8",
            "content-encoding": "gzip",
          });
          res.end(gzipped);
          return;
        }
        res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
        res.end(rawJson);
      }),
    ));

  await api("system-config", "PUT", { httpUpstreamUrl: upstream });

  const plainRes = await fetch(gateway + "/large-plain");
  assert.equal((await plainRes.text()).length, rawJson.length);

  const gzipRes = await fetch(gateway + "/large-gzip");
  assert.equal((await gzipRes.text()).length, rawJson.length);

  const logs = await api("capture/logs");
  const plainLog = logs.find((l: any) => l.target === "GET /large-plain");
  const gzipLog = logs.find((l: any) => l.target === "GET /large-gzip");
  assert.ok(plainLog, "plain log recorded");
  assert.ok(gzipLog, "gzip log recorded");
  assert.ok(plainLog.preview.length > 0 && Buffer.byteLength(plainLog.preview) <= previewLimit);
  assert.ok(gzipLog.preview.length > 0 && Buffer.byteLength(gzipLog.preview) <= previewLimit);
  assert.ok(plainLog.preview.startsWith('{"code":0,"message":"SUCCESS"'));
  assert.ok(gzipLog.preview.startsWith('{"code":0,"message":"SUCCESS"'));
});

test("live recording rejects self-loop upstream ports while internal debug trial remains functional", async (t) => {
  const { api, http: gateway, admin, ports } = await fixture(t);
  await api("http-endpoints", "POST", {
    name: "本地接口",
    method: "GET",
    path: "/quote/self",
    data: { ok: true },
  });
  await api("ndb-endpoints", "POST", {
    name: "本地表",
    mode: "SQL",
    target: "md.self",
    data: { fields: [{ name: "Code", type: "t" }], rows: [{ Code: "600519.SH" }] },
  });

  for (const loopUrl of [gateway, admin]) {
    await api("system-config", "PUT", { httpUpstreamUrl: loopUrl });
    await assert.rejects(api("record/http", "POST", { path: "/quote/self" }), /循环|自环|本机|508/);
  }
  await api("system-config", "PUT", { ndbUpstreamUrl: "ws://127.0.0.1:" + ports.ndb });
  await assert.rejects(
    api("record/ndb", "POST", { sql: "select * from md.self" }),
    /循环|自环|本机|508/,
  );

  const debugHttp = await api("debug/http", "POST", { path: "/quote/self" });
  assert.equal(debugHttp.status, 200);
  const debugNdb = await api("debug/ndb", "POST", { sql: "select * from md.self" });
  assert.equal(debugNdb.table.data[0][0], "600519.SH");
});

test("dotted query and header keys match flat parameters while body keys traverse dot paths", async (t) => {
  const { api, http: gateway } = await fixture(t);
  const created = await api("http-endpoints", "POST", {
    name: "点号参数校验",
    method: "POST",
    path: "/quote/dotted",
    validateRequired: true,
    params: [
      { name: "quote.code", source: "query", type: "string", required: true },
      { name: "X-Client.Ver", source: "header", type: "string", required: true },
      { name: "filter.market", source: "body", type: "string", required: true },
    ],
    data: { matched: "default" },
  });
  await api("http-endpoints/" + created.id, "PUT", {
    scenes: [
      ...created.scenes,
      { id: "gray", name: "灰度场景", type: "CUSTOM_DATA", data: { matched: "gray" } },
    ],
    conditionRules: [
      {
        enabled: true,
        sceneId: "gray",
        conditions: [
          { source: "query", key: "quote.code", operator: "eq", value: "600519.SH" },
          { source: "header", key: "x-client.ver", operator: "eq", value: "2.0" },
          { source: "body", key: "filter.market", operator: "eq", value: "SH" },
        ],
      },
    ],
  });

  const res = await fetch(gateway + "/quote/dotted?quote.code=600519.SH", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "X-Client.Ver": "2.0",
    },
    body: JSON.stringify({ filter: { market: "SH" } }),
  });
  assert.equal(res.status, 200);
  assert.deepEqual((await res.json()).result, { matched: "gray" });
});

test("legacy requestMode 0 NDB sessions serialize upstream cancel packets with escaped sql string", async (t) => {
  const { api, ports } = await fixture(t);
  const server = http.createServer();
  const stub = new WebSocketServer({ server });
  const host = await listen(t, server);
  const upstreamFrames: any[] = [];
  const sample = {
    fields: [{ name: "Code", type: "t" }],
    rows: [{ Code: "UPSTREAM" }],
  };

  stub.on("connection", (ws) => {
    ws.on("message", (raw) => {
      const p = decodeFrame(Buffer.isBuffer(raw) ? raw : Buffer.from(raw as ArrayBuffer));
      if (p.type === "login") {
        ws.send(JSON.stringify({ type: "login", status: "1", requestMode: 0, gid: p.gid }));
        return;
      }
      upstreamFrames.push(p);
      if (typeof p.sql === "string") {
        const items = JSON.parse(p.sql.replace(/\\\\/g, "\\").replaceAll("__2__", '"'));
        const queries = items.filter((x: any) => x.type !== "cancel");
        if (queries.length) {
          ws.send(
            JSON.stringify({
              type: "queryResult",
              gid: p.gid,
              result: queries.map((x: any) => ({ gid: x.gid, table: encodeTable(sample) })),
            }),
          );
        }
      }
    });
  });
  t.after(() => {
    for (const ws of stub.clients) ws.terminate();
    stub.close();
  });

  await api("system-config", "PUT", { ndbUpstreamUrl: "ws://" + host });
  await api("ndb-endpoints", "POST", {
    name: "本地覆盖",
    mode: "SQL",
    target: "md.local",
    data: { fields: [{ name: "Code", type: "t" }], rows: [{ Code: "LOCAL" }] },
  });

  const ws = new WebSocket("ws://127.0.0.1:" + ports.ndb, "ncloud");
  t.after(() => ws.terminate());
  await once(ws, "open");
  const gid = { fm: "w", pg: "p", idx: "1" };
  const slot = { name: "q", id: 1, idx: 0 };

  const ask = async (payload: unknown, dict?: any) => {
    const next = once(ws, "message", { signal: AbortSignal.timeout(2000) });
    ws.send(encodeFrame(payload, dict, true));
    return decodeFrame((await next)[0] as Buffer, dict);
  };

  const loginRes = await ask({ type: "login", gid });
  const dict = readDictionary(loginRes);
  const esc = (items: unknown[]) =>
    JSON.stringify(items).replaceAll('"', "__2__").replaceAll("\\", "\\\\");

  const r1 = await ask({ gid, sql: esc([{ gid: slot, type: "query", sql: "select * from md.remote" }]) }, dict);
  assert.equal(r1.result[0].table.data[0][0], "UPSTREAM");

  const r2 = await ask({ gid, sql: esc([{ gid: slot, type: "query", sql: "select * from md.local" }]) }, dict);
  assert.equal(r2.result[0].table.data[0][0], "LOCAL");

  const cancelFrame = upstreamFrames.find((f) => typeof f.sql === "string" && f.sql.includes("cancel"));
  assert.ok(cancelFrame, "upstream cancel serialized as escaped sql string");
  assert.ok(upstreamFrames.every((f) => typeof f.sql === "string"));
});

test("initial store defaults respect upstream and Eolink environment variables", async (t) => {
  const { dir } = await fixture(t);
  const prevEnv = {
    HTTP_UPSTREAM_URL: process.env.HTTP_UPSTREAM_URL,
    NDB_UPSTREAM_URL: process.env.NDB_UPSTREAM_URL,
    EOLINK_URL: process.env.EOLINK_URL,
  };
  process.env.HTTP_UPSTREAM_URL = "https://custom-http.internal:8443";
  process.env.NDB_UPSTREAM_URL = "wss://custom-ndb.internal:9443";
  process.env.EOLINK_URL = "http://custom-eolink.internal:8080";
  const envStore = new Store(dir + "/env-defaults.sqlite");
  try {
    assert.equal(envStore.state.config.httpUpstreamUrl, "https://custom-http.internal:8443");
    assert.equal(envStore.state.config.ndbUpstreamUrl, "wss://custom-ndb.internal:9443");
    assert.equal(envStore.state.config.eolinkUrl, "http://custom-eolink.internal:8080");
  } finally {
    envStore.db.close();
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test("multi-scene endpoint creation aligns all custom data scenes and share-data includes custom envelopes", async (t) => {
  const { api } = await fixture(t);
  const customEnv = await api("envelopes", "POST", {
    name: "网关自定义包壳",
    mode: "MOUNT_PATH",
    mountPath: "payload.items",
    skeleton: { status: "OK", payload: {} },
  });
  const created = await api("http-endpoints", "POST", {
    name: "多场景初始对齐",
    method: "GET",
    path: "/quote/multi-init",
    envelopeId: customEnv.id,
    schema: {
      key: "",
      type: "List<Object>",
      children: [
        { key: "code", type: "String" },
        { key: "price", type: "Number" },
      ],
    },
    scenes: [
      { id: "s1", name: "默认正常回包", isDefault: true, type: "CUSTOM_DATA", data: [{ code: "600519.SH", price: 1672 }] },
      { id: "s2", name: "备用数据场景", type: "CUSTOM_DATA", data: [{ code: "000001.SZ" }] },
    ],
    activeSceneId: "s1",
  });
  assert.deepEqual(created.scenes[1].data, [{ code: "000001.SZ", price: 0 }]);

  const share = await api("docs/share-data");
  assert.ok(Array.isArray(share.envelopes) && share.envelopes.some((x: any) => x.id === customEnv.id));
  assert.ok(Array.isArray(share.errorTemplates) && share.errorTemplates.length > 0);
});

test("admin and gateway reject unknown envelope parse-json, prototype pollution and traversal paths", async (t) => {
  const { api, admin, http: gateway } = await fixture(t);
  await assert.rejects(
    api("http-endpoints/parse-json", "POST", { envelopeId: "non-existent", value: {} }),
    /包壳不存在/,
  );
  await assert.rejects(
    api("envelopes", "POST", {
      name: "污染包壳",
      mode: "MOUNT_PATH",
      mountPath: "__proto__.polluted",
      skeleton: {},
    }),
  );
  await assert.rejects(
    api("ndb-endpoints", "POST", {
      name: "非法子表名",
      mode: "OPENAPI",
      target: "BadMulti",
      tableMode: "MULTI",
      data: { tables: { info: { fields: [{ name: "Code", type: "t" }], rows: [] } } },
    }),
    /冲突/,
  );

  const traversal = await fetch(admin + "/..%2f..%2fpackage.json");
  assert.equal(traversal.status, 400);

  const badEncoding = await fetch(gateway + "/quote/%E0%A4%A");
  assert.equal(badEncoding.status, 400);
});
