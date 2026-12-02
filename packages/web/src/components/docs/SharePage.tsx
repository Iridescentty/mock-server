import { useEffect, useState } from "react";
import type { EnvelopePreset, ErrorTemplate, Field, HttpEndpoint, NdbEndpoint, ShareData } from "@mock-server/shared";
import { api } from "../../api/client.ts";
import { THEME_KEY, resolveTheme, type Theme } from "../../state/scenes.ts";
import { compactJson } from "../../state/format.ts";
import { asNdbData, tablesOf } from "../../state/ndb.ts";
import { formatCell } from "../../state/table.ts";
import {
  buildHttpSample,
  buildNdbQueryCall,
  summarizeFaultScenes,
  summarizeNdbFeatures,
  type DocFaultRow,
} from "../../state/docs.ts";
import { copyText } from "../../state/store.tsx";
import { Icon } from "../common/Icon.tsx";
import { Empty, Notice, Pill } from "../common/ui.tsx";
import { HttpTrialPanel, NdbTrialPanel, sampleSql } from "../common/Trial.tsx";

function flatten(f: Field, prefix = ""): [string, string, string][] {
  const path = f.key ? prefix + f.key : prefix.replace(/\.$/, "");
  const rows: [string, string, string][] = f.key ? [[path, f.type, f.description ?? ""]] : [];
  for (const c of f.children ?? []) rows.push(...flatten(c, f.key ? path + "." : prefix));
  return rows;
}

const anchor = (kind: string, id: string) => kind + "-" + id;

export function SharePage() {
  const [data, setData] = useState<ShareData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [theme, setTheme] = useState<Theme>(() => resolveTheme(localStorage.getItem(THEME_KEY)));
  const [copied, setCopied] = useState<string | null>(null);
  const [trial, setTrial] = useState<string | null>(null);

  useEffect(() => {
    document.title = "接口参考手册 · mock-server";
    api.shareData().then(setData, (e: Error) => setError(e.message));
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      /* storage may be unavailable in private mode */
    }
  }, [theme]);

  const host = location.hostname || "127.0.0.1";
  const addresses = data
    ? {
        http: data.addresses.http.replace("127.0.0.1", host),
        ndb: data.addresses.ndb.replace("127.0.0.1", host),
      }
    : null;
  const copy = async (text: string) => {
    await copyText(text);
    setCopied(text);
    setTimeout(() => setCopied(null), 1600);
  };

  return (
    <div className="app-shell">
      <header className="island topbar" role="banner">
        <div className="row" style={{ gap: 12 }}>
          <span className="brand">
            <span className="brand-mark">MS</span>
            接口参考手册
          </span>
          <Pill tone="indigo" icon={false}>
            只读
          </Pill>
        </div>
        {addresses && (
          <div className="row">
            <button className="gateway-pill" onClick={() => copy(addresses.http)} title="复制 HTTP 网关地址">
              <span className="dot online" />
              {addresses.http}
              <Icon name="copy" size={12} />
            </button>
            <button className="gateway-pill" onClick={() => copy(addresses.ndb)} title="复制 NDB 网关地址">
              <span className="dot online" />
              {addresses.ndb}
              <Icon name="copy" size={12} />
            </button>
          </div>
        )}
        <div className="row">
          <a className="btn" href="/admin-api/docs/markdown" download="mock-server-api.md">
            <Icon name="download" size={14} />
            <span className="hide-sm">Markdown</span>
          </a>
          <button className="btn" onClick={() => setTheme(theme === "dark" ? "light" : "dark")} aria-label="切换明暗主题">
            <Icon name={theme === "dark" ? "sun" : "moon"} />
            <span className="hide-sm">{theme === "dark" ? "亮色" : "暗色"}</span>
          </button>
        </div>
      </header>
      {copied && (
        <div className="toasts" role="status">
          <div className="toast">
            <Icon name="check" />
            已复制 {copied}
          </div>
        </div>
      )}
      {error && <Notice tone="err">文档加载失败：{error}</Notice>}
      {!data && !error && <section className="island view">正在加载接口文档…</section>}
      {data && (
        <div className="doc-layout">
          <nav className="island doc-toc" aria-label="接口目录">
            <strong className="text-14">目录</strong>
            <span className="small muted">HTTP（{data.httpEndpoints.length}）</span>
            {data.httpEndpoints.map((e) => (
              <a key={e.id} href={"#" + anchor("http", e.id)}>
                <span className="mono small">{e.method}</span> {e.path}
              </a>
            ))}
            <span className="small muted">NDB（{data.ndbEndpoints.length}）</span>
            {data.ndbEndpoints.map((e) => (
              <a key={e.id} href={"#" + anchor("ndb", e.id)}>
                <span className="mono small">{e.mode}</span> {e.target}
              </a>
            ))}
          </nav>
          <main className="main-stack">
            {!data.httpEndpoints.length && !data.ndbEndpoints.length && (
              <section className="island">
                <Empty title="暂无已发布的接口" />
              </section>
            )}
            {data.httpEndpoints.map((e) => (
              <HttpDoc
                key={e.id}
                e={e}
                envelopes={data.envelopes}
                errorTemplates={data.errorTemplates}
                open={trial === e.id}
                onTrial={() => setTrial(trial === e.id ? null : e.id)}
              />
            ))}
            {data.ndbEndpoints.map((e) => (
              <NdbDoc
                key={e.id}
                e={e}
                errorTemplates={data.errorTemplates}
                open={trial === e.id}
                onTrial={() => setTrial(trial === e.id ? null : e.id)}
              />
            ))}
          </main>
        </div>
      )}
    </div>
  );
}

