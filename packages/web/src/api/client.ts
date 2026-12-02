import type {
  CaptureLog,
  ConfigImportEntry,
  EnvelopePreset,
  EolinkImportResult,
  EolinkPreviewItem,
  EolinkRequest,
  ErrorTemplate,
  Group,
  HealthResponse,
  HttpDraft,
  HttpEndpoint,
  HttpTrial,
  Json,
  NdbData,
  NdbDraft,
  NdbEndpoint,
  NdbWireTable,
  ParseJsonResponse,
  ShareData,
  SystemConfig,
  Catalog,
  Field,
  NdbColumn,
  ObjectValue,
} from "@mock-server/shared";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export type Fetcher = (input: string, init?: RequestInit) => Promise<Response>;

export function createClient(fetcher: Fetcher = (i, init) => fetch(i, init), base = "/admin-api") {
  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await fetcher(base + path, {
      method,
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let data: unknown = text;
    if ((res.headers.get("content-type") ?? "").includes("json") && text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    }
    if (!res.ok) {
      const message =
        data && typeof data === "object" && "message" in data
          ? String((data as { message: unknown }).message)
          : "请求失败（" + res.status + "）";
      throw new ApiError(res.status, message);
    }
    return data as T;
  }
  const crud = <T extends { id: string }>(resource: string) => ({
    list: () => call<T[]>("GET", "/" + resource),
    create: (item: Partial<T>) => call<T>("POST", "/" + resource, item),
    update: (id: string, item: Partial<T>) =>
      call<T>("PUT", "/" + resource + "/" + encodeURIComponent(id), item),
    remove: (id: string, query = "") =>
      call<{ ok: true }>("DELETE", "/" + resource + "/" + encodeURIComponent(id) + query),
  });
  return {
    call,
    health: () => call<HealthResponse>("GET", "/health"),
    config: {
      get: () => call<SystemConfig>("GET", "/system-config"),
      update: (patch: Partial<SystemConfig>) => call<SystemConfig>("PUT", "/system-config", patch),
    },
    groups: {
      ...crud<Group>("groups"),
      batchToggle: (id: string, mockEnabled: boolean) =>
        call<{ ok: true }>("POST", "/groups/" + encodeURIComponent(id) + "/batch-toggle", { mockEnabled }),
    },
    envelopes: crud<EnvelopePreset>("envelopes"),
    errorTemplates: crud<ErrorTemplate>("error-templates"),
    http: {
      ...crud<HttpEndpoint>("http-endpoints"),
      toggle: (id: string, mockEnabled: boolean) =>
        call<HttpEndpoint>("PATCH", "/http-endpoints/" + encodeURIComponent(id) + "/toggle", { mockEnabled }),
      activeScene: (id: string, activeSceneId: string) =>
        call<HttpEndpoint>("PATCH", "/http-endpoints/" + encodeURIComponent(id) + "/active-scene", {
          activeSceneId,
        }),
      parseJson: (value: Json, envelopeId: string) =>
        call<ParseJsonResponse>("POST", "/http-endpoints/parse-json", { value, envelopeId }),
    },
    ndb: {
      ...crud<NdbEndpoint>("ndb-endpoints"),
      toggle: (id: string, mockEnabled: boolean) =>
        call<NdbEndpoint>("PATCH", "/ndb-endpoints/" + encodeURIComponent(id) + "/toggle", { mockEnabled }),
      activeScene: (id: string, activeSceneId: string) =>
        call<NdbEndpoint>("PATCH", "/ndb-endpoints/" + encodeURIComponent(id) + "/active-scene", {
          activeSceneId,
        }),
      previewWire: (tableMode: "SINGLE" | "MULTI", data: NdbData) =>
        call<Record<string, unknown>>("POST", "/ndb-endpoints/preview-wire", { tableMode, data }),
    },
    mockRows: (fields: Field[] | NdbColumn[], count: number) =>
      call<ObjectValue[]>("POST", "/mock-gen/rows", { fields, count }),
    capture: {
      list: (query = "") => call<CaptureLog[]>("GET", "/capture/logs" + query),
      clear: () => call<{ ok: true }>("DELETE", "/capture/logs"),
      toMock: (id: string) =>
        call<HttpEndpoint | NdbEndpoint>("POST", "/capture/" + encodeURIComponent(id) + "/to-mock", {}),
    },
    record: {
      http: (trial: HttpTrial) => call<HttpDraft>("POST", "/record/http", trial),
      ndb: (sql: string) => call<NdbDraft>("POST", "/record/ndb", { sql }),
    },
    debug: {
      http: (trial: HttpTrial) =>
        call<{ status: number; headers: Record<string, string>; body: Json }>("POST", "/debug/http", trial),
      ndb: (sql: string) => call<{ table: NdbWireTable }>("POST", "/debug/ndb", { sql }),
    },
    eolink: {
      preview: async (req: EolinkRequest) =>
        (await call<{ items: EolinkPreviewItem[] }>("POST", "/eolink/preview", req)).items,
      import: async (req: EolinkRequest) =>
        (await call<{ items: EolinkImportResult[] }>("POST", "/eolink/import", req)).items,
    },
    transfer: {
      exportConfig: (groupIds?: string[]) => call<Catalog>("POST", "/config/export", { groupIds }),
      preview: (config: Catalog, strategy: "incremental" | "overwrite") =>
        call<ConfigImportEntry[]>("POST", "/config/import-preview", { config, strategy }),
      importConfig: (config: Catalog, strategy: "incremental" | "overwrite") =>
        call<ConfigImportEntry[]>("POST", "/config/import", { config, strategy }),
      markdown: (query = "") => call<string>("GET", "/docs/markdown" + query),
    },
    shareData: () => call<ShareData>("GET", "/docs/share-data"),
  };
}

export type Client = ReturnType<typeof createClient>;
export const api = createClient();
