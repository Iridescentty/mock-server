import { useState } from "react";
import type { Condition, Endpoint, EndpointScene, ErrorTemplate, Fault, Json, Rule } from "@mock-server/shared";
import { Icon } from "./Icon.tsx";
import { Field, Notice, Pill, Switch } from "./ui.tsx";
import { OPERATORS, SOURCES, createScene, moveItem, ndbFaultIssue, newRule, patchFault, regexIssue, removeScene } from "../../state/scenes.ts";
import { parseJsonText } from "../../state/format.ts";

const typeLabel: Record<EndpointScene["type"], string> = {
  CUSTOM_DATA: "[MOCK] 自定义数据",
  ERROR_REF: "[ERR] 引用错误模板",
  INLINE_ERROR: "[ERR] 内联错误",
};

function JsonField({ value, onChange, label }: { value: Json | undefined; onChange: (v: Json) => void; label: string }) {
  const [text, setText] = useState(() => JSON.stringify(value ?? null, null, 2));
  const [error, setError] = useState<string | null>(null);
  return (
    <Field label={label} wide>
      <textarea
        className="textarea mono"
        rows={5}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          const r = parseJsonText(e.target.value);
          setError(r.ok ? null : r.error);
          if (r.ok) onChange(r.value as Json);
        }}
      />
      {error && <span className="small" style={{ color: "var(--rose-fg)" }}>{error}</span>}
    </Field>
  );
}

export function FaultEditor({
  protocol,
  fault,
  onChange,
}: {
  protocol: "HTTP" | "NDB";
  fault: Fault;
  onChange: (f: Fault) => void;
}) {
  const set = (patch: Partial<Fault>) => onChange(patchFault(fault, patch));
  if (protocol === "HTTP")
    return (
      <div className="form-grid">
        <Field label="HTTP 状态码">
          <input
            className="input mono"
            type="number"
            value={fault.status ?? 200}
            onChange={(e) => set({ status: Number(e.target.value) })}
          />
        </Field>
        <Field label="动作">
          <select className="select" value={fault.action ?? "return"} onChange={(e) => set({ action: e.target.value as Fault["action"] })}>
            <option value="return">返回错误包</option>
            <option value="delay">延迟后返回</option>
            <option value="disconnect">主动断连</option>
          </select>
        </Field>
        <Field label="延迟（ms）">
          <input
            className="input mono"
            type="number"
            min={0}
            max={60000}
            value={fault.delayMs ?? 0}
            onChange={(e) => set({ delayMs: Number(e.target.value) })}
          />
        </Field>
        <JsonField label="响应体（支持 ${path} / ${method} / ${timestamp} 占位符）" value={fault.body} onChange={(body) => set({ body })} />
      </div>
    );
  const issue = ndbFaultIssue(fault);
  return (
    <div className="stack tight">
      <div className="form-grid">
        <Field label="动作">
          <select className="select" value={fault.action ?? "return"} onChange={(e) => set({ action: e.target.value as Fault["action"] })}>
            <option value="return">返回错误包</option>
            <option value="delay">延迟后返回</option>
            <option value="hang">静默挂起</option>
            <option value="disconnect">主动断连</option>
          </select>
        </Field>
        <Field label="msg_code（负整数）">
          <input
            className="input mono"
            type="number"
            value={fault.msg_code ?? ""}
            onChange={(e) => set({ msg_code: e.target.value === "" ? undefined : Number(e.target.value) })}
          />
        </Field>
        <Field label="msg 错误文案">
          <input className="input" value={fault.msg ?? ""} onChange={(e) => set({ msg: e.target.value })} />
        </Field>
        <Field label="延迟（ms）">
          <input
            className="input mono"
            type="number"
            min={0}
            max={60000}
            value={fault.delayMs ?? 0}
            onChange={(e) => set({ delayMs: Number(e.target.value) })}
          />
        </Field>
      </div>
      {issue ? <Notice tone="err">{issue}</Notice> : <p className="small muted">NDB 错误包仅下发 info.msg_code 与 msg，不携带 field / data。</p>}
    </div>
  );
}

