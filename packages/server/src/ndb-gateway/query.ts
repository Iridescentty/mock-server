import { satisfies } from "@mock-server/shared";
import type { NdbEndpoint, HumanTable } from "@mock-server/shared";
import { wireData, encodeTable } from "../ndb-codec/table.js";
export type Item = Record<string, any>;
const unquote = (s: string) =>
  s.length >= 2 && ['"', "'"].includes(s[0]) && s.at(-1) === s[0]
    ? s.slice(1, -1)
    : s;
function split(s: string) {
  const result = [];
  let quote = "",
    depth = 0,
    start = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = "";
    } else if (c === '"' || c === "'") quote = c;
    else if (c === "(") depth++;
    else if (c === ")") depth--;
    else if (c === "," && depth === 0) {
      result.push(s.slice(start, i).trim());
      start = i + 1;
    }
  }
  if (s.length) result.push(s.slice(start).trim());
  return result;
}
export function list(value: any): string[] {
  if (value == null) return [];
  if (Array.isArray(value)) return value.flatMap(list);
  let text = String(value).trim();
  if (!text || text === "*") return [];
  if (/^"[^"]*"$/s.test(text) || /^'[^']*'$/s.test(text)) text = unquote(text);
  return text
    .split(",")
    .map((x) => unquote(x.trim()))
    .filter((x) => x && x !== "*");
}
export function parseSql(sql: string): Item {
  const source = sql.trim(),
    select =
      /^(select(?:VirtualTree|Tree)?)\s+([\s\S]+?)\s+from\s+([\w./:-]+)(?:\(([^)]*)\))?([\s\S]*)$/i.exec(
        source,
      );
  if (select) {
    const [, type, fields, table, keys, tail] = select,
      q: Item = { type, field: split(fields), table };
    if (keys) q.keys = list(keys);
    const suffix = /^(\/[\w./-]+)/.exec(tail);
    if (suffix) q.table += suffix[1];
    const relations = /\brelation\s*\(([^)]*)\)/i.exec(tail);
    if (relations) q.relations = split(relations[1]);
    for (const clause of ["order", "group"]) {
      const pattern = new RegExp(
        "\\b" +
          clause +
          "\\s+by\\s+(.+?)(?=\\s+(?:limit|sub(?:scribe)?|relation|order|group)\\b|$)",
        "i",
      );
      const match = pattern.exec(tail);
      if (match)
        q[clause + "by"] = split(match[1]).map((part) => {
          const [field, order] = part.split(/\s+/);
          return order
            ? { field, desc: order.toLowerCase() === "desc" ? 1 : -1 }
            : { field };
        });
    }
    const where =
      /\bwhere\s+(.+?)(?=\s+(?:limit|sub(?:scribe)?|order by|group by|relation)\b|$)/is.exec(
        tail,
      );
    if (where) q.where = where[1].trim();
    const limit = /\blimit\s+(-?\d+(?:\s*,\s*\d+)?)/i.exec(tail);
    if (limit) q.limit = limit[1].split(",").map(Number);
    const sub = /\bsub(?:scribe)?\s+(\d+)/i.exec(tail);
    if (sub) q.subscribe = Number(sub[1]);
    return q;
  }
  const call = /^([\w.]+)\s*\(([\s\S]*)\)\s*(?:sub(?:scribe)?\s+(\d+))?$/i.exec(
    source,
  );
  if (call)
    return {
      type: "openapi",
      openapi: call[1],
      param: Object.fromEntries(
        split(call[2]).map((x, i) => [String(i + 1), unquote(x)]),
      ),
      ...(call[3] ? { subscribe: Number(call[3]) } : {}),
    };
  return { type: "query", sql: source };
}
export function requestItems(frame: Item): Item[] {
  let items = frame.req ?? frame.sql;
  if (typeof items === "string")
    items = JSON.parse(items.replace(/\\\\/g, "\\").replace(/__2__/g, '"'));
  if (!Array.isArray(items)) throw Error("查询需要子项数组");
  return items.map((x, i) => {
    if (!x || typeof x !== "object") throw Error("查询子项无效");
    return {
      ...x,
      ...(x.sql ? parseSql(x.sql) : {}),
      gid: x.gid ?? { name: "quote", id: 0, idx: i },
    };
  });
}
function changes(previous: Item, patch: Item) {
  const result = Object.assign(Object.create(null), previous);
  for (const [k, v] of Object.entries(patch)) {
    if (v === "delete") delete result[k];
    else result[k] = v;
  }
  return result;
}
export function mergeItem(previous: Item, patch: Item) {
  const reset =
    (patch.type && patch.type !== previous.type) ||
    (patch.openapi && patch.openapi !== previous.openapi);
  const base = { ...previous };
  if (patch.type && patch.type !== previous.type)
    for (const key of Object.keys(base))
      if (!["gid", "subscribe", "limit"].includes(key)) delete base[key];
  if (reset) delete base.param;
  const next = changes(base, patch);
  if (!reset && patch.param && typeof patch.param === "object")
    next.param = changes(previous.param, patch.param);
  return next;
}
function diff(a: Item, b: Item) {
  return Object.fromEntries(
    [...new Set([...Object.keys(a), ...Object.keys(b)])]
      .filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]))
      .map((k) => [k, b[k] ?? "delete"]),
  );
}
export function diffItem(previous: Item | null, next: Item) {
  if (!previous) return next;
  const delta = diff(previous, next);
  if (
    previous.type === next.type &&
    previous.openapi === next.openapi &&
    previous.param &&
    next.param
  )
    delta.param = diff(previous.param, next.param);
  return { ...delta, gid: next.gid };
}
const literal = (v: any) =>
  typeof v === "string" ? "'" + v.replaceAll("'", "''") + "'" : String(v);
