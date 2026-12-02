export type Dictionary = [number, string, string?][];
export const dictionary: Dictionary =
  "lang key gid type queryResult result table field data info flgs adjust factor rank row compressed mode update refresh begin thisBegin rows totalRows msg msg_code sql select openapi param keys name idx"
    .split(" ")
    .map((s) => [0, s]);
export function login(gid: unknown, success = true) {
  let dict = JSON.stringify({ k: dictionary, p: [] });
  dict += " ".repeat((3 - (Buffer.byteLength(dict) % 3)) % 3);
  return {
    type: "login",
    status: success ? "1" : "0",
    name: "mock-ndb",
    id: 1,
    gid,
    time: Date.now(),
    gtsver: 2,
    requestMode: 1,
    b: Buffer.from(dict).toString("base64"),
  };
}
export function readDictionary(packet: any): Dictionary | undefined {
  if (!(Number(packet.gtsver) >= 2) || !packet.b) return;
  const dict = JSON.parse(Buffer.from(packet.b, "base64").toString()).k;
  if (
    !Array.isArray(dict) ||
    dict.some((x) => !Array.isArray(x) || typeof x[1] !== "string")
  )
    throw Error("登录词典无效");
  return dict;
}
function digits(n: number, width = 0) {
  const out = [];
  do {
    out.push(32 + (n % 223));
    n = Math.floor(n / 223);
  } while (n > 0 || out.length < width);
  return out;
}
export function encodeFrame(
  packet: any,
  dict?: Dictionary,
  uplink = false,
): string | Buffer {
  const source = JSON.stringify(packet, (_, v) =>
    typeof v === "boolean" ? Number(v) : v,
  );
  if (!dict || source.includes('\\"') || /[\uD800-\uDFFF]/.test(source))
    return source;
  const exact = new Map(
      dict.flatMap(([type, key], i) => (type === 0 ? [[key, i] as const] : [])),
    ),
    out: number[] = [];
  function string(value: string, key: boolean) {
    let token = 13,
      text = JSON.stringify(value).slice(1, -1),
      index = exact.get(text);
    if (index !== undefined) {
      token = 14;
      text = "";
    } else if (!key) {
      index = dict!.findIndex(([t, h, s]) =>
        t === 1
          ? text.startsWith(h)
          : t === 2
            ? text.endsWith(h)
            : t === 3 &&
              text.startsWith(h) &&
              text.endsWith(s!) &&
              text.length >= h.length + s!.length,
      );
      if (index >= 0) {
        const [t, h, s] = dict![index];
        token = ({ 1: 16, 2: 17, 3: 15 } as Record<number, number>)[t];
        text =
          t === 2
            ? text.slice(0, -h.length)
            : text.slice(h.length, t === 3 ? -s!.length : undefined);
      }
    }
    if (index !== undefined && index >= 0) {
      const d = digits(index);
      if (d.length > 1) out.push(d.length === 2 ? 28 : 29);
      out.push(...d);
    }
    for (const byte of Buffer.from(text)) out.push(byte);
    return token;
  }
  function value(v: any, depth: number) {
    if (depth > 128) throw Error();
    if (v === null) {
      out.push(30);
      return;
    }
    if (Array.isArray(v)) {
      out.push(6);
      for (const x of v) value(x, depth + 1);
      out.push(7);
      return;
    }
    if (typeof v === "object") {
      let first = true;
      for (const [k, x] of Object.entries(v)) {
        const pos = out.length;
        out.push(0);
        const token = string(k, true);
        out[pos] = (first ? 1 : 3) + Number(token === 14);
        first = false;
        value(x, depth + 1);
      }
      out.push(5);
      return;
    }
    if (typeof v === "string") {
      const pos = out.length;
      out.push(0);
      out[pos] = string(v, false);
      return;
    }
    const str = String(Math.abs(v)),
      dec = str.split(".")[1]?.length ?? 0,
      n = Number(str.replace(".", ""));
    if (str.includes("e") || !Number.isSafeInteger(n) || dec > 20)
      throw Error();
    out.push(v < 0 ? 24 : 22);
    if (dec) out.push(26, 32 + dec);
    out.push(...digits(n));
  }
  try {
    value(JSON.parse(source), 0);
    return Buffer.from(
      uplink
        ? [
            152,
            190,
            ...digits(out.length, 4),
            ...digits(Buffer.byteLength(source), 4),
            ...out,
          ]
        : out,
    );
  } catch {
    return source;
  }
}
export function decodeFrame(raw: Buffer | string, dict?: Dictionary): any {
  const b = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
  if (!b.length) throw Error("空帧");
  if (
    (b[0] >= 32 && b[0] !== 152) ||
    ([9, 10, 13].includes(b[0]) &&
      /^[\s]*[\[{]/.test(b.subarray(0, 32).toString()))
  )
    return JSON.parse(b.toString());
  let pos = 0;
  function take() {
    if (pos >= b.length) throw Error("帧提前结束");
    return b[pos++];
  }
  function number(width?: number) {
    let n = 0,
      p = 1,
      i = 0;
    while (width === undefined ? b[pos] >= 32 : i < width) {
      const d = take() - 32;
      if (d < 0 || d >= 223) throw Error("数字编码错误");
      n += d * p;
      p *= 223;
      i++;
    }
    if (!i || !Number.isSafeInteger(n)) throw Error("无效数字");
    return n;
  }
  if (b[0] === 152) {
    pos = 1;
    if (take() !== 190) throw Error("无效帧头");
    const size = number(4);
    number(4);
    if (size !== b.length - 10) throw Error("帧长度不匹配");
  }
  function string(token: number) {
    let prefix = "",
      suffix = "";
    const literal = [1, 3, 8, 13].includes(token);
    if (!literal) {
      const width = b[pos] === 28 ? 2 : b[pos] === 29 ? 3 : 1;
      if (width > 1) take();
      const entry = dict?.[number(width)];
      if (!entry) throw Error("未知词典项");
      if ([2, 4, 9, 14].includes(token)) return entry[1];
      if ([11, 16, 10, 15].includes(token)) prefix = entry[1];
      if ([12, 17].includes(token)) suffix = entry[1];
      else if ([10, 15].includes(token)) suffix = entry[2] ?? "";
    }
    const start = pos;
    while (b[pos] >= 32 || b[pos] === 27) pos++;
    return JSON.parse(
      '"' +
        prefix +
        b
          .subarray(start, pos)
          .toString()
          .replace(/\x1b([rnt])/g, "\\$1") +
        suffix +
        '"',
    );
  }
  function read(token: number, depth: number): any {
    if (depth > 128) throw Error("帧嵌套过深");
    if (token === 1 || token === 2) {
      const entries: [string, any][] = [];
      while (true) {
        const k = string(token);
        entries.push([k, read(take(), depth + 1)]);
        token = take();
        if (token === 5) break;
        if (token !== 3 && token !== 4) throw Error("对象字段格式错误");
      }
      return Object.fromEntries(entries);
    }
    if (token === 5) return {};
    if (token === 7) return [];
    if (
      token === 6 ||
      (token >= 8 && token <= 12) ||
      (token >= 18 && token <= 21)
    ) {
      const arr = [];
      if (token !== 6) arr.push(read(token + (token <= 12 ? 5 : 4), depth + 1));
      while (b[pos] !== 7) arr.push(read(take(), depth + 1));
      pos++;
      return arr;
    }
    if (token >= 13 && token <= 17) return string(token);
    if (token === 30) return null;
    if (token < 22 || token > 25) throw Error("未知帧类型");
    const dec = b[pos] === 26 ? (take(), take() - 32) : 0;
    return (
      (number() * (token % 2 === 1 ? 100 : 1) * (token >= 24 ? -1 : 1)) /
      10 ** dec
    );
  }
  const result = read(take(), 0);
  if (pos !== b.length) throw Error("多余帧内容");
  return result;
}
