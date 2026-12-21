// 將 verify:ui 的即時輸出彙整成可續跑的狀態檔與 checkpoint。
// 用法：node .claude/dashboard/update-state.mjs [--done]
// 本檔位於 .claude/dashboard/，不屬於 app 的模組圖，執行 verify:ui 期間不會觸發熱更新。
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { uiJobs } from '../../scripts/ui-jobs.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..');
const LOG = join(HERE, 'verify-ui-live.log');
const STATE = join(HERE, 'state.json');
const CHECKPOINT = join(HERE, 'checkpoint.jsonl');
const FINAL_JSON = join(ROOT, '.claude', 'verify-ui-2026-12-21.json');
const DONE = process.argv.includes('--done');

const META = {
  task: '補跑 1f35fa6d 推送前完整 verify:ui',
  commit: '87e7dfae22e08e8848de14530f46b07b0452ac3d',
  ancestor: '1f35fa6d',
  baseForRepro: '9f5b05b5',
  ports: { debug: 9333, samples: 5393, dashboard: 8123 },
  sourceModifiedDuringRun: false,
  startedAt: '2026-12-21T11:24:56.000Z',
  command: 'npm run verify:ui -- --json .claude/verify-ui-2026-12-21.json',
};

const jobs = uiJobs(join(ROOT, 'tests', 'e2e'));
const totalJobs = jobs.reduce((n, j) => n + j.calls.length, 0);

const prior = existsSync(STATE) ? JSON.parse(readFileSync(STATE, 'utf8')) : {};
const results = [];
const seen = new Map();

if (existsSync(FINAL_JSON)) {
  for (const row of JSON.parse(readFileSync(FINAL_JSON, 'utf8'))) results.push(row);
} else if (existsSync(LOG)) {
  const lines = readFileSync(LOG, 'utf8').split(/\r?\n/);
  const re = /^(PASS|FAIL|ERROR|CONSOLE|KNOWN|NO\s+ENTRY)\s+(\S+)\s+(\S+)\s+(\d+(?:\.\d+)?)s(?:\s+(.*))?$/;
  for (const line of lines) {
    const m = line.match(re);
    if (!m) continue;
    const [, statusRaw, file, call, secondsRaw, detail] = m;
    const status = statusRaw.replace(/\s+/g, ' ');
    const row = { file, call, status, seconds: Number(secondsRaw), detail: detail ?? '' };
    const cm = detail?.match(/(\d+) console error\(s\)/);
    if (cm) row.consoleErrors = Array.from({ length: Number(cm[1]) }, () => '(詳見日誌)');
    seen.set(`${file}\u0000${call}`, row);
  }
  results.push(...seen.values());
}

const count = (s) => results.filter((r) => r.status === s).length;
const consoleErrors = results.reduce((n, r) => n + (Array.isArray(r.consoleErrors) ? r.consoleErrors.length : 0), 0);
const done = DONE || existsSync(FINAL_JSON);
const state = {
  ...prior,
  ...META,
  updatedAt: new Date().toISOString(),
  done,
  totalJobs,
  processed: results.length,
  counts: {
    PASS: count('PASS'),
    KNOWN: count('KNOWN'),
    FAIL: count('FAIL'),
    ERROR: count('ERROR'),
    CONSOLE: count('CONSOLE'),
    'NO ENTRY': count('NO ENTRY'),
  },
  consoleErrors,
  results,
};

writeFileSync(STATE, JSON.stringify(state, null, 2));
// 只把 PASS/KNOWN 寫入 checkpoint，與 verify-ui 的 resume 條件一致；中斷後可用 --checkpoint 續跑。
const resumable = results.filter((r) => r.status === 'PASS' || r.status === 'KNOWN');
writeFileSync(CHECKPOINT, resumable.map((r) => JSON.stringify({
  file: r.file, call: r.call, status: r.status, seconds: r.seconds, detail: r.detail,
})).join('\n') + (resumable.length ? '\n' : ''));

console.log(`state updated: ${results.length}/${totalJobs} jobs, done=${done}, consoleErrors=${consoleErrors}`);
