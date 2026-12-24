import { describe, expect, it } from 'vitest';
import { SEEN_TILE } from '../../core/seen';
import { EARTH_CIRCUMFERENCE_M as C } from '../gl';
import { changedNeighbours, composeTileTexture, pickEvictions, SEEN_TEX, SEEN_TILE_VS, SEEN_TILE_WM, tileBorder, tileQuad, tileRange } from './seenTiles';

const N = SEEN_TILE, W = SEEN_TEX;

/** A tile whose texel (i, j) holds f(i, j). */
const tile = (f: (i: number, j: number) => number) => {
  const d = new Uint8Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) d[j * N + i] = f(i, j);
  return d;
};

/** Bilinear lookup with CLAMP_TO_EDGE, as the GPU does at mip level 0. */
function sample(tex: Uint8Array, size: number, u: number, v: number): number {
  const x = u * size - 0.5, y = v * size - 0.5;
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const at = (i: number, j: number) =>
    tex[Math.min(size - 1, Math.max(0, j)) * size + Math.min(size - 1, Math.max(0, i))];
  const top = at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx;
  const bot = at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx;
  return top * (1 - fy) + bot * fy;
}

/** The tile vertex shader's texture coordinate for a spot s (0..1) across the tile. */
const uvOf = (s: number) => (1 + N * s) / W;

describe('seen tiles', () => {
  it('places a tile in local units, sharing exact edges with its neighbours', () => {
    const ox = 0.5583 * C, oy = 0.3352 * C;
    const x = 73_100, y = 43_920;
    const a = tileQuad(x, y, ox, oy);
    expect(a[0]).toBeCloseTo(x * SEEN_TILE_WM - ox, 2);
    expect(a[3] - a[1]).toBeCloseTo(SEEN_TILE_WM, 2);
    const east = tileQuad(x + 1, y, ox, oy), south = tileQuad(x, y + 1, ox, oy);
    expect(east[0]).toBe(a[2]);
    expect(south[1]).toBe(a[3]);
  });

  it('lists the tiles under a view, clamped to the world', () => {
    const t = SEEN_TILE_WM;
    expect([...tileRange([10.5 * t, 3.2 * t, 12.1 * t, 3.9 * t])]).toEqual([10, 3, 12, 3]);
    expect([...tileRange([-5 * t, -1, 1e12, 0.5 * t])]).toEqual([0, 0, 2 ** 17 - 1, 0]);
  });

  it('borders a texture with its neighbours’ edge texels, or 0 where there is none', () => {
    const self = tile((i, j) => (i + j) % 200);
    const n = tile((i) => i % 97), e = tile((_, j) => 100 + (j % 50)), se = tile(() => 77);
    const nb = [null, n, null, null, self, e, null, null, se];
    const out = composeTileTexture(new Uint8Array(W * W), nb);
    expect(out[(5 + 1) * W + 9 + 1]).toBe(self[5 * N + 9]);
    // North border: the northern tile's last row; east border: the eastern tile's first column.
    for (const i of [0, 17, 255]) expect(out[1 + i]).toBe(n[(N - 1) * N + i]);
    for (const j of [0, 40, 255]) expect(out[(j + 1) * W + W - 1]).toBe(e[j * N]);
    // No western or southern tile: nothing seen there.
    for (const j of [0, 128, 255]) expect(out[(j + 1) * W]).toBe(0);
    expect(out[(W - 1) * W + 5]).toBe(0);
    // Corners from the diagonal neighbours.
    expect(out[W * W - 1]).toBe(77);
    expect(out[0]).toBe(0);
  });

  it('samples each texel at its own WM centre and runs on smoothly across a seam', () => {
    // A ramp running east across two tiles, so the right answer is known everywhere.
    const ramp = (gi: number) => Math.min(255, gi * 0.45);
    const a = tile((i) => ramp(i)), b = tile((i) => ramp(N + i));
    const ta = composeTileTexture(new Uint8Array(W * W), [null, null, null, null, a, b, null, null, null]);
    const tb = composeTileTexture(new Uint8Array(W * W), [null, null, null, a, b, null, null, null, null]);
    const v = uvOf(0.5);
    for (const i of [0, 100, 255]) expect(sample(ta, W, uvOf((i + 0.5) / N), v)).toBeCloseTo(a[128 * N + i], 6);
    // Both sides of the seam agree, and match the ramp there (between texel 255 of a and 0 of b).
    const left = sample(ta, W, uvOf(1), v), right = sample(tb, W, uvOf(0), v);
    expect(left).toBeCloseTo(right, 6);
    expect(left).toBeCloseTo((a[128 * N + 255] + b[128 * N]) / 2, 6);
    // And the shader uses the same mapping.
    expect(SEEN_TILE_VS).toContain(`(1.0 + ${N}.0 * a_corner) / ${W}.0`);
  });

  it('tells which neighbours copy a changed edge texel', () => {
    const before = tile(() => 0), after = tile(() => 0);
    const pb = tileBorder(before, new Uint8Array(4 * N));
    const border = () => tileBorder(after, new Uint8Array(4 * N));
    after[100 * N + 100] = 255;
    expect(changedNeighbours(pb, border())).toBe(0);
    after[0 * N + 50] = 9; // north row
    expect(changedNeighbours(pb, border())).toBe(1 << 1);
    after[0] = 9; // north-west corner: north, west and north-west neighbours
    expect(changedNeighbours(pb, border())).toBe((1 << 0) | (1 << 1) | (1 << 3));
    const c2 = tile(() => 0);
    c2[N * N - 1] = 1; // south-east corner
    expect(changedNeighbours(pb, tileBorder(c2, new Uint8Array(4 * N)))).toBe((1 << 5) | (1 << 7) | (1 << 8));
  });

  it('frees idle textures, then the least recently drawn over budget, never this frame’s', () => {
    const now = 100_000;
    expect(pickEvictions([now, now - 70_000, now - 10, now - 5], now, 10, 60_000)).toEqual([1]);
    expect(pickEvictions([now - 3, now, now - 9, now - 1], now, 2, 60_000).sort()).toEqual([0, 2]);
    expect(pickEvictions([now, now, now], now, 1, 60_000)).toEqual([]);
  });
});

// ---- Houses ----
