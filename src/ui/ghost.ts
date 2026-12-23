/**
 * Mr. Sparkles as a ghost light (ADR 0018): a dome of moonlight whose hem ends in three soft flames,
 * seen from the side, facing right, in a 64 × 64 box with his foot at (32, 63). His body and his
 * light say how he feels (he leans, stretches, glows, sinks, wobbles), and his eyes, small mouth and
 * blush say the rest. The walker layer draws him on a canvas (puckLayer.ts); the start screen in
 * index.html repeats his walking pose as static markup.
 *
 * The walker may pick another character for him (ADR 0022, ADR 0033): a moon moth or a little star.
 * They share his moments and faces, each with his own body, face position and size, light and
 * shadow (WALKERS).
 *
 * When he has something to say (a mood: riding, a weak signal, standing a while), the camera comes
 * close, he grows and a bubble over him says it (ADR 0032); riding, he sits in a tram.
 */

/** His colours: body, eyes and mouth, blush, and his light. */
export interface GhostInk {
  body: string;
  eye: string;
  rose: string;
  moon: string;
}

export type Feeling = 'walk' | 'claim' | 'still' | 'sleep' | 'tap' | 'ride';

export type Walker = 'ghost' | 'moth' | 'star';

/** One mark of his face: a path filled in `fill`, or stroked in his eye colour `line` units wide. */
export interface Mark {
  d: string;
  fill?: 'eye' | 'rose';
  line?: number;
}

/** His body and light at a moment; the hem's sway comes from the layer, which keeps its phase. */
export interface Pose {
  dx: number;
  dy: number;
  /** Degrees, his top forward, about (32, 52). */
  rot: number;
  /** Scale about his foot. */
  sx: number;
  sy: number;
  /** How bright his light is, 0..about 1.6. */
  glow: number;
  /** His body toward white, 0..1. */
  bright: number;
  /** How far and how fast the hem sways (units, rad/s). */
  hemAmp: number;
  hemSpeed: number;
  /** How solid he is, 0..1: a weak signal fades him. */
  alpha: number;
  /** How much of the tram around him shows, 0..1. */
  tram: number;
  face: Mark[];
}

/** How long a new street and a tap show (s); standing still, he dozes off after SLEEP_S. */
export const CLAIM_S = 1.9;
export const TAP_S = 1.4;
export const SLEEP_S = 9;

/** What he has to say (ADR 0032). */
export type Mood = 'ride' | 'weak' | 'lost' | 'ready' | 'still' | 'sleep';

/** His words for each mood: the first line leads. */
export const SAY: Record<Mood, string> = {
  ride: 'Whoa, too fast!\nI light streets only on foot.',
  weak: 'I can hardly see you.\nWeak GPS, so streets wait.',
  lost: 'Where did you go?\nLooking for GPS…',
  ready: 'Ready?\nStreets light up as you walk.',
  still: 'Taking a break?\nStreets light up again when you walk.',
  sleep: 'Zzz…\nTake a step to wake me.',
};

/**
 * His mood, the most pressing first: riding, a weak or lost signal, then standing still (`Stand`;
 * before the walk's first step he is ready, later he takes a break). `asleep` is what he shows, so
 * a tap that wakes him also ends his "Zzz". Null: nothing to say, walk on.
 */
export function moodOf(riding: boolean, signal: 'weak' | 'lost' | null, standing: boolean, walked: boolean, asleep: boolean): Mood | null {
  if (riding) return 'ride';
  if (signal) return signal;
  if (!standing) return null;
  if (asleep) return 'sleep';
  return walked ? 'still' : 'ready';
}

const EX = [34.4, 39.8], EY = 36, RX = 1.55, RY = 2.15;
const f = (n: number) => +n.toFixed(2);
const sm = (x: number) => {
  x = Math.max(0, Math.min(1, x));
  return x * x * (3 - 2 * x);
};

