// Pre-code E2E contract: internal ACK must not expose synchronization UI, move the composer, or lose focus/input,
// enable Send early, clip narrow/short layouts, or interfere with model popovers.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const output = path.resolve(process.env.PI_COMPOSER_OUTPUT ?? path.join(root, 'out/work/composer-layout'));
const moduleUrl = process.env.PI_COMPOSER_PLAYWRIGHT
  ? pathToFileURL(path.resolve(process.env.PI_COMPOSER_PLAYWRIGHT)).href : 'playwright';
const { chromium } = await import(moduleUrl);

async function mount(page, baseUrl, theme, locale) {
  await page.goto(baseUrl);
  await page.locator('textarea').waitFor();
  await page.evaluate(async ({ root, theme, locale }) => {
    window.dispatchEvent(new Event('pagehide'));
    const { mountChat, createUiLanguage } = await import(`/@fs${root}/src/webview/chat/index.ts`);
    const { PreviewBridge } = await import(`/@fs${root}/src/webview/preview/preview-bridge.ts`);
    document.body.innerHTML = '<div id="layout-root" style="height:100vh;display:flex;width:100%"></div>';
    document.body.className = ''; document.body.style.margin = '0';
    document.documentElement.dataset.theme = theme;
    const bridge = new PreviewBridge('empty'), language = createUiLanguage(), pending = [], sent = [];
    const post = bridge.postMessage.bind(bridge);
    bridge.postMessage = message => {
      sent.push(message.type);
      if (['sendChat', 'queueChat'].includes(message.type)) throw new Error('E2E must not submit');
      if (message.type === 'updateDraft') pending.push(message); else post(message);
    };
    language.select(locale);
    const dispose = mountChat(document.getElementById('layout-root'), bridge, { language });
    window.composerLayout = { sent, pending, phase: 'setup', frames: [], original: null,
      acknowledge() { while (pending.length) post(pending.shift()); },
      dispose() { this.active = false; dispose(); bridge.dispose(); }, active: true };
    const sample = () => {
      const fixture = window.composerLayout, textarea = document.querySelector('textarea');
      if (textarea && fixture.frames.length < 2000) {
        fixture.original ??= textarea;
        const rect = textarea.getBoundingClientRect();
        fixture.frames.push({ phase: fixture.phase, top: rect.top, height: rect.height,
          sameNode: textarea === fixture.original, scroll: textarea.scrollTop });
      }
      if (fixture.active) requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  }, { root, theme, locale });
}

async function geometry(page) {
  return page.evaluate(() => {
    const rectangle = selector => {
      const r = document.querySelector(selector).getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height };
    };
    return { textarea: rectangle('textarea'), composer: rectangle('.candidate__composer'),
      footer: rectangle('.candidate__footer'), messages: rectangle('.candidate__messages') };
  });
}

async function acknowledge(page) {
  await page.evaluate(() => window.composerLayout.acknowledge());
  await page.waitForFunction(() => !document.querySelector('.candidate__send').disabled);
}

function stable(before, after, state) {
  for (const region of Object.keys(before)) for (const field of ['top', 'height', 'bottom']) {
    assert.ok(Math.abs(before[region][field] - after[region][field]) < 1,
      `${state}: ${region}.${field} changed from ${before[region][field]} to ${after[region][field]}`);
  }
}

async function exerciseDraft(page, text, key, long) {
  const textarea = page.locator('textarea'), send = page.locator('.candidate__send');
  if (long) { await textarea.fill(text); await acknowledge(page); }
  const before = await geometry(page);
  await page.evaluate(phase => { window.composerLayout.phase = phase; }, long ? 'long' : 'short');
  await textarea.fill(long ? text + 'a' : text);
  await page.waitForFunction(() => window.composerLayout.pending.length > 0);
  assert.equal(await page.locator('.candidate__sync').count(), 0, 'Internal input synchronization must never render a caption');
  assert.doesNotMatch(await page.locator('.candidate').innerText(), /Synchronizing draft|正在同步草稿/);
  assert.equal(await send.isDisabled(), true, 'Pending draft must block Send');
  const pending = await geometry(page);
  await page.screenshot({ path: path.join(output, `${key}-${long ? 'long' : 'short'}-pending.png`) });
  await acknowledge(page); const settled = await geometry(page);
  assert.equal(await send.isDisabled(), false, 'ACK must restore Send');
  assert.equal(await textarea.inputValue(), long ? text + 'a' : text);
  assert.equal(await textarea.evaluate(element => element === document.activeElement), true);
  stable(before, pending, 'pending ACK'); stable(before, settled, 'settled ACK');
  return { before, pending, settled };
}

