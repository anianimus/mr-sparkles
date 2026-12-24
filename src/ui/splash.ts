import { formatDistance, formatDurationWords } from '../core/stats';
import type { WalkRecord } from '../core/types';
import { heroOf, noteOf } from './summaryText';

const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const html = document.documentElement;

/** What a finished walk added, for the summary. */
export interface WalkSummary {
  walk: WalkRecord;
  /** The walk's one special moment (summaryText.ts badgeOf), or null. */
  badge: string | null;
  /** Streets lit so far, this walk's included. */
  streets: number;
}

/**
 * What lies over the map when no walk is on. Before a walk that is only the flashlight switch,
 * which starts one (ADR 0040); its markup and script live in index.html, so it paints and slides
 * before any script loads, and this drives it once the app is up.
 * After a walk the map shows the walk, and this says it in a few lines, with Done and Share in
 * place of the switch (ADR 0030).
 */
export class Splash {
  private go = byId<HTMLButtonElement>('wl-go');
  private msg = byId('wl-msg');
  private card = document.querySelector('.wl-card') as HTMLElement;
  private share = byId<HTMLButtonElement>('wl-share');

  /** `slideTo` slides the switch: 0 is off, 1 is on. */
  constructor(private slideTo: (v: number) => void) {
    byId('wl-done').addEventListener('click', () => this.intro());
  }

  onStart(fn: () => void): void {
    this.go.addEventListener('click', fn);
  }

  onShare(fn: () => void): void {
    this.share.addEventListener('click', fn);
  }

  /** Done with the summary: back to the map before a walk. */
  onDone(fn: () => void): void {
    byId('wl-done').addEventListener('click', fn);
  }

  get visible(): boolean {
    return !html.classList.contains('wl-walking');
  }

  show(): void {
    html.classList.remove('wl-walking');
    this.busy(false);
  }

  hide(): void {
    html.classList.add('wl-walking');
    this.slideTo(1);
    (document.activeElement as HTMLElement | null)?.blur?.();
  }

  /** Before a walk: the map shows, with Mr. Sparkles on it and the switch at its bottom. */
  get waiting(): boolean {
    return this.visible && !this.card.classList.contains('wl-summary');
  }

  /** There is somewhere to show: the map, not a night. */
  overMap(on: boolean): void {
    html.classList.toggle('wl-has-map', on);
  }

  /** Started, and waiting for your first position: the switch stays on. */
  busy(on: boolean): void {
    this.slideTo(on ? 1 : 0);
    if (on) this.go.setAttribute('aria-busy', 'true');
    else this.go.removeAttribute('aria-busy');
  }

  /** A problem to explain (trusted HTML), or null. */
  message(markup: string | null): void {
    this.msg.hidden = !markup;
    this.msg.innerHTML = markup ?? '';
  }

  /** Back to the screen before a walk. */
  intro(): void {
    this.card.classList.remove('wl-summary');
  }

  /** What the walk that just ended lit, and how far it went. */
  summary({ walk, badge, streets }: WalkSummary): void {
    const hero = heroOf(walk);
    byId('wl-sum-dist').textContent = hero.value;
    byId('wl-sum-unit').textContent = hero.unit;
    const time = formatDurationWords(walk.durationMs);
    byId('wl-sum-sub').textContent = walk.newStreets.length ? `${formatDistance(walk.distanceM)} · ${time}` : time;
    const b = byId('wl-sum-badge');
    b.textContent = badge ?? '';
    b.hidden = !badge;
    byId('wl-sum-note').textContent = noteOf(walk, streets);
    this.card.classList.add('wl-summary');
  }
}
