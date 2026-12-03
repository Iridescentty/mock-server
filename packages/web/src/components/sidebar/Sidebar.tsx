import { useMemo, useState } from "react";
import type { Group, HttpEndpoint, NdbEndpoint } from "@mock-server/shared";
import { api } from "../../api/client.ts";
import { useStore } from "../../state/store.tsx";
import { activeScene, isFaultActive } from "../../state/scenes.ts";
import { Icon } from "../common/Icon.tsx";
import { Modal, Pill, Switch, Field } from "../common/ui.tsx";

type Item = { kind: "http"; e: HttpEndpoint } | { kind: "ndb"; e: NdbEndpoint };

function matches(item: Item, q: string) {
  if (!q) return true;
  const s = q.toLowerCase();
  const hay =
    item.kind === "http"
      ? [item.e.name, item.e.path, item.e.method, item.e.description]
      : [item.e.name, item.e.target, item.e.mode, item.e.description];
  return hay.some((x) => (x ?? "").toLowerCase().includes(s));
}

export function Sidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { catalog, selection, setSelection, upsert, fail, notify, reload, setView } = useStore();
  const [query, setQuery] = useState("");
  const [proto, setProto] = useState<"all" | "http" | "ndb">("all");
  const [groupModal, setGroupModal] = useState<{ mode: "create" } | { mode: "edit"; group: Group } | null>(null);
  const [removing, setRemoving] = useState<Group | null>(null);

  const items: Item[] = useMemo(
    () => [
      ...catalog.httpEndpoints.map((e) => ({ kind: "http" as const, e })),
      ...catalog.ndbEndpoints.map((e) => ({ kind: "ndb" as const, e })),
    ],
    [catalog.httpEndpoints, catalog.ndbEndpoints],
  );
  const visible = items.filter((i) => (proto === "all" || i.kind === proto) && matches(i, query));
  const count = (k: "all" | "http" | "ndb") => items.filter((i) => k === "all" || i.kind === k).length;

  const toggle = async (item: Item, on: boolean) => {
    try {
      const next = item.kind === "http" ? await api.http.toggle(item.e.id, on) : await api.ndb.toggle(item.e.id, on);
      upsert(item.kind, next);
      notify((on ? "已开启本地 Mock：" : "已切回真服透传：") + item.e.name);
    } catch (e) {
      fail(e);
    }
  };
  const batch = async (g: Group, on: boolean) => {
    try {
      await api.groups.batchToggle(g.id, on);
      await reload();
      notify("分组「" + g.name + "」已批量" + (on ? "开启 Mock" : "切回透传"));
    } catch (e) {
      fail(e);
    }
  };
  const select = (item: Item) => {
    setSelection({ kind: item.kind, id: item.e.id });
    setView("workbench");
    onClose();
  };
  const create = (kind: "http-new" | "ndb-new") => {
    setSelection(
      kind === "http-new"
        ? { kind, seed: {}, nonce: Date.now() }
        : { kind, seed: {}, nonce: Date.now() },
    );
    setView("workbench");
    onClose();
  };

  return (
    <>
      {open && <div className="drawer-scrim" onClick={onClose} />}
      <aside className={"island sidebar" + (open ? " open" : "")} aria-label="接口导航">
        <div className="row between">
          <strong className="text-14">接口导航</strong>
          <button className="btn icon ghost drawer-toggle" aria-label="关闭导航" onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>
        <label className="sr-only" htmlFor="route-search">
          检索接口
        </label>
        <input
          id="route-search"
          className="input"
          placeholder="检索 URI / 表名 / OpenAPI…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="chip-row" role="group" aria-label="协议筛选">
          {(["all", "http", "ndb"] as const).map((k) => (
            <button key={k} className={"chip" + (proto === k ? " active" : "")} aria-pressed={proto === k} onClick={() => setProto(k)}>
              {k === "all" ? "全部" : k.toUpperCase()} ({count(k)})
            </button>
          ))}
        </div>
        <div className="row">
          <button className="btn sm grow" onClick={() => create("http-new")}>
            <Icon name="plus" size={14} />
            HTTP 接口
          </button>
          <button className="btn sm grow" onClick={() => create("ndb-new")}>
            <Icon name="plus" size={14} />
            NDB 接口
          </button>
        </div>
        {catalog.groups.map((g) => {
          const inGroup = items.filter((i) => i.e.groupId === g.id);
          const shown = visible.filter((i) => i.e.groupId === g.id);
          if (!shown.length && (query || proto !== "all") ) return null;
          const enabled = inGroup.filter((i) => i.e.mockEnabled).length;
          return (
            <section key={g.id} className="stack tight" aria-label={"分组 " + g.name}>
              <div className="group-head">
                <span className="name" title={g.name}>
                  {g.name}
                </span>
                <span className="row" style={{ gap: 4, flexWrap: "nowrap" }}>
                  <span className="tabular" title="已启用 / 共">
                    {enabled}/{inGroup.length}
                  </span>
                  <button className="btn icon ghost sm" title="批量开启 Mock" aria-label={"批量开启 " + g.name} onClick={() => batch(g, true)} disabled={!inGroup.length}>
                    <Icon name="power" size={12} />
                  </button>
                  <button className="btn icon ghost sm" title="批量切回透传" aria-label={"批量关闭 " + g.name} onClick={() => batch(g, false)} disabled={!inGroup.length}>
                    <Icon name="proxy" size={12} />
                  </button>
                  {g.id !== "default" && (
                    <>
                      <button className="btn icon ghost sm" title="重命名分组" aria-label={"重命名 " + g.name} onClick={() => setGroupModal({ mode: "edit", group: g })}>
                        <Icon name="file" size={12} />
                      </button>
                      <button className="btn icon ghost sm" title="删除分组" aria-label={"删除 " + g.name} onClick={() => setRemoving(g)}>
                        <Icon name="trash" size={12} />
                      </button>
                    </>
                  )}
                </span>
              </div>
              <div className="route-list">
                {shown.map((item) => {
                  const scene = activeScene(item.e);
                  const fault = isFaultActive(item.e);
                  const active = selection && "id" in selection && selection.id === item.e.id;
                  return (
                    <div
                      key={item.e.id}
                      role="button"
                      tabIndex={0}
                      className={"route-item" + (active ? " active" : "") + (fault && item.e.mockEnabled ? " fault" : "")}
                      onClick={() => select(item)}
                      onKeyDown={(ev) => (ev.key === "Enter" || ev.key === " ") && (ev.preventDefault(), select(item))}
                      aria-current={active ? "true" : undefined}
                    >
                      <div className="route-top">
                        <span className="proto-tag">
                          {item.kind === "http" ? "HTTP " + item.e.method : "NDB " + item.e.mode}
                        </span>
                        <Switch
                          checked={item.e.mockEnabled}
                          onChange={(v) => toggle(item, v)}
                          title={item.e.mockEnabled ? "关闭后走真服透传" : "开启本地 Mock"}
                        />
                      </div>
                      <span className="route-path">{item.kind === "http" ? item.e.path : item.e.target || "（未设置目标）"}</span>
                      <span className="route-desc">{item.e.name}</span>
                      <div className="row" style={{ gap: 4 }}>
                        {!item.e.mockEnabled ? (
                          <Pill tone="proxy">[PROXY] 真服透传</Pill>
                        ) : fault ? (
                          <Pill tone="err">[ERR] {scene?.name}</Pill>
                        ) : (
                          <Pill tone="mock">[MOCK] {scene?.name}</Pill>
                        )}
                        {item.e.conditionRules.some((r) => r.enabled) && <Pill tone="indigo" icon={false}>[COND] {item.e.conditionRules.filter((r) => r.enabled).length}</Pill>}
                      </div>
                    </div>
                  );
                })}
                {!shown.length && <p className="small muted">分组内暂无接口</p>}
              </div>
            </section>
          );
        })}
        <button className="btn sm ghost" onClick={() => setGroupModal({ mode: "create" })}>
          <Icon name="plus" size={14} />
          新建分组
        </button>
      </aside>
      {groupModal && (
        <GroupModal
          group={groupModal.mode === "edit" ? groupModal.group : undefined}
          onClose={() => setGroupModal(null)}
        />
      )}
      {removing && <RemoveGroupModal group={removing} count={items.filter((i) => i.e.groupId === removing.id).length} onClose={() => setRemoving(null)} />}
    </>
  );
}

