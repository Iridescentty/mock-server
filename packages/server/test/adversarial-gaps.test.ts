import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { EventEmitter, once } from "node:events";
import { deflateSync, inflateSync, gunzipSync, gzipSync } from "node:zlib";
import WebSocket, { WebSocketServer } from "ws";
import { Store } from "../dist/db/state.js";
import { Captures, previewLimit } from "../dist/capture/logs.js";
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

test("NDB resend packets forward full query items upstream in both pure proxy and mixed frames", async (t) => {
  const { api, ports } = await fixture(t);
  const server = http.createServer();
  const stub = new WebSocketServer({ server });
  const host = await listen(t, server);
  const received: any[] = [];
  const sample = {
    fields: [{ name: "Code", type: "t" }],
    rows: [{ Code: "600519.SH" }],
  };

  stub.on("connection", (ws) => {
    ws.on("message", (raw) => {
      const p = decodeFrame(Buffer.isBuffer(raw) ? raw : Buffer.from(raw as ArrayBuffer));
      if (p.type === "login") {
        ws.send(JSON.stringify({ type: "login", status: "1", requestMode: 1, gid: p.gid }));
        return;
      }
      received.push(p);
      if (Array.isArray(p.req)) {
        ws.send(
          JSON.stringify({
            type: "queryResult",
            gid: p.gid,
            result: p.req.map((x: any) => ({ gid: x.gid, table: encodeTable(sample) })),
          }),
        );
      }
    });
  });
  t.after(() => {
    for (const ws of stub.clients) ws.terminate();
    stub.close();
  });

  await api("system-config", "PUT", { ndbUpstreamUrl: "ws://" + host });
  await api("ndb-endpoints", "POST", {
    name: "本地混跑",
    mode: "OPENAPI",
    target: "LocalFn",
    data: sample,
  });

  const ws = new WebSocket("ws://127.0.0.1:" + ports.ndb, "ncloud");
  t.after(() => ws.terminate());
  await once(ws, "open");
  const gid = { fm: "f", pg: "p", idx: "1" };
  const s0 = { name: "q0", id: 1, idx: 0 };
  const s1 = { name: "q1", id: 1, idx: 1 };

  const ask = async (payload: unknown, dict?: any) => {
    const next = once(ws, "message", { signal: AbortSignal.timeout(2000) });
    ws.send(encodeFrame(payload, dict, true));
    return decodeFrame((await next)[0] as Buffer, dict);
  };

  const loginRes = await ask({ type: "login", gid });
  const dict = readDictionary(loginRes);

  const fullQuery = { gid: s0, type: "select", table: "md.remote", field: ["Code"], keys: ["600519.SH"] };
  await ask({ gid, req: [fullQuery] }, dict);
  await ask({ gid, resend: 1, req: [fullQuery] }, dict);
  assert.equal(received[1].resend, 1);
  assert.equal(received[1].req[0].table, "md.remote");
  assert.deepEqual(received[1].req[0].keys, ["600519.SH"]);

  await ask(
    {
      gid,
      resend: 1,
      req: [fullQuery, { gid: s1, type: "openapi", openapi: "LocalFn" }],
    },
    dict,
  );
  assert.equal(received[2].resend, 1);
  assert.equal(received[2].req[0].table, "md.remote");
});

