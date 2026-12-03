import {
  align,
  envelopes,
  generateRows,
  routeKey,
  wrap,
  parseEnvelope,
} from "@mock-server/shared";
import type {
  EolinkRequest,
  Field,
  HttpEndpoint,
  ObjectValue,
  Param,
  SystemConfig,
} from "@mock-server/shared";
import { createItem, requireValue } from "../db/state.js";
import type { Store } from "../db/state.js";
type Obj = Record<string, any>;
async function remote(cfg: SystemConfig, options: EolinkRequest) {
  const base = cfg.eolinkUrl.replace(/\/$/, ""),
    url = base.endsWith("/apikit-mcp")
      ? base
      : base + "/apikit/py-server/apikit-mcp";
  const project = options.projectId ?? cfg.eolinkProjects[0]?.id ?? "";
  let session = "",
    id = 0;
  async function rpc(method: string, params: Obj) {
    const requestId = ++id,
      res = await fetch(url, {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(cfg.httpTimeoutMs),
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          "X-Access-Token": cfg.eolinkAccessToken,
          "X-Space-ID": cfg.eolinkSpaceId,
          "X-Project-ID": project,
          ...(session ? { "Mcp-Session-Id": session } : {}),
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: requestId, method, params }),
      });
    requireValue(res.ok, "Eolink 请求失败 " + res.status);
    session = res.headers.get("Mcp-Session-Id") ?? session;
    let reply: any;
    if (res.headers.get("content-type")?.includes("text/event-stream")) {
      const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      try {
        while (!reply) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += value;
          let boundary;
          while ((boundary = /\r?\n\r?\n/.exec(buffer))) {
            const block = buffer.slice(0, boundary.index);
            buffer = buffer.slice(boundary.index + boundary[0].length);
            const data = block
              .split(/\r?\n/)
              .filter((l) => l.startsWith("data:"))
              .map((l) => l.slice(5).trimStart())
              .join("\n");
            if (data) {
              const p = JSON.parse(data);
              if (p.id === requestId) reply = p;
            }
          }
        }
      } finally {
        await reader.cancel();
      }
    } else reply = await res.json();
    requireValue(
      reply && !reply.error && !reply.result?.isError,
      "Eolink RPC 失败 " + (reply?.error?.message ?? ""),
    );
    const r = reply.result;
    if (r?.structuredContent) return r.structuredContent;
    if (Array.isArray(r?.content)) {
      const v = r.content
        .filter((c: Obj) => c.type === "text")
        .map((c: Obj) => JSON.parse(c.text));
      return v.length === 1 ? v[0] : v;
    }
    return r;
  }
  await rpc("initialize", {
    protocolVersion: "2025-03-26",
    capabilities: {},
    clientInfo: { name: "mock-server", version: "1" },
  });
  const call = (name: string, args: Obj) =>
    rpc("tools/call", { name, arguments: args });
  const search = await call("search_apis", {
    project_id: project,
    branch_name: options.branchName ?? "base",
    keyword: options.keyword ?? "",
  });
  const list = Array.isArray(search)
    ? search
    : (search.apis ?? search.items ?? search.data?.apis ?? search.data);
  requireValue(Array.isArray(list), "无法读取接口列表");
  const docs = [];
  for (const item of list) {
    const id = item.api_id ?? item.apiId ?? item.id;
    requireValue(id != null, "缺少 API ID");
    const detail = await call("get_api_details", {
      project_id: project,
      api_id: id,
    });
    let doc = detail.openapiJson ?? detail.swaggerJson ?? detail.data ?? detail;
    if (typeof doc === "string") doc = JSON.parse(doc);
    docs.push(doc);
  }
  return docs;
}
function deref(doc: Obj, value: Obj, seen: Set<string>) {
  if (!value?.$ref) return value ?? {};
  const ref = value.$ref;
  if (!ref.startsWith("#/") || seen.has(ref) || seen.size >= 10) return {};
  seen.add(ref);
  const found = ref
    .slice(2)
    .split("/")
    .reduce(
      (v: any, k: string) => v?.[k.replaceAll("~1", "/").replaceAll("~0", "~")],
      doc,
    );
  return deref(doc, found, seen);
}
function field(
  doc: Obj,
  raw: Obj,
  key = "",
  depth = 0,
  refs = new Set<string>(),
): Field {
  if (depth >= 10 || (raw?.$ref && refs.has(raw.$ref)))
    return { key, type: "Object", children: [] };
  const chain = new Set(refs),
    s = deref(doc, raw, chain),
    description = s.description ?? "";
  if (s.type === "array") {
    const child = field(doc, s.items ?? {}, "", depth + 1, chain);
    return child.type === "Object"
      ? { key, type: "List<Object>", children: child.children, description }
      : {
          key,
          type: child.type === "Number" ? "Array<Number>" : "Array<String>",
          description,
        };
  }
  if (
    s.properties ||
    s.type === "object" ||
    s.allOf ||
    !Object.keys(s).length
  ) {
    const children = Object.entries<Obj>(s.properties ?? {}).map(([k, v]) =>
      field(doc, v, k, depth + 1, chain),
    );
    for (const part of s.allOf ?? [])
      children.push(...(field(doc, part, "", depth + 1, chain).children ?? []));
    return { key, type: "Object", children, description };
  }
  return {
    key,
    description,
    type:
      s.type === "boolean"
        ? "Boolean"
        : ["number", "integer"].includes(s.type)
          ? "Number"
          : "String",
  };
}
const corePageNumbers = new Set([
  "pageNo",
  "pageSize",
  "total",
  "totalElements",
  "totalPages",
  "page",
  "size",
]);
const pageNumbers = new Set([...corePageNumbers, "number", "numberOfElements"]);
const pageFlags = new Set(["first", "last", "empty", "hasNext", "hasPrevious"]);
const listTypes = new Set<Field["type"]>([
  "List<Object>",
  "Array<String>",
  "Array<Number>",
]);

