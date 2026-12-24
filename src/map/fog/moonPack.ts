import { houseSeed } from './geometry';
import { MOON_EDGE_FLOATS, MOON_VERT_FLOATS, type MoonShape, moonShape, packEdges, packFill } from './moonShape';

/** The seen houses in chunks: culling, and removal that stays local. moonHouses.ts draws them. */

/**
 * Side of a chunk of seen houses, WM units (≈ 380 m in New York). A house belongs to the chunk
 * under the middle of its box; a chunk is what culling skips and what a compaction repacks.
 */
export const MOON_CHUNK_WM = 500;
/** Chunk key: column * CHUNK_ROWS + row, unique and exact in float64 over the whole world. */
const CHUNK_ROWS = 2 ** 17;
/**
 * How far past the view a chunk still draws, CSS px. A wall's quad reaches out of its house by
 * its halo (3 px and a device px), stretched by at most 1 / 0.3 at a mitred corner: under 14 px.
 */
export const MOON_CULL_PX = 16;
/** Up to this many chunks in view are sorted into runs; past it (zoomed out) one span draws them. */
const MAX_SORTED = 32;
/** Regions this close in a buffer draw as one run (indices; walls): skipping less isn't worth a draw call. */
const RUN_GAP_IDX = 12_288;
const RUN_GAP_WALLS = 4096;
/** A chunk is compacted once more than this share of it belongs to removed houses. */
const DEAD_SHARE = 1 / 3;
/**
 * Everything is repacked once garbage (removed houses' vertices; room left behind by chunks that
 * moved) outweighs what is live and passes this many elements (1 MB of floats).
 */
const MIN_GARBAGE = 1 << 18;
/** The least room a chunk gets in the index arena, and in the wall arena (in walls). */
const MIN_ROOM_IDX = 256;
const MIN_ROOM_WALLS = 64;
/** Changed ranges closer than this (elements) upload as one; past MAX_DIRTY ranges, all of it. */
const DIRTY_GAP = 1024;
const MAX_DIRTY = 32;

/** A chunk's part of an Arena, in elements: start, room, used, and used by removed houses (zero). */
export interface Region {
  start: number;
  cap: number;
  len: number;
  dead: number;
}

const region = (): Region => ({ start: 0, cap: 0, len: 0, dead: 0 });

/**
 * A typed array mirrored to one GPU buffer, cut into regions (one per chunk) with room to grow at
 * their end. Everything outside the houses in it is zero, which draws nothing (degenerate
 * triangles; walls the shader collapses), so one draw may run across neighbouring regions, room
 * and holes alike. Regions start and end on whole `unit`s (a triangle's 3 indices, a wall's
 * floats), so such a run stays in step. Keeps what changed since the last upload.
 */
export class Arena<T extends Float32Array | Uint32Array> {
  data: T;
  /** End of the last region. */
  end = 0;
  /** Elements in regions no chunk owns any more (left behind when one moved or emptied). */
  holes = 0;
  /** Ranges changed since the last upload: [lo, hi) pairs, nDirty numbers. */
  readonly dirty = new Float64Array(2 * MAX_DIRTY);
  nDirty = 0;
  /** Upload all of it, [0, end): it was reallocated, repacked, or changed in too many places. */
  whole = true;

  constructor(private make: (n: number) => T, private initial: number, readonly unit = 1) {
    this.data = make(initial);
  }

  /** Elements the next upload sends (a whole one also clears what a repack left past the end). */
  get toUpload(): number {
    if (this.whole) return this.end;
    let n = 0;
    for (let k = 0; k < this.nDirty; k += 2) n += this.dirty[k + 1] - this.dirty[k];
    return n;
  }

  /** Room for n elements: doubles when short (and then uploads whole). */
  ensure(n: number): void {
    if (n <= this.data.length) return;
    let cap = this.data.length * 2;
    while (cap < n) cap *= 2;
    const next = this.make(cap);
    next.set(this.data.subarray(0, this.end));
    this.data = next;
    this.whole = true;
  }

  /** [lo, hi) changed: upload it next time, with a changed range close by. */
  mark(lo: number, hi: number): void {
    if (this.whole || hi <= lo) return;
    const d = this.dirty;
    for (let k = 0; k < this.nDirty; k += 2) {
      if (lo <= d[k + 1] + DIRTY_GAP && hi + DIRTY_GAP >= d[k]) {
        if (lo < d[k]) d[k] = lo;
        if (hi > d[k + 1]) d[k + 1] = hi;
        return;
      }
    }
    if (this.nDirty === d.length) {
      this.whole = true;
      return;
    }
    d[this.nDirty++] = lo;
    d[this.nDirty++] = hi;
  }

