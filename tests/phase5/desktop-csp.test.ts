import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * The content security policy of the desktop program (ADR 0344), held against what the sources need: it must not go back to none, not become
 * wider than what is used, and not refuse what is used. That the packaged program works under it, and refuses the rest, is
 * scripts/verify-desktop-csp.mjs's to prove (the Windows release package workflow runs it on the installed program).
 */

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

interface Sources {
  /** The policy of the page, as tauri.conf.json has it. */
  csp: unknown;
  security: Record<string, unknown>;
  /** Whether Tauri makes the window itself, without the hook for the workers. */
  created: unknown;
  main: string;
  workerCsp: string;
  /** Each worker's source by its name (`kernel.worker`). */
  workers: Record<string, string>;
  fonts: string;
  svg: string;
  index: string;
}

const conf = JSON.parse(read('apps/desktop/src-tauri/tauri.conf.json')) as { app: { windows: { create?: boolean }[]; security: Record<string, unknown> } };
const now: Sources = {
  csp: conf.app.security.csp,
  security: conf.app.security,
  created: conf.app.windows[0]!.create,
  main: read('apps/desktop/src-tauri/src/main.rs'),
  workerCsp: read('apps/desktop/src-tauri/src/worker_csp.rs'),
  workers: Object.fromEntries(
    readdirSync(new URL('../../apps/web/src/worker/', import.meta.url))
      .filter((f) => f.endsWith('.worker.ts'))
      .map((f) => [f.slice(0, -3), read(`apps/web/src/worker/${f}`)]),
  ),
  fonts: read('apps/web/src/fonts/fontManager.ts'),
  svg: read('packages/drawing/src/svg.ts'),
  index: read('apps/web/index.html'),
};

/** What the page may load, each with the code that needs it. Something new belongs here only with such a place. */
const PAGE: Record<string, string[]> = {
  'default-src': ["'none'"],
  'script-src': ["'self'"],
  'worker-src': ["'self'"],
  'style-src': ["'self'"],
  'img-src': ["'self'", 'data:'], // the pictures of shaded views, sketch pictures and outline checks (data:)
  'connect-src': [
    "'self'",
    'http://ipc.localhost', // Tauri's commands on Windows (shellFolder.ts, the AI control dialog)
    'ws://127.0.0.1:*', // AI control: the port is the user's choice (live control of the MCP server)
    'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/', // fontManager.ts
    'https://cdn.jsdelivr.net/gh/lxgw/LxgwWenKaiTC@1.530/fonts/TTF/', // fontManager.ts
  ],
  'base-uri': ["'none'"],
  'form-action': ["'none'"],
};
const STRICT = "default-src 'none'; script-src 'self'";
const OCCT = "default-src 'none'; script-src 'self' 'unsafe-eval'; connect-src 'self'";

