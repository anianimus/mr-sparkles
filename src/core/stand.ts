import { distanceM } from '../geo/geo';

/**
 * Standing still, for Mr. Sparkles' close-up (ADR 0032), from where the walker is drawn each frame
 * and the GPS speed of each fix.
 *
 * You stand once you stay within STILL_M of one place for STAND_S with no fix at walking pace, so
 * a turn back within a few metres is no stand. Then only a fix at walking pace or LEAVE_M of drift
 * ends it: GPS noise wanders a standing phone more than a few metres, and must not end it.
 */

/** How long (s) and how close (m) to one place makes a stand. */
const STAND_S = 3;
const STILL_M = 4;
/** Once you stand, the drift (m) that ends it. */
const LEAVE_M = 12;
/** A fix faster than this by the GPS's own speed (m/s) is walking. */
const WALKING_MPS = 0.8;

export class Stand {
  /** Where and since when (ms) you stay. */
  private at: { lon: number; lat: number; t: number } | null = null;

  /** A fix came in with this GPS speed (m/s; null or negative: unknown). */
  fix(speed: number | null | undefined): void {
    if ((speed ?? 0) > WALKING_MPS) this.at = null;
  }

  /** You are drawn here at `now` (ms): do you stand? */
  frame(lon: number, lat: number, now: number): boolean {
    const was = this.at !== null && now - this.at.t >= STAND_S * 1000;
    if (!this.at || distanceM(this.at.lon, this.at.lat, lon, lat) > (was ? LEAVE_M : STILL_M)) this.at = { lon, lat, t: now };
    return now - this.at.t >= STAND_S * 1000;
  }

  /** The walk ended: the next one starts walking. */
  reset(): void {
    this.at = null;
  }
}