  zero(lo: number, hi: number): void {
    if (hi <= lo) return;
    this.data.fill(0, lo, hi);
    this.mark(lo, hi);
  }

  /** `r` becomes a new, empty region of (at least) `cap` at the end. */
  alloc(r: Region, cap: number): void {
    cap = Math.ceil(cap / this.unit) * this.unit;
    this.ensure(this.end + cap);
    r.start = this.end;
    r.cap = cap;
    r.len = r.dead = 0;
    this.end += cap;
  }

  /**
   * Room in `r` for n more elements. A full region doubles (to `minRoom` at least): in place
   * when it is the last one, else it moves to the end and leaves zeros behind (a hole, reclaimed
   * by the next repack).
   */
  reserve(r: Region, n: number, minRoom: number): void {
    const need = r.len + n;
    if (need <= r.cap) return;
    let cap = Math.max(Math.ceil(minRoom / this.unit) * this.unit, r.cap * 2);
    while (cap < need) cap *= 2;
    if (r.cap && r.start + r.cap === this.end) {
      this.ensure(r.start + cap);
      this.end = r.start + cap;
      r.cap = cap;
      return;
    }
    const at = this.end;
    this.ensure(at + cap);
    this.end = at + cap;
    if (r.cap) {
      if (r.len) {
        this.data.copyWithin(at, r.start, r.start + r.len);
        this.mark(at, at + r.len);
        this.zero(r.start, r.start + r.len);
      }
      this.holes += r.cap;
    }
    r.start = at;
    r.cap = cap;
  }

  /** Give a region back: zeroed, and a hole unless it was the last one. */
  free(r: Region): void {
    if (r.cap) {
      this.zero(r.start, r.start + r.len);
      if (r.start + r.cap === this.end) this.end = r.start;
      else this.holes += r.cap;
    }
    r.start = r.cap = r.len = r.dead = 0;
  }

  /** Empty and all zero, with room for n (reallocated when short or far too big); uploads whole next. */
  reset(n: number): void {
    if (n > this.data.length || this.data.length > 4 * Math.max(n, this.initial)) {
      let cap = this.initial;
      while (cap < n + (n >> 2)) cap *= 2;
      this.data = this.make(cap);
    } else this.data.fill(0, 0, this.end);
    this.end = this.holes = this.nDirty = 0;
    this.whole = true;
  }

  /** The GPU has it all now. */
  flushed(): void {
    this.nDirty = 0;
    this.whole = false;
  }
}

/** A seen house. */
export interface MoonRec {
  id: string;
  /** Null for a house with no area: kept, so has() stays true and it isn't offered again. */
  shape: MoonShape | null;
  seed: number;
  tOn: number;
  /** WM box of the shape: west, north, east, south. */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  chunk: MoonChunk | null;
  /** Its first vertex, and its triangles and walls as offsets into its chunk's regions; -1 until packed. */
  v0: number;
  iOff: number;
  eOff: number;
  /** Removed before it was packed: skip it. */
  gone: boolean;
}

/** The seen houses whose middle lies in one MOON_CHUNK_WM square. */
export interface MoonChunk {
  key: number;
  /** WM box of its packed houses (grows; a compaction shrinks it): west, north, east, south. */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Its roof triangles (index arena) and its walls (wall arena). */
  idx: Region;
  edge: Region;
  /** Its houses: the packed ones first, in the order they lie in its regions, then the waiting ones. */
  recs: Set<MoonRec>;
  /** Added since the last sync, to append. */
  pending: MoonRec[];
  /** In the sync queue; to compact then. */
  queued: boolean;
  compact: boolean;
}

/** What MoonHouses holds, and did in the last frame. */
export interface MoonStats {
  /** Houses kept, their walls, and their chunks. */
  houses: number;
  walls: number;
  chunks: number;
  /** Last frame: chunks in view, walls drawn (a run may span a few hidden or removed ones), draw calls, bytes uploaded. */
  visible: number;
  drawn: number;
  draws: number;
  uploaded: number;
  /** So far: full repacks (the origin moved, or garbage piled up), and chunk compactions. */
  rebuilds: number;
  compactions: number;
}

