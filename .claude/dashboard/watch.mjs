// 監聽 verify-ui 日誌與最終 JSON；一有變動就重算 state.json 與 checkpoint.jsonl。
import { watch } from 'node:fs';
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const targets = [
  join(HERE, 'verify-ui-live.log'),
  join(ROOT, '.claude', 'verify-ui-2026-12-21.json'),
];
let timer = null;
let running = false;

function refresh() {
  if (running) return;
  running = true;
  const p = spawn(process.execPath, [join(HERE, 'update-state.mjs')], { cwd: ROOT, stdio: 'ignore' });
  p.on('exit', () => { running = false; });
}
function schedule() {
  clearTimeout(timer);
  timer = setTimeout(refresh, 400);
}
for (const t of targets) {
  try { watch(t, schedule); } catch { /* 尚未建立時由下一次手動更新接手 */ }
}
console.log('watching:', targets.join(', '));
