import { test } from "node:test";
import assert from "node:assert/strict";
import type { EndpointScene, EnvelopePreset, Field, HttpEndpoint, Json } from "@mock-server/shared";
import { envelopes as builtinEnvelopes, parseEnvelope } from "@mock-server/shared";
import {
  CONFLICT_FALLBACK_ENVELOPE_ID,
  addField,
  alignCustomScenes,
  applyParsedResult,
  editTargets,
  fieldAt,
  normalizeRoot,
  parseCell,
  parseClipboard,
  pasteMatrix,
  priceTone,
  removeField,
} from "../src/state/table.ts";

const schema: Field = {
  key: "",
  type: "Object",
  children: [
    { key: "tradeDate", type: "String" },
    { key: "list", type: "List<Object>", children: [{ key: "code", type: "String" }] },
  ],
};

test("parseClipboard reads Excel TSV with quoted multiline cells", () => {
  assert.deepEqual(parseClipboard("a\tb\r\nc\td\r\n"), [
    ["a", "b"],
    ["c", "d"],
  ]);
  assert.deepEqual(parseClipboard('"x\ny"\t"say ""hi"""'), [["x\ny", 'say "hi"']]);
  assert.deepEqual(parseClipboard("single"), [["single"]]);
});

test("pasteMatrix fills from the anchor cell and grows rows", () => {
  const cols = [
    { key: "code", type: "String" },
    { key: "last", type: "Number" },
  ];
  const parse = (c: { type: string }, t: string) => (c.type === "Number" && t !== "" ? Number(t) : t);
  const rows = pasteMatrix([{ code: "A", last: 1 }], cols, 0, 0, [
    ["600519.SH", "1672"],
    ["300750.SZ", "273.35"],
  ], parse);
  assert.deepEqual(rows, [
    { code: "600519.SH", last: 1672 },
    { code: "300750.SZ", last: 273.35 },
  ]);
  const offset = pasteMatrix([{ code: "A", last: 1 }], cols, 0, 1, [["9", "ignored"]], parse);
  assert.deepEqual(offset, [{ code: "A", last: 9 }]);
});

test("parseCell coerces by field type and keeps non-numeric text", () => {
  assert.equal(parseCell("Number", "12.5"), 12.5);
  assert.equal(parseCell("Number", "abc"), "abc");
  assert.equal(parseCell("Boolean", "false"), false);
  assert.equal(parseCell("Null", ""), null);
  assert.deepEqual(parseCell("Array<String>", "a, b"), ["a", "b"]);
  assert.deepEqual(parseCell("List<Object>", '[{"a":1}]'), [{ a: 1 }]);
  assert.equal(parseCell("String", "1520.00"), "1520.00");
});

test("addField creates a column on nested lists with type defaults", () => {
  const data = { tradeDate: "20261202", list: [{ code: "A" }, { code: "B" }] };
  const r = addField(schema, data, ["list"], "turnoverRate", "Number");
  assert.deepEqual(fieldAt(r.schema, ["list"])?.children?.map((c) => c.key), ["code", "turnoverRate"]);
  assert.deepEqual(r.data, { tradeDate: "20261202", list: [{ code: "A", turnoverRate: 0 }, { code: "B", turnoverRate: 0 }] });
  const obj = addField(schema, data, [], "rows", "List<Object>");
  assert.deepEqual((obj.data as Record<string, unknown>).rows, []);
  assert.equal(fieldAt(obj.schema, ["rows"])?.type, "List<Object>");
  assert.throws(() => addField(schema, data, [], "tradeDate", "String"), /已存在/);
  assert.throws(() => addField(schema, data, [], "bad key", "String"), /字段名/);
});

test("removeField strips the key from schema and every row", () => {
  const data = { tradeDate: "x", list: [{ code: "A", extra: 1 }] };
  const withExtra = addField(schema, { ...data, list: [{ code: "A" }] }, ["list"], "extra", "Number");
  const r = removeField(withExtra.schema, data, ["list"], "extra");
  assert.deepEqual(r.data, { tradeDate: "x", list: [{ code: "A" }] });
  assert.deepEqual(fieldAt(r.schema, ["list"])?.children?.map((c) => c.key), ["code"]);
});

test("editTargets lists the root object and nested grids", () => {
  assert.deepEqual(
    editTargets(schema).map((t) => t.path.join(".")),
    ["", "list"],
  );
  assert.equal(normalizeRoot(undefined, []).type, "List<Object>");
  assert.equal(normalizeRoot({ key: "", type: "String" }, {}).type, "Object");
});

