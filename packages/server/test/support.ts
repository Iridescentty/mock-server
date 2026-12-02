import { mkdtemp, rm, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { start } from "../dist/index.js";
export async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), "mock-platform-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const webDist = join(dir, "dist");
  await mkdir(webDist);
  await writeFile(join(webDist, "index.html"), "测试工作台");
  const app = await start({
    adminPort: 0,
    httpPort: 0,
    ndbPort: 0,
    host: "127.0.0.1",
    dbPath: join(dir, "state.sqlite"),
    webDist,
  });
  t.after(() => app.close());
  const admin = "http://127.0.0.1:" + app.ports.admin,
    http = "http://127.0.0.1:" + app.ports.http;
  async function api(route, method = "GET", data = undefined) {
    const r = await fetch(admin + "/admin-api/" + route, {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(data),
    });
    const result = await r.json();
    if (!r.ok) throw Error(result.message);
    return result;
  }
  return { ...app, api, admin, http, dir };
}
export async function listen(t, server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    if (server.listening) {
      const closed = once(server, "close");
      server.close();
      server.closeAllConnections();
      await closed;
    }
  });
  return "127.0.0.1:" + server.address().port;
}
