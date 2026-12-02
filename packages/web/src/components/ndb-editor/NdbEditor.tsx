import { useEffect, useState } from "react";
import type { NdbData, NdbEndpoint } from "@mock-server/shared";
import { api } from "../../api/client.ts";
import { useStore } from "../../state/store.tsx";
import { activeScene, isFaultScene, newId } from "../../state/scenes.ts";
import { asNdbData, emptyTable, ndbSaveIssue, tablesOf } from "../../state/ndb.ts";
import { Icon } from "../common/Icon.tsx";
import { Field, Modal, Notice, Pill, Switch } from "../common/ui.tsx";
import { SceneRules } from "../common/SceneRules.tsx";
import { NdbTrialPanel, sampleSql } from "../common/Trial.tsx";
import { useSaveShortcut, useUnsavedGuard } from "../common/hooks.ts";
import { MatchTab } from "./MatchTab.tsx";
import { TableTab } from "./TableTab.tsx";

export function blankNdb(seed: Partial<NdbEndpoint> & { data?: NdbData } = {}): NdbEndpoint {
  const sceneId = newId();
  const { data, ...rest } = seed;
  const tableMode = rest.tableMode ?? "SINGLE";
  return {
    id: "",
    name: "新建 NDB 接口",
    groupId: "default",
    mockEnabled: true,
    mode: "SQL",
    target: "md.quote",
    features: {},
    priority: 0,
    returnAll: false,
    tableMode,
    scenes: [
      {
        id: sceneId,
        name: "默认正常回包",
        isDefault: true,
        type: "CUSTOM_DATA",
        data: (data ?? (tableMode === "MULTI" ? { tables: { Table1: emptyTable() } } : emptyTable())) as never,
      },
    ],
    activeSceneId: sceneId,
    conditionRules: [],
    ...rest,
  };
}

type Tab = "match" | "table" | "scenes";

