import type {
  EnvelopePreset,
  NdbColumn,
  Field,
  Json,
  ObjectValue,
  Page,
} from "./model.js";
import { atPath } from "./http.js";
const success = { code: 0, message: "SUCCESS" };
export const envelopes: EnvelopePreset[] = [
  {
    id: "quote4j",
    name: "quote4j 标准包壳",
    mode: "MOUNT_PATH",
    mountPath: "result",
    skeleton: success,
  },
  {
    id: "columnar",
    name: "列式二维表",
    mode: "COLUMNAR_FIELD_RECORD",
    mountPath: "result",
    skeleton: success,
  },
  {
    id: "paged",
    name: "标准分页",
    mode: "PAGED_CONTENT",
    mountPath: "result.content",
    skeleton: success,
  },
  { id: "none", name: "无包壳", mode: "NONE", mountPath: "", skeleton: {} },
].map((e) => ({ ...e, builtin: true }) as EnvelopePreset);
export function mountSegments(e: EnvelopePreset): string[] {
  if (e.mode === "NONE") return [];
  const parts = e.mountPath.split(".");
  if (
    parts.some((p) => ["__proto__", "prototype", "constructor", ""].includes(p))
  )
    throw Error("无效挂载路径");
  return parts;
}
export function wrap(
  e: EnvelopePreset,
  data: Json,
  page: Page = {},
  schema?: Field,
): Json {
  if (e.mode === "NONE") return data;
  const result = structuredClone(e.skeleton);
  let target = result;
  const parts = mountSegments(e);
  const key = parts.pop()!;
  for (const p of parts) {
    target[p] =
      Object.hasOwn(target, p) &&
      target[p] &&
      typeof target[p] === "object" &&
      !Array.isArray(target[p])
        ? target[p]
        : {};
    target = target[p] as ObjectValue;
  }
  if (e.mode === "MOUNT_PATH") {
    target[key] = data;
    return result;
  }
  if (!Array.isArray(data)) throw Error("分页和列式包壳需要数组");
  if (e.mode === "PAGED_CONTENT")
    Object.assign(target, {
      pageNo: 1,
      pageSize: 20,
      total: data.length,
      ...page,
      [key]: data,
    });
  else {
    const field = schema?.children?.map((f) => f.key) ?? [
      ...new Set(data.flatMap((row) => Object.keys(row ?? {}))),
    ];
    target[key] = {
      field,
      record: data.map((row) =>
        field.map((k) => (row as ObjectValue)?.[k] ?? null),
      ),
    };
  }
  return result;
}
export function parseEnvelope(e: EnvelopePreset, value: Json) {
  let data: Json = value,
    page: Page | undefined;
  const extracted = atPath(value, e.mountPath);
  let conflict = false;
  if (e.mode !== "NONE") {
    conflict = extracted === undefined;
    if (!conflict) {
      data = extracted;
      if (e.mode === "COLUMNAR_FIELD_RECORD") {
        conflict =
          !Array.isArray(extracted?.field) || !Array.isArray(extracted?.record);
        if (!conflict)
          data = extracted.record.map((row: Json[]) =>
            Object.fromEntries(
              extracted.field.map((f: string, i: number) => [f, row[i]]),
            ),
          );
      }
      if (e.mode === "PAGED_CONTENT") {
        conflict = !Array.isArray(data);
        const parentPath = e.mountPath.split(".").slice(0, -1).join(".");
        const meta = parentPath ? atPath(value, parentPath) : value;
        page = {
          pageNo: meta?.pageNo ?? 1,
          pageSize: meta?.pageSize ?? 20,
          total: meta?.total ?? (Array.isArray(data) ? data.length : undefined),
        };
      }
    }
  }
  if (conflict) data = value;
  const changed = (node: ObjectValue, actual: unknown, prefix = ""): boolean =>
    Object.entries(node).some(([k, v]) => {
      const path = prefix + k;
      if (path === e.mountPath) return false;
      const actualValue = atPath(actual, k);
      return v && typeof v === "object" && !Array.isArray(v)
        ? changed(v, actualValue, path + ".")
        : JSON.stringify(v) !== JSON.stringify(actualValue);
    });
  return {
    data,
    schema: inferSchema(data),
    conflict,
    outerChanged: !conflict && changed(e.skeleton, value),
    page,
  };
}
export function detectEnvelope(value: Json) {
  return (
    envelopes.find(
      (e) =>
        e.mode === "COLUMNAR_FIELD_RECORD" &&
        Array.isArray(atPath(value, "result.record")) &&
        Array.isArray(atPath(value, "result.field")),
    ) ??
    envelopes.find(
      (e) =>
        e.mode === "PAGED_CONTENT" &&
        Array.isArray(atPath(value, "result.content")),
    ) ??
    (atPath(value, "result") !== undefined &&
    atPath(value, "code") !== undefined
      ? envelopes[0]
      : envelopes[3])
  );
}
export function inferSchema(value: Json, key = ""): Field {
  if (Array.isArray(value)) {
    const objects = value.filter(
      (v): v is ObjectValue =>
        !!v && typeof v === "object" && !Array.isArray(v),
    );
    if (objects.length)
      return {
        key,
        type: "List<Object>",
        children: inferSchema(Object.assign(Object.create(null), ...objects))
          .children,
      };
    return {
      key,
      type: value.some((v) => typeof v === "number")
        ? "Array<Number>"
        : "Array<String>",
    };
  }
  if (value && typeof value === "object")
    return {
      key,
      type: "Object",
      children: Object.entries(value).map(([k, v]) => inferSchema(v, k)),
    };
  return {
    key,
    type:
      typeof value === "number"
        ? "Number"
        : typeof value === "boolean"
          ? "Boolean"
          : "String",
  };
}
export function align(field: Field, value: Json | undefined): Json {
  switch (field.type) {
    case "Object":
      return Object.fromEntries(
        (field.children ?? []).map((f) => [
          f.key,
          align(
            f,
            value && typeof value === "object" && Object.hasOwn(value, f.key)
              ? (value as ObjectValue)[f.key]
              : undefined,
          ),
        ]),
      );
    case "List<Object>":
      return Array.isArray(value)
        ? value.map((x) => align({ ...field, type: "Object" }, x))
        : [];
    case "Array<Number>":
    case "Array<String>":
      return Array.isArray(value) &&
        value.every(
          (v) =>
            typeof v === (field.type === "Array<String>" ? "string" : "number"),
        )
        ? value
        : [];
    case "Number":
      return typeof value === "number" ? value : 0;
    case "Boolean":
      return typeof value === "boolean" ? value : false;
    case "Null":
      return null;
    case "String":
      return typeof value === "string" ? value : "";
  }
}
export function generateRows(fields: Field[], count = 5): ObjectValue[] {
  if (!Number.isInteger(count) || count < 1 || count > 500)
    throw Error("行数须为 1 至 500");
  const securities = [
    ["600000.SH", "浦发银行"],
    ["000001.SZ", "平安银行"],
    ["688001.SH", "华兴源创"],
    ["920564.BJ", "天润科技"],
  ];
  return Array.from({ length: count }, (_, i) => {
    const [code, name] = securities[i % securities.length],
      pre = 10 + i,
      last = pre + ((i % 5) - 2) * 0.08;
    const inflow = 100000 + i * 999,
      outflow = 80000 + i * 1234,
      volume = 10000 + i * 37;
    const values: Record<string, Json> = {
      code,
      c: code,
      stockcode: code,
      secucode: code,
      name,
      n: name,
      stockname: name,
      secuabbr: name,
      gjtype: 285770241,
      type: 285770241,
      preclose: pre,
      open: pre,
      close: last,
      last,
      high: Math.max(pre, last) + 0.05,
      low: Math.min(pre, last) - 0.05,
      vwap: (pre + last) / 2,
      iopv: last,
      highlimit: pre * 1.1,
      lowlimit: pre * 0.9,
      percentchange: (last / pre - 1) * 100,
      amplitude: ((Math.abs(pre - last) + 0.1) / pre) * 100,
      turnoverrate: 1.5,
      premiumrate: 0.2,
      volume,
      amount: volume * last,
      maininflowamount: inflow,
      mainoutflowamount: outflow,
      mainnetinflowamount: inflow - outflow,
      totalshare: 1e8,
      float: 8e7,
      marketvalue: 1e8 * last,
      floatvalue: 8e7 * last,
      date: "20261202",
      time: "09:30:00",
    };
    values.tradingday = values.fundinfodate = values.date;
    values.tm = values.time;
    return Object.fromEntries(
      fields.map((f) => {
        const key = f.key.toLowerCase().replaceAll("_", "");
        let v = key.startsWith("pctchg") ? values.percentchange : values[key];
        if (v === undefined)
          return [
            f.key,
            f.type === "String" ? f.key + " " + (i + 1) : align(f, undefined),
          ];
        if (typeof v === "number") v = Number(v.toFixed(4));
        return [f.key, f.type === "String" ? String(v) : v];
      }),
    );
  });
}

