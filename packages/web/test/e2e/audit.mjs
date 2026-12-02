// Headless Chrome (CDP) audit of the running workbench and share page.
// Usage: node test/e2e/audit.mjs [adminBase] [shotsDir]
// Requires a server seeded by seed.mjs and a local Chrome / Chromium binary (CHROME_BIN overrides).
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { tmpdir } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";

const base = process.argv[2] ?? "http://127.0.0.1:3000";
const shots = resolve(process.argv[3] ?? "shots");
const chromeBin = process.env.CHROME_BIN ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const port = 9300 + Math.floor(Math.random() * 500);
const profile = resolve(tmpdir(), "ms-audit-" + port);
mkdirSync(shots, { recursive: true });

const chrome = spawn(
  chromeBin,
  [
    "--headless=new",
    "--remote-debugging-port=" + port,
    "--user-data-dir=" + profile,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-gpu",
    "--hide-scrollbars",
    "--window-size=1280,900",
    "about:blank",
  ],
  { stdio: "ignore" },
);

async function json(path, method = "GET") {
  for (let i = 0; i < 50; i++) {
    try {
      const r = await fetch("http://127.0.0.1:" + port + path, { method });
      if (r.ok) return r.json();
    } catch {
      /* not ready yet */
    }
    await sleep(200);
  }
  throw Error("Chrome DevTools endpoint unavailable");
}

await json("/json/version");
const target = await json("/json/new?about:blank", "PUT");
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((ok, fail) => ((ws.onopen = ok), (ws.onerror = fail)));
let seq = 0;
const pending = new Map();
const listeners = [];
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { ok, fail } = pending.get(msg.id);
    pending.delete(msg.id);
    msg.error ? fail(Error(msg.error.message)) : ok(msg.result);
  } else if (msg.method) listeners.forEach((l) => l(msg));
};
const send = (method, params = {}) =>
  new Promise((ok, fail) => {
    const id = ++seq;
    pending.set(id, { ok, fail });
    ws.send(JSON.stringify({ id, method, params }));
  });

const consoleErrors = [];
listeners.push((m) => {
  if (m.method === "Runtime.exceptionThrown") consoleErrors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error")
    consoleErrors.push(m.params.args.map((a) => a.value ?? a.description).join(" "));
  if (m.method === "Log.entryAdded" && m.params.entry.level === "error" && !/fonts\.(googleapis|gstatic)/.test(m.params.entry.url ?? ""))
    consoleErrors.push(m.params.entry.text + " " + (m.params.entry.url ?? ""));
});
await send("Page.enable");
await send("Runtime.enable");
await send("Log.enable");
await send("Browser.grantPermissions", { permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"], origin: base }).catch(() => {});

async function evaluate(expression) {
  const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
}
async function waitFor(expression, timeout = 8000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    if (await evaluate(expression).catch(() => false)) return true;
    await sleep(100);
  }
  throw Error("timeout waiting for: " + expression);
}
async function navigate(path) {
  await send("Page.navigate", { url: base + path });
  await waitFor("document.readyState === 'complete' && !!document.querySelector('#root > *')");
  await evaluate("document.fonts.ready.then(() => true)");
  await sleep(400);
}
async function viewport(width) {
  await send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width < 500 });
}
async function shot(name, full = true) {
  await sleep(350);
  if (!full) {
    const { data } = await send("Page.captureScreenshot", { format: "png" });
    writeFileSync(resolve(shots, name + ".png"), Buffer.from(data, "base64"));
    return name + ".png";
  }
  const { cssContentSize } = await send("Page.getLayoutMetrics");
  const height = Math.min(Math.ceil(cssContentSize.height), 6000);
  const width = Math.ceil(cssContentSize.width);
  const { data } = await send("Page.captureScreenshot", {
    format: "png",
    captureBeyondViewport: true,
    clip: { x: 0, y: 0, width, height, scale: 1 },
  });
  writeFileSync(resolve(shots, name + ".png"), Buffer.from(data, "base64"));
  return name + ".png";
}

