/**
 * The keyboard after a file dialog of the desktop version (apps/web/src/desktopFocus.ts): Windows leaves it with the program's outer window, where
 * no shortcut works. The shell's half (focus.rs) needs a real window; what is checked here is when the page asks for it, and when it does not.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keepKeyboard } from '../../apps/web/src/desktopFocus';

const g = globalThis as unknown as Record<string, unknown>;
let before: [unknown, unknown];
let focused: boolean;
let asked: string[];

beforeEach(() => {
  before = [g.document, g.__TAURI_INTERNALS__];
  focused = false;
  asked = [];
  g.document = { hasFocus: () => focused };
  g.__TAURI_INTERNALS__ = { invoke: async (command: string) => void asked.push(command) };
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  [g.document, g.__TAURI_INTERNALS__] = before;
});

describe('the keyboard after a file dialog', () => {
  it('nothing is asked while the dialog is open', async () => {
    void keepKeyboard(new Promise(() => {}));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(asked).toEqual([]);
  });

  it('is asked for after an answer and after a cancelled dialog, which stay what they were', async () => {
    await expect(keepKeyboard(Promise.resolve('file'))).resolves.toBe('file');
    await vi.advanceTimersByTimeAsync(0);
    expect(asked).toEqual(['focus_page']);
    await vi.advanceTimersByTimeAsync(5000);
    asked = [];
    await expect(keepKeyboard(Promise.reject(new Error('cancelled')))).rejects.toThrow('cancelled');
    await vi.advanceTimersByTimeAsync(0);
    expect(asked).toEqual(['focus_page']);
  });

  it('stops once the page has it, and gives up after a second', async () => {
    void keepKeyboard(Promise.resolve());
    await vi.advanceTimersByTimeAsync(100);
    expect(asked).toHaveLength(2);
    focused = true;
    await vi.advanceTimersByTimeAsync(5000);
    expect(asked).toHaveLength(2);
    focused = false;
    asked = [];
    void keepKeyboard(Promise.resolve());
    await vi.advanceTimersByTimeAsync(60_000);
    expect(asked).toHaveLength(4);
  });

  it('a shell that refuses is asked once; a browser is not asked at all', async () => {
    let tries = 0;
    g.__TAURI_INTERNALS__ = { invoke: async () => { tries++; throw new Error('no such command'); } };
    void keepKeyboard(Promise.resolve());
    await vi.advanceTimersByTimeAsync(5000);
    expect(tries).toBe(1);
    g.__TAURI_INTERNALS__ = undefined;
    await expect(keepKeyboard(Promise.resolve(1))).resolves.toBe(1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(tries).toBe(1);
  });
});
