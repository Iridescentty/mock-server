import { useState } from "react";
import type { HttpTrial, Json } from "@mock-server/shared";
import { api } from "../../api/client.ts";
import { compactJson, parseJsonText } from "../../state/format.ts";
import { Icon } from "./Icon.tsx";
import { Field, Notice, Pill } from "./ui.tsx";

export function HttpTrialPanel({ initial }: { initial: HttpTrial }) {
  const [method, setMethod] = useState(initial.method ?? "GET");
  const [path, setPath] = useState(initial.path);
  const [headers, setHeaders] = useState("{}");
  const [body, setBody] = useState(initial.body === undefined ? "" : JSON.stringify(initial.body, null, 2));
  const [result, setResult] = useState<{ status: number; body: Json; ms: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setError(null);
    const h = parseJsonText(headers || "{}");
    if (!h.ok) return setError("请求头 " + h.error);
    let parsedBody: Json | undefined;
    if (body.trim()) {
      const b = parseJsonText(body);
      parsedBody = b.ok ? (b.value as Json) : body;
    }
    setBusy(true);
    const t0 = performance.now();
    try {
      const r = await api.debug.http({ method, path, headers: h.value as Record<string, string>, body: parsedBody });
      setResult({ status: r.status, body: r.body, ms: Math.round(performance.now() - t0) });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="stack">
      <div className="row">
        <select className="select" aria-label="请求方法" value={method} onChange={(e) => setMethod(e.target.value)}>
          {["GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
        <input className="input mono grow" aria-label="请求路径" value={path} onChange={(e) => setPath(e.target.value)} />
        <button className="btn primary" onClick={run} disabled={busy}>
          <Icon name="play" size={14} />
          {busy ? "发送中" : "发送"}
        </button>
      </div>
      <div className="form-grid">
        <Field label="请求头 JSON">
          <textarea className="textarea mono" rows={3} value={headers} onChange={(e) => setHeaders(e.target.value)} />
        </Field>
        <Field label="请求体 JSON">
          <textarea className="textarea mono" rows={3} value={body} onChange={(e) => setBody(e.target.value)} />
        </Field>
      </div>
      {error && <Notice tone="err">{error}</Notice>}
      {result && (
        <div className="stack tight">
          <div className="row">
            <Pill tone={result.status >= 400 ? "err" : "ok"}>HTTP {result.status}</Pill>
            <span className="small muted mono">{result.ms} ms · 经 :3000 内部转发至 HTTP 网关</span>
          </div>
          <pre className="code-block">{compactJson(result.body)}</pre>
        </div>
      )}
    </div>
  );
}

export function NdbTrialPanel({ initial }: { initial: string }) {
  const [sql, setSql] = useState(initial);
  const [result, setResult] = useState<{ table: unknown; ms: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setError(null);
    setBusy(true);
    const t0 = performance.now();
    try {
      const r = await api.debug.ndb(sql);
      setResult({ table: r.table, ms: Math.round(performance.now() - t0) });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="stack">
      <Field label="SQL / OpenAPI 查询串">
        <textarea className="textarea mono" rows={3} value={sql} onChange={(e) => setSql(e.target.value)} />
      </Field>
      <div className="row end">
        <button className="btn primary" onClick={run} disabled={busy || !sql.trim()}>
          <Icon name="play" size={14} />
          {busy ? "查询中" : "发送查询"}
        </button>
      </div>
      {error && <Notice tone="err">{error}</Notice>}
      {result && (
        <div className="stack tight">
          <span className="small muted mono">{result.ms} ms · 经 :3000 内部转发至 NDB 网关</span>
          <pre className="code-block">{compactJson(result.table)}</pre>
        </div>
      )}
    </div>
  );
}

export function sampleSql(mode: "SQL" | "OPENAPI", target: string, columns: string[] = []) {
  if (mode === "OPENAPI") return target + "()";
  return "select " + (columns.length ? columns.join(",") : "*") + " from " + (target || "md.quote");
}