const dot = (x: number, y: number, rx: number, ry: number): Mark => {
  ry = Math.max(0.18, ry);
  return { d: `M${f(x - rx)} ${f(y)}a${f(rx)} ${f(ry)} 0 1 0 ${f(2 * rx)} 0a${f(rx)} ${f(ry)} 0 1 0 ${f(-2 * rx)} 0Z`, fill: 'eye' };
};
const line = (d: string, w = 1.25): Mark => ({ d, line: w });
const happy = (x: number, y: number) => line(`M${f(x - 1.8)} ${f(y + 1)}Q${f(x)} ${f(y - 2.1)} ${f(x + 1.8)} ${f(y + 1)}`);
const shut = (x: number, y: number) => line(`M${f(x - 1.8)} ${f(y)}Q${f(x)} ${f(y + 1.7)} ${f(x + 1.8)} ${f(y)}`);
const gt = (x: number, y: number) => line(`M${f(x - 1.2)} ${f(y - 1.5)}L${f(x + 1)} ${f(y)}L${f(x - 1.2)} ${f(y + 1.5)}`);
const lt = (x: number, y: number) => line(`M${f(x + 1.2)} ${f(y - 1.5)}L${f(x - 1)} ${f(y)}L${f(x + 1.2)} ${f(y + 1.5)}`);

/** Blinks now and then: 1 open, 0.12 shut. */
const blink = (now: number) => (now % 3.3 < 0.13 ? 0.12 : 1);
/** Standing still: he looks back over his shoulder, then ahead, every 4.4 s. */
function look(t: number): number {
  t %= 4.4;
  if (t < 1) return 0;
  if (t < 1.3) return -1.4 * sm((t - 1) / 0.3);
  if (t < 1.9) return -1.4;
  if (t < 2.3) return -1.4 + 2.4 * sm((t - 1.9) / 0.4);
  if (t < 3.2) return 1;
  return 1 - sm((t - 3.2) / 0.3);
}

function faceAt(kind: Feeling, dx: number, dy: number, bl: number, now: number, calm: boolean): Mark[] {
  const a = EX[0] + dx, b = EX[1] + dx, y = EY + dy, mx = (a + b) / 2, my = y + 4.3;
  const dots = (rx: number, ry: number) => [dot(a, y, rx, ry * bl), dot(b, y, rx, ry * bl)];
  const blush: Mark[] = [
    { ...dot(a - 1.8, y + 3.2, 1.5, 0.85), fill: 'rose' },
    { ...dot(b + 2.2, y + 3.2, 1.2, 0.85), fill: 'rose' },
  ];
  const smile = line(`M${f(mx - 1.1)} ${f(my)}Q${f(mx)} ${f(my + 1.1)} ${f(mx + 1.1)} ${f(my)}`, 0.9);
  switch (kind) {
    case 'claim':
      return [happy(a, y), happy(b, y), ...blush, { d: `M${f(mx - 1.6)} ${f(my - 0.7)}Q${f(mx)} ${f(my + 3.4)} ${f(mx + 1.6)} ${f(my - 0.7)}Z`, fill: 'eye' }];
    case 'still':
      return [...dots(RX, RY), line(`M${f(mx - 0.8)} ${f(my)}H${f(mx + 0.8)}`, 0.9)];
    case 'sleep':
      return [shut(a, y), shut(b, y), dot(mx, my + 0.5, 0.6, 0.55 + (calm ? 0 : 0.3 * Math.sin(now * 1.1)))];
    case 'tap':
      return [gt(a, y), lt(b, y), line(`M${f(mx - 1.5)} ${f(my + 0.4)}Q${f(mx - 0.75)} ${f(my - 0.5)} ${f(mx)} ${f(my + 0.4)}Q${f(mx + 0.75)} ${f(my + 1.3)} ${f(mx + 1.5)} ${f(my + 0.4)}`, 0.9)];
    case 'ride':
      // Whoa: wide eyes, a round mouth, flushed.
      return [...dots(1.85, 2.6), ...blush, dot(mx, my + 0.5, 1.15, 1.55)];
    default:
      return [...dots(RX, RY), smile];
  }
}

/**
 * How he looks `t` s into a moment (`now`: s on any clock, for his float and blinks). With `calm`
 * (reduced motion) his face still changes, but he does not float, lean, wobble or look around.
 */