/** Everything wrong with the policy; empty: it is there, no wider than listed, and lets through what the sources use. */
function problems(s: Sources): string[] {
  const out: string[] = [];
  const csp = s.csp as Record<string, string> | null;
  if (!csp || typeof csp !== 'object') return ['the page has no policy'];
  for (const name of new Set([...Object.keys(PAGE), ...Object.keys(csp)])) {
    const has = (csp[name] ?? '').split(/\s+/).filter(Boolean);
    const may = PAGE[name] ?? [];
    for (const x of has) if (!may.includes(x)) out.push(`${name} allows ${x}`);
    for (const x of may) if (!has.includes(x)) out.push(`${name} lacks ${x}`);
  }
  if (s.security.dangerousDisableAssetCspModification) out.push('Tauri is told not to guard its own scripts and styles');
  if (s.security.devCsp === null) out.push('no policy in development');

  // the workers: the window has to be made with the hook, and the list has to be the workers that load OCCT
  if (s.created !== false) out.push('Tauri makes the window itself, without the hook for the workers');
  if (!/from_config\([^;]*\.on_web_resource_request\(worker_csp::add\)\.build\(\)/.test(s.main)) out.push('the hook for the workers is not on the window');
  const constant = (name: string) => new RegExp(`const ${name}: &str = "([^"]*)";`).exec(s.workerCsp)?.[1];
  if (constant('STRICT') !== STRICT) out.push(`the workers' policy is ${constant('STRICT')}`);
  if (constant('OCCT') !== OCCT) out.push(`the OCCT workers' policy is ${constant('OCCT')}`);
  const listed = [...(/const OCCT_WORKERS[^=]*= &\[([^\]]*)\]/.exec(s.workerCsp)?.[1] ?? '').matchAll(/"([^"]+)"/g)].map((m) => m[1]!).sort();
  const loading = Object.entries(s.workers).filter(([, source]) => /from 'libcascade/.test(source)).map(([name]) => name).sort();
  if (listed.join() !== loading.join()) out.push(`may evaluate text: ${listed.join()}; loads OCCT: ${loading.join()}`);

  // what the sources fetch and show
  const addresses = [...s.fonts.matchAll(/https?:\/\/[^'"`\s]+/g)].map((m) => m[0]);
  if (addresses.length === 0) out.push('no address found in fontManager.ts: this check looks at nothing');
  for (const a of addresses) if (!(csp['connect-src'] ?? '').split(/\s+/).some((x) => x.endsWith('/') && a.startsWith(x))) out.push(`refused font: ${a}`);
  if (/\sstyle=|<style/.test(s.svg)) out.push('the sheet on screen has styles in its markup, which are refused');
  if (/<script(?![^>]*\ssrc=)|\son\w+=|<style|\sstyle=/.test(s.index)) out.push('index.html has a script or a style of its own, which is refused');
  return out;
}

describe('the content security policy of the desktop program (ADR 0344)', () => {
  it('is there, allows only what is listed, and lets through what the sources use', () => {
    expect(problems(now)).toEqual([]);
  });

  const page = now.csp as Record<string, string>;
  const withPage = (patch: Record<string, string>): Partial<Sources> => ({ csp: { ...page, ...patch } });
  const without = (name: string): Partial<Sources> => ({ csp: Object.fromEntries(Object.entries(page).filter(([k]) => k !== name)) });
  const broken: [string, Partial<Sources>, string][] = [
    ['no policy', { csp: null }, 'the page has no policy'],
    ['no policy key', { csp: undefined }, 'the page has no policy'],
    ['eval on the page', withPage({ 'script-src': "'self' 'unsafe-eval'" }), "script-src allows 'unsafe-eval'"],
    ['scripts in the page', withPage({ 'script-src': "'self' 'unsafe-inline'" }), "script-src allows 'unsafe-inline'"],
    ['styles in the page', withPage({ 'style-src': "'self' 'unsafe-inline'" }), "style-src allows 'unsafe-inline'"],
    ['any host', withPage({ 'connect-src': `${page['connect-src']} *` }), 'connect-src allows *'],
    ['any https host', withPage({ 'connect-src': `${page['connect-src']} https:` }), 'connect-src allows https:'],
    ['the whole font host', withPage({ 'connect-src': `${page['connect-src']} https://cdn.jsdelivr.net` }), 'connect-src allows https://cdn.jsdelivr.net'],
    ['another directive', withPage({ 'frame-src': 'https:' }), 'frame-src allows https:'],
    ['no default', without('default-src'), "default-src lacks 'none'"],
    ['forms may be sent', without('form-action'), "form-action lacks 'none'"],
    ['AI control refused', withPage({ 'connect-src': page['connect-src']!.replace('ws://127.0.0.1:*', '') }), 'connect-src lacks ws://127.0.0.1:*'],
    ['the window made by Tauri', { created: undefined }, 'Tauri makes the window itself, without the hook for the workers'],
    ['no hook', { main: now.main.replace('.on_web_resource_request(worker_csp::add)', '') }, 'the hook for the workers is not on the window'],
    ['eval in every worker', { workerCsp: now.workerCsp.replace(`"${STRICT}"`, `"${OCCT}"`) }, `the workers' policy is ${OCCT}`],
    ['a worker too many with eval', { workerCsp: now.workerCsp.replace('"probe.worker"]', '"probe.worker", "meshPicks.worker"]') }, 'may evaluate text: job.worker,kernel.worker,meshPicks.worker,probe.worker; loads OCCT: job.worker,kernel.worker,probe.worker'],
    ['a new OCCT worker', { workers: { ...now.workers, 'new.worker': "import { init } from 'libcascade';" } }, 'may evaluate text: job.worker,kernel.worker,probe.worker; loads OCCT: job.worker,kernel.worker,new.worker,probe.worker'],
    ['a font from elsewhere', { fonts: `${now.fonts}\n'https://fonts.example.com/a.ttf'` }, 'refused font: https://fonts.example.com/a.ttf'],
    ['a sheet with styles', { svg: `${now.svg}\n<g style="fill:red">` }, 'the sheet on screen has styles in its markup, which are refused'],
  ];
  it.each(broken)('notices: %s', (_what, patch, problem) => {
    expect(problems({ ...now, ...patch })).toContain(problem);
  });
});
