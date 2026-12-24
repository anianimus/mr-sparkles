import earcut from 'earcut';
import { EARTH_CIRCUMFERENCE_M as C } from '../gl';
import { mercX, mercY } from './geometry';
import { ROOF_LIGHT } from './shaders';

/**
 * The outline and the shaders of a house you have seen: a dim blue roof with a moonlit outline,
 * fading in, whose walls glow where they face your light. Positions on the GPU are the fog's
 * local units: WM (mercator metres, y south) minus the fog's origin, so float32 stays exact.
 */

/** Seconds a newly seen house takes to fade in (ease-out). */
export const MOON_FADE_S = 0.9;
/** Floats per roof vertex: x, y (local units), seed, time on (s). */
export const MOON_VERT_FLOATS = 4;
/** Floats per wall: the corner before, the wall's two ends, the corner after (local units), seed, time on. */
export const MOON_EDGE_FLOATS = 10;
/** Corners closer than this (WM units, ≈ 6 mm) are one corner: no zero-length walls. */
const SAME_CORNER = 0.01;
/** How far outward of a wall the light is read, CSS px: just past the wall, clear of its shadow. */
export const LOOK_PX = 2;
/** A lit wall's outline is this much wider (CSS px), and throws a warm halo this wide onto the street. */
export const GLOW_EXTRA_PX = 0.9;
export const HALO_PX = 3;

/** A house outline ready to draw, in WM (float64). */
export interface MoonShape {
  /** Corners of the outer ring, then of each hole, without the closing corner. */
  xy: Float64Array;
  /**
   * Where each ring starts in `xy` (in corners), then the total. Rings are ordered so the building
   * lies on the (-dy, dx) side of every wall a→b (outer ring: positive ringArea2, holes negative):
   * (dy, -dx) points out of it, into the street or the courtyard.
   */
  rings: Uint32Array;
  /** Roof triangles (earcut), as corner indices. */
  tri: Uint32Array;
}

/**
 * Twice the signed area of a ring of flat x, y pairs, in its own units; positive when the ring
 * turns from +x towards +y (in WM, y south: clockwise on the map). Taken about the first corner
 * for precision.
 */
export function ringArea2(xy: ArrayLike<number>, from = 0, to = xy.length): number {
  const x0 = xy[from], y0 = xy[from + 1];
  let s = 0;
  for (let i = from + 2; i + 3 < to; i += 2) {
    s += (xy[i] - x0) * (xy[i + 3] - y0) - (xy[i + 2] - x0) * (xy[i + 1] - y0);
  }
  return s;
}

/** A lon/lat ring as WM corners, without the closing corner or repeated corners. */
function ringWM(flat: ArrayLike<number>): number[] {
  const out: number[] = [];
  for (let i = 0; i + 1 < flat.length; i += 2) {
    const x = mercX(flat[i]) * C, y = mercY(flat[i + 1]) * C;
    const m = out.length;
    if (m >= 2 && Math.abs(x - out[m - 2]) < SAME_CORNER && Math.abs(y - out[m - 1]) < SAME_CORNER) continue;
    out.push(x, y);
  }
  while (out.length >= 4 && Math.abs(out[out.length - 2] - out[0]) < SAME_CORNER && Math.abs(out[out.length - 1] - out[1]) < SAME_CORNER) {
    out.length -= 2;
  }
  return out;
}

function reverseRing(r: number[]): void {
  for (let i = 0, j = r.length - 2; i < j; i += 2, j -= 2) {
    const x = r[i], y = r[i + 1];
    r[i] = r[j];
    r[i + 1] = r[j + 1];
    r[j] = x;
    r[j + 1] = y;
  }
}

