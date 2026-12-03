import type { ClipboardEvent } from "react";
import type { Json, ObjectValue } from "@mock-server/shared";
import { Icon } from "./Icon.tsx";
import { formatCell, parseClipboard, pasteMatrix, priceTone } from "../../state/table.ts";

export interface GridColumn {
  key: string;
  type: string;
  sub?: string;
}

export function DataGrid({
  columns,
  rows,
  onChange,
  parse,
  onRemoveColumn,
  label,
}: {
  columns: GridColumn[];
  rows: ObjectValue[];
  onChange: (rows: ObjectValue[]) => void;
  parse: (col: GridColumn, text: string) => Json;
  onRemoveColumn?: (key: string) => void;
  label: string;
}) {
  const setCell = (r: number, col: GridColumn, text: string) => {
    const next = rows.slice();
    next[r] = { ...next[r], [col.key]: parse(col, text) };
    onChange(next);
  };
  const onPaste = (e: ClipboardEvent<HTMLInputElement>, r: number, c: number) => {
    const matrix = parseClipboard(e.clipboardData.getData("text/plain"));
    if (matrix.length <= 1 && (matrix[0]?.length ?? 0) <= 1) return;
    e.preventDefault();
    onChange(pasteMatrix(rows, columns, r, c, matrix, parse));
  };
  const addRow = () => onChange([...rows, Object.fromEntries(columns.map((c) => [c.key, parse(c, "")]))]);
  const removeRow = (i: number) => onChange(rows.filter((_, j) => j !== i));

  if (!columns.length)
    return <p className="helper">还没有字段。在上方输入字段名并选择类型即可秒建列，或在右侧粘贴 JSON 一键反解析。</p>;

  return (
    <>
      <div className="table-wrap">
        <table className="grid" aria-label={label}>
          <thead>
            <tr>
              <th className="rownum">
                #<span className="col-sub">行号</span>
              </th>
              {columns.map((c) => (
                <th key={c.key}>
                  <span className="row" style={{ gap: 4, flexWrap: "nowrap" }}>
                    <span className="mono">{c.key}</span>
                    <span className="type-chip">{c.type}</span>
                    {onRemoveColumn && (
                      <button
                        className="btn icon ghost sm"
                        aria-label={"删除字段 " + c.key}
                        title="删除字段"
                        onClick={() => onRemoveColumn(c.key)}
                      >
                        <Icon name="x" size={12} />
                      </button>
                    )}
                  </span>
                  {c.sub && <span className="col-sub">{c.sub}</span>}
                </th>
              ))}
              <th aria-label="操作" />
            </tr>
          </thead>
          <tbody>
            {rows.map((row, r) => (
              <tr key={r}>
                <td className="rownum">{r + 1}</td>
                {columns.map((c, ci) => {
                  const v = row[c.key];
                  const tone = priceTone(v);
                  return (
                    <td key={c.key} className="cell">
                      <input
                        className={tone ? "val-" + tone : undefined}
                        value={formatCell(v)}
                        aria-label={c.key + " 第 " + (r + 1) + " 行"}
                        onChange={(e) => setCell(r, c, e.target.value)}
                        onPaste={(e) => onPaste(e, r, ci)}
                      />
                    </td>
                  );
                })}
                <td>
                  <button className="btn icon ghost sm" aria-label={"删除第 " + (r + 1) + " 行"} onClick={() => removeRow(r)}>
                    <Icon name="trash" size={14} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="row between">
        <button className="btn sm" onClick={addRow}>
          <Icon name="plus" size={14} />
          添加一行
        </button>
        <span className="small muted">共 {rows.length} 行 · 支持从 Excel 复制多行多列后在任意单元格粘贴</span>
      </div>
    </>
  );
}
