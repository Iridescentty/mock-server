import type {
  IncomingMessage,
  ServerResponse,
  IncomingHttpHeaders,
} from "node:http";
import http from "node:http";
import https from "node:https";
import { networkInterfaces } from "node:os";
import { brotliDecompressSync, gunzipSync, inflateSync } from "node:zlib";
import { previewLimit } from "../capture/logs.js";
export function json(res: ServerResponse, status: number, data: unknown) {
  res.statusCode = status;
  if (!res.hasHeader("content-type"))
    res.setHeader("content-type", "application/json; charset=utf-8");
  res.end(JSON.stringify(data));
}
export async function body(req: IncomingMessage, limit = 8 * 1024 * 1024) {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Error("内容超过大小限制");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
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
export class Preview {
  size = 0;
  chunks: Buffer[] = [];
  add(c: Buffer) {
    this.size += c.length;
    if (this.size <= previewLimit) this.chunks.push(c);
    else this.chunks = [];
  }
  text(headers: IncomingHttpHeaders) {
    if (
      this.size > previewLimit ||
      !/(?:text|json|xml|javascript|urlencoded)/i.test(
        headers["content-type"] ?? "",
      )
    )
      return "";
    const raw = Buffer.concat(this.chunks);
    const decode = {
      gzip: gunzipSync,
      br: brotliDecompressSync,
      deflate: inflateSync,
    }[String(headers["content-encoding"])];
    try {
      return (
        decode ? decode(raw, { maxOutputLength: previewLimit }) : raw
      ).toString();
    } catch {
      return "";
    }
  }
}
