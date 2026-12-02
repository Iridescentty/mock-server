import { human, row } from "./tables.ts";
import test from "node:test";
import assert from "node:assert/strict";
import WebSocket from "ws";
import { once } from "node:events";
import { fixture } from "./support.ts";
import { sdkSource, sandbox } from "./sdk.ts";
import { decodeTable } from "../dist/ndb-codec/table.js";
import {
  encodeFrame,
  decodeFrame,
  readDictionary,
} from "../dist/ndb-codec/frame.js";
test(
  (sdkSource() ? "archived H5 client" : "portable reference client") +
    " logs in, reads bars and receives table errors",
  { timeout: 8000 },
  async (t) => {
    const { ports, api } = await fixture(t),
      url = "ws://127.0.0.1:" + ports.ndb;
    await api("system-config", "PUT", { ndbProxyEnabled: false });
    const e = await api("ndb-endpoints", "POST", {
      name: "日线",
      target: "md.quote/day",
      data: {
        fields: [
          { name: "Date", type: "dd" },
          ...["Open", "High", "Low", "Close"].map((name) => ({
            name,
            type: "x4!",
          })),
        ],
        rows: [
          { Date: "20261202", Open: 12.3, High: 13.2, Low: 11.4, Close: 12.8 },
        ],
        adjust: [{ date: "20261201", factor: 1.1 }],
      },
    });
    await api("ndb-endpoints", "POST", {
      name: "综合行情",
      target: "Rows",
      mode: "OPENAPI",
      data: human,
    });
    await api("ndb-endpoints", "POST", {
      name: "关联表",
      target: "Multi",
      mode: "OPENAPI",
      tableMode: "MULTI",
      data: { tables: { Trend: human, Today: human } },
    });
    const generated = await api("mock-gen/rows", "POST", {
      fields: human.fields,
      count: 2,
    });
    const preview = await api("ndb-endpoints/preview-wire", "POST", {
      data: { fields: human.fields, rows: generated },
    });
    assert.equal(preview.info.rows, 2);
    assert.equal(preview.field.length, human.fields.length);
    const err = {
      id: "error",
      type: "ERROR_REF",
      name: "错误",
      errorTemplateId: "ndb-48",
      data: null,
    };
    await api("ndb-endpoints/" + e.id, "PUT", { scenes: [...e.scenes, err] });
    if (!sdkSource()) {
      const ws = new WebSocket(url, "ncloud");
      t.after(() => ws.terminate());
      await once(ws, "open");
      async function exchange(p, d = undefined) {
        const result = once(ws, "message");
        ws.send(encodeFrame(p, d, true));
        return decodeFrame((await result)[0], d);
      }
      const gid = { fm: "0", pg: "0", idx: "0" },
        response = await exchange({ type: "login", gid }),
        dict = readDictionary(response);
      const request = {
        gid,
        req: [
          {
            type: "select",
            table: e.target,
            field: ["*"],
            gid: { name: "quote", id: 0, idx: 0 },
          },
        ],
      };
      const { table } = (await exchange(request, dict)).result[0];
      assert.equal(decodeTable(table).rows[0].Open, 12.3);
      await api("ndb-endpoints/" + e.id + "/active-scene", "PATCH", {
        activeSceneId: "error",
      });
      assert.equal(
        (await exchange(request, dict)).result[0].table.info.msg_code,
        -48,
      );
      return;
    }
    const sockets = [],
      codes = [];
    class ObservedSocket extends WebSocket {
      constructor(...args) {
        super(...args);
        sockets.push(this);
      }
    }
    const ctx = sandbox(false, ObservedSocket),
      conn = new ctx.NDBCLIAPI.NDBClientConnect();
    t.after(async () => {
      conn.disconnect();
      for (const ws of sockets) {
        if (ws.readyState !== 3) {
          const closed = once(ws, "close");
          ws.terminate();
          await closed;
        }
      }
      ctx.dispose();
    });
    await new Promise((resolve) =>
      conn.connect(url, "", "", "", "", (msg) => {
        codes.push(msg.message_code);
        if (
          msg.message_code ===
          ctx.NDBCLIAPI.NDB_CLIENT_STATUS.NDB_CLIENT_LOGIN_SUCCESS
        )
          resolve();
      }),
    );
    let resolveTable;
    const table = conn.createTable("bars", (t) => resolveTable(t));
    async function query(sql) {
      const response = new Promise((r) => (resolveTable = r));
      assert.ok(table.query(sql));
      return response;
    }
    const bars = await query("select * from md.quote/day");
    assert.equal(bars.canAdjustByFactor(), true);
    assert.equal(bars.getCell(1, 0).org_value, 12.3);
    for (const mode of ["forward", "backward"])
      assert.equal(bars.adjustByFactor(mode), true);
    const full = await query("Rows()"),
      cells = full.table.data[0];
    assert.deepEqual(Array.from(cells.slice(0, 11)), [
      "证券甲",
      32,
      123,
      12.3,
      -1.35,
      20261202,
      20261201,
      20261201,
      20261001,
      20260000,
      Date.parse(row.Second.replace(" ", "T") + "+08:00"),
    ]);
    assert.equal(cells[11], Date.parse("2026-12-02T09:30:00+08:00"));
    assert.equal(cells[12], Date.parse("2026-12-02T09:30:00.123+08:00"));
    assert.equal(cells[13][0][1] - cells[13][0][0], 19800000);
    assert.deepEqual(Array.from(cells[14]), row.Names);
    assert.deepEqual(Array.from(cells[15]), row.Ints);
    assert.deepEqual(Array.from(cells[16]), row.Prices);
    assert.deepEqual(Array.from(cells[17][3]), [4, 2.2, 2.4]);
    assert.deepEqual(Array.from(full.table.flags.pctchg), [10, 15]);
    const multi = await query("Multi()");
    for (const name of ["Today", "Trend"])
      assert.equal(
        multi.getRelTableWithName(name).getCell(0, 0).org_value,
        "证券甲",
      );
    await api("ndb-endpoints/" + e.id + "/active-scene", "PATCH", {
      activeSceneId: "error",
    });
    const result = await query("select * from md.quote/day limit 1");
    assert.equal(result.table.info.msg_code, -48);
    const fresh = conn.createTable("error", (t) => resolveTable(t));
    const notified = new Promise((r) => (resolveTable = r));
    fresh.query("select * from md.quote/day");
    await notified;
    assert.ok(
      codes.includes(-48) && !codes.includes(-999),
      JSON.stringify(codes),
    );
  },
);
