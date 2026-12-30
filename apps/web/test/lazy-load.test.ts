import { afterEach, describe, expect, it, vi } from 'vitest';
import { JobStopped, startJob } from '../src/worker/job';
import { lazy, loadTrouble, onLoadTrouble, watchLoad, type LoadTrouble } from '../src/lazyLoad';

/** ADR 0331: a page left open over a deployment finds the files it loads late gone. */
const answers = (status: number) => vi.fn(async () => new Response(null, { status }));
const unreachable = () => vi.fn(async () => Promise.reject(new TypeError('Failed to fetch')));

function heard(): LoadTrouble[] {
  const all: LoadTrouble[] = [];
  onLoadTrouble((t) => all.push(t));
  return all;
}

afterEach(() => {
  onLoadTrouble(() => undefined);
  vi.unstubAllGlobals();
});

describe('why a part of the program did not load', () => {
  it('the site answers, whatever it says: the page is old', async () => {
    // 200 too: the cache of GitHub Pages goes on serving a file for some minutes after it was taken away
    for (const status of [200, 404, 503]) expect(await loadTrouble(answers(status), 'https://site/app.js')).toBe('updated');
  });
  it('the site cannot be reached: reloading would only lose the page', async () => {
    expect(await loadTrouble(unreachable(), 'https://site/app.js')).toBe('offline');
  });
  it('asks past the cache of the browser', async () => {
    const ask = answers(200);
    await loadTrouble(ask, 'https://site/app.js');
    expect(ask).toHaveBeenCalledWith('https://site/app.js', { method: 'HEAD', cache: 'no-store' });
  });
});

describe('a dynamic import', () => {
  it('that fails is told, and its error still reaches the caller', async () => {
    vi.stubGlobal('fetch', answers(404));
    const told = heard();
    await expect(lazy(Promise.reject(new TypeError('Failed to fetch dynamically imported module')))).rejects.toThrow('dynamically imported');
    await vi.waitFor(() => expect(told).toEqual(['updated']));
  });
  it('that loads says nothing', async () => {
    const ask = answers(200);
    vi.stubGlobal('fetch', ask);
    const told = heard();
    expect(await lazy(Promise.resolve(7))).toBe(7);
    expect(ask).not.toHaveBeenCalled();
    expect(told).toEqual([]);
  });
});

describe('a worker', () => {
  class FakeWorker extends EventTarget {
    onerror: ((e: ErrorEvent) => unknown) | null = null;
    terminate = vi.fn();
    fail(message?: string): void {
      const e = Object.assign(new Event('error'), message === undefined ? {} : { message }) as ErrorEvent;
      this.dispatchEvent(e);
      this.onerror?.(e);
    }
  }

  it('whose script did not load is told, and so is whoever waits for it', async () => {
    vi.stubGlobal('fetch', unreachable());
    const told = heard();
    const failed = vi.fn();
    watchLoad(new FakeWorker(), failed).fail();
    expect(failed).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(told).toEqual(['offline']));
  });
  it('that threw while running is not taken for one that did not load', async () => {
    const ask = answers(200);
    vi.stubGlobal('fetch', ask);
    const told = heard();
    const failed = vi.fn();
    watchLoad(new FakeWorker(), failed).fail('Uncaught RangeError');
    await Promise.resolve();
    expect(failed).not.toHaveBeenCalled();
    expect(ask).not.toHaveBeenCalled();
    expect(told).toEqual([]);
  });
  it('of a job ends the job with a reason that can be read, not with 「undefined」', async () => {
    const worker = new FakeWorker();
    const job = startJob(() => worker, () => new Promise(() => undefined), async () => 1, 1000);
    worker.fail();
    const e = await job.answer.catch((x: unknown) => x);
    expect(e).toBeInstanceOf(JobStopped);
    expect((e as JobStopped).reason).toBe('crashed');
    expect((e as JobStopped).message).not.toMatch(/undefined|^crashed$|^$/);
    expect(worker.terminate).toHaveBeenCalled();
  });
});

it('every worker and dynamic import of the page goes through here', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const root = join(import.meta.dirname, '../src');
  const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f));
  let seen = 0;
  for (const f of files) {
    for (const line of readFileSync(join(root, f), 'utf8').split('\n')) {
      if (/^\s*(\*|\/\/|\/\*)/.test(line)) continue;
      if (/new Worker\(/.test(line)) {
        seen++;
        expect(line, f).toContain('watchLoad(new Worker(');
      }
      if (/await .*\bimport\(/.test(line) && !/import\('(node:)?fs'\)/.test(line)) {
        seen++;
        expect(line, f).toContain('lazy(import(');
      }
    }
  }
  expect(seen).toBeGreaterThanOrEqual(6);
});
