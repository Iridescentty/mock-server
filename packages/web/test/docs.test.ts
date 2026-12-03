import { test } from "node:test";
import assert from "node:assert/strict";
import type { EnvelopePreset, ErrorTemplate, HttpEndpoint, NdbEndpoint } from "@mock-server/shared";
import {
  buildHttpSample,
  buildNdbQueryCall,
  summarizeFaultScenes,
  summarizeNdbFeatures,
} from "../src/state/docs.ts";

const customEnvelope: EnvelopePreset = {
  id: "custom-paged",
  name: "内部网关分页包壳",
  mode: "PAGED_CONTENT",
  mountPath: "data.items",
  skeleton: { status: "OK", code: 200 },
};

const errorTemplates: ErrorTemplate[] = [
  {
    id: "http-err-busy",
    name: "系统繁忙",
    protocol: "HTTP",
    status: 200,
    body: { code: -1, message: "系统繁忙" },
  },
  {
    id: "ndb-err-48",
    name: "库不存在!",
    protocol: "NDB",
    msg_code: -48,
    msg: "库不存在!",
  },
];

test("buildHttpSample wraps with custom envelope from ShareData and falls back to builtin envelopes", () => {
  const endpoint: HttpEndpoint = {
    id: "h1",
    name: "自定义包壳分页接口",
    groupId: "default",
    mockEnabled: true,
    method: "GET",
    path: "/custom/items",
    validateRequired: false,
    params: [],
    envelopeId: "custom-paged",
    schema: { key: "", type: "List<Object>", children: [{ key: "code", type: "String" }] },
    scenes: [
      {
        id: "normal",
        name: "默认正常回包",
        isDefault: true,
        type: "CUSTOM_DATA",
        data: [{ code: "600519.SH" }],
        page: { pageNo: 2, pageSize: 10, total: 35 },
      },
    ],
    activeSceneId: "normal",
    conditionRules: [],
  };

  assert.deepEqual(buildHttpSample(endpoint, [customEnvelope]), {
    status: "OK",
    code: 200,
    data: {
      pageNo: 2,
      pageSize: 10,
      total: 35,
      items: [{ code: "600519.SH" }],
    },
  });

  const builtinEndpoint: HttpEndpoint = { ...endpoint, envelopeId: "quote4j", scenes: [{ ...endpoint.scenes[0], page: undefined }] };
  assert.deepEqual(buildHttpSample(builtinEndpoint, [customEnvelope]), {
    code: 0,
    message: "SUCCESS",
    result: [{ code: "600519.SH" }],
  });
});

test("summarizeFaultScenes resolves ERROR_REF templates, INLINE_ERROR faults, and bound condition rules", () => {
  const httpEndpoint: HttpEndpoint = {
    id: "h2",
    name: "板块列表",
    groupId: "default",
    mockEnabled: true,
    method: "GET",
    path: "/block/limitList",
    validateRequired: true,
    params: [],
    envelopeId: "quote4j",
    schema: { key: "", type: "Object", children: [] },
    scenes: [
      { id: "normal", name: "默认正常回包", isDefault: true, type: "CUSTOM_DATA", data: {} },
      { id: "busy", name: "业务繁忙", type: "ERROR_REF", errorTemplateId: "http-err-busy", delayMs: 500, data: null },
      { id: "drop", name: "模拟断连", type: "INLINE_ERROR", inlineError: { action: "disconnect" }, data: null },
    ],
    activeSceneId: "drop",
    conditionRules: [
      {
        enabled: true,
        sceneId: "busy",
        conditions: [{ source: "query", key: "tradeDate", operator: "eq", value: "19700101" }],
      },
    ],
  };

  const rows = summarizeFaultScenes(httpEndpoint, errorTemplates);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], {
    id: "busy",
    name: "业务繁忙",
    code: "HTTP 200 · 延迟 500ms",
    summary: '{"code":-1,"message":"系统繁忙"}',
    rules: 'query.tradeDate = "19700101"',
  });
  assert.deepEqual(rows[1], {
    id: "drop",
    name: "模拟断连",
    code: "disconnect",
    summary: "服务端主动断连",
    rules: "当前默认生效",
  });

  const ndbEndpoint: NdbEndpoint = {
    id: "n1",
    name: "日K",
    groupId: "default",
    mockEnabled: true,
    mode: "SQL",
    target: "md.quote/day",
    features: { targetKeys: ["600519.SH"], whereContains: "Date >= 20260101" },
    priority: 10,
    returnAll: false,
    tableMode: "SINGLE",
    scenes: [
      { id: "normal", name: "默认", isDefault: true, type: "CUSTOM_DATA", data: { fields: [], rows: [] } as never },
      { id: "missing", name: "库不存在", type: "ERROR_REF", errorTemplateId: "ndb-err-48", data: null },
    ],
    activeSceneId: "normal",
    conditionRules: [],
  };

  const ndbRows = summarizeFaultScenes(ndbEndpoint, errorTemplates);
  assert.deepEqual(ndbRows, [
    {
      id: "missing",
      name: "库不存在",
      code: "-48",
      summary: "库不存在!",
      rules: "手动切换生效",
    },
  ]);
  assert.equal(
    buildNdbQueryCall(ndbEndpoint, ["Date", "Close"]),
    'table.query("select Date,Close from md.quote/day(600519.SH) where Date >= 20260101");',
  );
  assert.deepEqual(summarizeNdbFeatures(ndbEndpoint.features), [
    "标的主键：600519.SH",
    "WHERE 包含：Date >= 20260101",
  ]);
  assert.deepEqual(summarizeNdbFeatures({}), []);
  assert.equal(
    buildNdbQueryCall({ mode: "OPENAPI", target: "getMarketSentimentInSemiFloatLayer", features: {} }),
    'table.query("getMarketSentimentInSemiFloatLayer()");',
  );
});
