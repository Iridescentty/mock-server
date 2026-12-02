import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import type {
  EnvelopePreset,
  ErrorTemplate,
  Group,
  HealthResponse,
  HttpEndpoint,
  NdbEndpoint,
  SystemConfig,
} from "@mock-server/shared";
import { api } from "../api/client.ts";
import { THEME_KEY, resolveTheme, type Theme } from "./scenes.ts";

export type View = "workbench" | "templates" | "eolink" | "settings";
export type Selection =
  | { kind: "http" | "ndb"; id: string }
  | { kind: "http-new"; seed: Partial<HttpEndpoint>; nonce: number }
  | { kind: "ndb-new"; seed: Partial<NdbEndpoint>; nonce: number }
  | null;

export interface ToastItem {
  id: number;
  text: string;
  tone?: "warn" | "err";
}

interface Catalog {
  groups: Group[];
  envelopes: EnvelopePreset[];
  errorTemplates: ErrorTemplate[];
  httpEndpoints: HttpEndpoint[];
  ndbEndpoints: NdbEndpoint[];
}

const emptyCatalog: Catalog = { groups: [], envelopes: [], errorTemplates: [], httpEndpoints: [], ndbEndpoints: [] };

function useStoreValue() {
  const [catalog, setCatalog] = useState<Catalog>(emptyCatalog);
  const [config, setConfig] = useState<SystemConfig | null>(null);
  const [health, setHealth] = useState<{ data: HealthResponse | null; latency: number | null }>({
    data: null,
    latency: null,
  });
  const [selection, setSelection] = useState<Selection>(null);
  const [view, setView] = useState<View>("workbench");
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [theme, setThemeState] = useState<Theme>(() =>
    resolveTheme(typeof localStorage === "undefined" ? null : localStorage.getItem(THEME_KEY)),
  );

  const notify = useCallback((text: string, tone?: ToastItem["tone"]) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-3), { id, text, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === "err" ? 6000 : 3600);
  }, []);

  const fail = useCallback((e: unknown) => notify((e as Error).message || String(e), "err"), [notify]);

  const reload = useCallback(async () => {
    const [groups, envelopes, errorTemplates, httpEndpoints, ndbEndpoints] = await Promise.all([
      api.groups.list(),
      api.envelopes.list(),
      api.errorTemplates.list(),
      api.http.list(),
      api.ndb.list(),
    ]);
    setCatalog({ groups, envelopes, errorTemplates, httpEndpoints, ndbEndpoints });
    return { groups, envelopes, errorTemplates, httpEndpoints, ndbEndpoints };
  }, []);

  const reloadConfig = useCallback(async () => setConfig(await api.config.get()), []);

  const ping = useCallback(async () => {
    const t0 = performance.now();
    try {
      const data = await api.health();
      setHealth({ data, latency: Math.round(performance.now() - t0) });
    } catch {
      setHealth({ data: null, latency: null });
    }
  }, []);

  useEffect(() => {
    Promise.all([reload(), reloadConfig(), ping()])
      .catch(fail)
      .finally(() => setLoaded(true));
    const timer = setInterval(ping, 15000);
    return () => clearInterval(timer);
  }, [reload, reloadConfig, ping, fail]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      /* storage may be unavailable in private mode */
    }
  }, [theme]);

  const upsert = useCallback((kind: "http" | "ndb", item: HttpEndpoint | NdbEndpoint) => {
    setCatalog((c) => {
      const key = kind === "http" ? "httpEndpoints" : "ndbEndpoints";
      const list = c[key] as (HttpEndpoint | NdbEndpoint)[];
      const next = list.some((x) => x.id === item.id)
        ? list.map((x) => (x.id === item.id ? item : x))
        : [...list, item];
      return { ...c, [key]: next };
    });
  }, []);

  return {
    catalog,
    config,
    setConfig,
    health,
    selection,
    setSelection,
    view,
    setView,
    toasts,
    notify,
    fail,
    reload,
    reloadConfig,
    upsert,
    loaded,
    theme,
    toggleTheme: () => setThemeState((t) => (t === "dark" ? "light" : "dark")),
  };
}

export type Store = ReturnType<typeof useStoreValue>;
const Ctx = createContext<Store | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const value = useStoreValue();
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore() {
  const v = useContext(Ctx);
  if (!v) throw Error("StoreProvider missing");
  return v;
}

export function gatewayAddresses(ports?: { http: number; ndb: number }) {
  const host = typeof location === "undefined" ? "127.0.0.1" : location.hostname || "127.0.0.1";
  return {
    http: "http://" + host + ":" + (ports?.http ?? 3001),
    ndb: "ws://" + host + ":" + (ports?.ndb ?? 3002),
  };
}

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
}
