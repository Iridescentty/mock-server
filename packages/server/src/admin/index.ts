import { isIP } from "node:net";
import type { GatewayPorts } from "@mock-server/shared";
import { createReadStream, existsSync, statSync } from "node:fs";
import { resolve, extname, sep } from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  generateRows,
  generateNdbRows,
  parseEnvelope,
} from "@mock-server/shared";
import {
  Store,
  createItem,
  removeItem,
  requireValue,
  endpoints,
  validate,
} from "../db/state.js";
import type { Collection } from "../db/state.js";
import { body, json, captureJson } from "../http-gateway/io.js";
import { Captures } from "../capture/logs.js";
import { documentation } from "../services/markdown-doc.js";
import { mergeCatalog, exportCatalog } from "../services/config-sync.js";
import { httpDraft } from "../services/http-draft.js";
const routes: Record<string, Collection> = {
  groups: "groups",
  envelopes: "envelopes",
  "error-templates": "errorTemplates",
  "http-endpoints": "httpEndpoints",
  "ndb-endpoints": "ndbEndpoints",
};
export interface Context {
  store: Store;
  captures: Captures;
  ports: GatewayPorts;
  webDist: string;
}
export type Extension = (
  route: string,
  method: string,
  input: any,
  ctx: Context,
) => Promise<unknown>;
function publicGateways(authority: string | undefined, ports: GatewayPorts) {
  const host = process.env.PUBLIC_HOST?.trim() || authority || "127.0.0.1";
  requireValue(!/[\s/@?#\\]/.test(host), "联调主机名无效");
  const hostname = new URL(
    "http://" + (isIP(host) === 6 ? "[" + host + "]" : host),
  ).hostname;
  function gateway(
    scheme: "http" | "ws",
    override: string | undefined,
    publicPort: string | undefined,
    listenPort: number,
  ) {
    const port = publicPort?.trim() || String(listenPort);
    if (!override?.trim())
      requireValue(
        /^\d+$/.test(port) && Number(port) > 0 && Number(port) <= 65535,
        "联调端口无效",
      );
    const url = new URL(
      override?.trim() || scheme + "://" + hostname + ":" + port,
    );
    requireValue(
      [scheme + ":", scheme + "s:"].includes(url.protocol) &&
        !url.username &&
        !url.password &&
        !url.search &&
        !url.hash,
      "联调地址无效",
    );
    return {
      address: url.href.replace(/\/$/, ""),
      port: Number(url.port || (url.protocol === scheme + "s:" ? 443 : 80)),
    };
  }
  const http = gateway(
    "http",
    process.env.PUBLIC_HTTP_URL,
    process.env.PUBLIC_HTTP_PORT,
    ports.http,
  );
  const ndb = gateway(
    "ws",
    process.env.PUBLIC_NDB_URL,
    process.env.PUBLIC_NDB_PORT,
    ports.ndb,
  );
  return {
    addresses: { http: http.address, ndb: ndb.address },
    publicPorts: { http: http.port, ndb: ndb.port },
  };
}
export function admin(ctx: Context, extension?: Extension) {
  return async (req: IncomingMessage, res: ServerResponse) => {
    const { store, captures, ports } = ctx;
    try {
      const url = new URL(req.url ?? "/", "http://localhost"),
        q = url.searchParams,
        method = req.method ?? "GET";
      if (
        !url.pathname.startsWith("/admin-api/") &&
        url.pathname !== "/admin-api"
      ) {
        if (method !== "GET" && method !== "HEAD") {
          json(res, 405, { message: "方法不支持" });
          return;
        }
        const path = resolve(
          ctx.webDist,
          "." + decodeURIComponent(url.pathname),
        );
        requireValue(
          path === ctx.webDist || path.startsWith(ctx.webDist + sep),
          "无效路径",
        );
        const file =
          existsSync(path) && statSync(path).isFile()
            ? path
            : resolve(ctx.webDist, "index.html");
        if (!existsSync(file)) {
          res.setHeader("content-type", "text/html; charset=utf-8");
          res.end(
            '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>联调工作台</title><h1>联调服务已启动</h1><p>构建工作台前端后即可访问此页面。</p></html>',
          );
          return;
        }
        const mime: Record<string, string> = {
          ".html": "text/html; charset=utf-8",
          ".js": "application/javascript",
          ".css": "text/css",
          ".json": "application/json",
          ".svg": "image/svg+xml",
          ".png": "image/png",
          ".woff2": "font/woff2",
          ".ico": "image/x-icon",
        };
        res.setHeader(
          "content-type",
          mime[extname(file)] ?? "application/octet-stream",
        );
        createReadStream(file)
          .once("error", () => res.destroy())
          .pipe(res);
        return;
      }
      const route = url.pathname.slice("/admin-api/".length),
        [resource, ident, action] = route.split("/").map(decodeURIComponent);
      const input = ["PUT", "PATCH", "POST"].includes(method)
        ? JSON.parse((await body(req)).toString() || "{}")
        : {};
      const state = store.state,
        mask = (cfg: typeof state.config) => ({
          ...cfg,
          eolinkAccessToken: cfg.eolinkAccessToken ? "********" : "",
        });
      let out: unknown;
      if (extension) out = await extension(route, method, input, ctx);
      if (out !== undefined) {
        json(res, 200, out);
        return;
      }
      if (route === "health" && method === "GET")
        out = {
          status: "ok",
          ports,
          ...publicGateways(req.headers.host, ports),
        };
      else if (route === "system-config" && method === "GET")
        out = mask(state.config);
      else if (route === "system-config" && method === "PUT")
        out = store.change((s) => {
          for (const k of Object.keys(s.config))
            if (
              Object.hasOwn(input, k) &&
              !(
                k === "eolinkAccessToken" && ["********", ""].includes(input[k])
              )
            ) {
              requireValue(
                typeof input[k] === typeof (s.config as any)[k],
                "配置类型错误",
              );
              (s.config as any)[k] = input[k];
            }
          return mask(s.config);
        });
      else if (route === "mock-gen/rows" && method === "POST")
        out = input.fields?.[0]?.name
          ? generateNdbRows(input.fields, input.count)
          : generateRows(input.fields, input.count);
      else if (route === "http-endpoints/parse-json" && method === "POST") {
        const envelope = state.envelopes.find(
          (e) => e.id === (input.envelopeId ?? "quote4j"),
        );
        requireValue(envelope, "包壳不存在");
        out = parseEnvelope(envelope, input.value);
      } else if (route === "capture/stream" && method === "GET") {
        captures.subscribe(res, q, req.headers["last-event-id"]?.toString());
        return;
      } else if (route === "capture/logs" && method === "GET")
        out = captures.logs.filter(captures.filter(q));
      else if (route === "capture/logs" && method === "DELETE") {
        captures.clear();
        out = { ok: true };
      } else if (
        resource === "capture" &&
        action === "to-mock" &&
        method === "POST"
      ) {
        const log = captures.logs.find(
          (l) => l.id === ident && l.category === "proxy",
        );
        requireValue(log && log.protocol === "HTTP", "没有可转录的 HTTP 抓包");
        const { path, method } = log.request as {
          path: string;
          method: string;
        };
        out = store.change((s) => {
          const e = createItem("httpEndpoints", {
            ...httpDraft(path, method, captureJson(log)),
            ...input,
          });
          s.httpEndpoints.push(e);
          return e;
        });
      } else if (route === "config/export" && method === "POST")
        out = exportCatalog(state, input.groupIds);
      else if (route === "config/import-preview" && method === "POST") {
        const draft = structuredClone(state);
        out = mergeCatalog(draft, input.config, input.strategy);
        validate(draft, state);
      } else if (route === "config/import" && method === "POST")
        out = store.change((s) =>
          mergeCatalog(s, input.config, input.strategy),
        );
      else if (
        (route === "docs/markdown" || route === "docs/share-data") &&
        method === "GET"
      ) {
        const docs = documentation(
          state,
          q,
          publicGateways(req.headers.host, ports).addresses,
        );
        if (ident === "markdown") {
          res.setHeader("content-type", "text/markdown; charset=utf-8");
          res.end(docs.markdown);
          return;
        }
        out = docs;
      } else if (Object.hasOwn(routes, resource)) {
        const k = routes[resource],
          existing = state[k].find((x) => x.id === ident);
        if (ident && !existing) {
          json(res, 404, { message: "记录不存在" });
          return;
        }
        if (method === "GET" && !action) out = ident ? existing : state[k];
        else
          out = store.change((s) => {
            const list = s[k] as any[],
              item = list.find((x) => x.id === ident);
            if (method === "POST" && !ident) {
              const newItem = createItem(k, input);
              list.push(newItem);
              return newItem;
            }
            requireValue(item && !item.builtin, "内置项为只读或记录不存在");
            if (method === "DELETE" && !action) {
              removeItem(s, k, item, q);
              return { ok: true };
            }
            if (method === "PUT" && !action) {
              Object.assign(item, input, { id: ident, builtin: false });
              return item;
            }
            if (
              k === "groups" &&
              method === "POST" &&
              action === "batch-toggle"
            ) {
              requireValue(typeof input.mockEnabled === "boolean", "开关无效");
              for (const e of endpoints(s))
                if (e.groupId === ident) e.mockEnabled = input.mockEnabled;
              return { ok: true };
            }
            if (k.endsWith("Endpoints") && method === "PATCH") {
              if (action === "toggle") {
                requireValue(
                  typeof input.mockEnabled === "boolean",
                  "开关无效",
                );
                item.mockEnabled = input.mockEnabled;
                return item;
              }
              if (action === "active-scene") {
                requireValue(
                  item.scenes.some((x: any) => x.id === input.activeSceneId),
                  "场景不存在",
                );
                item.activeSceneId = input.activeSceneId;
                return item;
              }
            }
            throw Error("操作不支持");
          });
      } else {
        json(res, 404, { message: "接口不存在" });
        return;
      }
      json(res, 200, out);
    } catch (e) {
      if (!res.headersSent) json(res, 400, { message: (e as Error).message });
      else res.destroy();
    }
  };
}
