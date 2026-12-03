import type { IncomingMessage, ServerResponse } from "node:http";
import {
  atPath,
  interpolate,
  matchRoute,
  missing,
  selectScene,
  wrap,
} from "@mock-server/shared";
import type { Fault, Json } from "@mock-server/shared";
import { setTimeout as delay } from "node:timers/promises";
import type { Store } from "../db/state.js";
import { Captures } from "../capture/logs.js";
import {
  body,
  cleanHeaders,
  codingList,
  json,
  localTarget,
  Preview,
  textPrefix,
  targetUrl,
  transport,
} from "./io.js";
export function httpGateway(
  store: Store,
  captures: Captures,
  ports: () => number[],
) {
  return async (req: IncomingMessage, res: ServerResponse) => {
    const started = Date.now(),
      path = req.url ?? "/",
      method = req.method ?? "GET",
      config = store.state.config;
    const request: Record<string, Json> = { method, path };
    const base = {
      protocol: "HTTP" as const,
      clientIp: req.socket.remoteAddress ?? "",
      target: method + " " + path,
      request,
    };
    const log = (
      category: "mock" | "proxy" | "error" | "validation",
      status: number,
      preview: string,
      detail = {},
    ) =>
      captures.record({
        ...base,
        category,
        status,
        ...textPrefix(preview),
        durationMs: Date.now() - started,
        ...detail,
      });
    const fail = (status: number, message: string) => {
      const value = {
        timestamp: new Date().toISOString(),
        status,
        error: (
          {
            400: "Bad Request",
            404: "Not Found",
            508: "Loop Detected",
            502: "Bad Gateway",
            504: "Gateway Timeout",
          } as Record<number, string>
        )[status],
        message,
        path: path.split("?")[0],
      };
      log(
        status === 400 ? "validation" : "error",
        status,
        JSON.stringify(value),
      );
      json(res, status, value);
    };
    try {
      if (req.headers.origin) {
        res.setHeader("access-control-allow-origin", req.headers.origin);
        res.setHeader("access-control-allow-credentials", "true");
        res.setHeader(
          "vary",
          "Origin, Access-Control-Request-Headers, Access-Control-Request-Method",
        );
      }
      if (req.headers["x-mock-server-hop"] !== undefined) {
        fail(508, "检测到循环代理");
        return;
      }
      if (method === "OPTIONS") {
        res.setHeader(
          "access-control-allow-methods",
          req.headers["access-control-request-method"] ??
            "GET, POST, PUT, PATCH, DELETE, OPTIONS",
        );
        res.setHeader(
          "access-control-allow-headers",
          req.headers["access-control-request-headers"] ?? "Content-Type",
        );
        res.writeHead(204).end();
        return;
      }
      const pathname = path.split("?", 1)[0];
      if (pathname.includes("%")) decodeURI(pathname);
      const state = store.state,
        matched = matchRoute(state.httpEndpoints, method, path);
      if (!matched) {
        if (!config.httpProxyEnabled) {
          fail(404, "未匹配接口，透明代理已关闭");
          return;
        }
        const url = targetUrl(config.httpUpstreamUrl, path);
        if (localTarget(url, ports())) {
          fail(508, "检测到循环代理");
          return;
        }
        const headers = cleanHeaders(req.headers);
        if (req.headers["transfer-encoding"] !== undefined) {
          const codings = codingList(req.headers["transfer-encoding"]);
          const names = codings.map((coding) => coding.name);
          if (
            req.headers["content-length"] !== undefined ||
            names.includes("") ||
            names.at(-1) !== "chunked" ||
            names.indexOf("chunked") !== names.length - 1
          ) {
            res.setHeader("connection", "close");
            fail(400, "请求体传输编码无效");
            return;
          }
          headers["transfer-encoding"] = codings
            .map((coding) => coding.raw)
            .join(", ");
        }
        const upload = new Preview(req.headers);
        const upstream = transport(url).request(
          url,
          {
            method,
            headers: { ...headers, "x-mock-server-hop": "1" },
            rejectUnauthorized: !config.ignoreTlsErrors,
          },
          (response) => {
            const status = response.statusCode ?? 502;
            for (const [k, v] of Object.entries(cleanHeaders(response.headers)))
              if (v !== undefined && !k.startsWith("access-control-")) {
                if (k === "vary" && res.hasHeader("vary"))
                  res.setHeader(k, String(res.getHeader(k)) + ", " + v);
                else res.setHeader(k, v);
              }
            res.statusCode = status;
            const preview = new Preview(response.headers);
            response.once("error", (e) => {
              preview.destroy();
              res.destroy(e);
            });
            res.once("close", () => preview.destroy());
            preview.once("end", () => {
              request.body = upload.snapshot().preview;
              const captured = preview.snapshot();
              log("proxy", status, captured.preview, {
                previewTruncated: captured.previewTruncated,
                bytes: preview.size,
                headers: cleanHeaders(response.headers),
              });
            });
            response.pipe(preview).pipe(res);
          },
        );
        let timedOut = false;
        upstream.setTimeout(config.httpTimeoutMs, () => {
          timedOut = true;
          upstream.destroy(Error("上游超时"));
        });
        upstream.once("error", (e) => {
          if (res.headersSent) res.destroy();
          else if (!res.destroyed) fail(timedOut ? 504 : 502, e.message);
        });
        res.once("close", () => upstream.destroy());
        upstream.once("close", () => upload.destroy());
        req.once("error", (e) => upstream.destroy(e));
        req.pipe(upload).pipe(upstream);
        return;
      }
      const { endpoint, params } = matched,
        raw = (await body(req)).toString(),
        ct = req.headers["content-type"] ?? "";
      let parsed: Json = {};
      if (raw) {
        if (ct.includes("application/json")) {
          try {
            parsed = JSON.parse(raw);
          } catch {
            if (endpoint.validateRequired) {
              fail(400, "请求体 JSON 语法错误");
              return;
            }
          }
        } else if (ct.includes("form-urlencoded"))
          parsed = Object.fromEntries(new URLSearchParams(raw));
        else parsed = raw;
      }
      const query = Object.fromEntries(
        new URLSearchParams(path.split("?").slice(1).join("?")),
      );
      Object.assign(request, { query, body: parsed, params });
      const read = (p: { source: string; key: string }) => {
        if (p.source === "body") return atPath(parsed, p.key);
        const source =
          p.source === "header"
            ? req.headers
            : p.source === "query"
              ? query
              : params;
        const key = p.source === "header" ? p.key.toLowerCase() : p.key;
        return Object.hasOwn(source, key) ? source[key] : undefined;
      };
      if (endpoint.validateRequired)
        for (const p of endpoint.params)
          if (p.required && missing(read({ source: p.source, key: p.name }))) {
            fail(
              400,
              "Required " +
                p.source +
                " parameter '" +
                p.name +
                "' is not present",
            );
            return;
          }
      const scene = selectScene(endpoint, read),
        fault: Fault | undefined =
          scene.type === "ERROR_REF"
            ? state.errorTemplates.find((x) => x.id === scene.errorTemplateId)
            : scene.inlineError;
      const ms = scene.delayMs ?? fault?.delayMs;
      if (ms) await delay(ms);
      if (fault?.action === "disconnect") {
        log("mock", 0, "", { scene: scene.name });
        res.destroy();
        return;
      }
      if (fault?.action === "hang") return;
      const data = fault
        ? interpolate(fault.body ?? null, {
            method,
            path: path.split("?")[0],
            timestamp: new Date().toISOString(),
          })
        : wrap(
            state.envelopes.find((e) => e.id === endpoint.envelopeId)!,
            scene.data,
            scene.page,
            endpoint.schema,
          );
      for (const [k, v] of Object.entries(fault?.headers ?? {}))
        res.setHeader(k, v);
      const status = fault?.status ?? 200;
      log("mock", status, JSON.stringify(data), { scene: scene.name });
      if (fault && typeof data === "string") {
        res.writeHead(status).end(data);
      } else json(res, status, data);
    } catch (e) {
      if (!res.headersSent && !res.destroyed) fail(400, (e as Error).message);
      else res.destroy();
    }
  };
}
