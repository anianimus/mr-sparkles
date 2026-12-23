import type { Block } from '../core/blocks';
import type { Fix } from '../core/types';
import { bearingDeg, distanceM, expandBBox, metresPerDegree } from '../geo/geo';
import type { GridIndex } from '../geo/spatialIndex';
import type { LocationProvider } from './location';
import { SIM_ROUTE } from './simRoute';

/**
 * Hidden test mode (`?sim`, `?sim=fast` for 10×, or `?sim=<factor>`): walks a scripted route at
 * walking speed on a clock that runs `factor` times faster than real time, so fix timestamps
 * still look like walking to the filter. Adds GPS-like noise, an occasional inaccurate fix and
 * one glitch jump to exercise the filters. After the route it wanders block by block, so the
 * walk never stops (ADR 0021); once something is lit, a walk wanders from the route's start
 * instead, so each walk takes another way (ADR 0025). It only walks until buttons on the map pick
 * a moment to hold, or Auto, which stands, rides and loses its signal now and then, so Mr. Sparkles
 * shows those moments (`moment`, MOMENTS, ADR 0032, ADR 0034). Position and the pick survive
 * reloads (sessionStorage).
 */

/** Keeps the app's first name, as the database does (ADR 0011); `-ny` since the demo moved (ADR 0021). */
export const SIM_KEY = 'wanderlight-ny';
const KEY = SIM_KEY;
const WALK_MPS = 1.4;
/**
 * The demo's moments with Auto (ADR 0032, ADR 0034), as [from, to) steps of each CYCLE steps of its clock (a fix a
 * second): it stands, then walks on with no signal, then rides a tram, then sends fixes too
 * inaccurate to use. The first comes after a minute of walking. The silence stays under the 10 s
 * after which the walker jumps instead of gliding (Motion), and it says so at once, where the
 * iPhone app waits 30 s (SILENCE_MS).
 */
const CYCLE = 300;
export const MOMENTS = { stand: [60, 75], lost: [105, 113], ride: [150, 185], weak: [240, 256] } as const;
const RIDE_MPS = 7.5;
const WEAK_ACC_M = 48;
const during = (step: number, [from, to]: readonly [number, number]) => step % CYCLE >= from && step % CYCLE < to;
/** What the demo walk does (ADR 0034): only walking, one moment held, or its moments in their windows. */
export type SimMoment = 'auto' | 'walk' | keyof typeof MOMENTS;
/** A block with a point this close to where a leg ends joins it: street lines meet a little apart at some crossings. */
const JOIN_M = 4;
/** A turn sharper than this goes back the way the walk came. */
const BACK_DEG = 150;

interface SimState {
  dist: number;
  step: number;
  vNow: number;
  /** The block the walk wanders along, once the route is done; `dist` is along it. */
  leg?: number[];
  /** This walk's own wander: two walks from the same lit city part ways. */
  seed?: number;
  /** Picked on the map; none: walk. */
  moment?: SimMoment;
}

/** The demo walk, whose buttons on the map pick what it does. */
export interface SimLocation extends LocationProvider {
  moment: SimMoment;
}

/** Where to go when a leg ends at lon/lat, heading that way; `r` in [0, 1) picks among equals. */
export type NextLeg = (lon: number, lat: number, heading: number, r: number) => number[] | null;

