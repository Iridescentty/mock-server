import { test } from "node:test";
import assert from "node:assert/strict";
import type { HttpEndpoint, NdbEndpoint, CaptureLog, HumanTable } from "@mock-server/shared";
import {
  appendLog,
  captureTone,
  createScene,
  gatewayAddresses,
  gatewayPorts,
  isFaultActive,
  isSaveShortcut,
  mergeLogs,
  moveItem,
  ndbFaultIssue,
  patchFault,
  regexIssue,
  removeScene,
  requiredPriorityHint,
  resolveTheme,
} from "../src/state/scenes.ts";
import { adjustIssue, columnIssue, fromTables, ndbSaveIssue, parseNdbCell, tablesOf, validType } from "../src/state/ndb.ts";
import { compactJson, parseJsonText } from "../src/state/format.ts";

const http = (patch: Partial<HttpEndpoint> = {}): HttpEndpoint => ({
  id: "e1",
  name: "列表",
  groupId: "default",
  mockEnabled: true,
  method: "GET",
  path: "/block/limitList",
  validateRequired: true,
  params: [{ name: "tradeDate", source: "query", type: "string", required: true }],
  envelopeId: "quote4j",
  schema: { key: "", type: "Object", children: [] },
  scenes: [
    { id: "n", name: "默认正常回包", isDefault: true, type: "CUSTOM_DATA", data: {} },
    { id: "e", name: "业务失败", type: "ERROR_REF", errorTemplateId: "t", data: null },
  ],
  activeSceneId: "n",
  conditionRules: [{ enabled: true, sceneId: "e", conditions: [{ source: "query", key: "a", operator: "eq", value: "1" }] }],
  ...patch,
});

test("required-param priority hint only when validation is on and a fault scene is active", () => {
  assert.equal(requiredPriorityHint(http()), null);
  assert.match(requiredPriorityHint(http({ activeSceneId: "e" }))!, /优先返回 400/);
  assert.equal(requiredPriorityHint(http({ activeSceneId: "e", validateRequired: false })), null);
  assert.equal(requiredPriorityHint(http({ activeSceneId: "e", params: [] })), null);
});

test("fault detection drives sidebar highlighting", () => {
  assert.equal(isFaultActive(http()), false);
  assert.equal(isFaultActive(http({ activeSceneId: "e" })), true);
});

test("removing an active non-default scene falls back and drops its rules", () => {
  const next = removeScene(http({ activeSceneId: "e" }), "e");
  assert.equal(next.activeSceneId, "n");
  assert.equal(next.conditionRules.length, 0);
  assert.throws(() => removeScene(http(), "n"), /不可删除/);
});

test("createScene builds protocol-specific error scenes with unique names", () => {
  const e = http();
  const inline = createScene("INLINE_ERROR", "NDB", e.scenes, [], null);
  assert.deepEqual(inline.inlineError, { msg_code: -1, msg: "自定义错误" });
  const ref = createScene("ERROR_REF", "HTTP", e.scenes, [{ id: "t", name: "业务失败", protocol: "HTTP" }], null);
  assert.equal(ref.errorTemplateId, "t");
  assert.equal(ref.name, "业务失败 2");
  const custom = createScene("CUSTOM_DATA", "HTTP", e.scenes, [], { a: 1 });
  assert.deepEqual(custom.data, { a: 1 });
});

test("rule reordering keeps bounds", () => {
  assert.deepEqual(moveItem([1, 2, 3], 0, 1), [2, 1, 3]);
  assert.deepEqual(moveItem([1, 2, 3], 0, -1), [1, 2, 3]);
});