test("HTTP proxy preserves chunked request body framing across GET and DELETE methods", async (t) => {
  const { api, ports } = await fixture(t);
  const received: { method: string; body: string }[] = [];
  const upstream =
    "http://" +
    (await listen(
      t,
      http.createServer(async (req, res) => {
        const chunks: Buffer[] = [];
        for await (const c of req) chunks.push(c);
        received.push({ method: req.method ?? "", body: Buffer.concat(chunks).toString() });
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ echoed: Buffer.concat(chunks).toString() }));
      }),
    ));
  await api("system-config", "PUT", { httpUpstreamUrl: upstream });

  for (const method of ["GET", "DELETE", "POST"]) {
    const payload = JSON.stringify({ method, code: "600519.SH" });
    const status = await new Promise<{ code: number; text: string }>((resolve, reject) => {
      const req = http.request(
        {
          host: "127.0.0.1",
          port: ports.http,
          path: "/chunked-check",
          method,
          headers: {
            "content-type": "application/json",
            "transfer-encoding": "chunked",
          },
        },
        async (res) => {
          const out: Buffer[] = [];
          for await (const c of res) out.push(c);
          resolve({ code: res.statusCode ?? 0, text: Buffer.concat(out).toString() });
        },
      );
      req.on("error", reject);
      req.write(payload.slice(0, 8));
      req.end(payload.slice(8));
    });
    assert.equal(status.code, 200, method + " chunked status");
    assert.deepEqual(JSON.parse(status.text), { echoed: payload });
  }
  assert.equal(received.length, 3);

  const gzPayload = gzipSync(
    Buffer.from(JSON.stringify({ mode: "gzip-chunked", code: "000001.SZ" })),
  );
  const upstreamPeers = new Set<number | undefined>();
  const observedHeaders: string[] = [];
  const compoundUpstream =
    "http://" +
    (await listen(
      t,
      http.createServer(async (req, res) => {
        const chunks: Buffer[] = [];
        for await (const c of req) chunks.push(c);
        const raw = Buffer.concat(chunks);
        upstreamPeers.add(req.socket.remotePort);
        const header = req.headers["transfer-encoding"] ?? "";
        observedHeaders.push(header);
        const encoding = header.toLowerCase();
        if (
          !raw.length ||
          !["gzip, chunked", "deflate, chunked"].includes(encoding ?? "")
        ) {
          res.writeHead(400, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: "missing compressed chunked body" }));
          return;
        }
        res.writeHead(200, { "content-type": "application/json" });
        const content =
          encoding === "gzip, chunked" ? gunzipSync(raw) : inflateSync(raw);
        res.end(
          req.headers["content-encoding"] === "gzip"
            ? gunzipSync(content)
            : content,
        );
      }),
    ));
  await api("system-config", "PUT", { httpUpstreamUrl: compoundUpstream });
  const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
  t.after(() => agent.destroy());
  const sendCompound = async (
    encoding: string,
    payload: Buffer,
    contentEncoding = "identity",
  ) => {
    const req = http.request({
      host: "127.0.0.1",
      port: ports.http,
      agent,
      path: "/compound-check",
      method: "POST",
      headers: {
        "content-type": "application/json",
        "transfer-encoding": encoding,
        "content-encoding": contentEncoding,
      },
    });
    const response = once(req, "response");
    req.write(payload.subarray(0, 12));
    req.end(payload.subarray(12));
    const [res] = await response;
    const out: Buffer[] = [];
    for await (const chunk of res) out.push(chunk);
    return { code: res.statusCode, text: Buffer.concat(out).toString() };
  };
  const compoundRes = await sendCompound("gzip, chunked", gzPayload);
  assert.equal(compoundRes.code, 200);
  assert.deepEqual(JSON.parse(compoundRes.text), {
    mode: "gzip-chunked",
    code: "000001.SZ",
  });
  const nextJson = JSON.stringify({ mode: "deflate-chunked", name: "行情" });
  const nextRes = await sendCompound(
    "DeFlAtE,  chunked",
    deflateSync(nextJson),
  );
  assert.equal(nextRes.code, 200);
  assert.equal(nextRes.text, nextJson);
  const stacked = await sendCompound(
    "deflate, chunked",
    deflateSync(gzipSync(nextJson)),
    "gzip",
  );
  assert.equal(stacked.code, 200);
  assert.equal(stacked.text, nextJson);
  assert.equal(upstreamPeers.size, 1);
  assert.deepEqual(observedHeaders, ["gzip, chunked", "DeFlAtE, chunked", "deflate, chunked"]);
  const logs = await api("capture/logs");
  const transfers = logs.filter(
    (log: any) => log.target === "POST /compound-check",
  );
  assert.deepEqual(
    transfers.map((log: any) => log.request.body),
    [compoundRes.text, nextJson, ""],
  );

  let observedTe = "";
  const extUpstream =
    "http://" +
    (await listen(
      t,
      http.createServer(async (req, res) => {
        observedTe = String(req.headers["transfer-encoding"] ?? "");
        const chunks: Buffer[] = [];
        for await (const c of req) chunks.push(c);
        res.writeHead(200, { "content-type": "application/json" });
        res.end(Buffer.concat(chunks));
      }),
    ));
  await api("system-config", "PUT", { httpUpstreamUrl: extUpstream });
  const extBody = JSON.stringify({ exact: true });
  const extRes = await new Promise<{ code: number; text: string }>((resolve, reject) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port: ports.http,
        path: "/ext-te-check",
        method: "POST",
        headers: {
          "content-type": "application/json",
          "transfer-encoding": "identity; profile=ExactCase, chunked",
        },
      },
      async (res) => {
        const out: Buffer[] = [];
        for await (const c of res) out.push(c);
        resolve({ code: res.statusCode ?? 0, text: Buffer.concat(out).toString() });
      },
    );
    req.on("error", reject);
    req.write(extBody.slice(0, 6));
    req.end(extBody.slice(6));
  });
  assert.equal(extRes.code, 200);
  assert.match(observedTe, /profile=ExactCase/);
  assert.equal(extRes.text, extBody);
  const profile = 'IdEnTiTy; profile="ExactCase,  v2;alpha", chunked';
  const echoed = await sendCompound(profile, Buffer.from(extBody), "IdEnTiTy; name=Case");
  assert.equal(echoed.code, 200);
  assert.equal(echoed.text, extBody);
  assert.equal(observedTe, profile);
  const latest = async () => (await api("capture/logs")).at(-1).request.body;
  assert.equal(await latest(), extBody);
  await sendCompound("gzip; profile=Custom, chunked", gzipSync(extBody));
  assert.equal(observedTe, "gzip; profile=Custom, chunked");
  assert.equal(await latest(), "");
  await sendCompound("chunked", gzipSync(extBody), "gzip; profile=Custom");
  assert.equal(await latest(), "");
});

