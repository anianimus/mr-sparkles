import { cumulative, pointAt, projSeg, slice } from '../data/tileParse';
import { clamp } from '../geo/geo';
import { hex3 } from '../map/gl';
import { nightTheme as theme } from '../theme';
import { CLAIM_S, drawFace, drawWalker, type Feeling, mixPose, poseAt, type Pose, SLEEP_S, TAP_S } from '../ui/ghost';
import city from './city.json';
import { START, WALK } from './route';

/**
 * The website (ADR 0036): the page is one walk. Scrolling walks Mr. Sparkles down a few blocks of the
 * demo city; streets and houses light as he passes, and two of the streets say what the app does.
 * Then the camera comes close until his face fills the screen, and the page tells about the app on his
 * colour.
 * Everything is one 2D canvas behind the page, drawn from city.json: no MapLibre and no requests.
 * The headline, the store buttons and the CSS are in walk/index.html, which paints first.
 */

/** He walks this far by himself when the page opens, then as far as it is scrolled (m). */
const LEAD_M = 62;
const LEAD_S = 2.6;
/** Houses this close to his way light as he passes (m), each over LIGHT_S. */
const NEAR_M = 34;
const LIGHT_S = 0.9;
/** Houses are drawn a square of the city at a time (m). */
const SQUARE_M = 160;
/** The flashlight: its half angle, and its reach, no further than this many CSS px. */
const BEAM_HALF = 0.44;
const BEAM_M = 120;
const BEAM_PX = 150;
/** The store button takes this much of the foot of the last street's screen (CSS px). */
const FOOT_PX = 98;
/** Once lit, a line's words fade in over this long (s). */
const WORDS_S = 1.3;
/** In his 64-unit box (ghost.ts): his foot, the middle of his body and how far it reaches around, the middle of his face. */
const FOOT_Y = 59, BODY_Y = 38, BODY_R = 10, FACE_X = 37.4, FACE_Y = 38.4;

const HUES = theme.fog.hues;
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const ease = (x: number) => {
  x = clamp(x, 0, 1);
  return x * x * (3 - 2 * x);
};
/** How far an eased value goes this frame, when `rest` of the way is left after a second. */
const toward = (rest: number, dt: number) => (calm.matches ? 1 : 1 - rest ** dt);
const mix = (a: string, b: string, k: number) => {
  const y = hex3(b);
  return `rgb(${hex3(a).map((v, i) => Math.round(255 * lerp(v, y[i], k)))})`;
};
/** A steady 0..1 for a number, so windows and tints come out the same on every visit. */
const chance = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const trace = (flat: ArrayLike<number>, path = new Path2D()) => {
  path.moveTo(flat[0], flat[1]);
  for (let i = 2; i < flat.length; i += 2) path.lineTo(flat[i], flat[i + 1]);
  return path;
};
const metres = (flat: number[]) => flat.map((v) => v / 10);

// ---- His way ----

const way = [...START, ...WALK.flatMap((l) => l.to)];
const cum = cumulative(way);
const LENGTH = cum[cum.length - 1];
/** Each street of the walk, from where to where along it. */
let corner = 0;
const legs = WALK.map((l) => ({ ...l, from: cum[corner], to: cum[(corner += l.to.length / 2)], x0: 0, y0: 0, x1: 0, y1: 0, saidAt: Infinity }));
for (const l of legs) {
  [l.x0, l.y0] = pointAt(way, cum, l.from);
  [l.x1, l.y1] = pointAt(way, cum, l.to);
  // The words read from left to right, whichever way he walks.
  if (l.x0 > l.x1) [l.x0, l.y0, l.x1, l.y1] = [l.x1, l.y1, l.x0, l.y0];
}

// ---- The city ----

interface House {
  ring: number[];
  x: number;
  y: number;
  hue: number;
  /** How far along his way it lights (m), Infinity for a house he never passes. */
  passed: number;
  litAt: number;
  walls: Path2D;
  windows: Path2D;
}

