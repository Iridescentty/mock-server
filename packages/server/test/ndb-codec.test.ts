import test from "node:test";
import assert from "node:assert/strict";
import {
  encodeFrame,
  decodeFrame,
  dictionary,
  login,
} from "../dist/ndb-codec/frame.js";
import {
  encodeTable,
  decodeTable,
  wireData,
  decodeData,
  errorTable,
} from "../dist/ndb-codec/table.js";
import { sdkSource, sandbox } from "./sdk.ts";
import { row, human } from "./tables.ts";
test("typed rows and reversible market encodings", () => {
  const t = encodeTable(human),
    v = Object.fromEntries(t.field.map(([name], i) => [name, t.data[0][i]]));
  assert.deepEqual(t.field[0], ["Code", "t", null, 1]);
  assert.equal(v.Last, 1230);
  assert.deepEqual(t.flgs, [
    [96, 15],
    [10, 15],
    [0, 15],
    [64, 15],
  ]);
  assert.equal(v.Month, 20261201 - 18980101);
  assert.equal(v.Year, 2026);
  assert.equal(v.Session[0][1], 19800);
  assert.deepEqual(v.Prices, [103000, -2000]);
  assert.deepEqual(v.Chart, [3, 0, 1, [4, 22, 2]]);
  const back = decodeTable(t);
  assert.equal(back.rows[0].Last, 12.3);
  assert.equal(back.rows[0].Millis, row.Millis);
  assert.deepEqual(back.rows[0].Prices, row.Prices);
  assert.deepEqual(encodeTable(back), t);
  for (const type of ["tm", "ts", "tms"])
    assert.throws(
      () =>
        encodeTable({
          fields: [{ name: "v", type }],
          rows: [{ v: "2010-01-01 00:00:00" }],
        }),
      /哨兵/,
    );
  for (const [type, first, tick] of [
    ["ts", "2010-01-01 00:00:00.999", 1000],
    ["tm", "2010-01-01 00:00:59.999", 60000],
    ["tms", "2010-01-01 00:00:00.000", 1],
  ]) {
    const fields = [{ name: "v", type }];
    assert.throws(
      () => encodeTable({ fields, rows: [{ v: first }] }),
      /零偏移/,
    );
    const wire = encodeTable({
      fields,
      rows: [{ v: 1262275199999 }, { v: 1262275200000 + tick }, { v: null }],
    });
    assert.deepEqual(wire.data, [[-1], [1], [null]]);
    wire.data[0] = [0];
    assert.equal(decodeTable(wire).rows[0].v, null);
    assert.equal(decodeTable(wire).rows[2].v, null);
  }
  assert.throws(() =>
    encodeTable({ fields: [{ name: "v", type: "dy!" }], rows: [] }),
  );
  const k = {
    fields: [
      { name: "date", type: "dd" },
      ...["Open", "High", "Low", "Close"].map((name) => ({ name, type: "x4" })),
    ],
    rows: [],
    adjust: [
      { date: "20260103", factor: 1.25 },
      { date: "20260102", factor: 1.1 },
    ],
  };
  assert.deepEqual(encodeTable(k).adjust, [
    [20260102 - 18980101, 1.1],
    [1, 0.15],
  ]);
  assert.deepEqual(encodeTable(k).factor.table.data, [
    [20260102 - 18980101, 1100000],
    [20260103 - 18980101, 1250000],
  ]);
  assert.throws(() => encodeTable({ ...k, fields: k.fields.slice(1) }));
  assert.throws(() => encodeTable({ ...k, fields: k.fields.slice(0, -1) }));
  const multi = wireData("MULTI", { tables: { Trend: human, Today: k } });
  assert.deepEqual(multi.data, [["Trend"], ["Today"]]);
  assert.deepEqual(decodeData(multi).data.tables.Trend, back);
  assert.equal(errorTable("db", -48, "库不存在!").field, undefined);
});
test("binary frames interoperate with the archived decoder and encoder", () => {
  const b = login({}).b;
  assert.ok(!b.includes("="));
  assert.deepEqual(JSON.parse(Buffer.from(b, "base64")).k, dictionary);
  const packet = {
    type: "queryResult",
    gid: { fm: "1" },
    result: [{ table: encodeTable(human) }],
  };
  const dict = [...dictionary, [1, "PREFIX"], [2, "SUFFIX"], [3, "<{", "}>"]];
  const frame = encodeFrame(packet, dict);
  assert.ok(Buffer.isBuffer(frame));
  assert.deepEqual(decodeFrame(frame, dict), packet);
  assert.equal(typeof encodeFrame({ a: 'a"b' }, dict), "string");
  assert.deepEqual(
    decodeFrame(encodeFrame([{ key: "PREFIXabc" }, {}], dict, true), dict),
    [{ key: "PREFIXabc" }, {}],
  );
  if (sdkSource()) {
    const ctx = sandbox(true),
      codec = new ctx.NDBCLIAPI.WireCodec(dict);
    assert.deepEqual(JSON.parse(codec.decompress_json(frame)), packet);
    const request = [
      {
        gid: { id: 1 },
        param: ["PREFIXabc", "abcSUFFIX", "<{value}>", -44.55, null, {}, []],
      },
    ];
    const uplink = Buffer.from(codec.compress_json(JSON.stringify(request)));
    assert.deepEqual(decodeFrame(uplink, dict), request);
    const values = ctx.NDBCLIAPI.decodeRows(
      structuredClone(packet.result[0].table),
    )[0];
    assert.equal(values[3], 12.3);
    assert.equal(values[12], Date.parse("2026-12-02T09:30:00.123+08:00"));
  }
});

test("column-oriented upstream recording expands runs, row deltas and changing precision", () => {
  const recorded = decodeTable({
    info: { rank: "col", rows: 3, compressed: 1 },
    field: [
      ["Code", "t"],
      ["Last", "x4!"],
      ["Date", "dd"],
    ],
    flgs: [[0, [2, 96]]],
    data: [[[3, "A"]], [123000, 1000, -2], [20261201 - 18980101, 1, 1]],
  });
  assert.deepEqual(
    recorded.rows.map((r) => r.Last),
    [12.3, 12.4, 12.38],
  );
  assert.deepEqual(
    recorded.rows.map((r) => r.Date),
    ["20261201", "20261202", "20261203"],
  );
  assert.throws(() =>
    decodeTable({
      info: { rank: "col", rows: 2 },
      field: [["x", "t"]],
      data: [[[9000000, "A"]]],
    }),
  );
});
