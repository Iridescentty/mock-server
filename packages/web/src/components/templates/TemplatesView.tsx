import { useState } from "react";
import type { EnvelopePreset, ErrorTemplate, ObjectValue } from "@mock-server/shared";
import { api } from "../../api/client.ts";
import { useStore } from "../../state/store.tsx";
import { compactJson, parseJsonText } from "../../state/format.ts";
import { ndbFaultIssue } from "../../state/scenes.ts";
import { Icon } from "../common/Icon.tsx";
import { Field, Modal, Notice, Pill } from "../common/ui.tsx";
import { FaultEditor } from "../common/SceneRules.tsx";

export function TemplatesView() {
  const [tab, setTab] = useState<"errors" | "envelopes">("errors");
  return (
    <section className="island view" aria-label="全局模板管理">
      <div className="row between">
        <h1 className="view-title">全局模板库</h1>
        <div className="sub-tabs" role="tablist">
          <button role="tab" aria-selected={tab === "errors"} className={"sub-tab" + (tab === "errors" ? " active" : "")} onClick={() => setTab("errors")}>
            错误回包模板
          </button>
          <button role="tab" aria-selected={tab === "envelopes"} className={"sub-tab" + (tab === "envelopes" ? " active" : "")} onClick={() => setTab("envelopes")}>
            HTTP 响应包壳
          </button>
        </div>
      </div>
      {tab === "errors" ? <ErrorTemplates /> : <Envelopes />}
    </section>
  );
}

function usageOf(templateId: string, catalog: ReturnType<typeof useStore>["catalog"]) {
  return [...catalog.httpEndpoints, ...catalog.ndbEndpoints].flatMap((e) =>
    e.scenes.filter((s) => s.type === "ERROR_REF" && s.errorTemplateId === templateId).map((s) => e.name + " / " + s.name),
  );
}

