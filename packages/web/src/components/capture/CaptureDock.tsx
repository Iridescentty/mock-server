import { useEffect, useMemo, useState } from "react";
import type { CaptureLog, HttpEndpoint, NdbEndpoint } from "@mock-server/shared";
import { api } from "../../api/client.ts";
import { useStore } from "../../state/store.tsx";
import { appendLog, captureTone, gatewayPorts, mergeLogs } from "../../state/scenes.ts";
import { compactJson, formatClock } from "../../state/format.ts";
import { Icon } from "../common/Icon.tsx";
import { Modal, Pill, Switch } from "../common/ui.tsx";
import { RecordHttpModal } from "../http-editor/HttpEditor.tsx";
import { RecordNdbModal } from "../ndb-editor/NdbEditor.tsx";

type Stream = "connecting" | "live" | "down";

function previewText(text: string) {
  try {
    return compactJson(JSON.parse(text));
  } catch {
    return text;
  }
}

export function CaptureDock() {
  const { notify, fail, upsert, setSelection, health } = useStore();
  const ports = gatewayPorts(health.data);
  const [logs, setLogs] = useState<CaptureLog[]>([]);
  const [open, setOpen] = useState(true);
  const [stream, setStream] = useState<Stream>("connecting");
  const [includeQuiet, setIncludeQuiet] = useState(false);
  const [protocol, setProtocol] = useState("");
  const [category, setCategory] = useState("");
  const [keyword, setKeyword] = useState("");
  const [selected, setSelected] = useState<CaptureLog | null>(null);
  const [record, setRecord] = useState<"http" | "ndb" | null>(null);
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    const q = includeQuiet ? "?includeQuiet=true" : "";
    let alive = true;
    const sync = () => {
      api.capture
        .list(q)
        .then((list) => alive && setLogs((cur) => mergeLogs(cur, list.slice().reverse())))
        .catch(() => undefined);
    };
    sync();
    const source = new EventSource("/admin-api/capture/stream" + q);
    source.onopen = () => {
      setStream("live");
      sync();
    };
    source.onerror = () => setStream(source.readyState === EventSource.CLOSED ? "down" : "connecting");
    source.onmessage = (ev) => {
      try {
        const log = JSON.parse(ev.data) as CaptureLog;
        setLogs((l) => appendLog(l, log));
        if (log.category === "error" || log.category === "validation" || log.status >= 500) setUnread((n) => n + 1);
      } catch {
        /* comment frames carry no payload */
      }
    };
    return () => {
      alive = false;
      source.close();
    };
  }, [includeQuiet]);

  const visible = useMemo(
    () =>
      logs.filter(
        (l) =>
          (!l.quiet || includeQuiet) &&
          (!protocol || l.protocol === protocol) &&
          (!category || l.category === category) &&
          (!keyword || l.target.toLowerCase().includes(keyword.toLowerCase())),
      ),
    [logs, includeQuiet, protocol, category, keyword],
  );

  const clear = async () => {
    try {
      await api.capture.clear();
      setLogs([]);
      setSelected(null);
      setUnread(0);
    } catch (e) {
      fail(e);
    }
  };
  const toMock = async (log: CaptureLog) => {
    try {
      const created = await api.capture.toMock(log.id);
      const kind = log.protocol === "HTTP" ? "http" : "ndb";
      upsert(kind, created as HttpEndpoint & NdbEndpoint);
      setSelection({ kind, id: created.id });
      notify("已从透传日志转录为本地 Mock：" + created.name);
    } catch (e) {
      fail(e);
    }
  };

  return (
    <section className="island dock" aria-label="实时联调抓包台">
      <div className="row between">
        <h2 className="dock-title">
          实时联调抓包台
          <span className="small muted mono hide-sm">(:{ports.http} HTTP &amp; :{ports.ndb} NDB)</span>
          {stream === "live" ? (
            <Pill tone="ok">SSE 实时流接入中</Pill>
          ) : (
            <Pill tone={stream === "down" ? "err" : "indigo"}>{stream === "down" ? "SSE 已断开" : "SSE 重连中"}</Pill>
          )}
          {unread > 0 && (
            <button className="btn sm danger" onClick={() => (setCategory("error"), setUnread(0))}>
              <Icon name="alert" size={12} />
              {unread} 条异常
            </button>
          )}
        </h2>
        <div className="row">
          <button className="btn sm" onClick={() => setRecord("http")}>
            <Icon name="record" size={14} />
            HTTP 录制
          </button>
          <button className="btn sm" onClick={() => setRecord("ndb")}>
            <Icon name="record" size={14} />
            NDB 录制
          </button>
          <button className="btn sm" onClick={() => setOpen(!open)} aria-expanded={open}>
            <Icon name={open ? "chevronDown" : "chevronUp"} size={14} />
            {open ? "折叠抓包台" : "展开抓包台"}
          </button>
        </div>
      </div>
      <div className={"dock-body" + (open ? "" : " collapsed")}>
        <div>
          <div className="row">
            <select className="select" aria-label="协议筛选" value={protocol} onChange={(e) => setProtocol(e.target.value)}>
              <option value="">全部协议</option>
              <option value="HTTP">HTTP</option>
              <option value="NDB-SQL">NDB-SQL</option>
              <option value="NDB-OpenAPI">NDB-OpenAPI</option>
            </select>
            <select className="select" aria-label="命中归属筛选" value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">全部归属</option>
              <option value="mock">[MOCK] 本地命中</option>
              <option value="proxy">[PROXY] 真服透传</option>
              <option value="validation">[400] 校验拦截</option>
              <option value="error">[ERR] 网关错误</option>
            </select>
            <input
              className="input grow"
              placeholder="按路径 / SQL 关键词过滤"
              aria-label="关键词过滤"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
            />
            <Switch checked={includeQuiet} onChange={setIncludeQuiet} label="显示心跳包" />
            <button className="btn sm" onClick={clear}>
              <Icon name="trash" size={14} />
              清空
            </button>
          </div>
          <div className="table-wrap capture-table">
            <table className="grid" aria-label="抓包日志">
              <thead>
                <tr>
                  <th>时间</th>
                  <th>网关</th>
                  <th>命中归属</th>
                  <th>状态</th>
                  <th>耗时</th>
                  <th>请求摘要</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((l) => {
                  const tone = captureTone(l);
                  return (
                    <tr
                      key={l.id}
                      className={selected?.id === l.id ? "selected" : undefined}
                      onClick={() => setSelected(l)}
                      tabIndex={0}
                      onKeyDown={(e) => e.key === "Enter" && setSelected(l)}
                    >
                      <td className="mono">{formatClock(l.timestamp)}</td>
                      <td className="mono">{l.protocol === "HTTP" ? ":" + ports.http + " HTTP" : ":" + ports.ndb + " NDB"}</td>
                      <td>
                        <Pill tone={tone.tone}>
                          {tone.label} {l.scene ?? (l.category === "proxy" ? "透传" : "")}
                        </Pill>
                      </td>
                      <td className="mono">{l.status}</td>
                      <td className="mono">{l.durationMs}ms</td>
                      <td className="target" title={l.target}>
                        {l.target}
                        {l.warnings?.length ? " [WARN]" : ""}
                      </td>
                    </tr>
                  );
                })}
                {!visible.length && (
                  <tr>
                    <td colSpan={6} className="muted">
                      暂无抓包。把客户端连接地址切到 :3001 / :3002 后请求会实时出现在这里。
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="small muted">
            显示 {visible.length} / {logs.length} 条 · 内存环形缓冲上限 1000 条
          </div>
        </div>
      </div>
      {selected && (
        <Modal
          title={selected.protocol + " · " + formatClock(selected.timestamp)}
          onClose={() => setSelected(null)}
          wide
          footer={
            <>
              <button className="btn" onClick={() => setSelected(null)}>
                关闭
              </button>
              {selected.category === "proxy" && (
                <button className="btn primary" onClick={() => (toMock(selected), setSelected(null))}>
                  <Icon name="zap" size={14} />
                  一键转录为本地 Mock
                </button>
              )}
            </>
          }
        >
          <div className="row">
            <Pill tone={captureTone(selected).tone}>{captureTone(selected).label}</Pill>
            <span className="mono small">
              {selected.status} · {selected.durationMs}ms · {selected.clientIp}
              {selected.bytes !== undefined ? " · " + selected.bytes + "B" : ""}
            </span>
          </div>
          {selected.warnings?.map((w) => (
            <div key={w} className="notice warn">
              <Icon name="alert" />
              {w}
            </div>
          ))}
          <strong className="text-14">请求</strong>
          <pre className="code-block" style={{ maxHeight: 200 }}>
            {compactJson(selected.request)}
          </pre>
          <strong className="text-14">响应预览（解压文本）</strong>
          <pre className="code-block" style={{ maxHeight: 320 }}>
            {previewText(selected.preview) || "（无内容）"}
          </pre>
        </Modal>
      )}
      {record === "http" && (
        <RecordHttpModal
          initialPath="/"
          method="GET"
          onClose={() => setRecord(null)}
          onDraft={(d) => {
            setSelection({ kind: "http-new", seed: d, nonce: Date.now() });
            notify("已生成 HTTP 录制草稿，确认后保存即可落库");
          }}
        />
      )}
      {record === "ndb" && (
        <RecordNdbModal
          initial="select Code,Name,Last from md.quote(600519.SH)"
          onClose={() => setRecord(null)}
          onDraft={(d) => {
            setSelection({ kind: "ndb-new", seed: d as never, nonce: Date.now() });
            notify("已生成 NDB 录制草稿，确认后保存即可落库");
          }}
        />
      )}
    </section>
  );
}