const helpers = `
  window.__q = (sel, text) => [...document.querySelectorAll(sel)].find((el) => !text || el.textContent.includes(text));
  window.__click = (sel, text) => { const el = window.__q(sel, text); if (!el) throw Error('missing ' + sel + ' ' + (text||'')); el.click(); return true; };
  window.__type = (el, value) => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
    return true;
  };
  window.__toast = (text) => [...document.querySelectorAll('.toast')].some((t) => t.textContent.includes(text));
  true;
`;

const styleAudit = `(() => {
  const root = document.documentElement;
  const cs = (el) => getComputedStyle(el);
  const all = [...document.querySelectorAll('body *')];
  const gradients = all.filter((el) => /gradient/i.test(cs(el).backgroundImage)).length;
  const banned = all.filter((el) => /\\b(Inter|Roboto|Space Grotesk)\\b/.test(cs(el).fontFamily)).length;
  const heading = document.querySelector('h1, h2, .brand');
  const mono = document.querySelector('code, pre, .mono');
  const cells = [...document.querySelectorAll('td')];
  const radius = (sel) => { const el = document.querySelector(sel); return el ? cs(el).borderTopLeftRadius : null; };
  const vars = Object.fromEntries(['--paper-canvas','--paper-sheet','--ink-primary','--indigo','--ochre-fg','--teal-fg','--rose-fg','--emerald-fg'].map((v) => [v, cs(root).getPropertyValue(v).trim()]));
  return {
    theme: root.dataset.theme,
    scrollWidth: root.scrollWidth,
    clientWidth: root.clientWidth,
    noHorizontalScroll: root.scrollWidth <= root.clientWidth,
    bodyFont: cs(document.body).fontFamily,
    headingFont: heading ? cs(heading).fontFamily : null,
    monoFont: mono ? cs(mono).fontFamily : null,
    tabularCells: cells.length ? cells.every((td) => cs(td).fontVariantNumeric.includes('tabular-nums')) : null,
    cellCount: cells.length,
    gradients,
    bannedFonts: banned,
    radii: { island: radius('.island'), card: radius('.pane, .card, .code-block'), control: radius('.btn') },
    vars,
    bodyBackground: cs(document.body).backgroundColor,
  };
})()`;

const expectVars = {
  light: { "--paper-canvas": "#f6f8fb", "--paper-sheet": "#ffffff", "--ink-primary": "#141c2b", "--indigo": "#3730a3" },
  dark: { "--paper-canvas": "#0e121b", "--paper-sheet": "#151b28", "--ink-primary": "#e6ecf5", "--indigo": "#6366f1" },
};

const report = { base, startedAt: new Date().toISOString(), matrix: [], flows: [], consoleErrors };
const failures = [];
const check = (name, ok, detail) => {
  report.flows.push({ name, ok: !!ok, detail });
  if (!ok) failures.push(name + (detail ? " → " + JSON.stringify(detail) : ""));
};

async function setTheme(theme) {
  await evaluate("localStorage.setItem('mock-server.theme', '" + theme + "'); true");
}

async function openFirstEndpoint() {
  await evaluate(helpers);
  await waitFor("!!window.__q('.route-item', '/block/limitList')");
  await evaluate("window.__click('.route-item', '/block/limitList')");
  await waitFor("!!document.querySelector('.editor .grid')");
}