interface Square {
  box: [number, number, number, number];
  houses: House[];
  /** The outlines and windows of all its houses, made when it first comes into view. */
  walls: Path2D | null;
  windows: Path2D;
  /** Its lit houses by tint, and those still lighting up. */
  lit: { walls: Path2D; windows: Path2D }[];
  lighting: House[];
}

const streets = new Path2D();
for (const s of city.streets) trace(metres(s), streets);

const squares = new Map<string, Square>();
const passing: { house: House; square: Square }[] = [];
city.houses.forEach((flat, n) => {
  const ring = metres(flat);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < ring.length; i += 2) {
    x0 = Math.min(x0, ring[i]);
    x1 = Math.max(x1, ring[i]);
    y0 = Math.min(y0, ring[i + 1]);
    y1 = Math.max(y1, ring[i + 1]);
  }
  const x = (x0 + x1) / 2, y = (y0 + y1) / 2;
  let off = NEAR_M ** 2, passed = Infinity;
  for (let i = 1; i < cum.length; i++) {
    const [d2, t] = projSeg(x, y, way[2 * i - 2], way[2 * i - 1], way[2 * i], way[2 * i + 1]);
    if (d2 < off) {
      off = d2;
      passed = lerp(cum[i - 1], cum[i], t);
    }
  }
  const key = `${Math.floor(x / SQUARE_M)},${Math.floor(y / SQUARE_M)}`;
  let q = squares.get(key);
  if (!q) {
    q = {
      box: [Infinity, Infinity, -Infinity, -Infinity], houses: [], walls: null, windows: new Path2D(),
      lit: HUES.map(() => ({ walls: new Path2D(), windows: new Path2D() })), lighting: [],
    };
    squares.set(key, q);
  }
  q.box = [Math.min(q.box[0], x0), Math.min(q.box[1], y0), Math.max(q.box[2], x1), Math.max(q.box[3], y1)];
  const house = { ring, x, y, hue: Math.floor(4 * chance(n)), passed, litAt: Infinity, walls: new Path2D(), windows: new Path2D() };
  q.houses.push(house);
  if (passed < Infinity) passing.push({ house, square: q });
});
passing.sort((a, b) => a.house.passed - b.house.passed);

/** Even-odd rule: is the point inside the ring? */
function inside(r: number[], x: number, y: number): boolean {
  let is = false;
  for (let a = 0, b = r.length - 2; a < r.length; b = a, a += 2) {
    if (r[a + 1] > y !== r[b + 1] > y && x < ((r[b] - r[a]) * (y - r[a + 1])) / (r[b + 1] - r[a + 1]) + r[a]) is = !is;
  }
  return is;
}

/** Draws a house's outline and its windows, a loose grid along its longest wall. */
function buildHouse(h: House): void {
  const r = h.ring, n = r.length;
  let longest = 0, angle = 0, reach = 0;
  for (let i = 0; i < n; i += 2) {
    const dx = r[(i + 2) % n] - r[i], dy = r[(i + 3) % n] - r[i + 1], l = Math.hypot(dx, dy);
    reach = Math.max(reach, Math.hypot(r[i] - h.x, r[i + 1] - h.y));
    if (l > longest) {
      longest = l;
      angle = Math.atan2(dy, dx);
    }
  }
  trace(r, h.walls).closePath();
  const cos = Math.cos(angle), sin = Math.sin(angle), across = 4.4, down = 5, w = 1.6, t = 1.3;
  for (let u = -reach; u < reach; u += across) {
    for (let v = -reach; v < reach; v += down) {
      const at = (du: number, dv: number): [number, number] => [h.x + (u + du) * cos - (v + dv) * sin, h.y + (u + du) * sin + (v + dv) * cos];
      if (chance(h.x + u * 1.3 + v * 7.9) > 0.5 || !inside(r, ...at(0, 0)) || !inside(r, ...at(2.4, 0)) || !inside(r, ...at(0, 2.2))) continue;
      h.windows.moveTo(...at(0, 0));
      h.windows.lineTo(...at(w, 0));
      h.windows.lineTo(...at(w, t));
      h.windows.lineTo(...at(0, t));
      h.windows.closePath();
    }
  }
}

