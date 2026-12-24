import { CONFIG } from '../config';
import { bboxIntersects, distanceM, expandBBox, projectOnPolylineM, type BBox } from '../geo/geo';
import type { Block, Blocks } from './blocks';
import type { Progress } from './progress';
import { legsTo, pointAlong, StreetNet, wayTo, type Leg } from './streetNet';
import type { LitPiece, Piece } from './types';
import { joinPiece, piecesAlong, SHOWS_M } from './walkAlong';

type MendCfg = Pick<
  typeof CONFIG,
  'joinM' | 'linkM' | 'mendMaxM' | 'mendMaxMs' | 'gapWalkMaxMps' | 'mendOtherM' | 'walkAlongRadiusM' | 'relightFraction'
>;

/** Pieces lit within this time of each other lit together. */
const AT_ONCE_MS = 3000;
/** A step lights a block at most. More pieces than this at one moment: the app caught up on steps from before. */
const STEP_PIECES = 12;

/** What the search for holes works with. */
interface Mending {
  progress: Progress;
  blocks: Blocks;
  net: StreetNet;
  /** Only what lit before this time has holes. */
  before: number;
  /** How many pieces lit at each time. */
  litAt: Map<number, number>;
  cfg: MendCfg;
}

/** An end of a lit line that no other lit line touches. */
interface End {
  piece: LitPiece;
  lon: number;
  lat: number;
}

/** The dark way over a hole, and a lit piece beside it, for when and on which walk it was walked. */
export interface Mended {
  pieces: Piece[];
  beside: LitPiece;
}

/**
 * Finds the holes in the lines of earlier walks. Until ADR 0039 each GPS step was matched to a
 * street alone, so a walk along one street could light it in dashes, now on this side of it and
 * now on the other. The steps of those walks are gone, but the dashes tell enough: where a line
 * ends, and the next one that lit within a few minutes is a short way on along dark streets, the
 * walk went that way.
 *
 * Light each hole before asking for the next one: what it lit is no end any more.
 */
export function* mend(
  progress: Progress, blocks: Blocks, area: BBox, before = Infinity, cfg: MendCfg = CONFIG,
): Generator<Mended> {
  const litAt = new Map<number, number>();
  for (const p of progress.lit.values()) litAt.set(p.litAt, (litAt.get(p.litAt) ?? 0) + 1);
  const m: Mending = { progress, blocks, net: new StreetNet(blocks, cfg), before, litAt, cfg };
  for (const piece of progress.lit.query(area)) {
    const c = piece.coords;
    for (const i of [0, c.length - 2]) {
      const end = { piece, lon: c[i], lat: c[i + 1] };
      if (piece.litAt >= before || !isEnd(end, m)) continue;
      const pieces = wayOn(end, m);
      if (pieces.length) yield { pieces, beside: piece };
    }
  }
}

function isEnd(e: End, { progress, cfg }: Mending): boolean {
  return !progress.lit
    .query(expandBBox([e.lon, e.lat, e.lon, e.lat], cfg.joinM))
    .some((o) => o.id !== e.piece.id && projectOnPolylineM(e.lon, e.lat, o.coords).distM <= cfg.joinM);
}

/** The lit lines that lead on from a piece without a hole, inside `box`: there is nothing to mend to those. */
function joinedTo(piece: LitPiece, box: BBox, { progress, cfg }: Mending): Set<LitPiece> {
  const touches = (p: LitPiece, q: LitPiece) =>
    [0, p.coords.length - 2].some((i) => projectOnPolylineM(p.coords[i], p.coords[i + 1], q.coords).distM <= cfg.joinM);
  const joined = new Set([piece]);
  // A set gives what is added while it is walked through, too.
  for (const p of joined) {
    for (const q of progress.lit.query(expandBBox(p.bbox, cfg.joinM))) {
      if (!joined.has(q) && bboxIntersects(q.bbox, box) && (touches(p, q) || touches(q, p))) joined.add(q);
    }
  }
  return joined;
}