const grow = (c: MoonChunk, r: MoonRec): void => {
  if (r.x0 < c.x0) c.x0 = r.x0;
  if (r.y0 < c.y0) c.y0 = r.y0;
  if (r.x1 > c.x1) c.x1 = r.x1;
  if (r.y1 > c.y1) c.y1 = r.y1;
};

const littered = (garbage: number, all: number, min: number): boolean => garbage > min && garbage * 2 > all;

const idxOf = (c: MoonChunk): Region => c.idx;
const edgeOf = (c: MoonChunk): Region => c.edge;

/**
 * Draw runs [first, count] (in `unit`s) over the regions of chunks vis[0, n), merged where they lie
 * within `gap` elements of each other in the buffer: the zeros and off-screen houses between draw
 * nothing. Past MAX_SORTED chunks, one run from the first to the last. Sorts vis by region.
 */
function runs(vis: MoonChunk[], n: number, of: (c: MoonChunk) => Region, out: Int32Array, gap: number, unit: number): number {
  if (!n) return 0;
  if (n > MAX_SORTED) {
    let lo = Infinity, hi = 0;
    for (let k = 0; k < n; k++) {
      const r = of(vis[k]);
      if (r.start < lo) lo = r.start;
      if (r.start + r.len > hi) hi = r.start + r.len;
    }
    out[0] = lo / unit;
    out[1] = (hi - lo) / unit;
    return 2;
  }
  for (let k = 1; k < n; k++) {
    const c = vis[k], s = of(c).start;
    let j = k - 1;
    for (; j >= 0 && of(vis[j]).start > s; j--) vis[j + 1] = vis[j];
    vis[j + 1] = c;
  }
  let m = 0, r = of(vis[0]), lo = r.start, hi = r.start + r.len;
  for (let k = 1; k < n; k++) {
    r = of(vis[k]);
    if (r.start - hi <= gap) {
      if (r.start + r.len > hi) hi = r.start + r.len;
      continue;
    }
    out[m++] = lo / unit;
    out[m++] = (hi - lo) / unit;
    lo = r.start;
    hi = r.start + r.len;
  }
  out[m++] = lo / unit;
  out[m++] = (hi - lo) / unit;
  return m;
}

/**
 * The WM box [west, north, east, south] that holds the screen for `matrix` (local units → clip,
 * the local origin at oxWM, oyWM): where the four clip corners land on the map's plane, through
 * the full inverse (z = 0 maps to the screen by a 3×3 projective map, so a tilt is fine). False
 * when a corner lies on or past the horizon, or the matrix is singular: draw everything then.
 */
export function viewFromMatrix(m: ArrayLike<number>, oxWM: number, oyWM: number, out: Float64Array): boolean {
  // Clip x, y and w of the point (x, y, 0, 1) are the rows of [m0 m4 m12; m1 m5 m13; m3 m7 m15].
  const a = m[0], b = m[4], c = m[12];
  const d = m[1], e = m[5], f = m[13];
  const g = m[3], h = m[7], i = m[15];
  // Its inverse times det (the adjugate): the factor cancels, but for its sign.
  const A = e * i - f * h, B = c * h - b * i, Cc = b * f - c * e;
  const D = f * g - d * i, E = a * i - c * g, F = c * d - a * f;
  const G = d * h - e * g, H = b * g - a * h, I = a * e - b * d;
  const det = a * A + b * D + c * G;
  if (!(Math.abs(det) > 0)) return false;
  let w = Infinity, n = Infinity, ea = -Infinity, s = -Infinity;
  for (let k = 0; k < 4; k++) {
    const cx = k & 1 ? 1 : -1, cy = k & 2 ? 1 : -1;
    const q = G * cx + H * cy + I;
    // The corner's ground point has clip w = det / q: it is in front of the eye only when that is positive.
    if (!(q / det > 0)) return false;
    const x = (A * cx + B * cy + Cc) / q, y = (D * cx + E * cy + F) / q;
    if (x < w) w = x;
    if (x > ea) ea = x;
    if (y < n) n = y;
    if (y > s) s = y;
  }
  if (!Number.isFinite(w + n + ea + s)) return false;
  out[0] = w + oxWM;
  out[1] = n + oyWM;
  out[2] = ea + oxWM;
  out[3] = s + oyWM;
  return true;
}

