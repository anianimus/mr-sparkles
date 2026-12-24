/**
 * GLSL for the fog. Two passes:
 *
 * 1. Mask (offscreen, half resolution, MAX blending), one channel per kind of light:
 *    R = how lit each spot is: 1 on a lit street's centre line, falling to 0 at its corridor edge
 *        (house outlines peak at 0.8);
 *    G = the flash running along a street the moment it unlocks;
 *    B = your beam as if no wall stood in it, which lights the roofs in it (ADR 0026);
 *    A = your beam: the cone of sight ahead of you while you walk.
 *    A then goes dark behind every wall that faces you (shadows.ts): light stops at walls.
 *    A second mask of the same size holds what you have seen (seenTiles.ts), in R.
 * 2. Composite (on screen): fog with drifting mist everywhere the mask is dark, soft edges, a thin
 *    rim, the flash, and your flashlight: a beam that lights up the mist it passes through. Where you have seen, the fog thins and the mist turns
 *    to moonlight.
 *
 * Lit houses are drawn between the two, in their street's moon tint with windows switching on one
 * by one; after the composite, a thread in its moon tint along every lit street (THREAD_*), and
 * seen houses as moonlit roofs over the fog.
 */

/** Capsule around each lit segment: a quad, with the exact distance worked out per fragment. */
export const SEG_VS = `#version 300 es
in vec2 a_corner;
in vec4 i_ab;
in vec2 i_along;
in vec2 i_sweep;
in float i_kind;
uniform mat4 u_matrix;
uniform vec3 u_radius;
uniform float u_m2u;
uniform float u_minr;
out vec2 v_p;
flat out vec4 v_ab;
flat out vec2 v_along;
flat out vec2 v_sweep;
flat out float v_r;
flat out float v_kind;
void main() {
  vec2 a = i_ab.xy, b = i_ab.zw;
  float rm = i_kind < 0.5 ? u_radius.x : (i_kind < 1.5 ? u_radius.y : u_radius.z);
  float r = max(rm * u_m2u, u_minr * (i_kind > 1.5 ? 0.6 : 1.0));
  vec2 d = b - a;
  float len = length(d);
  vec2 dir = len > 1e-6 ? d / len : vec2(1.0, 0.0);
  vec2 nrm = vec2(-dir.y, dir.x);
  vec2 p = (a + b) * 0.5 + dir * a_corner.x * (len * 0.5 + r) + nrm * a_corner.y * r;
  v_p = p;
  v_ab = i_ab;
  v_along = i_along;
  v_sweep = i_sweep;
  v_r = r;
  v_kind = i_kind;
  gl_Position = u_matrix * vec4(p, 0.0, 1.0);
}`;

export const SEG_FS = `#version 300 es
precision highp float;
in vec2 v_p;
flat in vec4 v_ab;
flat in vec2 v_along;
flat in vec2 v_sweep;
flat in float v_r;
flat in float v_kind;
uniform float u_time;
uniform float u_speed;
out vec4 o;
void main() {
  vec2 a = v_ab.xy, ab = v_ab.zw - v_ab.xy;
  float l2 = dot(ab, ab);
  float t = l2 > 0.0 ? clamp(dot(v_p - a, ab) / l2, 0.0, 1.0) : 0.0;
  float f = 1.0 - length(v_p - (a + ab * t)) / v_r;
  if (f <= 0.0) discard;
  float age = u_time - v_sweep.y;
  // How far past this spot the unlock wave has run (m); the light fades in over a few metres.
  float reach = age * u_speed - abs(mix(v_along.x, v_along.y, t) - v_sweep.x);
  float lit = clamp(reach / 8.0 + 0.25, 0.0, 1.0);
  float flash = 0.0;
  if (v_kind < 1.5 && age < 6.0) {
    flash = exp(-max(reach, 0.0) / 14.0) * smoothstep(-10.0, 0.0, reach) * f * f;
  }
  o = vec4(f * (v_kind > 1.5 ? 0.8 : 1.0) * lit, flash, 0.0, 0.0);
}`;

