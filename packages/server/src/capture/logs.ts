import { randomUUID } from "node:crypto";
import type { ServerResponse } from "node:http";
import type { CaptureLog } from "@mock-server/shared";
export const previewLimit = 256 * 1024;
export class Captures {
  logs: CaptureLog[] = [];
  clients = new Map<ServerResponse, (l: CaptureLog) => boolean>();
  record(entry: Omit<CaptureLog, "timestamp" | "id">) {
    const log = {
      ...entry,
      timestamp: new Date().toISOString(),
      id: randomUUID(),
    };
    this.logs.push(log);
    if (this.logs.length > 1000) this.logs.shift();
    for (const [res, accept] of this.clients)
      if (accept(log) && !res.write("data: " + JSON.stringify(log) + "\n\n"))
        res.destroy();
    return log;
  }
  filter(q: URLSearchParams) {
    return (l: CaptureLog) =>
      (!l.quiet || q.get("includeQuiet") === "true") &&
      (!q.get("protocol") || l.protocol === q.get("protocol")) &&
      (!q.get("category") || l.category === q.get("category")) &&
      (!q.get("keyword") || l.target.includes(q.get("keyword")!));
  }
  subscribe(res: ServerResponse, q: URLSearchParams) {
    res.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
    });
    res.write(": 已连接\n\n");
    this.clients.set(res, this.filter(q));
    res.on("close", () => this.clients.delete(res));
  }
  close() {
    for (const res of this.clients.keys()) res.end();
  }
}
