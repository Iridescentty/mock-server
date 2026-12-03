import type {
  CaptureLog,
  Condition,
  Endpoint,
  EndpointScene,
  ErrorTemplate,
  Fault,
  HealthResponse,
  HttpEndpoint,
  Rule,
} from "@mock-server/shared";
import { safeRegex } from "@mock-server/shared";

export const newId = () =>
  globalThis.crypto?.randomUUID?.() ?? "id-" + Date.now().toString(36) + Math.random().toString(36).slice(2);

export function activeScene(e: Endpoint): EndpointScene | undefined {
  return e.scenes.find((s) => s.id === e.activeSceneId) ?? e.scenes.find((s) => s.isDefault);
}

export function isFaultScene(scene: EndpointScene | undefined) {
  return !!scene && scene.type !== "CUSTOM_DATA";
}

export function isFaultActive(e: Endpoint) {
  return isFaultScene(activeScene(e));
}

/** Gateway order: required-param validation runs before scene selection. */
export function requiredPriorityHint(e: HttpEndpoint, sceneId = e.activeSceneId): string | null {
  const scene = e.scenes.find((s) => s.id === sceneId);
  if (!e.validateRequired || !isFaultScene(scene)) return null;
  const required = e.params.filter((p) => p.required).map((p) => p.name);
  if (!required.length) return null;
  return (
    "已开启必填校验：缺少 " + required.join("、") + " 的请求会优先返回 400，异常场景仅对参数齐全的请求生效"
  );
}

export function uniqueSceneName(scenes: EndpointScene[], base: string) {
  const names = new Set(scenes.map((s) => s.name));
  if (!names.has(base)) return base;
  let i = 2;
  while (names.has(base + " " + i)) i++;
  return base + " " + i;
}

export function createScene(
  kind: EndpointScene["type"],
  protocol: "HTTP" | "NDB",
  scenes: EndpointScene[],
  templates: ErrorTemplate[],
  data: EndpointScene["data"],
): EndpointScene {
  const id = newId();
  if (kind === "ERROR_REF") {
    const t = templates.find((x) => x.protocol === protocol);
    return {
      id,
      name: uniqueSceneName(scenes, t ? t.name : "错误模板"),
      type: "ERROR_REF",
      errorTemplateId: t?.id,
      data: null,
    };
  }
  if (kind === "INLINE_ERROR")
    return {
      id,
      name: uniqueSceneName(scenes, "自定义错误"),
      type: "INLINE_ERROR",
      inlineError:
        protocol === "NDB"
          ? { msg_code: -1, msg: "自定义错误" }
          : { status: 500, body: { code: -1, message: "自定义错误", result: null } },
      data: null,
    };
  return { id, name: uniqueSceneName(scenes, "自定义数据"), type: "CUSTOM_DATA", data: structuredClone(data) };
}

export function removeScene<E extends Endpoint>(e: E, sceneId: string): E {
  const target = e.scenes.find((s) => s.id === sceneId);
  if (!target || target.isDefault) throw Error("默认正常场景不可删除");
  const fallback = e.scenes.find((s) => s.isDefault)!;
  return {
    ...e,
    scenes: e.scenes.filter((s) => s.id !== sceneId),
    activeSceneId: e.activeSceneId === sceneId ? fallback.id : e.activeSceneId,
    conditionRules: e.conditionRules.filter((r) => r.sceneId !== sceneId),
  };
}

export function moveItem<T>(list: T[], index: number, delta: number): T[] {
  const to = index + delta;
  if (to < 0 || to >= list.length) return list;
  const next = list.slice();
  const [item] = next.splice(index, 1);
  next.splice(to, 0, item);
  return next;
}

export function newRule(e: Endpoint, protocol: "HTTP" | "NDB"): Rule {
  const target = e.scenes.find((s) => !s.isDefault) ?? e.scenes[0];
  const condition: Condition =
    protocol === "HTTP"
      ? { source: "query", key: "", operator: "eq", value: "" }
      : { source: "param", key: "1", operator: "eq", value: "" };
  return { enabled: true, sceneId: target.id, conditions: [condition] };
}

export const SOURCES: Record<"HTTP" | "NDB", Condition["source"][]> = {
  HTTP: ["query", "header", "path", "body"],
  NDB: ["param", "canonicalSql", "targetKeys", "canonicalWhere"],
};

export const OPERATORS: { value: Condition["operator"]; label: string }[] = [
  { value: "eq", label: "等于" },
  { value: "ne", label: "不等于" },
  { value: "contains", label: "包含" },
  { value: "empty", label: "为空" },
  { value: "notEmpty", label: "非空" },
  { value: "regex", label: "正则" },
];

export type Tone = "mock" | "proxy" | "err" | "indigo";

export function captureTone(log: CaptureLog): { tone: Tone; label: string } {
  switch (log.category) {
    case "mock":
      return log.status >= 400 || (log.status < 0 && log.protocol !== "HTTP")
        ? { tone: "err", label: "[ERR]" }
        : { tone: "mock", label: "[MOCK]" };
    case "proxy":
      return { tone: "proxy", label: "[PROXY]" };
    case "validation":
      return { tone: "err", label: "[400]" };
    default:
      return { tone: "err", label: "[ERR]" };
  }
}

