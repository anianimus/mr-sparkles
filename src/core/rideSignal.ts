import type { Verdict } from './gpsFilter';

/**
 * Riding, and a weak or lost signal, for Mr. Sparkles' close-up (ADR 0032), from the filter's
 * verdict on each fix and the location errors.
 *
 * Riding holds through stops, as a tram or a bus makes them, until a walked step or RIDE_HOLD_MS
 * with no vehicle verdict. A signal is weak once fixes are refused for their accuracy for WEAK_MS,
 * until a fix is not refused; it is lost on a location error, until the next fix. Time is the
 * fixes' own clock, so fixes recorded with the screen locked, which arrive together, keep theirs.
 */

const RIDE_HOLD_MS = 60_000;
const WEAK_MS = 8000;

export class RideSignal {
  /** When the filter last said a vehicle (fix clock, ms); null: not riding. */
  private rodeAt: number | null = null;
  /** Since when fixes are refused for their accuracy (fix clock, ms). */
  private weakSince: number | null = null;
  private trouble: 'weak' | 'lost' | null = null;

  get riding(): boolean {
    return this.rodeAt !== null;
  }

  /** A weak or lost signal, or null. */
  get signal(): 'weak' | 'lost' | null {
    return this.trouble;
  }

  /** A fix taken at `t` (ms) got this verdict. */
  fix(t: number, verdict: Verdict): void {
    if (this.trouble === 'lost') this.trouble = null;
    if (verdict.kind === 'reject' && verdict.reason === 'accuracy') {
      this.weakSince ??= t;
      if (t - this.weakSince > WEAK_MS) this.trouble = 'weak';
    } else if (verdict.kind !== 'reject') {
      this.weakSince = null;
      if (this.trouble === 'weak') this.trouble = null;
    }
    if (verdict.kind === 'vehicle') this.rodeAt = t;
    else if (this.rodeAt !== null && (verdict.kind === 'walk' || t - this.rodeAt > RIDE_HOLD_MS)) this.rodeAt = null;
  }

  /** No position for a while, after the first fix. */
  lost(): void {
    this.trouble = 'lost';
  }

  /** The walk ended. */
  reset(): void {
    this.rodeAt = this.weakSince = this.trouble = null;
  }
}