function isPageMetadata(field: Field) {
  return (
    (field.type === "Number" && pageNumbers.has(field.key)) ||
    (field.type === "Boolean" && pageFlags.has(field.key))
  );
}

function readPaths(doc: Obj, options: EolinkRequest) {
  requireValue(
    doc?.paths && typeof doc.paths === "object",
    "需要 OpenAPI 3.0 paths",
  );
  const result = [];
  for (const [path, operations] of Object.entries<Obj>(doc.paths))
    for (const [method, op] of Object.entries<Obj>(operations)) {
      if (!["get", "post", "put", "patch", "delete"].includes(method)) continue;
      const key = routeKey(method, path),
        tags: string[] = op.tags ?? [],
        name = op.summary ?? op.operationId ?? key;
      if (
        (options.tag && !tags.includes(options.tag)) ||
        (options.selected &&
          !options.selected.some((x) =>
            [key, op.operationId, path].includes(x),
          ))
      )
        continue;
      if (
        options.keyword &&
        !JSON.stringify([name, path, tags])
          .toLowerCase()
          .includes(options.keyword.toLowerCase())
      )
        continue;
      const params: Param[] = [
        ...(operations.parameters ?? []),
        ...(op.parameters ?? []),
      ]
        .map((raw) => deref(doc, raw, new Set()))
        .map((p) => ({
          name: p.name,
          source: p.in,
          type: field(doc, p.schema).type,
          required: !!p.required,
          description: p.description,
        }));
      const req = deref(doc, op.requestBody, new Set()),
        reqSchema = deref(
          doc,
          (
            req?.content?.["application/json"] ??
            req?.content?.["application/x-www-form-urlencoded"]
          )?.schema,
          new Set(),
        );
      for (const child of field(doc, reqSchema).children ?? [])
        params.push({
          name: child.key,
          source: "body",
          type: child.type,
          required: (reqSchema.required ?? []).includes(child.key),
          description: child.description,
        });
      const response = deref(
        doc,
        op.responses?.["200"] ?? Object.values(op.responses ?? {})[0],
        new Set(),
      );
      const media =
        response.content?.["application/json"] ??
        Object.values<any>(response.content ?? {})[0];
      const root = field(doc, media?.schema ?? {});
      const business = root.children?.find((f) => f.key === "result");
      let schema = business ?? root,
        envelopeId = business ? "quote4j" : "none";
      const children =
        business?.type === "Object" ? (business.children ?? []) : [];
      const content = children.find((f) => f.key === "content");
      if (
        content &&
        listTypes.has(content.type) &&
        children.length > 1 &&
        children.some(
          (f) => f.type === "Number" && corePageNumbers.has(f.key),
        ) &&
        children.every((f) => f === content || isPageMetadata(f))
      ) {
        schema = content;
        envelopeId = "paged";
      }
      if (
        !content &&
        business?.children?.some((f) => f.key === "record") &&
        business.children.some((f) => f.key === "field")
      ) {
        const example =
          media?.example ?? Object.values<any>(media?.examples ?? {})[0]?.value;
        schema = example
          ? parseEnvelope(envelopes.find((e) => e.id === "columnar")!, example)
              .schema
          : { key: "", type: "List<Object>", children: [] };
        envelopeId = "columnar";
      }
      result.push({
        name,
        method: method.toUpperCase(),
        path,
        params,
        schema: { ...schema, key: "" },
        envelopeId,
        groupName: tags[0] ?? "默认分组",
        description: op.description ?? "",
        source: { branchName: options.branchName ?? "base", tags },
      });
    }
  return result;
}

