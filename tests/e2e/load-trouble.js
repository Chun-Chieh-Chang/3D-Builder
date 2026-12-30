// A part of the program that no longer loads (ADR 0331): the page says so and what helps, and does not wait for ever.
// await __loadTrouble.run();
const here = import.meta.url.slice(0, import.meta.url.lastIndexOf('/') + 1);
await import(here + 'phase1-demo-parts.js?' + Date.now());
const H = window.__ui;
const { store } = H;
const check = (ok, message) => { if (!ok) throw new Error(message); };
const until = async (test, what) => {
  for (let i = 0; i < 150; i++) { if (test()) return; await new Promise((r) => setTimeout(r, 100)); }
  throw new Error('timeout waiting for ' + what);
};
const banner = () => document.querySelector('.notice-toast.load-trouble');

window.__loadTrouble = { run: async () => {
  H.ready();
  const real = window.Worker;
  // what a page left open over a deployment finds: the worker's file is not there
  const gone = URL.createObjectURL(new Blob([''], { type: 'text/javascript' }));
  URL.revokeObjectURL(gone);
  try {
    window.Worker = class extends real { constructor(url, options) { super(String(url).includes('kernel.worker') ? gone : url, options); } };
    store.restartWorker();
    await until(banner, 'the banner');
  } finally {
    window.Worker = real;
  }
  check(store.getState().loadTrouble === 'updated', 'the site answers, so the page is what is old');
  check(store.getState().bootError, 'the view says the kernel did not load');
  await until(() => document.querySelector('.boot-overlay')?.textContent.includes(store.getState().bootError), 'the reason in the view');
  const buttons = [...banner().querySelectorAll('button')];
  check(buttons.length === 2, 'reload and later');
  for (const b of buttons) check(b.getBoundingClientRect().height >= 44, 'a button big enough to touch');
  await window.__shot?.('load-trouble');
  // saving is what the banner asks for first: what it says must not take the banner away
  store.notify('saved');
  await until(() => document.querySelectorAll('.notice-toast').length === 2, 'the notice next to the banner');
  const [a, b] = [...document.querySelectorAll('.notice-toast')].map((e) => e.getBoundingClientRect());
  check(a.bottom <= b.top, 'the two do not cover each other');
  await window.__shot?.('load-trouble-with-notice');
  store.dismissNotice();
  buttons[1].click();
  await until(() => !banner(), 'the banner to go');
  // the file is there again: the next kernel starts and the message in the view goes
  store.restartWorker();
  await until(() => store.getState().bootMs !== null, 'the kernel');
  check(store.getState().bootError === null, 'nothing left of the failure');
  check(!banner(), 'a load that works says nothing');
  return { pass: true };
} };
