import { SEEN_TILE, SEEN_Z } from '../../core/seen';
import { EARTH_CIRCUMFERENCE_M, program, type Program } from '../gl';

/**
 * What you have seen, on the GPU: the seen memory (one R8 texture per z17 tile), drawn
 * world-anchored into the fog's half-resolution `seenMask` (R = seen 0..1), which the composite
 * reads to thin the fog. Positions on the GPU are the fog's local units: WM (mercator metres,
 * y south) minus the fog's origin, so float32 stays exact.
 */

const C = EARTH_CIRCUMFERENCE_M;

/** Texture side of a seen tile: its texels plus a one-texel border copied from its neighbours. */
export const SEEN_TEX = SEEN_TILE + 2;
/** Side of a seen tile, WM units. */
export const SEEN_TILE_WM = C / 2 ** SEEN_Z;
const TILES = 2 ** SEEN_Z;
/** Textures kept on the GPU (≈ 89 KB each with mipmaps, so ≈ 14 MB) before the least used go. */
export const MAX_GPU_TILES = 160;
/** A texture not drawn for this long is freed (its tile's data stays with the caller). */
const IDLE_MS = 60_000;
const SWEEP_MS = 2_000;
/** Uploads per frame; the rest wait for the next frames (draw() says so). */
const MAX_UPLOADS = 24;
/** Neighbour slots are (dy + 1) * 3 + (dx + 1); 4 is the tile itself. */
const ALL_NEIGHBOURS = 0b111_101_111;

/** A number for tile (x, y), to find neighbours without building key strings. */
export const tileId = (x: number, y: number): number => x * TILES + y;

/** WM edge of tile column / row i, minus an origin: one formula, so neighbours share it exactly. */
const tileEdge = (i: number, o: number): number => i * SEEN_TILE_WM - o;

/**
 * Quad of tile (x, y) in local units (WM minus the origin oxWM, oyWM): west, north, east, south.
 * Float32, as the GPU gets it; a tile's east edge is bit for bit its neighbour's west edge.
 */
export function tileQuad(x: number, y: number, oxWM: number, oyWM: number, out = new Float32Array(4)): Float32Array {
  out[0] = tileEdge(x, oxWM);
  out[1] = tileEdge(y, oyWM);
  out[2] = tileEdge(x + 1, oxWM);
  out[3] = tileEdge(y + 1, oyWM);
  return out;
}

/** Tiles under a WM box [west, north, east, south]: inclusive columns and rows, within the world. */
export function tileRange(view: ArrayLike<number>, out = new Int32Array(4)): Int32Array {
  for (let k = 0; k < 4; k++) out[k] = Math.min(TILES - 1, Math.max(0, Math.floor(view[k] / SEEN_TILE_WM)));
  return out;
}

/**
 * The texture of one tile: its texels inside a one-texel border holding its neighbours' edge
 * texels (0 where there is no neighbour: nothing seen there). Linear filtering then runs across a
 * tile edge exactly as inside a tile, so seams don't show. `nb` holds the tiles' data by slot
 * (dy + 1) * 3 + (dx + 1); slot 4 is the tile itself.
 */
export function composeTileTexture(out: Uint8Array, nb: ArrayLike<Uint8Array | null | undefined>): Uint8Array {
  const N = SEEN_TILE, W = SEEN_TEX, L = N - 1;
  const self = nb[4]!;
  for (let j = 0; j < N; j++) {
    const s = j * N, d = (j + 1) * W + 1;
    for (let i = 0; i < N; i++) out[d + i] = self[s + i];
  }
  const n = nb[1], s = nb[7], w = nb[3], e = nb[5];
  for (let i = 0; i < N; i++) {
    out[1 + i] = n ? n[L * N + i] : 0;
    out[(W - 1) * W + 1 + i] = s ? s[i] : 0;
    out[(i + 1) * W] = w ? w[i * N + L] : 0;
    out[(i + 1) * W + W - 1] = e ? e[i * N] : 0;
  }
  const nw = nb[0], ne = nb[2], sw = nb[6], se = nb[8];
  out[0] = nw ? nw[L * N + L] : 0;
  out[W - 1] = ne ? ne[L * N] : 0;
  out[(W - 1) * W] = sw ? sw[L] : 0;
  out[W * W - 1] = se ? se[0] : 0;
  return out;
}