export function appendLog(list: CaptureLog[], log: CaptureLog, limit = 1000): CaptureLog[] {
  if (list.some((l) => l.id === log.id)) return list;
  const next = [log, ...list];
  return next.length > limit ? next.slice(0, limit) : next;
}

export function mergeLogs(current: CaptureLog[], incoming: CaptureLog[], limit = 1000): CaptureLog[] {
  if (limit <= 0) return [];
  const ts = (l: CaptureLog) => Date.parse(l.timestamp) || 0;
  const hasSeq = (l: CaptureLog): l is CaptureLog & { seq: number } => typeof l.seq === "number";
  const compareLogs = (a: CaptureLog, b: CaptureLog) => {
    const dt = ts(b) - ts(a);
    if (dt !== 0) return dt;
    if (hasSeq(a) && hasSeq(b)) return b.seq - a.seq;
    return 0;
  };
  const dedupe = (items: CaptureLog[]) => {
    const seen = new Set<string>();
    const out: CaptureLog[] = [];
    for (const item of items) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      out.push(item);
    }
    return out;
  };

  const serverLogs = dedupe(incoming);
  if (!serverLogs.length) {
    const onlyCurrent = dedupe(current);
    onlyCurrent.sort(compareLogs);
    return onlyCurrent.length > limit ? onlyCurrent.slice(0, limit) : onlyCurrent;
  }

  const incomingIds = new Set(serverLogs.map((l) => l.id));
  const head = serverLogs[0];
  const headTs = ts(head);
  const firstOverlapIdx = current.findIndex((l) => incomingIds.has(l.id));

  const inFlight: CaptureLog[] = [];
  const trailingHistory: CaptureLog[] = [];
  current.forEach((l, idx) => {
    if (incomingIds.has(l.id)) return;
    const t = ts(l);
    let isNew = false;
    if (t > headTs) {
      isNew = true;
    } else if (t === headTs) {
      if (hasSeq(l) && hasSeq(head)) {
        isNew = l.seq > head.seq;
      } else {
        isNew = (firstOverlapIdx >= 0 && idx < firstOverlapIdx) || (firstOverlapIdx < 0 && current.length < limit);
      }
    }
    if (isNew) {
      inFlight.push(l);
    } else if (serverLogs.length < limit) {
      trailingHistory.push(l);
    }
  });

  const combined = dedupe([...inFlight, ...serverLogs, ...trailingHistory]);
  combined.sort(compareLogs);
  return combined.length > limit ? combined.slice(0, limit) : combined;
}

export function isSaveShortcut(e: { key: string; metaKey: boolean; ctrlKey: boolean }) {
  return (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s";
}

export type Theme = "light" | "dark";
export const THEME_KEY = "mock-server.theme";
export function resolveTheme(stored: string | null | undefined): Theme {
  return stored === "dark" ? "dark" : "light";
}

export function patchFault(fault: Fault, patch: Partial<Fault>): Fault {
  const next: Fault = { ...fault, ...patch };
  if (patch.action !== undefined && patch.action !== "delay" && patch.delayMs === undefined) {
    next.delayMs = 0;
  }
  return next;
}

export function ndbFaultIssue(f: Fault | undefined): string | null {
  if (!f) return "缺少错误定义";
  if (f.action === "hang" || f.action === "disconnect") return null;
  if (!Number.isInteger(f.msg_code) || (f.msg_code ?? 0) >= 0) return "NDB 错误码须为负整数（如 -48）";
  if (!f.msg?.trim()) return "NDB 错误文案不能为空";
  return null;
}

export function conditionRegexIssue(conditions: Condition[] | undefined): string | null {
  for (const c of conditions ?? [])
    if (c.operator === "regex")
      try {
        safeRegex(c.value ?? "");
      } catch (e) {
        return "正则「" + (c.value ?? "") + "」被拦截：" + (e as Error).message;
      }
  return null;
}

export function regexIssue(rules: Rule[]): string | null {
  for (const r of rules) {
    const issue = conditionRegexIssue(r.conditions);
    if (issue) return issue;
  }
  return null;
}

export type GatewayInfo =
  | Pick<HealthResponse, "ports" | "publicPorts" | "addresses">
  | { http: number; ndb: number }
  | null
  | undefined;

export function gatewayPorts(info?: GatewayInfo): { http: number; ndb: number } {
  if (!info) return { http: 3001, ndb: 3002 };
  if ("ports" in info) {
    return info.publicPorts ?? { http: info.ports.http, ndb: info.ports.ndb };
  }
  return { http: info.http, ndb: info.ndb };
}

export function gatewayAddresses(info?: GatewayInfo, fallbackHost?: string): { http: string; ndb: string } {
  if (info && "addresses" in info && info.addresses) {
    return { http: info.addresses.http, ndb: info.addresses.ndb };
  }
  const ports = gatewayPorts(info);
  const host =
    fallbackHost ||
    (typeof location === "undefined" ? "127.0.0.1" : location.hostname || "127.0.0.1");
  return {
    http: "http://" + host + ":" + ports.http,
    ndb: "ws://" + host + ":" + ports.ndb,
  };
}
