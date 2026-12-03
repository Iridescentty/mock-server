import { useEffect, useState } from "react";
import type { HttpEndpoint } from "@mock-server/shared";
import { api } from "../../api/client.ts";
import { useStore } from "../../state/store.tsx";
import { activeScene, isFaultScene, newId, regexIssue, requiredPriorityHint } from "../../state/scenes.ts";
import { Icon } from "../common/Icon.tsx";
import { Field, Modal, Notice, Pill, Switch } from "../common/ui.tsx";
import { SceneRules } from "../common/SceneRules.tsx";
import { HttpTrialPanel } from "../common/Trial.tsx";
import { useSaveShortcut, useUnsavedGuard } from "../common/hooks.ts";
import { ParamsTab } from "./ParamsTab.tsx";
import { DataTab } from "./DataTab.tsx";

export function blankHttp(seed: Partial<HttpEndpoint> = {}): HttpEndpoint {
  const sceneId = newId();
  return {
    id: "",
    name: "新建 HTTP 接口",
    groupId: "default",
    mockEnabled: true,
    method: "GET",
    path: "/quote/new/query",
    validateRequired: true,
    params: [],
    envelopeId: "quote4j",
    schema: { key: "", type: "Object", children: [] },
    scenes: [{ id: sceneId, name: "默认正常回包", isDefault: true, type: "CUSTOM_DATA", data: {} }],
    activeSceneId: sceneId,
    conditionRules: [],
    ...seed,
  };
}

type Tab = "params" | "data" | "scenes";

