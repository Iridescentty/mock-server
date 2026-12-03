import type { HttpEndpoint, Param } from "@mock-server/shared";
import { Icon } from "../common/Icon.tsx";
import { Notice, Switch } from "../common/ui.tsx";

const PARAM_TYPES = ["string", "number", "boolean", "object", "array"];

export function ParamsTab({ draft, onChange }: { draft: HttpEndpoint; onChange: (e: HttpEndpoint) => void }) {
  const setParams = (params: Param[]) => onChange({ ...draft, params });
  const setParam = (i: number, patch: Partial<Param>) =>
    setParams(draft.params.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const required = draft.params.filter((p) => p.required).length;
  return (
    <div className="stack">
      <div className="row between">
        <Switch
          checked={draft.validateRequired}
          onChange={(validateRequired) => onChange({ ...draft, validateRequired })}
          label="开启必填入参校验（缺参返回 quote4j 格式 400）"
        />
        <button
          className="btn sm"
          onClick={() =>
            setParams([...draft.params, { name: "", source: draft.method === "GET" ? "query" : "body", type: "string", required: false }])
          }
        >
          <Icon name="plus" size={14} />
          添加入参
        </button>
      </div>
      {draft.validateRequired && required > 0 && (
        <Notice>
          {required} 个必填参数：数字 0、false、空数组与空对象视为合法值；缺失、null 或空字符串会被拦截。
        </Notice>
      )}
      <div className="table-wrap">
        <table className="grid" aria-label="入参定义">
          <thead>
            <tr>
              <th>参数名</th>
              <th>位置</th>
              <th>类型</th>
              <th>必填</th>
              <th>说明</th>
              <th>示例值</th>
              <th aria-label="操作" />
            </tr>
          </thead>
          <tbody>
            {draft.params.map((p, i) => (
              <tr key={i}>
                <td className="cell">
                  <input aria-label="参数名" value={p.name} onChange={(e) => setParam(i, { name: e.target.value })} />
                </td>
                <td className="cell">
                  <select aria-label="参数位置" value={p.source} onChange={(e) => setParam(i, { source: e.target.value as Param["source"] })}>
                    {["query", "header", "path", "body"].map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </td>
                <td className="cell">
                  <select aria-label="参数类型" value={p.type} onChange={(e) => setParam(i, { type: e.target.value })}>
                    {PARAM_TYPES.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </td>
                <td>
                  <input
                    type="checkbox"
                    aria-label={"必填 " + p.name}
                    checked={p.required}
                    onChange={(e) => setParam(i, { required: e.target.checked })}
                  />
                </td>
                <td className="cell">
                  <input aria-label="说明" value={p.description ?? ""} onChange={(e) => setParam(i, { description: e.target.value })} />
                </td>
                <td className="cell">
                  <input
                    aria-label="示例值"
                    value={p.example === undefined ? "" : typeof p.example === "string" ? p.example : JSON.stringify(p.example)}
                    onChange={(e) => setParam(i, { example: e.target.value })}
                  />
                </td>
                <td>
                  <button className="btn icon ghost sm" aria-label="删除入参" onClick={() => setParams(draft.params.filter((_, j) => j !== i))}>
                    <Icon name="trash" size={14} />
                  </button>
                </td>
              </tr>
            ))}
            {!draft.params.length && (
              <tr>
                <td colSpan={7} className="muted">
                  暂无入参定义
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
