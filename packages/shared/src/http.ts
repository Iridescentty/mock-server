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
type Ranges = [number, number][];
const digit: Ranges = [[48, 57]];
const word: Ranges = [...digit, [65, 90], [95, 95], [97, 122]];
const space: Ranges = [
  [9, 13],
  [32, 32],
  [160, 160],
  [5760, 5760],
  [8192, 8202],
  [8232, 8233],
  [8239, 8239],
  [8287, 8287],
  [12288, 12288],
  [65279, 65279],
];
const maxRegexStates = 1024;
export const maxHttpBodyBytes = 8 * 1024 * 1024;
function regexError(reason: string): never {
  throw Error("正则表达式" + reason);
}

function union(...sets: Ranges[]): Ranges {
  const out: Ranges = [];
  for (const [lo, hi] of sets.flat().sort((a, b) => a[0] - b[0])) {
    const last = out.at(-1);
    if (last && lo <= last[1] + 1) last[1] = Math.max(last[1], hi);
    else out.push([lo, hi]);
  }
  return out;
}

function complement(ranges: Ranges): Ranges {
  const out: Ranges = [];
  let start = 0;
  for (const [lo, hi] of ranges) {
    if (start < lo) out.push([start, lo - 1]);
    start = hi + 1;
  }
  if (start <= 65535) out.push([start, 65535]);
  return out;
}

const sets: Record<string, Ranges> = {
  d: digit,
  D: complement(digit),
  w: word,
  W: complement(word),
  s: space,
  S: complement(space),
};
const dot = complement([
  [10, 10],
  [13, 13],
  [8232, 8233],
]);
const single = (code: number): Ranges => [[code, code]];
function contains(ranges: Ranges, code: number) {
  if (Number.isNaN(code)) return false;
  let lo = 0,
    hi = ranges.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    const [start, end] = ranges[mid];
    if (code < start) hi = mid;
    else if (code > end) lo = mid + 1;
    else return true;
  }
  return false;
}
type Assertion = "begin" | "end" | "boundary" | "nonBoundary";
type Pattern =
  | { kind: "char"; ranges: Ranges }
  | { kind: "assert"; test: Assertion }
  | { kind: "sequence" | "alternative"; parts: Pattern[] }
  | { kind: "repeat"; atom: Pattern; min: number; max: number };

