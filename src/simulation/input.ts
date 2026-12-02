// Keyboard input. Held keys live in a plain object read by the simulation each step.
// Arrow-key scrolling is only prevented while experience input is active, and typing
// into Studio controls is never intercepted.

export interface InputState {
  left: boolean;
  right: boolean;
}

export const input: InputState = { left: false, right: false };

export function clearInput() {
  input.left = false;
  input.right = false;
}

const LEFT = new Set(['ArrowLeft', 'KeyA']);
const RIGHT = new Set(['ArrowRight', 'KeyD']);

export function isTypingTarget(t: EventTarget | null) {
  if (!(t instanceof HTMLElement)) return false;
  const tag = t.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable;
}

export interface InputBindings {
  isActive: () => boolean;
  onPause: () => void;
  onRestart: () => void;
}

/** Install global listeners; returns a disposer. */
export function installInput(b: InputBindings) {
  const down = (e: KeyboardEvent) => {
    if (isTypingTarget(e.target)) return;
    if (e.code === 'Escape') {
      e.preventDefault();
      b.onPause();
      return;
    }
    if (e.code === 'KeyR' && !e.metaKey && !e.ctrlKey) {
      b.onRestart();
      return;
    }
    const active = b.isActive();
    if (LEFT.has(e.code)) {
      if (active) {
        e.preventDefault();
        input.left = true;
      }
    } else if (RIGHT.has(e.code)) {
      if (active) {
        e.preventDefault();
        input.right = true;
      }
    }
  };
  const up = (e: KeyboardEvent) => {
    if (LEFT.has(e.code)) input.left = false;
    if (RIGHT.has(e.code)) input.right = false;
  };
  const blur = () => clearInput();
  const vis = () => {
    if (document.hidden) clearInput();
  };
  window.addEventListener('keydown', down);
  window.addEventListener('keyup', up);
  window.addEventListener('blur', blur);
  document.addEventListener('visibilitychange', vis);
  return () => {
    window.removeEventListener('keydown', down);
    window.removeEventListener('keyup', up);
    window.removeEventListener('blur', blur);
    document.removeEventListener('visibilitychange', vis);
  };
}
