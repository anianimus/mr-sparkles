import type { CustomLayerInterface, CustomRenderMethodInput, Map as MlMap } from 'maplibre-gl';
import type { Theme } from '../theme';
import { CLAIM_S, drawWalker, faint, type Feeling, type GhostInk, mixPose, poseAt, type Pose, SLEEP_S, TAP_S, type Walker } from '../ui/ghost';
import { mercX, mercY } from './fog/geometry';
import { localMatrix, program, type Program } from './gl';

export interface PuckState {
  lon: number;
  lat: number;
  /** Where he goes, degrees clockwise from north, or null before he has moved. */
  heading: number | null;
  /** Walking, he floats ahead leaning forward; standing still, he looks around, then dozes off. */
  walking: boolean;
  /** Before a walk he waits for it and does not doze off (ADR 0040). */
  awake?: boolean;
}

/** His 64-unit box on the map is BOX CSS px; he and his light fit in LEFT..RIGHT × TOP..BOTTOM around his foot. */
const BOX = 58;
const K = BOX / 64;
const LEFT = -40, TOP = -60, RIGHT = 40, BOTTOM = 10;
/** He walks while he went at walking pace this recently (ms): a slow frame does not stop him. */
const WALKED_MS = 400;
/** A change of moment eases over this long (s). */
const MIX_S = 0.3;
const DEG = Math.PI / 180;
/**
 * Close up (ADR 0032) he grows to CLOSE× on a spring, in a canvas BIG× as wide and tall, which
 * holds his overshoot and the tram's wind and headlight.
 */
const CLOSE = 2.15;
const BIG = 2.4;
/** How high his top is over his foot, in his units: his head, or the tram's pantograph. */
const TOP_U = 44, TRAM_TOP_U = 66;

const VS = `#version 300 es
in vec2 a_corner;
uniform mat4 u_matrix;
uniform vec2 u_view;
uniform float u_box;
out vec2 v_uv;
void main() {
  // Upright on screen: a corner in CSS px from his foot, turned by the map's bearing.
  vec2 s = mix(vec2(${LEFT}.0, ${TOP}.0), vec2(${RIGHT}.0, ${BOTTOM}.0), a_corner) * u_box;
  v_uv = a_corner;
  gl_Position = u_matrix * vec4(u_view.x * s.x - u_view.y * s.y, u_view.y * s.x + u_view.x * s.y, 0.0, 1.0);
}`;

