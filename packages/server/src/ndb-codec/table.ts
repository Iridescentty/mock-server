import type { HumanTable, NdbColumn, ObjectValue } from "@mock-server/shared";
const BASE_DATE = 18980101,
  BASE_UTC = 1262275200000;
const units: Record<string, number> = { ts: 1000, tm: 60000, tms: 1 };
function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw Error(message);
}
const empty = (v: unknown) => v == null || v === "";
function num(v: unknown) {
  const n = Number(v);
  check(!empty(v) && Number.isFinite(n), "需要有限数值");
  return n;
}
function dateValue(v: any, t: string) {
  let s = String(v).replace(/[-/]/g, "");
  if ((t === "dm" || t === "dq") && s.length === 6) s += "01";
  check(/^\d{8}$/.test(s), "日期格式无效");
  const iso = s.slice(0, 4) + "-" + s.slice(4, 6) + "-" + s.slice(6);
  check(new Date(iso + "T00:00:00Z").toISOString().startsWith(iso), "日期无效");
  return Number(s);
}
const localIso = (ms: number) =>
  new Date(ms + 8 * 3600000).toISOString().slice(0, -1).replace("T", " ");
function timestamp(v: any, day = localIso(Date.now()).slice(0, 10)) {
  if (typeof v === "number") return num(v);
  let s = String(v).trim();
  if (/^\d{2}:/.test(s)) s = day + " " + s;
  s = s.replace(" ", "T");
  if (!/(?:Z|[+-]\d\d:?\d\d)$/i.test(s)) s += "+08:00";
  return num(Date.parse(s));
}
function precision(type: string, flag: number) {
  const decimals = (flag >> 5) & 7;
  return decimals ? decimals - 1 : Number(type.match(/\d+/)?.[0] ?? 0);
}
function delta(values: number[]) {
  return values.map((x, i) => x - (values[i - 1] ?? 0));
}
function sum(values: number[]) {
  let n = 0;
  return values.map((x) => (n += x));
}
function automaticFlag(f: NdbColumn, row: ObjectValue) {
  const v = row[f.name];
  if (empty(v)) return 15;
  let d = 0;
  if (/pctchg|percentchange|change|涨跌/i.test(f.name)) d = Number(v);
  else if (
    /^(open|high|low|close|last|vwap|price|iopv|highlimit|lowlimit)$/i.test(
      f.name,
    )
  ) {
    const k = Object.keys(row).find((k) => k.toLowerCase() === "preclose");
    if (k && !empty(row[k])) d = Number(v) - Number(row[k]);
  }
  return d > 0 ? 5 : d < 0 ? 10 : 0;
}
export interface WireTable {
  field?: any[][];
  data?: any[][];
  flgs?: number[][];
  info: Record<string, any>;
  [name: string]: any;
}
function cell(type: string, v: any, flag: number, decode: boolean): any {
  const t = type.replace(/!$/, ""),
    scale = 10 ** precision(t, flag);
  if (t === "t") return v == null ? "" : String(v);
  if (empty(v)) return null;
  if (t === "dy") {
    check(
      Number.isInteger(Number(v)) && Number(v) >= 1000 && Number(v) <= 9999,
      "年份无效",
    );
    return num(v);
  }
  if (["dd", "de", "dm", "dq"].includes(t))
    return decode ? String(num(v) + BASE_DATE) : dateValue(v, t) - BASE_DATE;
  if (Object.hasOwn(units, t)) {
    if (decode) return v === 0 ? null : localIso(BASE_UTC + num(v) * units[t]);
    const n = Math.floor((timestamp(v) - BASE_UTC) / units[t]);
    check(
      n !== 0,
      "北京时间 2010-01-01 00:00:00（零偏移）为 NDB SDK 保留空时间哨兵，请使用非零偏移时间",
    );
    return n;
  }
  if (t === "th") return num(v);
  if (t === "ti") {
    check(Array.isArray(v), "交易时段须为数组");
    let prev = 0;
    return v.map((seg: any[]) => {
      check(Array.isArray(seg) && seg.length >= 2, "交易时段无效");
      const ends = seg.slice(0, 2).map((x) => {
        if (decode) {
          prev += num(x);
          return localIso(prev * 1000).slice(0, 19);
        }
        let next = Math.floor(timestamp(x, "2010-01-01") / 1000);
        if (/^\d\d:/.test(String(x)) && next <= prev)
          next += 86400 * (1 + Math.floor((prev - next) / 86400));
        const diff = next - prev;
        prev = next;
        return diff;
      });
      return [...ends, ...seg.slice(2)];
    });
  }
  if (t === "ta" || t.startsWith("vi") || t.startsWith("vx")) {
    check(Array.isArray(v), "数组字段需要数组");
    if (t === "ta") return v.map(String);
    if (t.startsWith("vi")) return v.map((n) => Math.trunc(num(n)));
    return decode
      ? sum(v).map((x) => x / scale)
      : delta(v.map((x) => Math.round(num(x) * scale)));
  }
  if (t.startsWith("g")) {
    let last = 0;
    if (decode) {
      const segments = v
        .slice(3)
        .map(([capacity, ...deltas]: number[]) => ({
          capacity,
          values: deltas.map((d) => (last += d) / scale),
        }));
      return segments.length === 1
        ? { type: v[1], ...segments[0] }
        : { type: v[1], segments };
    }
    const segments = v.segments ?? [v];
    check(
      Array.isArray(segments) &&
        segments.length > 0 &&
        [0, 1].includes(v.type ?? 0),
      "缩略图类型或分段无效",
    );
    let count = 0;
    const wire = segments.map((s: any) => {
      check(
        Array.isArray(s.values) && s.values.length > 0,
        "缩略图采样点不能为空",
      );
      count += s.values.length;
      return [
        Math.max(
          2,
          s.values.length,
          Math.trunc(num(s.capacity ?? s.values.length)),
        ),
        ...s.values.map((x: any) => {
          const n = Math.round(num(x) * scale),
            d = n - last;
          last = n;
          return d;
        }),
      ];
    });
    return [count + segments.length, v.type ?? 0, segments.length, ...wire];
  }
  if (t[0] === "x") return decode ? num(v) / scale : Math.round(num(v) * scale);
  return Math.trunc(num(v));
}
const allowed =
  /^(?:t|i[0-4]|x[0-9]!?|d[demq]!?|dy|t(?:s|m|ms|i)!?|th|ta|vi[0-4]|vx[0-9]|g[0-9](?:\.\d+)?!?)$/;
