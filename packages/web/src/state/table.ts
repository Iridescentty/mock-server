import type { EndpointScene, Field, HttpEndpoint, Json, ObjectValue, ParseJsonResponse } from "@mock-server/shared";
import { align } from "@mock-server/shared";

export type FieldType = Field["type"];
export const FIELD_TYPES: FieldType[] = [
  "String",
  "Number",
  "Boolean",
  "Null",
  "Object",
  "List<Object>",
  "Array<String>",
  "Array<Number>",
];

export const isObject = (v: unknown): v is ObjectValue =>
  !!v && typeof v === "object" && !Array.isArray(v);

export function defaultValue(type: FieldType): Json {
  switch (type) {
    case "Number":
      return 0;
    case "Boolean":
      return false;
    case "Null":
      return null;
    case "Object":
      return {};
    case "List<Object>":
    case "Array<String>":
    case "Array<Number>":
      return [];
    default:
      return "";
  }
}

export function formatCell(v: Json | undefined): string {
  if (v === undefined || v === null) return "";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

export function parseCell(type: FieldType | undefined, text: string): Json {
  const t = text.trim();
  switch (type) {
    case "Number":
      return t !== "" && Number.isFinite(Number(t)) ? Number(t) : text;
    case "Boolean":
      return t === "true" ? true : t === "false" ? false : text;
    case "Null":
      return t === "" || t === "null" ? null : text;
    case "Object":
    case "List<Object>":
    case "Array<String>":
    case "Array<Number>":
      if (t === "") return defaultValue(type);
      try {
        return JSON.parse(t) as Json;
      } catch {
        if (type === "Array<String>") return t.split(",").map((s) => s.trim());
        if (type === "Array<Number>")
          return t.split(",").map((s) => (Number.isFinite(Number(s)) ? Number(s) : s.trim()));
        return text;
      }
    default:
      return text;
  }
}

/** Parses spreadsheet clipboard text (TSV with optional quoted cells) into a matrix. */
export function parseClipboard(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [],
    cell = "",
    quoted = false;
  const src = text.replace(/\r\n?/g, "\n");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === "\t") {
      row.push(cell);
      cell = "";
    } else if (c === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

export function pasteMatrix<C extends { key: string }>(
  rows: ObjectValue[],
  columns: C[],
  startRow: number,
  startCol: number,
  matrix: string[][],
  parse: (col: C, text: string) => Json,
): ObjectValue[] {
  const next = rows.map((r) => ({ ...r }));
  matrix.forEach((line, i) => {
    const r = startRow + i;
    while (next.length <= r) {
      next.push(Object.fromEntries(columns.map((c) => [c.key, parse(c, "")])));
    }
    line.forEach((text, j) => {
      const col = columns[startCol + j];
      if (col) next[r][col.key] = parse(col, text);
    });
  });
  return next;
}

export function getAt(value: Json, path: string[]): Json | undefined {
  let cur: Json | undefined = value;
  for (const key of path) {
    if (!isObject(cur)) return undefined;
    cur = cur[key];
  }
  return cur;
}

export function setAt(value: Json, path: string[], next: Json): Json {
  if (!path.length) return next;
  const [head, ...rest] = path;
  const base = isObject(value) ? value : {};
  return { ...base, [head]: setAt(base[head] ?? null, rest, next) };
}

export function fieldAt(schema: Field, path: string[]): Field | undefined {
  let cur: Field | undefined = schema;
  for (const key of path) cur = cur?.children?.find((c) => c.key === key);
  return cur;
}

export function setFieldAt(schema: Field, path: string[], next: Field): Field {
  if (!path.length) return next;
  const [head, ...rest] = path;
  const children = schema.children ?? [];
  return {
    ...schema,
    children: children.map((c) => (c.key === head ? setFieldAt(c, rest, next) : c)),
  };
}

/** Paths of nodes that can be edited as a grid (root list, or nested List<Object>/Object). */
export function editTargets(schema: Field, path: string[] = []): { path: string[]; field: Field }[] {
  const out: { path: string[]; field: Field }[] = [];
  if (schema.type === "List<Object>" || schema.type === "Object") out.push({ path, field: schema });
  if (schema.type === "Object")
    for (const c of schema.children ?? []) out.push(...editTargets(c, [...path, c.key]));
  return out;
}

export function normalizeRoot(schema: Field | undefined, data: Json): Field {
  if (schema && (schema.type === "List<Object>" || schema.type === "Object")) return schema;
  return { key: "", type: Array.isArray(data) ? "List<Object>" : "Object", children: [] };
}

function checkKey(node: Field, key: string) {
  if (!/^[A-Za-z_$][\w$.-]*$/.test(key)) throw Error("字段名只能包含字母、数字、下划线");
  if ((node.children ?? []).some((c) => c.key === key)) throw Error("字段 " + key + " 已存在");
}

function childSchema(key: string, type: FieldType): Field {
  return type === "List<Object>" || type === "Object" ? { key, type, children: [] } : { key, type };
}

/** Adds a field to the node at path; list nodes get a new column filled with the default value. */
export function addField(
  schema: Field,
  data: Json,
  path: string[],
  key: string,
  type: FieldType,
): { schema: Field; data: Json } {
  const node = fieldAt(schema, path);
  if (!node) throw Error("目标节点不存在");
  const k = key.trim();
  checkKey(node, k);
  const nextNode: Field = { ...node, children: [...(node.children ?? []), childSchema(k, type)] };
  const target = getAt(data, path);
  let nextTarget: Json;
  if (node.type === "List<Object>") {
    const rows = Array.isArray(target) ? target : [];
    nextTarget = rows.map((r) => ({ ...(isObject(r) ? r : {}), [k]: defaultValue(type) }));
  } else {
    nextTarget = { ...(isObject(target) ? target : {}), [k]: defaultValue(type) };
  }
  return { schema: setFieldAt(schema, path, nextNode), data: setAt(data, path, nextTarget) };
}

export function removeField(
  schema: Field,
  data: Json,
  path: string[],
  key: string,
): { schema: Field; data: Json } {
  const node = fieldAt(schema, path);
  if (!node) return { schema, data };
  const nextNode = { ...node, children: (node.children ?? []).filter((c) => c.key !== key) };
  const target = getAt(data, path);
  const strip = (o: Json): Json => {
    if (!isObject(o)) return o;
    const { [key]: _drop, ...rest } = o;
    return rest;
  };
  const nextTarget = Array.isArray(target) ? target.map(strip) : strip(target ?? {});
  return { schema: setFieldAt(schema, path, nextNode), data: setAt(data, path, nextTarget) };
}

export function rowsOf(value: Json | undefined): ObjectValue[] {
  return Array.isArray(value) ? value.map((r) => (isObject(r) ? r : {})) : [];
}

export function blankRow(columns: Field[]): ObjectValue {
  return Object.fromEntries(columns.map((c) => [c.key, defaultValue(c.type)]));
}

export function alignCustomScenes(
  scenes: EndpointScene[],
  currentSceneId: string,
  patch: Partial<EndpointScene>,
  nextSchema?: Field,
): EndpointScene[] {
  return scenes.map((s) => {
    if (s.id === currentSceneId) return { ...s, ...patch };
    if (nextSchema && s.type === "CUSTOM_DATA") return { ...s, data: align(nextSchema, s.data) };
    return s;
  });
}

export const CONFLICT_FALLBACK_ENVELOPE_ID = "none" as const;

export function applyParsedResult(
  draft: HttpEndpoint,
  sceneId: string,
  result: ParseJsonResponse,
  envelopeId: string,
): HttpEndpoint {
  const nextSchema = normalizeRoot(result.schema, result.data);
  const currentScene = draft.scenes.find((s) => s.id === sceneId);
  return {
    ...draft,
    envelopeId,
    schema: nextSchema,
    scenes: alignCustomScenes(
      draft.scenes,
      sceneId,
      { data: result.data, page: result.page ?? currentScene?.page },
      nextSchema,
    ),
  };
}

export function priceTone(v: Json | undefined): "up" | "down" | "" {
  const s = typeof v === "number" ? String(v) : typeof v === "string" ? v.trim() : "";
  if (/^\+\d/.test(s)) return "up";
  if (/^-\d/.test(s)) return "down";
  return "";
}
