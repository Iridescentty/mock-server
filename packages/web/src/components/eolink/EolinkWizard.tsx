import { useEffect, useState } from "react";
import type { EolinkImportResult, EolinkPreviewItem, EolinkRequest, ObjectValue } from "@mock-server/shared";
import { routeKey } from "@mock-server/shared";
import { api } from "../../api/client.ts";
import { useStore } from "../../state/store.tsx";
import { parseJsonText } from "../../state/format.ts";
import { Icon } from "../common/Icon.tsx";
import { Field, Notice, Pill } from "../common/ui.tsx";

type Source = "remote" | "upload";
type Strategy = NonNullable<EolinkRequest["mergeStrategy"]>;

export function EolinkWizard() {
  const { config, catalog, reload, notify, fail } = useStore();
  const [step, setStep] = useState(1);
  const [source, setSource] = useState<Source>("remote");
  const [projectId, setProjectId] = useState(config?.eolinkProjects[0]?.id ?? "");
  const [branchName, setBranchName] = useState("");
  const [keyword, setKeyword] = useState("");
  const [tag, setTag] = useState("");
  const [jsonText, setJsonText] = useState("");
  const [items, setItems] = useState<EolinkPreviewItem[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [strategy, setStrategy] = useState<Strategy>("merge");
  const [results, setResults] = useState<EolinkImportResult[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!projectId && config?.eolinkProjects[0]) setProjectId(config.eolinkProjects[0].id);
  }, [config, projectId]);
  const request = (): EolinkRequest | null => {
    const base: EolinkRequest = { branchName: branchName || undefined, keyword: keyword || undefined, tag: tag || undefined };
    if (source === "upload") {
      const parsed = parseJsonText(jsonText);
      if (!parsed.ok) {
        setError(parsed.error);
        return null;
      }
      return { ...base, openapiJson: parsed.value as ObjectValue };
    }
    if (!projectId) {
      setError("请选择或填写 Eolink 项目 ID");
      return null;
    }
    return { ...base, projectId };
  };
  const key = (i: EolinkPreviewItem) => routeKey(i.method, i.path);

  const preview = async () => {
    setError(null);
    const req = request();
    if (!req) return;
    setBusy(true);
    try {
      const list = await api.eolink.preview(req);
      setItems(list);
      setPicked(new Set(list.map(key)));
      setStep(2);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const runImport = async () => {
    const req = request();
    if (!req) return;
    setBusy(true);
    try {
      const r = await api.eolink.import({ ...req, selected: [...picked], mergeStrategy: strategy });
      setResults(r);
      await reload();
      setStep(3);
      notify("Eolink 导入完成：" + r.length + " 个接口");
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setJsonText(await file.text());
  };

  return (
    <section className="island view" aria-label="Eolink 增量导入向导">
      <div className="row between">
        <h1 className="view-title">Eolink 增量导入</h1>
        <div className="steps" aria-label="导入步骤">
          {["选择来源", "预览勾选", "导入结果"].map((s, i) => (
            <span key={s} className={"step" + (step >= i + 1 ? " on" : "")}>
              <span className="n">{i + 1}</span>
              {s}
            </span>
          ))}
        </div>
      </div>
      {step === 1 && (
        <div className="stack">
          <div className="sub-tabs" role="tablist">
            <button role="tab" aria-selected={source === "remote"} className={"sub-tab" + (source === "remote" ? " active" : "")} onClick={() => setSource("remote")}>
              公司 Eolink（apikit-mcp）
            </button>
            <button role="tab" aria-selected={source === "upload"} className={"sub-tab" + (source === "upload" ? " active" : "")} onClick={() => setSource("upload")}>
              直传 OpenAPI 3.0 JSON
            </button>
          </div>
          {source === "remote" ? (
            <div className="form-grid">
              <Field label="项目">
                <select className="select" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                  {(config?.eolinkProjects ?? []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}（{p.id}）
                    </option>
                  ))}
                  {!config?.eolinkProjects.some((p) => p.id === projectId) && projectId && <option value={projectId}>{projectId}</option>}
                </select>
              </Field>
              <Field label="或手动填写项目 ID">
                <input className="input mono" value={projectId} onChange={(e) => setProjectId(e.target.value)} />
              </Field>
              <Field label="分支">
                <input className="input mono" placeholder="默认主分支" value={branchName} onChange={(e) => setBranchName(e.target.value)} />
              </Field>
              <Field label="关键词">
                <input className="input" value={keyword} onChange={(e) => setKeyword(e.target.value)} />
              </Field>
              <Field label="Tag">
                <input className="input" value={tag} onChange={(e) => setTag(e.target.value)} />
              </Field>
              <Field label="服务地址">
                <input className="input mono" value={config?.eolinkUrl ?? ""} readOnly aria-readonly="true" />
              </Field>
            </div>
          ) : (
            <div className="stack tight">
              <div className="row">
                <label className="btn">
                  <Icon name="file" size={14} />
                  选择 .json 文件
                  <input type="file" accept=".json,application/json" className="sr-only" onChange={(e) => onFile(e.target.files?.[0])} />
                </label>
                <span className="small muted">或直接粘贴到下方；深层与循环 $ref 会被安全截断</span>
              </div>
              <textarea
                className="textarea mono"
                rows={10}
                aria-label="OpenAPI JSON"
                placeholder='{"openapi":"3.0.0","paths":{...}}'
                value={jsonText}
                onChange={(e) => setJsonText(e.target.value)}
              />
              <div className="form-grid">
                <Field label="关键词（可选）">
                  <input className="input" value={keyword} onChange={(e) => setKeyword(e.target.value)} />
                </Field>
                <Field label="Tag（可选）">
                  <input className="input" value={tag} onChange={(e) => setTag(e.target.value)} />
                </Field>
              </div>
            </div>
          )}
          {error && <Notice tone="err">{error}</Notice>}
          <div className="row end">
            <button className="btn primary" onClick={preview} disabled={busy}>
              <Icon name="search" size={14} />
              {busy ? "检索中" : "检索并预览"}
            </button>
          </div>
        </div>
      )}
      {step === 2 && (
        <div className="stack">
          <div className="row between">
            <span className="helper">
              共 {items.length} 个接口，已勾选 {picked.size} 个；{items.filter((i) => i.exists).length} 个与本地同路由。
            </span>
            <div className="row">
              <button className="btn sm" onClick={() => setPicked(new Set(items.map(key)))}>
                全选
              </button>
              <button className="btn sm" onClick={() => setPicked(new Set())}>
                清空
              </button>
            </div>
          </div>
          <div className="table-wrap">
            <table className="grid" aria-label="待导入接口">
              <thead>
                <tr>
                  <th aria-label="勾选" />
                  <th>方法</th>
                  <th>路径</th>
                  <th>名称</th>
                  <th>包壳</th>
                  <th>入参</th>
                  <th>状态</th>
                </tr>
              </thead>
              <tbody>
                {items.map((i) => {
                  const k = key(i);
                  return (
                    <tr key={k}>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={"导入 " + i.path}
                          checked={picked.has(k)}
                          onChange={(e) => {
                            const next = new Set(picked);
                            if (e.target.checked) next.add(k);
                            else next.delete(k);
                            setPicked(next);
                          }}
                        />
                      </td>
                      <td className="mono">{i.method}</td>
                      <td className="mono">{i.path}</td>
                      <td>{i.name}</td>
                      <td className="mono small">{i.envelopeId}</td>
                      <td className="mono">{i.params.length}</td>
                      <td>{i.exists ? <Pill tone="mock">已存在</Pill> : <Pill tone="ok">新增</Pill>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <fieldset className="card" style={{ margin: 0 }}>
            <legend className="small secondary" style={{ padding: "0 4px" }}>
              同路由冲突处理
            </legend>
            {(
              [
                ["merge", "保留已有 Mock 数据增量导入（推荐）：新增字段补默认值，保留本地测试行、自定义场景与条件规则"],
                ["skip", "跳过已存在接口，只导入新增"],
                ["overwrite", "以 Eolink 定义覆盖本地（会重置本地数据）"],
              ] as [Strategy, string][]
            ).map(([v, label]) => (
              <label key={v} className="row" style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
                <input type="radio" name="strategy" checked={strategy === v} onChange={() => setStrategy(v)} />
                <span className="text-14">{label}</span>
              </label>
            ))}
          </fieldset>
          <div className="row between">
            <button className="btn" onClick={() => setStep(1)}>
              上一步
            </button>
            <button className="btn primary" onClick={runImport} disabled={busy || !picked.size}>
              <Icon name="download" size={14} />
              {busy ? "导入中" : "导入 " + picked.size + " 个接口"}
            </button>
          </div>
        </div>
      )}
      {step === 3 && (
        <div className="stack">
          <div className="table-wrap">
            <table className="grid" aria-label="导入结果">
              <thead>
                <tr>
                  <th>接口</th>
                  <th>处理</th>
                  <th>重置字段</th>
                </tr>
              </thead>
              <tbody>
                {results.map((r) => {
                  const ep = catalog.httpEndpoints.find((x) => x.id === r.id);
                  return (
                    <tr key={r.id}>
                      <td className="mono">{ep ? ep.method + " " + ep.path + " · " + ep.name : r.id}</td>
                      <td>
                        <Pill tone={r.action === "skip" ? "indigo" : r.action === "overwrite" ? "err" : "ok"}>{r.action}</Pill>
                      </td>
                      <td className="small">{(r.resets ?? []).join("、") || "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="row end">
            <button className="btn" onClick={() => (setStep(1), setItems([]), setResults([]))}>
              再导入一批
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