export function SceneRules<E extends Endpoint>({
  endpoint,
  protocol,
  templates,
  onChange,
  newData,
  keyHint,
}: {
  endpoint: E;
  protocol: "HTTP" | "NDB";
  templates: ErrorTemplate[];
  onChange: (e: E) => void;
  newData: Json;
  keyHint: string;
}) {
  const own = templates.filter((t) => t.protocol === protocol);
  const setScene = (id: string, patch: Partial<EndpointScene>) =>
    onChange({ ...endpoint, scenes: endpoint.scenes.map((s) => (s.id === id ? { ...s, ...patch } : s)) });
  const add = (kind: EndpointScene["type"]) =>
    onChange({ ...endpoint, scenes: [...endpoint.scenes, createScene(kind, protocol, endpoint.scenes, templates, newData)] });
  const setRules = (conditionRules: Rule[]) => onChange({ ...endpoint, conditionRules });
  const setRule = (i: number, patch: Partial<Rule>) =>
    setRules(endpoint.conditionRules.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const setCond = (i: number, k: number, patch: Partial<Condition>) =>
    setRule(i, { conditions: endpoint.conditionRules[i].conditions.map((c, j) => (j === k ? { ...c, ...patch } : c)) });
  const regex = regexIssue(endpoint.conditionRules);

  return (
    <div className="stack">
      <div className="row between">
        <h3 className="section-title">多场景（{endpoint.scenes.length}）</h3>
        <div className="row">
          <button className="btn sm" onClick={() => add("CUSTOM_DATA")}>
            <Icon name="plus" size={14} />
            自定义数据
          </button>
          <button className="btn sm" onClick={() => add("ERROR_REF")} disabled={!own.length}>
            <Icon name="plus" size={14} />
            引用错误模板
          </button>
          <button className="btn sm" onClick={() => add("INLINE_ERROR")}>
            <Icon name="plus" size={14} />
            内联错误
          </button>
        </div>
      </div>
      {endpoint.scenes.map((s) => (
        <div key={s.id} className={"rule-card" + (s.id === endpoint.activeSceneId ? " selected" : "")}>
          <div className="row between">
            <div className="row">
              <Pill tone={s.type === "CUSTOM_DATA" ? "mock" : "err"}>{typeLabel[s.type]}</Pill>
              {s.isDefault && <Pill tone="indigo">默认正常场景</Pill>}
              {s.id === endpoint.activeSceneId && <Pill tone="ok">当前生效</Pill>}
            </div>
            <div className="row">
              {s.id !== endpoint.activeSceneId && (
                <button className="btn sm" onClick={() => onChange({ ...endpoint, activeSceneId: s.id })}>
                  设为生效
                </button>
              )}
              {!s.isDefault && (
                <button
                  className="btn sm danger"
                  aria-label={"删除场景 " + s.name}
                  onClick={() => onChange(removeScene(endpoint, s.id))}
                >
                  <Icon name="trash" size={14} />
                </button>
              )}
            </div>
          </div>
          <div className="form-grid">
            <Field label="场景名称">
              <input className="input" value={s.name} onChange={(e) => setScene(s.id, { name: e.target.value })} />
            </Field>
            <Field label="附加延迟（ms）">
              <input
                className="input mono"
                type="number"
                min={0}
                max={60000}
                value={s.delayMs ?? 0}
                onChange={(e) => setScene(s.id, { delayMs: Number(e.target.value) || undefined })}
              />
            </Field>
            {s.type === "ERROR_REF" && (
              <Field label="错误模板">
                <select
                  className="select"
                  value={s.errorTemplateId ?? ""}
                  onChange={(e) => setScene(s.id, { errorTemplateId: e.target.value })}
                >
                  {own.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                      {t.status ? " · " + t.status : ""}
                      {t.msg_code !== undefined ? " · " + t.msg_code : ""}
                    </option>
                  ))}
                </select>
              </Field>
            )}
          </div>
          {s.type === "INLINE_ERROR" && (
            <FaultEditor protocol={protocol} fault={s.inlineError ?? {}} onChange={(inlineError) => setScene(s.id, { inlineError })} />
          )}
          {s.type === "CUSTOM_DATA" && <p className="small muted">数据在「{protocol === "HTTP" ? "出参设计与填数" : "表结构与填数"}」页签中按场景编辑。</p>}
        </div>
      ))}

      <div className="row between">
        <h3 className="section-title">条件触发规则（自上而下首个命中生效）</h3>
        <button
          className="btn sm"
          disabled={endpoint.scenes.length < 2}
          onClick={() => setRules([...endpoint.conditionRules, newRule(endpoint, protocol)])}
        >
          <Icon name="plus" size={14} />
          添加规则
        </button>
      </div>
      {regex && <Notice tone="err">{regex}</Notice>}
      {!endpoint.conditionRules.length && <p className="helper">暂无规则。{keyHint}</p>}
      {endpoint.conditionRules.map((r, i) => (
        <div key={i} className="rule-card">
          <div className="row between">
            <div className="row">
              <Pill tone="mock" icon={false}>
                [COND] #{i + 1}
              </Pill>
              <Switch checked={r.enabled} onChange={(enabled) => setRule(i, { enabled })} label="启用" />
              <select
                className="select"
                aria-label="命中后返回场景"
                value={r.sceneId}
                onChange={(e) => setRule(i, { sceneId: e.target.value })}
              >
                {endpoint.scenes.map((s) => (
                  <option key={s.id} value={s.id}>
                    → {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="row">
              <button className="btn icon sm" aria-label="上移" onClick={() => setRules(moveItem(endpoint.conditionRules, i, -1))}>
                <Icon name="arrowUp" size={14} />
              </button>
              <button className="btn icon sm" aria-label="下移" onClick={() => setRules(moveItem(endpoint.conditionRules, i, 1))}>
                <Icon name="arrowDown" size={14} />
              </button>
              <button
                className="btn icon sm danger"
                aria-label="删除规则"
                onClick={() => setRules(endpoint.conditionRules.filter((_, j) => j !== i))}
              >
                <Icon name="trash" size={14} />
              </button>
            </div>
          </div>
          {r.conditions.map((c, k) => (
            <div key={k} className="cond-row">
              <select className="select" aria-label="来源" value={c.source} onChange={(e) => setCond(i, k, { source: e.target.value as Condition["source"] })}>
                {SOURCES[protocol].map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              <input
                className="input mono"
                aria-label="键名"
                placeholder={protocol === "HTTP" ? "参数/请求头名" : "参数下标"}
                value={c.key}
                onChange={(e) => setCond(i, k, { key: e.target.value })}
              />
              <select className="select" aria-label="运算符" value={c.operator} onChange={(e) => setCond(i, k, { operator: e.target.value as Condition["operator"] })}>
                {OPERATORS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
              <input
                className="input mono"
                aria-label="比较值"
                disabled={c.operator === "empty" || c.operator === "notEmpty"}
                value={c.value ?? ""}
                maxLength={c.operator === "regex" ? 256 : undefined}
                onChange={(e) => setCond(i, k, { value: e.target.value })}
              />
              <button
                className="btn icon sm ghost"
                aria-label="删除条件"
                disabled={r.conditions.length < 2}
                onClick={() => setRule(i, { conditions: r.conditions.filter((_, j) => j !== k) })}
              >
                <Icon name="x" size={14} />
              </button>
            </div>
          ))}
          <div>
            <button
              className="btn sm ghost"
              onClick={() =>
                setRule(i, { conditions: [...r.conditions, { ...r.conditions[r.conditions.length - 1], value: "" }] })
              }
            >
              <Icon name="plus" size={14} />
              追加条件（且）
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