export function generateNdbRows(fields: NdbColumn[], count = 5): ObjectValue[] {
  const scalars: Field[] = fields.map((f) => ({
    key: f.name,
    type: f.type === "t" ? "String" : "Number",
  }));
  return generateRows(scalars, count).map((row, i) => {
    const price = Number(row.Last ?? row.Close ?? 10 + i);
    for (const f of fields) {
      const type = f.type.replace(/!$/, "");
      if (type === "dy") row[f.name] = 2026;
      else if (["dd", "de", "dq", "dm"].includes(type))
        row[f.name] = "20261202";
      else if (["ts", "tm", "tms", "th"].includes(type))
        row[f.name] =
          type === "th"
            ? Date.UTC(2026, 11, 2, 1, 30) + i * 60000
            : "2026-12-02 09:30:00";
      else if (type === "ti")
        row[f.name] = [
          ["09:30", "11:30"],
          ["13:00", "15:00"],
        ];
      else if (type === "ta") row[f.name] = [String(row.Code ?? "600000.SH")];
      else if (type.startsWith("vi")) row[f.name] = [100 + i, 200 + i];
      else if (type.startsWith("vx")) row[f.name] = [price, price + 0.02];
      else if (type.startsWith("g"))
        row[f.name] = { type: 0, capacity: 2, values: [price, price + 0.02] };
      else if (type !== "t" && typeof row[f.name] !== "number")
        row[f.name] = i + 1;
    }
    return row;
  });
}