test("NDB fault and regex validators mirror the server rules", () => {
  assert.equal(ndbFaultIssue({ msg_code: -48, msg: "库不存在!" }), null);
  assert.match(ndbFaultIssue({ msg_code: 48, msg: "x" })!, /负整数/);
  assert.match(ndbFaultIssue({ msg_code: -1, msg: " " })!, /文案/);
  assert.equal(ndbFaultIssue({ action: "disconnect" }), null);
  assert.equal(regexIssue(http().conditionRules), null);
  const risky = [{ enabled: true, sceneId: "e", conditions: [{ source: "query" as const, key: "a", operator: "regex" as const, value: "(a+)+$" }] }];
  assert.match(regexIssue(risky)!, /被拦截/);
});

test("patchFault zeroes residual delayMs when switching away from delay action", () => {
  const delayed = { action: "delay" as const, delayMs: 3500, status: 504 };
  assert.deepEqual(patchFault(delayed, { action: "return" }), { action: "return", delayMs: 0, status: 504 });
  assert.deepEqual(patchFault(delayed, { action: "disconnect" }), { action: "disconnect", delayMs: 0, status: 504 });
  assert.deepEqual(patchFault({ action: "delay", delayMs: 2000, msg_code: -1, msg: "err" }, { action: "hang" }), {
    action: "hang",
    delayMs: 0,
    msg_code: -1,
    msg: "err",
  });
  assert.deepEqual(patchFault({ action: "return", status: 500 }, { action: "delay" }), { action: "delay", status: 500 });
  assert.deepEqual(patchFault(delayed, { delayMs: 1200 }), { action: "delay", delayMs: 1200, status: 504 });
});

const kline = (patch: Partial<HumanTable> = {}): HumanTable => ({
  fields: [
    { name: "Date", type: "dd" },
    { name: "Open", type: "x2" },
    { name: "High", type: "x2" },
    { name: "Low", type: "x2" },
    { name: "Close", type: "x2" },
  ],
  rows: [],
  adjust: [{ date: "20260620", factor: 1.02 }],
  ...patch,
});

test("adjust precondition requires a leading date column and OHLC", () => {
  assert.equal(adjustIssue(kline()), null);
  assert.equal(adjustIssue(kline({ adjust: undefined, fields: [] })), null);
  assert.match(adjustIssue(kline({ fields: kline().fields.filter((f) => f.name !== "Close") }))!, /Close/);
  assert.match(adjustIssue(kline({ fields: [{ name: "Code", type: "t" }, ...kline().fields] }))!, /首列/);
  assert.match(adjustIssue(kline({ adjust: [{ date: "20260620", factor: 0 }] }))!, /正数/);
});

test("NDB columns, cells and table modes", () => {
  assert.ok(validType("x2!") && validType("g2.246") && validType("tms") && !validType("x22"));
  assert.match(columnIssue([{ name: "A", type: "t" }, { name: "A", type: "t" }])!, /重复/);
  assert.equal(parseNdbCell("x2", "12.30"), 12.3);
  assert.equal(parseNdbCell("dd", "20261202"), "20261202");
  assert.deepEqual(parseNdbCell("ti", "[[930,1130]]"), [[930, 1130]]);
  assert.deepEqual(parseNdbCell("ta", "a,b"), ["a", "b"]);
  const t = kline();
  assert.deepEqual(Object.keys(tablesOf("MULTI", t)), ["Table1"]);
  assert.deepEqual(tablesOf("SINGLE", { tables: { Trend: t } }), { "": t });
  assert.deepEqual(fromTables("MULTI", { Trend: t }), { tables: { Trend: t } });
});

