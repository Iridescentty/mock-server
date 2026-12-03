import { wireData } from "../ndb-codec/table.js";
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";
import {
  align,
  envelopes,
  inferSchema,
  mountSegments,
  routeKey,
  safeRegex,
  wrap,
} from "@mock-server/shared";
import type {
  Catalog,
  DatabaseState,
  ErrorTemplate,
  Fault,
  HttpEndpoint,
  NdbEndpoint,
  Endpoint,
  Json,
} from "@mock-server/shared";
export type Collection = keyof Catalog;
export const collections: Collection[] = [
  "groups",
  "envelopes",
  "errorTemplates",
  "httpEndpoints",
  "ndbEndpoints",
];
export const id = () => randomUUID();
export function requireValue(ok: unknown, message: string): asserts ok {
  if (!ok) throw Error(message);
}
const requireUnique = (values: string[]) =>
  requireValue(new Set(values).size === values.length, "名称或业务键重复");
export function defaults(): DatabaseState {
  const http = (
    status: number,
    body: Json,
    name: string,
    delayMs = 0,
  ): ErrorTemplate => ({
    id: "http-" + status + "-" + delayMs + "-" + name,
    name,
    protocol: "HTTP",
    builtin: true,
    status,
    body,
    delayMs,
  });
  const errorTemplates: ErrorTemplate[] = [
    http(
      200,
      { code: -1, message: "系统繁忙，请稍后重试", result: null },
      "业务通用失败",
    ),
    http(200, { code: 0, message: "SUCCESS", result: [] }, "业务空结果"),
    http(
      400,
      {
        timestamp: "${timestamp}",
        status: 400,
        error: "Bad Request",
        message: "参数不合法",
        path: "${path}",
      },
      "参数错误",
    ),
    http(
      401,
      { code: 401, message: "登录已过期，请重新登录", result: null },
      "登录态失效",
    ),
    http(
      500,
      {
        timestamp: "${timestamp}",
        status: 500,
        error: "Internal Server Error",
        message: "Internal Server Error",
        path: "${path}",
      },
      "服务端内部异常",
    ),
    http(504, { status: 504, error: "Gateway Timeout" }, "上游响应超时", 5000),
    ...[
      [-48, "库不存在!"],
      [-49, "Can't find table"],
      [-1, "SQL syntax or parameter error"],
      [-10, "Permission denied"],
    ].map(([code, msg]) => ({
      id: "ndb" + code,
      name: String(msg),
      protocol: "NDB" as const,
      builtin: true,
      msg_code: Number(code),
      msg: String(msg),
    })),
    {
      id: "ndb-disconnect",
      name: "服务端主动断连",
      protocol: "NDB",
      builtin: true,
      action: "disconnect",
    },
  ];
  return {
    groups: [{ id: "default", name: "默认分组" }],
    envelopes: structuredClone(envelopes),
    errorTemplates,
    httpEndpoints: [],
    ndbEndpoints: [],
    config: {
      httpProxyEnabled: true,
      httpUpstreamUrl:
        process.env.HTTP_UPSTREAM_URL?.trim() ||
        "https://fzquote4j.yjbtest.com",
      ignoreTlsErrors: true,
      httpTimeoutMs: 15000,
      ndbProxyEnabled: true,
      ndbUpstreamUrl:
        process.env.NDB_UPSTREAM_URL?.trim() || "ws://180.169.107.57:30110",
      ndbHandshakeTimeoutMs: 3000,
      ndbQueryTimeoutMs: 5000,
      simulateNdbLoginFail: false,
      eolinkUrl: process.env.EOLINK_URL?.trim() || "http://172.28.60.113",
      eolinkAccessToken: process.env.EOLINK_ACCESS_TOKEN ?? "",
      eolinkSpaceId: process.env.EOLINK_SPACE_ID ?? "",
      eolinkProjects: [
        {
          name: "quote4j-web",
          id: process.env.EOLINK_PROJECT_ID ?? "quote4j-web",
        },
      ],
    },
  };
}
export function businessKey(kind: Collection, item: any): string {
  if (kind === "httpEndpoints") return routeKey(item.method, item.path);
  if (kind === "ndbEndpoints") {
    const f = item.features ?? {};
    return JSON.stringify([
      item.mode,
      item.target.toLowerCase(),
      [...(f.targetKeys ?? [])].sort(),
      f.whereContains ?? "",
      (f.exactSql ?? "").trim().replace(/\s+/g, " "),
      (f.params ?? [])
        .map((c: any) => JSON.stringify([c.key, c.operator, c.value]))
        .sort(),
    ]);
  }
  return JSON.stringify([item.protocol ?? "", item.name]);
}
function validFault(protocol: string, f: Fault) {
  if (f.delayMs !== undefined)
    requireValue(
      Number.isInteger(f.delayMs) && f.delayMs >= 0 && f.delayMs <= 60000,
      "延迟超出范围",
    );
  if (protocol === "NDB" && !["hang", "disconnect"].includes(f.action ?? ""))
    requireValue(
      Number.isInteger(f.msg_code) && f.msg_code! < 0 && f.msg?.trim(),
      "须提供负整数错误码与错误文案",
    );
  if (protocol === "HTTP" && f.status !== undefined)
    requireValue(
      Number.isInteger(f.status) && f.status >= 200 && f.status <= 599,
      "HTTP 状态码无效",
    );
}
export function endpoints(s: DatabaseState): Endpoint[] {
  return [...s.httpEndpoints, ...s.ndbEndpoints];
}
export function validate(s: DatabaseState, old: DatabaseState) {
  for (const k of collections) {
    requireUnique(s[k].map((x) => x.id));
    requireUnique(s[k].map((x) => businessKey(k, x)));
    for (const x of s[k])
      requireValue(typeof x.name === "string" && x.name.trim(), "名称不能为空");
  }
  const priorEnvelopes = new Map(old.envelopes.map((e) => [e.id, e]));
  for (const envelope of s.envelopes) {
    const prior = priorEnvelopes.get(envelope.id);
    if (
      !prior ||
      prior.mode !== envelope.mode ||
      prior.mountPath !== envelope.mountPath
    )
      mountSegments(envelope);
  }
  for (const x of s.errorTemplates) validFault(x.protocol, x);
  for (const e of endpoints(s)) {
    requireValue(
      s.groups.some((g) => g.id === e.groupId),
      "分组不存在",
    );
    const normal = e.scenes.filter((s) => s.isDefault);
    const prev = endpoints(old).find((x) => x.id === e.id);
    requireValue(
      normal.length === 1 &&
        normal[0].type === "CUSTOM_DATA" &&
        (!prev || prev.scenes.find((s) => s.isDefault)?.id === normal[0].id),
      "默认正常场景不可删除",
    );
    requireUnique(e.scenes.map((s) => s.id));
    requireUnique(e.scenes.map((s) => s.name));
    if (!e.scenes.some((s) => s.id === e.activeSceneId))
      e.activeSceneId = normal[0].id;
    e.conditionRules = e.conditionRules.filter((rule) =>
      e.scenes.some((s) => s.id === rule.sceneId),
    );
    for (const r of e.conditionRules)
      for (const c of r.conditions)
        if (c.operator === "regex") safeRegex(c.value ?? "");
    const protocol = "path" in e ? "HTTP" : "NDB";
    for (const scene of e.scenes) {
      if (scene.delayMs !== undefined)
        validFault("HTTP", { delayMs: scene.delayMs });
      if (scene.type === "ERROR_REF")
        requireValue(
          s.errorTemplates.some(
            (t) => t.id === scene.errorTemplateId && t.protocol === protocol,
          ),
          "错误模板不存在",
        );
      if (scene.type === "INLINE_ERROR")
        validFault(protocol, scene.inlineError ?? {});
    }
  }
  for (const e of s.ndbEndpoints) {
    for (const condition of e.features?.params ?? []) {
      if (condition.operator === "regex") safeRegex(condition.value ?? "");
    }
    requireValue(
      ["SQL", "OPENAPI"].includes(e.mode) && e.target?.trim(),
      "需要 NDB 匹配模式和目标",
    );
    requireValue(["SINGLE", "MULTI"].includes(e.tableMode), "无效表组织形态");
    for (const scene of e.scenes)
      if (scene.type === "CUSTOM_DATA") wireData(e.tableMode, scene.data);
  }
  for (const e of s.httpEndpoints) {
    requireValue(
      e.path.startsWith("/") &&
        ["GET", "POST", "PATCH", "PUT", "DELETE", "ANY"].includes(e.method),
      "HTTP 路由无效",
    );
    const envelope = s.envelopes.find((x) => x.id === e.envelopeId);
    requireValue(envelope, "包壳不存在");
    const prev = old.httpEndpoints.find((x) => x.id === e.id);
    const dataScenes = e.scenes.filter((x) => x.type === "CUSTOM_DATA");
    const alignScenes = prev
      ? JSON.stringify(prev.schema) !== JSON.stringify(e.schema)
      : dataScenes.length > 1;
    for (const scene of dataScenes) {
      if (alignScenes) scene.data = align(e.schema, scene.data);
      wrap(envelope, scene.data, scene.page, e.schema);
    }
  }
  for (const [key, schemes] of [
    ["httpUpstreamUrl", ["http:", "https:"]],
    ["ndbUpstreamUrl", ["ws:", "wss:"]],
    ["eolinkUrl", ["http:", "https:"]],
  ] as const) {
    requireValue(
      (schemes as readonly string[]).includes(new URL(s.config[key]).protocol),
      "上游协议无效",
    );
  }
  for (const k of [
    "httpTimeoutMs",
    "ndbHandshakeTimeoutMs",
    "ndbQueryTimeoutMs",
  ] as const)
    requireValue(
      Number.isInteger(s.config[k]) &&
        s.config[k] > 0 &&
        s.config[k] <= 2147483647,
      "超时时间无效",
    );
}
function freeze(obj: any) {
  if (obj && typeof obj === "object" && !Object.isFrozen(obj)) {
    Object.freeze(obj);
    Object.values(obj).forEach(freeze);
  }
}
export class Store {
  db: DatabaseSync;
  state: DatabaseState;
  constructor(path: string) {
    mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(
      "PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS catalog (id INTEGER PRIMARY KEY CHECK(id=1), body TEXT NOT NULL)",
    );
    this.db
      .prepare("INSERT OR IGNORE INTO catalog VALUES (1, ?)")
      .run(JSON.stringify(defaults()));
    this.state = JSON.parse(
      this.db.prepare("SELECT body FROM catalog WHERE id=1").get()!
        .body as string,
    );
    freeze(this.state);
  }
  change<T>(edit: (draft: DatabaseState) => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const old = JSON.parse(
          this.db.prepare("SELECT body FROM catalog WHERE id=1").get()!
            .body as string,
        ),
        draft = structuredClone(old);
      const result = edit(draft);
      validate(draft, old);
      freeze(draft);
      this.db
        .prepare("UPDATE catalog SET body=? WHERE id=1")
        .run(JSON.stringify(draft));
      this.db.exec("COMMIT");
      this.state = draft;
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
}
export function createItem(k: Collection, input: any) {
  const identifier = id();
  if (k !== "httpEndpoints" && k !== "ndbEndpoints")
    return { ...input, id: identifier, builtin: false };
  const ndb = k === "ndbEndpoints";
  const data =
    input.data ??
    (ndb
      ? { fields: [{ name: "Code", type: "t" }], rows: [] }
      : ["columnar", "paged"].includes(input.envelopeId)
        ? []
        : {});
  const scenes = input.scenes ?? [
    {
      id: id(),
      name: "默认正常回包",
      isDefault: true,
      type: "CUSTOM_DATA",
      data,
    },
  ];
  const base = ndb
    ? {
        mode: "SQL",
        target: "",
        features: {},
        priority: 0,
        returnAll: false,
        tableMode: "SINGLE",
      }
    : {
        method: "GET",
        validateRequired: true,
        params: [],
        envelopeId: "quote4j",
        schema: inferSchema(scenes.find((s: any) => s.isDefault)?.data ?? data),
      };
  const { data: unused, ...rest } = input;
  return {
    ...base,
    groupId: "default",
    mockEnabled: true,
    scenes,
    activeSceneId: scenes[0]?.id,
    conditionRules: [],
    ...rest,
    id: identifier,
  };
}
export function removeItem(
  s: DatabaseState,
  k: Collection,
  item: any,
  params: URLSearchParams,
) {
  const all = endpoints(s);
  requireValue(
    !item.builtin && !(k === "groups" && item.id === "default"),
    "内置项为只读",
  );
  if (k === "groups" && all.some((e) => e.groupId === item.id)) {
    const strategy = params.get("strategy");
    requireValue(
      strategy === "move_default" || strategy === "cascade",
      "分组非空，请选择移动或级联删除",
    );
    if (strategy === "move_default")
      all
        .filter((e) => e.groupId === item.id)
        .forEach((e) => (e.groupId = "default"));
    else {
      s.httpEndpoints = s.httpEndpoints.filter((e) => e.groupId !== item.id);
      s.ndbEndpoints = s.ndbEndpoints.filter((e) => e.groupId !== item.id);
    }
  }
  if (k === "errorTemplates")
    for (const scene of all
      .flatMap((e) => e.scenes)
      .filter((s) => s.type === "ERROR_REF" && s.errorTemplateId === item.id)) {
      requireValue(params.get("detachToInline") === "true", "模板正在使用");
      scene.type = "INLINE_ERROR";
      scene.inlineError = structuredClone(item);
      delete scene.errorTemplateId;
    }
  s[k].splice(
    s[k].findIndex((x) => x.id === item.id),
    1,
  );
}
