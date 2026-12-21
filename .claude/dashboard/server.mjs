// 本機 HTTP 供應儀表板，避開 file:// 快取；狀態與 checkpoint 即時落盤。
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.DASHBOARD_PORT) || 8123;
const FILES = {
  '/': ['dashboard.html', 'text/html; charset=utf-8'],
  '/dashboard.html': ['dashboard.html', 'text/html; charset=utf-8'],
  '/api/state': ['state.json', 'application/json; charset=utf-8'],
  '/api/checkpoint': ['checkpoint.jsonl', 'text/plain; charset=utf-8'],
  '/api/log': ['verify-ui-live.log', 'text/plain; charset=utf-8'],
};

const send = (res, status, body, type = 'text/plain; charset=utf-8') => {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store, no-cache, must-revalidate' });
  res.end(body);
};

createServer((req, res) => {
  const path = (req.url ?? '/').split('?')[0];
  if (req.method === 'POST' && path === '/api/state') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      try {
        const patch = JSON.parse(body);
        const file = join(HERE, 'state.json');
        const prev = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
        writeFileSync(file, JSON.stringify({ ...prev, ...patch, updatedAt: new Date().toISOString() }, null, 2));
        send(res, 200, 'ok');
      } catch (e) {
        send(res, 400, String(e));
      }
    });
    return;
  }
  const entry = FILES[path];
  if (!entry) return send(res, 404, 'not found');
  const [name, type] = entry;
  const file = join(HERE, name);
  if (!existsSync(file)) return send(res, 404, `${name} not ready`);
  try {
    send(res, 200, readFileSync(file), type);
  } catch (e) {
    send(res, 500, String(e));
  }
}).listen(PORT, '127.0.0.1', () => {
  console.log(`dashboard: http://127.0.0.1:${PORT}/`);
});