// ---- The canvas ----

const canvas = document.querySelector<HTMLCanvasElement>('.stage')!;
const root = document.documentElement;
const part = (name: string) => document.querySelector<HTMLElement>(name)!;
const hero = part('.hero'), walk = part('.way'), about = part('.about');
/** Where his face goes close up: in his first words, and on a phone again at the foot of the page. */
const places = [...document.querySelectorAll<HTMLElement>('.face')];
const tint = document.querySelector<HTMLMetaElement>('meta[name=theme-color]')!;
const c = canvas.getContext('2d')!;
/** The canvas in CSS px and its pixel ratio; CSS px per metre; how tall the first screen is; how far the page is scrolled where the walk ends, where he is all there is to see, and at its foot. */
let w = 0, h = 0, ratio = 1, zoom = 1, first = 0, end = 0, close = 0, footY = 0;
const resize = () => {
  ratio = Math.min(2, devicePixelRatio || 1);
  w = canvas.clientWidth;
  h = canvas.clientHeight;
  first = hero.clientHeight;
  end = walk.offsetTop + walk.offsetHeight - h;
  close = lerp(end, about.offsetTop, 0.86);
  footY = root.scrollHeight - innerHeight;
  zoom = clamp(w / 560, 1.45, 2.5);
  canvas.width = Math.round(w * ratio);
  canvas.height = Math.round(h * ratio);
  drawnAt = -1;
};
const narrow = () => w < 700;

/** A lit street, as on the map: a thread of its tint in a wide faint glow, with a fine pale core. */
function thread(path: Path2D, hue: string, px: number): void {
  for (const [width, color] of [[22, hue + '12'], [10, hue + '33'], [3.4, hue + 'f2'], [1.4, '#fffffff2']] as const) {
    c.lineCap = width > 5 ? 'butt' : 'round';
    c.lineWidth = width * px;
    c.strokeStyle = color;
    c.stroke(path);
  }
}

const LIT = HUES.map((hue) => mix('#302f58', hue, 0.13));
const WINDOW = HUES.map((hue) => mix(hue, theme.house.window, 0.75));
const WORDS = HUES.map((hue) => mix(hue, theme.map.name, 0.6));

function drawHouses(view: number[], px: number, now: number, beam: Path2D): void {
  const seen = [...squares.values()].filter((q) => q.box[0] < view[2] && q.box[2] > view[0] && q.box[1] < view[3] && q.box[3] > view[1]);
  c.lineWidth = 1.1 * px;
  const dark = (edge: string, glass: string) => {
    c.strokeStyle = edge;
    c.fillStyle = glass;
    for (const q of seen) {
      c.stroke(q.walls!);
      c.fill(q.windows);
    }
  };
  for (const q of seen) {
    if (q.walls) continue;
    q.walls = new Path2D();
    for (const one of q.houses) {
      buildHouse(one);
      q.walls.addPath(one.walls);
      q.windows.addPath(one.windows);
    }
  }
  dark('rgba(106,104,168,0.3)', 'rgba(190,185,245,0.16)');
  c.save();
  c.clip(beam);
  dark('rgba(214,208,255,0.6)', 'rgba(250,247,255,0.9)');
  c.restore();
  for (const q of seen) {
    q.lighting = q.lighting.filter((one) => {
      if (now - one.litAt < LIGHT_S) return true;
      q.lit[one.hue].walls.addPath(one.walls);
      q.lit[one.hue].windows.addPath(one.windows);
      return false;
    });
    q.lit.forEach((l, i) => {
      c.fillStyle = LIT[i];
      c.fill(l.walls);
      c.fillStyle = WINDOW[i];
      c.fill(l.windows);
    });
    for (const one of q.lighting) {
      // It flashes in its tint, then settles to a lit house.
      const t = (now - one.litAt) / LIGHT_S;
      if (t <= 0) continue;
      c.globalAlpha = Math.min(1, t * 3);
      c.fillStyle = LIT[one.hue];
      c.fill(one.walls);
      c.globalAlpha = Math.min(1, t * 3) * (1 - ease(t));
      c.fillStyle = HUES[one.hue];
      c.fill(one.walls);
      c.globalAlpha = Math.min(1, t * 3);
      c.fillStyle = WINDOW[one.hue];
      c.fill(one.windows);
      c.globalAlpha = 1;
    }
  }
}