function ErrorTemplates() {
  const { catalog, reload, notify, fail } = useStore();
  const [editing, setEditing] = useState<Partial<ErrorTemplate> | null>(null);
  const [detach, setDetach] = useState<{ t: ErrorTemplate; usage: string[] } | null>(null);
  const remove = async (t: ErrorTemplate, detachToInline = false) => {
    const usage = usageOf(t.id, catalog);
    if (usage.length && !detachToInline) return setDetach({ t, usage });
    try {
      await api.errorTemplates.remove(t.id, detachToInline ? "?detachToInline=true" : "");
      await reload();
      notify(detachToInline ? "已解绑引用并转为内联副本，模板已删除" : "模板已删除");
      setDetach(null);
    } catch (e) {
      fail(e);
    }
  };
  const groups: ["HTTP" | "NDB", string][] = [
    ["HTTP", "HTTP 错误回包"],
    ["NDB", "NDB 错误回包（负 msg_code）"],
  ];
  return (
    <div className="stack">
      <div className="row end">
        <button className="btn" onClick={() => setEditing({ protocol: "HTTP", name: "", status: 500, body: { code: -1, message: "", result: null } })}>
          <Icon name="plus" size={14} />
          HTTP 模板
        </button>
        <button className="btn" onClick={() => setEditing({ protocol: "NDB", name: "", msg_code: -1, msg: "" })}>
          <Icon name="plus" size={14} />
          NDB 模板
        </button>
      </div>
      {groups.map(([p, title]) => (
        <div className="stack tight" key={p}>
          <h2 className="section-title">{title}</h2>
          <div className="cards">
            {catalog.errorTemplates
              .filter((t) => t.protocol === p)
              .map((t) => {
                const usage = usageOf(t.id, catalog);
                return (
                  <article key={t.id} className="card">
                    <div className="row between">
                      <strong>{t.name}</strong>
                      <div className="row" style={{ gap: 4 }}>
                        {t.builtin && <Pill tone="indigo" icon={false}>内置</Pill>}
                        <Pill tone="err">
                          {p === "HTTP" ? "[ERR] " + (t.status ?? 200) : t.action === "disconnect" || t.action === "hang" ? "[ERR] " + t.action : "[ERR] " + t.msg_code}
                        </Pill>
                      </div>
                    </div>
                    <pre className="code-block" style={{ maxHeight: 140 }}>
                      {p === "HTTP" ? compactJson(t.body ?? null) : compactJson({ msg_code: t.msg_code, msg: t.msg, action: t.action })}
                    </pre>
                    <div className="row between">
                      <span className="small muted">
                        {usage.length ? "被 " + usage.length + " 个场景引用" : "未被引用"}
                        {t.delayMs ? " · 延迟 " + t.delayMs + "ms" : ""}
                      </span>
                      <div className="row">
                        {t.builtin ? (
                          <button className="btn sm" onClick={() => setEditing({ ...t, id: undefined, builtin: false, name: t.name + " 副本" })}>
                            复制为新模板
                          </button>
                        ) : (
                          <>
                            <button className="btn sm" onClick={() => setEditing(t)}>
                              编辑
                            </button>
                            <button className="btn sm danger" aria-label={"删除模板 " + t.name} onClick={() => remove(t)}>
                              <Icon name="trash" size={14} />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
          </div>
        </div>
      ))}
      {editing && <TemplateModal template={editing} onClose={() => setEditing(null)} />}
      {detach && (
        <Modal
          title={"模板「" + detach.t.name + "」正在被引用"}
          onClose={() => setDetach(null)}
          footer={
            <>
              <button className="btn" onClick={() => setDetach(null)}>
                取消
              </button>
              <button className="btn danger" onClick={() => remove(detach.t, true)}>
                解绑为内联副本并删除
              </button>
            </>
          }
        >
          <p className="helper">以下场景引用了此模板。解绑后它们会各自保留一份内联错误副本，回包行为不变：</p>
          <ul className="small mono">
            {detach.usage.map((u) => (
              <li key={u}>{u}</li>
            ))}
          </ul>
        </Modal>
      )}
    </div>
  );
}

function TemplateModal({ template, onClose }: { template: Partial<ErrorTemplate>; onClose: () => void }) {
  const { reload, notify, fail } = useStore();
  const [t, setT] = useState(template);
  const protocol = t.protocol ?? "HTTP";
  const issue = protocol === "NDB" ? ndbFaultIssue(t) : null;
  const save = async () => {
    const body: Partial<ErrorTemplate> = { ...t, protocol };
    if (protocol === "NDB") delete body.body;
    try {
      if (t.id) await api.errorTemplates.update(t.id, body);
      else await api.errorTemplates.create(body);
      await reload();
      notify("错误模板已保存");
      onClose();
    } catch (e) {
      fail(e);
    }
  };
  return (
    <Modal
      title={(t.id ? "编辑" : "新建") + " " + protocol + " 错误模板"}
      onClose={onClose}
      wide
      footer={
        <>
          <button className="btn" onClick={onClose}>
            取消
          </button>
          <button className="btn primary" onClick={save} disabled={!t.name?.trim() || !!issue}>
            保存
          </button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="模板名称">
          <input className="input" value={t.name ?? ""} onChange={(e) => setT({ ...t, name: e.target.value })} />
        </Field>
        <Field label="分类">
          <input className="input" value={t.category ?? ""} onChange={(e) => setT({ ...t, category: e.target.value })} />
        </Field>
      </div>
      <FaultEditor protocol={protocol} fault={t} onChange={(f) => setT({ ...t, ...f })} />
    </Modal>
  );
}

function Envelopes() {
  const { catalog, reload, notify, fail } = useStore();
  const [editing, setEditing] = useState<Partial<EnvelopePreset> | null>(null);
  const remove = async (e: EnvelopePreset) => {
    const used = catalog.httpEndpoints.filter((x) => x.envelopeId === e.id);
    if (used.length) return fail(Error("包壳被 " + used.map((x) => x.name).join("、") + " 引用，请先切换这些接口的包壳"));
    try {
      await api.envelopes.remove(e.id);
      await reload();
      notify("包壳已删除");
    } catch (err) {
      fail(err);
    }
  };
  const modeLabel: Record<EnvelopePreset["mode"], string> = {
    MOUNT_PATH: "挂载路径",
    COLUMNAR_FIELD_RECORD: "列式 field + record",
    PAGED_CONTENT: "分页 content",
    NONE: "无包壳",
  };
  return (
    <div className="stack">
      <div className="row end">
        <button className="btn" onClick={() => setEditing({ name: "", mode: "MOUNT_PATH", mountPath: "data", skeleton: { code: 0, message: "SUCCESS" } })}>
          <Icon name="plus" size={14} />
          自定义包壳
        </button>
      </div>
      <div className="cards">
        {catalog.envelopes.map((e) => {
          const used = catalog.httpEndpoints.filter((x) => x.envelopeId === e.id).length;
          return (
            <article key={e.id} className="card">
              <div className="row between">
                <strong>{e.name}</strong>
                <div className="row" style={{ gap: 4 }}>
                  {e.builtin && <Pill tone="indigo" icon={false}>内置</Pill>}
                  <Pill tone="mock" icon={false}>{modeLabel[e.mode]}</Pill>
                </div>
              </div>
              <span className="small mono secondary">挂载路径：{e.mountPath || "（根）"}</span>
              <pre className="code-block" style={{ maxHeight: 140 }}>
                {compactJson(e.skeleton)}
              </pre>
              <div className="row between">
                <span className="small muted">{used ? used + " 个接口使用" : "未被使用"}</span>
                {!e.builtin && (
                  <div className="row">
                    <button className="btn sm" onClick={() => setEditing(e)}>
                      编辑
                    </button>
                    <button className="btn sm danger" aria-label={"删除包壳 " + e.name} onClick={() => remove(e)}>
                      <Icon name="trash" size={14} />
                    </button>
                  </div>
                )}
              </div>
            </article>
          );
        })}
      </div>
      {editing && <EnvelopeModal envelope={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function EnvelopeModal({ envelope, onClose }: { envelope: Partial<EnvelopePreset>; onClose: () => void }) {
  const { reload, notify, fail } = useStore();
  const [e, setE] = useState(envelope);
  const [skeleton, setSkeleton] = useState(JSON.stringify(envelope.skeleton ?? {}, null, 2));
  const parsed = parseJsonText(skeleton);
  const save = async () => {
    if (!parsed.ok) return;
    try {
      const body = { ...e, skeleton: parsed.value as ObjectValue };
      if (e.id) await api.envelopes.update(e.id, body);
      else await api.envelopes.create(body);
      await reload();
      notify("包壳已保存");
      onClose();
    } catch (err) {
      fail(err);
    }
  };
  return (
    <Modal
      title={e.id ? "编辑包壳" : "新建包壳"}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            取消
          </button>
          <button className="btn primary" onClick={save} disabled={!e.name?.trim() || !parsed.ok}>
            保存
          </button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="名称">
          <input className="input" value={e.name ?? ""} onChange={(ev) => setE({ ...e, name: ev.target.value })} />
        </Field>
        <Field label="模式">
          <select className="select" value={e.mode} onChange={(ev) => setE({ ...e, mode: ev.target.value as EnvelopePreset["mode"] })}>
            <option value="MOUNT_PATH">挂载路径</option>
            <option value="COLUMNAR_FIELD_RECORD">列式 field + record</option>
            <option value="PAGED_CONTENT">分页 content</option>
            <option value="NONE">无包壳</option>
          </select>
        </Field>
        <Field label="挂载路径（点号分隔）">
          <input className="input mono" value={e.mountPath ?? ""} onChange={(ev) => setE({ ...e, mountPath: ev.target.value })} />
        </Field>
      </div>
      <Field label="外层骨架 JSON">
        <textarea className="textarea mono" rows={6} value={skeleton} onChange={(ev) => setSkeleton(ev.target.value)} />
      </Field>
      {!parsed.ok && <Notice tone="err">{parsed.error}</Notice>}
    </Modal>
  );
}