// His alpha fades the whole of him at once, so his outline never shows through his body.
const FS = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_tex;
uniform float u_alpha;
out vec4 o;
void main() { o = texture(u_tex, v_uv) * u_alpha; }`;

/**
 * You on the map, as Mr. Sparkles the ghost light (ADR 0018), facing the way he goes on screen. Each
 * frame he is drawn on a small canvas (ghost.ts) that goes to the GPU as a texture, drawn in the same
 * frame as the map (a DOM marker trails the map by a frame while the camera follows you, which reads
 * as jitter). Where you look shows in the fog's beam, not on him.
 */
export class PuckLayer implements CustomLayerInterface {
  readonly id = 'wl-puck';
  readonly type = 'custom' as const;
  readonly renderingMode = '2d' as const;
  private map: MlMap | null = null;
  private gl: WebGL2RenderingContext | null = null;
  private prog: Program | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private tex: WebGLTexture | null = null;
  private broken = false;
  private state: PuckState | null = null;
  private ink: GhostInk;
  /** Who walks: the ghost light or the character picked in the settings (ADR 0022). */
  walker: Walker = 'ghost';
  private calm = matchMedia('(prefers-reduced-motion: reduce)');
  private img = document.createElement('canvas');
  private facing = 1;
  private sway = 0;
  private lastT = 0;
  private walkedAt = -Infinity;
  private shownAt = -Infinity;
  private claimAt = -Infinity;
  private tapAt = -Infinity;
  /** Since when he rides (ms), or not. */
  private rideAt = -Infinity;
  /** A weak or lost signal: he fades and flickers. */
  faint = false;
  /** How big he is drawn, its spring's speed and where it goes (ADR 0032). */
  private scale = 1;
  private scaleV = 0;
  private scaleTo = 1;
  /** How much bigger than his usual box his canvas was drawn, and how solid he was. */
  private box = 1;
  private alpha = 1;
  /** How far he has faded for a weak signal, 0..1. */
  private fade = 0;
  /** The moment he is in, the pose he eases from since it began, and the pose drawn last. */
  private kind: Feeling | null = null;
  private from: Pose | null = null;
  private fromAt = 0;
  private last: Pose | null = null;

  constructor(theme: Theme) {
    this.ink = theme.puck;
  }

  set(s: PuckState | null): void {
    const now = performance.now();
    if (s?.walking) this.walkedAt = now;
    if (s && !this.state) this.shownAt = now;
    if (!s) {
      this.kind = null;
      this.scale = this.scaleTo = 1;
      this.scaleV = 0;
    }
    this.state = s;
  }

  /** A new street lit: he stretches up and glows, his eyes happy. */
  claim(): void {
    this.claimAt = performance.now();
  }

  /** You tapped him: he squashes and wobbles, dizzy. Nothing lights. */
  tap(): void {
    this.tapAt = performance.now();
  }

  /** Too fast to light anything: he rides a tram, his eyes wide. */
  riding(on: boolean): void {
    if (on === Number.isFinite(this.rideAt)) return;
    this.rideAt = on ? performance.now() : -Infinity;
  }

  /** He has something to say, or waits for a walk: he grows, close up, or back. */
  closeUp(on: boolean, scale = CLOSE): void {
    this.scaleTo = on ? scale : 1;
  }

  /** The screen point (CSS px) just over his head, where his bubble points; null off the map. */
  top(): { x: number; y: number } | null {
    const s = this.state;
    if (!s || !this.map) return null;
    const t = this.map.project([s.lon, s.lat]);
    return { x: t.x, y: t.y - (Number.isFinite(this.rideAt) ? TRAM_TOP_U : TOP_U) * K * this.scale };
  }

  /** Is this screen point (CSS px) on him, give or take a fingertip? */
  hit(p: { x: number; y: number }): boolean {
    const s = this.state;
    if (!s || !this.map) return false;
    const t = this.map.project([s.lon, s.lat]);
    const dx = (p.x - t.x) / this.scale, dy = (p.y - t.y) / this.scale;
    return Math.abs(dx) < 22 && dy > -52 && dy < 10;
  }

  /** Is he in a moment that needs every frame drawn (a new street, a tap, growing or shrinking)? */
  animating(now: number): boolean {
    if (this.calm.matches) return false;
    const growing = Math.abs(this.scaleTo - this.scale) > 0.003 || Math.abs(this.scaleV) > 0.01;
    return now - this.claimAt < CLAIM_S * 1000 || now - this.tapAt < TAP_S * 1000 || growing;
  }

  /** Dozing, as last drawn (ADR 0032). */
  get asleep(): boolean {
    return this.kind === 'sleep';
  }

  /** The latest of a tap or a new street, else riding, walking, standing still or asleep; and since when (ms). */
  private moment(now: number): [Feeling, number] {
    if (now - this.tapAt < TAP_S * 1000) return ['tap', this.tapAt];
    if (now - this.claimAt < CLAIM_S * 1000) return ['claim', this.claimAt];
    if (Number.isFinite(this.rideAt)) return ['ride', this.rideAt];
    if (now - this.walkedAt < WALKED_MS) return ['walk', this.walkedAt];
    const since = Math.max(this.walkedAt + WALKED_MS, this.shownAt, this.tapAt + TAP_S * 1000);
    return now - since > SLEEP_S * 1000 && !this.state?.awake ? ['sleep', since + SLEEP_S * 1000] : ['still', since];
  }

  /** Draws him on his canvas at `ratio` device px per CSS px. */
  private paint(s: PuckState, now: number, bearing: number, ratio: number): void {
    const dt = Math.min(0.1, Math.max(0, (now - this.lastT) / 1000));
    this.lastT = now;
    // He faces left or right, the way he goes on screen, and holds it while that is unclear.
    if (s.heading !== null) {
      const x = Math.sin((s.heading - bearing) * DEG);
      if (x > 0.25) this.facing = 1;
      else if (x < -0.25) this.facing = -1;
    }
    const [kind, since] = this.moment(now);
    const calm = this.calm.matches;
    let pose = poseAt(kind, (now - since) / 1000, now / 1000, calm, this.walker);
    if (kind !== this.kind) {
      this.from = this.kind ? this.last : null;
      this.fromAt = now;
      this.kind = kind;
    }
    if (this.from) pose = mixPose(this.from, pose, (now - this.fromAt) / 1000 / MIX_S);
    // A weak signal fades him in and out over a change of moment's time.
    this.fade = Math.max(0, Math.min(1, this.fade + ((this.faint ? dt : -dt) / MIX_S)));
    if (this.fade > 0) pose = mixPose(pose, faint(pose, now / 1000, calm), this.fade);
    this.last = pose;
    this.alpha = pose.alpha;
    this.sway += dt * pose.hemSpeed;
    // He grows close up on a spring that overshoots a little; with reduced motion, at once.
    if (calm) this.scale = this.scaleTo;
    else {
      const h = Math.min(dt, 0.05);
      this.scaleV = (this.scaleV + (this.scaleTo - this.scale) * 140 * h) * Math.exp(-14 * h);
      this.scale += this.scaleV * h;
    }
    if (calm || (Math.abs(this.scaleTo - this.scale) < 0.002 && Math.abs(this.scaleV) < 0.01)) {
      this.scale = this.scaleTo;
      this.scaleV = 0;
    }
    const box = (this.box = this.scale > 1 || this.scaleTo > 1 ? BIG : 1), k = K * this.scale;

    const img = this.img, w = Math.ceil((RIGHT - LEFT) * box * ratio), h = Math.ceil((BOTTOM - TOP) * box * ratio);
    if (img.width !== w || img.height !== h) {
      img.width = w;
      img.height = h;
    }
    const c = img.getContext('2d');
    if (!c) return;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, w, h);
    // His foot (32, 63) on you; facing left, his box is mirrored about it.
    c.setTransform(k * ratio * this.facing, 0, 0, k * ratio, (-LEFT * box - 32 * k * this.facing) * ratio, (-TOP * box - 63 * k) * ratio);
    drawWalker(c, this.walker, pose, calm ? 0 : Math.sin(this.sway), this.ink, calm ? 0 : now / 1000);
  }

  onAdd(map: MlMap): void {
    this.map = map;
    map.getCanvas().addEventListener('webglcontextlost', this.onLost);
  }

  onRemove(map: MlMap): void {
    map.getCanvas().removeEventListener('webglcontextlost', this.onLost);
    this.map = null;
    this.onLost();
  }

  private onLost = () => {
    this.gl = null;
    this.prog = null;
    this.vao = null;
    this.tex = null;
  };

  /** GL objects are made here: MapLibre resets its own GL state cache right after an offscreen pass. */
  prerender(gl: WebGL2RenderingContext): void {
    if (this.broken || gl.isContextLost()) return;
    if (this.gl !== gl || !this.prog) {
      try {
        this.prog = program(gl, VS, FS, ['a_corner']);
        const buf = gl.createBuffer();
        this.vao = gl.createVertexArray();
        gl.bindVertexArray(this.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
        gl.bindVertexArray(null);
        this.tex = null;
        this.gl = gl;
      } catch (e) {
        console.error('Mr. Sparkles: walker layer disabled', e);
        this.broken = true;
        return;
      }
    }
    const s = this.state, map = this.map;
    if (!s || !map) return;
    this.paint(s, performance.now(), map.getBearing(), map.getPixelRatio());
    this.tex ??= gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.img);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  }

  render(gl: WebGL2RenderingContext, opts: CustomRenderMethodInput): void {
    const s = this.state;
    const map = this.map;
    if (!s || !map || !this.prog || !this.tex || this.gl !== gl || gl.isContextLost()) return;
    const ws = 512 * 2 ** map.getZoom();
    // One unit = one CSS pixel, centred on you.
    const m = localMatrix(opts.modelViewProjectionMatrix, ws, mercX(s.lon), mercY(s.lat), ws);
    const b = map.getBearing() * DEG;
    const u = this.prog.u;
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.STENCIL_TEST);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.prog.p);
    gl.bindVertexArray(this.vao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.uniform1i(u.u_tex, 0);
    gl.uniformMatrix4fv(u.u_matrix, false, new Float32Array(m));
    gl.uniform2f(u.u_view, Math.cos(b), Math.sin(b));
    gl.uniform1f(u.u_box, this.box);
    gl.uniform1f(u.u_alpha, this.alpha);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
  }
}
