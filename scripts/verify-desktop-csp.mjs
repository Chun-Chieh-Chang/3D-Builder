/**
 * Drives the packaged desktop program (not the dev server) through what its content security policy could break, and proves that the policy is
 * there (ADR 0344): every violation the page or a worker reports during the flows fails the run, and afterwards what is not allowed is tried
 * and has to be refused.
 *
 * Usage: node scripts/verify-desktop-csp.mjs <desktop.exe> <3d-builder-mcp launcher> <work folder> [report.json]
 * Environment: DESKTOP_DEBUG_PORT (default 9351), DESKTOP_LIVE_PORT (default 38951).
 *
 * The program keeps its data under its identifier, so a run with the released one would use the data of the person at the computer. Outside CI
 * the script therefore refuses to start unless DESKTOP_SEPARATE_IDENTIFIER=1 says the build has an identifier of its own:
 *   npm run build -w @3db/desktop -- --no-bundle --config '{"identifier":"app.3dbuilder.csptest"}'
 *
 * Files are opened through the program's own file input (the DevTools protocol answers it with files of the disk) and exports are real downloads.
 * The system's own "save as" dialog cannot be driven this way: what is saved is saved in place, over the file that was opened.
 */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const [exeArg, launcherArg, workArg, reportArg] = process.argv.slice(2);
assert.ok(exeArg && launcherArg && workArg, 'Usage: node scripts/verify-desktop-csp.mjs <desktop.exe> <launcher> <work folder> [report.json]');
assert.ok(process.env.CI || process.env.DESKTOP_SEPARATE_IDENTIFIER === '1', 'This would use the data of the installed program: see the note at the top of the script');
const exe = resolve(exeArg);
const launcher = resolve(launcherArg);
for (const file of [exe, launcher]) assert.ok(existsSync(file), `${file} is not there`);
const reportPath = resolve(reportArg ?? 'out/desktop-csp/report.json');
const debugPort = Number(process.env.DESKTOP_DEBUG_PORT) || 9351;
const livePort = Number(process.env.DESKTOP_LIVE_PORT) || 38951;
mkdirSync(resolve(workArg), { recursive: true });
mkdirSync(dirname(reportPath), { recursive: true });
const work = mkdtempSync(join(resolve(workArg), 'csp-'));
const downloads = join(work, 'downloads');
mkdirSync(downloads);

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, label, ms = 30_000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() > end) throw new Error(`Timed out: ${label}`);
    await pause(100);
  }
}
const occupied = (port) =>
  new Promise((done) => {
    const socket = createConnection({ host: '127.0.0.1', port });
    const finish = (answer) => (socket.destroy(), done(answer));
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
  });
for (const port of [debugPort, livePort]) assert.equal(await occupied(port), false, `Port ${port} is taken`);

// ------------------------------------------------------------------------------------------------ the MCP server, as an agent runs it

async function server(live) {
  const client = new Client({ name: 'verify-desktop-csp', version: '1' });
  await client.connect(
    new StdioClientTransport({
      command: launcher,
      args: ['--workspace', work, '--locale', 'zh-TW'],
      env: { ...process.env, THREEDB_WORKSPACE: work, THREEDB_LIVE: live ? 'on' : 'off', THREEDB_LIVE_PORT: String(livePort) },
      stderr: 'ignore',
    }),
  );
  const call = async (name, args = {}) => {
    const answer = await client.callTool({ name, arguments: args });
    if (answer.isError) throw new Error(`${name}: ${answer.content[0]?.text}`);
    const text = answer.content.find((c) => c.type === 'text');
    return { data: text ? JSON.parse(text.text) : null, image: answer.content.find((c) => c.type === 'image') };
  };
  return { call, close: () => client.close() };
}

// ------------------------------------------------------------------------------------------------ the window, over the DevTools protocol

let socket;
let nextId = 0;
const pending = new Map();
/** Every session: the page and its workers, with the script each worker runs. */
const sessions = new Map();
const violations = [];
/** The workers seen so far, by the script they run. */
const workersSeen = new Set();
const errors = [];
const choosers = [];
let pageSession = null;