export function poseAt(kind: Feeling, t: number, now: number, calm: boolean, who: Walker = 'ghost'): Pose {
  const float = (amp = 1.6, speed = 2.4) => (calm ? 0 : Math.sin(now * speed) * amp);
  const [ox, oy] = WALKERS[who].eyes;
  const face = (k: Feeling, dx: number, dy: number, bl: number, n: number, c: boolean) => faceAt(k, dx + ox, dy + oy, bl, n, c);
  const p: Pose = { dx: 0, dy: float(), rot: 0, sx: 1, sy: 1, glow: 0.6, bright: 0, hemAmp: 1.6, hemSpeed: 6, alpha: 1, tram: 0, face: [] };
  const bl = blink(now);
  if (kind === 'walk') {
    p.rot = calm ? 0 : 7;
    p.hemAmp = 2.4;
    p.hemSpeed = 9;
    p.face = face('walk', 0.3, 0, bl, now, calm);
  } else if (kind === 'ride') {
    // In the tram: he leans back in the wind and bumps along with it.
    p.dy = calm ? 0 : Math.sin(now * 19) * 0.45 + Math.sin(now * 7.3) * 0.35;
    p.rot = calm ? 0 : -6;
    p.glow = 0.95;
    p.hemAmp = 3.2;
    p.hemSpeed = 15;
    p.tram = 1;
    p.face = face('ride', 0.3, -0.4, bl, now, calm);
  } else if (kind === 'claim') {
    // He stretches up and glows brighter, then settles back over the rest of the moment.
    const k = t < 0.35 ? sm(t / 0.35) : 1 - sm((t - 0.35) / (CLAIM_S - 0.35));
    p.rot = calm ? 0 : 7 * (1 - k);
    p.sy = 1 + 0.17 * k;
    p.sx = 1 - 0.07 * k;
    p.dy -= 4 * k;
    p.glow = 0.6 + 0.95 * k;
    p.bright = k;
    p.hemAmp = 2.4 + 1.6 * k;
    p.hemSpeed = 9;
    p.face = face('claim', 0.3, -0.4 * k, bl, now, calm);
  } else if (kind === 'still') {
    p.sy = 1 + (calm ? 0 : 0.025 * Math.sin(now * 2));
    p.hemAmp = 0.8;
    p.hemSpeed = 2.5;
    const u = t % 4.4;
    p.face = face('still', calm ? 0 : look(t), 0, Math.abs(u - 0.5) < 0.07 || Math.abs(u - 3.9) < 0.07 ? 0.12 : 1, now, calm);
  } else if (kind === 'sleep') {
    // He sinks, spreads a little and dims.
    p.dy = float(0.5, 1) + 4;
    p.sy = 0.9;
    p.sx = 1.05;
    p.glow = 0.2;
    p.hemAmp = 0.4;
    p.hemSpeed = 1.2;
    p.face = face('sleep', 0, 0.8, 1, now, calm);
  } else {
    // A tap: he squashes and wobbles, dizzy.
    const k = calm ? 0 : Math.exp(-t * 3.2), q = Math.exp(-t * 7);
    p.rot = 16 * Math.sin(t * 13) * k;
    p.sy = 1 - 0.14 * q;
    p.sx = 1 + 0.08 * q;
    p.glow = 0.6 + 0.3 * k;
    p.face = face('tap', 0, 0, 1, now, calm);
  }
  return p;
}

/** His body, with the hem's three flames swayed `s` units back. */
export function hemPath(s: number): string {
  return `M20 34A12 12 0 0 1 44 34L44 45Q44 51 ${f(39 + s * 0.3)} 55Q36 51 33 51Q31 55 ${f(28 + s * 0.6)} 57Q26 51 24 51Q21 54 ${f(18 + s)} 58Q20 51 20 45Z`;
}

/** The little star's outline: five points 19 units from (33, 42.5), its sides curved in through 8.5. */
const STAR = 'M35.27 23.64Q38.78 36.27 51.64 38.83Q40.71 46.08 42.25 59.1Q31.98 50.94 20.07 56.42Q24.66 44.14 15.76 34.51Q28.86 35.07 35.27 23.64Z';

/** Halfway from pose a to pose b by k, his face from b: a change of moment never jolts him. */
export function mixPose(a: Pose, b: Pose, k: number): Pose {
  if (k >= 1) return b;
  const m = (x: number, y: number) => x + (y - x) * k;
  return {
    ...b, dx: m(a.dx, b.dx), dy: m(a.dy, b.dy), rot: m(a.rot, b.rot), sx: m(a.sx, b.sx), sy: m(a.sy, b.sy), glow: m(a.glow, b.glow),
    bright: m(a.bright, b.bright), hemAmp: m(a.hemAmp, b.hemAmp), alpha: m(a.alpha, b.alpha), tram: m(a.tram, b.tram),
  };
}

