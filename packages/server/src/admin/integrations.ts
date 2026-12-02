import type { Extension } from "./index.js";
import { createItem, requireValue } from "../db/state.js";
import { httpTrial, ndbTrial, ndbDraft } from "../services/recorder.js";
import { parseSql } from "../ndb-gateway/query.js";
import { wireData } from "../ndb-codec/table.js";
import { httpDraft } from "../services/http-draft.js";
import { localTarget, captureJson } from "../http-gateway/io.js";
import { eolink } from "../services/eolink-importer.js";
export const integrations: Extension = async (route, method, input, ctx) => {
  if (method !== "POST") return;
  const { store, ports } = ctx,
    cfg = store.state.config;
  if (route === "eolink/preview" || route === "eolink/import")
    return eolink(store, input, route === "eolink/import");
  if (route === "ndb-endpoints/preview-wire")
    return wireData(input.tableMode ?? "SINGLE", input.data);
  if (route === "record/http" || route === "record/ndb") {
    const target = new URL(
      route === "record/http" ? cfg.httpUpstreamUrl : cfg.ndbUpstreamUrl,
    );
    requireValue(
      !localTarget(target, Object.values(ports)),
      "检测到循环代理 (508)",
    );
  }
  if (route === "record/http" || route === "debug/http") {
    const debug = route === "debug/http",
      response = await httpTrial(
        debug ? "http://127.0.0.1:" + ports.http : cfg.httpUpstreamUrl,
        input,
        cfg,
        !debug,
      );
    if (debug) return response;
    return httpDraft(
      input.path,
      (input.method ?? "GET").toUpperCase(),
      response.body,
    );
  }
  if (route === "record/ndb" || route === "debug/ndb") {
    const debug = route === "debug/ndb",
      table = await ndbTrial(
        debug ? "ws://127.0.0.1:" + ports.ndb : cfg.ndbUpstreamUrl,
        input.sql,
        cfg,
      );
    if (debug) return { table };
    return ndbDraft(parseSql(input.sql), table);
  }
  const capture = /^capture\/([^/]+)\/to-mock$/.exec(route);
  if (capture) {
    const log = ctx.captures.logs.find((x) => x.id === capture[1]);
    if (log && log.protocol !== "HTTP") {
      requireValue(
        log.category === "proxy" && log.preview,
        "需要可转录的上游抓包",
      );
      const draft = ndbDraft(log.request as any, captureJson(log));
      return store.change((s) => {
        const item = createItem("ndbEndpoints", { ...draft, ...input });
        s.ndbEndpoints.push(item);
        return item;
      });
    }
  }
};
