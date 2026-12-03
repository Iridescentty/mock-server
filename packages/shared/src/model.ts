export type Json =
  | null
  | string
  | number
  | boolean
  | Json[]
  | { [key: string]: Json };
export type ObjectValue = { [key: string]: Json };
export interface Named {
  id: string;
  name: string;
  description?: string;
}
export interface Group extends Named {
  order?: number;
  createdAt?: string;
  updatedAt?: string;
}
export interface Field {
  key: string;
  type:
    | "String"
    | "Number"
    | "Boolean"
    | "Null"
    | "Object"
    | "List<Object>"
    | "Array<String>"
    | "Array<Number>";
  description?: string;
  children?: Field[];
}
export interface Param {
  name: string;
  source: "query" | "header" | "path" | "body";
  type: string;
  required: boolean;
  description?: string;
  example?: Json;
}
export interface Condition {
  source:
    | Param["source"]
    | "canonicalSql"
    | "targetKeys"
    | "canonicalWhere"
    | "param";
  key: string;
  operator: "eq" | "ne" | "contains" | "empty" | "notEmpty" | "regex";
  value?: string;
}
export interface Rule {
  enabled: boolean;
  sceneId: string;
  conditions: Condition[];
}
export interface EnvelopePreset extends Named {
  mode: "MOUNT_PATH" | "COLUMNAR_FIELD_RECORD" | "PAGED_CONTENT" | "NONE";
  skeleton: ObjectValue;
  mountPath: string;
  builtin?: boolean;
}
export interface Fault {
  action?: "return" | "delay" | "disconnect" | "hang";
  delayMs?: number;
  status?: number;
  headers?: Record<string, string>;
  body?: Json;
  msg_code?: number;
  msg?: string;
}
export interface ErrorTemplate extends Named, Fault {
  protocol: "HTTP" | "NDB";
  category?: string;
  builtin?: boolean;
}
export interface EndpointScene extends Named {
  isDefault?: boolean;
  type: "CUSTOM_DATA" | "ERROR_REF" | "INLINE_ERROR";
  errorTemplateId?: string;
  inlineError?: Fault;
  data: Json;
  delayMs?: number;
  page?: Page;
}
export interface Page {
  pageNo?: number;
  pageSize?: number;
  total?: number;
}
export interface Endpoint extends Named {
  groupId: string;
  mockEnabled: boolean;
  scenes: EndpointScene[];
  activeSceneId: string;
  conditionRules: Rule[];
}
export interface HttpEndpoint extends Endpoint {
  method: string;
  path: string;
  validateRequired: boolean;
  params: Param[];
  envelopeId: string;
  schema: Field;
  source?: ObjectValue;
}
export interface NdbFeatures {
  targetKeys?: string[];
  whereContains?: string;
  exactSql?: string;
  params?: Condition[];
}
export interface NdbEndpoint extends Endpoint {
  mode: "OPENAPI" | "SQL";
  target: string;
  features: NdbFeatures;
  priority: number;
  returnAll: boolean;
  codeParam?: number;
  fieldsParam?: number;
  tableMode: "SINGLE" | "MULTI";
}
export interface SystemConfig {
  httpProxyEnabled: boolean;
  httpUpstreamUrl: string;
  ignoreTlsErrors: boolean;
  httpTimeoutMs: number;
  ndbProxyEnabled: boolean;
  ndbUpstreamUrl: string;
  ndbHandshakeTimeoutMs: number;
  ndbQueryTimeoutMs: number;
  simulateNdbLoginFail: boolean;
  eolinkUrl: string;
  eolinkAccessToken: string;
  eolinkSpaceId: string;
  eolinkProjects: { id: string; name: string }[];
}
export interface Catalog {
  groups: Group[];
  envelopes: EnvelopePreset[];
  errorTemplates: ErrorTemplate[];
  httpEndpoints: HttpEndpoint[];
  ndbEndpoints: NdbEndpoint[];
}
export interface DatabaseState extends Catalog {
  config: SystemConfig;
}
export interface CaptureLog {
  id: string;
  seq?: number;
  timestamp: string;
  protocol: "HTTP" | "NDB-SQL" | "NDB-OpenAPI";
  clientIp: string;
  target: string;
  request: Json;
  category: "mock" | "validation" | "proxy" | "error";
  status: number;
  durationMs: number;
  preview: string;
  bytes?: number;
  headers?: Record<string, string | string[]>;
  scene?: string;
  warnings?: string[];
  quiet?: boolean;
}
export interface ParseJsonRequest {
  value: Json;
  envelopeId: string;
}
export interface GenerateRowsRequest {
  fields: Field[] | NdbColumn[];
  count?: number;
}
export interface ToggleRequest {
  mockEnabled: boolean;
}
export interface ActiveSceneRequest {
  activeSceneId: string;
}
export interface ImportConfigRequest {
  config: Catalog;
  strategy: "incremental" | "overwrite";
}
export interface EolinkRequest {
  openapiJson?: ObjectValue | string;
  projectId?: string;
  branchName?: string;
  keyword?: string;
  tag?: string;
  selected?: string[];
  mergeStrategy?: "skip" | "merge" | "overwrite";
}
export interface HttpTrial {
  path: string;
  method?: string;
  headers?: Record<string, string>;
  body?: Json;
}
export interface NdbTrial {
  sql: string;
}
export interface NdbColumn {
  name: string;
  type: string;
  primaryKey?: boolean;
  description?: string;
}
export interface HumanTable {
  fields: NdbColumn[];
  rows: ObjectValue[];
  flags?: Record<string, number[]>;
  adjust?: { date: string; factor: number }[];
}