const sqlText = (s: string) =>
  JSON.stringify(
    (s.match(/'(?:''|[^'])*'|"(?:\\.|[^"\\])*"|[\w.]+|[^\s]/g) ?? []).map(
      (token) =>
        token[0] === "'" || token[0] === '"'
          ? literal(unquote(token))
          : token.toLowerCase(),
    ),
  );
function whereText(value: any): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(whereText).join(", ");
  if (!value || typeof value !== "object") return String(value ?? "");
  return Object.keys(value)
    .sort()
    .map((k) => {
      const v = value[k];
      if (k === "_and" || k === "_or")
        return (
          "(" + v.map(whereText).join(k === "_and" ? " AND " : " OR ") + ")"
        );
      if (v && typeof v === "object")
        return Object.keys(v)
          .sort()
          .map(
            (op) =>
              k +
              " " +
              ({
                in: "IN",
                eq: "=",
                gt: ">",
                lt: "<",
                gte: ">=",
                lte: "<=",
                neq: "!=",
              }[op.replace(/^_|_$/g, "")] ?? op) +
              " " +
              (Array.isArray(v[op])
                ? "(" + v[op].map(literal).join(", ") + ")"
                : literal(v[op])),
          )
          .join(" AND ");
      return k + " = " + literal(v);
    })
    .join(" AND ");
}
export function normalize(item: Item) {
  const target = String(item.openapi ?? item.table ?? ""),
    targetKeys = list(item.keys ?? item.key),
    fields = Array.isArray(item.field)
      ? item.field
      : split(String(item.field ?? item.select ?? "*"));
  const canonicalWhere = whereText(item.where);
  const rawLimit = list(item.limit).map(Number);
  const normalizedLimit = rawLimit.length === 1 ? [1, rawLimit[0]] : rawLimit;
  const columns = fields.map((f: string, i: number) =>
    item.fieldAs?.[i] ? f + " as " + item.fieldAs[i] : f,
  );
  const mode = item.type?.toLowerCase() === "openapi" ? "OPENAPI" : "SQL";
  const canonicalSql =
    item.sql ??
    (mode === "OPENAPI"
      ? target +
        "(" +
        Object.values(item.param ?? {})
          .map(literal)
          .join(", ") +
        ")"
      : [
          item.type ?? "select",
          columns.join(", "),
          "from",
          target +
            (targetKeys.length
              ? "(" + targetKeys.map(literal).join(",") + ")"
              : ""),
          canonicalWhere ? "where " + canonicalWhere : "",
          item.groupby
            ? "group by " + item.groupby.map((x: Item) => x.field).join(", ")
            : "",
          item.orderby
            ? "order by " +
              item.orderby
                .map((x: Item) =>
                  [x.field, x.desc === 1 ? "desc" : x.desc === -1 ? "asc" : ""]
                    .filter(Boolean)
                    .join(" "),
                )
                .join(", ")
            : "",
          item.relations ? "relation(" + item.relations.join(", ") + ")" : "",
          rawLimit.length ? "limit " + rawLimit.join(",") : "",
          item.subscribe ? "sub " + item.subscribe : "",
        ]
          .filter(Boolean)
          .join(" "));
  return {
    mode,
    target,
    targetKeys,
    normalizedLimit,
    canonicalWhere,
    canonicalSql,
    whereAst: item.where,
    columns,
    param: item.param ?? {},
  };
}
export type Query = ReturnType<typeof normalize>;
export function matchEndpoint(items: NdbEndpoint[], q: Query) {
  const matches = [];
  for (const e of items) {
    if (
      !e.mockEnabled ||
      e.mode !== q.mode ||
      e.target.toLowerCase() !== q.target.toLowerCase()
    )
      continue;
    const f = e.features,
      keys = f.targetKeys ?? [],
      params = f.params ?? [];
    if (
      (f.exactSql && sqlText(f.exactSql) !== sqlText(q.canonicalSql)) ||
      (f.whereContains &&
        !q.canonicalWhere
          .toLowerCase()
          .includes(f.whereContains.toLowerCase())) ||
      !keys.every((k) => q.targetKeys.includes(k)) ||
      !params.every((c) => satisfies(c, q.param[c.key]))
    )
      continue;
    matches.push({
      e,
      exact: Number(!!f.exactSql),
      count: keys.length + params.length + Number(!!f.whereContains),
    });
  }
  return matches.sort(
    (a, b) =>
      b.exact - a.exact || b.count - a.count || b.e.priority - a.e.priority,
  )[0]?.e;
}
function extractCodes(where: any): Set<string> | undefined {
  if (typeof where === "string") {
    const matches = [
      ...where.matchAll(
        /\bcode\s*(?:={1,2}\s*('[^']*'|"[^"]*"|[^\s()]+)|in\s*\(([^)]*)\))/gi,
      ),
    ];
    return matches.length
      ? new Set(matches.flatMap((m) => list(m[1] ?? m[2])))
      : undefined;
  }
  if (!where || typeof where !== "object") return;
  const sets: Set<string>[] = [];
  for (const [key, value] of Object.entries<any>(where)) {
    if (key.toLowerCase().split(".").at(-1) === "code") {
      if (value && typeof value === "object") {
        for (const [op, v] of Object.entries(value))
          if (["eq", "in"].includes(op.replace(/^_|_$/g, "")))
            sets.push(new Set(list(v)));
      } else sets.push(new Set(list(value)));
    } else if (Array.isArray(value)) {
      const children = value.map(extractCodes),
        known = children.filter((x): x is Set<string> => !!x);
      if (key === "_or") {
        if (known.length === children.length)
          sets.push(new Set(known.flatMap((s) => [...s])));
      } else sets.push(...known);
    }
  }
  if (sets.length)
    return new Set([...sets[0]].filter((x) => sets.every((s) => s.has(x))));
}
export function resultTable(
  e: NdbEndpoint,
  data: any,
  q: Query,
  warnings: string[],
) {
  if (e.returnAll || e.tableMode === "MULTI")
    return wireData(e.tableMode, data);
  const t: HumanTable = data,
    key =
      t.fields.find((f) => f.primaryKey) ??
      t.fields.find((f) => f.name.toLowerCase() === "code");
  const codeSets = [q.targetKeys, list(q.param[e.codeParam ?? ""])];
  const whereCodes = extractCodes(q.whereAst);
  let indices = t.rows
    .map((_, i) => i)
    .filter((i) => {
      if (!key) return true;
      const code = String(t.rows[i][key.name]);
      return (
        (!whereCodes || whereCodes.has(code)) &&
        codeSets.every((set) => !set.length || set.includes(code))
      );
    });
  const total = indices.length,
    [requested = 1, count = total] = q.normalizedLimit,
    start =
      requested === -1
        ? Math.max(0, total - count)
        : Math.max(0, requested - 1);
  indices = indices.slice(start, start + Math.max(0, count));
  const begin = indices.length ? start + 1 : 1;
  const columns: string[] =
    e.mode === "OPENAPI" ? list(q.param[e.fieldsParam ?? ""]) : q.columns;
  const mapping =
    columns.length && columns.every((x) => /^[\w.]+(?:\s+as\s+\w+)?$/i.test(x))
      ? columns.map((c) => {
          const [src, alias] = c.split(/\s+as\s+/i),
            name = src.split(".").at(-1)!,
            field = t.fields.find(
              (f) => f.name.toLowerCase() === name.toLowerCase(),
            );
          if (!field) warnings.push("存在未定义请求列 " + name);
          return {
            source: field?.name ?? name,
            field: {
              ...(field ?? { type: "t" }),
              name: alias ?? field?.name ?? name,
            },
          };
        })
      : t.fields.map((field) => ({ source: field.name, field }));
  // Encode flags before projection so a hidden reference price still determines direction.
  const full = encodeTable(
    {
      ...t,
      rows: indices.map((i) => t.rows[i]),
      flags: Object.fromEntries(
        Object.entries(t.flags ?? {}).map(([k, v]) => [
          k,
          indices.map((i) => v[i]),
        ]),
      ),
    },
    begin,
    total,
  );
  const positions = mapping.map((m) =>
    t.fields.findIndex((f) => f.name === m.source),
  );
  const flagged = t.fields.filter((f) => f.type.endsWith("!"));
  const flgs = mapping.flatMap((m) => {
    const j = flagged.findIndex((f) => f.name === m.source);
    return j < 0 ? [] : [full.flgs![j]];
  });
  full.field = positions.map((j, i) => [
    mapping[i].field.name,
    ...(j < 0 ? ["t"] : full.field![j].slice(1)),
  ]);
  full.data = full.data!.map((row) =>
    positions.map((j) => (j < 0 ? "" : row[j])),
  );
  if (flgs.length) full.flgs = flgs;
  else delete full.flgs;
  return full;
}