test("SSE capture stream delivers 180KB preview events under backpressure and replays Last-Event-ID", async (t) => {
  const { api, admin, http: gateway } = await fixture(t);
  const payload = JSON.stringify({
    code: 0,
    message: "SUCCESS",
    result: Array.from({ length: 4000 }, (_, i) => ({ i, text: "行情快照载荷_" + String(i).padStart(6, "0") })),
  });
  assert.ok(Buffer.byteLength(payload) > 140_000 && Buffer.byteLength(payload) < previewLimit);

  const upstream =
    "http://" +
    (await listen(
      t,
      http.createServer((_, res) => {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(payload);
      }),
    ));
  await api("system-config", "PUT", { httpUpstreamUrl: upstream });

  const abort = new AbortController();
  t.after(() => abort.abort());
  const sse = await fetch(admin + "/admin-api/capture/stream", { signal: abort.signal });
  const reader = sse.body!.getReader();
  const dec = new TextDecoder();
  await reader.read();

  await fetch(gateway + "/medium-180kb");
  let buf = "";
  while (!buf.includes("\n\n")) {
    const step = await reader.read();
    if (step.done) break;
    buf += dec.decode(step.value, { stream: true });
  }
  assert.match(buf, /medium-180kb/);
  const idMatch = /^id:\s*(\S+)/m.exec(buf);
  assert.ok(idMatch, "SSE frame includes event id");
  const firstEvent = JSON.parse(/^data: (.+)$/m.exec(buf)![1]);
  assert.equal(firstEvent.seq, 1);
  assert.equal(firstEvent.seq, (await api("capture/logs"))[0].seq);
  abort.abort();

  await fetch(gateway + "/missed-while-offline");
  const abort2 = new AbortController();
  t.after(() => abort2.abort());
  const sse2 = await fetch(admin + "/admin-api/capture/stream", {
    headers: { "Last-Event-ID": idMatch![1] },
    signal: abort2.signal,
  });
  const reader2 = sse2.body!.getReader();
  let replay = "";
  while (!replay.includes("missed-while-offline") || !replay.endsWith("\n\n")) {
    const step = await Promise.race([
      reader2.read(),
      new Promise<{ done: true; value: undefined }>((r) => setTimeout(() => r({ done: true, value: undefined }), 1000)),
    ]);
    if (step.done) break;
    replay += dec.decode(step.value, { stream: true });
  }
  abort2.abort();
  assert.match(replay, /missed-while-offline/);
  const replayed = JSON.parse(/^data: (.+)$/m.exec(replay)![1]);
  assert.equal(replayed.seq, firstEvent.seq + 1);
  assert.equal(replayed.seq, (await api("capture/logs")).at(-1).seq);
});

