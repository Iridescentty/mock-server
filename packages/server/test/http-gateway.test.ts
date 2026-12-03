import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import https from "node:https";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { fixture, listen } from "./support.ts";
test("all envelope modes, schema reconciliation and required-value pipeline", async (t) => {
  const { api, http } = await fixture(t);
  const rows = await api("mock-gen/rows", "POST", {
    fields: [
      { key: "Low", type: "Number" },
      { key: "High", type: "Number" },
    ],
    count: 3,
  });
  for (const envelopeId of ["quote4j", "paged", "columnar", "none"]) {
    const e = await api("http-endpoints", "POST", {
      name: envelopeId,
      path: "/" + envelopeId,
      envelopeId,
      data: rows,
    });
    const got = await (await fetch(http + "/" + envelopeId)).json();
    if (envelopeId === "none") assert.deepEqual(got, rows);
    if (envelopeId === "quote4j")
      assert.deepEqual(got, { code: 0, message: "SUCCESS", result: rows });
    if (envelopeId === "columnar")
      assert.deepEqual(got.result, {
        field: ["Low", "High"],
        record: rows.map((r) => [r.Low, r.High]),
      });
    if (envelopeId === "paged") {
      assert.equal(got.result.total, 3);
      e.scenes[0].page = { total: 80 };
      e.scenes.push({
        ...e.scenes[0],
        id: "other",
        name: "另一组",
        isDefault: false,
      });
      e.schema.children = [
        { key: "Low", type: "Number" },
        { key: "Name", type: "String" },
      ];
      await api("http-endpoints/" + e.id, "PUT", e);
      const r = await (await fetch(http + "/paged")).json();
      assert.equal(r.result.total, 80);
      assert.deepEqual(
        r.result.content,
        rows.map((r) => ({ Low: r.Low, Name: "" })),
      );
      assert.deepEqual(
        (await api("http-endpoints/" + e.id)).scenes[1].data,
        r.result.content,
      );
    }
  }
  const e = await api("http-endpoints", "POST", {
    name: "检查",
    method: "POST",
    path: "/admin-api/{id}",
    params: [{ name: "v", source: "body", required: true }],
  });
  await assert.rejects(
    api("http-endpoints", "POST", {
      name: "重复",
      method: "POST",
      path: "/admin-api/{code}/",
    }),
  );
  const err = {
    id: "err",
    name: "模拟错误",
    type: "INLINE_ERROR",
    inlineError: { status: 409, body: "${method} ${path}", delayMs: 25 },
  };
  const rules = [
    {
      sceneId: "err",
      enabled: true,
      conditions: [
        { source: "header", key: "X-Scene", operator: "eq", value: "bad" },
      ],
    },
  ];
  await api("http-endpoints/" + e.id, "PUT", {
    scenes: [...e.scenes, err],
    conditionRules: rules,
  });
  const send = (v, headers = {}) =>
    fetch(http + "/admin-api/test", {
      method: "POST",
      body: v,
      headers: { "content-type": "application/json", ...headers },
    });
  for (const v of [0, false, [], {}])
    assert.equal((await send(JSON.stringify({ v }))).status, 200);
  for (const body of ["{}", '{"v":null}', '{"v":""}', "{"]) {
    const r = await send(body, { "x-scene": "bad" });
    assert.equal(r.status, 400);
    const error = await r.json();
    assert.equal(error.path, "/admin-api/test");
    assert.equal(error.error, "Bad Request");
  }
  const start = Date.now(),
    r = await send('{"v":0}', { "x-scene": "bad" });
  assert.equal(r.status, 409);
  assert.equal(await r.text(), "POST /admin-api/test");
  assert.ok(Date.now() - start >= 20);
  await assert.rejects(
    api("http-endpoints/" + e.id, "PUT", {
      conditionRules: [
        { ...rules[0], conditions: [{ operator: "regex", value: "(a+)+" }] },
      ],
    }),
  );
  await api("http-endpoints/" + e.id + "/active-scene", "PATCH", {
    activeSceneId: "err",
  });
  assert.equal((await send('{"v":0}')).status, 409);
  err.inlineError = { action: "disconnect" };
  await api("http-endpoints/" + e.id, "PUT", { scenes: [...e.scenes, err] });
  await assert.rejects(send('{"v":0}'));
  const cors = await fetch(http + "/a", {
    method: "OPTIONS",
    headers: {
      Origin: "https://ui.example",
      "Access-Control-Request-Headers": "X-Scene",
    },
  });
  assert.equal(
    cors.headers.get("access-control-allow-origin"),
    "https://ui.example",
  );
  assert.equal(cors.headers.get("access-control-allow-headers"), "X-Scene");
});
test("HTTP streaming, capture SSE, redirects, TLS, upstream failures and loops", async (t) => {
  const { api, admin, http, dir } = await fixture(t);
  const data = { code: 0, result: [{ x: 1 }], message: "SUCCESS" };
  const handler = (req, res) => {
    if (req.url === "/timeout") return;
    if (/^\/30[1278]$/.test(req.url)) {
      res.writeHead(Number(req.url.slice(1)), { location: "/next" }).end();
      return;
    }
    res.writeHead(200, {
      "content-type": "application/json",
      "content-encoding": "gzip",
      "access-control-allow-origin": "*",
    });
    res.end(gzipSync(JSON.stringify(data)));
  };
  const upstream = "http://" + (await listen(t, createServer(handler)));
  await api("system-config", "PUT", {
    httpUpstreamUrl: upstream,
    httpTimeoutMs: 120,
  });
  const abort = new AbortController();
  t.after(() => abort.abort());
  const sse = await fetch(admin + "/admin-api/capture/stream", {
    signal: abort.signal,
  });
  const reader = sse.body.getReader();
  await reader.read();
  const r = await fetch(http + "/proxy", {
    headers: { origin: "https://ui.example" },
  });
  assert.deepEqual(await r.json(), data);
  assert.equal(
    r.headers.get("access-control-allow-origin"),
    "https://ui.example",
  );
  assert.match(new TextDecoder().decode((await reader.read()).value), /proxy/);
  abort.abort();
  const [log] = await api("capture/logs");
  assert.deepEqual(JSON.parse(log.preview), data);
  const e = await api("capture/" + log.id + "/to-mock", "POST", {});
  assert.equal(e.schema.children[0].key, "x");
  for (const status of [301, 302, 307, 308])
    assert.equal(
      (await fetch(http + "/" + status, { redirect: "manual" })).status,
      status,
    );
  assert.equal((await fetch(http + "/timeout")).status, 504);
  execFileSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-keyout",
      dir + "/key",
      "-out",
      dir + "/cert",
      "-days",
      "1",
      "-subj",
      "/CN=localhost",
    ],
    { stdio: "ignore" },
  );
  const tls =
    "https://" +
    (await listen(
      t,
      https.createServer(
        { key: readFileSync(dir + "/key"), cert: readFileSync(dir + "/cert") },
        handler,
      ),
    ));
  await api("system-config", "PUT", {
    httpUpstreamUrl: tls,
    ignoreTlsErrors: true,
  });
  assert.deepEqual(await (await fetch(http + "/tls")).json(), data);
  await api("system-config", "PUT", { ignoreTlsErrors: false });
  assert.equal((await fetch(http + "/tls")).status, 502);
  await api("system-config", "PUT", { httpUpstreamUrl: http });
  assert.equal((await fetch(http + "/loop")).status, 508);
  await api("system-config", "PUT", { httpProxyEnabled: false });
  assert.equal((await fetch(http + "/absent")).status, 404);
  assert.equal(
    (await fetch(http + "/proxy", { headers: { "x-mock-server-hop": "1" } }))
      .status,
    508,
  );
});