test("ndbSaveIssue blocks invalid tables and inline faults", () => {
  const e: NdbEndpoint = {
    id: "n1",
    name: "日K",
    groupId: "default",
    mockEnabled: true,
    mode: "SQL",
    target: "md.quote/day",
    features: {},
    priority: 0,
    returnAll: false,
    tableMode: "SINGLE",
    scenes: [{ id: "n", name: "默认", isDefault: true, type: "CUSTOM_DATA", data: kline() as never }],
    activeSceneId: "n",
    conditionRules: [],
  };
  assert.equal(ndbSaveIssue(e), null);
  assert.match(ndbSaveIssue({ ...e, target: " " })!, /目标/);
  const broken = { ...e, scenes: [{ ...e.scenes[0], data: kline({ fields: kline().fields.slice(1) }) as never }] };
  assert.match(ndbSaveIssue(broken)!, /复权/);
  const fault = { ...e, scenes: [...e.scenes, { id: "x", name: "坏", type: "INLINE_ERROR" as const, inlineError: { msg_code: 1 }, data: null }] };
  assert.match(ndbSaveIssue(fault)!, /负整数/);
});

const log = (patch: Partial<CaptureLog>): CaptureLog => ({
  id: "1",
  timestamp: "2026-12-02T10:40:12.408Z",
  protocol: "HTTP",
  clientIp: "127.0.0.1",
  target: "GET /a",
  request: {},
  category: "mock",
  status: 200,
  durationMs: 3,
  preview: "",
  ...patch,
});

test("capture tones dual-encode categories with text prefixes", () => {
  assert.deepEqual(captureTone(log({})), { tone: "mock", label: "[MOCK]" });
  assert.deepEqual(captureTone(log({ status: 500 })), { tone: "err", label: "[ERR]" });
  assert.deepEqual(captureTone(log({ category: "proxy" })), { tone: "proxy", label: "[PROXY]" });
  assert.deepEqual(captureTone(log({ category: "validation", status: 400 })), { tone: "err", label: "[400]" });
});

test("appendLog keeps newest first, dedupes and caps the buffer", () => {
  let list: CaptureLog[] = [];
  for (let i = 0; i < 5; i++) list = appendLog(list, log({ id: String(i) }), 3);
  assert.deepEqual(list.map((l) => l.id), ["4", "3", "2"]);
  assert.equal(appendLog(list, log({ id: "4" }), 3), list);
});

test("mergeLogs reconciles reconnect gap newest-first with deduplication and limit", () => {
  const l1 = log({ id: "1", timestamp: "2026-12-03T01:00:01.000Z" });
  const l2 = log({ id: "2", timestamp: "2026-12-03T01:00:02.000Z" });
  const l3 = log({ id: "3", timestamp: "2026-12-03T01:00:03.000Z" });
  const l4 = log({ id: "4", timestamp: "2026-12-03T01:00:04.000Z" });

  const merged = mergeLogs([l4, l1], [l3, l2, l1]);
  assert.deepEqual(merged.map((l) => l.id), ["4", "3", "2", "1"]);

  const capped = mergeLogs([l4, l1], [l3, l2, l1], 3);
  assert.deepEqual(capped.map((l) => l.id), ["4", "3", "2"]);

  const sameMs = "2026-12-03T01:00:05.000Z";
  const noOverlapFull = mergeLogs(
    [log({ id: "old-2", timestamp: sameMs }), log({ id: "old-1", timestamp: sameMs })],
    [log({ id: "srv-4", timestamp: sameMs }), log({ id: "srv-3", timestamp: sameMs })],
    2,
  );
  assert.deepEqual(noOverlapFull.map((l) => l.id), ["srv-4", "srv-3"]);

  const noOverlapInFlight = mergeLogs(
    [log({ id: "live-5", timestamp: "2026-12-03T01:00:05.001Z" }), log({ id: "old-1", timestamp: sameMs })],
    [log({ id: "srv-4", timestamp: sameMs }), log({ id: "srv-3", timestamp: sameMs })],
    2,
  );
  assert.deepEqual(noOverlapInFlight.map((l) => l.id), ["live-5", "srv-4"]);

  const underLimitOrder = mergeLogs(
    [log({ id: "live-head", timestamp: sameMs }), log({ id: "srv-2", timestamp: sameMs }), log({ id: "local-tail", timestamp: sameMs })],
    [log({ id: "srv-3", timestamp: sameMs }), log({ id: "srv-2", timestamp: sameMs })],
    5,
  );
  assert.deepEqual(underLimitOrder.map((l) => l.id), ["live-head", "srv-3", "srv-2", "local-tail"]);

  const outOfOrder = mergeLogs([l1, l4], [l3, l2], 4);
  assert.deepEqual(outOfOrder.map((l) => l.id), ["4", "3", "2", "1"]);

  const seqSameMs = mergeLogs(
    [
      log({ id: "evicted-seq-1", timestamp: sameMs, seq: 1 }),
      log({ id: "inflight-seq-6", timestamp: sameMs, seq: 6 }),
    ],
    [
      log({ id: "srv-seq-5", timestamp: sameMs, seq: 5 }),
      log({ id: "srv-seq-4", timestamp: sameMs, seq: 4 }),
      log({ id: "srv-seq-3", timestamp: sameMs, seq: 3 }),
    ],
    3,
  );
  assert.deepEqual(seqSameMs.map((l) => l.id), ["inflight-seq-6", "srv-seq-5", "srv-seq-4"]);

  const restartCrossEpoch = mergeLogs(
    [log({ id: "prev-epoch-high-seq", timestamp: "2026-12-03T01:00:01.000Z", seq: 500 })],
    [
      log({ id: "new-epoch-2", timestamp: "2026-12-03T01:00:02.000Z", seq: 2 }),
      log({ id: "new-epoch-1", timestamp: "2026-12-03T01:00:02.000Z", seq: 1 }),
    ],
    5,
  );
  assert.deepEqual(restartCrossEpoch.map((l) => l.id), ["new-epoch-2", "new-epoch-1", "prev-epoch-high-seq"]);
});

