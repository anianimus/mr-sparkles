import { CONFIG } from '../config';
import { distanceM, expandBBox, projectOnPolylineM } from '../geo/geo';
import type { Block, Blocks } from './blocks';

type NetCfg = Pick<typeof CONFIG, 'joinM' | 'linkM'>;

/** A stretch of a way along the streets. */
export interface Leg {
  /** The block it runs along, from `fromM` to `toM` metres from the block's start. */
  block: Block;
  fromM: number;
  toM: number;
  /** Set instead of a stretch: a line from one street to the next where the map has none, [lon, lat, ...]. */
  join?: number[];
}

/** A way off a block: at `atM` along it, onto block `to` at `toM`, over a gap of `gapM`. */
interface Link {
  atM: number;
  to: Block;
  toM: number;
  gapM: number;
  join: number[];
}

/** A place on the streets that can be reached, and how. */
export interface Reached {
  block: Block;
  atM: number;
  costM: number;
  from: Reached | null;
  link: Link | null;
}

/** Which blocks lead to which, and the shortest ways between them. Made for the blocks loaded now. */
export class StreetNet {
  private ends = new Map<string, Link[]>();
  private links = new Map<string, Link[]>();

  constructor(private blocks: Blocks, private cfg: NetCfg = CONFIG) {}

  /** Everywhere the streets lead within `maxM` of a place on a block (Dijkstra), by block id. */
  reach(block: Block, alongM: number, maxM: number): Map<string, Reached[]> {
    const found = new Map<string, Reached[]>();
    const open: Reached[] = [{ block, atM: alongM, costM: 0, from: null, link: null }];
    while (open.length) {
      let k = 0;
      for (let i = 1; i < open.length; i++) if (open[i].costM < open[k].costM) k = i;
      const e = open[k];
      open[k] = open[open.length - 1];
      open.pop();
      const list = found.get(e.block.id);
      if (list?.some((o) => o.costM + Math.abs(o.atM - e.atM) <= e.costM + 0.01)) continue;
      if (list) list.push(e);
      else found.set(e.block.id, [e]);
      for (const link of this.linksOf(e.block)) {
        const costM = e.costM + Math.abs(link.atM - e.atM) + link.gapM;
        if (costM <= maxM) open.push({ block: link.to, atM: link.toM, costM, from: e, link });
      }
    }
    return found;
  }

  /** Every way off a block: at its own ends, and where the end of another block meets it. */
  private linksOf(b: Block): Link[] {
    let links = this.links.get(b.id);
    if (links) return links;
    links = [...this.endLinks(b)];
    for (const o of this.blocks.index.query(expandBBox(b.bbox, this.cfg.linkM))) {
      if (o === b || o.kind === 'side') continue;
      for (const l of this.endLinks(o)) {
        if (l.to !== b) continue;
        links.push({ atM: l.toM, to: o, toM: l.atM, gapM: l.gapM, join: [l.join[2], l.join[3], l.join[0], l.join[1]] });
      }
    }
    this.links.set(b.id, links);
    return links;
  }

  /**
   * What the two ends of a block lead to: every block they touch or, for an end that touches none,
   * the nearest one a sidewalk's width away. The parser leaves sidewalks and crossings out
   * (ADR 0003), so a footway often stops just short of the road it leads to.
   */
  private endLinks(b: Block): Link[] {
    let links = this.ends.get(b.id);
    if (links) return links;
    links = [];
    const c = b.coords;
    for (const [i, atM] of [[0, 0], [c.length - 2, b.lenM]]) {
      const lon = c[i], lat = c[i + 1];
      const near: Link[] = [];
      for (const o of this.blocks.index.query(expandBBox([lon, lat, lon, lat], this.cfg.linkM))) {
        if (o === b || o.kind === 'side') continue;
        const p = projectOnPolylineM(lon, lat, o.coords);
        if (p.distM > this.cfg.linkM) continue;
        near.push({ atM, to: o, toM: p.alongM, gapM: p.distM, join: [lon, lat, ...pointAlong(o, p.alongM)] });
      }
      const touching = near.filter((l) => l.gapM <= this.cfg.joinM);
      if (touching.length) links.push(...touching);
      else if (near.length) links.push(near.reduce((p, q) => (q.gapM < p.gapM ? q : p)));
    }
    this.ends.set(b.id, links);
    return links;
  }
}

/** The shortest of the ways found to a place on a block, no longer than `maxM`, or null. */
export function wayTo(
  found: Map<string, Reached[]>, block: Block, alongM: number, maxM: number,
): { to: Reached; lenM: number } | null {
  let best: { to: Reached; lenM: number } | null = null;
  for (const to of found.get(block.id) ?? []) {
    const lenM = to.costM + Math.abs(to.atM - alongM);
    if (lenM <= (best?.lenM ?? maxM)) best = { to, lenM };
  }
  return best;
}

/** The legs of the way to a reached place, and on along its block to `alongM`. */
export function legsTo(r: Reached, alongM: number): Leg[] {
  const out: Leg[] = [{ block: r.block, fromM: r.atM, toM: alongM }];
  for (let e = r; e.from && e.link; e = e.from) {
    out.push({ block: e.block, fromM: e.atM, toM: e.atM, join: e.link.join });
    out.push({ block: e.from.block, fromM: e.from.atM, toM: e.link.atM });
  }
  return out.reverse();
}

/** The point `alongM` metres along a block. */
export function pointAlong(b: Block, alongM: number): number[] {
  const c = b.coords;
  let left = alongM;
  for (let i = 2; i < c.length; i += 2) {
    const m = distanceM(c[i - 2], c[i - 1], c[i], c[i + 1]);
    if (left <= m && m > 0) {
      return [c[i - 2] + ((c[i] - c[i - 2]) * left) / m, c[i - 1] + ((c[i + 1] - c[i - 1]) * left) / m];
    }
    left -= m;
  }
  return [c[c.length - 2], c[c.length - 1]];
}