export function encodeTable(
  input: HumanTable,
  begin = 1,
  totalRows = input.rows.length,
  infoType = "update",
): WireTable {
  const { fields, rows } = input;
  check(
    Array.isArray(fields) && fields.length && Array.isArray(rows),
    "需要定义表字段与行",
  );
  check(
    new Set(fields.map((f) => f.name.toLowerCase())).size === fields.length,
    "列名重复",
  );
  const info = {
    type: infoType,
    rank: "row",
    compressed: 1,
    mode: "table",
    begin,
    thisBegin: begin,
    rows: rows.length,
    totalRows,
    s: 0,
  };
  const field = fields.map((f) => {
    check(f.name && allowed.test(f.type), "无效字段类型 " + f.type);
    return f.primaryKey ? [f.name, f.type, null, 1] : [f.name, f.type];
  });
  const flags = fields.map((f) =>
    f.type.endsWith("!")
      ? rows.map((r, i) => {
          const n = empty(r[f.name])
            ? 15
            : (input.flags?.[f.name]?.[i] ?? automaticFlag(f, r));
          check(Number.isInteger(n) && n >= 0 && n <= 255, "标志位无效");
          return n;
        })
      : null,
  );
  const data = rows.map((row, i) =>
    fields.map((f, j) => cell(f.type, row[f.name], flags[j]?.[i] ?? 0, false)),
  );
  fields.forEach((f, j) => {
    if (f.type[0] === "g") {
      let size = Number(f.type.match(/\.(\d+)/)?.[1] ?? 0);
      for (const row of data) {
        const v = row[j];
        if (v)
          size = Math.max(
            size,
            3 +
              v[2] +
              v.slice(3).reduce((n: number, s: number[]) => n + s[0], 0),
          );
      }
      field[j][1] =
        f.type.slice(0, 2) +
        "." +
        Math.max(6, size) +
        (f.type.endsWith("!") ? "!" : "");
    }
  });
  const table: WireTable = { field, data, info };
  if (flags.some(Boolean))
    table.flgs = flags.filter((x): x is number[] => x !== null);
  if (input.adjust) {
    check(
      /^(dd|ts|tm|tms)!?$/.test(fields[0].type) &&
        ["open", "high", "low", "close"].every((x) =>
          fields.some((f) => f.name.toLowerCase() === x),
        ),
      "复权需要首列日期或时间，并包含 Open、High、Low、Close",
    );
    const factors = input.adjust
      .map((r) => ({ date: dateValue(r.date, "dd"), factor: num(r.factor) }))
      .sort((a, b) => a.date - b.date);
    check(
      factors.every((x, i) => x.factor > 0 && x.date !== factors[i - 1]?.date),
      "复权因子须为正且日期唯一",
    );
    table.adjust = factors.map((r, i) => [
      r.date - (factors[i - 1]?.date ?? BASE_DATE),
      Number((r.factor - (factors[i - 1]?.factor ?? 0)).toFixed(6)),
    ]);
    table.factor = {
      table: encodeTable(
        {
          fields: [
            { name: "date", type: "dd" },
            { name: "factor", type: "x6" },
          ],
          rows: factors,
        },
        1,
        factors.length,
        "refresh",
      ),
    };
  }
  return table;
}
export function wireData(mode: string, input: any): WireTable {
  if (mode !== "MULTI") return encodeTable(input);
  const names = Object.keys(input.tables),
    root = encodeTable(
      {
        fields: [{ name: "tableName", type: "t" }],
        rows: names.map((tableName) => ({ tableName })),
      },
      1,
      names.length,
      "",
    );
  for (const name of names) {
    check(
      name &&
        ![
          "field",
          "data",
          "info",
          "flgs",
          "adjust",
          "factor",
          "__proto__",
          "constructor",
          "prototype",
        ].includes(name),
      "子表名称冲突",
    );
    root[name] = { table: encodeTable(input.tables[name]) };
  }
  return root;
}
export function errorTable(
  target: string,
  msg_code: number,
  msg: string,
): WireTable {
  return {
    info: {
      type: "",
      rank: "",
      compressed: "0",
      mode: "",
      begin: 0,
      rows: 0,
      totalRows: 0,
      thisBegin: 0,
      tablename: target,
      msg_code,
      msg,
    },
  };
}
function expandRuns(values: any[], isRun: (v: any) => boolean, limit: number) {
  const result: any[] = [];
  for (const v of values) {
    if (isRun(v)) {
      const [count, value] = v;
      check(
        Number.isInteger(count) && count > 0 && count <= limit - result.length,
        "上游重复计数超出表范围",
      );
      for (let i = 0; i < count; i++) result.push(value);
    } else result.push(v);
    check(result.length <= limit, "上游列长度超出表范围");
  }
  return result;
}
function columnRows(
  t: WireTable,
  fields: NdbColumn[],
  flags: Record<string, number[]>,
  count: number,
) {
  const rows: any[][] = Array.from({ length: count }, () => []);
  for (let j = 0; j < fields.length; j++) {
    const { name, type } = fields[j],
      base = type.replace(/!$/, ""),
      complex = /^(?:v|g|ta|ti)/.test(base);
    const values = expandRuns(
      t.data![j] ?? [],
      (v) =>
        Array.isArray(v) &&
        v.length === 2 &&
        typeof v[0] === "number" &&
        (!complex || Array.isArray(v[1])),
      count,
    );
    let last: number | null = null,
      lastPrecision = 0;
    for (let i = 0; i < count; i++) {
      let value = values[i] ?? null;
      const d = precision(base, flags[name]?.[i] ?? 0);
      if (
        typeof value === "number" &&
        (/^(?:x|d)/.test(base) || Object.hasOwn(units, base))
      ) {
        if (last != null)
          value = base.startsWith("x")
            ? Math.round(
                (last / 10 ** lastPrecision +
                  value / 10 ** Math.max(d, lastPrecision)) *
                  10 ** d,
              )
            : last + value;
        last = value;
        lastPrecision = d;
      } else last = null;
      rows[i][j] = value;
    }
  }
  return rows;
}
export function decodeTable(t: WireTable): HumanTable {
  check(t.field?.length && Array.isArray(t.data), "上游没有返回可录制的数据表");
  check(["row", "col"].includes(t.info.rank), "无法识别上游表存储方向");
  const count = t.info.rank === "row" ? t.data.length : Number(t.info.rows);
  check(
    Number.isSafeInteger(count) &&
      count >= 0 &&
      count * t.field.length <= 1000000,
    "上游表超出录制范围",
  );
  const fields = t.field.map(([name, type, , primary]) => ({
    name,
    type,
    ...(primary ? { primaryKey: true } : {}),
  }));
  const flags = Object.fromEntries(
    fields
      .filter((f) => f.type.endsWith("!"))
      .map((f, i) => [
        f.name,
        expandRuns(
          t.flgs?.[i] ?? t.flags?.[f.name.toLowerCase()] ?? [],
          Array.isArray,
          count,
        ),
      ]),
  );
  const matrix =
    t.info.rank === "col" ? columnRows(t, fields, flags, count) : t.data;
  const rows = matrix.map((r, i) =>
    Object.fromEntries(
      fields.map((f, j) => [
        f.name,
        cell(f.type, r[j], flags[f.name]?.[i] ?? 0, true),
      ]),
    ),
  );
  const result: HumanTable = { fields, rows };
  if (Object.keys(flags).length) result.flags = flags;
  if (t.adjust) {
    let date = BASE_DATE,
      factor = 0;
    result.adjust = t.adjust.map(([dd, df]: number[]) => ({
      date: String((date += dd)),
      factor: (factor = Number((factor + df).toFixed(6))),
    }));
  }
  return result;
}
export function decodeData(t: WireTable) {
  const main = decodeTable(t),
    key = main.fields[0].name;
  if (
    key.toLowerCase() === "tablename" &&
    main.rows.every((r) => t[String(r[key])]?.table)
  ) {
    return {
      tableMode: "MULTI",
      data: {
        tables: Object.fromEntries(
          main.rows.map((r) => {
            const k = String(r[key]);
            return [k, decodeTable(t[k].table)];
          }),
        ),
      },
    };
  }
  return { tableMode: "SINGLE", data: main };
}
