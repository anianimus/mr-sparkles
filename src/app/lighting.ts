import { CONFIG } from '../config';
import type { Block } from '../core/blocks';
import { mend } from '../core/mend';
import { type LightResult, type Progress, toStoredHouse, toStoredLit } from '../core/progress';
import type { Building, Fix, LitHouse, LitPiece, Piece } from '../core/types';
import { JOIN, WalkAlong, type Walked } from '../core/walkAlong';
import type { StreetGraph } from '../data/graph';
import type { GraphTile } from '../data/tiles';
import {
  bboxIntersects, expandBBox, parseCellKey, polylineDistanceM, projectOnPolylineM, tileToBBox, type BBox,
} from '../geo/geo';
import { pageTime } from '../map/fog/fogLayer';
import { LONG_AGO } from '../map/fog/geometry';
import type { MapView } from '../map/mapView';
import { nameLines } from '../map/names';
import type { Storage } from '../platform/storage';
import type { Theme } from '../theme';
import { segsBBox, type ActiveSession } from './session';
import type { SightController } from './sightController';

interface Parts {
  theme: Theme;
  view: MapView;
  graph: StreetGraph;
  progress: Progress;
  sight: SightController;
  storage: Storage;
  /** Unlocked blocks of the loaded tiles, with when they were lit. */
  litBlocks: Map<string, number>;
  /** Walks from before this moment may have holes in their lines (ADR 0039). */
  solidSince: number;
  walk: () => ActiveSession | null;
  /** Where you are: new light runs out from there. */
  where: () => { lon: number; lat: number } | null;
  /** Saves the walk in progress. */
  save: () => void;
}

function centroid(flat: ArrayLike<number>): [number, number] {
  let x = 0, y = 0;
  const n = flat.length / 2;
  for (let i = 0; i < flat.length; i += 2) {
    x += flat[i];
    y += flat[i + 1];
  }
  return [x / n, y / n];
}

/**
 * What your steps light: pieces, blocks and houses, drawn in the fog, counted in the walk and saved.
 * The rules are in src/core/ (walkAlong, progress, mend); this carries them out.
 */