/**
 * The CPU side of MoonHouses, with no WebGL: the seen houses as float32 (relative to the fog
 * origin) in three arenas: roof vertices (appended), roof triangles and wall instances (a region
 * per chunk). Houses are bucketed into MOON_CHUNK_WM squares, so a frame draws only the chunks in
 * view, and a change stays within its chunk:
 *
 * - add() queues a house; sync() appends it to its chunk's regions (a full one doubles).
 * - remove() zeroes the house's triangles and walls where they lie (a tombstone: degenerate
 *   triangles, walls the shader collapses); sync() compacts the chunk once a third of it is dead.
 * - An origin change, or garbage outweighing what is live, repacks everything (rare), laying the
 *   chunks out in key order so that neighbours on the map are mostly neighbours in the buffers.
 */
export class MoonPack {
  readonly verts = new Arena<Float32Array>((n) => new Float32Array(n), MOON_VERT_FLOATS * 4096, MOON_VERT_FLOATS);
  readonly index = new Arena<Uint32Array>((n) => new Uint32Array(n), 8192, 3);
  readonly edges = new Arena<Float32Array>((n) => new Float32Array(n), MOON_EDGE_FLOATS * 4096, MOON_EDGE_FLOATS);
  /** The chunks; one emptied goes at the next sync. */
  readonly chunks: MoonChunk[] = [];
  /** select()'s draw runs, [first, count] pairs: roof indices, and wall instances. */
  readonly fillRuns = new Int32Array(2 * MAX_SORTED);
  readonly edgeRuns = new Int32Array(2 * MAX_SORTED);
  nFill = 0;
  nEdge = 0;
  /** The origin the arenas are relative to, WM. */
  oxWM = NaN;
  oyWM = NaN;
  readonly stats: MoonStats = {
    houses: 0, walls: 0, chunks: 0, visible: 0, drawn: 0, draws: 0, uploaded: 0, rebuilds: 0, compactions: 0,
  };

  private recs = new Map<string, MoonRec>();
  private byKey = new Map<number, MoonChunk>();
  private todo: MoonChunk[] = [];
  private rebuild = true;
  /** Vertex floats of removed houses: still in the vertex arena, no longer referenced. */
  private deadVerts = 0;
  private vis: MoonChunk[] = [];

  /** `minGarbage`: elements of garbage tolerated before a repack, whatever the share (tests lower it). */
  constructor(private minGarbage = MIN_GARBAGE) {}

