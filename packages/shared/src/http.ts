import type { Condition, Endpoint, HttpEndpoint, Json } from "./model.js";
export const normalizePath = (path: string) =>
  path
    .split("?")[0]
    .replace(/\/{2,}/g, "/")
    .replace(/\/$/, "") || "/";
const variable = /^\{([^{}\/]+)\}$/;
export const routeKey = (method: string, path: string) =>
  method.toUpperCase() +
  " " +
  normalizePath(path)
    .split("/")
    .map((s) => (variable.test(s) ? "{}" : s))
    .join("/");
export function matchRoute(
  endpoints: HttpEndpoint[],
  method: string,
  path: string,
) {
  const segments = normalizePath(path).split("/");
  const matches = [];
  for (const endpoint of endpoints) {
    if (
      !endpoint.mockEnabled ||
      (endpoint.method !== method && endpoint.method !== "ANY")
    )
      continue;
    const pattern = normalizePath(endpoint.path).split("/");
    if (pattern.length !== segments.length) continue;
    const params: Record<string, string> = Object.create(null);
    const statics: string[] = [];
    let mask = "";
    if (
      !pattern.every((s, i) => {
        const parameter = variable.exec(s);
        if (parameter) {
          params[parameter[1]] = decodeURIComponent(segments[i]);
          mask += "0";
          return true;
        }
        mask += "1";
        statics.push(s);
        return s === segments[i];
      })
    )
      continue;
    matches.push({
      endpoint,
      params,
      mask,
      count: statics.length,
      words: statics.join("/"),
      rank:
        (statics.length === segments.length ? 2 : 0) +
        Number(endpoint.method === method),
    });
  }
  return matches.sort(
    (a, b) =>
      b.rank - a.rank ||
      b.count - a.count ||
      b.mask.localeCompare(a.mask) ||
      a.words.localeCompare(b.words),
  )[0];
}
export function safeRegex(source: string) {
  if (source.length > 256 || /\\[1-9]|\(\?[=!<]/.test(source))
    throw Error("正则表达式过于复杂");
  const stack: { repeat: boolean; alternative: boolean }[] = [];
  let charset = false;
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === "\\") {
      i++;
      continue;
    }
    if (c === "[") charset = true;
    if (charset) {
      if (c === "]") charset = false;
      continue;
    }
    if (c === "(") {
      stack.push({ repeat: false, alternative: false });
      if (source.slice(i, i + 3) === "(?:") i += 2;
      continue;
    }
    const group = stack.at(-1);
    if (c === ")" && group) {
      stack.pop();
      if (
        /[+*?{]/.test(source[i + 1] || " ") &&
        (group.repeat || group.alternative)
      )
        throw Error("正则表达式存在回溯风险");
      const parent = stack.at(-1);
      if (parent) {
        parent.repeat ||= group.repeat;
        parent.alternative ||= group.alternative;
      }
    } else if (group && /[+*?{]/.test(c)) group.repeat = true;
    else if (group && c === "|") group.alternative = true;
  }
  return new RegExp(source);
}
export const missing = (value: unknown) =>
  value === undefined || value === null || value === "";
export function atPath(value: unknown, path: string): any {
  for (const key of path.split(".")) {
    if (
      value === null ||
      typeof value !== "object" ||
      !Object.hasOwn(value, key)
    )
      return undefined;
    value = (value as Record<string, unknown>)[key];
  }
  return value;
}
export function satisfies(c: Condition, value: unknown) {
  const raw = Array.isArray(value) ? value.join(",") : String(value ?? ""),
    expected = String(c.value ?? "");
  switch (c.operator) {
    case "eq":
      return raw === expected;
    case "ne":
      return raw !== expected;
    case "contains":
      return raw.includes(expected);
    case "empty":
      return missing(value);
    case "notEmpty":
      return !missing(value);
    case "regex":
      return safeRegex(expected).test(raw);
  }
}
export function selectScene(
  endpoint: Endpoint,
  read: (c: Condition) => unknown,
) {
  const rule = endpoint.conditionRules.find(
    (rule) =>
      rule.enabled && rule.conditions.every((c) => satisfies(c, read(c))),
  );
  return endpoint.scenes.find(
    (s) => s.id === (rule?.sceneId ?? endpoint.activeSceneId),
  )!;
}
export function interpolate(value: Json, vars: Record<string, string>): Json {
  if (typeof value === "string")
    return value.replace(
      /\$\{(path|method|timestamp)\}/g,
      (_, key) => vars[key],
    );
  if (Array.isArray(value)) return value.map((v) => interpolate(v, vars));
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, interpolate(v, vars)]),
    );
  return value;
}
