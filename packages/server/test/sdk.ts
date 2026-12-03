import vm from "node:vm";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import WebSocket from "ws";
export function sdkSource() {
  const path =
    process.env.NDBCLIAPI_H5_ARCHIVE ??
    fileURLToPath(
      new URL(
        "../../../../NDBCLIAPI/ndbcliapi-h5-main.tar.bz2",
        import.meta.url,
      ),
    );
  return existsSync(path)
    ? execFileSync("tar", ["-xOjf", path, "ndbcliapi-h5-main/NDBCLIAPI.js"], {
        encoding: "utf8",
      })
    : null;
}
export function sandbox(probe = false, ws = WebSocket) {
  const values = new Map(),
    localStorage = {
      getItem: (k) => values.get(k) ?? null,
      setItem: (k, v) => values.set(k, String(v)),
      removeItem: (k) => values.delete(k),
    };
  const location = { protocol: "http:", href: "http://127.0.0.1:3000/" };
  const timers = new Set();
  const scheduled =
    (schedule) =>
    (fn, ms, ...args) => {
      const timer = schedule(fn, ms, ...args);
      timers.add(timer);
      return timer;
    };
  const window = { WebSocket: ws, localStorage, location };
  const ctx = vm.createContext({
    window,
    WebSocket: ws,
    localStorage,
    location,
    console: { ...console, log() {} },
    setTimeout: scheduled(setTimeout),
    setInterval: scheduled(setInterval),
    clearTimeout,
    clearInterval,
  });
  let source = sdkSource();
  if (probe)
    source = source.replace(
      'Object.defineProperty(exports,"__esModule",{value:!0}),exports}({});',
      'exports.WireCodec=xGtsJason,exports.decodeRows=function(t){DecodeCompressed_1(t,t.field);return makeRowData(t.field,t.data,t.flags)},Object.defineProperty(exports,"__esModule",{value:!0}),exports}({});',
    );
  vm.runInContext(source, ctx);
  ctx.dispose = () => {
    for (const timer of timers) clearTimeout(timer);
  };
  return ctx;
}
