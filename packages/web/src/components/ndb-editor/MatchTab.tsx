import type { Condition, NdbEndpoint } from "@mock-server/shared";
import { splitList } from "../../state/ndb.ts";
import { OPERATORS, conditionRegexIssue } from "../../state/scenes.ts";
import { Icon } from "../common/Icon.tsx";
import { Field, Notice, Switch } from "../common/ui.tsx";

export function MatchTab({ draft, onChange }: { draft: NdbEndpoint; onChange: (e: NdbEndpoint) => void }) {
  const f = draft.features ?? {};
  const setFeatures = (patch: Partial<NdbEndpoint["features"]>) => onChange({ ...draft, features: { ...f, ...patch } });
  const params = f.params ?? [];
  const setParam = (i: number, patch: Partial<Condition>) =>
    setFeatures({ params: params.map((p, j) => (j === i ? { ...p, ...patch } : p)) });
  const optionalNumber = (v: string) => (v === "" ? undefined : Number(v));
  return (
    <div className="stack">
      <div className="form-grid">
        <Field label="匹配模式">
          <select className="select" value={draft.mode} onChange={(e) => onChange({ ...draft, mode: e.target.value as NdbEndpoint["mode"] })}>
            <option value="SQL">SQL 表查询（select … from md.quote）</option>
            <option value="OPENAPI">OpenAPI 函数调用</option>
          </select>
        </Field>
        <Field label={draft.mode === "SQL" ? "目标表名（如 md.quote/day）" : "函数名（如 getMarketSentimentInSemiFloatLayer）"}>
          <input className="input mono" value={draft.target} onChange={(e) => onChange({ ...draft, target: e.target.value })} />
        </Field>
        <Field label="匹配优先级（大者优先）">
          <input
            className="input mono"
            type="number"
            value={draft.priority}
            onChange={(e) => onChange({ ...draft, priority: Number(e.target.value) })}
          />
        </Field>
        <Field label="说明">
          <input className="input" value={draft.description ?? ""} onChange={(e) => onChange({ ...draft, description: e.target.value })} />
        </Field>
      </div>
      <h3 className="section-title">细分特征（全部满足才命中，越具体越优先）</h3>
      <div className="form-grid">
        <Field label="主键集合 targetKeys（逗号分隔）">
          <input
            className="input mono"
            placeholder="600519.SH, 000001.SZ"
            value={(f.targetKeys ?? []).join(", ")}
            onChange={(e) => setFeatures({ targetKeys: splitList(e.target.value) })}
          />
        </Field>
        <Field label="where 子句包含">
          <input className="input mono" value={f.whereContains ?? ""} onChange={(e) => setFeatures({ whereContains: e.target.value || undefined })} />
        </Field>
        <Field label="精确 SQL（空白归一后全等）" wide>
          <textarea
            className="textarea mono"
            rows={2}
            value={f.exactSql ?? ""}
            onChange={(e) => setFeatures({ exactSql: e.target.value || undefined })}
          />
        </Field>
      </div>
      {draft.mode === "OPENAPI" && (
        <div className="stack tight">
          <div className="row between">
            <span className="small secondary">OpenAPI 参数条件（参数下标从 1 开始）</span>
            <button
              className="btn sm"
              onClick={() => setFeatures({ params: [...params, { source: "param", key: "1", operator: "eq", value: "" }] })}
            >
              <Icon name="plus" size={14} />
              添加参数条件
            </button>
          </div>
          {conditionRegexIssue(params) && <Notice tone="err">{conditionRegexIssue(params)}</Notice>}
          {params.map((p, i) => (
            <div className="cond-row" key={i}>
              <span className="mono small">param</span>
              <input className="input mono" aria-label="参数下标" value={p.key} onChange={(e) => setParam(i, { key: e.target.value })} />
              <select className="select" aria-label="运算符" value={p.operator} onChange={(e) => setParam(i, { operator: e.target.value as Condition["operator"] })}>
                {OPERATORS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
              <input className="input mono" aria-label="比较值" value={p.value ?? ""} onChange={(e) => setParam(i, { value: e.target.value })} />
              <button className="btn icon sm ghost" aria-label="删除参数条件" onClick={() => setFeatures({ params: params.filter((_, j) => j !== i) })}>
                <Icon name="x" size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
      <h3 className="section-title">裁剪设置</h3>
      <div className="form-grid">
        <Field label="代码过滤参数下标（OpenAPI，可选）">
          <input
            className="input mono"
            type="number"
            value={draft.codeParam ?? ""}
            onChange={(e) => onChange({ ...draft, codeParam: optionalNumber(e.target.value) })}
          />
        </Field>
        <Field label="列裁剪参数下标（OpenAPI，可选）">
          <input
            className="input mono"
            type="number"
            value={draft.fieldsParam ?? ""}
            onChange={(e) => onChange({ ...draft, fieldsParam: optionalNumber(e.target.value) })}
          />
        </Field>
      </div>
      <Switch checked={draft.returnAll} onChange={(returnAll) => onChange({ ...draft, returnAll })} label="原样返回整表（跳过按代码过滤、limit 截取与列裁剪）" />
      <Notice>
        单表查询会按请求列裁剪：未定义的列补空文本列并在抓包台标记告警；支持 1-based 正向与 -1 尾部 limit 截取。
      </Notice>
    </div>
  );
}