try {
  // Matrix: 3 viewports x 2 themes x 2 pages.
  await viewport(1280);
  await navigate("/");
  for (const theme of ["light", "dark"]) {
    for (const width of [1280, 768, 375]) {
      await viewport(width);
      await setTheme(theme);
      await navigate("/");
      await openFirstEndpoint();
      await sleep(300);
      const ws = await evaluate(styleAudit);
      const file = await shot("3-workbench-" + width + "-" + theme);
      report.matrix.push({ page: "/", width, theme, file, ...ws });
      await navigate("/docs/share");
      await waitFor("!!document.querySelector('.doc-section')");
      const ss = await evaluate(styleAudit);
      const file2 = await shot("3-share-" + width + "-" + theme);
      report.matrix.push({ page: "/docs/share", width, theme, file: file2, ...ss });
    }
  }
  for (const m of report.matrix) {
    const tag = m.page + " " + m.width + "px " + m.theme;
    if (!m.noHorizontalScroll) failures.push(tag + " horizontal overflow " + m.scrollWidth + ">" + m.clientWidth);
    if (m.theme !== (m.file.includes("dark") ? "dark" : "light")) failures.push(tag + " theme not applied");
    if (!/Instrument Sans/.test(m.bodyFont)) failures.push(tag + " body font " + m.bodyFont);
    if (!/Bricolage Grotesque/.test(m.headingFont ?? "")) failures.push(tag + " heading font " + m.headingFont);
    if (!/IBM Plex Mono/.test(m.monoFont ?? "")) failures.push(tag + " mono font " + m.monoFont);
    if (m.tabularCells === false) failures.push(tag + " cells without tabular-nums");
    if (m.gradients || m.bannedFonts) failures.push(tag + " gradients/banned fonts " + m.gradients + "/" + m.bannedFonts);
    for (const [k, v] of Object.entries(expectVars[m.theme])) if (m.vars[k] !== v) failures.push(tag + " " + k + "=" + m.vars[k]);
    if (m.radii.island !== "12px" || m.radii.control !== "6px") failures.push(tag + " radii " + JSON.stringify(m.radii));
  }

  // Interactive flows at desktop width, light theme.
  const customEnv = await fetch(base + "/admin-api/envelopes", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      name: "Payload 列表包壳",
      mode: "MOUNT_PATH",
      mountPath: "payload.items",
      skeleton: { ok: true },
    }),
  }).then((r) => r.json());
  await viewport(1280);
  await setTheme("light");
  await navigate("/");
  await evaluate(helpers);
  await waitFor("!!window.__q('.route-item')");

  await evaluate("window.__click('.gateway-pill', 'HTTP')");
  check("顶栏地址复制", await waitFor("window.__toast('已复制')").catch(() => false));

  await evaluate("window.__click('.chip', 'NDB')");
  const ndbOnly = await evaluate("[...document.querySelectorAll('.route-item .proto-tag')].every((t) => t.textContent.startsWith('NDB'))");
  await evaluate("window.__type(document.querySelector('#route-search'), 'day')");
  const searchCount = await evaluate("document.querySelectorAll('.route-item').length");
  await evaluate("window.__type(document.querySelector('#route-search'), ''); window.__click('.chip', '全部')");
  check("分组筛选与检索", ndbOnly && searchCount === 1, { ndbOnly, searchCount });

  await evaluate("window.__click('button[aria-label^=\"批量关闭 板块行情组\"]')");
  const proxied = await waitFor("[...document.querySelectorAll('section[aria-label=\"分组 板块行情组\"] .route-item')].every((r) => r.textContent.includes('[PROXY]'))").catch(() => false);
  await evaluate("window.__click('button[aria-label^=\"批量开启 板块行情组\"]')");
  const restored = await waitFor("![...document.querySelectorAll('section[aria-label=\"分组 板块行情组\"] .route-item')].some((r) => r.textContent.includes('[PROXY]'))").catch(() => false);
  check("分组批量启停", proxied && restored);

  const faultItem = await evaluate(`(() => { const el = window.__q('.route-item.fault', '/quote/blockHot'); return el ? getComputedStyle(el).borderTopColor : null; })()`);
  check("异常激活场景醒目高亮", !!faultItem, { border: faultItem });

  await openFirstEndpoint();
  await evaluate("window.__type(document.querySelector('input[aria-label=\"name 第 1 行\"]'), '茅台测试')");
  const synced = await waitFor("document.querySelector('textarea[aria-label=\"响应 JSON\"]').value.includes('茅台测试')").catch(() => false);
  check("HTTP 表格 → 右侧 JSON 实时同步", synced);

  await evaluate("window.__click('button', '证券行情一键仿真造数')");
  const generated = await waitFor("window.__toast('行金融自洽行情数据')").catch(() => false);
  check("行情一键造数", generated);

  await evaluate(`window.__type(document.querySelector('textarea[aria-label="响应 JSON"]'), JSON.stringify([{ code: 'AUDIT.SH', last: '9.98' }]))`);
  await evaluate("window.__click('button', '同步到表格')");
  const conflictShown = await waitFor("!!window.__q('.modal h2', '包壳冲突')").catch(() => false);
  if (conflictShown) await shot("3-flow-envelope-conflict-1280-light", false);
  if (conflictShown) await evaluate("window.__click('.modal button', '切换为')");
  const reparsed = await waitFor("!!document.querySelector('input[aria-label=\"code 第 1 行\"]') && document.querySelector('input[aria-label=\"code 第 1 行\"]').value === 'AUDIT.SH' && [...document.querySelectorAll('.editor select')].find((s) => [...s.options].some((o) => o.value === 'columnar'))?.value === 'none'").catch(() => false);
  const envelope = await evaluate("[...document.querySelectorAll('.editor select')].find((s) => [...s.options].some((o) => o.value === 'columnar'))?.value");
  check("JSON → 表格反解析与包壳冲突二选一", conflictShown && reparsed && envelope === "none", { conflictShown, reparsed, envelope });

  const envSelect = "[...document.querySelectorAll('.editor select')].find((s) => [...s.options].some((o) => o.value === 'columnar'))";
  await evaluate(`window.__type(${envSelect}, ${JSON.stringify(customEnv.id)})`);
  await evaluate(
    `window.__type(document.querySelector('textarea[aria-label="响应 JSON"]'), JSON.stringify({ code: 0, message: 'SUCCESS', result: { symbol: '600519.SH' } }))`,
  );
  await evaluate("window.__click('button', '同步到表格')");
  const customConflict = await waitFor(
    "!!window.__q('.modal h2', '包壳冲突') && !!window.__q('.modal button', '切换为「无包壳」')",
  ).catch(() => false);
  if (customConflict) await evaluate("window.__click('.modal button', '切换为「无包壳」')");
  const rootPreserved = await waitFor(
    `(() => {
      const sel = ${envSelect};
      const rows = [...document.querySelectorAll('table[aria-label="对象字段"] tbody tr td:first-child')].map((td) => td.textContent.trim());
      const jsonVal = document.querySelector('textarea[aria-label="响应 JSON"]')?.value ?? '';
      return sel?.value === 'none' && rows.join(',') === 'code,message,result' && jsonVal.includes('"symbol": "600519.SH"');
    })()`,
  ).catch(() => false);
  check(
    "自定义 payload.items 包壳粘贴 quote4j 切换无包壳保留根结构",
    customConflict && rootPreserved,
    { customConflict, rootPreserved },
  );

  const sceneSelect = "document.querySelector('select[aria-label=\"当前默认生效场景\"]')";
  await evaluate(`window.__type(${sceneSelect}, [...${sceneSelect}.options].find((o) => o.textContent.includes('业务通用失败')).value)`);
  const hint = await waitFor("window.__toast('优先返回 400')").catch(() => false);
  await evaluate(`window.__type(${sceneSelect}, [...${sceneSelect}.options].find((o) => o.textContent.includes('默认正常回包')).value)`);
  check("必填校验 + 异常场景优先 400 轻提示", hint);

  await evaluate("window.__click('.sub-tab', '多场景与条件规则')");
  const rules = await evaluate("document.querySelectorAll('.rule-card').length");
  await evaluate("window.__click('.sub-tab', '入参定义')");
  const params = await evaluate("!!document.querySelector('table[aria-label=\"入参定义\"] input[aria-label=\"参数名\"]')");
  check("HTTP 三页签编辑", rules >= 3 && params, { rules, params });

  await evaluate("window.__type(document.querySelector('input[aria-label=\"接口名称\"]'), '涨跌停板块成份股列表')");
  await evaluate("window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true }))");
  check("Cmd/Ctrl+S 保存", await waitFor("window.__toast('已保存')").catch(() => false));

  await evaluate("window.__click('button', '在线试调')");
  await waitFor("!!window.__q('.modal h2', '在线试调')");
  await evaluate("window.__click('.modal button', '发送')");
  const trial = await waitFor("!!window.__q('.modal .pill', 'HTTP 200')").catch(() => false);
  await evaluate("window.__click('.modal button[aria-label=\"关闭\"]')");
  check("HTTP 在线试调", trial);

  await evaluate("window.__click('.route-item', 'md.quote/day')");
  await waitFor("!!document.querySelector('pre[aria-label=\"线缆帧预览\"]')");
  const wire = await waitFor("document.querySelector('pre[aria-label=\"线缆帧预览\"]').textContent.includes('factor')").catch(() => false);
  await evaluate("window.__click('button[aria-label=\"删除列 Close\"]')");
  const adjustBlock = await waitFor("!!window.__q('.notice.err', '缺少 Close')").catch(() => false);
  check("NDB 表格 + 线缆透镜 + 复权前置拦截", wire && adjustBlock, { wire, adjustBlock });

  await evaluate("window.__click('.route-item', 'getMarketSentiment')");
  await waitFor("!!window.__q('.sub-tab', 'Trend')");
  const multi = await evaluate("!!window.__q('.sub-tab', 'Today')");
  await evaluate("window.__click('.sub-tab', '匹配规则')");
  const match = await evaluate("!!window.__q('.field span', '细分特征') || !!window.__q('h3', '细分特征')");
  check("NDB 多子表与三页签", multi && match, { multi, match });

  await fetch(base.replace(":3000", ":3001") + "/block/limitList?tradeDate=20261202");
  const captured = await waitFor("!!window.__q('table[aria-label=\"抓包日志\"] td', '/block/limitList')").catch(() => false);
  await evaluate("window.__click('button', '折叠抓包台')");
  const collapsed = await waitFor("!!document.querySelector('.dock-body.collapsed')").catch(() => false);
  await evaluate("window.__click('button', '展开抓包台')");
  check("底部可折叠 SSE 抓包台", captured && collapsed, { captured, collapsed });
  await shot("3-flow-ndb-multi-1280-light");

  await evaluate("window.__click('.nav-tab', '错误模板与包壳')");
  await waitFor("!!window.__q('.card', '库不存在')");
  await evaluate("window.__click('button[aria-label=\"删除模板 自定义-48\"]')");
  const detach = await waitFor("!!window.__q('.modal h2', '正在被引用')").catch(() => false);
  if (detach) await evaluate("window.__click('.modal button', '解绑为内联副本')");
  const detached = await waitFor("window.__toast('内联副本')").catch(() => false);
  await evaluate("window.__click('.sub-tab', 'HTTP 响应包壳')");
  const envelopes = await evaluate("document.querySelectorAll('.card').length");
  check("错误模板与包壳管理（引用降级转内联）", detach && detached && envelopes >= 4, { detach, detached, envelopes });
  await shot("3-templates-1280-light");

  await evaluate("window.__click('.nav-tab', 'Eolink 导入')");
  await evaluate("window.__click('.sub-tab', '直传 OpenAPI')");
  await evaluate(`window.__type(document.querySelector('textarea[aria-label="OpenAPI JSON"]'), JSON.stringify({ openapi: '3.0.0', info: { title: 'demo', version: '1' }, paths: { '/quote/audit/demo': { get: { summary: '审计演示接口', responses: { 200: { content: { 'application/json': { schema: { type: 'object', properties: { code: { type: 'integer' }, result: { type: 'object', properties: { price: { type: 'string' } } } } } } } } } } } } }))`);
  await evaluate("window.__click('button', '检索并预览')");
  const previewOk = await waitFor("!!window.__q('table[aria-label=\"待导入接口\"] td', '/quote/audit/demo')").catch(() => false);
  if (previewOk) await evaluate("window.__click('button', '导入 1 个接口')");
  const imported = await waitFor("!!document.querySelector('table[aria-label=\"导入结果\"]')").catch(() => false);
  check("Eolink 直传增量导入向导", previewOk && imported, { previewOk, imported });

  await evaluate("window.__click('.nav-tab', '系统设置')");
  await waitFor("!!window.__q('h2', 'Eolink 集成')");
  const pwd = await evaluate("document.querySelector('input[type=\"password\"]')?.type === 'password'");
  const tls = await evaluate("!!window.__q('.switch', '忽略上游 HTTPS 证书错误')");
  await evaluate("window.__q('.switch', '模拟 NDB 登录鉴权失败').querySelector('input').click()");
  const warn = await waitFor("!!window.__q('.notice.warn', '登录失败模拟')").catch(() => false);
  await evaluate("window.__click('button', '配置导入 / 导出')");
  const transfer = await waitFor("!!window.__q('.modal h2', '配置导入 / 导出')").catch(() => false);
  await shot("3-settings-transfer-1280-light", false);
  await evaluate("window.__click('.modal button[aria-label=\"关闭\"]')");
  check("系统设置与导入导出弹窗", pwd && tls && warn && transfer, { pwd, tls, warn, transfer });

  await evaluate("window.__click('button[aria-label=\"切换明暗主题\"]')");
  const dark = await waitFor("document.documentElement.dataset.theme === 'dark'").catch(() => false);
  await evaluate("window.__click('button[aria-label=\"切换明暗主题\"]')");
  check("明暗主题切换", dark);

  await navigate("/docs/share");
  await evaluate(helpers);
  const readonly = await evaluate("!window.__q('button', '保存') && !document.querySelector('.switch') && !window.__q('.nav-tab', '系统设置')");
  const shareDocsRich = await evaluate(`(() => {
    const faultTables = [...document.querySelectorAll('table[aria-label$="异常场景与触发规则"]')];
    const faultText = faultTables.map((t) => t.textContent).join(' ');
    const queryBlocks = [...document.querySelectorAll('pre[aria-label$="调用示例"]')].map((p) => p.textContent).join(' ');
    const hasFeatures = !!window.__q('h3', '匹配特征说明');
    return {
      faultTableCount: faultTables.length,
      hasHttpRule: faultText.includes('query.tradeDate') && faultText.includes('19700101'),
      hasNdbFault: faultText.includes('-48') && faultText.includes('库不存在'),
      hasQueryCall: queryBlocks.includes('table.query(') && queryBlocks.includes('getMarketSentimentInSemiFloatLayer()'),
      hasFeatures,
    };
  })()`);
  check(
    "只读页渲染异常场景表、table.query 示例与匹配特征",
    shareDocsRich.faultTableCount >= 3 &&
      shareDocsRich.hasHttpRule &&
      shareDocsRich.hasNdbFault &&
      shareDocsRich.hasQueryCall &&
      shareDocsRich.hasFeatures,
    shareDocsRich,
  );
  await evaluate("window.__click('button', '在线试调')");
  await evaluate("window.__click('.card button', '发送')");
  const shareTrial = await waitFor("!!window.__q('.card .pill', 'HTTP')").catch(() => false);
  await shot("3-share-trial-1280-light");
  check("只读页隐藏编辑入口并经 :3000 内部转发试调", readonly && shareTrial, { readonly, shareTrial });
} catch (e) {
  failures.push("audit crashed: " + e.message);
} finally {
  report.failures = failures;
  report.consoleErrorCount = consoleErrors.length;
  if (consoleErrors.length) failures.push("console errors: " + consoleErrors.join(" | "));
  writeFileSync(resolve(shots, "audit-report.json"), JSON.stringify(report, null, 2));
  ws.close();
  chrome.kill();
  await sleep(300);
  rmSync(profile, { recursive: true, force: true });
  console.log(JSON.stringify({ matrix: report.matrix.length, flows: report.flows, failures }, null, 2));
  process.exitCode = failures.length ? 1 : 0;
}