/** With a weak or lost signal he fades to about half and flickers, his light low (ADR 0032). */
export function faint(p: Pose, now: number, calm: boolean): Pose {
  return { ...p, alpha: calm ? 0.55 : 0.55 + 0.14 * Math.sin(now * 5) + 0.07 * Math.sin(now * 17), glow: p.glow * 0.4 };
}

/** Mixes a #rrggbb colour toward white by k. */
const toWhite = (hex: string, k: number) => {
  const n = parseInt(hex.slice(1), 16), c = (v: number) => Math.round(v + (255 - v) * k);
  return `rgb(${c(n >> 16)},${c((n >> 8) & 255)},${c(n & 255)})`;
};

const DEG = Math.PI / 180;

/** One walker: his name, where his face sits from the ghost's and how big, how he floats and leans, his light, and his body. */
interface WalkerShape {
  name: string;
  eyes: [number, number];
  /** His face's size against the ghost's, about the middle of his eyes; 1 if unset. */
  face?: number;
  /** How much of the float and the lean he takes, 0..1. */
  lift: number;
  lean: number;
  /** The middle of his light, and how wide his shadow is. */
  light: [number, number];
  shadow: number;
  /** Draws his body in `body`; `s` is how far his hem, wings or tail sway now. */
  body(c: CanvasRenderingContext2D, s: number, body: string, ink: GhostInk): void;
}

const fillStroke = (c: CanvasRenderingContext2D, d: string, w: number) => {
  const p = new Path2D(d);
  c.fill(p);
  c.lineWidth = w;
  c.stroke(p);
};

export const WALKERS: Record<Walker, WalkerShape> = {
  ghost: {
    name: 'Ghost light',
    eyes: [0, 0],
    lift: 1,
    lean: 1,
    light: [32, 42],
    shadow: 9,
    body(c, s) {
      fillStroke(c, hemPath(s), 2.6);
    },
  },
  // A moth made of moonlight: a big round body that hovers, two wings of light that flutter, two
  // feathered feelers. Few, large shapes, so he and his face read at his size on the map.
  moth: {
    name: 'Moon moth',
    eyes: [1.4, 5.6],
    face: 1.3,
    lift: 1,
    lean: 1,
    light: [33, 43],
    shadow: 12,
    body(c, s) {
      for (const [d, a, w] of [['M28 47C17 46 8 52 11 57C14 61 24 57 29 51Z', 0.4, 1.6], ['M28 39C22 17 4 15 5 29C6 40 18 44 28 44Z', 0.55, 1.8]] as const) {
        c.save();
        c.translate(28, 44);
        c.rotate(-s * 2.4 * DEG);
        c.translate(-28, -44);
        c.globalAlpha = a;
        c.fill(new Path2D(d));
        c.globalAlpha = 1;
        c.lineWidth = w;
        c.stroke(new Path2D(d));
        c.restore();
      }
      // Each feeler a stem and a soft leaf, swaying with the wings.
      const k = s * 0.35;
      c.lineWidth = 1.6;
      c.stroke(new Path2D(`M38 31.5Q39 25.5 ${f(41.5 + k)} 22M43.5 34.5Q47 30 ${f(50.5 + k)} 28`));
      c.fill(new Path2D(`M${f(39.5 + k)} 25.5Q${f(38.5 + k)} 18 ${f(44 + k)} 15Q${f(46.5 + k)} 21.5 ${f(41 + k)} 24Z` +
        `M${f(48 + k)} 29.5Q${f(51 + k)} 22.5 ${f(57 + k)} 23Q${f(55.5 + k)} 29.5 ${f(49.5 + k)} 30Z`));
      c.fill(new Path2D('M20 44.5a14 15 0 1 0 28 0a14 15 0 1 0 -28 0'));
    },
  },
  // A little star: a puffy star of moonlight with rounded tips, his face in the middle, and a soft
  // comet glow behind him that fades out and sways where the ghost's hem sways.
  star: {
    name: 'Little star',
    eyes: [-1.6, 6],
    face: 1.35,
    lift: 1,
    lean: 1,
    light: [33, 42],
    shadow: 11,
    body(c, s, body, ink) {
      const tail = c.createLinearGradient(24, 0, -2, 0);
      tail.addColorStop(0, ink.moon + 'b0');
      tail.addColorStop(1, ink.moon + '00');
      c.fillStyle = tail;
      c.fill(new Path2D(`M24 36C14 35 ${f(4 + s)} 38 ${f(-2 + s * 1.4)} 42.5C${f(4 + s)} 46 14 49 24 48Z`));
      c.fillStyle = body;
      fillStroke(c, STAR, 5);
    },
  },
};

