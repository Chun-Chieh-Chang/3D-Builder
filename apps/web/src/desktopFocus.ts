type Invoke = (command: string) => Promise<unknown>;

/** When the page asks for the keyboard after a file dialog, in ms after the answer: the dialog may still be closing. */
const ASK_AT = [0, 100, 300, 800];

/**
 * Gives the keyboard back to the page once a file dialog of the desktop version has been answered. Windows leaves it with the program's outer
 * window, where no shortcut works until the page is clicked, and a page cannot take it itself (`focus()` does nothing then), so the shell
 * is asked (apps/desktop/src-tauri/src/focus.rs), which moves it only from that outer window. In a browser this does nothing.
 */
export function keepKeyboard<T>(answered: Promise<T>): Promise<T> {
  const tauri = (globalThis as unknown as { __TAURI_INTERNALS__?: { invoke?: Invoke } }).__TAURI_INTERNALS__;
  if (tauri?.invoke && typeof document !== 'undefined') {
    const back = () => void takeBack(() => tauri.invoke!('focus_page'));
    answered.then(back, back);
  }
  return answered;
}

async function takeBack(ask: () => Promise<unknown>): Promise<void> {
  let at = 0;
  for (const ms of ASK_AT) {
    await new Promise((resolve) => setTimeout(resolve, ms - at));
    at = ms;
    if (document.hasFocus()) return;
    try {
      await ask();
    } catch {
      return; // the keyboard comes back with the next click, as before
    }
  }
}