/** House footprints into the mask (R), so a lit house shows through the fog. */
export const HOUSE_MASK_VS = `#version 300 es
in vec2 a_pos;
in vec2 a_frame;
in vec2 a_house;
uniform mat4 u_matrix;
flat out float v_on;
void main() {
  v_on = a_house.y;
  gl_Position = u_matrix * vec4(a_pos, 0.0, 1.0);
}`;

export const HOUSE_MASK_FS = `#version 300 es
precision highp float;
flat in float v_on;
uniform float u_time;
out vec4 o;
void main() {
  o = vec4(0.8 * clamp((u_time - v_on) / 0.6, 0.0, 1.0), 0.0, 0.0, 0.0);
}`;

/** Your cone of sight, into B and A. Drawn as one quad around your position. */
export const LAMP_VS = `#version 300 es
in vec2 a_corner;
uniform mat4 u_matrix;
uniform vec2 u_pos;
uniform float u_extent;
out vec2 v_d;
void main() {
  v_d = a_corner * u_extent;
  gl_Position = u_matrix * vec4(u_pos + v_d, 0.0, 1.0);
}`;

export const LAMP_FS = `#version 300 es
precision highp float;
in vec2 v_d;
uniform float u_m2u;
uniform float u_coneLen;
uniform float u_coneCos;
uniform float u_coneInnerCos;
uniform vec2 u_dir;
uniform float u_cone;
uniform float u_on;
out vec4 o;
void main() {
  float d = length(v_d) / u_m2u;
  float c = d > 0.01 ? dot(v_d / (d * u_m2u), u_dir) : 1.0;
  // The beam: crisp sides and full strength to 70% of its reach, then a short fade.
  float side = smoothstep(u_coneCos, u_coneInnerCos, c);
  float reach = 1.0 - smoothstep(u_coneLen * 0.7, u_coneLen, d);
  // It starts a few steps ahead of you, so it reads as light thrown forward, not a blob on you.
  float ahead = mix(0.25, 1.0, smoothstep(1.5, 16.0, d));
  float cone = side * reach * ahead * u_cone;
  o = vec4(0.0, 0.0, cone, cone) * u_on;
}`;

/** How wide the rim of a roof whose wall faces the beam is, CSS px. */
export const RIM_PX = 5;

/**
 * The beam on a roof, for lit and seen houses (ADR 0026): `roofLight(share)` is a soft share of the
 * cone the walls do not stop (B), and a bright rim where the ground just outside the roof gets the
 * beam (A) and the roof does not: the wall there faces you. Needs u_mask (the fog's mask), u_vp
 * (the drawing buffer's size), u_beam and u_rimPx (the rim's width, device px).
 */
export const ROOF_LIGHT = `
uniform sampler2D u_mask;
uniform vec2 u_vp;
uniform vec3 u_beam;
uniform float u_rimPx;
vec3 roofLight(float share) {
  vec2 uv = gl_FragCoord.xy / u_vp;
  vec4 m = textureLod(u_mask, uv, 0.0);
  if (m.b <= 0.0) return vec3(0.0);
  float front = 0.0;
  for (int k = 0; k < 12; k++) {
    float t = float(k) * 0.5235988;
    front = max(front, textureLod(u_mask, uv + vec2(cos(t), sin(t)) * u_rimPx / u_vp, 0.0).a);
  }
  return u_beam * m.b * (share + 0.8 * smoothstep(0.1, 0.6, front - m.a));
}`;

/** Lit houses on screen: dusk fill in their moon tint, windows coming on one by one, fading to a glow when tiny. */
export const HOUSE_VS = `#version 300 es
in vec2 a_pos;
in vec2 a_frame;
in vec2 a_house;
uniform mat4 u_matrix;
out vec2 v_frame;
flat out vec2 v_house;
void main() {
  v_frame = a_frame;
  v_house = a_house;
  gl_Position = u_matrix * vec4(a_pos, 0.0, 1.0);
}`;

