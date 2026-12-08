#!/usr/bin/env node
/**
 * excel-export — 在线表格（canvas 渲染）通用导出器
 *
 * 原理：这类在线表格用 canvas 画格子，DOM 里没有单元格文本，DOM 抓取和 OCR 都不可靠
 *      （OCR 会串行错位、丢空列、把数字认错）。但页面运行时会加载一个表格内核
 *      （典型入口 SpreadsheetApp.workbook.worksheetManager），其中保留着服务端下发的
 *      完整工作表模型：值、显示值、单元格类型、合并区域。
 *      本脚本用无头浏览器打开链接，逐工作表切 tab 触发懒加载，直接读该模型，再落成 .xlsx。
 *
 * 两阶段策略（自动，不需手选）：
 *   ① 先看文档权限：有导出权限且当前已登录 → 走官方导出接口，拿「原件另存」级 xlsx
 *      （带样式/公式/可点链接/图片/行高/打印设置）
 *   ② 否则回退到内核取值：只保证「值 + 合并 + 行列」，样式层拿不到
 *
 * 用法：
 *   node export.mjs "<表格链接或文档ID>" [选项]
 *
 * 选项：
 *   --out PATH       生成 xlsx 路径（默认 ./<文档标题>.xlsx）
 *   --sheets LIST    只导出指定工作表，逗号分隔（可用名称或工作表 ID；默认全部）
 *   --width N        列宽（默认 10.7；0 = 不设，保持 Excel 默认）
 *   --json DIR       保留逐表原始 JSON 到该目录（便于复核/排错）
 *   --profile DIR    持久化用户目录（需要登录态时用；登录一次后续复用）
 *   --headful        显示浏览器窗口（排查登录/风控时用）
 *   --timeout MS     单表等待上限（默认 30000）
 *   --no-xlsx        只抽 JSON，不生成 xlsx
 *   --login          打开窗口等人工登录（配合 --profile 复用登录态），登录后才可能走官方导出
 *   --login-wait MS  等登录的时长（默认 180000；--login 时生效）
 *   --official       只走官方导出，失败即报错，不回落内核取值
 *   --force-internal 强制跳过官方导出，直接内核取值
 *
 * 环境变量：
 *   CHROME_PATH        指定 Chrome/Chromium 可执行文件
 *   PW_PLAYWRIGHT_PATH 指定 playwright-core 的 index.mjs
 *
 * 退出码：0 成功；2 需要登录/无权限；3 页面结构不认识；4 运行环境问题
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

// 找本机 Chrome/Chromium：环境变量 → playwright 缓存（各平台、各版本）→ 系统安装位
function pwCacheCandidates() {
  const bases = [
    path.join(os.homedir(), 'Library/Caches/ms-playwright'),      // macOS
    path.join(os.homedir(), '.cache/ms-playwright'),              // Linux
    path.join(os.homedir(), 'AppData/Local/ms-playwright'),       // Windows
  ];
  const rels = [
    ['chrome-mac-arm64', 'Google Chrome for Testing.app', 'Contents/MacOS/Google Chrome for Testing'],
    ['chrome-mac-x64', 'Google Chrome for Testing.app', 'Contents/MacOS/Google Chrome for Testing'],
    ['chrome-mac', 'Google Chrome for Testing.app', 'Contents/MacOS/Google Chrome for Testing'],
    ['chrome-linux64', 'chrome'],
    ['chrome-linux', 'chrome'],
    ['chrome-win64', 'chrome.exe'],
    ['chrome-win', 'chrome.exe'],
  ];
  const out = [];
  for (const b of bases) {
    let dirs = [];
    try { dirs = fs.readdirSync(b); } catch { continue; }
    for (const d of dirs) {
      if (!/^chromium/i.test(d)) continue;
      for (const rel of rels) {
        const exe = path.join(b, d, ...rel);
        if (fs.existsSync(exe)) out.push(exe);
      }
    }
  }
  return out;
}

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  ...pwCacheCandidates(),
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
].filter(Boolean);

async function loadChromium() {
  const cands = [];
  if (process.env.PW_PLAYWRIGHT_PATH) cands.push(process.env.PW_PLAYWRIGHT_PATH);
  try {
    const root = execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim();
    cands.push(path.join(root, 'playwright-core', 'index.mjs'));
    cands.push(path.join(root, 'playwright', 'index.mjs'));
    // 常见「寄生」位置：别的全局包里带的 playwright-core
    for (const pkg of ['rea-agents', 'ego-browser', 'agent-browser']) {
      cands.push(path.join(root, pkg, 'node_modules', 'playwright-core', 'index.mjs'));
      cands.push(path.join(root, pkg, 'node_modules', 'playwright', 'index.mjs'));
    }
  } catch {}
  cands.push('playwright-core', 'playwright');
  const errs = [];
  for (const c of cands) {
    try {
      const spec = c.startsWith('/') ? 'file://' + c : c;
      const m = await import(spec);
      if (m?.chromium) return m.chromium;
    } catch (e) { errs.push(`${c}: ${e.message.split('\n')[0]}`); }
  }
  throw new Error('找不到 playwright(-core)。装一个：npm i -g playwright-core，或设置 PW_PLAYWRIGHT_PATH=' +
    '<.../playwright-core/index.mjs>\n尝试过：\n' + errs.join('\n'));
}

function parseArgs(argv) {
  const a = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i];
    if (t.startsWith('--')) {
      const k = t.slice(2);
      if (['headful', 'no-xlsx'].includes(k)) a[k] = true;
      else a[k] = argv[++i];
    } else a._.push(t);
  }
  return a;
}

// 平台适配点：新增一个平台就在这里加一条正则（域名 + 路径里的文档 ID）
const URL_PATTERNS = [
  { re: /docs\.qq\.com\/(?:sheet|form|doc)\/([A-Za-z0-9]+)/, host: 'docs.qq.com' },
];

function parseTarget(input) {
  const s = String(input || '').trim();
  if (!s) throw new Error('缺少文档链接或文档 ID');
  let docId = null, tab = null;
  const hit = URL_PATTERNS.map((p) => [p, s.match(p.re)]).find(([, m]) => m);
  const m = hit ? hit[1] : null;
  if (m) docId = m[1];
  else if (/^[A-Za-z0-9]{6,}$/.test(s)) docId = s;
  else throw new Error('无法从输入解析出文档 ID（需要形如 https://<host>/sheet/<ID>?tab=<TAB> 的链接，或直接给 ID）：' + s);
  const q = s.match(/[?&]tab=([A-Za-z0-9_\-]+)/);
  if (q) tab = q[1];
  const host = hit ? hit[0].host : 'docs.qq.com';
  const kind = (s.match(/docs\.qq\.com\/(sheet|doc|form)\//) || [, 'sheet'])[1];
  return { docId, tab, kind, url: `https://${host}/${kind}/${docId}` };
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

/* ------------------------------------------------------------------ */
/* 页面内：列工作表 + 逐表抽取                                          */
/* ------------------------------------------------------------------ */
const IN_PAGE = {
  sheetList() {
    const mgr = window.SpreadsheetApp?.workbook?.worksheetManager;
    if (!mgr) return null;
    const out = [];
    const n = typeof mgr.sheetCount === 'number' ? mgr.sheetCount : (mgr.getSheetList() || []).length;
    for (let i = 0; i < n; i++) {
      let sh = null;
      try { sh = mgr.getSheetBySheetIndex(i); } catch {}
      if (!sh) { try { sh = mgr.getSheetList()[i]; } catch {} }
      if (!sh) continue;
      out.push({ index: i, id: sh.getSheetId?.(), name: sh.getSheetName?.() });
    }
    return out;
  },

  title() {
    try {
      const t = window.SpreadsheetApp?.workbook?.getTitle?.();
      if (t) return t;
    } catch {}
    return (document.title || '').replace(/\s*[-–|]\s*(腾讯文档|金山文档|石墨文档|飞书|WPS).*$/, '').trim();
  },

  activeSheetId() {
    const mgr = window.SpreadsheetApp?.workbook?.worksheetManager;
    try { return mgr?.getActiveSheet?.()?.getSheetId?.() || null; } catch { return null; }
  },

  /** 抽一张表：值 + 显示值 + 合并区域。不做去重，交给 python 侧统一处理。 */
  extractOne(sheetId) {
    const mgr = window.SpreadsheetApp?.workbook?.worksheetManager;
    const sh = mgr?.getSheetBySheetId(sheetId);
    if (!sh) return { error: 'sheet not in memory' };
    const rows = sh.getRowCount(), cols = sh.getColCount();
    const cells = [], merges = [];
    const push = (v) => { if (v !== null && v !== undefined && v !== '') cells.push(v); };

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        let d;
        try { d = sh.getCellDataAtPosition(r, c); } catch { continue; }
        if (!d) continue;

        // 合并区域（同一区间可能被多个单元格重复上报，python 侧按 range 去重）
        try {
          const mref = d.getMergeReference?.();
          if (mref) {
            merges.push([r, c, {
              startRowIndex: mref.startRowIndex, startColIndex: mref.startColIndex,
              endRowIndex: mref.endRowIndex, endColIndex: mref.endColIndex,
            }]);
          }
        } catch {}

        let t = 0;
        try { t = d.getType?.() ?? 0; } catch {}
        const raw = d.value;
        let fv = null;
        try {
          const f = d.formattedValue;
          fv = (f && typeof f === 'object') ? f.value : f;
        } catch {}

        let v = null;
        if (t === 5 && raw && typeof raw === 'object') {
          // 公式：落计算结果，不写公式
          const fr = raw.formulaResult;
          v = (fr && fr.value !== undefined && fr.value !== '') ? fr.value : (fv ?? null);
        } else if (t === 6 && raw && typeof raw === 'object') {
          // 富文本 / 超链接：拼接 run 文本，保留链接文字
          const runs = raw.r || [];
          v = runs.map(x => {
            if (x == null) return '';
            if (typeof x === 'string') return x;
            if (x.t !== undefined) return String(x.t);
            if (x.hyperlink && x.hyperlink.text) return String(x.hyperlink.text);
            return '';
          }).join('');
          if (v === '') v = fv ?? null;
        } else if (typeof raw === 'number' || typeof raw === 'boolean') {
          v = raw;
        } else if (typeof raw === 'string') {
          v = raw;
        } else if (raw && typeof raw === 'object') {
          v = fv ?? null;
        } else {
          v = fv ?? null;
        }

        if (v === null || v === undefined || v === '') continue;
        if (typeof v === 'string' && v === '' + fv && t === 2) v = Number(v);
        push({ r, c, v, t });
      }
    }
    // getRowCount/getColCount 是表格设定范围（常见 200x26 这类占位值），不是内容范围。
    // 真实行列数按有值的单元格 + 合并区域算，否则报表里会虚报行数。
    let maxR = -1, maxC = -1;
    for (const x of cells) {
      if (x.r > maxR) maxR = x.r;
      if (x.c > maxC) maxC = x.c;
    }
    for (const it of merges) {
      const mm = it[2];
      if (mm.endRowIndex > maxR) maxR = mm.endRowIndex;
      if (mm.endColIndex > maxC) maxC = mm.endColIndex;
    }

    return {
      id: sheetId,
      name: sh.getSheetName(),
      rows: maxR + 1, cols: maxC + 1,   // 实际内容范围
      sheetRows: rows, sheetCols: cols, // 表格设定范围（仅供排查）
      cells: cells.map(x => ({ r: x.r, c: x.c, v: x.v })),
      merges,
    };
  },
};