const send = (method, params = {}, sessionId, ms = 120_000) =>
  new Promise((done, fail) => {
    const id = ++nextId;
    const timer = setTimeout(() => (pending.delete(id), fail(new Error(`No answer from the window: ${method}`))), ms);
    pending.set(id, (m) => (clearTimeout(timer), m.error ? fail(new Error(`${method}: ${m.error.message}`)) : done(m.result)));
    socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  });

const MARK = '3db-csp-violation';
/** Reports each violation where it happens; run in the page and in every worker before their own scripts. */
const LISTEN = `addEventListener('securitypolicyviolation', (e) => console.debug('${MARK}', JSON.stringify({ directive: e.effectiveDirective, blocked: e.blockedURI, source: e.sourceFile, line: e.lineNumber, sample: e.sample })))`;
/**
 * The program's file input is in no document, and a dialog that the protocol answers holds no reference to it as a real one does: without one of
 * ours the browser may collect it before it is answered.
 */
const KEEP_INPUTS = `(() => { const click = HTMLInputElement.prototype.click; const kept = (window.__keptInputs = []); HTMLInputElement.prototype.click = function () { if (this.type === 'file') kept.push(this); return click.call(this); }; })()`;

const nameOf = (url) => /\/([^/]*?)-[^/-]*\.m?js$/.exec(url)?.[1] ?? url;
async function attached({ sessionId, targetInfo, waitingForDebugger }) {
  const where = targetInfo.type === 'page' ? 'page' : nameOf(targetInfo.url);
  sessions.set(sessionId, { where, type: targetInfo.type });
  workersSeen.add(where);
  try {
    await send('Runtime.enable', {}, sessionId);
    if (targetInfo.type === 'worker') await send('Runtime.evaluate', { expression: LISTEN }, sessionId);
    await send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }, sessionId);
  } catch (e) {
    if (sessions.has(sessionId)) errors.push(`attach ${where}: ${e.message}`);
  } finally {
    if (waitingForDebugger) await send('Runtime.runIfWaitingForDebugger', {}, sessionId).catch(() => {});
  }
}

function received(m) {
  if (m.id) {
    const answer = pending.get(m.id);
    pending.delete(m.id);
    return void answer?.(m);
  }
  const where = sessions.get(m.sessionId)?.where;
  switch (m.method) {
    case 'Target.attachedToTarget':
      return void attached(m.params);
    case 'Target.detachedFromTarget':
      return void sessions.delete(m.params.sessionId);
    case 'Runtime.consoleAPICalled': {
      const [first, second] = m.params.args;
      if (first?.value === MARK) violations.push({ where, ...JSON.parse(second.value) });
      // Tauri reads every message of the page as its own first and says so when it is not: the program's `3db-folder:` messages (folder.rs) begin with a 3
      else if (m.params.type === 'error' && !/^JSON error: invalid type: integer `3`/.test(first?.value)) errors.push(`${where} console: ${m.params.args.map((a) => a.value ?? a.description).join(' ')}`);
      return;
    }
    case 'Runtime.exceptionThrown':
      return void errors.push(`${where}: ${m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text}`);
    case 'Page.fileChooserOpened':
      return void send('DOM.resolveNode', { backendNodeId: m.params.backendNodeId }, m.sessionId).then((r) => choosers.push(r.object.objectId), (e) => errors.push(`file input: ${e.message}`));
    case 'Page.javascriptDialogOpening':
      return void send('Page.handleJavaScriptDialog', { accept: true }, m.sessionId).catch(() => {});
  }
}

async function evaluate(expression, session = pageSession) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }, session);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
}
const q = JSON.stringify;
const shot = async (name) => {
  const { data } = await send('Page.captureScreenshot', { format: 'png' }, pageSession);
  const bytes = Buffer.from(data, 'base64');
  writeFileSync(join(dirname(reportPath), `${name}.png`), bytes);
};