function rand(n: number): number {
  const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

export function simFactor(param: string | null): number {
  if (param === 'fast') return 10;
  const n = Number(param);
  return Number.isFinite(n) && n > 0 ? Math.min(n, 50) : 1;
}

/**
 * The wander's next leg: from here along a block of the loaded graph to its end, unlit before
 * lit, and back the way it came only where the street ends. Null when no block is loaded here yet.
 * ponytail: it turns only at block ends, so a street that meets the middle of a block is passed
 * by; split blocks at every crossing vertex if the wander should take those too.
 */
export function nextBlock(
  blocks: GridIndex<Block>,
  lon: number,
  lat: number,
  heading: number,
  isLit: (b: Block) => boolean,
  r: number,
): number[] | null {
  const ways: { leg: number[]; lit: boolean; back: boolean }[] = [];
  for (const b of blocks.query(expandBBox([lon, lat, lon, lat], JOIN_M))) {
    if (b.kind === 'side') continue;
    const c = b.coords;
    let i = -1, best = JOIN_M;
    for (let k = 0; k < c.length; k += 2) {
      const d = distanceM(lon, lat, c[k], c[k + 1]);
      if (d <= best) [best, i] = [d, k];
    }
    if (i < 0) continue;
    for (const dir of [2, -2]) {
      const j = i + dir;
      if (j < 0 || j >= c.length) continue;
      const leg = best > 0.5 ? [lon, lat] : [];
      for (let k = i; k >= 0 && k < c.length; k += dir) leg.push(c[k], c[k + 1]);
      const turn = Math.abs(((bearingDeg(c[i], c[i + 1], c[j], c[j + 1]) - heading + 540) % 360) - 180);
      ways.push({ leg, lit: isLit(b), back: turn > BACK_DEG });
    }
  }
  const pick = (list: typeof ways) => (list.length ? list[Math.floor(r * list.length)].leg : null);
  const ahead = ways.filter((w) => !w.back);
  return pick(ahead.filter((w) => !w.lit)) ?? pick(ahead) ?? pick(ways);
}

function line(pts: readonly number[]) {
  const cum: number[] = [0];
  for (let i = 2; i < pts.length; i += 2) {
    cum.push(cum[cum.length - 1] + distanceM(pts[i - 2], pts[i - 1], pts[i], pts[i + 1]));
  }
  return { pts, cum, total: cum[cum.length - 1] };
}

/**
 * Walks `route`, then, with `next`, leg after leg from where it ends; without `next` it stops at
 * the end. With `dark`, a walk takes `route` only while `dark()` holds, and otherwise wanders
 * from its start.
 */
export function createSimLocation(
  factor: number,
  route: readonly number[] = SIM_ROUTE,
  next?: NextLeg,
  dark?: () => boolean,
): SimLocation {
  let saved: SimState | null = null;
  try {
    saved = JSON.parse(sessionStorage.getItem(KEY) ?? 'null');
  } catch {
    saved = null;
  }
  const state: SimState = saved ?? { dist: 0, step: 0, vNow: Date.now(), seed: Math.random() * 1000 };
  let path = line(state.leg ?? route);
  let vBase = state.vNow;
  let wBase = Date.now();
  const now = () => vBase + (Date.now() - wBase) * factor;
  const save = () => {
    state.vNow = now();
    try {
      sessionStorage.setItem(KEY, JSON.stringify(state));
    } catch {
      /* ignore */
    }
  };

  const at = (d: number) => {
    const { pts, cum } = path;
    let i = 1;
    while (i < cum.length - 1 && cum[i] < d) i++;
    const seg = cum[i] - cum[i - 1];
    const t = seg > 0 ? Math.min(1, Math.max(0, (d - cum[i - 1]) / seg)) : 0;
    const aLon = pts[2 * i - 2], aLat = pts[2 * i - 1], bLon = pts[2 * i], bLat = pts[2 * i + 1];
    return {
      lon: aLon + (bLon - aLon) * t,
      lat: aLat + (bLat - aLat) * t,
      heading: bearingDeg(aLon, aLat, bLon, bLat),
    };
  };

  /** Is the walk in this moment at `step`? */
  const is = (k: keyof typeof MOMENTS, step: number) => {
    const m = state.moment ?? 'walk';
    return m === 'auto' ? during(step, MOMENTS[k]) : m === k;
  };

  const fixAt = (step: number, moving: boolean, mps = WALK_MPS): Fix => {
    const p = at(state.dist);
    const m = metresPerDegree(p.lat);
    let acc = 6 + rand(step) * 7;
    let dx = (rand(step + 0.31) - 0.5) * 5;
    let dy = (rand(step + 0.67) - 0.5) * 5;
    if ((step > 0 && step % 97 === 0) || is('weak', step)) acc = WEAK_ACC_M; // weak fix: must be ignored
    if (step === 140) dy += 260; // glitch: must be ignored
    return {
      lon: p.lon + dx / m.lon,
      lat: p.lat + dy / m.lat,
      acc,
      t: now(),
      speed: moving ? mps : 0,
      heading: moving ? p.heading : null,
    };
  };

  return {
    kind: 'sim',
    badge: factor === 1 ? 'SIM' : `SIM ×${factor}`,
    now,
    get moment() {
      return state.moment ?? 'walk';
    },
    set moment(m: SimMoment) {
      state.moment = m;
      save();
    },
    watch(onFix, onError) {
      // A walk not yet begun, in a city with lights: no loop again, but a wander from its start.
      if (next && dark && state.step === 0 && !state.leg && !dark()) {
        state.leg = [route[0], route[1], route[0], route[1]];
        path = line(state.leg);
      }
      const tick = () => {
        if (state.dist >= path.total && next) {
          // At the end of the route or a block: on along the next block, or wait for its tile.
          const p = at(state.dist);
          const leg = next(p.lon, p.lat, p.heading, rand(state.step + 0.9 + (state.seed ?? 0)));
          if (leg) {
            state.leg = leg;
            state.dist = 0;
            path = line(leg);
          }
        }
        // A held No GPS waits where it is, so the walker does not jump when the signal is back.
        const moving = state.dist < path.total && !is('stand', state.step) && state.moment !== 'lost';
        const mps = is('ride', state.step) ? RIDE_MPS : WALK_MPS;
        if (moving) state.dist = Math.min(path.total, state.dist + mps * (0.9 + rand(state.step + 0.5) * 0.2));
        state.step++;
        if (is('lost', state.step)) onError({ kind: 'timeout', message: 'No position for a while' });
        else onFix(fixAt(state.step, moving, mps));
        save();
      };
      const id = setInterval(tick, 1000 / factor);
      queueMicrotask(tick);
      return () => clearInterval(id);
    },
    async current() {
      return fixAt(state.step, false);
    },
    async permission() {
      return 'granted';
    },
    reset() {
      state.dist = 0;
      state.step = 0;
      state.leg = undefined;
      state.seed = Math.random() * 1000;
      path = line(route);
      vBase = now();
      wBase = Date.now();
      save();
    },
  };
}