/* ------------------------------------------------------------------ */
/* 官方导出优先：有导出权限就用官方（样式/公式/链接/图片全保真）        */
/* ------------------------------------------------------------------ */
const PRIV_IN_PAGE = async (docId) => {
  // 在页面上下文里读元信息，带登录 cookie，能反映当前身份的真实权限
  const r = await fetch(`https://docs.qq.com/dop-api/opendoc?id=${docId}&normal=1&outformat=1&wb=1`, {
    credentials: 'include',
  });
  const j = await r.json();
  const cv = j?.clientVars || {};
  const pa = cv.privilegeAttribute || {};
  const bd = j?.bodyData || {};
  return {
    title: (bd.initialTitle || '').trim(),
    can_export: Number(pa.can_export || 0),
    can_export_online: Number(pa.can_export_online || 0),
    can_copy: Number(pa.can_copy || 0),
    can_print: Number(pa.can_print || 0),
    is_login: !!cv.isLogin,
    watermark: (bd.watermark || bd.watermarkText || '') || '',
  };
};

async function readPrivilege(page, docId) {
  try { return await page.evaluate(PRIV_IN_PAGE, docId); }
  catch (e) { return { error: e.message, can_export: 0, can_export_online: 0 }; }
}

/** 点官方的「导出为 xlsx」，接住下载。任何一步不成立就返回 ok:false + 原因。 */
async function tryOfficialExport(page, outPath) {
  const tries = [];
  const clickText = async (re, label) => {
    const loc = page.getByText(re, { exact: false }).first();
    if (await loc.count().catch(() => 0) === 0) { tries.push(`${label}:未找到`); return false; }
    try { await loc.click({ timeout: 4000 }); tries.push(`${label}:已点`); await sleep(800); return true; }
    catch (e) { tries.push(`${label}:点击失败`); return false; }
  };

  const dlPromise = page.waitForEvent('download', { timeout: 90000 }).catch(() => null);

  // 常见路径：文件 → 导出为 → Excel；也兼容直接一个「导出」按钮
  let opened = await clickText(/^导出为$|导出为/, '导出为');
  if (!opened) {
    await clickText(/^文件$|^File$/, '文件菜单');
    opened = await clickText(/导出为/, '导出为(菜单内)');
  }
  if (opened) await clickText(/Excel|\.xlsx|xlsx/i, 'Excel选项');

  const dl = await dlPromise;
  if (!dl) return { ok: false, reason: '没触发下载（入口定位失败或导出被服务端拒绝）' + (tries.length ? ' | ' + tries.join(',') : '') };

  await dl.saveAs(outPath);
  return { ok: true, path: outPath };
}

