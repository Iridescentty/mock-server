import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import WebSocket, { WebSocketServer } from "ws";
import { fixture, listen } from "./support.ts";
import {
  login,
  decodeFrame,
  encodeFrame,
  readDictionary,
  dictionary,
} from "../dist/ndb-codec/frame.js";
import { encodeTable, wireData } from "../dist/ndb-codec/table.js";
import { mergeItem } from "../dist/ndb-gateway/query.js";
const gid = { fm: "window", pg: "page", idx: "1" },
  inner = (idx, id = 1) => ({ name: "table" + idx, id, idx });
const data = {
  fields: [
    { name: "Code", type: "t", primaryKey: true },
    { name: "Last", type: "x4!" },
  ],
  rows: [
    { Code: "A", Last: 1 },
    { Code: "B", Last: 2 },
    { Code: "C", Last: 3 },
  ],
};
async function client(t, port, protocol = "ncloud") {
  const ws = new WebSocket("ws://127.0.0.1:" + port, protocol || undefined);
  ws.on("error", () => {});
  t.after(() => ws.terminate());
  await once(ws, "open");
  const get = async () =>
    decodeFrame(
      (await once(ws, "message", { signal: AbortSignal.timeout(2000) }))[0],
      dict,
    );
  let dict;
  async function ask(p) {
    const response = get();
    ws.send(encodeFrame(p, dict, true));
    return response;
  }
  const handshake = await ask({ type: "login", gid });
  dict = readDictionary(handshake);
  return {
    ws,
    handshake,
    ask,
    get,
    post: (p) => ws.send(encodeFrame(p, dict, true)),
  };
}
test("SQL forms, projection, code filters, pagination, multi-table OpenAPI and offline modes", async (t) => {
  const { api, ports } = await fixture(t);
  const dead = http.createServer(),
    host = await listen(t, dead);
  await new Promise((r) => dead.close(r));
  await api("system-config", "PUT", {
    ndbUpstreamUrl: "ws://" + host,
    ndbHandshakeTimeoutMs: 100,
  });
  const e = await api("ndb-endpoints", "POST", {
    name: "行情",
    target: "md.quote",
    data,
  });
  await api("ndb-endpoints", "POST", {
    name: "表集",
    mode: "OPENAPI",
    target: "Multi",
    tableMode: "MULTI",
    data: { tables: { Today: data, Trend: data } },
  });
  await api("ndb-endpoints", "POST", {
    name: "函数",
    mode: "OPENAPI",
    target: "Quote",
    codeParam: 1,
    fieldsParam: 2,
    data,
  });
  const c = await client(t, ports.ndb, "");
  assert.equal(c.handshake.status, "1");
  const q = async (item) =>
    (await c.ask({ gid, sql: [{ ...item, gid: inner(0) }] })).result[0].table;
  const t1 = await q({
    type: "select",
    table: "md.quote",
    field: ["md.quote.Code as Stock", "Unknown"],
    where: { _and: [{ Code: { _in: ["B", "C"] } }] },
    limit: [-1, 1],
  });
  assert.deepEqual(t1.field, [
    ["Stock", "t", null, 1],
    ["Unknown", "t"],
  ]);
  assert.deepEqual(t1.data, [["C", ""]]);
  assert.equal(t1.info.begin, 2);
  assert.equal(t1.info.totalRows, 2);
  assert.ok((await api("capture/logs")).some((l) => l.warnings?.length));
  const selected = await q({
    type: "select",
    table: "MD.QUOTE",
    key: "B",
    field: ["count(*)"],
  });
  assert.equal(selected.field.length, 2);
  assert.equal(selected.data[0][0], "B");
  const empty = await q({ type: "select", table: "md.quote", keys: ["X"] });
  assert.equal(empty.info.totalRows, 0);
  assert.deepEqual(empty.data, []);
  assert.equal(empty.field.length, 2);
  const past = await q({ type: "select", table: "md.quote", limit: "9,3" });
  assert.equal(past.info.begin, 1);
  assert.equal(past.info.totalRows, 3);
  assert.equal(
    (await q({ type: "openapi", openapi: "Quote", param: { 1: "", 2: "*" } }))
      .data.length,
    3,
  );
  assert.deepEqual(
    (
      await q({
        type: "openapi",
        openapi: "Quote",
        param: { 1: "'A','C'", 2: "Code" },
      })
    ).data,
    [["A"], ["C"]],
  );
  const sql = JSON.stringify([{ sql: "Multi()", gid: inner(1) }])
    .replaceAll('"', "__2__")
    .replaceAll("\\", "\\\\");
  const multi = (await c.ask({ gid, sql })).result[0].table;
  assert.deepEqual(multi.Trend, multi.Today);
  assert.deepEqual(multi.data, [["Today"], ["Trend"]]);
  const timed = {
    fields: [{ name: "T", type: "tm" }],
    rows: [{ T: "2010-01-01 00:00:59" }],
  };
  await assert.rejects(
    api("ndb-endpoints", "POST", {
      name: "零时间",
      target: "bad",
      data: timed,
    }),
    /哨兵/,
  );
  await assert.rejects(
    api("ndb-endpoints/preview-wire", "POST", { data: timed }),
    /哨兵/,
  );
  await assert.rejects(
    api("ndb-endpoints/" + e.id, "PUT", {
      scenes: [{ ...e.scenes[0], data: { ...data, adjust: [] } }],
    }),
    /复权/,
  );
  await api("system-config", "PUT", {
    ndbProxyEnabled: false,
    simulateNdbLoginFail: true,
  });
  assert.equal((await client(t, ports.ndb)).handshake.status, "0");
  const malformed = await client(t, ports.ndb);
  const closed = once(malformed.ws, "close");
  malformed.ws.send(Buffer.from([1, 255]));
  assert.equal((await closed)[0], 1007);
  assert.equal((await c.ask({ gid: { fm: "heartbeat" } })).gid.fm, "heartbeat");
  assert.ok(!(await api("capture/logs")).some((l) => l.quiet));
  assert.ok((await api("capture/logs?includeQuiet=true")).some((l) => l.quiet));
});
test("shared upstream dictionary, slot ownership, mixed aggregation, cancel scopes and upstream loss", async (t) => {
  const ctx = await fixture(t),
    { api, ports } = ctx;
  const server = http.createServer(),
    stub = new WebSocketServer({ server });
  const host = await listen(t, server);
  const custom = dictionary.slice().reverse(),
    history = [],
    snapshots = new Map();
  let peer;
  stub.on("connection", (ws) => {
    peer = ws;
    ws.on("message", (raw) => {
      const p = decodeFrame(raw, custom);
      history.push(p);
      if (p.type === "login") {
        const response = login(p.gid),
          s = JSON.stringify({ k: custom, p: [] });
        response.b = Buffer.from(
          s + " ".repeat((3 - (s.length % 3)) % 3),
        ).toString("base64");
        ws.send(JSON.stringify(response));
        return;
      }
      for (const cancel of p.sql ?? [])
        if (cancel.type === "cancel")
          snapshots.delete(JSON.stringify([p.gid, cancel.gid.idx]));
      const results = [];
      for (const patch of p.req ?? []) {
        const key = JSON.stringify([p.gid, patch.gid.idx]);
        const item = mergeItem(snapshots.get(key) ?? {}, patch);
        snapshots.set(key, item);
        if (item.table === "timeout") continue;
        const table =
          item.openapi === "Multi"
            ? wireData("MULTI", { tables: { Trend: data, Today: data } })
            : encodeTable(data);
        results.push({ gid: item.gid, table });
      }
      if (results.length)
        ws.send(
          encodeFrame(
            { type: "queryResult", gid: p.gid, result: results },
            custom,
          ),
        );
    });
  });
  t.after(() => {
    for (const ws of stub.clients) ws.terminate();
    stub.close();
  });
  await api("system-config", "PUT", {
    ndbUpstreamUrl: "ws://" + host,
    ndbQueryTimeoutMs: 80,
  });
  await api("ndb-endpoints", "POST", {
    name: "本地",
    mode: "OPENAPI",
    target: "Local",
    data,
  });
  const c = await client(t, ports.ndb);
  assert.deepEqual(readDictionary(c.handshake), custom);
  const first = await c.ask({
    gid,
    req: [
      {
        gid: inner(0),
        type: "openapi",
        openapi: "Remote",
        param: { 1: "X", 2: "old" },
      },
      { gid: inner(1), type: "select", table: "remote" },
    ],
  });
  assert.equal(first.result.length, 2);
  const mixed = await c.ask({
    gid,
    req: [
      {
        gid: inner(0, 2),
        type: "openapi",
        openapi: "Local",
        param: { 1: "new" },
      },
      { gid: inner(1, 2), limit: [1] },
    ],
  });
  assert.deepEqual(
    mixed.result.map((r) => r.gid),
    [inner(0, 2), inner(1, 2)],
  );
  assert.ok(history.some((p) => p.sql?.[0].gid.idx === 0));
  assert.ok(!history.some((p) => p.sql?.[0].gid.idx === 1));
  const push = c.get();
  peer.send(
    encodeFrame(
      {
        type: "push",
        gid,
        result: [
          { gid: inner(0, 2), table: encodeTable(data) },
          { gid: inner(1, 2), table: encodeTable(data) },
        ],
      },
      custom,
    ),
  );
  assert.deepEqual(
    (await push).result.map((r) => r.gid.idx),
    [1],
  );
  await c.ask({
    gid,
    req: [{ gid: inner(0, 3), openapi: "Other", param: { 1: "fresh" } }],
  });
  assert.deepEqual(history.at(-1).req[0], {
    gid: inner(0, 3),
    type: "openapi",
    openapi: "Other",
    param: { 1: "fresh" },
  });
  const timeout = await c.ask({
    gid,
    req: [
      { gid: inner(0, 4), type: "openapi", openapi: "Local" },
      { gid: inner(1, 4), table: "timeout" },
    ],
  });
  assert.equal(timeout.result[1].table.info.msg_code, -2);
  for (const [i, cancel] of [
    [0, { gid, sql: [{ gid: inner(1), type: "cancel" }] }],
    [1, { gid: { ...gid, idx: ["1", "2"] }, type: "cancel" }],
    [2, { gid: { ...gid, idx: "" }, type: "cancel" }],
    [3, { gid: { fm: "window", pg: "null" }, type: "cancel" }],
  ]) {
    await c.ask({
      gid,
      req: [{ gid: inner(1), type: "select", table: "remote", oldKey: i }],
    });
    c.post(cancel);
    await c.ask({
      gid,
      req: [{ gid: inner(1), type: "select", table: "new" }],
    });
    assert.ok(!("oldKey" in history.at(-1).req[0]));
    assert.equal(history.at(-1).req[0].type, "select");
  }
  const captured = (await api("capture/logs")).find(
    (l) => l.category === "proxy" && l.target === "remote",
  );
  const saved = await api("capture/" + captured.id + "/to-mock", "POST", {});
  assert.equal(saved.scenes[0].data.rows[0].Code, "A");
  const recorded = await api("record/ndb", "POST", { sql: "Multi()" });
  assert.equal(recorded.tableMode, "MULTI");
  assert.equal(recorded.data.tables.Trend.rows[0].Last, 1);
  const debug = await api("debug/ndb", "POST", { sql: "Local()" });
  assert.equal(debug.table.data.length, 3);
  const closed = once(c.ws, "close");
  for (const ws of stub.clients) ws.terminate();
  assert.equal((await closed)[0], 1011);
});
test("session fault actions, feature precedence, ordered rules and batched client packets", async (t) => {
  const { api, ports } = await fixture(t);
  await api("system-config", "PUT", { ndbProxyEnabled: false });
  await api("ndb-endpoints", "POST", { target: "md", name: "基础", data });
  const e = await api("ndb-endpoints", "POST", {
    target: "md",
    name: "精确",
    features: { whereContains: "Pool" },
    data,
  });
  const scenes = [
    ...e.scenes,
    ...["delay", "hang", "disconnect"].map((action) => ({
      id: action,
      name: action,
      type: "INLINE_ERROR",
      inlineError: {
        action,
        msg_code: -48,
        msg: "库不存在!",
        delayMs: action === "delay" ? 25 : 0,
      },
    })),
  ];
  await api("ndb-endpoints/" + e.id, "PUT", {
    scenes,
    conditionRules: [
      {
        enabled: true,
        sceneId: "delay",
        conditions: [
          { source: "canonicalWhere", operator: "contains", value: "Pool" },
        ],
      },
    ],
  });
  const c = await client(t, ports.ndb),
    start = Date.now(),
    req = {
      gid,
      req: [
        { type: "select", table: "md", where: { Kind: "Pool" }, gid: inner(0) },
      ],
    };
  const batch = await c.ask([req, { gid: { fm: "idle" }, type: "cancel" }]);
  assert.equal(batch.result[0].table.info.msg_code, -48);
  assert.ok(Date.now() - start >= 20);
  await api("ndb-endpoints/" + e.id, "PUT", {
    activeSceneId: "hang",
    conditionRules: [],
  });
  let count = 0;
  c.ws.on("message", () => count++);
  c.post(req);
  await delay(35);
  assert.equal(count, 0);
  await api("ndb-endpoints/" + e.id + "/active-scene", "PATCH", {
    activeSceneId: "disconnect",
  });
  const closed = once(c.ws, "close");
  c.post(req);
  await closed;
});