/** Presses the button of a command, on whichever menu tab it is. */
async function command(id) {
  await until(
    () =>
      evaluate(`(async () => {
        const press = () => { const b = [...document.querySelectorAll('[role="menuitem"][data-help=${q(id)}]')].find((x) => !x.disabled); b?.click(); return !!b; };
        if (press()) return true;
        const tabs = [...document.querySelectorAll('[role=menubar] [data-menu]:not([data-menu=file]) > .tab')];
        for (const tab of tabs) {
          tab.click();
          await new Promise((r) => setTimeout(r, 30));
          if (press()) return true;
        }
        return false;
      })()`),
    `the command ${id} to be enabled`,
  );
}
const press = (selector) => until(() => evaluate(`(() => { const b = document.querySelector(${q(selector)}); if (!b || b.disabled) return false; b.click(); return true; })()`), `${selector} to be there`);
const status = () => evaluate(`document.querySelector('.status-bar')?.textContent ?? ''`);
const volume = async () => Number(/([\d.]+)\s*mm³/.exec(await status())?.[1] ?? NaN);
const errorShown = () => evaluate(`document.querySelector('.notice-toast.error')?.textContent ?? ''`);

async function answerChooser(path) {
  const objectId = await until(() => choosers.shift(), 'the file input');
  await send('DOM.setFileInputFiles', { files: [path], objectId }, pageSession);
}
/** 「開啟舊檔」 with a file of the disk; changes of the open document are not kept. */
async function open(path) {
  assert.equal(choosers.length, 0);
  await command('open');
  await until(async () => {
    if (choosers.length) return true;
    await evaluate(`document.querySelector('.modal .modal-actions button.primary + button')?.click()`); // 「不儲存」
    return false;
  }, 'the file input');
  await answerChooser(path);
}
const titled = (name) => until(() => evaluate(`document.title.includes(${q(name)}) || document.body.innerText.includes(${q(name)})`), `${name} to be open`);

async function downloaded(id, pattern) {
  const before = new Set(readdirSync(downloads));
  await command(id);
  // an export with choices asks first: its first button goes on with what is chosen
  await evaluate(`document.querySelector('.notice-toast.error')?.click()`);
  let asked = false;
  let refusedFor = 0;
  const name = await until(async () => {
    asked ||= await evaluate(`(() => { const b = document.querySelector('.modal button[type=submit], .modal .modal-actions button'); b?.click(); return !!b; })()`);
    const file = readdirSync(downloads).find((f) => !before.has(f) && pattern.test(f) && statSync(join(downloads, f)).size > 0);
    if (file) return file;
    // a warning about a file that was written is shown in the same place, so a refusal is one that is still alone after a while
    const refusal = await errorShown();
    refusedFor = refusal ? refusedFor + 1 : 0;
    if (refusedFor > 30) throw new Error(`${id}: ${refusal}`);
    return null;
  }, `${id} to be downloaded`, 45_000);
  await pause(300);
  return join(downloads, name);
}

// ------------------------------------------------------------------------------------------------ the run

const started = () => until(() => evaluate(`document.readyState === 'complete' && !document.querySelector('.boot-overlay') && !!document.querySelector('.status-bar')`), 'the program to start', 45_000);
const steps = [];
/** DESKTOP_CSP_ONLY: a pattern of step names, to work on one of them; such a run never counts as passed. */
const only = process.env.DESKTOP_CSP_ONLY ? new RegExp(process.env.DESKTOP_CSP_ONLY) : null;
async function step(name, fn) {
  if (only && !/^(start|open a part|export)/.test(name) && !only.test(name)) return;
  const began = Date.now();
  const seen = violations.length;
  try {
    const data = await fn();
    const found = violations.slice(seen);
    assert.deepEqual(found, [], `${name}: the policy blocked something the program needs`);
    steps.push({ name, status: 'passed', ms: Date.now() - began, data });
    console.log(`PASS  ${name}  ${JSON.stringify(data ?? '')}`);
  } catch (e) {
    steps.push({ name, status: 'failed', ms: Date.now() - began, error: e.stack, violations: violations.slice(seen), titles: await evaluate(`[...document.querySelectorAll('.feature-tree [title], .assembly-tree [title]')].map((e) => e.title).filter((t) => t.length > 12)`).catch(() => null), notice: await errorShown().catch(() => null) });
    console.log(`FAIL  ${name}  ${e.message}`);
    await shot(`failed-${steps.length}`).catch(() => {});
    choosers.length = 0;
    // the flows do not depend on each other's state: the rest still runs, from a fresh page, so that one run names everything that fails
    await send('Page.reload', {}, pageSession).catch(() => {});
    await started().catch(() => {});
  }
}