/** A line of copy under its street, as the street's name; drawn in CSS px around the street's middle. */
function drawWords(text: string, length: number, hue: number, t: number, cap: number): void {
  const font = (size: number) => `italic ${size}px 'Instrument Serif', Georgia, serif`;
  c.font = font(100);
  const size = Math.min(cap, (100 * Math.min(length * 0.9, w * 0.82)) / c.measureText(text).width);
  c.font = font(size);
  const width = c.measureText(text).width;
  let x = -width / 2;
  for (const word of text.split(/(?<= )/)) {
    c.globalAlpha = ease((t - ((x + width / 2) / width) * 0.6) / 0.4);
    c.lineWidth = size * 0.2;
    c.strokeStyle = theme.fog.color + 'eb';
    c.strokeText(word, x, size * 0.92);
    c.fillStyle = WORDS[hue];
    c.fillText(word, x, size * 0.92);
    x += c.measureText(word).width;
  }
  c.globalAlpha = 1;
}

// ---- The walk ----

/** How far along he is and how far he ever was (m), where he looks (rad) and which way he faces. */
let at = 0, far = 0, look = Math.PI, facing = -1;
let next = 0;
let startAt = -1, drawnAt = -1, drawnY = 0, movedAt = 0, claimAt = -Infinity, tapAt = -Infinity;
/** Where the mouse is and since when (s), and how far his face turns to it, -1..1. */
let mouse: [number, number, number] | null = null, turnX = 0, turnY = 0;
/** The moment he is in, the pose he eases from since it began, the pose drawn last and his hem. */
let feeling: Feeling = 'walk', feltAt = 0, from: Pose | null = null, last: Pose | null = null, sway = 0;

/**
 * The map with its light and its words, (x, z) of it at (fx, fy) on the screen, `scale` CSS px to a
 * metre; `words` is how much of the lines still shows, 1 all.
 */