  add(house: { id: string; coords: ArrayLike<number>; holes?: ArrayLike<number>[] }, tOn: number): void {
    if (this.recs.has(house.id)) return;
    const shape = moonShape(house);
    const r: MoonRec = {
      id: house.id, shape, seed: houseSeed(house.id), tOn,
      x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity,
      chunk: null, v0: -1, iOff: -1, eOff: -1, gone: false,
    };
    this.recs.set(r.id, r);
    this.stats.houses = this.recs.size;
    if (!shape) return;
    const xy = shape.xy;
    for (let i = 0; i < xy.length; i += 2) {
      if (xy[i] < r.x0) r.x0 = xy[i];
      if (xy[i] > r.x1) r.x1 = xy[i];
      if (xy[i + 1] < r.y0) r.y0 = xy[i + 1];
      if (xy[i + 1] > r.y1) r.y1 = xy[i + 1];
    }
    const c = this.chunkAt((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2);
    r.chunk = c;
    c.recs.add(r);
    c.pending.push(r);
    this.queue(c);
    this.stats.walls += xy.length / 2;
  }

  /** Tombstone a house: its triangles and walls are zeroed in place (the CPU copy now, the GPU's at the next upload). */
  remove(id: string): void {
    const r = this.recs.get(id);
    if (!r) return;
    this.recs.delete(id);
    this.stats.houses = this.recs.size;
    const c = r.chunk, s = r.shape;
    if (!c || !s) return;
    r.chunk = null;
    c.recs.delete(r);
    const corners = s.xy.length / 2;
    this.stats.walls -= corners;
    if (r.iOff < 0) {
      // Not packed yet (its chunk is queued): the sync skips it.
      r.gone = true;
      return;
    }
    const i = c.idx.start + r.iOff, e = c.edge.start + r.eOff;
    const iN = s.tri.length, eN = corners * MOON_EDGE_FLOATS;
    this.index.zero(i, i + iN);
    this.edges.zero(e, e + eN);
    c.idx.dead += iN;
    c.edge.dead += eN;
    this.deadVerts += corners * MOON_VERT_FLOATS;
    if (c.idx.dead > c.idx.len * DEAD_SHARE || c.edge.dead > c.edge.len * DEAD_SHARE) {
      c.compact = true;
      this.queue(c);
    }
  }

  has(id: string): boolean {
    return this.recs.has(id);
  }

  clear(): void {
    this.recs.clear();
    this.byKey.clear();
    this.chunks.length = 0;
    this.todo.length = 0;
    this.rebuild = true;
    this.stats.houses = this.stats.walls = this.stats.chunks = 0;
  }

  /** Bring the arenas up to date with the houses and the origin (WM). Only queued chunks cost anything. */
  sync(oxWM: number, oyWM: number): void {
    const v = this.verts, g = this.minGarbage;
    if (
      this.rebuild || oxWM !== this.oxWM || oyWM !== this.oyWM || littered(this.deadVerts, v.end, g) ||
      littered(this.index.holes, this.index.end, g) || littered(this.edges.holes, this.edges.end, g)
    ) {
      this.repack(oxWM, oyWM);
      return;
    }
    if (!this.todo.length) return;
    for (let k = 0; k < this.todo.length; k++) {
      const c = this.todo[k];
      c.queued = false;
      if (c.compact) this.compact(c);
      this.append(c);
    }
    this.todo.length = 0;
  }

  /**
   * What a frame draws: the chunks whose box meets `view` (WM [west, north, east, south], or null
   * for all of them) widened by `margin` WM units, as runs in fillRuns and edgeRuns.
   */
  select(view: ArrayLike<number> | null, margin: number): void {
    const vis = this.vis, chunks = this.chunks;
    let n = 0;
    for (let k = 0; k < chunks.length; k++) {
      const c = chunks[k];
      if (!c.edge.len) continue;
      if (view && (c.x1 < view[0] - margin || c.x0 > view[2] + margin || c.y1 < view[1] - margin || c.y0 > view[3] + margin)) continue;
      vis[n++] = c;
    }
    this.nFill = runs(vis, n, idxOf, this.fillRuns, RUN_GAP_IDX, 1);
    this.nEdge = runs(vis, n, edgeOf, this.edgeRuns, RUN_GAP_WALLS * MOON_EDGE_FLOATS, MOON_EDGE_FLOATS);
    let drawn = 0;
    for (let k = 1; k < this.nEdge; k += 2) drawn += this.edgeRuns[k];
    this.stats.visible = n;
    this.stats.drawn = drawn;
  }

  private chunkAt(x: number, y: number): MoonChunk {
    const key = Math.floor(x / MOON_CHUNK_WM) * CHUNK_ROWS + Math.floor(y / MOON_CHUNK_WM);
    let c = this.byKey.get(key);
    if (!c) {
      c = {
        key, x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, idx: region(), edge: region(),
        recs: new Set(), pending: [], queued: false, compact: false,
      };
      this.byKey.set(key, c);
      this.chunks.push(c);
      this.stats.chunks = this.chunks.length;
    }
    return c;
  }

  private queue(c: MoonChunk): void {
    if (c.queued) return;
    c.queued = true;
    this.todo.push(c);
  }

  /** Pack a house at the end of its chunk's regions, which have room for it. */
  private put(c: MoonChunk, r: MoonRec): void {
    const s = r.shape!, n = s.xy.length / 2, v = this.verts, vAt = v.end;
    const i = c.idx.start + c.idx.len, e = c.edge.start + c.edge.len;
    const iN = s.tri.length, eN = n * MOON_EDGE_FLOATS;
    r.v0 = vAt / MOON_VERT_FLOATS;
    r.iOff = c.idx.len;
    r.eOff = c.edge.len;
    packFill(s, this.oxWM, this.oyWM, r.seed, r.tOn, v.data, this.index.data, r.v0, vAt, i);
    packEdges(s, this.oxWM, this.oyWM, r.seed, r.tOn, this.edges.data, e);
    v.end += n * MOON_VERT_FLOATS;
    c.idx.len += iN;
    c.edge.len += eN;
    v.mark(vAt, v.end);
    this.index.mark(i, i + iN);
    this.edges.mark(e, e + eN);
    grow(c, r);
  }

  /** Pack a chunk's waiting houses after its others; drop it once it has none. */
  private append(c: MoonChunk): void {
    if (!c.recs.size) {
      this.drop(c);
      return;
    }
    const p = c.pending;
    let nI = 0, nE = 0, nV = 0;
    for (let k = 0; k < p.length; k++) {
      if (p[k].gone) continue;
      const s = p[k].shape!, n = s.xy.length / 2;
      nI += s.tri.length;
      nE += n * MOON_EDGE_FLOATS;
      nV += n * MOON_VERT_FLOATS;
    }
    if (nE) {
      this.index.reserve(c.idx, nI, MIN_ROOM_IDX);
      this.edges.reserve(c.edge, nE, MIN_ROOM_WALLS * MOON_EDGE_FLOATS);
      this.verts.ensure(this.verts.end + nV);
      for (let k = 0; k < p.length; k++) if (!p[k].gone) this.put(c, p[k]);
    }
    p.length = 0;
  }

  /** Close the gaps removed houses left in a chunk: its houses keep their order and their vertices. */
  private compact(c: MoonChunk): void {
    c.compact = false;
    if (!c.recs.size) {
      this.drop(c);
      return;
    }
    this.stats.compactions++;
    const I = this.index.data, E = this.edges.data, i0 = c.idx.start, e0 = c.edge.start;
    let i = 0, e = 0;
    c.x0 = c.y0 = Infinity;
    c.x1 = c.y1 = -Infinity;
    // Packed houses come first in c.recs, in region order, so every copy moves down.
    for (const r of c.recs) {
      if (r.iOff < 0) break;
      const s = r.shape!, iN = s.tri.length, eN = (s.xy.length / 2) * MOON_EDGE_FLOATS;
      if (r.iOff !== i) I.copyWithin(i0 + i, i0 + r.iOff, i0 + r.iOff + iN);
      if (r.eOff !== e) E.copyWithin(e0 + e, e0 + r.eOff, e0 + r.eOff + eN);
      r.iOff = i;
      r.eOff = e;
      i += iN;
      e += eN;
      grow(c, r);
    }
    this.index.mark(i0, i0 + i);
    this.index.zero(i0 + i, i0 + c.idx.len);
    this.edges.mark(e0, e0 + e);
    this.edges.zero(e0 + e, e0 + c.edge.len);
    c.idx.len = i;
    c.edge.len = e;
    c.idx.dead = c.edge.dead = 0;
  }

  private drop(c: MoonChunk): void {
    if (this.byKey.get(c.key) !== c) return;
    this.byKey.delete(c.key);
    this.chunks.splice(this.chunks.indexOf(c), 1);
    this.index.free(c.idx);
    this.edges.free(c.edge);
    c.pending.length = 0;
    this.stats.chunks = this.chunks.length;
  }

  /** Everything anew, relative to a new origin: chunks in key order, each with a quarter more room. */
  private repack(oxWM: number, oyWM: number): void {
    this.oxWM = oxWM;
    this.oyWM = oyWM;
    this.rebuild = false;
    this.stats.rebuilds++;
    const chunks = this.chunks;
    let m = 0;
    for (const c of chunks) {
      if (c.recs.size) chunks[m++] = c;
      else this.byKey.delete(c.key);
    }
    chunks.length = m;
    // Key order runs down each column of chunks, west to east: a view's chunks lie mostly together.
    chunks.sort((a, b) => a.key - b.key);
    let nV = 0, nI = 0, nE = 0;
    for (const c of chunks) {
      let i = 0, walls = 0;
      for (const r of c.recs) {
        const s = r.shape!;
        i += s.tri.length;
        walls += s.xy.length / 2;
      }
      nV += walls * MOON_VERT_FLOATS;
      // Rooms for now (alloc() below takes them, rounded to whole triangles).
      c.idx.cap = 3 * Math.ceil((i + Math.max(MIN_ROOM_IDX, i >> 2)) / 3);
      c.edge.cap = (walls + Math.max(MIN_ROOM_WALLS, walls >> 2)) * MOON_EDGE_FLOATS;
      nI += c.idx.cap;
      nE += c.edge.cap;
    }
    this.verts.reset(nV);
    this.index.reset(nI);
    this.edges.reset(nE);
    for (const c of chunks) {
      this.index.alloc(c.idx, c.idx.cap);
      this.edges.alloc(c.edge, c.edge.cap);
      c.pending.length = 0;
      c.queued = c.compact = false;
      c.x0 = c.y0 = Infinity;
      c.x1 = c.y1 = -Infinity;
      for (const r of c.recs) this.put(c, r);
    }
    this.todo.length = 0;
    this.deadVerts = 0;
    this.stats.chunks = chunks.length;
  }
}
