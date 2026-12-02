import http from "node:http";
import WebSocket, { WebSocketServer, type RawData } from "ws";
import { setTimeout as delay } from "node:timers/promises";
import { selectScene } from "@mock-server/shared";
import type { Context } from "../admin/index.js";
import {
  decodeFrame,
  encodeFrame,
  login,
  readDictionary,
  type Dictionary,
} from "../ndb-codec/frame.js";
import { errorTable } from "../ndb-codec/table.js";
import {
  mergeItem,
  diffItem,
  requestItems,
  normalize,
  matchEndpoint,
  resultTable,
  type Item,
} from "./query.js";
import { localTarget, json, textPrefix } from "../http-gateway/io.js";
export function encodeLegacySql(items: Item[]): string {
  return JSON.stringify(items).replace(/"/g, "__2__").replace(/\\/g, "\\\\");
}
export function bytes(raw: RawData) {
  return Buffer.isBuffer(raw)
    ? raw
    : Array.isArray(raw)
      ? Buffer.concat(raw)
      : Buffer.from(raw);
}
export function send(
  ws: WebSocket,
  data: any,
  dict?: Dictionary,
  uplink = false,
) {
  if (ws.readyState === WebSocket.OPEN)
    ws.send(encodeFrame(data, dict, uplink));
}
const component = (gid: Item) =>
  [gid.fm, gid.pg, gid.idx].map((x) => String(x ?? ""));
const slotKey = (gid: Item, inner: Item) =>
  JSON.stringify([...component(gid), String(inner.idx)]);
interface Slot {
  started: number;
  gid: Item;
  client: Item;
  upstream: Item | null;
  owner: "upstream" | "mock";
  pending?: (value: any) => void;
}
function connect(client: WebSocket, ctx: Context, ip: string) {
  let upstream: WebSocket | undefined,
    dict: Dictionary | undefined,
    phase: "new" | "login" | "ready" | "denied" = "new",
    increment = true;
  const slots = new Map<string, Slot>(),
    abort = new AbortController();
  const config = () => ctx.store.state.config;
  const deliver = (data: any) => send(client, data, dict);
  function record(
    category: "mock" | "proxy" | "error",
    gid: Item,
    item: Item,
    result: any,
    start: number,
    detail = {},
  ) {
    const query = normalize(item),
      raw = JSON.stringify(result);
    ctx.captures.record({
      protocol: query.mode === "OPENAPI" ? "NDB-OpenAPI" : "NDB-SQL",
      clientIp: ip,
      target: query.target,
      request: { ...item, componentGid: gid, canonicalSql: query.canonicalSql },
      status: result?.info?.msg_code ?? 0,
      category,
      durationMs: Date.now() - start,
      ...textPrefix(raw),
      ...detail,
    });
  }
  function drop(slot: Slot, notify: boolean) {
    if (notify && upstream && slot.owner === "upstream") {
      const items = [{ type: "cancel", gid: slot.client.gid }];
      send(
        upstream,
        { gid: slot.gid, sql: increment ? items : encodeLegacySql(items) },
        dict,
        true,
      );
    }
    slot.pending?.(undefined);
    slot.pending = undefined;
    slot.upstream = null;
  }
  function cancel(gid: Item) {
    for (const [key, s] of slots) {
      const [fm, pg, idx] = component(s.gid);
      if (fm !== String(gid.fm ?? "")) continue;
      if (
        gid.pg != null &&
        gid.pg !== "" &&
        gid.pg !== "null" &&
        pg !== String(gid.pg)
      )
        continue;
      if (
        gid.idx != null &&
        gid.idx !== "" &&
        gid.idx !== "null" &&
        ![gid.idx].flat().some((x) => String(x) === idx)
      )
        continue;
      drop(s, true);
      slots.delete(key);
    }
  }
  function receive(packet: Item) {
    if (packet.gid?.fm === "heartbeat") {
      deliver(packet);
      return;
    }
    if (!packet.result) {
      if (packet.type === "push" && packet.gid) {
        const inner = packet.table?.gid;
        if (inner) {
          const owner = slots.get(slotKey(packet.gid, inner));
          if (
            owner?.owner === "upstream" &&
            (inner.id == null ||
              String(inner.id) === String(owner.client.gid.id))
          )
            deliver(packet);
          return;
        }
        const active = [...slots.values()].filter(
          (s) =>
            JSON.stringify(component(s.gid)) ===
            JSON.stringify(component(packet.gid)),
        );
        if (!active.length || active.some((s) => s.owner === "mock")) return;
      }
      deliver(packet);
      return;
    }
    const forward = [];
    for (const r of packet.result) {
      const inner = r.gid ?? r.table?.gid;
      const slot = inner && slots.get(slotKey(packet.gid, inner));
      if (
        !slot ||
        slot.owner !== "upstream" ||
        (inner.id != null && String(inner.id) !== String(slot.client.gid.id))
      )
        continue;
      if (slot.pending && packet.type !== "push") slot.pending(r);
      else {
        record("proxy", packet.gid, slot.client, r.table, slot.started, {
          quiet: packet.type === "push",
        });
        forward.push(r);
      }
    }
    if (forward.length) deliver({ ...packet, result: forward });
  }
  function ready(packet: Item) {
    if (String(packet.status) !== "1") {
      phase = "denied";
      send(client, packet);
      return;
    }
    const negotiated = readDictionary(packet);
    send(client, packet);
    dict = negotiated;
    increment = Number(packet.requestMode) === 1;
    phase = "ready";
  }
  function handshake(request: Item) {
    const cfg = config();
    phase = "login";
    if (cfg.simulateNdbLoginFail) {
      ready(login(request.gid, false));
      return;
    }
    if (
      !cfg.ndbProxyEnabled ||
      localTarget(new URL(cfg.ndbUpstreamUrl), Object.values(ctx.ports))
    ) {
      ready(login(request.gid));
      return;
    }
    const ws = (upstream = new WebSocket(cfg.ndbUpstreamUrl, "ncloud", {
      handshakeTimeout: cfg.ndbHandshakeTimeoutMs,
      maxPayload: 8 * 1024 * 1024,
    }));
    function offline() {
      if (phase === "login" && upstream === ws) {
        upstream = undefined;
        ready(login(request.gid));
        ws.terminate();
      }
    }
    const timer = setTimeout(offline, cfg.ndbHandshakeTimeoutMs);
    ws.on("open", () => send(ws, request));
    ws.on("error", offline);
    ws.on("close", () => {
      clearTimeout(timer);
      if (upstream !== ws) return;
      if (phase === "login") offline();
      else client.close(1011, "upstream disconnected");
    });
    ws.on("message", (raw) => {
      if (ws !== upstream) return;
      try {
        const packet = decodeFrame(bytes(raw), dict);
        for (const p of [packet].flat()) {
          if (phase === "login") {
            if (p.type !== "login") throw Error("上游握手无效");
            clearTimeout(timer);
            ready(p);
          } else receive(p);
        }
      } catch {
        if (phase === "login") offline();
        else ws.terminate();
      }
    });
  }
  async function process(packet: Item) {
    if (!packet || typeof packet !== "object") throw Error("请求格式无效");
    if (phase === "new") {
      if (packet.type !== "login") throw Error("请先登录");
      handshake(packet);
      return;
    }
    if (phase !== "ready") return;
    const gid = packet.gid;
    if (gid?.fm === "heartbeat") {
      if (upstream) send(upstream, packet, dict, true);
      else deliver({ gid, type: "heartbeat" });
      ctx.captures.record({
        protocol: "NDB-SQL",
        clientIp: ip,
        target: "heartbeat",
        request: { gid },
        category: upstream ? "proxy" : "mock",
        status: 0,
        durationMs: 0,
        preview: "",
        quiet: true,
      });
      return;
    }
    if (packet.type === "cancel" && !packet.req && !packet.sql) {
      cancel(gid);
      return;
    }
    if (!packet.req && !packet.sql) {
      if (upstream) send(upstream, packet, dict, true);
      return;
    }
    const plans = requestItems(packet).map((part) => {
      const key = slotKey(gid, part.gid),
        previous = slots.get(key);
      const item = mergeItem(
          packet.req && !packet.resend ? (previous?.client ?? {}) : {},
          part,
        ),
        q = normalize(item);
      return {
        part,
        key,
        previous,
        item,
        q,
        e: matchEndpoint(ctx.store.state.ndbEndpoints, q),
      };
    });
    const aggregate =
      plans.some((p) => p.part.type !== "cancel" && p.e) || !upstream;
    const forward: Item[] = [],
      responses: Promise<any>[] = [],
      versions: { key: string; item: Item }[] = [],
      start = Date.now();
    for (const { part, key, previous, item, q, e } of plans) {
      if (part.type === "cancel") {
        if (previous) {
          drop(previous, true);
          slots.delete(key);
        }
        continue;
      }
      const slot: Slot = previous ?? {
        gid,
        client: item,
        upstream: null,
        owner: "mock",
        started: start,
      };
      if (e && slot.owner === "upstream") drop(slot, true);
      else slot.pending?.(undefined);
      slot.started = start;
      slot.client = item;
      slots.set(key, slot);
      versions.push({ key, item });
      if (e) {
        slot.owner = "mock";
        const scene = selectScene(e, (c) =>
          c.source === "param" ? q.param[c.key] : (q as any)[c.source],
        );
        const fault =
          scene.type === "ERROR_REF"
            ? ctx.store.state.errorTemplates.find(
                (f) => f.id === scene.errorTemplateId,
              )
            : scene.inlineError;
        responses.push(
          (async () => {
            const ms = scene.delayMs ?? fault?.delayMs;
            if (ms) await delay(ms, undefined, { signal: abort.signal });
            if (slot.client !== item || slots.get(key) !== slot) return;
            if (fault?.action === "disconnect") {
              client.terminate();
              return;
            }
            if (fault?.action === "hang") return;
            const warnings: string[] = [],
              table = fault
                ? errorTable(q.target, fault.msg_code!, fault.msg!)
                : resultTable(e, scene.data, q, warnings);
            record("mock", gid, item, table, start, {
              scene: scene.name,
              warnings,
            });
            return { gid: item.gid, table };
          })(),
        );
        continue;
      }
      slot.owner = "upstream";
      const failed = () => ({
        gid: item.gid,
        table: errorTable(q.target, -2, "Upstream query timeout"),
      });
      if (!upstream) {
        const r = failed();
        record("error", gid, item, r.table, start);
        responses.push(Promise.resolve(r));
        continue;
      }
      forward.push(
        increment
          ? diffItem(packet.resend ? null : slot.upstream, item)
          : { gid: item.gid, type: "query", sql: q.canonicalSql },
      );
      slot.upstream = structuredClone(item);
      if (!aggregate) continue;
      responses.push(
        new Promise((resolve) => {
          const finish = (r: any) => {
            clearTimeout(timer);
            slot.pending = undefined;
            if (r)
              record(
                r.table?.info?.msg_code === -2 ? "error" : "proxy",
                gid,
                item,
                r.table,
                start,
              );
            resolve(r && { ...r, gid: item.gid });
          };
          const timer = setTimeout(
            () => finish(failed()),
            config().ndbQueryTimeoutMs,
          );
          slot.pending = finish;
        }),
      );
    }
    if (forward.length && upstream) {
      const frame = increment
        ? {
            lang: packet.lang ?? "zh-cn",
            gid,
            req: forward,
            ...(packet.resend ? { resend: 1 } : {}),
          }
        : {
            lang: packet.lang ?? "zh-cn",
            gid,
            sql: encodeLegacySql(forward),
          };
      send(upstream, frame, dict, true);
    }
    if (!aggregate) return;
    const result = await Promise.all(responses);
    const current = result.filter(
      (r, i) => r && slots.get(versions[i].key)?.client === versions[i].item,
    );
    if (current.length) deliver({ type: "queryResult", gid, result: current });
  }
  const invalid = () => {
    if (client.readyState === WebSocket.OPEN)
      client.close(1007, "invalid NDB frame");
  };
  client.on("message", (raw) => {
    try {
      const packet = decodeFrame(bytes(raw), dict);
      for (const p of [packet].flat()) void process(p).catch(invalid);
    } catch {
      invalid();
    }
  });
  client.on("error", () => client.terminate());
  client.once("close", () => {
    abort.abort();
    const ws = upstream;
    upstream = undefined;
    ws?.terminate();
    for (const s of slots.values()) drop(s, false);
    slots.clear();
  });
}
export function ndbGateway(ctx: Context) {
  const server = http.createServer((_, res) =>
    json(res, 200, {
      status: "ok",
      protocol: "ncloud",
      message: "请使用 WebSocket 连接 NDB 网关",
    }),
  );
  const wss = new WebSocketServer({
    server,
    maxPayload: 8 * 1024 * 1024,
    verifyClient: ({ req }: { req: http.IncomingMessage }) =>
      !req.headers["sec-websocket-protocol"] ||
      req.headers["sec-websocket-protocol"]
        .split(",")
        .some((p) => p.trim() === "ncloud"),
    handleProtocols: (protocols) =>
      protocols.has("ncloud") ? "ncloud" : false,
  });
  wss.on("connection", (ws, req) =>
    connect(ws, ctx, req.socket.remoteAddress ?? ""),
  );
  return {
    server,
    close: () => {
      for (const ws of wss.clients) ws.terminate();
      wss.close();
    },
  };
}