export function NdbEditor({ initial }: { initial: NdbEndpoint }) {
  const { catalog, upsert, notify, fail, setSelection, reload } = useStore();
  const [baseline, setBaseline] = useState(initial);
  const [draft, setDraft] = useState(initial);
  const [tab, setTab] = useState<Tab>("table");
  const [sceneId, setSceneId] = useState(() =>
    activeScene(initial)?.type === "CUSTOM_DATA" ? initial.activeSceneId : (initial.scenes.find((s) => s.isDefault)?.id ?? ""),
  );
  const [saving, setSaving] = useState(false);
  const [modal, setModal] = useState<"trial" | "record" | "delete" | null>(null);
  const isNew = !baseline.id;
  const dirty = JSON.stringify(baseline) !== JSON.stringify(draft);
  useUnsavedGuard(dirty);
  useEffect(() => {
    const on = initial.mockEnabled;
    setBaseline((b) => (b.id && b.mockEnabled !== on ? { ...b, mockEnabled: on } : b));
    setDraft((d) => (d.id && d.mockEnabled !== on ? { ...d, mockEnabled: on } : d));
  }, [initial.mockEnabled]);

  const save = async () => {
    if (saving) return;
    const issue = ndbSaveIssue(draft);
    if (issue) return fail(Error(issue));
    setSaving(true);
    try {
      const { id, ...body } = draft;
      const saved = isNew ? await api.ndb.create(body) : await api.ndb.update(id, body);
      upsert("ndb", saved);
      setBaseline(saved);
      setDraft(saved);
      if (isNew) setSelection({ kind: "ndb", id: saved.id });
      notify("已保存「" + saved.name + "」，NDB 路由快照已热更新");
    } catch (e) {
      fail(e);
    } finally {
      setSaving(false);
    }
  };
  useSaveShortcut(save);

  const switchScene = async (id: string) => {
    setDraft((d) => ({ ...d, activeSceneId: id }));
    if (!isNew && baseline.scenes.some((s) => s.id === id)) {
      try {
        const saved = await api.ndb.activeScene(baseline.id, id);
        upsert("ndb", saved);
        setBaseline((b) => ({ ...b, activeSceneId: saved.activeSceneId }));
        notify("当前生效场景已切换为「" + (saved.scenes.find((s) => s.id === id)?.name ?? "") + "」");
      } catch (e) {
        fail(e);
      }
    }
  };
  const toggle = async (on: boolean) => {
    setDraft((d) => ({ ...d, mockEnabled: on }));
    if (isNew) return;
    try {
      const saved = await api.ndb.toggle(baseline.id, on);
      upsert("ndb", saved);
      setBaseline((b) => ({ ...b, mockEnabled: saved.mockEnabled }));
    } catch (e) {
      fail(e);
    }
  };
  const remove = async () => {
    try {
      await api.ndb.remove(baseline.id);
      await reload();
      setSelection(null);
      notify("接口已删除");
    } catch (e) {
      fail(e);
    }
  };

  const scene = activeScene(draft);
  const fault = isFaultScene(scene);
  const firstTable = Object.values(tablesOf(draft.tableMode, asNdbData(draft.scenes.find((s) => s.isDefault)?.data)))[0];
  const defaultData = draft.scenes.find((s) => s.isDefault)?.data ?? null;

  return (
    <section className="island editor" aria-label="NDB 接口编辑器">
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
            <Pill tone="indigo" icon={false}>
              NDB {draft.mode}
            </Pill>
            <input
              className="input mono grow"
              aria-label="目标表名或函数名"
              value={draft.target}
              onChange={(e) => setDraft({ ...draft, target: e.target.value })}
            />
            <select className="select" aria-label="所属分组" value={draft.groupId} onChange={(e) => setDraft({ ...draft, groupId: e.target.value })}>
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
        <Notice tone="err">当前生效的是异常场景「{scene?.name}」，客户端将收到错误回包或断连，联调完成后记得切回正常回包。</Notice>
      )}
      <div className="row between">
        <div className="sub-tabs" role="tablist">
          {(
            [
              ["match", "匹配规则与裁剪设置"],
              ["table", "表结构与填数"],
              ["scenes", "多场景与条件规则（" + draft.scenes.length + "/" + draft.conditionRules.length + "）"],
            ] as [Tab, string][]
          ).map(([k, label]) => (
            <button key={k} role="tab" aria-selected={tab === k} className={"sub-tab" + (tab === k ? " active" : "")} onClick={() => setTab(k)}>
              {label}
            </button>
          ))}
        </div>
        <span className="pipeline-hint hide-sm">ncloud · 精确 SQL → 主键 → where → 参数 → 优先级</span>
      </div>
      {tab === "match" && <MatchTab draft={draft} onChange={setDraft} />}
      {tab === "table" && <TableTab draft={draft} onChange={setDraft} sceneId={sceneId} setSceneId={setSceneId} />}
      {tab === "scenes" && (
        <SceneRules
          endpoint={draft}
          protocol="NDB"
          templates={catalog.errorTemplates}
          onChange={setDraft}
          newData={defaultData}
          keyHint="例如：当 OpenAPI 第 1 个参数等于 600519.SH 时返回「-48 库不存在!」场景。"
        />
      )}
      {modal === "trial" && (
        <Modal title="在线试调（经 :3000 内部转发至 NDB 网关）" onClose={() => setModal(null)} wide>
          {dirty && <Notice tone="warn">有未保存的修改，试调使用的是已保存版本。</Notice>}
          <NdbTrialPanel initial={sampleSql(draft.mode, draft.target, firstTable?.fields.map((f) => f.name))} />
        </Modal>
      )}
      {modal === "record" && (
        <RecordNdbModal
          initial={sampleSql(draft.mode, draft.target, firstTable?.fields.map((f) => f.name))}
          onClose={() => setModal(null)}
          onDraft={(d) => {
            setDraft({
              ...draft,
              tableMode: d.tableMode,
              scenes: draft.scenes.map((s) =>
                s.type === "CUSTOM_DATA" && (s.id === sceneId || d.tableMode !== draft.tableMode) ? { ...s, data: d.data as never } : s,
              ),
            });
            setTab("table");
            notify("已录制真服回包并还原为人类可读表格，确认后保存");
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
          <p className="helper">删除后该查询会恢复透传真服。确定删除「{baseline.name}」吗？</p>
        </Modal>
      )}
    </section>
  );
}

export function RecordNdbModal({
  initial,
  onClose,
  onDraft,
}: {
  initial: string;
  onClose: () => void;
  onDraft: (d: Awaited<ReturnType<typeof api.record.ndb>>) => void;
}) {
  const { fail, config } = useStore();
  const [sql, setSql] = useState(initial);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      onDraft(await api.record.ndb(sql));
      onClose();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title="NDB 线上录制"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            取消
          </button>
          <button className="btn primary" onClick={run} disabled={busy || !sql.trim()}>
            <Icon name="record" size={14} />
            {busy ? "录制中" : "抓取并还原"}
          </button>
        </>
      }
    >
      <p className="helper">
        连接上游 <code className="mono">{config?.ndbUpstreamUrl}</code> 执行一次查询，把真实单表 / 多子表回包反向还原为人类可读表格初稿。
      </p>
      <Field label="SQL / OpenAPI 查询串">
        <textarea className="textarea mono" rows={3} value={sql} onChange={(e) => setSql(e.target.value)} />
      </Field>
    </Modal>
  );
}