function FaultScenesTable({ name, rows }: { name: string; rows: DocFaultRow[] }) {
  if (!rows.length) return null;
  return (
    <>
      <h3 className="section-title">异常场景与触发规则</h3>
      <div className="table-wrap">
        <table className="grid" aria-label={name + " 异常场景与触发规则"}>
          <thead>
            <tr>
              <th>场景</th>
              <th>状态码 / 动作</th>
              <th>错误文案 / 响应摘要</th>
              <th>触发规则</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{r.name}</td>
                <td className="mono">{r.code}</td>
                <td className="mono">{r.summary}</td>
                <td className="mono">{r.rules}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function HttpDoc({
  e,
  envelopes,
  errorTemplates,
  open,
  onTrial,
}: {
  e: HttpEndpoint;
  envelopes: EnvelopePreset[];
  errorTemplates: ErrorTemplate[];
  open: boolean;
  onTrial: () => void;
}) {
  const fields = flatten(e.schema);
  const faultRows = summarizeFaultScenes(e, errorTemplates);
  const query = e.params
    .filter((p) => p.source === "query")
    .map((p) => encodeURIComponent(p.name) + "=" + encodeURIComponent(String(p.example ?? "")))
    .join("&");
  return (
    <section className="island doc-section" id={anchor("http", e.id)}>
      <div className="row between">
        <h2 className="view-title">{e.name}</h2>
        <button className="btn" onClick={onTrial} aria-expanded={open}>
          <Icon name="play" size={14} />
          在线试调
        </button>
      </div>
      <div className="row">
        <Pill tone="indigo" icon={false}>
          {e.method}
        </Pill>
        <code className="uri">{e.path}</code>
      </div>
      {e.description && <p className="helper">{e.description}</p>}
      {open && (
        <div className="card">
          <HttpTrialPanel initial={{ method: e.method === "ANY" ? "GET" : e.method, path: e.path + (query ? "?" + query : "") }} />
        </div>
      )}
      <h3 className="section-title">请求参数</h3>
      <div className="table-wrap">
        <table className="grid" aria-label={e.name + " 请求参数"}>
          <thead>
            <tr>
              <th>参数名</th>
              <th>位置</th>
              <th>类型</th>
              <th>必填</th>
              <th>说明</th>
            </tr>
          </thead>
          <tbody>
            {e.params.map((p) => (
              <tr key={p.source + p.name}>
                <td className="mono">{p.name}</td>
                <td className="mono">{p.source}</td>
                <td className="mono">{p.type}</td>
                <td>{p.required ? "是" : "否"}</td>
                <td>{p.description}</td>
              </tr>
            ))}
            {!e.params.length && (
              <tr>
                <td colSpan={5} className="muted">
                  无
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <h3 className="section-title">响应字段</h3>
      <div className="table-wrap">
        <table className="grid" aria-label={e.name + " 响应字段"}>
          <thead>
            <tr>
              <th>字段</th>
              <th>类型</th>
              <th>说明</th>
            </tr>
          </thead>
          <tbody>
            {fields.map(([k, t, d]) => (
              <tr key={k}>
                <td className="mono">{k}</td>
                <td className="mono">{t}</td>
                <td>{d}</td>
              </tr>
            ))}
            {!fields.length && (
              <tr>
                <td colSpan={3} className="muted">
                  无
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <h3 className="section-title">响应示例</h3>
      <pre className="code-block">{compactJson(buildHttpSample(e, envelopes))}</pre>
      <FaultScenesTable name={e.name} rows={faultRows} />
    </section>
  );
}

function NdbDoc({
  e,
  errorTemplates,
  open,
  onTrial,
}: {
  e: NdbEndpoint;
  errorTemplates: ErrorTemplate[];
  open: boolean;
  onTrial: () => void;
}) {
  const scene = e.scenes.find((s) => s.isDefault);
  const tables = tablesOf(e.tableMode, asNdbData(scene?.data));
  const first = Object.values(tables)[0];
  const columns = first?.fields.map((f) => f.name) ?? [];
  const featureItems = summarizeNdbFeatures(e.features);
  const faultRows = summarizeFaultScenes(e, errorTemplates);
  return (
    <section className="island doc-section" id={anchor("ndb", e.id)}>
      <div className="row between">
        <h2 className="view-title">{e.name}</h2>
        <button className="btn" onClick={onTrial} aria-expanded={open}>
          <Icon name="play" size={14} />
          在线试调
        </button>
      </div>
      <div className="row">
        <Pill tone="indigo" icon={false}>
          NDB {e.mode}
        </Pill>
        <code className="uri">{e.target}</code>
        <Pill tone="mock" icon={false}>
          {e.tableMode === "MULTI" ? "多子表" : "单表"}
        </Pill>
      </div>
      {e.description && <p className="helper">{e.description}</p>}
      {open && (
        <div className="card">
          <NdbTrialPanel initial={sampleSql(e.mode, e.target, columns)} />
        </div>
      )}
      <h3 className="section-title">四端调用示例</h3>
      <pre className="code-block" aria-label={e.name + " 调用示例"}>{buildNdbQueryCall(e, columns)}</pre>
      {featureItems.length > 0 && (
        <div className="stack tight">
          <h3 className="section-title">匹配特征说明</h3>
          <div className="card">
            {featureItems.map((item) => (
              <span key={item} className="mono text-14">
                {item}
              </span>
            ))}
          </div>
        </div>
      )}
      {Object.entries(tables).map(([name, t]) => (
        <div className="stack tight" key={name || "single"}>
          <h3 className="section-title">{name ? "子表 " + name : "列定义"}</h3>
          <div className="table-wrap">
            <table className="grid" aria-label={(name || e.name) + " 列定义"}>
              <thead>
                <tr>
                  <th>列名</th>
                  <th>NDB 类型</th>
                  <th>精度</th>
                  <th>主键</th>
                  <th>说明</th>
                  <th>示例值</th>
                </tr>
              </thead>
              <tbody>
                {t.fields.map((f) => (
                  <tr key={f.name}>
                    <td className="mono">{f.name}</td>
                    <td className="mono">{f.type}</td>
                    <td className="mono">{/x(\d+)/.exec(f.type)?.[1] ?? "—"}</td>
                    <td>{f.primaryKey ? "是" : ""}</td>
                    <td>{f.description}</td>
                    <td className="mono">{t.rows[0] ? formatCell(t.rows[0][f.name]) : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {t.adjust && <p className="small muted">附带 adjust / factor 复权因子表（{t.adjust.length} 条）</p>}
        </div>
      ))}
      <FaultScenesTable name={e.name} rows={faultRows} />
    </section>
  );
}