const sample = (from, name) => (copyFileSync(join(repo, from), join(work, name)), join(work, name));
const box = (id, width, height) => [
  { type: 'insertFeature', index: 0, feature: { id: `${id}-sketch`, name: `${id} sketch`, type: 'sketch', suppressed: false, plane: { kind: 'datum', name: 'plane:top' }, entities: [{ id: 'p', type: 'point', x: 0, y: 0 }, { id: 'c', type: 'circle', center: 'p', radius: width / 2 }], constraints: [{ id: 'k1', type: 'coincident', a: 'p', b: '@origin' }, { id: 'k2', type: 'radius', circle: 'c', value: String(width / 2) }] } },
  { type: 'insertFeature', index: 1, feature: { id: `${id}-body`, name: `${id} body`, type: 'extrude', suppressed: false, sketch: `${id}-sketch`, op: 'boss', dir1: { type: 'blind', depth: String(height) } } },
];

let app;
let agent;
let failure = null;
let policies = null;
let browser = null;
const blocked = [];
try {
  const plate = sample('tests/golden/locating-plate.3dbx', '定位板.3dbx');
  sample('tests/golden/diamond-pin.3dbx', '菱形銷.3dbx');
  const outline = { png: join(work, 'outline.png'), pdf: join(work, 'outline.pdf') };
  const files = await server(false);
  try {
    await files.call('assembly_new');
    await files.call('assembly_apply_commands', {
      commands: [
        { type: 'insertComponent', file: { id: 'plate-file', path: '定位板.3dbx' }, component: { id: 'plate', file: 'plate-file', instance: 1, fixed: true, placement: { position: [0, 0, 0], rotation: [0, 0, 0, 1] } } },
        { type: 'insertComponent', file: { id: 'pin-file', path: '菱形銷.3dbx' }, component: { id: 'pin', file: 'pin-file', instance: 1, fixed: false, placement: { position: [-39, 1, 0], rotation: [0, 0, 0, 1] } } },
      ],
    });
    await files.call('assembly_save', { path: '夾具.3dba' });
    await files.call('part_open', { path: '定位板.3dbx' });
    writeFileSync(outline.png, Buffer.from((await files.call('render_view', {})).image.data, 'base64'));
    await files.call('drawing_create', { path: '圖面.3dbd', title: { material: 'S45C' } });
    await files.call('drawing_export', { path: 'outline.pdf', format: 'pdf' });
    await files.call('drawing_annotate', { kind: 'note', text: '未註倒角，表面處理' });
    await files.call('drawing_save', { path: '圖面.3dbd' });
  } finally {
    await files.close();
  }

  app = spawn(exe, [], { stdio: 'ignore', env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${debugPort}` } });
  const version = await until(() => fetch(`http://127.0.0.1:${debugPort}/json/version`).then((r) => r.json(), () => null), 'the window');
  browser = version.Browser;
  socket = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((done, fail) => ((socket.onopen = done), (socket.onerror = fail)));
  socket.onmessage = (e) => received(JSON.parse(e.data));
  const target = await until(async () => (await send('Target.getTargets')).targetInfos.find((t) => t.type === 'page' && t.url.startsWith('http://tauri.localhost')), 'the page of the program');
  pageSession = (await send('Target.attachToTarget', { targetId: target.targetId, flatten: true })).sessionId;
  sessions.set(pageSession, { where: 'page', type: 'page' });
  await send('Page.enable', {}, pageSession);
  // the size of the window as it opens on an ordinary screen: on the small one in CI, tabs of the commands go into a menu
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }, pageSession);
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `${LISTEN};${KEEP_INPUTS}` }, pageSession);
  await send('Page.setInterceptFileChooserDialog', { enabled: true }, pageSession);
  await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
  // the font of a drawing is then fetched as on a computer that has none the program may read; no question is left open on the screen
  await send('Browser.setPermission', { permission: { name: 'local-fonts' }, setting: 'denied', origin: 'http://tauri.localhost' });

  // a target has its address before its page is there: a reload then cancels the first load and leaves about:blank (a cold start in CI)
  await until(() => evaluate(`location.href.startsWith('http://tauri.localhost') && document.readyState === 'complete'`).catch(() => false), 'the first load of the page', 60_000);

  await step('start, with the policy on the page and on every script', async () => {
    await send('Page.reload', { ignoreCache: true }, pageSession); // once more from the start, now that violations are listened for
    await started();
    policies = await evaluate(`(async () => {
      const policy = async (url) => (await fetch(url)).headers.get('content-security-policy');
      const main = document.querySelector('script[type=module][src]').src;
      const workers = [...new Set((await (await fetch(main)).text()).match(/[\\w.]+\\.worker[\\w.]*-[\\w-]+\\.m?js/g))];
      const out = { page: await policy('/') };
      for (const w of workers) out[w] = await policy('/assets/' + w);
      return out;
    })()`);
    assert.match(policies.page ?? '', /default-src 'none'/);
    const workers = Object.entries(policies).filter(([k]) => k !== 'page');
    assert.ok(workers.length >= 5, JSON.stringify(policies));
    for (const [name, policy] of workers) assert.match(policy ?? '', /^default-src 'none'; script-src 'self'/, name);
    await until(() => [...sessions.values()].some((s) => s.where === 'kernel.worker'), 'the kernel worker');
    return { browser, workers: workers.length };
  });

  let first;
  await step('open a part and rebuild it', async () => {
    await open(plate);
    await titled('定位板');
    first = await until(async () => (await volume()) || false, 'the volume of the part', 45_000);
    await shot('part');
    const gl = await evaluate(`[...document.querySelectorAll('canvas')].some((c) => c.width > 300 && c.getContext('webgl2'))`);
    assert.ok(gl, 'the 3D view has no WebGL');
    assert.equal(await errorShown(), '');
    return { volume: first };
  });

  let step3d;
  await step('export STEP, IGES, STL, GLB and a picture', async () => {
    step3d = { step: await downloaded('export-step', /\.step$/i), iges: await downloaded('export-iges', /\.igs$/i), stl: await downloaded('export-stl', /\.stl$/i) };
    const glb = await downloaded('export-glb', /\.glb$/i);
    const picture = await downloaded('export-image', /\.png$/i);
    assert.match(readFileSync(step3d.step, 'latin1').slice(0, 20), /^ISO-10303-21;/);
    assert.equal(readFileSync(glb).subarray(0, 4).toString('latin1'), 'glTF');
    assert.equal(readFileSync(picture).subarray(1, 4).toString('latin1'), 'PNG');
    return Object.fromEntries([...Object.values(step3d), glb, picture].map((f) => [f.slice(downloads.length + 1), statSync(f).size]));
  });

  await step('check an outline against a PNG and a PDF (pdf.js and its worker)', async () => {
    await open(plate);
    await until(async () => Math.abs((await volume()) - first) < 1e-3, 'the part');
    await command('outline-check');
    // the picker of the browser has no input to answer; without it the program uses one
    await evaluate(`window.showOpenFilePicker = undefined`);
    const out = {};
    for (const [kind, path] of Object.entries(outline)) {
      await until(() => evaluate(`!!document.querySelector('[data-outline-check]')`), 'the panel');
      await evaluate(`document.querySelector('[data-outline-check] button:not(.primary)').click()`);
      await answerChooser(path);
      await until(() => evaluate(`document.querySelector('[data-outline-check] [data-field=source]')?.textContent.includes(${q(`outline.${kind}`)})`), `the ${kind}`);
      out[kind] = await until(() => evaluate(`document.querySelectorAll('[data-outline-check] li input[data-candidate]').length`), `outlines in the ${kind}`);
    }
    await evaluate(`document.querySelector('[data-outline-check] .measure-head button').click()`);
    return out;
  });

  await step('import IGES (its own worker reads it first)', async () => {
    await open(step3d.iges);
    await until(async () => Math.abs((await volume()) - first) < 1e-2 && (await evaluate(`document.querySelectorAll('[data-feature-row]').length`)) === 1, 'the IGES body', 45_000);
    return { volume: await volume() };
  });

  await step('import STEP and recognise its features (the job worker)', async () => {
    await open(sample('tests/fixtures/step/plate-with-hole.step', 'plate-with-hole.step'));
    await until(async () => (await evaluate(`document.querySelectorAll('[data-feature-row]').length`)) === 1 && (await volume()) > 0 && Math.abs((await volume()) - first) > 1, 'the STEP body', 45_000);
    const before = await volume();
    await evaluate(`document.querySelector('[data-feature-row]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 300 }))`);
    await press('[data-action="recognize-features"]');
    const rows = await until(async () => {
      const n = await evaluate(`document.querySelectorAll('[data-feature-row]').length`);
      return n > 1 && n;
    }, 'the recognised features', 60_000);
    assert.ok(Math.abs((await volume()) - before) < 1e-2);
    return { volume: before, features: rows };
  });

  await step('import STL and measure on it (the mesh worker)', async () => {
    await open(join(work, '菱形銷.3dbx')); // small, so that the mesh of the plate shows around it
    await titled('菱形銷');
    await until(async () => (await volume()) > 0 && (await volume()) < 3000, 'the pin');
    const rows = await evaluate(`document.querySelectorAll('[data-feature-row]').length`);
    await evaluate(`window.showOpenFilePicker = undefined`);
    await command('import-step');
    await answerChooser(step3d.stl);
    await press('.modal .modal-actions button'); // the unit: mm, as offered
    await until(() => evaluate(`document.querySelectorAll('[data-feature-row]').length === ${rows + 1}`), 'the mesh');
    await pause(500); // the view fits the mesh
    await command('measure-part');
    // a place of the view left of the pin and below the panels, where only the mesh is
    const [x, y] = await evaluate(`(() => { const r = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0].getBoundingClientRect(); return [r.x + r.width * 0.25, r.y + r.height * 0.6]; })()`);
    const mouse = (type, more = {}) => send('Input.dispatchMouseEvent', { type, x, y, ...more }, pageSession);
    const click = async () => {
      await mouse('mouseMoved');
      await mouse('mousePressed', { button: 'left', buttons: 1, clickCount: 1 });
      await mouse('mouseReleased', { button: 'left', clickCount: 1 });
    };
    await click(); // the first click asks the worker what there is to pick on the mesh
    await until(() => workersSeen.has('meshPicks.worker'), 'the mesh worker', 10_000);
    await pause(1500); // its answer
    // until the answer that click counts as one on nothing, which the panel keeps as a pick it cannot measure (so without the policy too: ADR 0344)
    await evaluate(`document.querySelector('.measure-panel .measure-head button:first-of-type').click()`);
    await click();
    // the top of the plate, 120 by 80 less its holes: the only number of four digits there
    const area = await until(async () => /\b\d{4}(\.\d+)?\b/.exec(await evaluate(`document.querySelector('.measure-panel')?.innerText ?? ''`))?.[0], 'the area of a flat region of the mesh', 10_000);
    await shot('mesh');
    await evaluate(`document.querySelector('.measure-panel .measure-head button:last-child').click()`);
    return { area };
  });

  await step('AI control: connect, change the part, save in place, open again', async () => {
    await open(plate);
    await until(async () => Math.abs((await volume()) - first) < 1e-3, 'the part');
    agent = await server(true);
    const { code } = (await agent.call('live_status')).data;
    await command('ai-control');
    await until(() => evaluate(`!!document.querySelector('[data-ai-code]')`), 'the dialog');
    const installed = await evaluate(`new Promise((r) => setTimeout(() => r(!!document.querySelector('[data-mcp-bundled]')), 500))`);
    await evaluate(`(() => { const e = document.querySelector('[data-ai-code]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, ${q(code)}); e.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await press('.ai-control-dialog button[type=submit]');
    await until(async () => (await agent.call('live_status')).data.connected, 'the connection');
    const features = (await agent.call('part_summary')).data.features.length;
    const { data } = await agent.call('apply_commands', { commands: [{ type: 'addVariable', variable: { id: 'csp-var', name: 'CspCheck', expr: '12' } }] });
    assert.equal(data.committed, true);
    await evaluate(`[...document.querySelectorAll('.ai-control-dialog .modal-actions button')].at(-1).click()`);
    const before = readFileSync(plate);
    await command('save');
    await until(() => !readFileSync(plate).equals(before) && statSync(plate).size > 0, 'the file to be written');
    await pause(500);
    await agent.close();
    agent = null;
    const saved = spawnSync(process.execPath, [join(repo, 'scripts/3dbx.mjs'), 'cat', plate], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).stdout;
    assert.ok(saved.includes('CspCheck'), 'the change is not in the file');
    await open(plate);
    await until(async () => Math.abs((await volume()) - first) < 1e-3, 'the saved part');
    return { launcherFoundByTheProgram: installed, features };
  });

  await step('open an assembly with its parts and check it for interference', async () => {
    await open(join(work, '夾具.3dba'));
    await until(() => evaluate(`[...document.querySelectorAll('.status-bar span')].some((s) => /\\b2\\b/.test(s.textContent)) && !document.querySelector('.status-bar .whats-wrong-button.error')`), 'both parts', 45_000);
    await pause(1000);
    await shot('assembly');
    await command('interference');
    await until(() => evaluate(`!!document.querySelector('[data-field=summary]') || (document.querySelector('.measure-panel .measure-head button:not(.primary):not(:disabled)')?.click(), false)`), 'the answer', 45_000);
    const answer = await evaluate(`document.querySelector('[data-field=summary]').textContent`);
    await evaluate(`document.querySelector('.measure-panel .measure-head button.primary').click()`);
    const both = await downloaded('export-step', /\.step$/i);
    return { answer, step: statSync(both).size };
  });

  await step('open a drawing and export it, with a Chinese font fetched for the PDF', async () => {
    await open(join(work, '圖面.3dbd'));
    const lines = await until(async () => {
      const n = await evaluate(`document.querySelectorAll('.drawing-paper svg *').length`);
      return n > 100 && n;
    }, 'the drawing', 45_000);
    await until(() => evaluate(`document.querySelector('.drawing-paper').textContent.includes('未註倒角')`), 'the note');
    await shot('drawing');
    const svg = await downloaded('drw-svg', /\.svg$/i);
    const dxf = await downloaded('drw-dxf', /\.dxf$/i);
    assert.match(readFileSync(svg, 'utf8'), /<svg/);
    assert.match(readFileSync(dxf, 'latin1').slice(0, 40), /SECTION/);
    // the program gives a font 4 seconds; a slow network is not what is tested here, so it is asked up to five times
    let pdf;
    let tries = 0;
    do {
      pdf = await downloaded('drw-pdf', /\.pdf$/i);
    } while (!readFileSync(pdf, 'latin1').includes('/FontFile2') && ++tries < 5);
    assert.ok(readFileSync(pdf, 'latin1').includes('/FontFile2'), 'no font in the PDF');
    return { elements: lines, svg: statSync(svg).size, dxf: statSync(dxf).size, pdf: statSync(pdf).size, retries: tries };
  });

  await step('every address a drawing font comes from is reached', async () => {
    const urls = [...readFileSync(join(repo, 'apps/web/src/fonts/fontManager.ts'), 'utf8').matchAll(/'(https:[^']+)'/g)].map((m) => m[1]);
    assert.ok(urls.length >= 3);
    const got = await evaluate(`Promise.all(${q(urls)}.map((u) => fetch(u, { method: 'HEAD' }).then((r) => r.status, (e) => String(e))))`);
    assert.deepEqual(got, urls.map(() => 200));
    return Object.fromEntries(urls.map((u, i) => [u, got[i]]));
  });

  // ---------------------------------------------------------------------------------------------- what has to be refused

  assert.equal(only, null, 'only some of the steps ran');
  const flowErrors = [...errors]; // refusing what follows also writes errors, as it should

  /** Runs `code` from a timer, as the page's or the worker's own code (the protocol's own evaluation is not held to the policy), and expects a violation. */
  async function refused(session, where, name, directive, code) {
    const from = violations.length;
    const out = await evaluate(`new Promise((done) => setTimeout(async () => { try { done({ value: String(await (async () => { ${code} })()) }); } catch (e) { done({ error: String(e) }); } }))`, session);
    const hit = await until(() => violations.slice(from).find((v) => v.where === where && v.directive === directive), `${where}: ${name} to be refused`, 2_000).catch(() => null);
    blocked.push({ where, name, directive, refused: !!hit, blocked: hit?.blocked, ...out });
    console.log(`${hit ? 'PASS' : 'FAIL'}  refused in ${where}: ${name}  ${hit ? hit.blocked : JSON.stringify(out)}`);
    return hit;
  }
  const evals = [
    ['eval', 'script-src', `return eval('1 + 1')`],
    ['new Function', 'script-src', `return new Function('return 1')()`],
  ];
  const away = [
    ['fetch from another host', 'connect-src', `return (await fetch('https://example.com/')).status`],
    ['a file of the font host that is not a font', 'connect-src', `return (await fetch('https://cdn.jsdelivr.net/npm/three/package.json')).status`],
  ];
  const element = (tag, set, wait = '') => `const e = document.createElement('${tag}'); ${set}; document.body.append(e); await new Promise((r) => { e.onload = e.onerror = r; setTimeout(r, 1500); }); ${wait} e.remove();`;
  for (const [name, directive, code] of [
    ...evals,
    ...away,
    ['a socket to another host', 'connect-src', `new WebSocket('wss://example.com/')`],
    ['a script in the page', 'script-src-elem', element('script', `e.textContent = 'window.__injected = 1'`, `if (window.__injected) return 'it ran';`)],
    ['a script of another host', 'script-src-elem', element('script', `e.src = 'https://cdn.jsdelivr.net/npm/three/build/three.cjs'`)],
    ['an event attribute', 'script-src-attr', `document.body.insertAdjacentHTML('beforeend', '<i id="csp-i" onclick="window.__injected = 1"></i>'); document.getElementById('csp-i').click(); document.getElementById('csp-i').remove(); return window.__injected`],
    ['a picture of another host', 'img-src', element('img', `e.src = 'https://example.com/a.png'`)],
    ['a style in the page', 'style-src-elem', element('style', `e.textContent = 'body{}'`)],
    ['a frame', 'frame-src', element('iframe', `e.src = 'https://example.com/'`)],
    ['a plug-in object', 'object-src', element('object', `e.data = 'https://example.com/a.swf'`)],
    ['a worker made of text', 'worker-src', `new Worker(URL.createObjectURL(new Blob(['1'], { type: 'text/javascript' })))`],
    ['another base address', 'base-uri', element('base', `e.href = 'https://example.com/'`)],
    ['a form sent away', 'form-action', element('form', `e.action = 'https://example.com/'; e.target = '_self'; setTimeout(() => e.submit())`)],
  ]) await refused(pageSession, 'page', name, directive, code);

  for (const file of Object.keys(policies).filter((k) => k !== 'page')) {
    const where = nameOf(`/${file}`);
    const known = new Set(sessions.keys());
    await evaluate(`(window.__probes ??= []).push(new Worker('/assets/${file}', { type: 'module' })); 0`);
    const session = await until(() => [...sessions].find(([id, s]) => !known.has(id) && s.where === where)?.[0], `a ${where}`);
    await pause(500);
    const occt = ['kernel.worker', 'job.worker', 'probe.worker'].includes(where);
    for (const [name, directive, code] of [...(occt ? [] : evals), ...away, ['a module of another host', 'script-src-elem', `await import('https://cdn.jsdelivr.net/npm/three/build/three.module.js')`]])
      await refused(session, where, name, directive, code);
    await evaluate(`window.__probes.pop().terminate()`);
  }
  const failed = steps.filter((x) => x.status === 'failed').map((x) => x.name);
  assert.deepEqual({ failed, errors: flowErrors, let: blocked.filter((b) => !b.refused) }, { failed: [], errors: [], let: [] });
} catch (e) {
  failure = e;
} finally {
  await agent?.close().catch(() => {});
  socket?.close();
  // only the program this script started, with the web view processes it started itself
  if (app?.pid && app.exitCode === null) spawnSync('taskkill', ['/PID', String(app.pid), '/T', '/F'], { stdio: 'ignore' });
}

writeFileSync(
  reportPath,
  `${JSON.stringify({ status: failure ? 'failed' : 'passed', exe, browser, policies, steps, refused: blocked, errors, failure: failure && String(failure.stack ?? failure) }, null, 2)}\n`,
);
console.log(JSON.stringify({ status: failure ? 'failed' : 'passed', report: reportPath, flows: steps.filter((s) => s.status === 'passed').length, refused: blocked.filter((b) => b.refused).length }));
if (failure) {
  console.error(failure);
  process.exitCode = 1;
}
