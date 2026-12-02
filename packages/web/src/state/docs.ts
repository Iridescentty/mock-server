import type {
  Condition,
  EnvelopePreset,
  ErrorTemplate,
  Fault,
  HttpEndpoint,
  Json,
  NdbEndpoint,
  NdbFeatures,
} from "@mock-server/shared";
import { envelopes as builtinEnvelopes, wrap } from "@mock-server/shared";

const OP_SYMBOLS: Record<Condition["operator"], string> = {
  eq: "=",
  ne: "!=",
  contains: "包含",
  empty: "为空",
  notEmpty: "非空",
  regex: "~",
};

export function formatConditionText(c: Condition): string {
  const lhs = c.key ? c.source + "." + c.key : c.source;
  const op = OP_SYMBOLS[c.operator] ?? c.operator;
  if (c.operator === "empty" || c.operator === "notEmpty") return lhs + " " + op;
  return lhs + " " + op + " " + JSON.stringify(c.value ?? "");
}

export function buildHttpSample(endpoint: HttpEndpoint, availableEnvelopes?: EnvelopePreset[]): Json {
  const scene = endpoint.scenes.find((s) => s.isDefault) ?? endpoint.scenes.find((s) => s.type === "CUSTOM_DATA");
  const env =
    availableEnvelopes?.find((x) => x.id === endpoint.envelopeId) ??
    builtinEnvelopes.find((x) => x.id === endpoint.envelopeId);
  try {
    return env ? wrap(env, scene?.data ?? null, scene?.page ?? {}, endpoint.schema) : (scene?.data ?? null);
  } catch {
    return scene?.data ?? null;
  }
}

export interface DocFaultRow {
  id: string;
  name: string;
  code: string;
  summary: string;
  rules: string;
}

function resolveFault(
  scene: HttpEndpoint["scenes"][number],
  templates: ErrorTemplate[],
): Fault | undefined {
  if (scene.type === "INLINE_ERROR") return scene.inlineError;
  if (scene.type === "ERROR_REF") return templates.find((t) => t.id === scene.errorTemplateId);
  return undefined;
}

function summarizeBody(value: Json | undefined): string {
  if (value === undefined) return "—";
  const raw = typeof value === "string" ? value : JSON.stringify(value);
  return raw.length > 120 ? raw.slice(0, 117) + "..." : raw;
}

export function summarizeFaultScenes(
  endpoint: HttpEndpoint | NdbEndpoint,
  errorTemplates: ErrorTemplate[] = [],
): DocFaultRow[] {
  const isHttp = "method" in endpoint;
  return endpoint.scenes
    .filter((s) => s.type !== "CUSTOM_DATA")
    .map((s) => {
      const f = resolveFault(s, errorTemplates);
      const delayMs = s.delayMs ?? f?.delayMs ?? 0;
      const delaySuffix = delayMs > 0 ? " · 延迟 " + delayMs + "ms" : "";

      let code: string;
      let summary: string;
      if (!f) {
        code = "未知模板";
        summary = "未找到关联错误模板";
      } else if (f.action === "disconnect") {
        code = "disconnect" + delaySuffix;
        summary = "服务端主动断连";
      } else if (f.action === "hang") {
        code = "hang";
        summary = "服务端静默挂起";
      } else if (isHttp) {
        code = "HTTP " + (f.status ?? 200) + delaySuffix;
        summary = f.body !== undefined ? summarizeBody(f.body) : (f.msg ?? "—");
      } else {
        code = (f.msg_code !== undefined ? String(f.msg_code) : "—") + delaySuffix;
        summary = f.msg ?? "—";
      }

      const bound = endpoint.conditionRules.filter((r) => r.sceneId === s.id);
      const ruleParts = bound.map(
        (r) => r.conditions.map(formatConditionText).join(" 且 ") + (r.enabled ? "" : "（未启用）"),
      );
      if (endpoint.activeSceneId === s.id) ruleParts.unshift("当前默认生效");
      const rules = ruleParts.length ? ruleParts.join("；") : "手动切换生效";

      return { id: s.id, name: s.name, code, summary, rules };
    });
}

export function buildNdbQueryCall(
  endpoint: Pick<NdbEndpoint, "mode" | "target" | "features">,
  columns: string[] = [],
): string {
  const exact = endpoint.features?.exactSql?.trim();
  const query = exact
    ? exact
    : endpoint.mode === "OPENAPI"
      ? endpoint.target + "()"
      : "select " +
        (columns.length ? columns.join(",") : "*") +
        " from " +
        (endpoint.target || "md.quote") +
        (endpoint.features?.targetKeys?.length ? "(" + endpoint.features.targetKeys.join(",") + ")" : "") +
        (endpoint.features?.whereContains?.trim() ? " where " + endpoint.features.whereContains.trim() : "");
  return "table.query(" + JSON.stringify(query) + ");";
}

export function summarizeNdbFeatures(features: NdbFeatures | undefined): string[] {
  if (!features) return [];
  const items: string[] = [];
  if (features.exactSql?.trim()) items.push("精确 SQL：" + features.exactSql.trim());
  if (features.targetKeys?.length) items.push("标的主键：" + features.targetKeys.join(", "));
  if (features.whereContains?.trim()) items.push("WHERE 包含：" + features.whereContains.trim());
  if (features.params?.length) {
    items.push("位置参数：" + features.params.map(formatConditionText).join(" 且 "));
  }
  return items;
}
