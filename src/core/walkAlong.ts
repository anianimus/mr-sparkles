import { CONFIG } from '../config';
import { bboxOfCoords, clamp, polylineLengthM } from '../geo/geo';
import type { Block, Blocks } from './blocks';
import { PathMatch } from './pathMatch';
import type { Leg } from './streetNet';
import type { Piece } from './types';

/** Flat track of walked segments, as saved with an active walk: [aLon, aLat, bLon, bLat, radius, ...]. */
export const SEG_STRIDE = 5;

type WalkCfg = Pick<
  typeof CONFIG,
  | 'walkAlongRadiusM' | 'matchDetourM' | 'matchHopCost' | 'matchSureCost' | 'matchLagM' | 'matchOffM' | 'matchBridgeM'
  | 'joinM' | 'linkM'
  | 'blockUnlockFraction' | 'blockMinCoverM' | 'pieceLightFraction' | 'pieceMinCoverM'
>;

/** What a walked step lit. */
export interface Walked {
  /** Blocks it completed: all their pieces light, with their houses and name. */
  blocks: Block[];
  /**
   * Pieces it lit on their own: in blocks that are not complete yet, and the short lines (`JOIN`)
   * walked from one street to the next where the map has none.
   */
  pieces: Piece[];
}

/** `hw` of a piece that is no part of a street, but the line walked between two. */
export const JOIN = 'join';
/** A gap or a stretch shorter than this (m) does not show in the lit line. */
export const SHOWS_M = 2;

/**
 * The "walked along it" rule. The walk is followed along the streets as a whole (`PathMatch`), so
 * the streets it lights are one unbroken line, and a street it only crosses, or one that runs
 * beside it, stays dark.
 *
 * What you walk lights as you walk it: the walked length is kept per block, measured along the
 * whole block so no step is lost where two pieces meet, and every ~20 m piece lights once a good
 * part of it is walked, or once the walk went on through it to another street. At about half a
 * block's length the rest of the block lights too.
 *
 * A walk replayed after a reload, or after streets arrive late, lights the same streets:
 * the result only depends on the segments and the loaded blocks.
 */
export class WalkAlong {
  /** Per block: walked intervals along it, sorted and merged, in metres from its start. */
  private coverage = new Map<string, [number, number][]>();
  private unlocked = new Set<string>();
  /** Pieces already reported on their own. */
  private litPieces = new Set<string>();
  /** Pieces the walk went through, from one street to another. */
  private through = new Set<string>();
  /** The block the walk is on, since where along it, and where it is now. */
  private on: { block: Block; fromM: number; toM: number } | null = null;
  private path: PathMatch;

  constructor(
    blocks: Blocks,
    private isUnlocked: (block: Block) => boolean = () => false,
    private cfg: WalkCfg = CONFIG,
  ) {
    this.path = new PathMatch(blocks, cfg);
  }

  /**
   * Add one walked step a→b, with the GPS error `radiusM`, and return what it lit, each block and
   * piece once. Where the walk could be on two streets, that waits for the steps after it.
   */
  add(aLon: number, aLat: number, bLon: number, bLat: number, radiusM: number): Walked {
    return this.light(this.path.step(aLon, aLat, bLon, bLat, radiusM));
  }

  /** The walk is over: what its last steps lit. */
  finish(): Walked {
    return this.light(this.path.finish());
  }

  /** Blocks were loaded that this walk has not touched yet. */
  blocksChanged(): void {
    this.path.blocksChanged();
  }

  /** What the walk lit by going along these legs. */
  private light(legs: Leg[]): Walked {
    const out: Walked = { blocks: [], pieces: [] };
    const touched = new Set<Block>();
    for (const l of legs) {
      if (this.on && (l.join || l.block !== this.on.block)) {
        this.leave(this.on);
        touched.add(this.on.block);
        this.on = null;
      }
      if (l.join) {
        const p = joinPiece(l.join, l.block);
        if (p.len < SHOWS_M || this.litPieces.has(p.id)) continue;
        this.litPieces.add(p.id);
        out.pieces.push(p);
        continue;
      }
      if (this.on && Math.abs(this.on.toM - l.fromM) < 0.5) this.on.toM = l.toM;
      else this.on = { ...l };
      this.addCoverage(l.block, l.fromM, l.toM);
      touched.add(l.block);
    }
    for (const block of touched) {
      if (this.unlocked.has(block.id)) continue;
      const intervals = this.coverage.get(block.id) ?? [];
      let coveredM = 0;
      const fresh: Piece[] = [];
      let startM = 0;
      for (const p of block.pieces) {
        const walkedM = overlapM(intervals, startM, startM + p.len);
        coveredM += walkedM;
        // The way is measured on a flat plane, the pieces on the globe: a hair apart.
        const enough = walkedM >= this.pieceNeededM(p) - 0.05 || this.through.has(p.id);
        if (enough && !this.litPieces.has(p.id)) fresh.push(p);
        startM += p.len;
      }
      // A block lit before may still have dark pieces (`relightFraction`): those light one by one.
      if (coveredM >= this.neededM(block) - 0.05 && !this.isUnlocked(block)) {
        this.unlocked.add(block.id);
        out.blocks.push(block);
        continue;
      }
      for (const p of fresh) {
        this.litPieces.add(p.id);
        out.pieces.push(p);
      }
    }
    return out;
  }

