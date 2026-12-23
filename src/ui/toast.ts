/**
 * One line at the top of the map, only when something is wrong (no GPS, no network) or worth a
 * word. Each message has a key, so clearing one never hides another that replaced it. Mr. Sparkles'
 * bubble is one too, on its own element (ADR 0032).
 */
export class Toasts {
  private key: string | null = null;
  private timer = 0;

  constructor(private id = 'wl-toast') {}

  private get el(): HTMLElement {
    return document.getElementById(this.id) as HTMLElement;
  }

  /** `ms` 0 keeps it up until it is cleared. Each line of `text` is its own block, so each balances. */
  show(key: string, text: string, kind: 'info' | 'warn' = 'info', ms = 0): void {
    const t = this.el;
    this.key = key;
    t.replaceChildren(...text.split('\n').map((line) => Object.assign(document.createElement('div'), { textContent: line })));
    t.dataset.kind = kind;
    t.hidden = false;
    clearTimeout(this.timer);
    if (ms > 0) this.timer = window.setTimeout(() => this.clear(key), ms);
  }

  clear(key?: string): void {
    if (key !== undefined && key !== this.key) return;
    clearTimeout(this.timer);
    this.key = null;
    this.el.hidden = true;
  }

  get current(): string | null {
    return this.key;
  }
}
