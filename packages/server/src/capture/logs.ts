import { randomUUID } from "node:crypto";
import type { ServerResponse } from "node:http";
import type { CaptureLog } from "@mock-server/shared";

export const previewLimit = 256 * 1024;
const queueLimit = 128;
const byteLimit = 8 * 1024 * 1024;

function frame(log: CaptureLog) {
  const text = "id: " + log.id + "\ndata: " + JSON.stringify(log) + "\n\n";
  return { text, bytes: Buffer.byteLength(text) };
}

class Subscription {
  private blocked = false;
  private pending: ReturnType<typeof frame>[] = [];
  private pendingBytes = 0;

  constructor(
    private res: ServerResponse,
    readonly accept: (log: CaptureLog) => boolean,
    private replay: Iterator<number>,
    private lookup: (sequence: number) => CaptureLog | undefined,
  ) {
    res.on("drain", () => {
      this.blocked = false;
      this.flush();
    });
    res.on("error", () => res.destroy());
  }

  open() {
    this.write(": 已连接\n\n");
    this.flush();
  }

  send(event: ReturnType<typeof frame>) {
    if (this.res.destroyed || this.res.writableEnded) return;
    if (!this.blocked) return this.write(event.text);
    if (
      this.pending.length >= queueLimit ||
      this.pendingBytes + event.bytes > byteLimit
    ) {
      this.res.destroy();
      return;
    }
    this.pending.push(event);
    this.pendingBytes += event.bytes;
  }

  clearQueued() {
    this.replay = [].values();
    this.pending = [];
    this.pendingBytes = 0;
  }
  private write(text: string) {
    try {
      this.blocked = !this.res.write(text);
    } catch {
      this.res.destroy();
    }
  }

  private flush() {
    while (!this.blocked && !this.res.destroyed && !this.res.writableEnded) {
      const missed = this.replay.next();
      if (!missed.done) {
        const log = this.lookup(missed.value);
        if (!log) {
          this.res.destroy();
          return;
        }
        this.write(frame(log).text);
        continue;
      }
      const event = this.pending.shift();
      if (!event) return;
      this.pendingBytes -= event.bytes;
      this.write(event.text);
    }
  }
}

export class Captures {
  logs: CaptureLog[] = [];
  private recorded = 0;
  private clients = new Map<ServerResponse, Subscription>();
  record(entry: Omit<CaptureLog, "timestamp" | "id" | "seq">) {
    const log = {
      ...entry,
      timestamp: new Date().toISOString(),
      id: randomUUID(),
      seq: ++this.recorded,
    };
    this.logs.push(log);
    if (this.logs.length > 1000) this.logs.shift();
    let event: ReturnType<typeof frame> | undefined;
    for (const client of this.clients.values()) {
      if (client.accept(log)) client.send((event ??= frame(log)));
    }
    return log;
  }
  filter(q: URLSearchParams) {
    return (l: CaptureLog) =>
      (!l.quiet || q.get("includeQuiet") === "true") &&
      (!q.get("protocol") || l.protocol === q.get("protocol")) &&
      (!q.get("category") || l.category === q.get("category")) &&
      (!q.get("keyword") || l.target.includes(q.get("keyword")!));
  }
  subscribe(res: ServerResponse, q: URLSearchParams, lastEventId?: string) {
    const accept = this.filter(q);
    const cursor = lastEventId || q.get("afterId");
    const start = cursor
      ? this.logs.findIndex((log) => log.id === cursor) + 1
      : this.logs.length;
    const firstSequence = this.recorded - this.logs.length;
    const replay = this.logs
      .slice(start)
      .flatMap((log, i) => (accept(log) ? [firstSequence + start + i] : []));
    res.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
    });
    const client = new Subscription(
      res,
      accept,
      replay.values(),
      (seq) => this.logs[seq - (this.recorded - this.logs.length)],
    );
    this.clients.set(res, client);
    res.once("close", () => this.clients.delete(res));
    client.open();
  }
  clear() {
    this.logs = [];
    for (const client of this.clients.values()) client.clearQueued();
  }
  close() {
    for (const res of this.clients.keys()) res.end();
  }
}
