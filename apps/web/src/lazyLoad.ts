/**
 * Files the page loads only when they are needed: a dynamic import, a worker (ADR 0331). The site's files carry a hash in their names and a new
 * deployment takes the old ones away, so a page opened before it finds them gone. The failure is then not the user's file nor the command, and the
 * cure is to load the page again: every late load goes through here, so that this is said wherever it happens.
 */

/** Why a part of the program did not load: the site answers (it was most likely updated; loading the page again helps), or it cannot be reached. */
export type LoadTrouble = 'updated' | 'offline';

let tell: (trouble: LoadTrouble) => void = () => undefined;

/** Who tells the user. */
export function onLoadTrouble(listener: (trouble: LoadTrouble) => void): void {
  tell = listener;
}

/**
 * Whether the site can be reached. What it answers does not matter: just after a deployment its cache still serves some of the files taken away (GitHub
 * Pages, for ten minutes, whatever the query says), so finding this page's own file there would not mean that the site is still the same.
 */
export async function loadTrouble(ask: typeof fetch = fetch, url: string = import.meta.url): Promise<LoadTrouble> {
  try {
    await ask(url, { method: 'HEAD', cache: 'no-store' });
    return 'updated';
  } catch {
    return 'offline';
  }
}

async function report(): Promise<void> {
  tell(await loadTrouble());
}

/** A dynamic import; when it fails the user is told what helps, and the error goes on to the caller. */
export async function lazy<T>(load: Promise<T>): Promise<T> {
  try {
    return await load;
  } catch (e) {
    void report();
    throw e;
  }
}

/** The part of a `Worker` that is watched. */
interface Watched {
  addEventListener(type: 'error', listener: (e: Event) => void): void;
}

/**
 * Watches a new worker for its script not loading. The browser says that with an `error` event that has no message, where an exception inside the worker
 * has one; a call to the worker is then never answered, so whoever waits for one is told by `failed`.
 */
export function watchLoad<W extends Watched>(worker: W, failed?: () => void): W {
  worker.addEventListener('error', (e) => {
    if ((e as Partial<ErrorEvent>).message) return;
    failed?.();
    void report();
  });
  return worker;
}
