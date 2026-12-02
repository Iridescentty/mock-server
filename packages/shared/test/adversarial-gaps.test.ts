import test from "node:test";
import assert from "node:assert/strict";
import {
  wrap,
  parseEnvelope,
  matchRoute,
  safeRegex,
} from "../dist/index.js";
import type { EnvelopePreset, HttpEndpoint } from "../dist/index.js";

test("custom paged envelope round-trips with nested and root mount paths", () => {
  const rows = [
    { code: "600519.SH", price: 1672 },
    { code: "000001.SZ", price: 10.55 },
  ];
  const nestedPaged: EnvelopePreset = {
    id: "custom-paged-nested",
    name: "自定义嵌套分页",
    mode: "PAGED_CONTENT",
    mountPath: "data.items",
    skeleton: { status: 200, message: "OK" },
  };
  const wrappedNested = wrap(nestedPaged, rows, { pageNo: 2, pageSize: 50, total: 128 });
  const parsedNested = parseEnvelope(nestedPaged, wrappedNested);
  assert.equal(parsedNested.conflict, false);
  assert.deepEqual(parsedNested.data, rows);
  assert.deepEqual(parsedNested.page, { pageNo: 2, pageSize: 50, total: 128 });

  const rootPaged: EnvelopePreset = {
    id: "custom-paged-root",
    name: "顶层分页",
    mode: "PAGED_CONTENT",
    mountPath: "items",
    skeleton: { ok: true },
  };
  const wrappedRoot = wrap(rootPaged, rows, { pageNo: 1, pageSize: 10 });
  const parsedRoot = parseEnvelope(rootPaged, wrappedRoot);
  assert.equal(parsedRoot.conflict, false);
  assert.deepEqual(parsedRoot.data, rows);
  assert.deepEqual(parsedRoot.page, { pageNo: 1, pageSize: 10, total: 2 });
});

test("route tie-breaking decodes URI segments and rejects unsafe regexes", () => {
  const endpoints = [
    { id: "1", path: "/quote/{a}/{b}", method: "GET", mockEnabled: true },
    { id: "2", path: "/quote/{a}/detail", method: "GET", mockEnabled: true },
    { id: "3", path: "/quote/stock/{id}", method: "GET", mockEnabled: true },
  ] as HttpEndpoint[];

  const hit = matchRoute(endpoints, "GET", "/quote/stock/%E8%B4%B5%E5%B7%9E");
  assert.equal(hit?.endpoint.id, "3");
  assert.equal(hit?.params.id, "贵州");

  const tie = matchRoute(endpoints.slice(0, 2), "GET", "/quote/etf/detail");
  assert.equal(tie?.endpoint.id, "2");

  for (const unsafe of [
    "([a-z]+)+",
    "(foo|foobar)+",
    "([a\\]]+)+",
    "(a)\\1",
    "(?=abc)abc",
    "x".repeat(257),
    "a+a+$",
    ".*.*x",
    "\\w+\\d+!",
  ]) {
    assert.throws(() => safeRegex(unsafe), unsafe);
  }
  assert.ok(safeRegex("x".repeat(256)).test("x".repeat(256)));
  assert.ok(safeRegex("^(?:SH|SZ)[0-9]{6}$").test("SH600519"));
  assert.ok(safeRegex("^[0-9]{6}\\.(?:SH|SZ|BJ)$").test("600519.SH"));
});