/**
 * 官方异步导出接口族（前端内部接口，非公开 API）：
 *   POST /v1/export/export_office?u=<nowUserIndex>   form: docId/version=2/exportSource=client  → {operationId}
 *   GET  /v1/export/query_progress?u=<u>&operationId=<id>                                        → {progress, file_url}
 * 未登录时服务端返回 {"msg":"用户身份认证失败","ret":403} —— 文档有导出权限也不够，必须带登录态。
 */
async function tryOfficialApi(page, docId, outPath) {
  const who = await page.evaluate(() => {
    const pick = (v) => { try { return typeof v === 'function' ? v() : v; } catch { return null; } };
    const gmu = (() => { try { return window.global_multi_user || null; } catch { return null; } })();
    return {
      nowUserIndex: pick(window.nowUserIndex) || null,
      cookieUid: pick(window.getCookieUid) || null,
      utype: gmu ? gmu.utype : null,
    };
  }).catch(() => ({}));
  const u = who.nowUserIndex || who.cookieUid || '';
  if (!u) return { ok: false, reason: `没有登录身份（utype=${who.utype || '?'}，nowUserIndex 为空）` };

  const create = await page.evaluate(async ({ docId, u }) => {
    const body = new URLSearchParams({ docId, version: '2', exportSource: 'client' });
    const r = await fetch(`https://docs.qq.com/v1/export/export_office?u=${encodeURIComponent(u)}`, {
      method: 'POST', credentials: 'include',
      headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: body.toString(),
    });
    return { status: r.status, text: (await r.text()).slice(0, 300) };
  }, { docId, u });

  let j = null;
  try { j = JSON.parse(create.text); } catch { /* */ }
  if (!j || !j.operationId) {
    const msg = (j && (j.msg || j.message)) || create.text.slice(0, 120);
    return { ok: false, reason: `创建导出任务失败：${msg}${j && j.ret ? ' (ret=' + j.ret + ')' : ''}` };
  }

  let fileUrl = null;
  for (let i = 0; i < 40; i++) {
    await sleep(1500);
    const p = await page.evaluate(async ({ u, op }) => {
      const r = await fetch(`https://docs.qq.com/v1/export/query_progress?u=${encodeURIComponent(u)}&operationId=${encodeURIComponent(op)}`, { credentials: 'include' });
      return (await r.text()).slice(0, 400);
    }, { u, op: j.operationId });
    let q = null;
    try { q = JSON.parse(p); } catch { /* */ }
    if (!q) continue;
    if (q.errmsg || q.msg) return { ok: false, reason: `导出任务报错：${q.errmsg || q.msg}` };
    if (q.file_url && Number(q.progress) === 100) { fileUrl = q.file_url; break; }
  }
  if (!fileUrl) return { ok: false, reason: '轮询超时，没拿到 file_url' };

  const b64 = await page.evaluate(async (url) => {
    const r = await fetch(url, { credentials: 'omit' });
    const bytes = new Uint8Array(await r.arrayBuffer());
    let bin = '';
    for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
    return btoa(bin);
  }, fileUrl);
  fs.writeFileSync(outPath, Buffer.from(b64, 'base64'));
  return { ok: true, path: outPath, via: 'api' };
}