function drawCity(now: number, x: number, z: number, fx: number, fy: number, scale: number, words: number): void {
  const px = 1 / scale, view = [x - fx * px, z - fy * px, x + (w - fx) * px, z + (h - fy) * px];
  const onMap = () => c.setTransform(ratio * scale, 0, 0, ratio * scale, ratio * (fx - x * scale), ratio * (fy - z * scale));
  const onScreen = (mx: number, my: number) => c.setTransform(ratio, 0, 0, ratio, ratio * (fx + (mx - x) * scale), ratio * (fy + (my - z) * scale));
  onMap();
  c.lineCap = c.lineJoin = 'round';
  c.strokeStyle = 'rgba(60,58,110,0.28)';
  c.lineWidth = 11;
  c.stroke(streets);
  c.strokeStyle = theme.map.ghost + '1a';
  c.lineWidth = 1.2 * px;
  c.stroke(streets);
  c.strokeStyle = HUES[0] + '17';
  c.lineWidth = 34;
  c.stroke(trace(slice(way, cum, 0, far)));

  const reach = Math.min(BEAM_M, BEAM_PX * px), beam = new Path2D();
  beam.moveTo(x, z);
  beam.arc(x, z, reach, look - BEAM_HALF, look + BEAM_HALF);
  beam.closePath();
  drawHouses(view, px, now, beam);
  for (const l of legs) if (far > l.from) thread(trace(slice(way, cum, l.from, Math.min(l.to, far))), HUES[l.hue], px);
  const light = c.createRadialGradient(x, z, 0, x, z, reach);
  light.addColorStop(0, theme.fog.beam + 'd9');
  light.addColorStop(0.65, theme.fog.beam + '6b');
  light.addColorStop(1, theme.fog.beam + '00');
  c.globalCompositeOperation = 'screen';
  c.fillStyle = light;
  c.fill(beam);
  c.globalCompositeOperation = 'source-over';

  for (const l of legs) {
    if (!l.says || now < l.saidAt || words <= 0) continue;
    onScreen((l.x0 + l.x1) / 2, (l.y0 + l.y1) / 2);
    c.rotate(Math.atan2(l.y1 - l.y0, l.x1 - l.x0));
    c.scale(scale / zoom, scale / zoom);
    const lastOne = l === legs[legs.length - 1];
    drawWords(l.says, Math.hypot(l.x1 - l.x0, l.y1 - l.y0) * zoom, l.hue, Math.min((now - l.saidAt) / WORDS_S, words), Math.min((narrow() ? 58 : 92) * (lastOne ? 1.5 : 1), h * 0.2));
  }
}