/** The outer texels of a tile, as 4 strips of SEEN_TILE: north row, south row, west column, east column. */
export function tileBorder(data: Uint8Array, out: Uint8Array): Uint8Array {
  const N = SEEN_TILE, L = N - 1;
  for (let i = 0; i < N; i++) {
    out[i] = data[i];
    out[N + i] = data[L * N + i];
    out[2 * N + i] = data[i * N];
    out[3 * N + i] = data[i * N + L];
  }
  return out;
}

/** Neighbours (bits by slot) whose border copies a texel that differs between two tileBorder()s. */
export function changedNeighbours(prev: Uint8Array, next: Uint8Array): number {
  const N = SEEN_TILE, L = N - 1;
  let bits = 0;
  // Strip k of the border feeds the neighbour in `slot`: north row → north, and so on.
  const slots = [1, 7, 3, 5];
  for (let k = 0; k < 4; k++) {
    for (let i = k * N; i < (k + 1) * N; i++) {
      if (prev[i] !== next[i]) {
        bits |= 1 << slots[k];
        break;
      }
    }
  }
  // Corner texels also feed the diagonal neighbours.
  if (prev[0] !== next[0]) bits |= 1 << 0;
  if (prev[L] !== next[L]) bits |= 1 << 2;
  if (prev[N] !== next[N]) bits |= 1 << 6;
  if (prev[N + L] !== next[N + L]) bits |= 1 << 8;
  return bits;
}

/**
 * Which textures to free, as indices into `usedAt` (when each was last drawn): those idle for
 * `idleMs`, then the least recently drawn until at most `budget` remain. Textures drawn at `now`
 * (this frame) always stay.
 */
export function pickEvictions(usedAt: ArrayLike<number>, now: number, budget: number, idleMs: number): number[] {
  const out: number[] = [], kept: number[] = [];
  for (let i = 0; i < usedAt.length; i++) {
    if (usedAt[i] !== now && now - usedAt[i] > idleMs) out.push(i);
    else kept.push(i);
  }
  if (kept.length > budget) {
    const old = kept.filter((i) => usedAt[i] !== now).sort((a, b) => usedAt[a] - usedAt[b]);
    for (let k = 0; k < Math.min(old.length, kept.length - budget); k++) out.push(old[k]);
  }
  return out;
}

export const SEEN_TILE_VS = `#version 300 es
in vec2 a_corner;
uniform mat4 u_matrix;
uniform vec4 u_rect;
out vec2 v_uv;
void main() {
  // Pick the corner rather than mix(): neighbouring tiles then share their edges to the last bit,
  // so no pixel along a seam is missed or drawn twice.
  vec2 p = vec2(a_corner.x < 0.5 ? u_rect.x : u_rect.z, a_corner.y < 0.5 ? u_rect.y : u_rect.w);
  // The tile's texels sit inside a one-texel border: each texel's centre lands on its WM centre.
  v_uv = (1.0 + ${SEEN_TILE}.0 * a_corner) / ${SEEN_TEX}.0;
  gl_Position = u_matrix * vec4(p, 0.0, 1.0);
}`;

