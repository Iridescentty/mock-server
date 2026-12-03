import { integrations } from "./admin/integrations.js";

import { ndbGateway } from "./ndb-gateway/index.js";
import http from "node:http";
import { once } from "node:events";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Store } from "./db/state.js";
import { Captures } from "./capture/logs.js";
import { httpGateway } from "./http-gateway/index.js";
import { admin } from "./admin/index.js";
export interface Options {
  adminPort?: number;
  httpPort?: number;
  ndbPort?: number;
  dbPath?: string;
  webDist?: string;
  host?: string;
}
export async function start(options: Options = {}) {
  const store = new Store(
      options.dbPath ?? process.env.DB_PATH ?? "./data/mock-server.sqlite",
    ),
    captures = new Captures();
  const ports = { admin: 0, http: 0, ndb: 0 };
  const webDist = resolve(
    options.webDist ??
      process.env.WEB_DIST_DIR ??
      fileURLToPath(new URL("../../web/dist", import.meta.url)),
  );
  const ctx = { store, captures, ports, webDist },
    ndb = ndbGateway(ctx),
    servers = {
      ndb: ndb.server,
      admin: http.createServer(admin(ctx, integrations)),
      http: http.createServer(
        httpGateway(store, captures, () => Object.values(ports)),
      ),
    };
  const requested = {
    ndb: options.ndbPort ?? Number(process.env.NDB_GATEWAY_PORT ?? 3002),
    admin: options.adminPort ?? Number(process.env.ADMIN_PORT ?? 3000),
    http: options.httpPort ?? Number(process.env.HTTP_GATEWAY_PORT ?? 3001),
  };
  const close = async () => {
    ndb.close();
    captures.close();
    await Promise.all(
      Object.values(servers).map(async (s) => {
        if (s.listening) {
          const closed = once(s, "close");
          s.close();
          s.closeAllConnections();
          await closed;
        }
      }),
    );
    store.db.close();
  };
  try {
    for (const key of Object.keys(servers) as (keyof typeof servers)[]) {
      const server = servers[key];
      server.listen(requested[key], options.host);
      await once(server, "listening");
      ports[key] = (server.address() as { port: number }).port;
    }
  } catch (error) {
    await close();
    throw error;
  }
  return { ...ctx, close };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const app = await start();
  console.log("服务已启动", app.ports);
  let closing = false;
  const stop = () => {
    if (!closing) {
      closing = true;
      void app.close();
    }
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}