class PatternParser {
  private pos = 0;
  constructor(private source: string) {}
  private get current() {
    return this.source.charAt(this.pos);
  }
  private take(token: string) {
    if (!this.source.startsWith(token, this.pos)) return false;
    this.pos += token.length;
    return true;
  }
  parse() {
    const pattern = this.alternatives();
    if (this.pos !== this.source.length) regexError("括号不匹配");
    return pattern;
  }
  private alternatives(): Pattern {
    const branches: Pattern[] = [];
    do {
      const parts: Pattern[] = [];
      while (this.current && this.current !== ")" && this.current !== "|")
        parts.push(this.term());
      branches.push(
        parts.length === 1 ? parts[0] : { kind: "sequence", parts },
      );
    } while (this.take("|"));
    return branches.length === 1
      ? branches[0]
      : { kind: "alternative", parts: branches };
  }
  private bounds(): [number, number] | undefined {
    if (this.take("*")) return [0, Infinity];
    if (this.take("+")) return [1, Infinity];
    if (this.take("?")) return [0, 1];
    if (this.current !== "{") return;
    const count = /^\{(\d+)(?:,(\d*))?\}/.exec(this.source.slice(this.pos));
    if (!count) return;
    this.pos += count[0].length;
    const min = Number(count[1]),
      max =
        count[2] === undefined
          ? min
          : count[2] === ""
            ? Infinity
            : Number(count[2]);
    if (min > max || min > maxRegexStates || (count[2] && max > maxRegexStates))
      regexError("重复次数超限或范围无效");
    return [min, max];
  }
  private term(): Pattern {
    const grouped = this.current === "(";
    if (this.bounds()) regexError("量词缺少匹配项");
    const atom = this.atom(),
      bounds = this.bounds();
    if (!bounds) return atom;
    if (atom.kind === "assert" && !grouped) regexError("断言不能直接重复");
    this.take("?");
    return { kind: "repeat", atom, min: bounds[0], max: bounds[1] };
  }
  private atom(): Pattern {
    if (this.take("(")) {
      if (this.take("?") && !this.take(":")) regexError("不支持环视或特殊分组");
      const inner = this.alternatives();
      if (!this.take(")")) regexError("缺少右括号");
      return inner;
    }
    if (this.take("^")) return { kind: "assert", test: "begin" };
    if (this.take("$")) return { kind: "assert", test: "end" };
    if (this.take(".")) return { kind: "char", ranges: dot };
    if (this.take("[")) return { kind: "char", ranges: this.charClass() };
    if (this.take("\\b")) return { kind: "assert", test: "boundary" };
    if (this.take("\\B")) return { kind: "assert", test: "nonBoundary" };
    return { kind: "char", ranges: this.character(false) };
  }
  private charClass(): Ranges {
    const invert = this.take("^"),
      members: Ranges = [];
    while (!this.take("]")) {
      if (!this.current) regexError("字符类缺少右方括号");
      const left = this.character(true);
      if (this.current === "-" && this.source[this.pos + 1] !== "]") {
        this.pos++;
        const right = this.character(true);
        const lo = left[0][0],
          hi = right[0][0];
        if (
          left.length !== 1 ||
          lo !== left[0][1] ||
          right.length !== 1 ||
          hi !== right[0][1] ||
          lo > hi
        )
          regexError("字符范围无效");
        members.push([lo, hi]);
      } else members.push(...left);
    }
    const ranges = union(members);
    return invert ? complement(ranges) : ranges;
  }
  private character(inClass: boolean): Ranges {
    const escaped = this.take("\\");
    if (!this.current) regexError("字符或转义不完整");
    const c = this.source[this.pos++];
    if (!escaped) return single(c.charCodeAt(0));
    if (sets[c]) return sets[c];
    if (/[1-9]/.test(c))
      regexError(inClass ? "不支持八进制转义" : "不支持反向引用");
    if (c === "k" && this.current === "<") regexError("不支持命名反向引用");
    if (c === "0" && /\d/.test(this.current)) regexError("不支持八进制转义");
    if (c === "x" || c === "u") {
      const length = c === "x" ? 2 : 4,
        hex = this.source.slice(this.pos, this.pos + length);
      if (hex.length !== length || !/^[\da-f]+$/i.test(hex))
        regexError("十六进制转义无效");
      this.pos += length;
      return single(parseInt(hex, 16));
    }
    if (c === "c") {
      if (!/[a-z]/i.test(this.current)) regexError("控制字符转义无效");
      return single(this.source.charCodeAt(this.pos++) % 32);
    }
    const escapes: Record<string, number> = {
      n: 10,
      r: 13,
      t: 9,
      v: 11,
      f: 12,
      b: 8,
      "0": 0,
    };
    return single(escapes[c] ?? c.charCodeAt(0));
  }
}

interface Edges {
  nullable: boolean;
  first: Ranges;
  last: Ranges;
  leadingRepeats: Ranges;
  trailingRepeats: Ranges;
  composite: boolean;
}
function validateRepetitions(node: Pattern): Edges {
  const result: Edges = {
    nullable: true,
    first: [],
    last: [],
    leadingRepeats: [],
    trailingRepeats: [],
    composite: false,
  };
  if (node.kind === "assert") return result;
  if (node.kind === "char")
    return {
      ...result,
      nullable: false,
      first: node.ranges,
      last: node.ranges,
    };
  if (node.kind === "repeat") {
    const child = validateRepetitions(node.atom);
    if (child.composite) regexError("不允许重复含量词或分支的分组");
    const repeated =
      node.min !== node.max ? union(child.first, child.last) : [];
    return {
      ...result,
      nullable: node.min === 0 || child.nullable,
      first: node.max ? child.first : [],
      last: node.max ? child.last : [],
      leadingRepeats: repeated,
      trailingRepeats: repeated,
      composite: true,
    };
  }
  const parts = node.parts.map(validateRepetitions);
  if (node.kind === "alternative")
    return {
      nullable: parts.some((p) => p.nullable),
      first: union(...parts.map((p) => p.first)),
      last: union(...parts.map((p) => p.last)),
      leadingRepeats: union(...parts.map((p) => p.leadingRepeats)),
      trailingRepeats: union(...parts.map((p) => p.trailingRepeats)),
      composite: true,
    };
  for (const p of parts) {
    if (
      result.trailingRepeats.some(([a, b]) =>
        p.leadingRepeats.some(([c, d]) => a <= d && c <= b),
      )
    )
      regexError("相邻重复项的字符范围重叠");
    if (result.nullable) {
      result.first = union(result.first, p.first);
      result.leadingRepeats = union(result.leadingRepeats, p.leadingRepeats);
    }
    result.last = p.nullable ? union(result.last, p.last) : p.last;
    result.trailingRepeats = p.nullable
      ? union(result.trailingRepeats, p.trailingRepeats)
      : p.trailingRepeats;
    result.nullable &&= p.nullable;
    result.composite ||= p.composite;
  }
  return result;
}

