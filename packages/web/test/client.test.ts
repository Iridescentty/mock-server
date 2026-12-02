import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { ApiError, createClient } from "../src/api/client.ts";
import { isSharePath } from "../src/route.ts";

function fakeFetch(handler: (url: string, init?: RequestInit) => { status?: number; body: unknown; type?: string }) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fetcher = async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const r = handler(url, init);
    return new Response(typeof r.body === "string" ? r.body : JSON.stringify(r.body), {
      status: r.status ?? 200,
      headers: { "content-type": r.type ?? "application/json" },
    });
  };
  return { fetcher, calls };
}

test("client sends JSON bodies to the admin namespace and surfaces server messages", async () => {
  const { fetcher, calls } = fakeFetch((url) =>
    url.endsWith("/error-templates/t1?detachToInline=true") ? { body: { ok: true } } : { status: 400, body: { message: "模板正在使用" } },
  );
  const api = createClient(fetcher);
  await assert.rejects(api.errorTemplates.remove("t1"), (e: unknown) => e instanceof ApiError && e.status === 400 && e.message === "模板正在使用");
  assert.deepEqual(await api.errorTemplates.remove("t1", "?detachToInline=true"), { ok: true });
  assert.equal(calls[0].url, "/admin-api/error-templates/t1");
  assert.equal(calls[0].init?.method, "DELETE");
});

test("client unwraps Eolink items and encodes path segments", async () => {
  const { fetcher, calls } = fakeFetch((url, init) => {
    if (url.endsWith("/eolink/preview")) return { body: { items: [{ path: "/a", method: "GET" }] } };
    if (url.includes("/http-endpoints/")) return { body: { id: "x/y", echo: JSON.parse(String(init?.body)) } };
    return { body: "# doc", type: "text/markdown" };
  });
  const api = createClient(fetcher);
  assert.deepEqual(await api.eolink.preview({ openapiJson: {} }), [{ path: "/a", method: "GET" }]);
  await api.http.toggle("x/y", false);
  assert.equal(calls[1].url, "/admin-api/http-endpoints/x%2Fy/toggle");
  assert.equal(calls[1].init?.body, JSON.stringify({ mockEnabled: false }));
  assert.equal(await api.transfer.markdown(), "# doc");
});

test("share route detection", () => {
  assert.ok(isSharePath("/docs/share"));
  assert.ok(isSharePath("/docs/share/"));
  assert.ok(!isSharePath("/docs/shared"));
  assert.ok(!isSharePath("/"));
});

const dist = resolve(import.meta.dirname, "../dist");
test("production bundle honours DESIGN.md tokens", { skip: !existsSync(dist) && "dist 未构建" }, () => {
  const html = readFileSync(resolve(dist, "index.html"), "utf8");
  for (const family of ["Bricolage+Grotesque", "Instrument+Sans", "IBM+Plex+Mono", "Noto+Sans+SC"]) assert.ok(html.includes(family), family);
  const css = readdirSync(resolve(dist, "assets"))
    .filter((f) => f.endsWith(".css"))
    .map((f) => readFileSync(resolve(dist, "assets", f), "utf8"))
    .join("\n")
    .toLowerCase();
  for (const token of ["#f6f8fb", "#141c2b", "#3730a3", "#b45309", "#0f766e", "#be123c", "#047857", "#0e121b", "#6366f1"])
    assert.ok(css.includes(token), token);
  assert.ok(css.includes("tabular-nums"));
  assert.ok(css.includes("prefers-reduced-motion"));
  assert.ok(!/gradient\(/.test(css), "no gradients");
  assert.ok(!/\b(inter|roboto|space grotesk)\b/.test(css), "no banned fonts");
  const radii = new Set([...css.matchAll(/--r-[a-z]+:\s*(\d+px)/g)].map((m) => m[1]));
  assert.deepEqual([...radii].sort(), ["12px", "6px", "8px"]);
});
