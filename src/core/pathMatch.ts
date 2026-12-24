import { CONFIG } from '../config';
import { distanceM, expandBBox, polylineLengthM, projectOnPolylineM } from '../geo/geo';
import type { Block, Blocks } from './blocks';
import { legsTo, pointAlong, StreetNet, wayTo, type Leg } from './streetNet';

type MatchCfg = Pick<
  typeof CONFIG,
  'walkAlongRadiusM' | 'matchDetourM' | 'matchHopCost' | 'matchSureCost' | 'matchLagM' | 'matchOffM' | 'matchBridgeM' | 'joinM' | 'linkM'
>;

/** A place on the streets where the walk may have been, with the likeliest way that led there. */
interface Spot {
  block: Block;
  alongM: number;
  /** The position it stands for, by its number in the track. */
  at: number;
  /** How unlikely the walk up to here is: lower is likelier. */
  cost: number;
  prev: Spot | null;
  /** From `prev` to here. */
  legs: Leg[];
  /** Walked since, while no later position went on from it. */
  walkedM: number;
}

/** At most this many places are followed at once, the likeliest. */
const MAX_LIVE = 24;
/** A step this long (m) followed a silence of the GPS. */
const LONG_STEP_M = 100;
/** A hop keeps the walked positions that are this far apart (m). */
const HOP_POINT_M = 12;

/**
 * Follows a walk along the streets: which streets it went along, in order and without holes.
 *
 * One position says little: GPS drifts by the width of a street, so the street nearest to it
 * changes from step to step. So the positions are matched together (a hidden Markov model, solved
 * with Viterbi). Each has several places on the streets around it, and costs more the farther it
 * is from them; going on from one place to the next costs as much as the way along the streets
 * differs from the way walked. The likeliest chain of places is where the walk went, and since the
 * way between two places always follows the streets, it is one unbroken line.
 *
 * A stretch is given once every likely chain agrees on it, or once it lies `matchLagM` behind.
 */
export class PathMatch {
  /** The places the walk may be at now, likeliest first. */
  private live: Spot[] = [];
  /** The positions walked, [lon, lat, ...]. */
  private track: number[] = [];
  private net: StreetNet;

  constructor(private blocks: Blocks, private cfg: MatchCfg = CONFIG) {
    this.net = new StreetNet(blocks, cfg);
  }

  /** The loaded blocks changed: streets may lead on into new ones. */
  blocksChanged(): void {
    this.net = new StreetNet(this.blocks, this.cfg);
  }

  /** One walked step a→b; `radiusM` is the GPS error. Returns the stretches it settled, in order. */
  step(aLon: number, aLat: number, bLon: number, bLat: number, radiusM: number): Leg[] {
    const out: Leg[] = [];
    const n = this.track.length;
    const gapM = n ? distanceM(this.track[n - 2], this.track[n - 1], aLon, aLat) : 0;
    // The filter left something out in between: a ride, unless it is only a few steps.
    if (gapM > this.cfg.matchBridgeM) out.push(...this.finish());
    if (!this.live.length) {
      this.track = [aLon, aLat];
      this.live = this.spots(aLon, aLat, radiusM, 1);
    }
    this.track.push(bLon, bLat);

    const stepM = distanceM(aLon, aLat, bLon, bLat);
    // Errors of positions close together are much the same: count them by the metre, not by the fix.
    const weight = Math.min(1, stepM / 10);
    const next = this.spots(bLon, bLat, radiusM, weight);
    for (const s of this.live) s.walkedM += gapM + stepM;
    if (this.live.length && next.length) this.goOn(next, stepM);
    // Or this position is off (drift, a square): the places before it wait for the next one.
    const offCost = this.fitCost(this.cfg.walkAlongRadiusM, radiusM) * weight;
    for (const s of this.live) {
      s.cost += offCost;
      if (s.walkedM <= this.cfg.matchOffM) next.push(s);
    }
    if (!next.length) return [...out, ...this.finish()];
    next.sort((p, q) => p.cost - q.cost);
    this.live = next.filter((s, i) => i < MAX_LIVE && s.cost <= next[0].cost + this.cfg.matchHopCost);
    out.push(...this.settle());
    return out;
  }

  /** The walk stops here: the rest of its likeliest way. */
  finish(): Leg[] {
    const legs = this.live.length ? wayOf(this.live[0]) : [];
    this.live = [];
    this.track = [];
    return legs;
  }

