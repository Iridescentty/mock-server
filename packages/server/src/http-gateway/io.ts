import type {
  IncomingMessage,
  ServerResponse,
  IncomingHttpHeaders,
} from "node:http";
import http from "node:http";
import https from "node:https";
import { networkInterfaces } from "node:os";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import { Transform, type TransformCallback } from "node:stream";
import { maxHttpBodyBytes } from "@mock-server/shared";
import { previewLimit } from "../capture/logs.js";
export function json(res: ServerResponse, status: number, data: unknown) {
  res.statusCode = status;
  if (!res.hasHeader("content-type"))
    res.setHeader("content-type", "application/json; charset=utf-8");
  res.end(JSON.stringify(data));
}
export async function body(req: IncomingMessage, limit = maxHttpBodyBytes) {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Error("内容超过大小限制");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
interface Coding {
  raw: string;
  name: string;
  hasParameters: boolean;
}

export function codingList(header = ""): Coding[] {
  const codings: Coding[] = [];
  let start = 0;
  let quoted = false;
  for (let i = 0; i <= header.length; i++) {
    if (i < header.length) {
      if (quoted && header[i] === "\\" && i + 1 < header.length) {
        i++;
        continue;
      }
      if (header[i] === '"') quoted = !quoted;
      if (header[i] !== "," || quoted) continue;
    }
    const raw = header.slice(start, i).trim();
    start = i + 1;
    if (!raw) continue;
    const separator = raw.indexOf(";");
    const token = separator < 0 ? raw : raw.slice(0, separator);
    codings.push({
      raw,
      name: quoted ? "" : token.trim().toLowerCase(),
      hasParameters:
        separator >= 0 && raw.slice(separator + 1).trim().length > 0,
    });
  }
  return codings;
}
export function cleanHeaders(headers: IncomingHttpHeaders) {
  const skip = new Set([
    "connection",
    "proxy-connection",
    "keep-alive",
    "proxy-authenticate",
    "proxy-authorization",
    "te",
    "trailer",
    "transfer-encoding",
    "upgrade",
    "host",
    ...(headers.connection ?? "")
      .toLowerCase()
      .split(",")
      .map((x) => x.trim()),
  ]);
  return Object.fromEntries(
    Object.entries(headers).filter(([k, v]) => v !== undefined && !skip.has(k)),
  );
}
export function targetUrl(base: string, path: string) {
  if (!path.startsWith("/") || /[\r\n]/.test(path)) throw Error("无效请求路径");
  const url = new URL(base);
  const q = path.indexOf("?");
  url.pathname =
    url.pathname.replace(/\/$/, "") + (q < 0 ? path : path.slice(0, q));
  url.search = q < 0 ? "" : path.slice(q);
  return url;
}
export function localTarget(url: URL, ports: number[]) {
  const name = url.hostname.replace(/^\[|\]$/g, "");
  return (
    (name === "localhost" ||
      name === "::1" ||
      name === "0.0.0.0" ||
      name === "::" ||
      name.startsWith("127.") ||
      Object.values(networkInterfaces())
        .flat()
        .some((x) => x?.address === name)) &&
    ports.includes(
      Number(
        url.port || (["https:", "wss:"].includes(url.protocol) ? 443 : 80),
      ),
    )
  );
}
export const transport = (url: URL) =>
  url.protocol === "https:" ? https : http;
interface CapturePreview {
  preview: string;
  previewTruncated?: boolean;
}

export function textPrefix(text: string): CapturePreview {
  if (Buffer.byteLength(text) <= previewLimit) return { preview: text };
  const prefix = Buffer.allocUnsafe(previewLimit);
  const length = prefix.write(text);
  return {
    preview: prefix.toString("utf8", 0, length),
    previewTruncated: true,
  };
}

export function captureJson(log: CapturePreview) {
  if (log.previewTruncated)
    throw Error("抓包响应超过 256KB 已截断，请使用线上录制生成 Mock");
  try {
    return JSON.parse(log.preview);
  } catch {
    throw Error("抓包响应不是完整 JSON，无法生成 Mock");
  }
}

export class Preview extends Transform {
  size = 0;
  private chunks: Buffer[] = [];
  private stored = 0;
  private truncated = false;
  private readonly plain: boolean;
  private readonly decoder?: Transform;
  private pending?: () => void;

  constructor(headers: IncomingHttpHeaders) {
    super();
    const text = /(?:text|json|xml|javascript|urlencoded)/i.test(
      headers["content-type"] ?? "",
    );
    const transfer = codingList(headers["transfer-encoding"]);
    // IncomingMessage has already removed the final chunk framing.
    if (transfer.at(-1)?.name === "chunked") transfer.pop();
    const encodings = [
      ...codingList(headers["content-encoding"]),
      ...transfer,
    ].filter((coding) => coding.name !== "identity");
    this.plain = text && encodings.length === 0;
    if (!text || encodings.length !== 1 || encodings[0].hasParameters) return;
    switch (encodings[0].name) {
      case "gzip":
        this.decoder = createGunzip();
        break;
      case "br":
        this.decoder = createBrotliDecompress();
        break;
      case "deflate":
        this.decoder = createInflate();
        break;
    }
    if (this.decoder) {
      this.decoder.on("data", (chunk) => this.collect(chunk));
      this.decoder.on("error", () => {
        this.chunks = [];
        this.stored = 0;
      });
      this.decoder.once("close", () => this.pending?.());
      this.once("close", () => this.decoder?.destroy());
    }
  }

  private collect(chunk: Buffer) {
    if (this.truncated) return;
    const n = Math.min(previewLimit - this.stored, chunk.length);
    if (n) {
      this.chunks.push(
        n === chunk.length ? chunk : Buffer.from(chunk.subarray(0, n)),
      );
      this.stored += n;
    }
    if (n < chunk.length) {
      this.truncated = true;
      this.decoder?.destroy();
    }
  }

  override _transform(
    chunk: Buffer,
    _: BufferEncoding,
    done: TransformCallback,
  ) {
    this.size += chunk.length;
    if (this.plain) this.collect(chunk);
    if (!this.decoder || this.decoder.destroyed) return done(null, chunk);
    const forward = () => {
      if (this.pending !== forward) return;
      this.pending = undefined;
      done(null, chunk);
    };
    this.pending = forward;
    this.decoder.write(chunk, forward);
  }

  override _flush(done: TransformCallback) {
    if (!this.decoder || this.decoder.destroyed) return done();
    this.pending = () => {
      this.pending = undefined;
      done();
    };
    this.decoder.end();
  }

  snapshot(): CapturePreview {
    const bytes = Buffer.concat(this.chunks, this.stored);
    const text = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes, {
      stream: this.truncated,
    });
    return this.truncated
      ? { ...textPrefix(text), previewTruncated: true }
      : textPrefix(text);
  }
}