export const HOUSE_FS = `#version 300 es
precision highp float;
in vec2 v_frame;
flat in vec2 v_house;
uniform float u_time;
uniform float u_mpp;
uniform vec3 u_fills[4];
uniform vec3 u_windows[4];
${ROOF_LIGHT}
out vec4 o;
float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
void main() {
  float on = clamp((u_time - v_house.y) / 0.6, 0.0, 1.0);
  if (on <= 0.0) discard;
  vec2 cellSize = vec2(3.2, 3.6);
  vec2 cell = floor(v_frame / cellSize);
  vec2 q = abs(fract(v_frame / cellSize) - 0.5) * cellSize;
  float h = hash(cell + v_house.x);
  // About half the windows are lit; each switches on a moment after the house does.
  float tOn = v_house.y + 0.25 + fract(h * 7.31) * 1.8;
  float share = mix(0.42, 0.8, fract(v_house.x * 0.6180339));
  float lit = step(share, h) * smoothstep(tOn, tOn + 0.2, u_time);
  float aa = u_mpp;
  vec2 halfSize = vec2(0.7, 0.5);
  vec2 edge = 1.0 - smoothstep(halfSize - aa * 0.5, halfSize + aa * 0.5, q);
  float win = edge.x * edge.y * lit;
  // Sub-pixel windows shimmer; below ~2.5 px they blend into an even glow.
  float detail = 1.0 - smoothstep(0.35, 1.0, u_mpp);
  float glow = mix(0.085 * smoothstep(0.0, 2.0, u_time - v_house.y), win, detail);
  // Its moon tint: floor(seed) % 4, as hueOf works it out from the same seed.
  int hue = int(mod(floor(v_house.x), 4.0));
  vec3 wc = mix(u_windows[hue], vec3(1.0), 0.4 * fract(h * 13.7));
  // Neighbouring houses differ a little in tone, so a terrace reads as houses, not one slab.
  vec3 fill = u_fills[hue] * (0.82 + 0.36 * fract(v_house.x * 0.7548776));
  // The composite adds the yards' 0.12 on top, as on the ground around them.
  vec3 c = fill + wc * glow * 0.9 + roofLight(0.3);
  float a = 0.94 * on;
  o = vec4(c * a, a);
}`;

/** Fullscreen triangle with the world position (local units) of each pixel, for anchored mist. */
export const COMP_VS = `#version 300 es
in vec2 a_corner;
uniform mat4 u_inv;
uniform float u_ndcZ;
out vec2 v_uv;
out vec2 v_world;
void main() {
  v_uv = a_corner * 0.5 + 0.5;
  vec4 w = u_inv * vec4(a_corner, u_ndcZ, 1.0);
  v_world = w.xy / w.w;
  gl_Position = vec4(a_corner, 0.0, 1.0);
}`;

export const COMP_FS = `#version 300 es
precision highp float;
in vec2 v_uv;
in vec2 v_world;
uniform sampler2D u_mask;
uniform sampler2D u_noise;
uniform sampler2D u_seen;
uniform float u_seenClear;
uniform float u_seenTint;
uniform vec3 u_moon;
uniform float u_time;
uniform float u_noiseScale;
uniform float u_mistAmt;
uniform float u_opacity;
uniform vec3 u_fog;
uniform vec3 u_mist;
uniform vec3 u_rim;
uniform vec3 u_lamp;
uniform vec3 u_beam;
uniform vec3 u_flash;
out vec4 o;
void main() {
  vec4 m = texture(u_mask, v_uv);
  vec2 w = v_world * u_noiseScale;
  float n1 = texture(u_noise, w + vec2(u_time * 0.004, u_time * 0.0017)).r;
  float n2 = texture(u_noise, w * 2.3 + vec2(-u_time * 0.006, u_time * 0.0028)).r;
  float n = mix(0.5, n1 * 0.7 + n2 * 0.3, u_mistAmt);

  // The corridor's edge wanders a little with the mist, so it reads as fog thinning, not a cut-out.
  float r = m.r + (n - 0.5) * 0.14;
  float lit = smoothstep(0.05, 0.42, r);
  float beam = m.a;
  // What you have seen stays thinned, in moonlight; its edge drifts with the mist too.
  float sv = texture(u_seen, v_uv).r;
  float seen = clamp(sv + (n - 0.5) * 0.16 * sv, 0.0, 1.0);
  float clear = max(lit, max(beam * 0.95, seen * u_seenClear));
  float a = u_opacity * (1.0 - clear);
  // Night fog: near black, with slow faint drifts of mist, which catch the moon where you have seen.
  vec3 mist = mix(u_mist, u_moon * 0.32, seen * 0.6);
  vec3 fog = mix(u_fog, mist, smoothstep(0.3, 0.85, n) * 0.75 * u_mistAmt);
  vec3 c = fog * a;
  c += u_moon * seen * u_seenTint * (0.75 + 0.5 * n) * (1.0 - lit);

  // A thin glow where the fog thins, a faint wash along lit streets, and your flashlight: a beam
  // with a milky middle that catches the mist ahead, and a thin bright border where it ends, so it
  // stands out from the seen city.
  float rim = smoothstep(0.02, 0.16, r) * (1.0 - smoothstep(0.16, 0.38, r));
  c += u_rim * rim * 0.05;
  c += u_lamp * m.r * 0.03;
  c += u_beam * beam * (0.15 + 0.08 * n + 0.2 * beam * beam);
  c += u_beam * smoothstep(0.2, 0.5, beam) * (1.0 - smoothstep(0.5, 0.8, beam)) * 0.12;

  // The cone's width over ground the walls shade, faintly, so the beam reads as wide as it is.
  c += u_beam * max(m.b - m.a, 0.0) * 0.12;

  c += u_flash * m.g * 0.9;
  o = vec4(c, a);
}`;

