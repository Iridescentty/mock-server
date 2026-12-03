import test from "node:test";
import assert from "node:assert/strict";
import {
  envelopes,
  wrap,
  parseEnvelope,
  generateRows,
  matchRoute,
  routeKey,
  safeRegex,
} from "../dist/index.js";
test("envelope round trips and pagination overrides", () => {
  const data = [
    { x: 1, y: "a" },
    { x: 2, y: "b" },
  ];
  for (const preset of envelopes)
    assert.deepEqual(parseEnvelope(preset, wrap(preset, data)).data, data);
  assert.deepEqual(wrap(envelopes[1], data).result, {
    field: ["x", "y"],
    record: [
      [1, "a"],
      [2, "b"],
    ],
  });
  assert.equal(wrap(envelopes[2], data).result.total, 2);
  assert.equal(wrap(envelopes[2], data, { total: 19 }).result.total, 19);
  assert.ok(parseEnvelope(envelopes[0], data).conflict);
  assert.ok(parseEnvelope(envelopes[0], { code: -1, result: [] }).outerChanged);
});
test("market row invariants over the supported interval", () => {
  const fields =
    "LowLimit Low Open Last Close High HighLimit MainInflowAmount MainOutflowAmount MainNetInflowAmount"
      .split(" ")
      .map((key) => ({ key, type: "Number" }));
  for (const r of generateRows(fields, 500)) {
    for (const v of [r.Open, r.Last, r.Close])
      assert.ok(
        r.LowLimit <= r.Low &&
          r.Low <= v &&
          v <= r.High &&
          r.High <= r.HighLimit,
      );
    assert.equal(
      r.MainInflowAmount - r.MainOutflowAmount,
      r.MainNetInflowAmount,
    );
  }
  for (const n of [0, 501]) assert.throws(() => generateRows(fields, n));
});
test("enabled route precedence and expression validation", () => {
  const routes = ["/a/{id}", "/{p}/b", "/a/b"].map((path, i) => ({
    path,
    method: i === 2 ? "ANY" : "GET",
    mockEnabled: true,
  }));
  assert.equal(matchRoute(routes, "GET", "/a//b/").endpoint, routes[2]);
  routes[2].mockEnabled = false;
  assert.equal(matchRoute(routes, "GET", "/a/b").endpoint, routes[0]);
  assert.equal(routeKey("GET", "/a/{id}/?x"), routeKey("GET", "/a/{key}"));
  for (const s of ["(a+)+", "a".repeat(257), "(a|aa)*", "["])
    assert.throws(() => safeRegex(s));
  assert.ok(safeRegex("^sample[0-9]+$").test("sample2"));
});