async function inspect(page, baseUrl, width, height, theme, locale) {
  const key = `${width}-${height}-${theme}-${locale}`;
  await page.setViewportSize({ width, height }); await mount(page, baseUrl, theme, locale);
  await page.screenshot({ path: path.join(output, `${key}-idle.png`) });
  const short = await exerciseDraft(page, locale === 'en' ? 'browser input' : '输入提示词测试', key, false);
  await page.evaluate(() => { window.composerLayout.phase = 'setup'; });
  const long = await exerciseDraft(page, 'Long literal prompt '.repeat(70), key, true);
  await page.screenshot({ path: path.join(output, `${key}-settled.png`) });
  const draft = await page.locator('textarea').inputValue();
  await page.locator('#model-effort-trigger').click();
  await page.locator('#model-popover').waitFor({ state: 'visible' });
  await page.screenshot({ path: path.join(output, `${key}-model-open.png`) });
  await page.locator('#model-effort-trigger').press('Escape');
  await page.locator('#model-popover').waitFor({ state: 'hidden' });
  assert.equal(await page.locator('textarea').inputValue(), draft);
  const evidence = await page.evaluate(() => ({ frames: window.composerLayout.frames,
    submitted: window.composerLayout.sent.some(t => ['sendChat', 'queueChat'].includes(t)),
    overflow: document.querySelector('.candidate').scrollWidth > document.querySelector('.candidate').clientWidth }));
  assert.equal(evidence.submitted, false); assert.equal(evidence.overflow, false);
  for (const phase of ['short', 'long']) {
    const frames = evidence.frames.filter(f => f.phase === phase); assert.ok(frames.length);
    assert.ok(frames.every(f => f.sameNode), 'Typing must preserve the textarea node');
    assert.ok(Math.max(...frames.map(f => f.top)) - Math.min(...frames.map(f => f.top)) < 1, 'Frame-sampled position must stay stable');
  }
  await fs.writeFile(path.join(output, `${key}-frames.json`), JSON.stringify(evidence, null, 2));
  await page.evaluate(() => window.composerLayout.dispose());
  return { width, height, theme, locale, short, long, frameCount: evidence.frames.length };
}

await fs.mkdir(output, { recursive: true });
let server, browser;
const report = { status: 'failed', evidence: 'production UI in isolated Chrome; gated synthetic ACK, no model calls', cases: [], errors: [],
  limits: ['Not native VS Code or installed-VSIX acceptance', 'Chinese text insertion is not native macOS IME verification'] };
try {
  server = await createServer({ configFile: path.join(root, 'vite.config.mts'), server: { host: '127.0.0.1', port: 0 } });
  await server.listen(); const address = server.httpServer.address();
  assert.ok(address && typeof address !== 'string'); const baseUrl = `http://127.0.0.1:${address.port}/`;
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage(); page.on('pageerror', error => report.errors.push(error.message));
  for (const width of [280, 320, 400]) for (const theme of ['dark', 'light', 'high-contrast']) for (const locale of ['en', 'zh-CN']) {
    report.cases.push(await inspect(page, baseUrl, width, 720, theme, locale));
  }
  for (const width of [280, 320, 400]) for (const locale of ['en', 'zh-CN']) {
    report.cases.push(await inspect(page, baseUrl, width, 480, 'dark', locale));
  }
  assert.deepEqual(report.errors, []); report.status = 'passed';
  console.log(`PASS ${report.cases.length} composer layout browser cases`);
} catch (error) {
  report.failure = error.message; console.error(error.message); process.exitCode = 1;
} finally {
  try { await fs.writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2)); }
  finally { try { await browser?.close(); } finally { await server?.close(); } }
}
