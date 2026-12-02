import { useEffect, useState } from "react";
import type { Catalog, ConfigImportEntry, SystemConfig } from "@mock-server/shared";
import { api } from "../../api/client.ts";
import { useStore } from "../../state/store.tsx";
import { downloadFile, parseJsonText, stamp } from "../../state/format.ts";
import { Icon } from "../common/Icon.tsx";
import { Field, Modal, Notice, Pill, Switch } from "../common/ui.tsx";

export function SettingsView({ onTransfer }: { onTransfer: () => void }) {
  const { config, setConfig, notify, fail } = useStore();
  const [form, setForm] = useState<SystemConfig | null>(config);
  const [saving, setSaving] = useState(false);
  useEffect(() => setForm(config), [config]);
  if (!form) return <section className="island view">正在加载系统设置…</section>;
  const set = <K extends keyof SystemConfig>(k: K, v: SystemConfig[K]) => setForm({ ...form, [k]: v });
  const num = (k: "httpTimeoutMs" | "ndbHandshakeTimeoutMs" | "ndbQueryTimeoutMs") => (
    <input className="input mono" type="number" min={0} value={form[k]} onChange={(e) => set(k, Number(e.target.value))} />
  );
  const save = async () => {
    setSaving(true);
    try {
      const next = await api.config.update(form);
      setConfig(next);
      notify("系统设置已保存并即时生效");
    } catch (e) {
      fail(e);
    } finally {
      setSaving(false);
    }
  };
  return (
    <section className="island view" aria-label="系统设置">
      <div className="row between">
        <h1 className="view-title">系统设置</h1>
        <div className="row">
          <button className="btn" onClick={onTransfer}>
            <Icon name="upload" size={14} />
            配置导入 / 导出
          </button>
          <button className="btn primary" onClick={save} disabled={saving}>
            <Icon name="save" size={14} />
            保存设置
          </button>
        </div>
      </div>
      <div className="card">
        <h2 className="section-title">HTTP 叠加代理（:3001）</h2>
        <div className="form-grid">
          <Field label="上游 HTTP 地址">
            <input className="input mono" value={form.httpUpstreamUrl} onChange={(e) => set("httpUpstreamUrl", e.target.value)} />
          </Field>
          <Field label="上游超时（ms）">{num("httpTimeoutMs")}</Field>
        </div>
        <div className="row">
          <Switch checked={form.httpProxyEnabled} onChange={(v) => set("httpProxyEnabled", v)} label="未命中 Mock 时透传上游（关闭则返回 404）" />
          <Switch checked={form.ignoreTlsErrors} onChange={(v) => set("ignoreTlsErrors", v)} label="忽略上游 HTTPS 证书错误（自签证书环境）" />
        </div>
      </div>
      <div className="card">
        <h2 className="section-title">NDB 叠加代理（:3002）</h2>
        <div className="form-grid">
          <Field label="上游 NDB 地址">
            <input className="input mono" value={form.ndbUpstreamUrl} onChange={(e) => set("ndbUpstreamUrl", e.target.value)} />
          </Field>
          <Field label="握手超时（ms，超时切离线兜底登录）">{num("ndbHandshakeTimeoutMs")}</Field>
          <Field label="单查询超时（ms）">{num("ndbQueryTimeoutMs")}</Field>
        </div>
        <div className="row">
          <Switch checked={form.ndbProxyEnabled} onChange={(v) => set("ndbProxyEnabled", v)} label="未命中 Mock 时透传上游" />
          <Switch checked={form.simulateNdbLoginFail} onChange={(v) => set("simulateNdbLoginFail", v)} label="模拟 NDB 登录鉴权失败" />
        </div>
        {form.simulateNdbLoginFail && <Notice tone="warn">已开启登录失败模拟：所有新接入的 NDB 客户端都会收到登录失败响应。</Notice>}
      </div>
      <div className="card">
        <h2 className="section-title">Eolink 集成</h2>
        <div className="form-grid">
          <Field label="服务地址">
            <input className="input mono" value={form.eolinkUrl} onChange={(e) => set("eolinkUrl", e.target.value)} />
          </Field>
          <Field label="AccessToken（掩码展示，输入新值才覆盖）">
            <input
              className="input mono"
              type="password"
              autoComplete="off"
              value={form.eolinkAccessToken}
              onChange={(e) => set("eolinkAccessToken", e.target.value)}
            />
          </Field>
          <Field label="SpaceID">
            <input className="input mono" value={form.eolinkSpaceId} onChange={(e) => set("eolinkSpaceId", e.target.value)} />
          </Field>
        </div>
        <div className="stack tight">
          <div className="row between">
            <span className="small secondary">常用项目</span>
            <button className="btn sm" onClick={() => set("eolinkProjects", [...form.eolinkProjects, { id: "", name: "" }])}>
              <Icon name="plus" size={14} />
              项目
            </button>
          </div>
          {form.eolinkProjects.map((p, i) => (
            <div className="row" key={i}>
              <input
                className="input grow"
                aria-label="项目名称"
                placeholder="项目名称"
                value={p.name}
                onChange={(e) => set("eolinkProjects", form.eolinkProjects.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
              />
              <input
                className="input mono grow"
                aria-label="项目 ID"
                placeholder="项目 ID"
                value={p.id}
                onChange={(e) => set("eolinkProjects", form.eolinkProjects.map((x, j) => (j === i ? { ...x, id: e.target.value } : x)))}
              />
              <button
                className="btn icon sm danger"
                aria-label="删除项目"
                onClick={() => set("eolinkProjects", form.eolinkProjects.filter((_, j) => j !== i))}
              >
                <Icon name="trash" size={14} />
              </button>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export function TransferModal({ onClose }: { onClose: () => void }) {
  const { catalog, reload, notify, fail } = useStore();
  const [tab, setTab] = useState<"export" | "import">("export");
  const [groupIds, setGroupIds] = useState<Set<string>>(() => new Set(catalog.groups.map((g) => g.id)));
  const [text, setText] = useState("");
  const [strategy, setStrategy] = useState<"incremental" | "overwrite">("incremental");
  const [entries, setEntries] = useState<ConfigImportEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const exportJson = async () => {
    try {
      const all = groupIds.size === catalog.groups.length;
      const data = await api.transfer.exportConfig(all ? undefined : [...groupIds]);
      downloadFile("mock-server-config-" + stamp() + ".json", JSON.stringify(data, null, 2));
      notify("已导出脱敏 JSON 配置（不含系统凭证）");
    } catch (e) {
      fail(e);
    }
  };
  const exportMd = async () => {
    try {
      const md = await api.transfer.markdown();
      downloadFile("mock-server-api-" + stamp() + ".md", md, "text/markdown");
      notify("已导出 Markdown 接口文档");
    } catch (e) {
      fail(e);
    }
  };
  const parsed = () => {
    const r = parseJsonText(text);
    if (!r.ok) {
      setError(r.error);
      return null;
    }
    return r.value as Catalog;
  };
  const preview = async () => {
    setError(null);
    const cfg = parsed();
    if (!cfg) return;
    setBusy(true);
    try {
      setEntries(await api.transfer.preview(cfg, strategy));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const confirm = async () => {
    const cfg = parsed();
    if (!cfg) return;
    setBusy(true);
    try {
      const r = await api.transfer.importConfig(cfg, strategy);
      await reload();
      notify("导入完成：" + r.filter((x) => x.action !== "skip").length + " 项变更");
      onClose();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  const actionTone = { create: "ok", update: "mock", skip: "indigo" } as const;

  return (
    <Modal title="配置导入 / 导出" onClose={onClose} wide>
      <div className="sub-tabs" role="tablist">
        <button role="tab" aria-selected={tab === "export"} className={"sub-tab" + (tab === "export" ? " active" : "")} onClick={() => setTab("export")}>
          导出
        </button>
        <button role="tab" aria-selected={tab === "import"} className={"sub-tab" + (tab === "import" ? " active" : "")} onClick={() => setTab("import")}>
          导入
        </button>
      </div>
      {tab === "export" ? (
        <div className="stack">
          <span className="small secondary">选择要导出的分组</span>
          <div className="row">
            {catalog.groups.map((g) => (
              <label key={g.id} className="row" style={{ gap: 4 }}>
                <input
                  type="checkbox"
                  checked={groupIds.has(g.id)}
                  onChange={(e) => {
                    const next = new Set(groupIds);
                    if (e.target.checked) next.add(g.id);
                    else next.delete(g.id);
                    setGroupIds(next);
                  }}
                />
                <span className="text-14">{g.name}</span>
              </label>
            ))}
          </div>
          <Notice>导出的 JSON 与 Markdown 均已剥离 Eolink AccessToken 等系统凭证，可放心跨实例分享。</Notice>
          <div className="row end">
            <button className="btn" onClick={exportMd}>
              <Icon name="book" size={14} />
              导出 Markdown 文档
            </button>
            <button className="btn primary" onClick={exportJson} disabled={!groupIds.size}>
              <Icon name="download" size={14} />
              导出 JSON 配置
            </button>
          </div>
        </div>
      ) : (
        <div className="stack">
          <div className="row">
            <label className="btn">
              <Icon name="file" size={14} />
              选择 .json 文件
              <input
                type="file"
                accept=".json,application/json"
                className="sr-only"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (f) setText(await f.text());
                  setEntries(null);
                }}
              />
            </label>
            <select className="select" aria-label="导入策略" value={strategy} onChange={(e) => (setStrategy(e.target.value as typeof strategy), setEntries(null))}>
              <option value="incremental">增量合并（按业务唯一键，已存在则跳过）</option>
              <option value="overwrite">覆盖同名（按业务唯一键更新）</option>
            </select>
          </div>
          <textarea
            className="textarea mono"
            rows={6}
            aria-label="配置 JSON"
            placeholder="也可直接粘贴导出的 JSON"
            value={text}
            onChange={(e) => (setText(e.target.value), setEntries(null))}
          />
          {error && <Notice tone="err">{error}</Notice>}
          {entries && (
            <div className="table-wrap" style={{ maxHeight: 240 }}>
              <table className="grid" aria-label="导入预览">
                <thead>
                  <tr>
                    <th>类型</th>
                    <th>名称</th>
                    <th>处理</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((x, i) => (
                    <tr key={i}>
                      <td className="mono small">{x.kind}</td>
                      <td>{x.name}</td>
                      <td>
                        <Pill tone={actionTone[x.action]} icon={false}>
                          {x.action}
                        </Pill>
                      </td>
                    </tr>
                  ))}
                  {!entries.length && (
                    <tr>
                      <td colSpan={3} className="muted">
                        没有可导入的条目
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
          <div className="row end">
            <button className="btn" onClick={preview} disabled={busy || !text.trim()}>
              预览差异
            </button>
            <button className="btn primary" onClick={confirm} disabled={busy || !entries}>
              <Icon name="upload" size={14} />
              确认导入
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
