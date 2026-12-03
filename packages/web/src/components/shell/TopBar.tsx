import { gatewayAddresses, gatewayPorts, copyText, useStore, type View } from "../../state/store.tsx";
import { Icon, type IconName } from "../common/Icon.tsx";

const tabs: { view: View; label: string; icon: IconName }[] = [
  { view: "workbench", label: "双协议工作台", icon: "grid" },
  { view: "templates", label: "错误模板与包壳", icon: "layers" },
  { view: "eolink", label: "Eolink 导入", icon: "download" },
  { view: "settings", label: "系统设置", icon: "settings" },
];

export function TopBar({ onTransfer, onMenu }: { onTransfer: () => void; onMenu: () => void }) {
  const { health, view, setView, theme, toggleTheme, notify, config } = useStore();
  const online = !!health.data;
  const ports = gatewayPorts(health.data);
  const addr = gatewayAddresses(health.data);
  const copy = async (label: string, text: string) => {
    await copyText(text);
    notify("已复制" + label + "地址 " + text);
  };
  return (
    <header className="island topbar" role="banner">
      <div className="row" style={{ gap: 12 }}>
        <button className="btn icon drawer-toggle" aria-label="打开接口导航" onClick={onMenu}>
          <Icon name="menu" />
        </button>
        <a className="brand" href="/" aria-label="mock-server 工作台首页">
          <span className="brand-mark">MS</span>
          mock-server
        </a>
        <button
          className="gateway-pill"
          title={"复制 HTTP 网关地址，上游 " + (config?.httpUpstreamUrl ?? "")}
          onClick={() => copy(" HTTP 网关", addr.http)}
        >
          <span className={"dot " + (online ? "online" : "offline")} />
          <span>:{ports.http} HTTP</span>
          {health.latency !== null && <span className="hide-md">· {health.latency}ms</span>}
          <Icon name="copy" size={12} />
        </button>
        <button
          className="gateway-pill"
          title={"复制 NDB 网关地址，上游 " + (config?.ndbUpstreamUrl ?? "")}
          onClick={() => copy(" NDB 网关", addr.ndb)}
        >
          <span className={"dot " + (online ? "online" : "offline")} />
          <span>:{ports.ndb} NDB</span>
          <Icon name="copy" size={12} />
        </button>
      </div>
      <nav className="nav-tabs" aria-label="主导航">
        {tabs.map((t) => (
          <button
            key={t.view}
            className={"nav-tab" + (view === t.view ? " active" : "")}
            aria-current={view === t.view ? "page" : undefined}
            onClick={() => setView(t.view)}
          >
            <Icon name={t.icon} size={14} className="nav-icon" />
            {t.label}
          </button>
        ))}
        <a className="nav-tab" href="/docs/share" target="_blank" rel="noreferrer">
          <Icon name="book" size={14} className="nav-icon" />
          只读文档
        </a>
      </nav>
      <div className="row">
        <button className="btn" onClick={toggleTheme} aria-label="切换明暗主题">
          <Icon name={theme === "dark" ? "sun" : "moon"} />
          <span className="sr-only">{theme === "dark" ? "亮色" : "暗色"}</span>
        </button>
        <button className="btn primary" onClick={onTransfer}>
          <Icon name="upload" />
          导入/导出
        </button>
      </div>
    </header>
  );
}

export function Toasts() {
  const { toasts } = useStore();
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={"toast" + (t.tone ? " " + t.tone : "")}>
          <Icon name={t.tone ? "alert" : "check"} />
          <span>{t.text}</span>
        </div>
      ))}
    </div>
  );
}