test("legacy SQL sessions preserve escaped text and bind query replies to the original slot", async (t) => {
  const { api, ports } = await fixture(t),
    server = http.createServer(),
    stub = new WebSocketServer({ server }),
    host = await listen(t, server);
  const packets = [];
  let stall = true;
  stub.on("connection", (ws) =>
    ws.on("message", (raw) => {
      const p = decodeFrame(raw);
      if (p.type === "login") {
        if (!stall)
          ws.send(
            JSON.stringify({
              type: "login",
              status: "1",
              requestMode: 0,
              gid: p.gid,
            }),
          );
        return;
      }
      const items = JSON.parse(
        p.sql.replace(/\\\\/g, "\\").replaceAll("__2__", '"'),
      );
      packets.push(...items);
      ws.send(
        JSON.stringify({
          type: "queryResult",
          gid: p.gid,
          result: items.map((x) => ({ gid: x.gid, table: encodeTable(data) })),
        }),
      );
    }),
  );
  t.after(() => {
    for (const ws of stub.clients) ws.terminate();
    stub.close();
  });
  await api("system-config", "PUT", {
    ndbUpstreamUrl: "ws://" + host,
    ndbHandshakeTimeoutMs: 60,
  });
  const offline = await client(t, ports.ndb);
  assert.equal(offline.handshake.name, "mock-ndb");
  stall = false;
  const online = await client(t, ports.ndb);
  assert.equal(online.handshake.requestMode, 0);
  const sql = "Remote('line\\nnext','a\\tb')",
    request = JSON.stringify([{ type: "query", sql, gid: inner(0) }])
      .replaceAll('"', "__2__")
      .replaceAll("\\", "\\\\");
  const r = await online.ask({ gid, sql: request });
  assert.equal(packets[0].sql, sql);
  assert.deepEqual(r.result[0].gid, inner(0));
});
test("exact SQL wins over matching predicates and unrelated traffic stays upstream", async (t) => {
  const { api, ports } = await fixture(t);
  await api("system-config", "PUT", { ndbProxyEnabled: false });
  const make = (name, priority, features) =>
    api("ndb-endpoints", "POST", {
      name,
      target: "quotes",
      priority,
      features,
      data: { fields: [{ name: "Code", type: "t" }], rows: [{ Code: name }] },
      returnAll: true,
    });
  await make("feature", 10, { whereContains: "A" });
  await make("more", 1, { whereContains: "A", targetKeys: ["A"] });
  await make("exact", 0, {
    exactSql: "select Code from quotes('A') where Code in ('A','B')",
  });
  const c = await client(t, ports.ndb),
    ask = async (item) =>
      (
        await c.ask({
          gid,
          sql: [
            {
              gid: inner(0),
              type: "select",
              table: "quotes",
              field: ["Code"],
              ...item,
            },
          ],
        })
      ).result[0].table;
  assert.equal(
    (await ask({ keys: ["A"], where: { Code: { _in: ["A", "B"] } } }))
      .data[0][0],
    "exact",
  );
  assert.equal(
    (await ask({ key: "A", where: { Code: { eq: "A" } } })).data[0][0],
    "more",
  );
  assert.equal(
    (await ask({ where: { Code: { eq: "A" } } })).data[0][0],
    "feature",
  );
  assert.equal((await ask({ where: { Code: { eq: "B" } } })).info.msg_code, -2);
});