  /** Finds for each of the next places the likeliest live one to come from, and the way between. */
  private goOn(next: Spot[], stepM: number): void {
    const { matchHopCost, matchDetourM } = this.cfg;
    const n = this.track.length;
    const from = this.live.reduce((m, s) => (s.cost < m.cost ? s : m));
    const hopCost = from.cost + matchHopCost;
    // Where no street leads on (the map leaves some ways out), the walk hops to the next one.
    const best = next.map(() => hopCost);
    for (const c of next) c.prev = from;
    for (const s of this.live) {
      const straightM = distanceM(this.track[2 * s.at], this.track[2 * s.at + 1], this.track[n - 2], this.track[n - 1]);
      // A way with a longer detour is less likely than a hop.
      let maxM = s.walkedM + (hopCost - s.cost) * matchDetourM;
      // After a silence of the GPS, only the straight way is sure to be the one walked.
      if (stepM > LONG_STEP_M) maxM = Math.min(maxM, straightM * 1.3 + 15);
      const found = this.net.reach(s.block, s.alongM, maxM);
      next.forEach((c, i) => {
        const way = wayTo(found, c.block, c.alongM, maxM);
        if (!way) return;
        const offM = Math.max(0, way.lenM - s.walkedM) + Math.max(0, straightM - way.lenM);
        const cost = s.cost + offM / matchDetourM;
        if (cost >= best[i]) return;
        best[i] = cost;
        c.prev = s;
        c.legs = legsTo(way.to, c.alongM);
      });
    }
    next.forEach((c, i) => {
      if (best[i] === hopCost) c.legs = [{ block: c.block, fromM: c.alongM, toM: c.alongM, join: this.hop(from, c) }];
      c.cost += best[i];
    });
  }

  /** Gives the way up to where the live chains part, or up to `matchLagM` behind the likeliest place. */
  private settle(): Leg[] {
    const chain: Spot[] = [];
    for (let s: Spot | null = this.live[0]; s; s = s.prev) chain.push(s);
    const at = new Map(chain.map((s, i) => [s, i]));
    const meets = this.live.map((l) => {
      let s: Spot | null = l;
      while (s && !at.has(s)) s = s.prev;
      return s ? at.get(s)! : chain.length;
    });
    let cut = Math.max(...meets.filter((_, k) => this.live[k].cost <= this.live[0].cost + this.cfg.matchSureCost));
    let behindM = 0;
    for (let i = 0; i < cut; i++) {
      if (behindM > this.cfg.matchLagM) {
        cut = i;
        break;
      }
      for (const l of chain[i].legs) behindM += l.join ? polylineLengthM(l.join) : Math.abs(l.toM - l.fromM);
    }
    if (cut >= chain.length) return [];
    // Decided: the chains that part before it are out.
    this.live = this.live.filter((_, k) => meets[k] <= cut);
    const legs = wayOf(chain[cut]);
    chain[cut].prev = null;
    chain[cut].legs = [];
    return legs;
  }

  /** The line walked from one place on the streets to another, off them. */
  private hop(a: Spot, b: Spot): number[] {
    const out = pointAlong(a.block, a.alongM);
    const end = pointAlong(b.block, b.alongM);
    for (let i = a.at + 1; i < b.at; i++) {
      const lon = this.track[2 * i], lat = this.track[2 * i + 1];
      if (
        distanceM(lon, lat, out[out.length - 2], out[out.length - 1]) >= HOP_POINT_M &&
        distanceM(lon, lat, end[0], end[1]) >= HOP_POINT_M
      ) out.push(lon, lat);
    }
    return [...out, ...end];
  }

  /** The places on the streets within reach of the last position of the track. */
  private spots(lon: number, lat: number, radiusM: number, weight: number): Spot[] {
    const out: Spot[] = [];
    const reachM = this.cfg.walkAlongRadiusM;
    for (const block of this.blocks.index.query(expandBBox([lon, lat, lon, lat], reachM))) {
      if (block.kind === 'side') continue;
      const { distM, alongM } = projectOnPolylineM(lon, lat, block.coords);
      if (distM > reachM) continue;
      const cost = this.fitCost(distM, radiusM) * weight;
      out.push({ block, alongM, at: this.track.length / 2 - 1, cost, prev: null, legs: [], walkedM: 0 });
    }
    return out.sort((p, q) => p.cost - q.cost);
  }

  /** How unlikely a position is this far from the street walked: half its error is one sigma. */
  private fitCost(distM: number, radiusM: number): number {
    return 0.5 * (distM / (radiusM / 2)) ** 2;
  }
}

/** The way that led to a place, from where it was last settled. */
function wayOf(s: Spot): Leg[] {
  const parts: Leg[][] = [];
  for (let p: Spot | null = s; p; p = p.prev) parts.push(p.legs);
  return parts.reverse().flat();
}