function contentList(schema: Field) {
  return schema.type === "Object"
    ? schema.children?.find((f) => f.key === "content" && listTypes.has(f.type))
    : undefined;
}

function migrateEnvelope(
  endpoint: HttpEndpoint,
  envelopeId: string,
  schema: Field,
): Field {
  const previous = endpoint.schema;
  if (endpoint.envelopeId === envelopeId) return previous;

  const content = contentList(previous);
  if (endpoint.envelopeId === "quote4j" && envelopeId === "paged" && content) {
    for (const scene of endpoint.scenes) {
      if (scene.type !== "CUSTOM_DATA") continue;
      const data = scene.data;
      if (!data || typeof data !== "object" || Array.isArray(data)) {
        scene.data = Array.isArray(data) ? data : [];
        continue;
      }
      for (const key of ["pageNo", "pageSize", "total"] as const) {
        const value = data[key];
        if (typeof value === "number") {
          scene.page ??= {};
          scene.page[key] = value;
        }
      }
      scene.data = Array.isArray(data.content) ? data.content : [];
    }
    endpoint.envelopeId = envelopeId;
    return { ...content, key: "" };
  }

  const oldPreset = envelopes.find((e) => e.id === endpoint.envelopeId);
  if (!endpoint.source || !oldPreset?.builtin) return previous;
  endpoint.envelopeId = envelopeId;
  if (
    oldPreset.id === "paged" &&
    envelopeId === "quote4j" &&
    contentList(schema)
  ) {
    for (const scene of endpoint.scenes) {
      if (scene.type === "CUSTOM_DATA") {
        scene.data = (
          wrap(oldPreset, scene.data, scene.page) as ObjectValue
        ).result;
      }
    }
    return {
      key: "",
      type: "Object",
      children: [{ ...previous, key: "content" }],
    };
  }
  return previous;
}

export async function eolink(
  store: Store,
  options: EolinkRequest,
  apply: boolean,
) {
  requireValue(
    !options.mergeStrategy ||
      ["skip", "merge", "overwrite"].includes(options.mergeStrategy),
    "导入策略无效",
  );
  const docs = options.openapiJson
      ? [
          typeof options.openapiJson === "string"
            ? JSON.parse(options.openapiJson)
            : options.openapiJson,
        ]
      : await remote(store.state.config, options),
    items = docs.flatMap((doc) => readPaths(doc, options));
  if (!apply)
    return {
      items: items.map((x) => ({
        ...x,
        exists: store.state.httpEndpoints.some(
          (e) => routeKey(e.method, e.path) === routeKey(x.method, x.path),
        ),
      })),
    };
  return store.change((s) => ({
    items: items.map(({ groupName, ...item }) => {
      const existing = s.httpEndpoints.find(
          (e) =>
            routeKey(e.method, e.path) === routeKey(item.method, item.path),
        ),
        strategy = options.mergeStrategy ?? "merge";
      if (existing && strategy === "skip")
        return { id: existing.id, action: "skip" };
      const resets: string[] = [];
      if (existing && strategy === "merge") {
        function compare(a: Field, b: Field, path: string) {
          if (a.type !== b.type) resets.push(path || "$");
          else
            for (const n of b.children ?? []) {
              const prev = a.children?.find((f) => f.key === n.key);
              if (prev) compare(prev, n, path + "." + n.key);
            }
        }
        if (
          item.envelopeId === "columnar" &&
          !item.schema.children?.length &&
          existing.envelopeId === "columnar"
        )
          item.schema = existing.schema;
        const priorSchema = migrateEnvelope(
          existing,
          item.envelopeId,
          item.schema,
        );
        compare(priorSchema, item.schema, "$");
        Object.assign(existing, {
          params: item.params,
          schema: item.schema,
          source: item.source,
        });
        return { id: existing.id, action: "merge", resets };
      }
      let group = s.groups.find((g) => g.name === groupName);
      if (!group) {
        group = createItem("groups", { name: groupName });
        s.groups.push(group!);
      }
      const data =
        item.schema.type === "List<Object>"
          ? generateRows(item.schema.children ?? [])
          : align(item.schema, undefined);
      const e = createItem("httpEndpoints", {
        ...item,
        data,
        groupId: group!.id,
      });
      if (existing) {
        e.id = existing.id;
        e.scenes[0].id = existing.scenes.find((s) => s.isDefault)!.id;
        e.activeSceneId = e.scenes[0].id;
        s.httpEndpoints.splice(s.httpEndpoints.indexOf(existing), 1, e);
      } else s.httpEndpoints.push(e);
      return { id: e.id, action: existing ? "overwrite" : "create" };
    }),
  }));
}