/** 等人工登录：utype 脱离 guest 或 nowUserIndex 出现就算完成。 */
async function waitForLogin(page, ms) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const st = await page.evaluate(() => {
      let idx = null;
      try { idx = typeof window.nowUserIndex === 'function' ? window.nowUserIndex() : window.nowUserIndex; } catch {}
      let utype = null;
      try { utype = window.global_multi_user?.utype || null; } catch {}
      return { idx: idx ? String(idx) : null, utype };
    }).catch(() => ({}));
    if (st.idx || (st.utype && st.utype !== 'guest')) return { ok: true, ...st };
    await sleep(2000);
  }
  return { ok: false };
}

function verifyXlsx(p) {
  try {
    const head = fs.readFileSync(p).subarray(0, 2).toString('latin1');
    if (head !== 'PK') return false;
    const buf = fs.readFileSync(p);
    return buf.includes(Buffer.from('xl/workbook.xml')) || buf.includes(Buffer.from('xl/worksheets'));
  } catch { return false; }
}

/* ------------------------------------------------------------------ */
async function main() {
  const args = parseArgs(process.argv.slice(2));
  const target = parseTarget(args._[0]);
  const timeout = Number(args.timeout || 30000);
  const wantSheets = args.sheets ? String(args.sheets).split(',').map(s => s.trim()).filter(Boolean) : null;

  if (args.login) {
    args.headful = true;
    args.profile = args.profile || path.join(os.homedir(), '.cache', 'sheet-export-profile');
  }

  const chromium = await loadChromium();
  const exe = CHROME_CANDIDATES.find(p => p && fs.existsSync(p));
  const launchOpts = {
    headless: !args.headful,
    args: ['--no-sandbox', '--disable-blink-features=AutomationControlled', '--lang=zh-CN'],
    locale: 'zh-CN',
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    viewport: { width: 1600, height: 1000 },
  };
  if (exe) launchOpts.executablePath = exe;

  let ctx, browser;
  if (args.profile) {
    ctx = await chromium.launchPersistentContext(args.profile, { ...launchOpts, acceptDownloads: true });
  } else {
    browser = await chromium.launch(launchOpts);
    ctx = await browser.newContext({ ...launchOpts, acceptDownloads: true });
  }
  const page = ctx.pages()[0] || await ctx.newPage();

  const cleanup = async () => { try { await ctx.close(); } catch {} try { await browser?.close(); } catch {} };
  process.on('SIGINT', async () => { await cleanup(); process.exit(130); });

  /* 1) 打开文档，确认权限与内核是否就绪 */
  if (args.login) fs.mkdirSync(args.profile, { recursive: true });
  await page.goto(target.url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await sleep(1500);

  if (args.login) {
    const waitMs = Number(args['login-wait'] || 180000);
    console.log(`等待人工登录（在弹出的窗口里扫码/登录，最多等 ${Math.round(waitMs / 1000)} 秒）…`);
    const lg = await waitForLogin(page, waitMs);
    console.log(lg.ok ? `登录状态：已登录（utype=${lg.utype || '?'}）` : '登录状态：仍未登录 → 按匿名权限继续');
  }

  let list = null;
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    list = await page.evaluate(IN_PAGE.sheetList).catch(() => null);
    if (list && list.length) break;
    await sleep(500);
  }
  if (!list || !list.length) {
    const txt = await page.evaluate(() => (document.body.innerText || '').replace(/\s+/g, ' ').slice(0, 800)).catch(() => '');
    const wall = /登录|申请权限|无权限|没有权限|已被删除|不存在|申请访问|Log ?in|Sign ?in/i.test(txt);
    console.error(wall
      ? '[需要登录/权限] 页面要求登录或授权，未拿到表格数据。\n处理：用 --login 打开窗口人工登录一次（登录态默认存 ~/.cache/sheet-export-profile），或先 --headful 手动打开该链接。\n页面提示：' + txt
      : '[结构不认识] 没找到 SpreadsheetApp.workbook 表格内核（可能不是在线表格，或其前端已改版）。\n页面提示：' + txt);
    await cleanup();
    process.exit(wall ? 2 : 3);
  }

  const title = (await page.evaluate(IN_PAGE.title).catch(() => '')) || target.docId;
  const safeTitle = title.replace(/[\/\\:*?"<>|]/g, '_').slice(0, 120);
  const outXlsx = path.resolve(args.out || (safeTitle + '.xlsx'));
  const workDir = args.json ? path.resolve(args.json) : path.join(path.dirname(outXlsx), `.${safeTitle}.qqjson`);
  fs.mkdirSync(workDir, { recursive: true });

  /* 1.5) 先问：有没有官方导出权限？有就先走官方（保真度最高） */
  let official = false;
  if (!args['force-internal'] && !wantSheets) {
    const priv = await readPrivilege(page, target.docId);
    if (priv.error) {
      console.log(`权限探测失败（${priv.error}），直接走内核取值`);
    } else {
      console.log(`权限：can_export=${priv.can_export} can_export_online=${priv.can_export_online} `
        + `登录=${priv.is_login ? '是' : '否'} 水印=${priv.watermark || '无'}`);
      if (priv.can_export || priv.can_export_online) {
        console.log('有导出权限 → 试官方导出（样式/公式/链接/图片全保真）');
        let r = await tryOfficialApi(page, target.docId, outXlsx);
        let explained = false;
        if (!r.ok && !priv.is_login) {
          console.log(`官方导出跳过：${r.reason}。文档本身允许导出，但官方导出接口要求登录态`
            + `（匿名请求服务端返回 ret=403 用户身份认证失败）`);
          explained = true;
        } else if (!r.ok) {
          console.log(`官方 API 没成（${r.reason}）→ 再试界面里的导出入口`);
          r = await tryOfficialExport(page, outXlsx);
        }
        if (r.ok && verifyXlsx(outXlsx)) {
          const sz = fs.statSync(outXlsx).size;
          console.log(`OK（官方导出）  ${outXlsx}  ${sz} 字节 (${(sz / 1048576).toFixed(2)} MB)`);
          await cleanup();
          return;
        }
        if (args.official) {
          console.error(`官方导出失败：${r.reason || '产物校验未通过'}。没加 --force-internal 也不会自动改写产物，退出。`);
          await cleanup(); process.exit(2);
        }
        if (!explained) console.log(`官方导出没成（${r.reason || '产物校验未通过'}）→ 回退到内核取值`);
        else console.log('→ 回退到内核取值');
      } else {
        console.log('无导出权限（所有者关闭了导出/复制）→ 走内核取值');
      }
    }
  } else if (wantSheets) {
    console.log('指定了工作表 → 跳过官方导出，直接走内核取值');
  }

  const picked = wantSheets
    ? list.filter(s => wantSheets.includes(s.id) || wantSheets.includes(s.name))
    : list;
  if (!picked.length) {
    console.error('指定的工作表一个都没匹配上。可选：' + list.map(s => `${s.name}(${s.id})`).join(', '));
    await cleanup(); process.exit(3);
  }

  console.log(`文档：${title}  工作表 ${list.length} 个，本次导出 ${picked.length} 个`);

  /* 2) 逐表切 tab 抽取（其他表是懒加载的，必须真的切过去） */
  const got = [];
  for (const s of picked) {
    await page.goto(`${target.url}?tab=${s.id}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    let data = null, prev = -1, stable = 0;
    const tStart = Date.now();
    while (Date.now() - tStart < timeout) {
      await sleep(700);
      const cur = await page.evaluate(IN_PAGE.extractOne, s.id).catch(() => null);
      if (!cur || cur.error) continue;
      const len = cur.cells.length;
      if (len > 0 && len === prev) {
        if (++stable >= 2) { data = cur; break; }   // 连续三次一致才算稳定，避免抽到半张表
      } else {
        stable = 0;
      }
      prev = len;
    }
    if (!data) {
      // 兜底：最后再取一次，宁可少也不要空
      const last = await page.evaluate(IN_PAGE.extractOne, s.id).catch(() => null);
      if (!last || last.error) { console.error(`! ${s.name}: 抽取失败，跳过`); continue; }
      data = last;
      console.error(`! ${s.name}: 未达到稳定判定，按最后一次结果（${data.cells.length} 格）写入`);
    }
    data.index = s.index;
    data.name = s.name;
    got.push(data);
    fs.writeFileSync(path.join(workDir, `sheet_${String(s.index).padStart(2, '0')}_${s.id}.json`), JSON.stringify(data), 'utf8');
    console.log(`  [${s.index}] ${s.name}  ${data.rows}x${data.cols}  ${data.cells.length} 格  ${data.merges.length} 合并`);
  }
  await cleanup();

  if (!got.length) { console.error('一表都没抽到。'); process.exit(3); }
  fs.writeFileSync(path.join(workDir, '_manifest.json'), JSON.stringify({ title, docId: target.docId, url: target.url, sheets: got.map(g => ({ index: g.index, id: g.id, name: g.name, rows: g.rows, cols: g.cols, cells: g.cells.length, merges: g.merges.length })) }, null, 1), 'utf8');

  /* 3) 生成 xlsx */
  if (!args['no-xlsx']) {
    const py = findPython();
    const script = path.join(path.dirname(new URL(import.meta.url).pathname), 'build_xlsx.py');
    const argv = [script, workDir, outXlsx];
    if (args.width !== undefined) argv.push('--width', String(args.width));
    execFileSync(py, argv, { stdio: 'inherit' });
    const sz = fs.statSync(outXlsx).size;
    console.log(`\nOK  ${outXlsx}  ${sz} 字节 (${(sz / 1048576).toFixed(2)} MB)  工作表 ${got.length} 个`);
    if (!args.json) console.log(`原始 JSON：${workDir}（加 --json <dir> 可换位置保留）`);
  } else {
    console.log(`\nOK 仅 JSON：${workDir}`);
  }
}

function findPython() {
  for (const p of [process.env.PYTHON, '/opt/homebrew/bin/python3', '/usr/local/bin/python3', '/usr/bin/python3', 'python3']) {
    if (!p) continue;
    if (p !== 'python3' && !fs.existsSync(p)) continue;
    try {
      execFileSync(p, ['-c', 'import openpyxl'], { stdio: 'ignore' });
      return p;
    } catch {}
  }
  throw new Error('没有装 openpyxl 的 python3。装：python3 -m pip install --user openpyxl');
}

main().catch(e => { console.error('FAILED:', e.message); process.exit(4); });
