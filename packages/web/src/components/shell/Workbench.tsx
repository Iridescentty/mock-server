import { useState } from "react";
import { useStore } from "../../state/store.tsx";
import { TopBar, Toasts } from "./TopBar.tsx";
import { Sidebar } from "../sidebar/Sidebar.tsx";
import { HttpEditor, blankHttp } from "../http-editor/HttpEditor.tsx";
import { NdbEditor, blankNdb } from "../ndb-editor/NdbEditor.tsx";
import { CaptureDock } from "../capture/CaptureDock.tsx";
import { TemplatesView } from "../templates/TemplatesView.tsx";
import { EolinkWizard } from "../eolink/EolinkWizard.tsx";
import { SettingsView, TransferModal } from "../settings/SettingsView.tsx";
import { Icon } from "../common/Icon.tsx";
import { Empty } from "../common/ui.tsx";

function EditorArea() {
  const { selection, catalog, setSelection, loaded } = useStore();
  if (selection?.kind === "http") {
    const e = catalog.httpEndpoints.find((x) => x.id === selection.id);
    if (e) return <HttpEditor key={e.id} initial={e} />;
  }
  if (selection?.kind === "ndb") {
    const e = catalog.ndbEndpoints.find((x) => x.id === selection.id);
    if (e) return <NdbEditor key={e.id} initial={e} />;
  }
  if (selection?.kind === "http-new") return <HttpEditor key={"new-" + selection.nonce} initial={blankHttp(selection.seed)} />;
  if (selection?.kind === "ndb-new") return <NdbEditor key={"new-" + selection.nonce} initial={blankNdb(selection.seed)} />;
  return (
    <section className="island">
      <Empty title={loaded ? "选择左侧接口开始编辑，或新建一个接口" : "正在加载工作台…"}>
        <p className="helper">新增接口走可视化表格造数与异常注入；未配置的存量接口自动透明转发真服。</p>
        <div className="row">
          <button className="btn" onClick={() => setSelection({ kind: "http-new", seed: {}, nonce: Date.now() })}>
            <Icon name="plus" size={14} />
            新建 HTTP 接口
          </button>
          <button className="btn primary" onClick={() => setSelection({ kind: "ndb-new", seed: {}, nonce: Date.now() })}>
            <Icon name="plus" size={14} />
            新建 NDB 接口
          </button>
        </div>
      </Empty>
    </section>
  );
}

export function Workbench() {
  const { view } = useStore();
  const [drawer, setDrawer] = useState(false);
  const [transfer, setTransfer] = useState(false);
  return (
    <div className="app-shell">
      <TopBar onTransfer={() => setTransfer(true)} onMenu={() => setDrawer(true)} />
      {view === "workbench" ? (
        <div className="workspace">
          <Sidebar open={drawer} onClose={() => setDrawer(false)} />
          <main className="main-stack">
            <EditorArea />
            <CaptureDock />
          </main>
        </div>
      ) : (
        <main className="main-stack">
          {view === "templates" && <TemplatesView />}
          {view === "eolink" && <EolinkWizard />}
          {view === "settings" && <SettingsView onTransfer={() => setTransfer(true)} />}
        </main>
      )}
      {transfer && <TransferModal onClose={() => setTransfer(false)} />}
      <Toasts />
    </div>
  );
}