export const SEEN_TILE_FS = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_tex;
out vec4 o;
void main() {
  o = vec4(texture(u_tex, v_uv).r, 0.0, 0.0, 0.0);
}`;

interface TileTex {
  key: string;
  x: number;
  y: number;
  /** The caller's data (not copied): uploads read it as it is then. */
  data: Uint8Array;
  version: number;
  /** tileBorder() as of the last set(), to tell which neighbours need their border refreshed. */
  border: Uint8Array;
  tex: WebGLTexture | null;
  /** The texture is out of date: the tile or a neighbour's edge changed. */
  stale: boolean;
  /** performance.now() of the last frame it was drawn. */
  usedAt: number;
}

/**
 * The seen memory as textures, drawn into the bound render target as R = seen 0..1.
 *
 * Seams: every texture carries a one-texel border with its neighbours' edge texels (refreshed
 * when a neighbour's edge changes), and quads of neighbouring tiles share exact float32 edges, so
 * filtering runs on across a tile edge as inside a tile: exactly at mip levels 0 and 1, nearly
 * from level 2 on (258 is not a power of two), where a texel is about a pixel and less.
 *
 * Memory: textures are made for tiles in view only; one not drawn for a minute is freed, and past
 * MAX_GPU_TILES the least recently drawn go first. The tiles' data stays with the caller.
 */
export class SeenTextures {
  private byKey = new Map<string, TileTex>();
  private byId = new Map<number, TileTex>();
  private gl: WebGL2RenderingContext | null = null;
  private prog: Program | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private broken = false;
  private textures = 0;
  private lastSweep = 0;
  private uploading = false;
  private staging = new Uint8Array(SEEN_TEX * SEEN_TEX);
  private scratchBorder = new Uint8Array(4 * SEEN_TILE);
  private nb: (Uint8Array | null)[] = new Array(9).fill(null);
  private range = new Int32Array(4);
  private quad = new Float32Array(4);
  /** Per frame: tiles drawn and uploaded; and how many tiles / textures there are. */
  readonly stats = { drawn: 0, uploads: 0, tiles: 0, textures: 0 };

  /** A new or changed tile (by version, or a new data array); the texture follows on the next draw. */
  set(tile: { key: string; x: number; y: number; data: Uint8Array; version: number }): void {
    let e = this.byKey.get(tile.key);
    if (e && e.version === tile.version && e.data === tile.data) return;
    if (!e) {
      e = {
        key: tile.key, x: tile.x, y: tile.y, data: tile.data, version: tile.version,
        border: new Uint8Array(4 * SEEN_TILE), tex: null, stale: true, usedAt: -Infinity,
      };
      this.byKey.set(e.key, e);
      this.byId.set(tileId(e.x, e.y), e);
      this.stats.tiles = this.byKey.size;
    } else {
      e.data = tile.data;
      e.version = tile.version;
      e.stale = true;
    }
    // A new tile starts from an all-zero border: what its neighbours' borders held for it.
    const b = tileBorder(tile.data, this.scratchBorder);
    this.markNeighbours(e, changedNeighbours(e.border, b));
    e.border.set(b);
  }

  /** Forget a tile, texture and all. */
  drop(key: string): void {
    const e = this.byKey.get(key);
    if (!e) return;
    this.freeTexture(e);
    this.byKey.delete(key);
    this.byId.delete(tileId(e.x, e.y));
    this.markNeighbours(e, ALL_NEIGHBOURS);
    this.stats.tiles = this.byKey.size;
  }

  clear(): void {
    for (const e of this.byKey.values()) this.freeTexture(e);
    this.byKey.clear();
    this.byId.clear();
    this.stats.tiles = 0;
  }

  /** GL objects. Safe to call again: after release() (a lost context) it builds them anew. */
  init(gl: WebGL2RenderingContext): void {
    if (this.gl === gl && this.prog) return;
    this.release();
    this.prog = program(gl, SEEN_TILE_VS, SEEN_TILE_FS, ['a_corner']);
    const quad = gl.createBuffer();
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    this.gl = gl;
  }

  /** Forget every GL object without deleting it (the context is gone); tiles upload again later. */
  release(): void {
    this.gl = null;
    this.prog = null;
    this.vao = null;
    for (const e of this.byKey.values()) {
      e.tex = null;
      e.stale = true;
    }
    this.textures = this.stats.textures = 0;
  }

  /**
   * Draw every tile in view into the bound render target (R = seen, GBA = 0), world-anchored.
   * Leaves blending as it is (tiles don't overlap; MAX works too); disables face culling, uses
   * texture unit 0 (left active, with nothing bound) and unbinds its VAO.
   *
   * - `matrix`: local units → clip (FogLayer frame().matrix);
   * - `ox, oy`: the fog origin in MapLibre mercator 0..1 (frame().o.ox / .oy);
   * - `view`: the view in WM [west, north, east, south].
   *
   * Returns true when some tiles in view still wait for their upload: draw again soon.
   */
  draw(gl: WebGL2RenderingContext, matrix: Float32Array, ox: number, oy: number, view: ArrayLike<number>): boolean {
    this.stats.drawn = this.stats.uploads = 0;
    if (!this.byId.size || !this.ensure(gl)) return false;
    const u = this.prog!.u;
    const oxWM = ox * C, oyWM = oy * C;
    const r = tileRange(view, this.range);
    const now = performance.now();
    // Windings vary (and the map flips y): nothing may be culled.
    gl.disable(gl.CULL_FACE);
    gl.useProgram(this.prog!.p);
    gl.bindVertexArray(this.vao);
    gl.uniformMatrix4fv(u.u_matrix, false, matrix);
    gl.uniform1i(u.u_tex, 0);
    gl.activeTexture(gl.TEXTURE0);
    let pending = false;
    if ((r[2] - r[0] + 1) * (r[3] - r[1] + 1) <= this.byId.size) {
      for (let ty = r[1]; ty <= r[3]; ty++) {
        for (let tx = r[0]; tx <= r[2]; tx++) {
          const e = this.byId.get(tileId(tx, ty));
          if (e && !this.drawTile(gl, e, oxWM, oyWM, now)) pending = true;
        }
      }
    } else {
      for (const e of this.byId.values()) {
        if (e.x < r[0] || e.x > r[2] || e.y < r[1] || e.y > r[3]) continue;
        if (!this.drawTile(gl, e, oxWM, oyWM, now)) pending = true;
      }
    }
    if (this.uploading) {
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      this.uploading = false;
    }
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindVertexArray(null);
    if (now - this.lastSweep > (this.textures > MAX_GPU_TILES ? 250 : SWEEP_MS)) this.sweep(gl, now);
    return pending;
  }

  /** Upload if needed (within this frame's budget) and draw. False when it had to wait. */
  private drawTile(gl: WebGL2RenderingContext, e: TileTex, oxWM: number, oyWM: number, now: number): boolean {
    let done = true;
    if (e.stale || !e.tex) {
      if (this.stats.uploads < MAX_UPLOADS) this.upload(gl, e);
      else done = false;
    }
    if (!e.tex) return done;
    gl.bindTexture(gl.TEXTURE_2D, e.tex);
    gl.uniform4fv(this.prog!.u.u_rect, tileQuad(e.x, e.y, oxWM, oyWM, this.quad));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    e.usedAt = now;
    this.stats.drawn++;
    return done;
  }

  private upload(gl: WebGL2RenderingContext, e: TileTex): void {
    if (!this.uploading) {
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      this.uploading = true;
    }
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) this.nb[(dy + 1) * 3 + dx + 1] = this.byId.get(tileId(e.x + dx, e.y + dy))?.data ?? null;
    }
    composeTileTexture(this.staging, this.nb);
    if (!e.tex) {
      e.tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, e.tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, SEEN_TEX, SEEN_TEX, 0, gl.RED, gl.UNSIGNED_BYTE, this.staging);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      this.textures++;
    } else {
      gl.bindTexture(gl.TEXTURE_2D, e.tex);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SEEN_TEX, SEEN_TEX, gl.RED, gl.UNSIGNED_BYTE, this.staging);
    }
    gl.generateMipmap(gl.TEXTURE_2D);
    e.stale = false;
    this.stats.uploads++;
    this.stats.textures = this.textures;
  }

  private sweep(gl: WebGL2RenderingContext, now: number): void {
    this.lastSweep = now;
    const live: TileTex[] = [];
    for (const e of this.byId.values()) if (e.tex) live.push(e);
    for (const i of pickEvictions(live.map((e) => e.usedAt), now, MAX_GPU_TILES, IDLE_MS)) {
      gl.deleteTexture(live[i].tex);
      live[i].tex = null;
      live[i].stale = true;
      this.textures--;
    }
    this.stats.textures = this.textures;
  }

  private freeTexture(e: TileTex): void {
    if (!e.tex) return;
    if (this.gl && !this.gl.isContextLost()) this.gl.deleteTexture(e.tex);
    e.tex = null;
    this.textures--;
    this.stats.textures = this.textures;
  }

  private markNeighbours(e: TileTex, bits: number): void {
    if (!bits) return;
    for (let slot = 0; slot < 9; slot++) {
      if (slot === 4 || !(bits & (1 << slot))) continue;
      const n = this.byId.get(tileId(e.x + (slot % 3) - 1, e.y + Math.floor(slot / 3) - 1));
      if (n) n.stale = true;
    }
  }

  private ensure(gl: WebGL2RenderingContext): boolean {
    if (this.broken || gl.isContextLost()) return false;
    if (this.gl === gl && this.prog) return true;
    try {
      this.init(gl);
      return true;
    } catch (err) {
      console.error('Mr. Sparkles: seen memory disabled', err);
      this.broken = true;
      return false;
    }
  }
}