function frame(ms: number): void {
  requestAnimationFrame(frame);
  const now = ms / 1000;
  // Nothing moves but his float: half the frames will do (ADR 0008).
  const busy = scrollY !== drawnY || now - movedAt < Math.max(LIGHT_S, WORDS_S) + 0.4;
  if (drawnAt >= 0 && !busy && now - drawnAt < 0.03) return;
  if (startAt < 0) startAt = now;
  const dt = drawnAt < 0 ? 0 : Math.min(0.05, now - drawnAt);
  drawnAt = now;
  drawnY = scrollY;

  // Where he is: his first steps, then as far as the page is scrolled.
  const y = Math.max(0, scrollY);
  const lead = LEAD_M * (calm.matches ? 1 : ease((now - startAt - 0.5) / LEAD_S));
  const goal = Math.max(lead, lerp(LEAD_M, LENGTH, clamp(y / (end * 0.97), 0, 1)) * (y > 0 ? 1 : 0));
  const was = at;
  at = lerp(at, goal, toward(0.002, dt));
  if (Math.abs(goal - at) < 0.05) at = goal;
  if (at !== was) movedAt = now;
  for (const l of legs) {
    if (far < l.to && at >= l.to - 0.5) claimAt = now;
    if (l.says && l.saidAt === Infinity && at > lerp(l.from, l.to, 0.1)) l.saidAt = now;
  }
  far = Math.max(far, at);
  while (next < passing.length && passing[next].house.passed <= far) {
    const { house, square } = passing[next++];
    house.litAt = now + chance(next) * 0.35;
    square.lighting.push(house);
  }
  const [x, z, dx, dz] = pointAt(way, cum, at);
  const back = at < was ? Math.PI : 0;
  if (at !== was) {
    const turn = Math.atan2(dz, dx) + back - look;
    look += Math.atan2(Math.sin(turn), Math.cos(turn)) * toward(0.002, dt);
  }

  // The camera looks at the middle of the way around him, him low on the first screen, then centred.
  const walked = clamp(y / (first * 0.8), 0, 1), done = ease((y - end + first * 0.8) / (first * 0.7));
  let cx = 0, cy = 0;
  for (let d = -70; d <= 110; d += 20) {
    const [ax, ay] = pointAt(way, cum, at + d);
    cx += ax / 10;
    cy += ay / 10;
  }
  // Along a street that speaks, the camera leans to its middle, so its words fit; a phone needs that most.
  for (const l of legs) {
    if (!l.says || at < l.from) continue;
    const t = (at - l.from) / (l.to - l.from), lastOne = l === legs[legs.length - 1], out = lastOne ? 1 : ease((1.3 - t) / 0.3);
    cx = lerp(cx, (l.x0 + l.x1) / 2, (narrow() ? (lastOne ? 0.84 : 0.7) : 0.4) * ease(t / 0.3) * out);
  }
  // On a wide screen he starts to the right of the headline.
  if (!narrow()) cx -= ((1 - walked) * w * 0.2) / zoom;
  const midY = lerp(first * (narrow() ? 0.72 : 0.74), lerp(h / 2, (h - FOOT_PX) / 2, done), walked);

  // Past the last street it comes close, until his body is wider than the screen.
  const near = clamp((y - end) / (close - end), 0, 1), k = calm.matches ? 0 : ease(near);
  const size = (narrow() ? 74 : 92) / 64, full = Math.hypot(w, h) / 2 / BODY_R, big = size * (full / size) ** k;
  const foot = (FOOT_Y - BODY_Y) * size;
  // His face keeps to his body until it is as big as it gets, then only his body grows, and `t` of
  // the way his face goes to its place in the page. While the page is still below, it waits there.
  const again = places[1].getBoundingClientRect(), place = again.height && again.top < h ? again : places[0].getBoundingClientRect();
  const faceBig = Math.min(place.width / 16, place.height / 13), t = near === 1 ? 1 : ease(Math.log(big / faceBig) / Math.log(full / faceBig));
  const faceX = place.left + place.width / 2, faceY = place.top - Math.max(0, about.getBoundingClientRect().top) + place.height / 2;
  const offX = (FACE_X - 32) * facing * Math.min(big, faceBig), offY = (FACE_Y - BODY_Y) * Math.min(big, faceBig);
  const bodyX = lerp(w / 2 + (x - cx) * zoom, lerp(faceX - offX, w / 2, t), k);
  const bodyY = lerp(midY + (z - cy) * zoom - foot, lerp(faceY - offY, h / 2, t), k);
  if (root.classList.contains('him') !== near > 0.9) {
    root.classList.toggle('him', near > 0.9);
    tint.content = near > 0.9 ? theme.puck.body : theme.fog.color;
  }
  root.classList.toggle('near', near > 0.02);

  c.setTransform(1, 0, 0, 1, 0, 0);
  c.fillStyle = near < 1 ? theme.fog.color : theme.puck.body;
  c.fillRect(0, 0, canvas.width, canvas.height);
  if (near < 1) drawCity(now, x, z, bodyX, bodyY + foot, zoom * Math.sqrt(big / size), 1 - near * 4);

  // How he feels: glad at the end of each street, still when the page stands still, then asleep.
  // Close up he stays awake, dizzy from a tap and glad at the foot of the page.
  const kind: Feeling = now - tapAt < TAP_S ? 'tap' : near > 0.3 ? (y > footY - h * 0.35 ? 'claim' : 'walk')
    : now - claimAt < CLAIM_S ? 'claim' : now - movedAt < 0.4 ? 'walk' : now - movedAt < SLEEP_S ? 'still' : 'sleep';
  if (kind !== feeling) {
    from = last;
    feeling = kind;
    feltAt = now;
  }
  last = poseAt(feeling, now - feltAt, now, calm.matches);
  if (from && now - feltAt < 0.3) last = mixPose(from, last, ease((now - feltAt) / 0.3));
  sway += calm.matches ? 0 : last.hemSpeed * dt;
  if (Math.abs(Math.cos(look)) > 0.25) facing = Math.sign(Math.cos(look));
  if (near < 1) {
    // He settles as the camera comes close.
    const pose = mixPose(last, poseAt(feeling, now - feltAt, now, true), Math.min(1, k * 4));
    c.setTransform(ratio, 0, 0, ratio, ratio * bodyX, ratio * bodyY);
    c.scale(big * facing, big);
    c.translate(-32, -BODY_Y);
    drawWalker(c, 'ghost', big > faceBig ? { ...pose, face: [] } : pose, Math.sin(sway), theme.puck);
  }
  if (calm.matches && near > 0) {
    // With reduced motion nothing comes close: his colour fades in.
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalAlpha = near;
    c.fillStyle = theme.puck.body;
    c.fillRect(0, 0, canvas.width, canvas.height);
    c.globalAlpha = 1;
  }
  if (big > faceBig || near === 1) drawCloseUp(now, dt, t, faceBig, lerp(bodyX + offX, faceX, t), lerp(bodyY + offY, faceY, t));
}