test("Eolink OpenAPI with scalar result.content stays quote4j object and NDB features.params validates unsafe regex", async (t) => {
  const { api } = await fixture(t);
  const openapiDoc = {
    openapi: "3.0.0",
    paths: {
      "/announcement/detail": {
        get: {
          summary: "公告正文详情",
          responses: {
            200: {
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      code: { type: "integer" },
                      message: { type: "string" },
                      result: {
                        type: "object",
                        properties: {
                          title: { type: "string" },
                          content: { type: "string" },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  };
  const preview = await api("eolink/preview", "POST", { openapiJson: openapiDoc });
  assert.equal(preview.items[0].envelopeId, "quote4j");
  const imported = await api("eolink/import", "POST", { openapiJson: openapiDoc });
  const saved = await api("http-endpoints/" + imported.items[0].id);
  assert.equal(saved.envelopeId, "quote4j");
  assert.deepEqual(
    saved.schema.children.map((c: any) => c.key),
    ["title", "content"],
  );

  await assert.rejects(
    api("ndb-endpoints", "POST", {
      name: "危险特征正则",
      mode: "OPENAPI",
      target: "QuoteFn",
      features: {
        params: [{ source: "param", key: "1", operator: "regex", value: "([a-z]+)+" }],
      },
      data: { fields: [{ name: "Code", type: "t" }], rows: [] },
    }),
    /正则/,
  );
});

test("health, Markdown and shared documentation advertise the same public gateways", async (t) => {
  const keys = [
    "PUBLIC_HOST",
    "PUBLIC_HTTP_PORT",
    "PUBLIC_NDB_PORT",
    "PUBLIC_HTTP_URL",
    "PUBLIC_NDB_URL",
  ];
  const saved = keys.map((k) => process.env[k]);
  for (const key of keys) delete process.env[key];
  t.after(() =>
    keys.forEach((key, i) => {
      if (saved[i] === undefined) delete process.env[key];
      else process.env[key] = saved[i];
    }),
  );
  const { api, admin, ports } = await fixture(t);
  await api("http-endpoints", "POST", { name: "公告", path: "/announcement" });
  await api("ndb-endpoints", "POST", { name: "行情", target: "md.quote" });
  const get = (route: string, host = "quote.example:8080") =>
    new Promise<string>((resolve, reject) => {
      http
        .get(admin + "/admin-api/" + route, { headers: { host } }, (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (chunk) => chunks.push(chunk));
          res.on("error", reject);
          res.on("end", () =>
            res.statusCode === 200
              ? resolve(Buffer.concat(chunks).toString())
              : reject(Error("status " + res.statusCode)),
          );
        })
        .on("error", reject);
    });
  process.env.PUBLIC_HTTP_PORT = "13001";
  const h = JSON.parse(await get("health"));
  assert.deepEqual(h.ports, ports);
  assert.deepEqual(h.publicPorts, { http: 13001, ndb: ports.ndb });
  assert.deepEqual(h.addresses, {
    http: "http://quote.example:13001",
    ndb: "ws://quote.example:" + ports.ndb,
  });
  assert.deepEqual(
    JSON.parse(await get("docs/share-data")).addresses,
    h.addresses,
  );
  const markdown = await get("docs/markdown");
  assert.ok(
    markdown.includes(h.addresses.http + "/announcement") &&
      markdown.includes(h.addresses.ndb),
  );
  assert.equal(
    JSON.parse(await get("health", "[::1]:8900")).addresses.http,
    "http://[::1]:13001",
  );
  process.env.PUBLIC_HOST = "proxy.example";
  process.env.PUBLIC_NDB_PORT = "13002";
  assert.equal(
    JSON.parse(await get("health")).addresses.ndb,
    "ws://proxy.example:13002",
  );
  process.env.PUBLIC_HTTP_URL = "https://reverse.example/mock/";
  process.env.PUBLIC_NDB_URL = "wss://reverse.example:8443/ndb";
  const overrides = JSON.parse(await get("health"));
  assert.deepEqual(overrides.addresses, {
    http: "https://reverse.example/mock",
    ndb: "wss://reverse.example:8443/ndb",
  });
  assert.deepEqual(overrides.publicPorts, { http: 443, ndb: 8443 });
});

test("capture streams resume filtered replay before live entries and isolate slow consumers", () => {
  class Reply extends EventEmitter {
    blocked = false;
    destroyed = false;
    ids: string[] = [];
    writeHead() {}
    write(text: string) {
      const id = /^id: (.+)/.exec(text)?.[1];
      if (id) this.ids.push(id);
      return !this.blocked;
    }
    destroy() {
      this.destroyed = true;
      this.emit("close");
    }
    end() {
      this.emit("close");
    }
  }
  const captures = new Captures();
  const record = (target = "match", preview = "") =>
    captures.record({
      protocol: "HTTP",
      clientIp: "",
      target,
      request: {},
      category: "mock",
      status: 200,
      durationMs: 0,
      preview,
    });
  const first = record(),
    expected: string[] = [];
  for (let i = 0; i < 220; i++) {
    const log = record(i % 3 ? "match" : "other");
    if (log.target === "match") expected.push(log.id);
  }
  const q = new URLSearchParams({ afterId: first.id, keyword: "match" });
  const slow = new Reply();
  slow.blocked = true;
  captures.subscribe(slow as unknown as http.ServerResponse, q);
  const fast = new Reply();
  captures.subscribe(
    fast as unknown as http.ServerResponse,
    new URLSearchParams(),
  );
  expected.push(record().id);
  assert.deepEqual(slow.ids, []);
  slow.blocked = false;
  slow.emit("drain");
  assert.deepEqual(slow.ids, expected);
  slow.blocked = true;
  for (let i = 0; i < 130; i++) record();
  assert.equal(slow.destroyed, true);
  assert.equal(fast.destroyed, false);
  assert.equal(fast.ids.length, 131);
  const byteLimited = new Reply();
  byteLimited.blocked = true;
  captures.subscribe(byteLimited as unknown as http.ServerResponse, new URLSearchParams());
  const preview = "z".repeat(previewLimit);
  for (let i = 0; i < 33; i++) record("match", preview);
  assert.equal(byteLimited.destroyed, true);
  assert.equal(fast.destroyed, false);
  const beforeClear = captures.logs.at(-1)!.seq!;
  captures.clear();
  const sent = record();
  assert.equal(first.seq, 1);
  assert.equal(sent.seq, beforeClear + 1);
  const expired = new Reply();
  captures.subscribe(expired as unknown as http.ServerResponse, q);
  assert.deepEqual(expired.ids, [sent.id]);
  captures.close();
});

test("Eolink recognizes array content only in page-shaped result objects", async (t) => {
  const { api } = await fixture(t);
  const string = { type: "string" },
    list = { type: "array", items: string };
  const shapes = [
    [{ content: list }, "quote4j", "Object"],
    [{ content: list, size: string, label: string }, "quote4j", "Object"],
    [
      {
        content: list,
        total: { type: "integer" },
        extraLabel: string,
      },
      "quote4j",
      "Object",
    ],
    [
      {
        content: { type: "array", items: { type: "integer" } },
        totalElements: { type: "integer" },
      },
      "paged",
      "Array<Number>",
    ],
    [
      {
        content: {
          type: "array",
          items: { type: "object", properties: { name: string } },
        },
        page: { type: "integer" },
        size: { type: "integer" },
      },
      "paged",
      "List<Object>",
    ],
    [
      {
        content: list,
        total: { type: "integer" },
        number: { type: "integer" },
        numberOfElements: { type: "integer" },
        hasNext: { type: "boolean" },
        first: { type: "boolean" },
      },
      "paged",
      "Array<String>",
    ],
    [
      { content: list, number: { type: "integer" }, last: { type: "boolean" } },
      "quote4j",
      "Object",
    ],
    [
      { content: list, totalPages: { type: "integer" }, first: string },
      "quote4j",
      "Object",
    ],
    [{ content: list, title: string }, "quote4j", "Object"],
    [
      {
        content: { type: "object", properties: { title: string } },
        size: { type: "integer" },
      },
      "quote4j",
      "Object",
    ],
    [{ content: { type: "boolean" } }, "quote4j", "Object"],
  ] as const;
  for (const [properties, envelopeId, type] of shapes) {
    const schema = {
      type: "object",
      properties: { result: { type: "object", properties } },
    };
    const openapiJson = {
      openapi: "3.0.0",
      paths: {
        "/item": {
          get: {
            responses: { 200: { content: { "application/json": { schema } } } },
          },
        },
      },
    };
    const { items } = await api("eolink/preview", "POST", { openapiJson });
    assert.equal(items[0].envelopeId, envelopeId);
    assert.equal(items[0].schema.type, type);
  }
});

test("Eolink business content keeps size and label on import and preserves saved rows on reimport", async (t) => {
  const { api, http: gateway } = await fixture(t);
  const schema = {
    type: "object",
    properties: {
      result: {
        type: "object",
        properties: {
          content: { type: "array", items: { type: "string" } },
          size: { type: "string" },
          label: { type: "string" },
        },
      },
    },
  };
  const openapiJson = {
    openapi: "3.0.0",
    paths: {
      "/inventory": {
        get: {
          responses: { 200: { content: { "application/json": { schema } } } },
        },
      },
    },
  };
  const imported = await api("eolink/import", "POST", { openapiJson });
  const route = "http-endpoints/" + imported.items[0].id;
  const endpoint = await api(route);
  const fetchResult = async () => {
    const res = await fetch(gateway + "/inventory");
    assert.equal(res.status, 200);
    return (await res.json()).result;
  };
  assert.deepEqual(await fetchResult(), { content: [], size: "", label: "" });
  const values = { content: ["A", "B"], size: "XL", label: "现货" };
  await api(route, "PUT", {
    scenes: [{ ...endpoint.scenes[0], data: values }],
  });
  await api("eolink/import", "POST", { openapiJson });
  assert.deepEqual(await fetchResult(), values);

  await api(route, "PUT", {
    envelopeId: "paged",
    schema: { key: "", type: "Array<String>" },
    scenes: [{ ...endpoint.scenes[0], data: values.content }],
  });
  await api("eolink/import", "POST", { openapiJson });
  assert.deepEqual(await fetchResult(), {
    content: values.content,
    size: "",
    label: "",
  });

  const bareContentDoc = {
    openapi: "3.0.0",
    paths: {
      "/evolving-list": {
        get: {
          responses: {
            200: {
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      result: {
                        type: "object",
                        properties: {
                          content: { type: "array", items: { type: "object", properties: { code: { type: "string" } } } },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  };
  const initImport = await api("eolink/import", "POST", { openapiJson: bareContentDoc });
  const evoRoute = "http-endpoints/" + initImport.items[0].id;
  const evoEndpoint = await api(evoRoute);
  assert.equal(evoEndpoint.envelopeId, "quote4j");
  await api(evoRoute, "PUT", {
    scenes: [
      {
        ...evoEndpoint.scenes[0],
        data: { content: [{ code: "600519.SH" }, { code: "000001.SZ" }] },
      },
      {
        id: "later",
        name: "下一页",
        type: "CUSTOM_DATA",
        data: { content: [{ code: "B" }], pageNo: 3, pageSize: 1, total: 9 },
      },
      {
        id: "empty",
        name: "空页",
        type: "CUSTOM_DATA",
        data: { content: [], pageNo: "2", total: 0 },
      },
      {
        id: "fault",
        name: "错误",
        type: "INLINE_ERROR",
        data: null,
        inlineError: { status: 400, body: "invalid" },
      },
    ],
  });

  const upgradedPagedDoc = {
    openapi: "3.0.0",
    paths: {
      "/evolving-list": {
        get: {
          responses: {
            200: {
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      result: {
                        type: "object",
                        properties: {
                          content: {
                            type: "array",
                            items: { type: "object", properties: { code: { type: "string" }, name: { type: "string" } } },
                          },
                          pageNo: { type: "integer" },
                          pageSize: { type: "integer" },
                          total: { type: "integer" },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  };
  const upgrade = await api("eolink/import", "POST", {
    openapiJson: upgradedPagedDoc,
  });
  assert.deepEqual(upgrade.items[0].resets, []);
  const upgradedSaved = await api(evoRoute);
  assert.equal(upgradedSaved.envelopeId, "paged");
  assert.equal(upgradedSaved.scenes[0].page, undefined);
  assert.deepEqual(upgradedSaved.scenes[1].data, [{ code: "B", name: "" }]);
  assert.deepEqual(upgradedSaved.scenes[1].page, {
    pageNo: 3,
    pageSize: 1,
    total: 9,
  });
  assert.deepEqual(upgradedSaved.scenes[2].page, { total: 0 });
  assert.deepEqual(upgradedSaved.scenes[3].inlineError, {
    status: 400,
    body: "invalid",
  });
  const pagedResp = await (await fetch(gateway + "/evolving-list")).json();
  assert.equal(pagedResp.result.total, 2);
  assert.deepEqual(pagedResp.result.content, [
    { code: "600519.SH", name: "" },
    { code: "000001.SZ", name: "" },
  ]);
});

test("Eolink merge follows imported built-in envelopes and retains a selected custom envelope", async (t) => {
  const { api, http: gateway } = await fixture(t);
  const business = {
    type: "object",
    properties: { label: { type: "string" } },
  };
  const wrapped = { type: "object", properties: { result: business } };
  const merge = (schema: object) =>
    api("eolink/import", "POST", {
      openapiJson: {
        openapi: "3.0.0",
        paths: {
          "/badge": {
            get: {
              responses: {
                200: { content: { "application/json": { schema } } },
              },
            },
          },
        },
      },
    });
  const created = await merge(business);
  const route = "http-endpoints/" + created.items[0].id;
  const original = await api(route);
  const sample = { label: "保留" };
  await api(route, "PUT", {
    scenes: [{ ...original.scenes[0], data: sample }],
  });
  const result = async () => {
    const response = await fetch(gateway + "/badge");
    assert.equal(response.status, 200);
    return response.json();
  };
  await merge(wrapped);
  assert.equal((await api(route)).envelopeId, "quote4j");
  assert.deepEqual(await result(), {
    code: 0,
    message: "SUCCESS",
    result: sample,
  });
  await merge(business);
  assert.equal((await api(route)).envelopeId, "none");
  assert.deepEqual(await result(), sample);
  const custom = await api("envelopes", "POST", {
    name: "业务外壳",
    mode: "MOUNT_PATH",
    mountPath: "payload",
    skeleton: {},
  });
  await api(route, "PUT", { envelopeId: custom.id });
  await merge(wrapped);
  assert.equal((await api(route)).envelopeId, custom.id);
  assert.deepEqual(await result(), { payload: sample });
});
