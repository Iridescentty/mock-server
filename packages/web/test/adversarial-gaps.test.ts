import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseCell, parseClipboard, pasteMatrix } from "../src/state/table.ts";
import { parseNdbCell, ndbSaveIssue, validType } from "../src/state/ndb.ts";
import { mergeLogs } from "../src/state/scenes.ts";
import type { CaptureLog } from "@mock-server/shared";

test("clipboard and cell parsers handle edge-case inputs without data loss", () => {
  assert.deepEqual(parseClipboard("a\t\tc\n1\t2\t"), [
    ["a", "", "c"],
    ["1", "2", ""],
  ]);
  assert.deepEqual(parseCell("Array<Number>", "1, 2.5, bad"), [1, 2.5, "bad"]);
  assert.deepEqual(parseCell("Object", ""), {});
  assert.equal(parseCell("Null", "null"), null);
  assert.equal(parseCell("Boolean", "true"), true);

  const grown = pasteMatrix(
    [],
    [
      { key: "code", type: "String" },
      { key: "vol", type: "Number" },
    ],
    1,
    0,
    [["600000.SH", "100"]],
    (col, text) => parseCell(col.type as "String" | "Number", text),
  );
  assert.equal(grown.length, 2);
  assert.deepEqual(grown[0], { code: "", vol: "" });
  assert.deepEqual(grown[1], { code: "600000.SH", vol: 100 });

  assert.equal(validType("dy!"), false);
  assert.equal(validType("ti!"), true);
  assert.deepEqual(parseNdbCell("vx4", "[10.12,10.25]"), [10.12, 10.25]);
});

test("docker-compose forwards upstream override environment variables and honors explicit PUBLIC_*_PORT", () => {
  const compose = readFileSync(resolve(import.meta.dirname, "../../../docker-compose.yml"), "utf8");
  for (const envName of ["HTTP_UPSTREAM_URL", "NDB_UPSTREAM_URL", "EOLINK_URL"]) {
    assert.ok(compose.includes(envName), "missing env passthrough: " + envName);
  }
  assert.match(compose, /PUBLIC_HTTP_PORT:\s*\$\{PUBLIC_HTTP_PORT:-\$\{HTTP_GATEWAY_PORT:-3001\}\}/);
  assert.match(compose, /PUBLIC_NDB_PORT:\s*\$\{PUBLIC_NDB_PORT:-\$\{NDB_GATEWAY_PORT:-3002\}\}/);
});

test("mergeLogs retains full server snapshot at limit boundary even when evicted entries share the same millisecond", () => {
  const mk = (id: string, ts: string): CaptureLog => ({
    id,
    timestamp: ts,
    protocol: "HTTP",
    clientIp: "127.0.0.1",
    target: "/" + id,
    request: {},
    category: "mock",
    status: 200,
    durationMs: 1,
    preview: "",
  });
  const sameMs = "2026-12-03T05:00:00.100Z";
  const current = [mk("keep-3", sameMs), mk("evicted-2", sameMs), mk("evicted-1", sameMs)];
  const incoming = [mk("keep-5", sameMs), mk("keep-4", sameMs), mk("keep-3", sameMs)];
  const merged = mergeLogs(current, incoming, 3);
  assert.deepEqual(
    merged.map((l) => l.id),
    ["keep-5", "keep-4", "keep-3"],
  );
  const withInFlightHead = mergeLogs([mk("inflight-6", "2026-12-03T05:00:00.101Z"), ...current], incoming, 3);
  assert.deepEqual(
    withInFlightHead.map((l) => l.id),
    ["inflight-6", "keep-5", "keep-4"],
  );
  const disjointSameMsInFlight = mergeLogs(
    [{ ...mk("sse-live-6", sameMs), seq: 6 }],
    [
      { ...mk("keep-5", sameMs), seq: 5 },
      { ...mk("keep-4", sameMs), seq: 4 },
      { ...mk("keep-3", sameMs), seq: 3 },
    ],
    3,
  );
  assert.deepEqual(
    disjointSameMsInFlight.map((l) => l.id),
    ["sse-live-6", "keep-5", "keep-4"],
  );
  const disjointSeqlessSingleInFlight = mergeLogs([mk("sse-live-no-seq", sameMs)], incoming, 3);
  assert.deepEqual(
    disjointSeqlessSingleInFlight.map((l) => l.id),
    ["sse-live-no-seq", "keep-5", "keep-4"],
  );
});

test("ndbSaveIssue validates unsafe regexes inside features.params", () => {
  const issue = ndbSaveIssue({
    id: "n-regex",
    name: "参数正则校验",
    groupId: "default",
    mockEnabled: true,
    mode: "OPENAPI",
    target: "QuoteFn",
    features: {
      params: [{ source: "param", key: "1", operator: "regex", value: "([a-z]+)+" }],
    },
    priority: 0,
    returnAll: false,
    tableMode: "SINGLE",
    scenes: [
      {
        id: "d",
        name: "默认",
        isDefault: true,
        type: "CUSTOM_DATA",
        data: { fields: [{ name: "Code", type: "t" }], rows: [] } as never,
      },
    ],
    activeSceneId: "d",
    conditionRules: [],
  });
  assert.match(issue ?? "", /正则/);
});