test("gatewayAddresses and gatewayPorts prefer public addresses and mapped ports", () => {
  const fromAddresses = gatewayAddresses({
    ports: { admin: 3000, http: 3001, ndb: 3002 },
    publicPorts: { http: 13001, ndb: 13002 },
    addresses: { http: "http://10.8.0.5:13001", ndb: "ws://10.8.0.5:13002" },
  });
  assert.deepEqual(fromAddresses, { http: "http://10.8.0.5:13001", ndb: "ws://10.8.0.5:13002" });
  assert.deepEqual(
    gatewayPorts({
      ports: { admin: 3000, http: 3001, ndb: 3002 },
      publicPorts: { http: 13001, ndb: 13002 },
    }),
    { http: 13001, ndb: 13002 },
  );
  assert.deepEqual(
    gatewayAddresses(
      {
        ports: { admin: 3000, http: 3001, ndb: 3002 },
        publicPorts: { http: 18081, ndb: 18082 },
      },
      "mock.internal",
    ),
    { http: "http://mock.internal:18081", ndb: "ws://mock.internal:18082" },
  );
  assert.deepEqual(gatewayPorts(null), { http: 3001, ndb: 3002 });
});

test("save shortcut and theme resolution", () => {
  assert.ok(isSaveShortcut({ key: "s", metaKey: true, ctrlKey: false }));
  assert.ok(isSaveShortcut({ key: "S", metaKey: false, ctrlKey: true }));
  assert.ok(!isSaveShortcut({ key: "s", metaKey: false, ctrlKey: false }));
  assert.equal(resolveTheme(null), "light");
  assert.equal(resolveTheme("dark"), "dark");
  assert.equal(resolveTheme("purple"), "light");
});

test("compactJson keeps primitive arrays on one line and round-trips", () => {
  const value = { field: [["Code", "t"]], data: [[1, 2, 3]], info: { rows: 1 } };
  const text = compactJson(value);
  assert.ok(text.includes('["Code", "t"]'));
  assert.ok(text.includes("[1, 2, 3]"));
  assert.deepEqual(JSON.parse(text), value);
  assert.equal(compactJson([]), "[]");
  const parsed = parseJsonText("{bad");
  assert.equal(parsed.ok, false);
});