export function HttpEditor({ initial }: { initial: HttpEndpoint }) {
  const { catalog, upsert, notify, fail, setSelection, reload } = useStore();
  const [baseline, setBaseline] = useState(initial);
  const [draft, setDraft] = useState(initial);
  const [tab, setTab] = useState<Tab>("data");
  const [sceneId, setSceneId] = useState(() =>
    activeScene(initial)?.type === "CUSTOM_DATA" ? initial.activeSceneId : (initial.scenes.find((s) => s.isDefault)?.id ?? ""),
  );
  const [saving, setSaving] = useState(false);
  const [modal, setModal] = useState<"trial" | "record" | "delete" | null>(null);
  const isNew = !baseline.id;
  const dirty = JSON.stringify(baseline) !== JSON.stringify(draft);
  useUnsavedGuard(dirty);
  const hint = requiredPriorityHint(draft);
  useEffect(() => {
    const on = initial.mockEnabled;
    setBaseline((b) => (b.id && b.mockEnabled !== on ? { ...b, mockEnabled: on } : b));
    setDraft((d) => (d.id && d.mockEnabled !== on ? { ...d, mockEnabled: on } : d));
  }, [initial.mockEnabled]);

  const save = async () => {
    if (saving) return;
    const regex = regexIssue(draft.conditionRules);
    if (regex) return fail(Error(regex));
    setSaving(true);
    try {
      const { id, ...body } = draft;
      const saved = isNew ? await api.http.create(body) : await api.http.update(id, body);
      upsert("http", saved);
      setBaseline(saved);
      setDraft(saved);
      if (isNew) setSelection({ kind: "http", id: saved.id });
      notify("已保存「" + saved.name + "」，网关路由快照已热更新");
    } catch (e) {
      fail(e);
    } finally {
      setSaving(false);
    }
  };
  useSaveShortcut(save);

  const switchScene = async (id: string) => {
    const next = { ...draft, activeSceneId: id };
    setDraft(next);
    const msg = requiredPriorityHint(next, id);
    if (msg) notify(msg, "warn");
    if (!isNew && baseline.scenes.some((s) => s.id === id)) {
      try {
        const saved = await api.http.activeScene(baseline.id, id);
        upsert("http", saved);
        setBaseline((b) => ({ ...b, activeSceneId: saved.activeSceneId }));
        if (!msg) notify("当前生效场景已切换为「" + (saved.scenes.find((s) => s.id === id)?.name ?? "") + "」");
      } catch (e) {
        fail(e);
      }
    }
  };
  const toggle = async (on: boolean) => {
    setDraft((d) => ({ ...d, mockEnabled: on }));
    if (isNew) return;
    try {
      const saved = await api.http.toggle(baseline.id, on);
      upsert("http", saved);
      setBaseline((b) => ({ ...b, mockEnabled: saved.mockEnabled }));
    } catch (e) {
      fail(e);
    }
  };
  const remove = async () => {
    try {
      await api.http.remove(baseline.id);
      await reload();
      setSelection(null);
      notify("接口已删除");
    } catch (e) {
      fail(e);
    }
  };

  const scene = activeScene(draft);
  const fault = isFaultScene(scene);
  const defaultData = draft.scenes.find((s) => s.isDefault)?.data ?? {};
  const query = draft.params
    .filter((p) => p.source === "query" && p.required)
    .map((p) => encodeURIComponent(p.name) + "=" + encodeURIComponent(String(p.example ?? "")))
    .join("&");

  return (
    <section className="island editor" aria-label="HTTP 接口编辑器">
      <div className="editor-head">
        <div className="stack tight grow">
          <h1 className="editor-title">
            <input
              className="input title-input"
              aria-label="接口名称"
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
            {dirty && <Pill tone="mock" icon={false}>未保存</Pill>}
          </h1>
          <div className="row">
            <select
              className="select mono"
              aria-label="请求方法"
              value={draft.method}
              onChange={(e) => setDraft({ ...draft, method: e.target.value })}
            >
              {["GET", "POST", "PUT", "PATCH", "DELETE", "ANY"].map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
            <input
              className="input mono grow"
              aria-label="接口路径"
              value={draft.path}
              onChange={(e) => setDraft({ ...draft, path: e.target.value })}
            />
            <select
              className="select"
              aria-label="所属分组"
              value={draft.groupId}
              onChange={(e) => setDraft({ ...draft, groupId: e.target.value })}
            >
              {catalog.groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="row">
          <Switch checked={draft.mockEnabled} onChange={toggle} label={draft.mockEnabled ? "[MOCK] 本地接管" : "[PROXY] 真服透传"} />
          <select
            className="select"
            aria-label="当前默认生效场景"
            value={draft.activeSceneId}
            style={fault ? { color: "var(--rose-fg)", borderColor: "var(--rose-bd)", background: "var(--rose-bg)" } : undefined}
            onChange={(e) => switchScene(e.target.value)}
          >
            {draft.scenes.map((s) => (
              <option key={s.id} value={s.id}>
                {(s.type === "CUSTOM_DATA" ? "当前场景：" : "[ERR] ") + s.name}
              </option>
            ))}
          </select>
          <button className="btn" onClick={() => setModal("record")}>
            <Icon name="record" size={14} />
            线上录制回填
          </button>
          <button className="btn" onClick={() => setModal("trial")} disabled={isNew}>
            <Icon name="play" size={14} />
            在线试调
          </button>
          {!isNew && (
            <button className="btn danger icon" aria-label="删除接口" onClick={() => setModal("delete")}>
              <Icon name="trash" />
            </button>
          )}
          <button className="btn primary" onClick={save} disabled={saving} title="Cmd/Ctrl + S">
            <Icon name="save" size={14} />
            保存 <span className="kbd hide-sm" style={{ color: "inherit", background: "transparent" }}>⌘S</span>
          </button>
        </div>
      </div>
      {fault && draft.mockEnabled && (
        <Notice tone="err">当前生效的是异常场景「{scene?.name}」，联调完成后记得切回正常回包。</Notice>
      )}
      {hint && <Notice tone="warn">{hint}</Notice>}
      <div className="row between">
        <div className="sub-tabs" role="tablist">
          {(
            [
              ["params", "入参定义（" + draft.params.length + "）"],
              ["data", "出参设计与填数"],
              ["scenes", "多场景与条件规则（" + draft.scenes.length + "/" + draft.conditionRules.length + "）"],
            ] as [Tab, string][]
          ).map(([k, label]) => (
            <button key={k} role="tab" aria-selected={tab === k} className={"sub-tab" + (tab === k ? " active" : "")} onClick={() => setTab(k)}>
              {label}
            </button>
          ))}
        </div>
        <span className="pipeline-hint hide-sm">1.缺参拦截 → 2.条件规则 → 3.默认场景 → 4.未命中透传真服</span>
      </div>
      {tab === "params" && <ParamsTab draft={draft} onChange={setDraft} />}
      {tab === "data" && <DataTab draft={draft} onChange={setDraft} sceneId={sceneId} setSceneId={setSceneId} />}
      {tab === "scenes" && (
        <SceneRules
          endpoint={draft}
          protocol="HTTP"
          templates={catalog.errorTemplates}
          onChange={(e) => {
            const msg = e.activeSceneId !== draft.activeSceneId ? requiredPriorityHint(e) : null;
            if (msg) notify(msg, "warn");
            setDraft(e);
          }}
          newData={defaultData}
          keyHint="例如：当 query 参数 stockCode 等于 600519.SH 时返回「涨停边界」场景；请求头名大小写不敏感。"
        />
      )}
      {modal === "trial" && (
        <Modal title="在线试调（经 :3000 内部转发）" onClose={() => setModal(null)} wide>
          {dirty && <Notice tone="warn">有未保存的修改，试调使用的是已保存版本。</Notice>}
          <HttpTrialPanel initial={{ method: draft.method === "ANY" ? "GET" : draft.method, path: draft.path + (query ? "?" + query : "") }} />
        </Modal>
      )}
      {modal === "record" && (
        <RecordHttpModal
          initialPath={draft.path}
          method={draft.method === "ANY" ? "GET" : draft.method}
          onClose={() => setModal(null)}
          onDraft={(d) => {
            setDraft({
              ...draft,
              envelopeId: d.envelopeId,
              schema: d.schema,
              scenes: draft.scenes.map((s) =>
                s.id === sceneId ? { ...s, data: d.scenes[0]?.data ?? s.data, page: d.scenes[0]?.page ?? s.page } : s,
              ),
            });
            setTab("data");
            notify("已录制线上回包并回填到场景，确认后保存");
          }}
        />
      )}
      {modal === "delete" && (
        <Modal
          title="删除接口"
          onClose={() => setModal(null)}
          footer={
            <>
              <button className="btn" onClick={() => setModal(null)}>
                取消
              </button>
              <button className="btn danger" onClick={remove}>
                确认删除
              </button>
            </>
          }
        >
          <p className="helper">删除后该路由会恢复透传真服。确定删除「{baseline.name}」吗？</p>
        </Modal>
      )}
    </section>
  );
}

export function RecordHttpModal({
  initialPath,
  method: initialMethod,
  onClose,
  onDraft,
}: {
  initialPath: string;
  method: string;
  onClose: () => void;
  onDraft: (d: Awaited<ReturnType<typeof api.record.http>>) => void;
}) {
  const { fail, config } = useStore();
  const [path, setPath] = useState(initialPath);
  const [method, setMethod] = useState(initialMethod);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      let parsed: unknown;
      if (body.trim()) parsed = JSON.parse(body);
      const draft = await api.record.http({ path, method, body: parsed as never });
      onDraft(draft);
      onClose();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title="HTTP 线上录制"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            取消
          </button>
          <button className="btn primary" onClick={run} disabled={busy || !path.startsWith("/")}>
            <Icon name="record" size={14} />
            {busy ? "录制中" : "抓取并解析"}
          </button>
        </>
      }
    >
      <p className="helper">
        向上游 <code className="mono">{config?.httpUpstreamUrl}</code> 发起一次真实请求，按包壳自动反解析为字段树与数据初稿。
      </p>
      <div className="row">
        <select className="select" aria-label="录制方法" value={method} onChange={(e) => setMethod(e.target.value)}>
          {["GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
        <input className="input mono grow" aria-label="录制路径" value={path} onChange={(e) => setPath(e.target.value)} />
      </div>
      <Field label="请求体 JSON（可选）">
        <textarea className="textarea mono" rows={3} value={body} onChange={(e) => setBody(e.target.value)} />
      </Field>
    </Modal>
  );
}