/** The dark pieces between the end of a line and where the walk's line goes on, or none. */
function wayOn(end: End, m: Mending): Piece[] {
  const { progress, blocks, net, before, cfg } = m;
  const at: BBox = [end.lon, end.lat, end.lon, end.lat];
  let block: Block | undefined;
  let alongM = 0, offM: number = cfg.joinM;
  for (const b of blocks.index.query(expandBBox(at, cfg.joinM))) {
    if (b.kind === 'side') continue;
    const p = projectOnPolylineM(end.lon, end.lat, b.coords);
    // Of the streets that meet here, the one the line came along.
    if (b.pieces.some((q) => q.id === end.piece.id)) p.distM = -1;
    if (p.distM > offM) continue;
    offM = p.distM;
    block = b;
    alongM = p.alongM;
  }
  if (!block) return [];

  const box = expandBBox(at, cfg.mendMaxM);
  const joined = joinedTo(end.piece, box, m);
  const near = progress.lit.query(box).filter((p) => p.litAt < before && !joined.has(p));
  if (!near.length) return [];

  const isLit = (p: Piece) =>
    progress.isLit(p.id) || progress.coverage(p.coords, p.bbox).fraction >= cfg.relightFraction;
  const caughtUp = (p: LitPiece) => m.litAt.get(p.litAt)! > STEP_PIECES;
  const found = net.reach(block, alongM, cfg.mendMaxM);
  const ways: { lenM: number; legs: Leg[]; lon: number; lat: number; straightM: number }[] = [];
  const offer = (lenM: number, legs: Leg[], to: LitPiece, lon: number, lat: number) => {
    // Round a house block to the other side of the street is no way on.
    const straightM = distanceM(end.lon, end.lat, lon, lat);
    let maxM = 1.4 * straightM + 10;
    const ms = Math.abs(to.litAt - end.piece.litAt);
    if (ms > cfg.mendMaxMs) maxM = Math.min(maxM, cfg.mendOtherM);
    // The time between the two tells a walk from a ride, unless the app caught up on either: after the
    // screen was locked, or once the streets loaded.
    else if (ms > AT_ONCE_MS && !caughtUp(to) && !caughtUp(end.piece)) {
      maxM = Math.min(maxM, (cfg.gapWalkMaxMps * ms) / 1000);
    }
    if (lenM > SHOWS_M && lenM <= maxM) ways.push({ lenM, legs, lon, lat, straightM });
  };
  // Along the streets, onto a street that is lit.
  for (const p of near) {
    const b = blocks.blockOf(p.id);
    if (!b) continue;
    let startM = 0;
    for (const q of b.pieces) {
      if (q === p || q.id === p.id) break;
      startM += q.len;
    }
    for (const r of found.get(b.id) ?? []) {
      const toM = Math.min(Math.max(r.atM, startM), startM + p.len);
      offer(r.costM + Math.abs(toM - r.atM), legsTo(r, toM), p, ...(pointAlong(b, toM) as [number, number]));
    }
  }
  // Or along the street, and over to a line that starts beside it.
  for (const piece of near) {
    const c = piece.coords;
    for (const i of [0, c.length - 2]) {
      const [lon, lat] = [c[i], c[i + 1]];
      if (!isEnd({ piece, lon, lat }, m)) continue;
      for (const b of blocks.index.query(expandBBox([lon, lat, lon, lat], cfg.walkAlongRadiusM))) {
        const p = projectOnPolylineM(lon, lat, b.coords);
        const way = p.distM <= cfg.walkAlongRadiusM && wayTo(found, b, p.alongM, cfg.mendMaxM);
        if (!way) continue;
        const join = [...pointAlong(b, p.alongM), lon, lat];
        const legs = [...legsTo(way.to, p.alongM), { block: b, fromM: p.alongM, toM: p.alongM, join }];
        offer(way.lenM + 2 * p.distM, legs, piece, lon, lat);
      }
    }
  }
  // The nearest, unless it leads back along the lit line, or another part of that line is nearer to it.
  ways.sort((p, q) => p.lenM - q.lenM);
  for (const { legs, lon, lat, straightM } of ways) {
    if ([...joined].some((p) => projectOnPolylineM(lon, lat, p.coords).distM < straightM - SHOWS_M)) continue;
    let litM = 0;
    const dark: Piece[] = [];
    for (const l of legs) {
      if (l.join) {
        const p = joinPiece(l.join, l.block);
        if (p.len > SHOWS_M) dark.push(p);
      } else {
        for (const p of piecesAlong(l.block, l.fromM, l.toM)) {
          if (isLit(p)) litM += p.len;
          else dark.push(p);
        }
      }
    }
    if (!litM && dark.length) return dark;
  }
  return [];
}
