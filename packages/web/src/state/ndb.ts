import type { HumanTable, Json, NdbColumn, NdbData, NdbEndpoint } from "@mock-server/shared";
import { conditionRegexIssue, ndbFaultIssue, regexIssue } from "./scenes.ts";

export const NDB_TYPES: { code: string; label: string }[] = [
  { code: "t", label: "t 文本" },
  { code: "i0", label: "i0 整数" },
  { code: "i1", label: "i1 整数（十）" },
  { code: "i2", label: "i2 整数（百 / 手）" },
  { code: "i3", label: "i3 整数（千）" },
  { code: "i4", label: "i4 整数（万）" },
  { code: "x2!", label: "x2! 两位小数带涨跌" },
  { code: "x3!", label: "x3! 三位小数带涨跌" },
  { code: "x2", label: "x2 两位小数" },
  { code: "x3", label: "x3 三位小数" },
  { code: "x4", label: "x4 四位小数" },
  { code: "x6", label: "x6 六位小数" },
  { code: "dd", label: "dd 年月日" },
  { code: "dm", label: "dm 年月" },
  { code: "dq", label: "dq 季度" },
  { code: "dy", label: "dy 年" },
  { code: "de", label: "de 日期（扩展）" },
  { code: "ts", label: "ts 秒时间戳" },
  { code: "tm", label: "tm 分钟时间戳" },
  { code: "tms", label: "tms 毫秒时间戳" },
  { code: "ti", label: "ti 交易时段" },
  { code: "ta", label: "ta 文本数组" },
  { code: "vi0", label: "vi0 整型数组" },
  { code: "vx2", label: "vx2 定点数组" },
  { code: "g2.246", label: "g2.246 缩略图" },
];

const TYPE_PATTERN =
  /^(?:t|i[0-4]|x[0-9]!?|d[demq]!?|dy|t(?:s|m|ms|i)!?|th|ta|vi[0-4]|vx[0-9]|g[0-9](?:\.\d+)?!?)$/;

export const validType = (code: string) => TYPE_PATTERN.test(code);

export const asNdbData = (data: Json | undefined) => data as unknown as NdbData | undefined;
export const asJson = (data: NdbData) => data as unknown as Json;

export const emptyTable = (): HumanTable => ({
  fields: [
    { name: "Code", type: "t", primaryKey: true },
    { name: "Name", type: "t" },
  ],
  rows: [],
});

export function tablesOf(mode: "SINGLE" | "MULTI", data: NdbData | undefined): Record<string, HumanTable> {
  if (!data) return mode === "MULTI" ? { Table1: emptyTable() } : { "": emptyTable() };
  if ("tables" in data) return mode === "MULTI" ? data.tables : { "": Object.values(data.tables)[0] ?? emptyTable() };
  return mode === "MULTI" ? { Table1: data } : { "": data };
}

export function fromTables(mode: "SINGLE" | "MULTI", tables: Record<string, HumanTable>): NdbData {
  if (mode === "MULTI") return { tables };
  return Object.values(tables)[0] ?? emptyTable();
}

export function isArrayType(type: string) {
  return type === "ti" || type === "ta" || type.startsWith("vi") || type.startsWith("vx") || type.startsWith("g");
}

export function isNumericType(type: string) {
  return /^(i|x|ts|tm)/.test(type) && type !== "ti";
}

export function parseNdbCell(type: string, text: string): Json {
  const t = text.trim();
  if (t === "") return "";
  if (isArrayType(type)) {
    try {
      return JSON.parse(t) as Json;
    } catch {
      return type === "ta" ? t.split(",").map((s) => s.trim()) : text;
    }
  }
  if (isNumericType(type) && Number.isFinite(Number(t))) return Number(t);
  return text;
}

/** Mirrors the server-side adjust precondition so the editor can block saving early. */
export function adjustIssue(table: HumanTable): string | null {
  if (!table.adjust) return null;
  const first = table.fields[0];
  const hasDate = !!first && /^(dd|ts|tm|tms)!?$/.test(first.type);
  const names = new Set(table.fields.map((f) => f.name.toLowerCase()));
  const missing = ["Open", "High", "Low", "Close"].filter((x) => !names.has(x.toLowerCase()));
  if (!hasDate && missing.length) return "复权需要首列为日期或时间列，并缺少 " + missing.join("、") + " 列";
  if (!hasDate) return "复权需要首列为日期或时间列（dd / ts / tm / tms）";
  if (missing.length) return "复权缺少 " + missing.join("、") + " 列";
  for (const r of table.adjust)
    if (!(Number(r.factor) > 0)) return "复权因子须为正数";
  if (new Set(table.adjust.map((r) => String(r.date))).size !== table.adjust.length) return "复权因子日期须唯一";
  return null;
}

export function columnIssue(fields: NdbColumn[]): string | null {
  const names = new Set<string>();
  for (const f of fields) {
    if (!f.name.trim()) return "列名不能为空";
    if (names.has(f.name)) return "列名 " + f.name + " 重复";
    names.add(f.name);
    if (!validType(f.type)) return "列 " + f.name + " 的类型 " + f.type + " 无效";
  }
  return null;
}

export function renameKey<T>(record: Record<string, T>, from: string, to: string): Record<string, T> {
  return Object.fromEntries(Object.entries(record).map(([k, v]) => [k === from ? to : k, v]));
}

export function splitList(text: string): string[] {
  return text
    .split(/[,，\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function ndbSaveIssue(e: NdbEndpoint): string | null {
  if (!e.target.trim()) return "请填写目标表名或函数名";
  for (const s of e.scenes) {
    if (s.type === "CUSTOM_DATA") {
      for (const [name, t] of Object.entries(tablesOf(e.tableMode, asNdbData(s.data)))) {
        const issue = columnIssue(t.fields) ?? adjustIssue(t);
        if (issue) return "场景「" + s.name + "」" + (name ? "子表 " + name + "：" : "：") + issue;
      }
    }
    if (s.type === "INLINE_ERROR") {
      const issue = ndbFaultIssue(s.inlineError);
      if (issue) return "场景「" + s.name + "」：" + issue;
    }
  }
  return conditionRegexIssue(e.features?.params) ?? regexIssue(e.conditionRules);
}
