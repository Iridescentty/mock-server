// Seeds a running admin API with representative HTTP / NDB endpoints for UI audits.
// Usage: node test/e2e/seed.mjs [adminBase]
const base = process.argv[2] ?? "http://127.0.0.1:3000";

async function call(method, path, body) {
  const res = await fetch(base + "/admin-api" + path, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  if (!res.ok) throw Error(method + " " + path + " → " + res.status + " " + data.message);
  return data;
}

const groups = await call("GET", "/groups");
let block = groups.find((g) => g.name === "板块行情组");
block ??= await call("POST", "/groups", { name: "板块行情组" });
let ndbGroup = groups.find((g) => g.name === "ncloud 客户端组");
ndbGroup ??= await call("POST", "/groups", { name: "ncloud 客户端组" });

const existing = await call("GET", "/http-endpoints");
if (!existing.some((e) => e.path === "/block/limitList")) {
  const rows = [
    { code: "600519.SH", name: "贵州茅台", block: "白酒龙头", pre: "1520.00", last: "1672.00", chg: "+10.00%" },
    { code: "300750.SZ", name: "宁德时代", block: "固态电池", pre: "248.50", last: "273.35", chg: "+10.00%" },
    { code: "000001.SZ", name: "平安银行", block: "股份制银行", pre: "11.72", last: "10.55", chg: "-9.98%" },
  ];
  const normal = { id: "normal", name: "默认正常回包", isDefault: true, type: "CUSTOM_DATA", data: { tradeDate: "20261202", count: 3, list: rows } };
  await call("POST", "/http-endpoints", {
    name: "涨跌停板块成份股列表",
    groupId: block.id,
    method: "GET",
    path: "/block/limitList",
    envelopeId: "quote4j",
    validateRequired: true,
    params: [{ name: "tradeDate", source: "query", type: "string", required: true, description: "交易日", example: "20261202" }],
    schema: {
      key: "",
      type: "Object",
      children: [
        { key: "tradeDate", type: "String" },
        { key: "count", type: "Number" },
        {
          key: "list",
          type: "List<Object>",
          children: ["code", "name", "block", "pre", "last", "chg"].map((key) => ({ key, type: "String" })),
        },
      ],
    },
    scenes: [
      normal,
      { id: "busy", name: "业务通用失败", type: "ERROR_REF", errorTemplateId: "http-200-0-业务通用失败", data: null },
    ],
    activeSceneId: "normal",
    conditionRules: [
      { enabled: true, sceneId: "busy", conditions: [{ source: "query", key: "tradeDate", operator: "eq", value: "19700101" }] },
    ],
  });
  await call("POST", "/http-endpoints", {
    name: "热门板块分页",
    groupId: block.id,
    method: "GET",
    path: "/quote/blockHot/v2/query",
    envelopeId: "paged",
    params: [],
    scenes: [
      {
        id: "normal",
        name: "默认正常回包",
        isDefault: true,
        type: "CUSTOM_DATA",
        data: [
          { blockCode: "BK0477", blockName: "白酒", pctChg: "+3.21%" },
          { blockCode: "BK1173", blockName: "固态电池", pctChg: "-1.08%" },
        ],
      },
      { id: "err500", name: "服务端内部异常", type: "ERROR_REF", errorTemplateId: "http-500-0-服务端内部异常", data: null },
    ],
    activeSceneId: "err500",
    conditionRules: [],
  });
}

const ndb = await call("GET", "/ndb-endpoints");
if (!ndb.some((e) => e.target === "md.quote/day")) {
  await call("POST", "/ndb-endpoints", {
    name: "个股日 K 线 + 复权",
    groupId: ndbGroup.id,
    mode: "SQL",
    target: "md.quote/day",
    features: { targetKeys: ["600519.SH"] },
    tableMode: "SINGLE",
    data: {
      fields: [
        { name: "Date", type: "dd" },
        { name: "Open", type: "x2" },
        { name: "High", type: "x2" },
        { name: "Low", type: "x2" },
        { name: "Close", type: "x2" },
        { name: "Volume", type: "i2" },
      ],
      rows: [
        { Date: "20261127", Open: 1501.2, High: 1530, Low: 1490.5, Close: 1520, Volume: 3120000 },
        { Date: "20261130", Open: 1522, High: 1561.8, Low: 1518, Close: 1555.6, Volume: 4410000 },
        { Date: "20261201", Open: 1560, High: 1672, Low: 1558, Close: 1672, Volume: 6980000 },
      ],
      adjust: [{ date: "20260620", factor: 1.023456 }],
    },
  });
  await call("POST", "/ndb-endpoints", {
    name: "半浮层市场情绪多子表",
    groupId: ndbGroup.id,
    mode: "OPENAPI",
    target: "getMarketSentimentInSemiFloatLayer",
    tableMode: "MULTI",
    data: {
      tables: {
        Trend: {
          fields: [
            { name: "Time", type: "tm" },
            { name: "Up", type: "i0" },
            { name: "Down", type: "i0" },
          ],
          rows: [
            { Time: "09:31", Up: 2810, Down: 1902 },
            { Time: "09:32", Up: 2955, Down: 1788 },
          ],
        },
        Today: {
          fields: [
            { name: "LimitUp", type: "i0" },
            { name: "LimitDown", type: "i0" },
            { name: "Sentiment", type: "x2!" },
          ],
          rows: [{ LimitUp: 86, LimitDown: 7, Sentiment: 72.5 }],
        },
      },
    },
  });
}
const templates = await call("GET", "/error-templates");
let custom = templates.find((t) => t.name === "自定义-48");
custom ??= await call("POST", "/error-templates", { name: "自定义-48", protocol: "NDB", msg_code: -48, msg: "库不存在!" });
const day = (await call("GET", "/ndb-endpoints")).find((e) => e.target === "md.quote/day");
if (day && !day.scenes.some((s) => s.errorTemplateId === custom.id))
  await call("PUT", "/ndb-endpoints/" + day.id, {
    ...day,
    scenes: [...day.scenes, { id: "lib-missing", name: "库不存在", type: "ERROR_REF", errorTemplateId: custom.id, data: null }],
  });
console.log("seeded", base);