test("priceTone reads explicit sign prefixes only", () => {
  assert.equal(priceTone("+10.00%"), "up");
  assert.equal(priceTone("-9.98%"), "down");
  assert.equal(priceTone(-1), "down");
  assert.equal(priceTone("1520.00"), "");
});

test("alignCustomScenes synchronizes sibling CUSTOM_DATA scenes whenever schema changes", () => {
  const scenes: EndpointScene[] = [
    { id: "s1", name: "默认正常回包", isDefault: true, type: "CUSTOM_DATA", data: { tradeDate: "20261202", list: [{ code: "600519.SH" }] } },
    { id: "s2", name: "涨停边界", type: "CUSTOM_DATA", data: { tradeDate: "20261203", list: [{ code: "300750.SZ" }] } },
    { id: "err", name: "系统繁忙", type: "ERROR_REF", errorTemplateId: "t1", data: null },
  ];
  const added = addField(schema, scenes[0].data, ["list"], "turnoverRate", "Number");
  const afterAdd = alignCustomScenes(scenes, "s1", { data: added.data }, added.schema);
  assert.deepEqual(afterAdd[0].data, { tradeDate: "20261202", list: [{ code: "600519.SH", turnoverRate: 0 }] });
  assert.deepEqual(afterAdd[1].data, { tradeDate: "20261203", list: [{ code: "300750.SZ", turnoverRate: 0 }] });
  assert.equal(afterAdd[2].data, null);

  const removed = removeField(added.schema, afterAdd[0].data, ["list"], "code");
  const afterRemove = alignCustomScenes(afterAdd, "s1", { data: removed.data }, removed.schema);
  assert.deepEqual(afterRemove[0].data, { tradeDate: "20261202", list: [{ turnoverRate: 0 }] });
  assert.deepEqual(afterRemove[1].data, { tradeDate: "20261203", list: [{ turnoverRate: 0 }] });

  const rowOnly = alignCustomScenes(afterRemove, "s1", { data: { tradeDate: "20990101", list: [{ turnoverRate: 9.5 }] } });
  assert.deepEqual(rowOnly[0].data, { tradeDate: "20990101", list: [{ turnoverRate: 9.5 }] });
  assert.deepEqual(rowOnly[1].data, { tradeDate: "20261203", list: [{ turnoverRate: 0 }] });
});

test("envelope conflict fallback switches to none and preserves full quote4j root structure", () => {
  const customEnvelope: EnvelopePreset = {
    id: "payload-items",
    name: "Payload 列表包壳",
    mode: "MOUNT_PATH",
    mountPath: "payload.items",
    skeleton: { ok: true, payload: { items: [] } },
  };
  const pasted: Json = { code: 0, message: "SUCCESS", result: { symbol: "600519.SH" } };
  const initialParse = parseEnvelope(customEnvelope, pasted);
  assert.equal(initialParse.conflict, true);

  const noneEnvelope = builtinEnvelopes.find((e) => e.id === CONFLICT_FALLBACK_ENVELOPE_ID)!;
  const fallbackParse = parseEnvelope(noneEnvelope, pasted);
  assert.equal(fallbackParse.conflict, false);

  const draft: HttpEndpoint = {
    id: "h-custom",
    name: "自定义包壳接口",
    groupId: "default",
    mockEnabled: true,
    method: "GET",
    path: "/custom/quote",
    validateRequired: false,
    params: [],
    envelopeId: customEnvelope.id,
    schema: { key: "", type: "List<Object>", children: [{ key: "id", type: "String" }] },
    scenes: [
      { id: "s1", name: "默认正常回包", isDefault: true, type: "CUSTOM_DATA", data: [{ id: "1" }] },
      { id: "s2", name: "备选数据", type: "CUSTOM_DATA", data: [{ id: "2" }] },
    ],
    activeSceneId: "s1",
    conditionRules: [],
  };

  const next = applyParsedResult(draft, "s1", fallbackParse, CONFLICT_FALLBACK_ENVELOPE_ID);
  assert.equal(next.envelopeId, "none");
  assert.deepEqual(next.schema.children?.map((c) => c.key), ["code", "message", "result"]);
  assert.deepEqual(next.scenes[0].data, pasted);
  assert.deepEqual(next.scenes[1].data, { code: 0, message: "", result: { symbol: "" } });
});
