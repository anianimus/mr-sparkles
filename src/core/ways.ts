import { CONFIG } from '../config';
import { bearingDeg, expandBBox, projectOnPolylineM } from '../geo/geo';
import type { GridIndex } from '../geo/spatialIndex';
import type { Block } from './blocks';
import { wrap180 } from './heading';
import { pointAlong } from './streetNet';

/** How far away (m) the street he stands on may be. */
const NEAR_M = 40;
/** A way points at the street this far on (m), and needs at least half of that. */
const AHEAD_M = 25;
/** Two ways closer than this (degrees) are one street: a road and its sidewalk, say. */
const APART_DEG = 30;

/**
 * Where Mr. Sparkles looks before a walk (ADR 0040): down the street he stands on, both ways, and
 * down those that meet it there, as headings clockwise from north. None while no street is loaded.
 */
export function waysFrom(blocks: GridIndex<Block>, lon: number, lat: number): number[] {
  const near = blocks
    .query(expandBBox([lon, lat, lon, lat], NEAR_M))
    .filter((b) => b.kind !== 'side')
    .map((b) => ({ b, ...projectOnPolylineM(lon, lat, b.coords) }))
    .sort((p, q) => p.distM - q.distM);
  const ways: number[] = [];
  for (const { b, distM, alongM } of near) {
    if (distM > Math.min(NEAR_M, near[0].distM + CONFIG.joinM)) break;
    const [x, y] = pointAlong(b, alongM);
    for (const d of [AHEAD_M, -AHEAD_M]) {
      const to = Math.max(0, Math.min(b.lenM, alongM + d));
      if (Math.abs(to - alongM) < AHEAD_M / 2) continue;
      const [u, v] = pointAlong(b, to);
      const way = bearingDeg(x, y, u, v);
      if (ways.every((w) => Math.abs(wrap180(w - way)) > APART_DEG)) ways.push(way);
    }
  }
  return ways.sort((p, q) => p - q);
}