/** The tram's roof and body in two of the moon tints (theme.fog.hues). */
const TRAM_ROOF = '#d6d0ff', TRAM_BODY = '#b2bcfa';

/**
 * The tram he rides (ADR 0032), around his box, `t` of it showing and `bump` units down: wind
 * behind him, a pantograph that sparks on its wire, roof and window posts, a lower panel with a
 * rose stripe that hides his hem, a headlight and wheels. `now` (s) moves the wind, the spark and
 * the wheels; 0 holds them still.
 */
function drawTram(c: CanvasRenderingContext2D, t: number, bump: number, now: number, ink: GhostInk): void {
  const fill = (d: string, color: string | CanvasGradient) => {
    c.fillStyle = color;
    c.fill(new Path2D(d));
  };
  c.save();
  c.lineCap = c.lineJoin = 'round';
  c.strokeStyle = TRAM_ROOF;
  c.lineWidth = 1.4;
  for (let i = 0; i < 4; i++) {
    const u = (now * 3.2 + i * 0.37) % 1, x = 2 - 12 * u, y = [21, 31, 42, 53][i] + bump;
    c.globalAlpha = t * 0.55 * (1 - u);
    c.beginPath();
    c.moveTo(x - 6, y);
    c.lineTo(x, y);
    c.stroke();
  }
  // The wire fades out at both ends, inside his canvas.
  const wire = c.createLinearGradient(-14, 0, 78, 0);
  wire.addColorStop(0, TRAM_ROOF + '00');
  wire.addColorStop(0.2, TRAM_ROOF + '73');
  wire.addColorStop(0.8, TRAM_ROOF + '73');
  wire.addColorStop(1, TRAM_ROOF + '00');
  c.globalAlpha = t;
  c.strokeStyle = wire;
  c.lineWidth = 0.8;
  c.beginPath();
  c.moveTo(-14, -1.2);
  c.lineTo(78, -1.2);
  c.stroke();
  c.translate(0, bump);
  c.globalAlpha = t * 0.55;
  c.fillStyle = '#05050f';
  c.beginPath();
  c.ellipse(32, 67.5, 30, 1.8, 0, 0, 2 * Math.PI);
  c.fill();
  c.globalAlpha = t;
  c.strokeStyle = TRAM_ROOF;
  c.lineWidth = 1.5;
  c.stroke(new Path2D('M29 13L36 6.5L31 0M26.5 -0.4H36.5'));
  // The spark where the pantograph meets the wire.
  const k = now ? 0.6 + 0.4 * Math.abs(Math.sin(now * 23) * Math.sin(now * 5.1)) : 0.6, s = 2.6 * k;
  const spark = c.createRadialGradient(31.5, -1, 0, 31.5, -1, 7);
  spark.addColorStop(0, `rgba(255,255,255,${f(0.95 * k)})`);
  spark.addColorStop(1, ink.moon + '00');
  c.fillStyle = spark;
  c.fillRect(24, -8, 15, 14);
  fill(`M31.5 ${f(-1 - s)}L32.2 -1.7L${f(31.5 + s)} -1L32.2 -0.3L31.5 ${f(-1 + s)}L30.8 -0.3L${f(31.5 - s)} -1L30.8 -1.7Z`, '#fff');
  fill('M4.6 12.5H59.4A2.6 2.6 0 0 1 59.4 18H4.6A2.6 2.6 0 0 1 4.6 12.5Z', TRAM_ROOF);
  fill('M4 17.5h4.5v31H4ZM56 17.5h4.5v31H56Z', TRAM_BODY);
  fill('M5 48H59Q62.5 48 62.5 51.5V58Q62.5 61.5 59 61.5H5Q1.5 61.5 1.5 58V51.5Q1.5 48 5 48Z', TRAM_BODY);
  fill('M1.5 51.5h61v2.2h-61Z', ink.rose);
  c.globalAlpha = t * 0.35;
  fill('M9 55.5h7v4.5H9ZM46 55.5h7v4.5H46Z', ink.eye);
  // The headlight and its light ahead.
  const beam = c.createLinearGradient(62, 0, 78, 0);
  beam.addColorStop(0, 'rgba(255,255,255,0.55)');
  beam.addColorStop(1, 'rgba(255,255,255,0)');
  c.globalAlpha = t;
  fill('M62 57L78 53.5V63L62 59.5Z', beam);
  fill('M59.3 58.3a1.7 1.7 0 1 0 3.4 0a1.7 1.7 0 1 0 -3.4 0', '#fff');
  c.fillStyle = ink.eye;
  c.strokeStyle = TRAM_BODY;
  c.lineWidth = 1.6;
  for (const x of [15, 49]) {
    const a = now * 14, ax = Math.cos(a) * 2.4, ay = Math.sin(a) * 2.4;
    c.beginPath();
    c.arc(x, 62.5, 4, 0, 2 * Math.PI);
    c.fill();
    c.stroke();
    c.beginPath();
    c.moveTo(x + ax, 62.5 + ay);
    c.lineTo(x - ax, 62.5 - ay);
    c.stroke();
  }
  c.restore();
}

