import { distanceParts } from '../core/stats';

/** Under this distance (m) a walk with nothing new was too short to light anything. */
const SHORT_WALK_M = 60;

/** The summary's quiet last line: your streets so far, or why no new street lit up. `streets`: lit in all. */
export function noteOf(walk: { distanceM: number; newPieces: number; newStreets: readonly string[] }, streets: number): string {
  if (walk.newStreets.length) {
    // On a first walk the large number says it already.
    return streets > walk.newStreets.length ? `${streets.toLocaleString('en-US')} streets lit so far` : '';
  }
  if (walk.newPieces > 0) return 'New stretches of street on your map.';
  return walk.distanceM < SHORT_WALK_M
    ? 'Walk along a street to light it.'
    : 'All of it was lit already. Try a new street next time.';
}

/** The summary's large number and its unit: the new streets, or the distance when none was lit (ADR 0030). */
export function heroOf(walk: { distanceM: number; newStreets: readonly string[] }): { value: string; unit: string } {
  const n = walk.newStreets.length;
  return n ? { value: String(n), unit: n === 1 ? 'new street' : 'new streets' } : distanceParts(walk.distanceM);
}

/** Street and walk counts that earn a badge when a walk reaches them. */
const STREET_MARKS = [10, 25, 50, 100, 250, 500, 1000, 2500, 5000];
const WALK_MARKS = [10, 25, 50, 100, 250, 500, 1000];
/** Personal bests count from this many earlier walks on: on the second walk, everything is a best. */
const BEST_AFTER = 2;
const STREAK_DAYS = 3;
/** A new moon (2000-01-06 18:14 UTC) and the moon's month, in days. */
const NEW_MOON = Date.UTC(2000, 0, 6, 18, 14);
const MOON_DAYS = 29.530588853;

export interface WalkLike {
  startedAt: number;
  distanceM: number;
  newStreets: readonly string[];
}

/** Within a day of the full moon, at `t`. */
export function fullMoon(t: number): boolean {
  const age = ((((t - NEW_MOON) / 86_400_000) % MOON_DAYS) + MOON_DAYS) % MOON_DAYS;
  return Math.abs(age - MOON_DAYS / 2) < 1;
}

/** Days in a row, on the phone's calendar, with a walk, up to the day of `t`. */
function streak(t: number, walks: readonly WalkLike[]): number {
  const days = new Set(walks.map((w) => new Date(w.startedAt).toDateString()));
  const d = new Date(t);
  let n = 0;
  while (days.has(d.toDateString())) {
    n++;
    d.setDate(d.getDate() - 1);
  }
  return n;
}

/**
 * The one special thing about a walk, for the line above the summary (ADR 0030), or null.
 * `before`: the walks kept before it. `streets`: the streets lit in all, this walk's included.
 */
export function badgeOf(walk: WalkLike, before: readonly WalkLike[], streets: number): string | null {
  if (!before.length) return 'Your first walk';
  const was = streets - walk.newStreets.length;
  const mark = STREET_MARKS.filter((m) => was < m && m <= streets).pop();
  if (mark) return `Your ${mark.toLocaleString('en-US')}th street`;
  const n = before.length + 1;
  if (WALK_MARKS.includes(n)) return `Your ${n.toLocaleString('en-US')}th walk`;
  if (before.length >= BEST_AFTER) {
    if (walk.newStreets.length > Math.max(...before.map((w) => w.newStreets.length))) return 'Most new streets in one walk';
    if (walk.distanceM > Math.max(...before.map((w) => w.distanceM))) return 'Your longest walk yet';
  }
  const days = streak(walk.startedAt, [...before, walk]);
  if (days >= STREAK_DAYS) return `${days} days in a row`;
  const hour = new Date(walk.startedAt).getHours();
  if ((hour >= 18 || hour < 6) && fullMoon(walk.startedAt)) return 'A walk under the full moon';
  return null;
}