function GroupModal({ group, onClose }: { group?: Group; onClose: () => void }) {
  const { reload, fail, notify } = useStore();
  const [name, setName] = useState(group?.name ?? "");
  const [description, setDescription] = useState(group?.description ?? "");
  const save = async () => {
    try {
      if (group) await api.groups.update(group.id, { ...group, name, description });
      else await api.groups.create({ name, description });
      await reload();
      notify("分组已保存");
      onClose();
    } catch (e) {
      fail(e);
    }
  };
  return (
    <Modal
      title={group ? "编辑分组" : "新建分组"}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            取消
          </button>
          <button className="btn primary" onClick={save} disabled={!name.trim()}>
            保存
          </button>
        </>
      }
    >
      <Field label="分组名称">
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
      </Field>
      <Field label="说明">
        <input className="input" value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
    </Modal>
  );
}

function RemoveGroupModal({ group, count, onClose }: { group: Group; count: number; onClose: () => void }) {
  const { reload, fail, notify, setSelection } = useStore();
  const remove = async (strategy?: "move_default" | "cascade") => {
    try {
      await api.groups.remove(group.id, strategy ? "?strategy=" + strategy : "");
      await reload();
      if (strategy === "cascade") setSelection(null);
      notify("分组「" + group.name + "」已删除");
      onClose();
    } catch (e) {
      fail(e);
    }
  };
  return (
    <Modal
      title={"删除分组「" + group.name + "」"}
      onClose={onClose}
      footer={
        count ? (
          <>
            <button className="btn" onClick={onClose}>
              取消
            </button>
            <button className="btn" onClick={() => remove("move_default")}>
              移入默认分组后删除
            </button>
            <button className="btn danger" onClick={() => remove("cascade")}>
              连同 {count} 个接口一起删除
            </button>
          </>
        ) : (
          <>
            <button className="btn" onClick={onClose}>
              取消
            </button>
            <button className="btn danger" onClick={() => remove()}>
              删除
            </button>
          </>
        )
      }
    >
      <p className="helper">
        {count ? "该分组下还有 " + count + " 个接口，请选择处理方式。" : "分组为空，可直接删除。"}
      </p>
    </Modal>
  );
}
