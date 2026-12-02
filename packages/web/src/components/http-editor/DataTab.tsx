import { useEffect, useMemo, useState } from "react";
import type { EndpointScene, EnvelopePreset, Field, HttpEndpoint, Json, ParseJsonResponse } from "@mock-server/shared";
import { detectEnvelope, wrap } from "@mock-server/shared";
import { api } from "../../api/client.ts";
import { useStore, copyText } from "../../state/store.tsx";
import { compactJson, parseJsonText } from "../../state/format.ts";
import {
  FIELD_TYPES,
  addField,
  alignCustomScenes,
  blankRow,
  defaultValue,
  editTargets,
  fieldAt,
  formatCell,
  getAt,
  isObject,
  normalizeRoot,
  parseCell,
  removeField,
  rowsOf,
  setAt,
  type FieldType,
} from "../../state/table.ts";
import { DataGrid } from "../common/DataGrid.tsx";
import { Icon } from "../common/Icon.tsx";
import { Field as FormField, Modal, Notice, Pill } from "../common/ui.tsx";

interface Conflict {
  value: Json;
  result: ParseJsonResponse;
  detected: EnvelopePreset;
}

export function DataTab({
  draft,
  onChange,
  sceneId,
  setSceneId,
}: {
  draft: HttpEndpoint;
  onChange: (e: HttpEndpoint) => void;
  sceneId: string;
  setSceneId: (id: string) => void;
}) {
  const { catalog, notify, fail } = useStore();
  const dataScenes = draft.scenes.filter((s) => s.type === "CUSTOM_DATA");
  const scene = dataScenes.find((s) => s.id === sceneId) ?? dataScenes.find((s) => s.isDefault) ?? dataScenes[0];
  const data = (scene?.data ?? {}) as Json;
  const schema = normalizeRoot(draft.schema, data);
  const envelope = catalog.envelopes.find((e) => e.id === draft.envelopeId) ?? catalog.envelopes[0];
  const targets = editTargets(schema);
  const [pathKey, setPathKey] = useState(() => {
    const list = targets.find((t) => t.field.type === "List<Object>");
    return (list ?? targets[0])?.path.join(".") ?? "";
  });
  const path = pathKey ? pathKey.split(".") : [];
  const node = fieldAt(schema, path) ?? schema;
  const value = getAt(data, path);
  const [newKey, setNewKey] = useState("");
  const [newType, setNewType] = useState<FieldType>("String");
  const [count, setCount] = useState(10);
  const [busy, setBusy] = useState(false);
  const [jsonText, setJsonText] = useState<string | null>(null);
  const [conflict, setConflict] = useState<Conflict | null>(null);

  useEffect(() => {
    if (!targets.some((t) => t.path.join(".") === pathKey)) setPathKey(targets[0]?.path.join(".") ?? "");
  }, [targets, pathKey]);

  const preview = useMemo(() => {
    if (!envelope) return { text: compactJson(data), error: null as string | null };
    try {
      return { text: compactJson(wrap(envelope, data, scene?.page ?? {}, schema)), error: null };
    } catch (e) {
      return { text: compactJson(data), error: (e as Error).message };
    }
  }, [envelope, data, scene?.page, schema]);

  const updateScene = (patch: Partial<EndpointScene>, nextSchema?: Field) =>
    onChange({
      ...draft,
      schema: nextSchema ?? schema,
      scenes: alignCustomScenes(draft.scenes, scene.id, patch, nextSchema),
    });
  const setValue = (next: Json, nextSchema?: Field) => updateScene({ data: setAt(data, path, next) }, nextSchema);

  if (!scene) return <Notice tone="warn">当前接口没有自定义数据场景。</Notice>;

  const addKey = () => {
    try {
      const r = addField(schema, data, path, newKey, newType);
      updateScene({ data: r.data }, r.schema);
      setNewKey("");
    } catch (e) {
      fail(e);
    }
  };
  const dropKey = (key: string) => {
    const r = removeField(schema, data, path, key);
    updateScene({ data: r.data }, r.schema);
  };
  const generate = async () => {
    setBusy(true);
    try {
      const rows = await api.mockRows(node.children ?? [], Math.min(500, Math.max(1, count)));
      setValue(rows);
      notify("已生成 " + rows.length + " 行金融自洽行情数据");
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  const convertRoot = (type: "Object" | "List<Object>") => {
    const children = schema.children ?? [];
    const nextData: Json = type === "List<Object>" ? [blankRow(children)] : blankRow(children);
    updateScene({ data: nextData }, { ...schema, type });
    setPathKey("");
  };

  const applyResult = (result: ParseJsonResponse, envelopeId: string) => {
    const nextSchema = normalizeRoot(result.schema, result.data);
    onChange({
      ...draft,
      envelopeId,
      schema: nextSchema,
      scenes: alignCustomScenes(
        draft.scenes,
        scene.id,
        { data: result.data, page: result.page ?? scene.page },
        nextSchema,
      ),
    });
    setJsonText(null);
    setPathKey("");
    if (result.outerChanged) notify("外层包壳字段与预设骨架不同，已按当前包壳预设回写", "warn");
    else notify("JSON 已同步到表格");
  };
  const applyJson = async () => {
    const parsed = parseJsonText(jsonText ?? "");
    if (!parsed.ok) return fail(Error(parsed.error));
    try {
      const result = await api.http.parseJson(parsed.value as Json, draft.envelopeId);
      if (result.conflict) {
        setConflict({ value: parsed.value as Json, result, detected: detectEnvelope(parsed.value as Json) });
        return;
      }
      applyResult(result, draft.envelopeId);
    } catch (e) {
      fail(e);
    }
  };
  const resolveWithDetected = async () => {
    if (!conflict) return;
    try {
      const result = await api.http.parseJson(conflict.value, conflict.detected.id);
      applyResult(result, conflict.detected.id);
    } catch (e) {
      fail(e);
    }
    setConflict(null);
  };
  const resolveKeep = () => {
    if (!conflict) return;
    applyResult({ ...conflict.result, outerChanged: false }, draft.envelopeId);
    setConflict(null);
  };

  const page = scene.page ?? {};
  const manualTotal = page.total !== undefined;

  return (
    <div className="stack">
      <div className="row">
        <FormField label="响应包壳">
          <select
            className="select"
            value={draft.envelopeId}
            onChange={(e) => onChange({ ...draft, envelopeId: e.target.value })}
          >
            {catalog.envelopes.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </select>
        </FormField>
        <FormField label="编辑场景数据">
          <select className="select" value={scene.id} onChange={(e) => setSceneId(e.target.value)}>
            {dataScenes.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
                {s.id === draft.activeSceneId ? "（生效中）" : ""}
              </option>
            ))}
          </select>
        </FormField>
        <FormField label="根节点">
          <select className="select" value={schema.type} onChange={(e) => convertRoot(e.target.value as "Object" | "List<Object>")}>
            <option value="Object">Object</option>
            <option value={"List<Object>"}>{"List<Object>"}</option>
          </select>
        </FormField>
        {envelope?.mode === "PAGED_CONTENT" && (
          <>
            <FormField label="pageNo">
              <input
                className="input mono"
                type="number"
                style={{ width: 96 }}
                value={page.pageNo ?? 1}
                onChange={(e) => updateScene({ page: { ...page, pageNo: Number(e.target.value) } })}
              />
            </FormField>
            <FormField label="pageSize">
              <input
                className="input mono"
                type="number"
                style={{ width: 96 }}
                value={page.pageSize ?? 20}
                onChange={(e) => updateScene({ page: { ...page, pageSize: Number(e.target.value) } })}
              />
            </FormField>
            <FormField label={manualTotal ? "total（手动固定）" : "total（随行数联动）"}>
              <div className="row" style={{ flexWrap: "nowrap" }}>
                <input
                  type="checkbox"
                  aria-label="手动固定总条数"
                  checked={manualTotal}
                  onChange={(e) =>
                    updateScene({
                      page: e.target.checked ? { ...page, total: rowsOf(data).length } : { ...page, total: undefined },
                    })
                  }
                />
                <input
                  className="input mono"
                  type="number"
                  style={{ width: 96 }}
                  disabled={!manualTotal}
                  value={manualTotal ? page.total : rowsOf(data).length}
                  onChange={(e) => updateScene({ page: { ...page, total: Number(e.target.value) } })}
                />
              </div>
            </FormField>
          </>
        )}
      </div>
      <div className="dual-lens">
        <section className="pane" aria-label="人类可读多维表格">
          <div className="row between">
            <h3 className="pane-title">人类可读多维表格</h3>
            <div className="row">
              {targets.length > 1 && (
                <select className="select" aria-label="编辑节点" value={pathKey} onChange={(e) => setPathKey(e.target.value)}>
                  {targets.map((t) => (
                    <option key={t.path.join(".")} value={t.path.join(".")}>
                      {(t.path.join(".") || "根节点") + " · " + t.field.type}
                    </option>
                  ))}
                </select>
              )}
              <Pill tone="indigo" icon={false}>
                {node.type === "List<Object>" ? rowsOf(value).length + " 行" : (node.children?.length ?? 0) + " 个字段"}
              </Pill>
            </div>
          </div>
          <div className="toolbar">
            <input
              className="input mono"
              placeholder="输入字段名如 turnoverRate 回车秒建"
              aria-label="新字段名"
              value={newKey}
              onChange={(e) => setNewKey(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && newKey.trim() && addKey()}
            />
            <select className="select" aria-label="新字段类型" value={newType} onChange={(e) => setNewType(e.target.value as FieldType)}>
              {FIELD_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <button className="btn" onClick={addKey} disabled={!newKey.trim()}>
              <Icon name="plus" size={14} />
              秒建
            </button>
          </div>
          {node.type === "List<Object>" && (
            <div className="toolbar">
              <label className="small secondary" htmlFor="gen-count">
                行数
              </label>
              <input
                id="gen-count"
                className="input mono"
                type="number"
                min={1}
                max={500}
                style={{ maxWidth: 96, flex: "none" }}
                value={count}
                onChange={(e) => setCount(Number(e.target.value))}
              />
              <button className="btn primary" onClick={generate} disabled={busy || !(node.children?.length)}>
                <Icon name="wand" size={14} />
                证券行情一键仿真造数
              </button>
            </div>
          )}
          {node.type === "List<Object>" ? (
            <DataGrid
              label="出参数据表格"
              columns={(node.children ?? []).map((c) => ({ key: c.key, type: c.type, sub: c.description }))}
              rows={rowsOf(value)}
              onChange={(rows) => setValue(rows)}
              parse={(col, text) => parseCell(col.type as FieldType, text)}
              onRemoveColumn={dropKey}
            />
          ) : (
            <ObjectGrid node={node} value={value} onChange={setValue} onRemove={dropKey} onOpen={(k) => setPathKey([...path, k].join("."))} />
          )}
        </section>
        <section className="pane" aria-label="实时 JSON 线缆透镜">
          <div className="row between">
            <h3 className="pane-title">实时 JSON 透镜</h3>
            <div className="row">
              {jsonText !== null ? (
                <>
                  <button className="btn sm" onClick={() => setJsonText(null)}>
                    放弃
                  </button>
                  <button className="btn sm primary" onClick={applyJson}>
                    <Icon name="refresh" size={14} />
                    同步到表格
                  </button>
                </>
              ) : (
                <button
                  className="btn sm"
                  onClick={async () => {
                    await copyText(preview.text);
                    notify("已复制完整响应报文");
                  }}
                >
                  <Icon name="copy" size={14} />
                  复制报文
                </button>
              )}
            </div>
          </div>
          {preview.error && <Notice tone="err">当前包壳无法包装：{preview.error}</Notice>}
          <textarea
            className="code-block"
            aria-label="响应 JSON"
            spellCheck={false}
            value={jsonText ?? preview.text}
            onChange={(e) => setJsonText(e.target.value)}
          />
          <p className="helper">
            表格改动毫秒级重排报文；也可直接粘贴线上完整响应 JSON，点击「同步到表格」按当前包壳反解析出字段树与数据。
          </p>
        </section>
      </div>
      {conflict && (
        <Modal
          title="包壳冲突：粘贴内容与当前包壳不匹配"
          onClose={() => setConflict(null)}
          footer={
            <>
              <button className="btn" onClick={resolveKeep}>
                保留「{envelope?.name}」，整段作为业务数据
              </button>
              <button className="btn primary" onClick={resolveWithDetected}>
                切换为「{conflict.detected.name}」并剥壳
              </button>
            </>
          }
        >
          <p className="helper">
            当前包壳要求在 <code className="mono">{envelope?.mountPath || "（根）"}</code> 挂载业务数据，但粘贴的 JSON 外层结构不符合。
            检测到它更像「{conflict.detected.name}」。请二选一：
          </p>
          <pre className="code-block" style={{ maxHeight: 200 }}>
            {compactJson(conflict.value).slice(0, 1200)}
          </pre>
        </Modal>
      )}
    </div>
  );
}

function ObjectGrid({
  node,
  value,
  onChange,
  onRemove,
  onOpen,
}: {
  node: Field;
  value: Json | undefined;
  onChange: (v: Json) => void;
  onRemove: (key: string) => void;
  onOpen: (key: string) => void;
}) {
  const obj = isObject(value) ? value : {};
  const children = node.children ?? [];
  if (!children.length)
    return <p className="helper">还没有字段。在上方输入字段名并选择类型即可秒建，或在右侧粘贴 JSON 一键反解析。</p>;
  return (
    <div className="table-wrap">
      <table className="grid" aria-label="对象字段">
        <thead>
          <tr>
            <th>字段</th>
            <th>类型</th>
            <th>值</th>
            <th aria-label="操作" />
          </tr>
        </thead>
        <tbody>
          {children.map((c) => {
            const complex = c.type === "List<Object>" || c.type === "Object";
            return (
              <tr key={c.key}>
                <td className="mono">{c.key}</td>
                <td>
                  <span className="type-chip">{c.type}</span>
                </td>
                {complex ? (
                  <td>
                    <button className="btn sm" onClick={() => onOpen(c.key)}>
                      <Icon name="grid" size={14} />
                      {c.type === "List<Object>" ? "编辑表格（" + rowsOf(obj[c.key]).length + " 行）" : "展开对象"}
                    </button>
                  </td>
                ) : (
                  <td className="cell">
                    <input
                      aria-label={c.key + " 值"}
                      value={formatCell(obj[c.key] ?? defaultValue(c.type))}
                      onChange={(e) => onChange({ ...obj, [c.key]: parseCell(c.type, e.target.value) })}
                    />
                  </td>
                )}
                <td>
                  <button className="btn icon ghost sm" aria-label={"删除字段 " + c.key} onClick={() => onRemove(c.key)}>
                    <Icon name="trash" size={14} />
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