/** His face alone, its middle at (x, y) and `s` CSS px to a unit; `t` of its blush and the light in his eyes shows. */
function drawCloseUp(now: number, dt: number, t: number, s: number, x: number, y: number): void {
  // He looks at the mouse, and around him when it rests.
  const idle = !mouse || now - mouse[2] > 3;
  const toX = calm.matches ? 0 : idle ? Math.sin(now * 0.7) * 0.8 : clamp((mouse![0] - x) / (w * 0.4), -1, 1);
  const toY = calm.matches ? 0 : idle ? Math.sin(now * 0.43) * 0.5 : clamp((mouse![1] - y) / (h * 0.4), -1, 1);
  turnX = lerp(turnX, toX * t, toward(0.01, dt));
  turnY = lerp(turnY, toY * t, toward(0.01, dt));
  c.setTransform(ratio, 0, 0, ratio, ratio * x, ratio * y);
  c.scale(s * facing, s);
  c.translate(-FACE_X + turnX * 0.9 * facing, -FACE_Y + turnY * 0.8);
  const spot = (color: string, alpha: number, cx: number, cy: number, rx: number, ry: number) => {
    c.globalAlpha = alpha * t;
    c.fillStyle = color;
    c.beginPath();
    c.ellipse(cx, cy, rx, ry, 0, 0, 7);
    c.fill();
    c.globalAlpha = 1;
  };
  if (feeling !== 'claim') for (const cx of [32.3, 42.5]) spot(theme.puck.rose, 0.6, cx, 40.2, 1.5, 0.85);
  drawFace(c, poseAt(feeling, now - feltAt, now, true).face, theme.puck);
  if (feeling === 'walk' && now % 3.3 > 0.13) for (const cx of [34.7, 40.1]) spot('#ffffff', 1, cx + (0.45 + turnX * 0.3) * facing, 35.2 + turnY * 0.3, 0.42, 0.55);
}

const sized = new ResizeObserver(resize);
sized.observe(canvas);
sized.observe(about);
resize();
// From here on his colour comes from the canvas, and his words wait for it.
root.classList.add('drawn');
// A canvas asks for a font only once it draws with it: have it before the first line.
void document.fonts.load("italic 58px 'Instrument Serif'");
requestAnimationFrame(frame);

// ---- The store buttons ----

// Until the app is in the App Store, a tap says so and offers the demo walk; without this script the
// button opens the demo at once.
const say = document.querySelector<HTMLElement>('.say')!;
for (const a of document.querySelectorAll<HTMLAnchorElement>('.store[data-soon]')) {
  a.addEventListener('click', (e) => {
    e.preventDefault();
    a.after(say);
    say.hidden = false;
    say.querySelector('a')!.focus({ preventScroll: true });
  });
}
for (const place of places) place.addEventListener('click', () => (tapAt = performance.now() / 1000));
addEventListener('pointermove', (e) => {
  if (e.pointerType === 'mouse') mouse = [e.clientX, e.clientY, performance.now() / 1000];
});
const hush = (e: Event) => {
  if (e instanceof KeyboardEvent ? e.key === 'Escape' : !say.contains(e.target as Node)) say.hidden = true;
};
addEventListener('pointerdown', hush);
addEventListener('keydown', hush);
