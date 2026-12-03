import test from "node:test";
import assert from "node:assert/strict";
import { Store } from "../dist/db/state.js";
import { fixture } from "./support.ts";
test("SPA routes, config redaction, scene and catalog references survive restart", async (t) => {
  const { api, admin, dir, store } = await fixture(t);
  assert.equal(await (await fetch(admin + "/docs/share")).text(), "测试工作台");
  await api("system-config", "PUT", {
    eolinkAccessToken: "private-test-token",
  });
  assert.equal((await api("system-config")).eolinkAccessToken, "********");
  const g = await api("groups", "POST", { name: "分组" }),
    envelope = await api("envelopes", "POST", {
      name: "自定义",
      mode: "MOUNT_PATH",
      mountPath: "a.b",
      skeleton: { a: { c: 1 } },
    });
  const e = await api("http-endpoints", "POST", {
    name: "行情",
    groupId: g.id,
    envelopeId: envelope.id,
    path: "/a",
    data: [{ x: 1 }],
  });
  const f = await api("error-templates", "POST", {
    name: "异常",
    protocol: "HTTP",
    status: 418,
    body: "failed",
  });
  const error = {
    id: "err",
    name: "异常",
    type: "ERROR_REF",
    errorTemplateId: f.id,
    data: null,
  };
  await api("http-endpoints/" + e.id, "PUT", {
    scenes: [...e.scenes, error],
    activeSceneId: error.id,
    conditionRules: [{ sceneId: "err", enabled: true, conditions: [] }],
  });
  for (const [k, i] of [
    ["groups", g.id],
    ["envelopes", envelope.id],
    ["error-templates", f.id],
  ])
    await assert.rejects(api(k + "/" + i, "DELETE"));
  await api("error-templates/" + f.id + "?detachToInline=true", "DELETE");
  assert.equal(
    (await api("http-endpoints/" + e.id)).scenes[1].inlineError.status,
    418,
  );
  const updated = await api("http-endpoints/" + e.id, "PUT", {
    scenes: e.scenes,
  });
  assert.equal(updated.activeSceneId, e.scenes[0].id);
  assert.deepEqual(updated.conditionRules, []);
  await assert.rejects(
    api("http-endpoints/" + e.id, "PUT", { scenes: [error] }),
  );
  await api("groups/" + g.id + "?strategy=move_default", "DELETE");
  const snapshot = await api("config/export", "POST", {});
  assert.ok(!JSON.stringify(snapshot).includes("private-test-token"));
  const other = await fixture(t);
  await other.api("config/import", "POST", { config: snapshot });
  await other.api("config/import", "POST", {
    config: snapshot,
    strategy: "overwrite",
  });
  assert.equal((await other.api("http-endpoints")).length, 1);
  const md = await (await fetch(admin + "/admin-api/docs/markdown")).text();
  assert.ok(md.includes("行情") && !md.includes("private-test-token"));
  const reopened = new Store(dir + "/state.sqlite");
  try {
    assert.deepEqual(reopened.state, store.state);
  } finally {
    reopened.db.close();
  }
});