  /** The walk goes on from a block to another street: no piece it went through stays dark. */
  private leave(on: { block: Block; fromM: number; toM: number }): void {
    for (const p of piecesAlong(on.block, on.fromM, on.toM)) this.through.add(p.id);
  }

  /** Replay saved segments (reload mid-walk, or streets that arrived late). */
  replay(segs: ArrayLike<number>): Walked {
    const blocks = new Map<string, Block>();
    const pieces = new Map<string, Piece>();
    for (let i = 0; i + SEG_STRIDE <= segs.length; i += SEG_STRIDE) {
      const w = this.add(segs[i], segs[i + 1], segs[i + 2], segs[i + 3], segs[i + 4]);
      for (const b of w.blocks) blocks.set(b.id, b);
      for (const p of w.pieces) pieces.set(p.id, p);
    }
    // A piece of a block that completed later comes with the block.
    for (const b of blocks.values()) for (const p of b.pieces) pieces.delete(p.id);
    return { blocks: [...blocks.values()], pieces: [...pieces.values()] };
  }

  private neededM(block: Block): number {
    return Math.max(
      block.lenM * this.cfg.blockUnlockFraction,
      Math.min(block.lenM, this.cfg.blockMinCoverM),
    );
  }

  private pieceNeededM(piece: Piece): number {
    return Math.max(
      piece.len * this.cfg.pieceLightFraction,
      Math.min(piece.len, this.cfg.pieceMinCoverM),
    );
  }

  /** Add a walked interval to a block, keeping the union so backtracking never double-counts. */
  private addCoverage(block: Block, a: number, b: number): void {
    const lo = clamp(Math.min(a, b), 0, block.lenM);
    const hi = clamp(Math.max(a, b), 0, block.lenM);
    let intervals = this.coverage.get(block.id);
    if (!intervals) {
      intervals = [];
      this.coverage.set(block.id, intervals);
    }
    if (hi - lo < 0.05) return;
    let i = 0;
    while (i < intervals.length && intervals[i][0] < lo) i++;
    intervals.splice(i, 0, [lo, hi]);
    const merged: [number, number][] = [];
    for (const it of intervals) {
      const last = merged[merged.length - 1];
      if (last && it[0] <= last[1] + 1e-6) last[1] = Math.max(last[1], it[1]);
      else merged.push([it[0], it[1]]);
    }
    this.coverage.set(block.id, merged);
  }
}

/** Length of [lo, hi] covered by sorted, merged intervals. */
function overlapM(intervals: [number, number][], lo: number, hi: number): number {
  let sum = 0;
  for (const [a, b] of intervals) {
    if (b <= lo) continue;
    if (a >= hi) break;
    sum += Math.min(b, hi) - Math.max(a, lo);
  }
  return sum;
}

/** The pieces of a block that a way along it from `a` to `b` metres goes through. */
export function piecesAlong(block: Block, a: number, b: number): Piece[] {
  const way: [number, number][] = [[Math.min(a, b), Math.max(a, b)]];
  let startM = 0;
  return block.pieces.filter((p) => overlapM(way, startM, (startM += p.len)) > SHOWS_M);
}

/** The line walked between two streets, as a piece in the tint of the street it leads to. */
export function joinPiece(join: number[], to: Block): Piece {
  const coords = join.map((v) => Math.round(v * 1e6) / 1e6);
  // The same either way along it.
  const ends = [coords.slice(0, 2).join(), coords.slice(-2).join()].sort();
  return {
    id: `j${ends.join(':')}`, way: to.name ?? to.way, idx: 0, name: null, hw: JOIN, kind: 'path',
    len: polylineLengthM(coords), coords, bbox: bboxOfCoords(coords),
  };
}
