import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import https from "node:https";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fixture, listen } from "./support.ts";
function openapi() {
  const ref = { $ref: "#/components/schemas/Row" },
    node = {
      type: "object",
      properties: {
        Code: { type: "string" },
        Price: { type: "number" },
        child: ref,
      },
    };
  const schema = {
    type: "object",
    properties: {
      code: { type: "integer" },
      result: { type: "array", items: ref },
    },
  };
  return {
    openapi: "3.0.3",
    components: { schemas: { Row: node } },
    paths: {
      "/stocks/{code}": {
        get: {
          tags: ["行情"],
          summary: "证券列表",
          parameters: [
            {
              in: "path",
              name: "code",
              schema: { type: "string" },
              required: true,
            },
          ],
          responses: { 200: { content: { "application/json": { schema } } } },
        },
      },
    },
  };
}
test("remote Eolink session with JSON and SSE; schema-only reimport retains scenes and rules", async (t) => {
  const { api, http: gateway } = await fixture(t),
    doc = openapi(),
    calls = [];
  const uri =
    "http://" +
    (await listen(
      t,
      http.createServer(async (req, res) => {
        let raw = "";
        for await (const chunk of req) raw += chunk;
        const rpc = JSON.parse(raw);
        calls.push({ headers: req.headers, path: req.url, rpc });
        res.setHeader("Mcp-Session-Id", "abc");
        const result =
          rpc.method === "initialize"
            ? { protocolVersion: "2025-03-26" }
            : {
                content: [
                  {
                    type: "text",
                    text: JSON.stringify(
                      rpc.params.name === "search_apis"
                        ? [{ api_id: "123" }]
                        : doc,
                    ),
                  },
                ],
              };
        const reply = JSON.stringify({ jsonrpc: "2.0", id: rpc.id, result });
        if (rpc.params?.name === "search_apis") {
          res.setHeader("content-type", "text/event-stream");
          res.end("event: message\r\ndata: " + reply + "\r\n\r\n");
        } else {
          res.setHeader("content-type", "application/json");
          res.end(reply);
        }
      }),
    ));
  await api("system-config", "PUT", {
    eolinkUrl: uri,
    eolinkAccessToken: "test-secret",
    eolinkSpaceId: "space",
  });
  const options = {
    projectId: "demo",
    branchName: "development",
    keyword: "证券",
    tag: "行情",
  };
  const { items } = await api("eolink/preview", "POST", options);
  assert.equal(items.length, 1);
  assert.ok(JSON.stringify(items).length < 4000);
  assert.deepEqual(
    calls.map((c) => c.rpc.params.name ?? c.rpc.method),
    ["initialize", "search_apis", "get_api_details"],
  );
  assert.deepEqual(calls[1].rpc.params.arguments, {
    project_id: "demo",
    branch_name: "development",
    keyword: "证券",
  });
  for (const c of calls) {
    assert.equal(c.path, "/apikit/py-server/apikit-mcp");
    assert.equal(c.headers["x-space-id"], "space");
    assert.equal(c.headers["x-project-id"], "demo");
    assert.equal(c.headers["x-access-token"], "test-secret");
  }
  assert.equal(calls[2].headers["mcp-session-id"], "abc");
  const {
      items: [created],
    } = await api("eolink/import", "POST", options),
    endpoint = await api("http-endpoints/" + created.id);
  const normal = endpoint.scenes[0];
  normal.data = [{ Code: "keep", Price: 7, child: {} }];
  const extra = {
    ...normal,
    id: "extra",
    name: "另一场景",
    isDefault: false,
    data: [{ Code: "other", Price: 9, child: {} }],
  };
  const rule = {
    sceneId: "extra",
    enabled: true,
    conditions: [
      { source: "header", key: "X-Mode", operator: "eq", value: "extra" },
    ],
  };
  await api("http-endpoints/" + created.id, "PUT", {
    scenes: [normal, extra],
    activeSceneId: "extra",
    conditionRules: [rule],
  });
  const props = doc.components.schemas.Row.properties;
  delete props.child;
  props.Price = { type: "object", properties: { v: { type: "number" } } };
  props.Name = { type: "string", description: "简称" };
  await api("eolink/import", "POST", {
    openapiJson: doc,
    mergeStrategy: "skip",
  });
  const report = await api("eolink/import", "POST", { openapiJson: doc });
  assert.deepEqual(report.items[0].resets, ["$.Price"]);
  const saved = await api("http-endpoints/" + created.id);
  assert.equal(saved.activeSceneId, "extra");
  assert.deepEqual(saved.conditionRules, [rule]);
  assert.deepEqual(
    saved.scenes.map((s) => s.data),
    [
      [{ Code: "keep", Price: { v: 0 }, Name: "" }],
      [{ Code: "other", Price: { v: 0 }, Name: "" }],
    ],
  );
  assert.deepEqual(
    (await (await fetch(gateway + "/stocks/0")).json()).result,
    saved.scenes[1].data,
  );
  assert.equal(
    (await api("eolink/preview", "POST", { openapiJson: doc, tag: "其他" }))
      .items.length,
    0,
  );
  await api("eolink/import", "POST", {
    openapiJson: doc,
    mergeStrategy: "overwrite",
  });
  assert.equal((await api("http-endpoints/" + created.id)).scenes.length, 1);
  assert.ok(
    !JSON.stringify(await api("config/export", "POST", {})).includes(
      "test-secret",
    ),
  );
});
test("HTTPS recording, internal debug and bounded captures", async (t) => {
  const { api, dir, http: gateway, ports, captures } = await fixture(t),
    health = await api("health");
  assert.deepEqual(health.ports, ports);
  assert.equal(
    (await (await fetch("http://127.0.0.1:" + ports.ndb)).json()).protocol,
    "ncloud",
  );
  execFileSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-subj",
      "/CN=localhost",
      "-keyout",
      dir + "/key",
      "-out",
      dir + "/cert",
      "-days",
      "1",
    ],
    { stdio: "ignore" },
  );
  const data = {
    code: 0,
    message: "SUCCESS",
    result: {
      field: ["Code", "Last"],
      record: [
        ["A", 12.3],
        ["B", 14],
      ],
    },
  };
  const upstream =
    "https://" +
    (await listen(
      t,
      https.createServer(
        { cert: readFileSync(dir + "/cert"), key: readFileSync(dir + "/key") },
        (req, res) => {
          res.setHeader("content-type", "application/json");
          res.end(JSON.stringify(data));
        },
      ),
    ));
  await api("system-config", "PUT", {
    httpUpstreamUrl: upstream,
    ignoreTlsErrors: false,
  });
  await assert.rejects(api("record/http", "POST", { path: "/prices" }));
  await api("system-config", "PUT", { ignoreTlsErrors: true });
  const draft = await api("record/http", "POST", { path: "/prices" });
  assert.equal(draft.envelopeId, "columnar");
  assert.equal(draft.schema.children[1].type, "Number");
  await api("http-endpoints", "POST", draft);
  const response = await api("debug/http", "POST", { path: "/prices" });
  assert.deepEqual(response.body, data);
  assert.deepEqual(await (await fetch(gateway + "/prices")).json(), data);
  const entry = captures.logs.at(-1);
  for (let i = 0; i < 1003; i++)
    captures.record({ ...entry, id: undefined, target: "request " + i });
  assert.equal(captures.logs.length, 1000);
  assert.equal(captures.logs[0].target, "request 3");
  assert.deepEqual(
    captures.logs.map((log) => log.seq),
    Array.from({ length: 1000 }, (_, i) => entry.seq + 4 + i),
  );
});
