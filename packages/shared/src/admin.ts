import type {
  EndpointScene,
  Field,
  Group,
  EnvelopePreset,
  HttpEndpoint,
  NdbEndpoint,
  ErrorTemplate,
  HumanTable,
  Json,
  ObjectValue,
  Page,
  Param,
} from "./model.js";
export interface GatewayPorts {
  admin: number;
  http: number;
  ndb: number;
}
export interface HealthResponse {
  status: "ok";
  ports: GatewayPorts;
  publicPorts?: { http: number; ndb: number };
  addresses?: { http: string; ndb: string };
}
export interface ParseJsonResponse {
  data: Json;
  schema: Field;
  conflict: boolean;
  outerChanged: boolean;
  page?: Page;
}
export type NdbData = HumanTable | { tables: Record<string, HumanTable> };
export interface PreviewWireRequest {
  tableMode: "SINGLE" | "MULTI";
  data: NdbData;
}
export interface NdbWireInfo {
  type: string;
  rank: string;
  compressed: number | string;
  mode: string;
  begin: number;
  thisBegin: number;
  rows: number;
  totalRows: number;
  msg?: string;
  msg_code?: number;
}
export interface NdbWireTable {
  info: NdbWireInfo;
  field?: Json[][];
  data?: Json[][];
  flgs?: number[][];
  adjust?: number[][];
  factor?: { table: NdbWireTable };
}
export interface HttpDraft {
  name: string;
  method: string;
  path: string;
  envelopeId: string;
  schema: Field;
  scenes: EndpointScene[];
  activeSceneId: string;
}
export interface NdbDraft {
  name: string;
  target: string;
  mode: "SQL" | "OPENAPI";
  tableMode: "SINGLE" | "MULTI";
  data: NdbData;
}
export interface EolinkPreviewItem {
  name: string;
  method: string;
  path: string;
  params: Param[];
  schema: Field;
  envelopeId: string;
  groupName: string;
  description: string;
  source: ObjectValue;
  exists: boolean;
}
export interface EolinkImportResult {
  id: string;
  action: "skip" | "merge" | "overwrite" | "create";
  resets?: string[];
}
export interface EolinkPreviewResponse {
  items: EolinkPreviewItem[];
}
export interface EolinkImportResponse {
  items: EolinkImportResult[];
}
export interface ConfigImportEntry {
  kind:
    | "groups"
    | "envelopes"
    | "errorTemplates"
    | "httpEndpoints"
    | "ndbEndpoints";
  name: string;
  action: "create" | "skip" | "update";
}
export interface ShareData {
  envelopes: EnvelopePreset[];
  errorTemplates: ErrorTemplate[];
  markdown: string;
  httpEndpoints: HttpEndpoint[];
  ndbEndpoints: NdbEndpoint[];
  addresses: { http: string; ndb: string };
}
export interface AdminResources {
  groups: Group;
  envelopes: EnvelopePreset;
  "error-templates": ErrorTemplate;
  "http-endpoints": HttpEndpoint;
  "ndb-endpoints": NdbEndpoint;
}