/** A house (closed lon/lat rings) as a MoonShape, or null when it has no area. */
export function moonShape(house: { coords: ArrayLike<number>; holes?: ArrayLike<number>[] }): MoonShape | null {
  const xy = ringWM(house.coords);
  if (xy.length < 6) return null;
  if (ringArea2(xy) < 0) reverseRing(xy);
  const rings = [0], holes: number[] = [];
  for (const h of house.holes ?? []) {
    const r = ringWM(h);
    if (r.length < 6) continue;
    if (ringArea2(r) > 0) reverseRing(r);
    holes.push(xy.length / 2);
    rings.push(xy.length / 2);
    for (const v of r) xy.push(v);
  }
  rings.push(xy.length / 2);
  // Triangulate near zero, where float64 has digits to spare.
  const x0 = xy[0], y0 = xy[1];
  const tri = earcut(xy.map((v, i) => (i & 1 ? v - y0 : v - x0)), holes.length ? holes : undefined, 2);
  if (!tri.length) return null;
  return { xy: Float64Array.from(xy), rings: Uint32Array.from(rings), tri: Uint32Array.from(tri) };
}

/**
 * Roof vertices (MOON_VERT_FLOATS each) and triangles of a shape, relative to the origin (oxWM,
 * oyWM); indices start at `base`. Written from `verts[vAt]` and `index[iAt]`, which must hold
 * the shape.
 */
export function packFill(
  s: MoonShape, oxWM: number, oyWM: number, seed: number, tOn: number,
  verts: Float32Array, index: Uint32Array, base: number, vAt = 0, iAt = 0,
): void {
  const n = s.xy.length / 2;
  for (let i = 0, o = vAt; i < n; i++, o += MOON_VERT_FLOATS) {
    verts[o] = s.xy[2 * i] - oxWM;
    verts[o + 1] = s.xy[2 * i + 1] - oyWM;
    verts[o + 2] = seed;
    verts[o + 3] = tOn;
  }
  for (let k = 0; k < s.tri.length; k++) index[iAt + k] = base + s.tri[k];
}

/**
 * The walls of a shape as outline instances (MOON_EDGE_FLOATS each), relative to the origin:
 * p (corner before a), a, b (the wall), n (corner after b), seed, time on. Written from
 * `out[at]`; returns how many (one per corner).
 */
export function packEdges(
  s: MoonShape, oxWM: number, oyWM: number, seed: number, tOn: number, out: Float32Array, at = 0,
): number {
  const xy = s.xy;
  let o = at;
  for (let r = 0; r + 1 < s.rings.length; r++) {
    const first = s.rings[r], n = s.rings[r + 1] - first;
    for (let k = 0; k < n; k++) {
      // The corner before a, a, b, the corner after b: wrapping within the ring.
      for (let j = n - 1; j <= n + 2; j++) {
        const c = first + ((k + j) % n);
        out[o++] = xy[2 * c] - oxWM;
        out[o++] = xy[2 * c + 1] - oyWM;
      }
      out[o++] = seed;
      out[o++] = tOn;
    }
  }
  return (o - at) / MOON_EDGE_FLOATS;
}

/** Outline width, CSS px: 0.6 at z15 to 1.6 at z18, as the prototype's line layer. */
export function moonEdgePx(zoom: number): number {
  return 0.6 + Math.min(1, Math.max(0, (zoom - 15) / 3));
}

/** How far a house has faded in, 0..1, at page time `now` (ease-out over MOON_FADE_S). */
export function moonFade(tOn: number, now: number): number {
  const t = Math.min(1, Math.max(0, (now - tOn) / MOON_FADE_S));
  return 1 - (1 - t) * (1 - t);
}

const FADE_GLSL = MOON_FADE_S.toFixed(3);

export const MOON_FILL_VS = `#version 300 es
in vec2 a_pos;
in vec2 a_house;
uniform mat4 u_matrix;
flat out vec2 v_house;
void main() {
  v_house = a_house;
  gl_Position = u_matrix * vec4(a_pos, 0.0, 1.0);
}`;

export const MOON_FILL_FS = `#version 300 es
precision highp float;
flat in vec2 v_house;
uniform float u_time;
uniform vec3 u_fill;
uniform float u_alpha;
${ROOF_LIGHT}
out vec4 o;
void main() {
  float t = clamp((u_time - v_house.y) / ${FADE_GLSL}, 0.0, 1.0);
  float a = u_alpha * (1.0 - (1.0 - t) * (1.0 - t));
  if (a <= 0.0) discard;
  // Neighbouring houses differ a little in tone, so a terrace reads as houses, not one slab.
  // The beam on the roof: 0.3 as on lit roofs, and the yards' 0.12 this roof covers (ADR 0026).
  vec3 c = u_fill * (0.84 + 0.32 * fract(v_house.x * 0.7548776)) + roofLight(0.42);
  o = vec4(c * a, a);
}`;

