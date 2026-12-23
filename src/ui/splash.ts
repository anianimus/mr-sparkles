import { estimateSteps, formatDistance, formatDurationWords, formatSteps } from '../core/stats';
import type { WalkRecord } from '../core/types';
import { heroOf, newOnMap } from './summaryText';

const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const html = document.documentElement;

/** What a finished walk added, for the summary. */
export interface WalkSummary {
  walk: WalkRecord;
  newHouses: number;
  /** The walk's one special moment (summaryText.ts badgeOf), or null. */
  badge: string | null;
  /** Over every kept walk, this one included: streets lit, estimated steps, walks. */
  far: { streets: number; steps: number; walks: number };
}

/**
 * The one screen besides the map: one hint and no visible button, where a tap anywhere is Start,
 * over Mr. Sparkles in the fog before every walk (ADR 0023, ADR 0029). Its markup
 * and that scene live in index.html so they paint before any script loads; this drives the
 * screen once the app is up.
 * After a walk it shows, over the map, what the walk lit and your walks so far, with Share and
 * Done in place of Start (ADR 0030).
 */
export class Splash {
  private go = byId<HTMLButtonElement>('wl-go');
  private msg = byId('wl-msg');
  private card = document.querySelector('.wl-card') as HTMLElement;
  private sum = document.querySelector('.wl-sum') as HTMLElement;
  private share = byId<HTMLButtonElement>('wl-share');

  constructor() {
    byId('wl-done').addEventListener('click', () => this.intro());
  }

  onStart(fn: () => void): void {
    this.go.addEventListener('click', fn);
  }

  onShare(fn: () => void): void {
    this.share.addEventListener('click', fn);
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
    (document.activeElement as HTMLElement | null)?.blur?.();
  }

  /** Nothing of the map shows: before every walk, Mr. Sparkles in the fog covers it (ADR 0029). */
  get coversMap(): boolean {
    return this.visible && !this.card.classList.contains('wl-summary');
  }

  /** The map is drawn behind the screen (there is somewhere to show). */
  overMap(on: boolean): void {
    html.classList.toggle('wl-has-map', on);
  }

  busy(on: boolean): void {
    if (on) this.go.setAttribute('aria-busy', 'true');
    else this.go.removeAttribute('aria-busy');
  }

  /** A problem to explain (trusted HTML), or null. */
  message(markup: string | null): void {
    this.msg.hidden = !markup;
    this.msg.innerHTML = markup ?? '';
  }

  /** Back to the first screen. */
  intro(): void {
    this.card.classList.remove('wl-summary');
  }

  /** What the walk that just ended lit, how far it went, and your walks so far. */
  summary({ walk, newHouses, badge, far }: WalkSummary): void {
    const hero = heroOf(walk);
    byId('wl-sum-dist').textContent = hero.value;
    byId('wl-sum-unit').textContent = hero.unit;
    const steps = estimateSteps(walk.distanceM);
    const sub = [formatDurationWords(walk.durationMs), `${formatSteps(steps)} step${steps === 1 ? '' : 's'}`];
    if (walk.newStreets.length) sub.unshift(formatDistance(walk.distanceM));
    byId('wl-sum-sub').textContent = sub.join(' · ');
    const b = byId('wl-sum-badge');
    b.textContent = badge ?? '';
    b.hidden = !badge;
    const lit = newOnMap(walk, newHouses);
    const names = byId('wl-sum-names');
    names.textContent = lit.names ?? '';
    names.hidden = !lit.names;
    names.toggleAttribute('data-long', lit.long);
    const more = byId('wl-sum-more');
    more.textContent = lit.more;
    more.hidden = !lit.more;
    byId('wl-sum-label').hidden = lit.empty || walk.newStreets.length > 0;
    this.sum.toggleAttribute('data-empty', lit.empty);
    byId('wl-far-streets').textContent = formatSteps(far.streets);
    byId('wl-far-streets-u').textContent = far.streets === 1 ? 'street' : 'streets';
    byId('wl-far-steps').textContent = formatSteps(far.steps);
    byId('wl-far-walks').textContent = formatSteps(far.walks);
    byId('wl-far-walks-u').textContent = far.walks === 1 ? 'walk' : 'walks';
    this.card.classList.add('wl-summary');
  }
}
