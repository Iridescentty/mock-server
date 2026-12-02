import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseCell, parseClipboard, pasteMatrix } from "../src/state/table.ts";
import { parseNdbCell, validType } from "../src/state/ndb.ts";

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

test("docker-compose forwards upstream override environment variables", () => {
  const compose = readFileSync(resolve(import.meta.dirname, "../../../docker-compose.yml"), "utf8");
  for (const envName of ["HTTP_UPSTREAM_URL", "NDB_UPSTREAM_URL", "EOLINK_URL"]) {
    assert.ok(compose.includes(envName), "missing env passthrough: " + envName);
  }
});