/** Draws the marks of a face, on a canvas whose transform maps his 64-unit box. */
export function drawFace(c: CanvasRenderingContext2D, face: Mark[], ink: GhostInk): void {
  c.lineJoin = c.lineCap = 'round';
  for (const m of face) {
    const path = new Path2D(m.d);
    if (m.fill) {
      c.fillStyle = m.fill === 'rose' ? ink.rose : ink.eye;
      c.globalAlpha = m.fill === 'rose' ? 0.85 : 1;
      c.fill(path);
      c.globalAlpha = 1;
    }
    if (m.line) {
      c.strokeStyle = ink.eye;
      c.lineWidth = m.line;
      c.stroke(path);
    }
  }
}

/**
 * Draws a walker on a canvas whose transform maps his 64-unit box, his light behind him, his
 * shadow under him, and his tram while he rides. `sway` is where his hem, wings or tail are,
 * −1..1; `now` (s) moves the tram's wind, spark and wheels. His `alpha` is for the caller to apply
 * to the whole drawing: drawn faint shape by shape, his outline would show through his body.
 */
export function drawWalker(c: CanvasRenderingContext2D, who: Walker, p: Pose, sway: number, ink: GhostInk, now = 0): void {
  const w = WALKERS[who];
  const dy = p.dy * w.lift, g = Math.max(0, p.glow), lift = Math.max(-6, Math.min(5, dy));
  // His light.
  const r = 15 + 11 * g, hx = w.light[0] + p.dx, hy = w.light[1] + dy;
  const halo = c.createRadialGradient(hx, hy, 0, hx, hy, r);
  halo.addColorStop(0, ink.moon + '8c');
  halo.addColorStop(1, ink.moon + '00');
  c.globalAlpha = Math.min(1, g);
  c.fillStyle = halo;
  c.fillRect(hx - r, hy - r, 2 * r, 2 * r);
  // His shadow, smaller as he floats up; in the tram, the tram's.
  c.globalAlpha = 0.55 * (1 - p.tram);
  c.fillStyle = '#05050f';
  c.beginPath();
  c.ellipse(32, 63, w.shadow * (1 + lift / 24), 1.6, 0, 0, 2 * Math.PI);
  c.fill();
  c.globalAlpha = 1;
  c.save();
  c.translate(p.dx, dy);
  c.translate(32, 52);
  c.rotate((p.rot * w.lean * Math.PI) / 180);
  c.translate(0, 6);
  c.scale(p.sx, p.sy);
  c.translate(-32, -58);
  const body = p.bright > 0.02 ? toWhite(ink.body, p.bright) : ink.body;
  c.fillStyle = c.strokeStyle = body;
  c.lineJoin = c.lineCap = 'round';
  w.body(c, sway * p.hemAmp, body, ink);
  if (w.face) {
    const fx = (EX[0] + EX[1]) / 2 + w.eyes[0], fy = EY + w.eyes[1];
    c.translate(fx, fy);
    c.scale(w.face, w.face);
    c.translate(-fx, -fy);
  }
  drawFace(c, p.face, ink);
  c.restore();
  if (p.tram > 0.01) drawTram(c, p.tram, dy, now, ink);
  c.globalAlpha = 1;
}