type State =
  | { kind: "match" }
  | { kind: "char"; ranges: Ranges; next: number }
  | { kind: "assert"; test: Assertion; next: number }
  | { kind: "split"; targets: number[] };

function compileRegex(root: Pattern) {
  const states: State[] = [{ kind: "match" }];
  function emit(state: State) {
    if (states.length >= maxRegexStates) regexError("展开后超过 " + maxRegexStates + " 个状态");
    return states.push(state) - 1;
  }
  function compile(node: Pattern, next: number): number {
    switch (node.kind) {
      case "char":
      case "assert":
        return emit({ ...node, next });
      case "sequence":
        return node.parts.reduceRight((out, part) => compile(part, out), next);
      case "alternative":
        return emit({
          kind: "split",
          targets: node.parts.map((part) => compile(part, next)),
        });
      case "repeat": {
        let head = next;
        if (node.max === Infinity) {
          const fork = { kind: "split" as const, targets: [next] };
          head = emit(fork);
          fork.targets.push(compile(node.atom, head));
        } else {
          for (let i = node.min; i < node.max; i++)
            head = emit({
              kind: "split",
              targets: [head, compile(node.atom, head)],
            });
        }
        for (let i = 0; i < node.min; i++) head = compile(node.atom, head);
        return head;
      }
    }
  }
  const start = compile(root, 0);
  const entry = states[start];
  const anchored = entry.kind === "assert" && entry.test === "begin";
  return Object.freeze({
    test(raw: string): boolean {
      if (raw.length > maxHttpBodyBytes) return false;
      const visited = new Uint32Array(states.length);
      let work: number[] = [],
        following: number[] = [];
      for (let pos = 0; pos <= raw.length; pos++) {
        const code = raw.charCodeAt(pos),
          generation = pos + 1;
        // All search starts share one epsilon closure per input position.
        if (pos === 0 || !anchored) work.push(start);
        while (work.length) {
          const index = work.pop()!;
          if (visited[index] === generation) continue;
          visited[index] = generation;
          const state = states[index];
          switch (state.kind) {
            case "match":
              return true;
            case "split":
              work.push(...state.targets);
              break;
            case "char":
              if (contains(state.ranges, code)) following.push(state.next);
              break;
            case "assert": {
              let hit: boolean;
              if (state.test === "begin") hit = pos === 0;
              else if (state.test === "end") hit = pos === raw.length;
              else {
                const boundary =
                  contains(word, raw.charCodeAt(pos - 1)) !==
                  contains(word, code);
                hit = state.test === "boundary" ? boundary : !boundary;
              }
              if (hit) work.push(state.next);
              break;
            }
          }
        }
        if (anchored && following.length === 0) return false;
        const empty = work;
        work = following;
        following = empty;
      }
      return false;
    },
  });
}

const regexCache = new Map<string, ReturnType<typeof compileRegex>>();
export function safeRegex(source: string) {
  if (typeof source !== "string" || source.length > 256)
    regexError("长度或类型无效");
  const cached = regexCache.get(source);
  if (cached) return cached;
  const tree = new PatternParser(source).parse();
  validateRepetitions(tree);
  const matcher = compileRegex(tree);
  if (regexCache.size >= 128)
    regexCache.delete(regexCache.keys().next().value!);
  regexCache.set(source, matcher);
  return matcher;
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
      try {
        return safeRegex(expected).test(raw);
      } catch {
        return false;
      } // Persisted rules can predate the supported syntax and limits.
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
