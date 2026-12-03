import WebSocket from "ws";
import type { IncomingHttpHeaders } from "node:http";
import { brotliDecompressSync, gunzipSync, inflateSync } from "node:zlib";
import type { HttpTrial, SystemConfig } from "@mock-server/shared";
import { targetUrl, transport, cleanHeaders } from "../http-gateway/io.js";
import {
  decodeFrame,
  readDictionary,
  type Dictionary,
} from "../ndb-codec/frame.js";
import { bytes, encodeLegacySql, send } from "../ndb-gateway/index.js";
import { parseSql } from "../ndb-gateway/query.js";
import { decodeData, type WireTable } from "../ndb-codec/table.js";
export async function httpTrial(
  base: string,
  input: HttpTrial,
  config: SystemConfig,
  recording = false,
) {
  const url = targetUrl(base, input.path);
  const method = (input.method ?? "GET").toUpperCase(),
    raw =
      typeof input.body === "string" ? input.body : JSON.stringify(input.body);
  const headers = cleanHeaders(
    Object.fromEntries(
      Object.entries(input.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]),
    ),
  );
  delete headers["content-length"];
  if (recording) headers["x-mock-server-hop"] = "1";
  if (raw !== undefined && !headers["content-type"])
    headers["content-type"] = "application/json";
  return new Promise<{
    status: number;
    headers: IncomingHttpHeaders;
    body: any;
  }>((resolve, reject) => {
    const req = transport(url).request(
      url,
      {
        method,
        headers,
        rejectUnauthorized: !config.ignoreTlsErrors,
        signal: AbortSignal.timeout(config.httpTimeoutMs),
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0,
          limit = 4 * 1024 * 1024;
        res.on("data", (chunk) => {
          size += chunk.length;
          if (size > limit) res.destroy(Error("响应过大"));
          else chunks.push(chunk);
        });
        res.on("error", reject);
        res.on("end", () => {
          try {
            const inflate = {
                gzip: gunzipSync,
                br: brotliDecompressSync,
                deflate: inflateSync,
              }[String(res.headers["content-encoding"])],
              buf = Buffer.concat(chunks);
            const text = (
              inflate ? inflate(buf, { maxOutputLength: limit }) : buf
            ).toString();
            let body: any = text;
            try {
              body = JSON.parse(text);
            } catch {}
            resolve({
              status: res.statusCode ?? 502,
              headers: res.headers,
              body,
            });
          } catch (e) {
            reject(e);
          }
        });
      },
    );
    req.on("error", reject);
    req.end(raw);
  });
}
export function ndbTrial(url: string, sql: string, cfg: SystemConfig) {
  return new Promise<WireTable>((resolve, reject) => {
    const ws = new WebSocket(url, "ncloud", {
        handshakeTimeout: cfg.ndbHandshakeTimeoutMs,
        maxPayload: 8 * 1024 * 1024,
      }),
      gid = { fm: "debug", pg: "1", idx: "0" },
      inner = { name: "quote", id: 0, idx: 0 };
    let dict: Dictionary | undefined, timeout: NodeJS.Timeout;
    const fail = (e: Error) => {
      clearTimeout(timeout);
      reject(e);
      ws.terminate();
    };
    timeout = setTimeout(
      () => fail(Error("上游登录超时")),
      cfg.ndbHandshakeTimeoutMs,
    );
    ws.on("error", fail);
    ws.on("close", () => {
      clearTimeout(timeout);
      reject(Error("NDB 连接已关闭"));
    });
    ws.on("open", () =>
      send(ws, {
        type: "login",
        gid,
        account: "",
        userid: "",
        token: "",
        password: "",
        protocol: 1,
        sdk: 1,
      }),
    );
    ws.on("message", (raw) => {
      try {
        for (const p of [decodeFrame(bytes(raw), dict)].flat()) {
          if (p.type === "login") {
            if (String(p.status) !== "1") throw Error("NDB 登录失败");
            dict = readDictionary(p);
            clearTimeout(timeout);
            timeout = setTimeout(
              () => fail(Error("上游查询超时")),
              cfg.ndbQueryTimeoutMs,
            );
            const item = { gid: inner, type: "query", sql };
            send(
              ws,
              Number(p.requestMode) === 1
                ? { gid, req: [{ ...parseSql(sql), gid: inner }] }
                : {
                    gid,
                    sql: encodeLegacySql([item]),
                  },
              dict,
              true,
            );
          } else if (p.result?.[0]?.table) {
            clearTimeout(timeout);
            resolve(p.result[0].table);
            ws.close();
            return;
          }
        }
      } catch (error) {
        fail(error as Error);
      }
    });
  });
}
export function ndbDraft(item: Record<string, any>, table: WireTable) {
  const target = item.openapi ?? item.table;
  if (!target) throw Error("无法识别 NDB 查询目标");
  return {
    name: target,
    target,
    mode: item.openapi ? "OPENAPI" : "SQL",
    ...decodeData(table),
  };
}