export function createLighting({ theme, view, graph, progress, sight, storage, litBlocks, solidSince, walk, where, save }: Parts) {
  /** Blocks unlocked on this walk: houses beside them that load later still light up. */
  const walkBlocks = new Set<string>();
  let walkAlong: WalkAlong | null = null;
  let litTimer = 0;
  let replayTimer = 0;
  let mendTimer = 0;
  let namesTimer = 0;
  /** Where streets arrived since the last look for holes in the lit lines. */
  const toMend: BBox[] = [];

  // ---- Saving ----
  const litQueue = new Map<string, LitPiece>();
  const houseQueue = new Map<string, LitHouse>();
  function queue(lit: LitPiece[], houses: LitHouse[]): void {
    for (const r of lit) litQueue.set(r.id, r);
    for (const r of houses) houseQueue.set(r.id, r);
    if (!litTimer && (litQueue.size || houseQueue.size)) litTimer = window.setTimeout(() => void flush(), 1000);
  }
  async function flush(): Promise<void> {
    clearTimeout(litTimer);
    litTimer = 0;
    const lit = [...litQueue.values()].map(toStoredLit);
    const houses = [...houseQueue.values()].map(toStoredHouse);
    litQueue.clear();
    houseQueue.clear();
    await Promise.all([
      lit.length ? storage.putMany('lit', lit) : null,
      houses.length ? storage.putMany('houses', houses) : null,
    ]);
  }

  /** The names of the lit streets; rebuilt at most about once a second. */
  function refreshNames(now = false): void {
    if (!now) {
      if (!namesTimer) namesTimer = window.setTimeout(() => refreshNames(true), 700);
      return;
    }
    clearTimeout(namesTimer);
    namesTimer = 0;
    view.setNames(nameLines(progress.lit.values()));
    // Moonlit names under the fog, except where the street is lit.
    view.setLitStreetNames(progress.streetNames());
  }

  // ---- Streets and houses arriving ----
  const newWalkAlong = () => new WalkAlong(graph.blocks, (b) => litBlocks.has(b.id));

  /** Streets of a tile that just arrived: lines to mend, and the walk so far where it went over them. */
  function tileArrived(t: GraphTile): void {
    const { x, y, z } = parseCellKey(t.key);
    const area = expandBBox(tileToBBox(x, y, z), CONFIG.mendMaxM);
    mendSoon(area);
    const session = walk();
    if (!session) return;
    walkAlong?.blocksChanged();
    // Once for tiles that come together.
    const walked = segsBBox(session.segs);
    if (walked && bboxIntersects(walked, area) && !replayTimer) replayTimer = window.setTimeout(replay, 250);
    lightLateHouses(t.houses);
  }

  function replay(): void {
    clearTimeout(replayTimer);
    replayTimer = 0;
    const session = walk();
    if (!session) return;
    walkAlong = newWalkAlong();
    light(walkAlong.replay(session.segs));
  }

  function mendSoon(area: BBox): void {
    toMend.push(area);
    if (!mendTimer) mendTimer = window.setTimeout(mendWalks, 500);
  }

  /** Closes the holes in the lines of walks from before walks lit whole lines (ADR 0039). */
  function mendWalks(): void {
    mendTimer = 0;
    let changed = false;
    for (const area of toMend.splice(0)) {
      for (const { pieces, beside } of mend(progress, graph.blocks, area, solidSince)) {
        changed = true;
        const res = progress.apply(pieces, beside.lastWalk, beside.litAt);
        const houses: LitHouse[] = [];
        for (const p of res.newPieces) {
          view.fog.addPiece(p);
          houses.push(...progress.applyHouses(graph.housesNear(p.coords, p.bbox, CONFIG.houseRadiusM), '', beside.litAt));
        }
        for (const h of houses) view.fog.addHouse(h, LONG_AGO);
        sight.housesLit(houses);
        queue(res.changed, houses);
      }
    }
    if (!changed) return;
    refreshNames();
    view.repaint();
  }

  /**
   * Blocks lit before (on an earlier walk, or with older map data under other ids) are known by
   * their geometry: most of their length runs along lit pieces.
   */
  function relight(blocks: Block[]): void {
    for (const b of blocks) {
      if (litBlocks.has(b.id)) continue;
      let litAt = Infinity;
      let all = true;
      for (const p of b.pieces) {
        const r = progress.lit.get(p.id);
        if (!r) {
          all = false;
          break;
        }
        litAt = Math.min(litAt, r.litAt);
      }
      if (all) {
        litBlocks.set(b.id, litAt);
        continue;
      }
      const cov = progress.coverage(b.coords, b.bbox);
      if (cov.fraction >= CONFIG.relightFraction) litBlocks.set(b.id, cov.litAt);
    }
  }

  /** Houses in a tile that loaded after the block beside them unlocked on this walk. */
  function lightLateHouses(houses: Building[]): void {
    if (!walkBlocks.size) return;
    const byBlock = new Map<string, Building[]>();
    for (const h of houses) {
      if (progress.houses.has(h.id)) continue;
      for (const b of graph.blocks.index.query(expandBBox(h.bbox, CONFIG.houseRadiusM))) {
        if (!walkBlocks.has(b.id) || polylineDistanceM(h.coords, b.coords) > CONFIG.houseRadiusM) continue;
        const list = byBlock.get(b.id);
        if (list) list.push(h);
        else byBlock.set(b.id, [h]);
        break;
      }
    }
    const t0 = pageTime();
    for (const [id, hs] of byBlock) {
      const lit = progress.applyHouses(hs, id, Date.now());
      for (const h of lit) view.fog.addHouse(h, t0 + Math.random() * 0.8);
      sight.housesLit(lit);
      queue([], lit);
      const session = walk();
      if (session) session.newHouses = (session.newHouses ?? 0) + lit.length;
    }
  }

  // ---- Walking ----
  /** What a walked step (or the walk so far, replayed) lit. */
  function light(walked: Walked): void {
    if (walked.pieces.length) lightPieces(walked.pieces);
    if (walked.blocks.length) unlockBlocks(walked.blocks);
  }

  /**
   * Stretches walked in a block that is not complete yet: each ~20 m piece lights where you
   * walked it, with the houses beside it, so nothing you walked stays dark.
   */
  function lightPieces(pieces: Piece[]): void {
    const session = walk();
    if (!session) return;
    const now = Date.now();
    const t0 = pageTime();
    const pos = where();
    let changed = false;
    for (const piece of pieces) {
      if (progress.isLit(piece.id)) continue;
      const blockId = graph.blocks.blockOf(piece.id)?.id ?? '';
      // Lit before under another id: an older map's piece, or the line between two streets of another walk.
      if (
        (piece.hw === JOIN || litBlocks.has(blockId)) &&
        progress.coverage(piece.coords, piece.bbox).fraction >= CONFIG.relightFraction
      ) continue;
      const res = progress.apply([piece], session.id, now);
      res.newHouses = progress.applyHouses(
        graph.housesNear(piece.coords, piece.bbox, CONFIG.houseRadiusM), blockId, now,
      );
      queue(res.changed, res.newHouses);
      if (!res.newPieces.length && !res.newHouses.length) continue;
      changed = true;
      const fromM = pos ? projectOnPolylineM(pos.lon, pos.lat, piece.coords).alongM : 0;
      if (res.newPieces.length) view.fog.addPiece(piece, { offsetM: 0, fromM, t0 });
      for (const h of res.newHouses) view.fog.addHouse(h, t0 + 0.15 + Math.random() * 0.4);
      count(session, res);
    }
    if (!changed) return;
    refreshNames();
    save();
  }

  /**
   * Blocks completed: each lights up as a wave running out from where you are along it, its
   * houses switch on as the wave passes them, and its name is written in its tint.
   */
  function unlockBlocks(blocks: Block[]): void {
    const session = walk();
    if (!session) return;
    const now = Date.now();
    const t0 = pageTime();
    const pos = where();
    const speed = theme.fog.sweepMps;
    let changed = false;
    for (const block of blocks) {
      if (litBlocks.has(block.id)) continue;
      litBlocks.set(block.id, now);
      walkBlocks.add(block.id);
      const houses = graph.housesNear(block.coords, block.bbox, CONFIG.houseRadiusM);
      const res = progress.applyBlock(block, houses, session.id, now);
      queue(res.changed, res.newHouses);
      if (!res.newPieces.length && !res.newHouses.length) continue;
      changed = true;
      const fromM = pos ? projectOnPolylineM(pos.lon, pos.lat, block.coords).alongM : 0;
      const fresh = new Set(res.newPieces.map((p) => p.id));
      let offsetM = 0;
      for (const p of block.pieces) {
        if (fresh.has(p.id)) view.fog.addPiece(p, { offsetM, fromM, t0 });
        offsetM += p.len;
      }
      for (const h of res.newHouses) {
        const [cx, cy] = centroid(h.coords);
        const along = projectOnPolylineM(cx, cy, block.coords).alongM;
        view.fog.addHouse(h, t0 + Math.abs(along - fromM) / speed + 0.15);
      }
      count(session, res);
    }
    if (!changed) return;
    refreshNames();
    save();
  }

  function count(session: ActiveSession, res: LightResult): void {
    sight.housesLit(res.newHouses);
    session.newPieces += res.newPieces.length;
    session.newLenM += res.newPieces.reduce((s, p) => s + p.len, 0);
    session.newStreets.push(...res.newStreets);
    if (res.newStreets.length) view.puck.claim();
    session.newHouses = (session.newHouses ?? 0) + res.newHouses.length;
  }

  return {
    walkBlocks, flush, refreshNames, tileArrived, replay, mendSoon, relight,
    start(): void {
      walkBlocks.clear();
      walkAlong = newWalkAlong();
    },
    step(from: Fix, to: Fix, radiusM: number): void {
      walkAlong ??= newWalkAlong();
      light(walkAlong.add(from.lon, from.lat, to.lon, to.lat, radiusM));
    },
    /** The walk ends: its last steps light. */
    finish(): void {
      if (replayTimer) replay();
      if (walkAlong) light(walkAlong.finish());
      walkAlong = null;
    },
    /** The walk is forgotten: its last steps stay dark. */
    drop(): void {
      walkAlong = null;
    },
  };
}
