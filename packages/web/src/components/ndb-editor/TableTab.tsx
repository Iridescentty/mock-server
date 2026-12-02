import { useEffect, useState } from "react";
import type { HumanTable, NdbColumn, NdbEndpoint, ObjectValue } from "@mock-server/shared";
import { api } from "../../api/client.ts";
import { useStore, copyText } from "../../state/store.tsx";
import { compactJson } from "../../state/format.ts";
import { NDB_TYPES, adjustIssue, asJson, asNdbData, columnIssue, emptyTable, fromTables, parseNdbCell, renameKey, tablesOf } from "../../state/ndb.ts";
import { DataGrid } from "../common/DataGrid.tsx";
import { Icon } from "../common/Icon.tsx";
import { Field, Notice, Pill, Switch } from "../common/ui.tsx";

function renameColumn(t: HumanTable, from: string, to: string): HumanTable {
  return {
    ...t,
    fields: t.fields.map((f) => (f.name === from ? { ...f, name: to } : f)),
    rows: t.rows.map((r) => renameKey(r, from, to) as ObjectValue),
    flags: t.flags ? renameKey(t.flags, from, to) : undefined,
  };
}

export function TableTab({
  draft,
  onChange,
  sceneId,
  setSceneId,
}: {
  draft: NdbEndpoint;
  onChange: (e: NdbEndpoint) => void;
  sceneId: string;
  setSceneId: (id: string) => void;
}) {
  const { notify, fail } = useStore();
  const dataScenes = draft.scenes.filter((s) => s.type === "CUSTOM_DATA");
  const scene = dataScenes.find((s) => s.id === sceneId) ?? dataScenes.find((s) => s.isDefault) ?? dataScenes[0];
  const tables = tablesOf(draft.tableMode, asNdbData(scene?.data));
  const names = Object.keys(tables);
  const [current, setCurrent] = useState(names[0] ?? "");
  const name = names.includes(current) ? current : names[0];
  const table = tables[name] ?? emptyTable();
  const [newCol, setNewCol] = useState("");
  const [newType, setNewType] = useState("t");
  const [count, setCount] = useState(10);
  const [wire, setWire] = useState<{ text: string; error: string | null }>({ text: "", error: null });
  const [renaming, setRenaming] = useState<string | null>(null);

  const data = asNdbData(scene?.data);
  const dataKey = JSON.stringify([draft.tableMode, data]);
  useEffect(() => {
    if (!data) return;
    const timer = setTimeout(() => {
      api.ndb
        .previewWire(draft.tableMode, data)
        .then((r) => setWire({ text: compactJson(r), error: null }))
        .catch((e: Error) => setWire((w) => ({ text: w.text, error: e.message })));
    }, 250);
    return () => clearTimeout(timer);
  }, [dataKey]);

  if (!scene) return <Notice tone="warn">当前接口没有自定义数据场景。</Notice>;

  const writeTables = (next: Record<string, HumanTable>) =>
    onChange({
      ...draft,
      scenes: draft.scenes.map((s) => (s.id === scene.id ? { ...s, data: asJson(fromTables(draft.tableMode, next)) } : s)),
    });
  const setTable = (t: HumanTable) => writeTables({ ...tables, [name]: t });
  const setFields = (fields: NdbColumn[]) => setTable({ ...table, fields });

  const switchMode = (mode: "SINGLE" | "MULTI") => {
    if (mode === draft.tableMode) return;
    onChange({
      ...draft,
      tableMode: mode,
      scenes: draft.scenes.map((s) => {
        if (s.type !== "CUSTOM_DATA") return s;
        const t = tablesOf(draft.tableMode, asNdbData(s.data));
        const first = Object.values(t)[0] ?? emptyTable();
        return { ...s, data: asJson(mode === "MULTI" ? { tables: { Table1: first } } : first) };
      }),
    });
  };
  const addColumn = () => {
    const n = newCol.trim();
    if (!n) return;
    if (table.fields.some((f) => f.name === n)) return fail(Error("列 " + n + " 已存在"));
    setTable({
      ...table,
      fields: [...table.fields, { name: n, type: newType }],
      rows: table.rows.map((r) => ({ ...r, [n]: "" })),
    });
    setNewCol("");
  };
  const removeColumn = (n: string) =>
    setTable({
      ...table,
      fields: table.fields.filter((f) => f.name !== n),
      rows: table.rows.map((r) => {
        const { [n]: _drop, ...rest } = r;
        return rest;
      }),
    });
  const generate = async () => {
    try {
      const rows = await api.mockRows(table.fields, Math.min(500, Math.max(1, count)));
      setTable({ ...table, rows });
      notify("已按列类型生成 " + rows.length + " 行行情数据");
    } catch (e) {
      fail(e);
    }
  };
  const addSubTable = () => {
    let i = names.length + 1;
    while (tables["Table" + i]) i++;
    writeTables({ ...tables, ["Table" + i]: emptyTable() });
    setCurrent("Table" + i);
  };
  const issue = adjustIssue(table) ?? columnIssue(table.fields);

  return (
    <div className="stack">
      <div className="row">
        <Field label="表组织形态">
          <div className="sub-tabs" role="tablist">
            {(["SINGLE", "MULTI"] as const).map((m) => (
              <button key={m} role="tab" aria-selected={draft.tableMode === m} className={"sub-tab" + (draft.tableMode === m ? " active" : "")} onClick={() => switchMode(m)}>
                {m === "SINGLE" ? "单表" : "多子表"}
              </button>
            ))}
          </div>
        </Field>
        <Field label="编辑场景数据">
          <select className="select" value={scene.id} onChange={(e) => setSceneId(e.target.value)}>
            {dataScenes.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
                {s.id === draft.activeSceneId ? "（生效中）" : ""}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {draft.tableMode === "MULTI" && (
        <div className="row">
          {names.map((n) =>
            renaming === n ? (
              <input
                key={n}
                className="input mono"
                autoFocus
                aria-label="子表名"
                defaultValue={n}
                onBlur={(e) => {
                  const to = e.target.value.trim();
                  setRenaming(null);
                  if (to && to !== n && !tables[to]) {
                    writeTables(renameKey(tables, n, to));
                    setCurrent(to);
                  }
                }}
                onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
              />
            ) : (
              <button
                key={n}
                className={"sub-tab" + (n === name ? " active" : "")}
                onClick={() => setCurrent(n)}
                onDoubleClick={() => setRenaming(n)}
                title="双击重命名"
              >
                <span className="mono">{n}</span>
              </button>
            ),
          )}
          <button className="btn sm" onClick={addSubTable}>
            <Icon name="plus" size={14} />
            子表
          </button>
          {names.length > 1 && (
            <button
              className="btn sm danger"
              onClick={() => {
                const { [name]: _drop, ...rest } = tables;
                writeTables(rest);
              }}
            >
              <Icon name="trash" size={14} />
              删除 {name}
            </button>
          )}
        </div>
      )}
      <div className="dual-lens">
        <section className="pane" aria-label="人类可读二维表">
          <div className="row between">
            <h3 className="pane-title">人类可读二维表{draft.tableMode === "MULTI" ? " · " + name : ""}</h3>
            <Pill tone="indigo" icon={false}>
              {table.fields.length} 列 · {table.rows.length} 行
            </Pill>
          </div>
          <div className="table-wrap" style={{ maxHeight: 280 }}>
            <table className="grid" aria-label="列定义">
              <thead>
                <tr>
                  <th>列名</th>
                  <th>NDB 类型</th>
                  <th>主键</th>
                  <th>说明</th>
                  <th aria-label="操作" />
                </tr>
              </thead>
              <tbody>
                {table.fields.map((f, i) => (
                  <tr key={f.name}>
                    <td className="cell">
                      <input
                        aria-label="列名"
                        defaultValue={f.name}
                        onBlur={(e) => {
                          const to = e.target.value.trim();
                          if (to && to !== f.name && !table.fields.some((x) => x.name === to)) setTable(renameColumn(table, f.name, to));
                          else e.target.value = f.name;
                        }}
                      />
                    </td>
                    <td className="cell">
                      <select
                        aria-label={"类型 " + f.name}
                        value={f.type}
                        onChange={(e) => setFields(table.fields.map((x, j) => (j === i ? { ...x, type: e.target.value } : x)))}
                      >
                        {!NDB_TYPES.some((t) => t.code === f.type) && <option value={f.type}>{f.type}</option>}
                        {NDB_TYPES.map((t) => (
                          <option key={t.code} value={t.code}>
                            {t.label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={"主键 " + f.name}
                        checked={!!f.primaryKey}
                        onChange={(e) =>
                          setFields(table.fields.map((x, j) => (j === i ? { ...x, primaryKey: e.target.checked || undefined } : x)))
                        }
                      />
                    </td>
                    <td className="cell">
                      <input
                        aria-label="列说明"
                        value={f.description ?? ""}
                        onChange={(e) => setFields(table.fields.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))}
                      />
                    </td>
                    <td>
                      <button className="btn icon ghost sm" aria-label={"删除列 " + f.name} onClick={() => removeColumn(f.name)}>
                        <Icon name="trash" size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="toolbar">
            <input
              className="input mono"
              placeholder="新列名，如 PctChg"
              aria-label="新列名"
              value={newCol}
              onChange={(e) => setNewCol(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && addColumn()}
            />
            <select className="select" aria-label="新列类型" value={newType} onChange={(e) => setNewType(e.target.value)}>
              {NDB_TYPES.map((t) => (
                <option key={t.code} value={t.code}>
                  {t.label}
                </option>
              ))}
            </select>
            <button className="btn" onClick={addColumn} disabled={!newCol.trim()}>
              <Icon name="plus" size={14} />
              加列
            </button>
          </div>
          <div className="toolbar">
            <label className="small secondary" htmlFor="ndb-gen-count">
              行数
            </label>
            <input
              id="ndb-gen-count"
              className="input mono"
              type="number"
              min={1}
              max={500}
              style={{ maxWidth: 96, flex: "none" }}
              value={count}
              onChange={(e) => setCount(Number(e.target.value))}
            />
            <button className="btn primary" onClick={generate} disabled={!table.fields.length}>
              <Icon name="wand" size={14} />
              证券行情一键仿真造数
            </button>
          </div>
          <DataGrid
            label="NDB 数据表格"
            columns={table.fields.map((f) => ({ key: f.name, type: f.type, sub: f.description }))}
            rows={table.rows}
            onChange={(rows) => setTable({ ...table, rows })}
            parse={(col, text) => parseNdbCell(col.type, text)}
          />
          <div className="card sheet">
            <div className="row between">
              <Switch
                checked={!!table.adjust}
                onChange={(on) => setTable({ ...table, adjust: on ? [] : undefined })}
                label="附带 adjust / factor 复权因子表"
              />
              {table.adjust && (
                <button className="btn sm" onClick={() => setTable({ ...table, adjust: [...(table.adjust ?? []), { date: "", factor: 1 }] })}>
                  <Icon name="plus" size={14} />
                  因子行
                </button>
              )}
            </div>
            {table.adjust && (
              <DataGrid
                label="复权因子"
                columns={[
                  { key: "date", type: "dd" },
                  { key: "factor", type: "x6" },
                ]}
                rows={table.adjust as unknown as ObjectValue[]}
                onChange={(rows) => setTable({ ...table, adjust: rows as unknown as HumanTable["adjust"] })}
                parse={(col, text) => parseNdbCell(col.type, text)}
              />
            )}
          </div>
          {issue && <Notice tone="err">{issue}（保存会被拦截）</Notice>}
        </section>
        <section className="pane" aria-label="NDB 线缆透镜">
          <div className="row between">
            <h3 className="pane-title">实时 NDB 线缆透镜</h3>
            <button
              className="btn sm"
              onClick={async () => {
                await copyText(wire.text);
                notify("已复制线缆帧");
              }}
              disabled={!wire.text}
            >
              <Icon name="copy" size={14} />
              复制帧
            </button>
          </div>
          {wire.error && <Notice tone="err">编码失败：{wire.error}</Notice>}
          <pre className="code-block" aria-label="线缆帧预览" style={{ maxHeight: 640 }}>
            {wire.text || "等待编码…"}
          </pre>
          <p className="helper">人类可读值经服务端按 SDK 契约完成基准偏移、定点缩放与差分编码后的 rank:"row" 压缩帧。</p>
        </section>
      </div>
    </div>
  );
}