/**
 * The thread along a lit street, on screen over the fog: a wide faint glow and a narrow one in the
 * street's moon tint, and a fine pale core. It follows the unlock wave. House outlines are skipped.
 */
export const THREAD_VS = `#version 300 es
in vec2 a_corner;
in vec4 i_ab;
in vec2 i_along;
in vec2 i_sweep;
in float i_kind;
in float i_hue;
uniform mat4 u_matrix;
uniform float u_m2u;
uniform float u_px;
out vec2 v_p;
flat out vec4 v_ab;
flat out vec2 v_along;
flat out vec2 v_sweep;
flat out float v_hue;
void main() {
  vec2 a = i_ab.xy, b = i_ab.zw;
  float r = max(4.9 * u_m2u, 3.5 * u_px);
  vec2 d = b - a;
  float len = length(d);
  vec2 dir = len > 1e-6 ? d / len : vec2(1.0, 0.0);
  vec2 nrm = vec2(-dir.y, dir.x);
  vec2 p = (a + b) * 0.5 + dir * a_corner.x * (len * 0.5 + r) + nrm * a_corner.y * r;
  v_p = p;
  v_ab = i_ab;
  v_along = i_along;
  v_sweep = i_sweep;
  v_hue = i_hue;
  gl_Position = i_kind > 1.5 ? vec4(2.0, 2.0, 2.0, 1.0) : u_matrix * vec4(p, 0.0, 1.0);
}`;

export const THREAD_FS = `#version 300 es
precision highp float;
in vec2 v_p;
flat in vec4 v_ab;
flat in vec2 v_along;
flat in vec2 v_sweep;
flat in float v_hue;
uniform float u_time;
uniform float u_speed;
uniform float u_m2u;
uniform float u_px;
uniform vec3 u_glow[4];
uniform vec3 u_core[4];
out vec4 o;
void main() {
  vec2 a = v_ab.xy, ab = v_ab.zw - v_ab.xy;
  float l2 = dot(ab, ab);
  float t = l2 > 0.0 ? clamp(dot(v_p - a, ab) / l2, 0.0, 1.0) : 0.0;
  float d = length(v_p - (a + ab * t));
  float reach = (u_time - v_sweep.y) * u_speed - abs(mix(v_along.x, v_along.y, t) - v_sweep.x);
  float lit = clamp(reach / 8.0 + 0.25, 0.0, 1.0);
  int h = int(v_hue + 0.5);
  float wide = max(4.9 * u_m2u, 3.5 * u_px), narrow = max(1.95 * u_m2u, 1.6 * u_px);
  float coreR = max(0.56 * u_m2u, 0.6 * u_px), aa = 0.6 * u_px;
  float glow = 0.1 * (1.0 - smoothstep(0.0, wide, d)) + 0.16 * (1.0 - smoothstep(0.0, narrow, d));
  float core = (1.0 - smoothstep(coreR - aa, coreR + aa, d)) * 0.95;
  if (glow + core <= 0.0) discard;
  o = vec4(u_glow[h] * glow * (1.0 - core) + u_core[h] * core, core) * lit;
}`;