/**
 * One quad per wall, mitred at the corners so neighbouring walls meet without overlap (no
 * doubled alpha at corners); very sharp corners end square instead of spiking. Sizes in device px.
 */
export const MOON_EDGE_VS = `#version 300 es
in vec2 a_corner;
in vec4 i_pa;
in vec4 i_bn;
in vec2 i_house;
uniform mat4 u_matrix;
uniform float u_pxUnits;
uniform float u_inner;
uniform float u_outer;
uniform float u_lookPx;
out float v_across;
out vec4 v_look;
flat out vec2 v_house;
vec2 outward(vec2 d) {
  return vec2(d.y, -d.x) / max(length(d), 1e-6);
}
void main() {
  vec2 p = i_pa.xy, a = i_pa.zw, b = i_bn.xy, n = i_bn.zw;
  // No wall: a removed house's walls are zeroed until its chunk is compacted (and the space
  // between chunks is zero too). Collapse the quad off screen: nothing to rasterize.
  if (a == b) {
    v_across = 0.0;
    v_look = vec4(0.0);
    v_house = vec2(0.0);
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vec2 dir = normalize(b - a);
  // Rings are ordered so this points out of the house (see MoonShape.rings).
  vec2 nrm = vec2(dir.y, -dir.x);
  bool atB = a_corner.x > 0.5;
  vec2 c = atB ? b : a;
  vec2 sum = nrm + (atB ? outward(n - b) : outward(a - p));
  float sl = length(sum);
  float k = sl > 1e-3 ? dot(sum, nrm) / sl : 0.0;
  // Out of the house the quad also holds the halo; into the roof only the line.
  float s = a_corner.y * (a_corner.y > 0.0 ? u_outer : u_inner);
  vec2 off = k > 0.3 ? sum * (s / (k * sl)) : nrm * s + dir * (atB ? abs(s) : -abs(s));
  vec2 pos = c + off * u_pxUnits;
  v_across = s;
  v_house = i_house;
  // Where this wall reads your light: a little outward of it.
  v_look = u_matrix * vec4(pos + nrm * (u_lookPx * u_pxUnits), 0.0, 1.0);
  gl_Position = u_matrix * vec4(pos, 0.0, 1.0);
}`;

export const MOON_EDGE_FS = `#version 300 es
precision highp float;
in float v_across;
in vec4 v_look;
flat in vec2 v_house;
uniform sampler2D u_mask;
uniform float u_useMask;
uniform float u_time;
uniform float u_width;
uniform float u_glowWidth;
uniform float u_halo;
uniform vec3 u_edge;
uniform float u_edgeAlpha;
uniform vec3 u_facade;
out vec4 o;
void main() {
  // Your beam (A) just outside the wall: lit in front of a wall that faces you, dark behind a
  // back wall, which sits in its own house's shadow.
  vec4 m = textureLod(u_mask, v_look.xy / v_look.w * 0.5 + 0.5, 0.0);
  float g = smoothstep(0.03, 0.7, m.a) * u_useMask;
  float t = clamp((u_time - v_house.y) / ${FADE_GLSL}, 0.0, 1.0);
  float fade = 1.0 - (1.0 - t) * (1.0 - t);
  // A line thinner than a pixel is drawn a pixel wide and fainter, so it doesn't shimmer.
  float w = mix(u_width, u_glowWidth, g);
  float wd = max(w, 1.0);
  float line = clamp(wd * 0.5 + 0.5 - abs(v_across), 0.0, 1.0) * (w / wd) * mix(u_edgeAlpha, 1.0, g);
  // A lit wall throws a little warm light onto the street in front of it.
  float halo = g * 0.3 * smoothstep(-0.75, 0.75, v_across) * (1.0 - smoothstep(0.0, u_halo, v_across));
  vec3 c = mix(u_edge, u_facade, g * 0.85) * line + u_facade * halo * (1.0 - line);
  float a = (line + halo * (1.0 - line)) * fade;
  if (a <= 0.0) discard;
  o = vec4(c * fade, a);
}`;
