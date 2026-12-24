import type { Theme } from '../theme';
import { drawWalker, type GhostInk, poseAt, WALKERS, type Walker } from './ghost';

/**
 * The walker's settings (ADR 0022): who walks, and how far and how wide the flashlight reaches.
 * They change only what is seen, never what lights a street. They stay on the phone, in
 * `localStorage`.
 */
export interface Settings {
  walker: Walker;
  /** The beam's length, m. */
  reachM: number;
  /** The beam's half-angle, degrees. */
  halfDeg: number;
}

export const SETTINGS_KEY = 'wl-settings';
export const REACH_M: readonly [number, number] = [70, 150];
export const HALF_DEG: readonly [number, number] = [15, 40];
export const DEFAULTS: Settings = { walker: 'ghost', reachM: 110, halfDeg: 27 };

const clamp = (v: unknown, [lo, hi]: readonly [number, number], d: number, step: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.max(lo, Math.min(hi, v)) / step) * step : d;

/** The settings in a stored value; anything missing or unknown falls back to its default. */
export function parseSettings(raw: string | null): Settings {
  let o: Record<string, unknown> | null = null;
  try {
    o = JSON.parse(raw ?? 'null') as Record<string, unknown> | null;
  } catch {
    /* a broken value: the defaults */
  }
  if (!o || typeof o !== 'object') return { ...DEFAULTS };
  return {
    walker: typeof o.walker === 'string' && Object.hasOwn(WALKERS, o.walker) ? (o.walker as Walker) : DEFAULTS.walker,
    reachM: clamp(o.reachM, REACH_M, DEFAULTS.reachM, 5),
    halfDeg: clamp(o.halfDeg, HALF_DEG, DEFAULTS.halfDeg, 1),
  };
}

/**
 * Sets the flashlight in the theme, in place, so every reader has it at once. Full strength runs to
 * 4° inside the edge, and houses are remembered to 80% of the reach: today's 23° and 88 m of 27°
 * and 110 m (ADR 0020).
 */
export function applySettings(theme: Theme, s: Settings): void {
  theme.fog.coneM = s.reachM;
  theme.fog.coneHalfDeg = s.halfDeg;
  theme.fog.coneInnerDeg = s.halfDeg - 4;
  theme.seen.beamM = Math.round(s.reachM * 0.8);
}

export function loadSettings(): Settings {
  try {
    return parseSettings(localStorage.getItem(SETTINGS_KEY));
  } catch {
    return { ...DEFAULTS };
  }
}

function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  } catch {
    /* private mode: the settings hold until the page closes */
  }
}

const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

/** Made-up houses around the walker in the beam's picture, metres: x right, y ahead, width, depth. */
const HOUSES: number[][] = [];
{
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let y = 14; y < 200; y += 13) {
    for (let x = -112; x < 120; x += 16) {
      if (Math.abs(x) < 9 || rnd() < 0.35) continue;
      HOUSES.push([x + rnd() * 3, y + rnd() * 3, 9 + rnd() * 4, 7 + rnd() * 3]);
    }
  }
}

/**
 * The settings sheet, "Your walk": its markup is in index.html, opened by the gear button on the
 * start screen, and during a walk with the tap card (ADR 0028). The characters are cards; the flashlight is a picture of the beam whose bright
 * corner you drag, up for reach and sideways for width, with two sliders for the keyboard and
 * screen readers. In the demo, it can also clear the lit streets (ADR 0025).
 */
export class SettingsSheet {
  private el = byId('wl-set');
  private opener = byId<HTMLButtonElement>('wl-set-open');
  private chars = byId('wl-set-chars');
  private canvas = byId<HTMLCanvasElement>('wl-set-beam');
  private reach = byId<HTMLInputElement>('wl-set-reach');
  private width = byId<HTMLInputElement>('wl-set-width');
  private dragging = false;

  constructor(
    private s: Settings,
    private ink: GhostInk,
    private onChange: (s: Settings) => void,
    onClear?: () => void,
  ) {
    if (onClear) this.clearer(onClear);
    this.opener.addEventListener('click', () => this.open());
    byId('wl-set-done').addEventListener('click', () => this.close());
    // A tap on the night above the sheet closes it too.
    this.el.addEventListener('click', (e) => {
      if (e.target === this.el) this.close();
    });
    this.el.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.close();
    });
    byId('wl-set-reset').addEventListener('click', () => this.set({ reachM: DEFAULTS.reachM, halfDeg: DEFAULTS.halfDeg }));
    for (const [input, lo, hi, step] of [[this.reach, ...REACH_M, 5], [this.width, ...HALF_DEG, 1]] as const) {
      input.min = String(lo);
      input.max = String(hi);
      input.step = String(step);
    }
    this.reach.addEventListener('input', () => this.set({ reachM: +this.reach.value }));
    this.width.addEventListener('input', () => this.set({ halfDeg: +this.width.value }));
    this.chars.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-walker]');
      if (b) this.set({ walker: b.dataset.walker as Walker });
    });
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      c.setPointerCapture(e.pointerId);
      this.drag(e);
    });
    c.addEventListener('pointermove', (e) => this.dragging && this.drag(e));
    c.addEventListener('pointerup', () => (this.dragging = false));
    c.addEventListener('pointercancel', () => (this.dragging = false));
    addEventListener('resize', () => !this.el.hidden && this.draw());
    this.cards();
  }

  open(): void {
    this.el.hidden = false;
    this.draw();
    byId('wl-set-done').focus();
  }

  close(): void {
    if (this.el.hidden) return;
    this.el.hidden = true;
    this.opener.focus();
  }

  private set(p: Partial<Settings>): void {
    const s = { ...this.s, ...p };
    if (s.walker === this.s.walker && s.reachM === this.s.reachM && s.halfDeg === this.s.halfDeg) return;
    const card = s.walker !== this.s.walker;
    this.s = s;
    saveSettings(s);
    this.onChange(s);
    if (card) this.cards();
    this.draw();
  }

  /** "Clear lit streets": a first tap arms it for a few seconds, a second one clears. */
  private clearer(onClear: () => void): void {
    const b = byId<HTMLButtonElement>('wl-set-clear');
    const label = b.textContent;
    let armed = 0;
    byId('wl-set-demo').hidden = false;
    b.addEventListener('click', () => {
      if (armed) return onClear();
      b.dataset.armed = '';
      b.textContent = 'Tap again to clear';
      armed = window.setTimeout(() => {
        armed = 0;
        delete b.dataset.armed;
        b.textContent = label;
      }, 3000);
    });
  }

  /** One card per walker, each with his walking pose. */
  private cards(): void {
    this.chars.replaceChildren(
      ...(Object.keys(WALKERS) as Walker[]).map((w) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'wl-set__char';
        b.dataset.walker = w;
        b.setAttribute('aria-pressed', String(w === this.s.walker));
        const c = document.createElement('canvas');
        c.setAttribute('aria-hidden', 'true');
        b.append(c, WALKERS[w].name);
        const k = devicePixelRatio || 1, W = 58, H = 54;
        c.width = W * k;
        c.height = H * k;
        const g = c.getContext('2d');
        if (g) {
          // His 64-unit box from y 6.
          g.setTransform((k * W) / 64, 0, 0, (k * W) / 64, 0, (-6 * k * W) / 64);
          drawWalker(g, w, poseAt('walk', 0, 0, true, w), 0, this.ink);
        }
        return b;
      }),
    );
  }

  /** The beam's middle and its scale in the picture, CSS px. */
  private frame() {
    const r = this.canvas.getBoundingClientRect();
    const k = Math.min((r.height - 66) / REACH_M[1], (r.width / 2 - 26) / (REACH_M[1] * Math.sin(HALF_DEG[1] * (Math.PI / 180))));
    return { w: r.width, h: r.height, cx: r.width / 2, cy: r.height - 34, k, left: r.left, top: r.top };
  }

  private drag(e: PointerEvent): void {
    const f = this.frame(), dx = e.clientX - f.left - f.cx, dy = f.cy - (e.clientY - f.top);
    this.set({
      reachM: clamp(Math.hypot(dx, dy) / f.k, REACH_M, DEFAULTS.reachM, 5),
      halfDeg: clamp((Math.abs(Math.atan2(dx, dy)) * 180) / Math.PI, HALF_DEG, DEFAULTS.halfDeg, 1),
    });
  }

  /** The beam over made-up houses: those it would remember turn dusk blue with a moonlit edge. */
  private draw(): void {
    const { reachM, halfDeg } = this.s;
    byId('wl-set-r').textContent = `${reachM} m`;
    byId('wl-set-w').textContent = `${2 * halfDeg}°`;
    this.reach.value = String(reachM);
    this.width.value = String(halfDeg);
    this.reach.setAttribute('aria-valuetext', `${reachM} metres`);
    this.width.setAttribute('aria-valuetext', `${2 * halfDeg} degrees wide`);
    const f = this.frame(), dpr = devicePixelRatio || 1, cv = this.canvas;
    if (f.w <= 0 || f.h <= 0) return;
    cv.width = Math.round(f.w * dpr);
    cv.height = Math.round(f.h * dpr);
    const c = cv.getContext('2d');
    if (!c) return;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const { cx, cy, k } = f, a = (halfDeg * Math.PI) / 180, r = reachM * k;
    for (const [x, y, w, d] of HOUSES) {
      const seen = Math.hypot(x, y) <= reachM * 0.8 && (Math.abs(Math.atan2(x, y)) * 180) / Math.PI <= halfDeg - 4;
      c.fillStyle = seen ? '#29284d' : '#1d1d3a';
      c.strokeStyle = seen ? '#b2bcfa' : '#26264a';
      c.lineWidth = seen ? 1 : 0.6;
      c.beginPath();
      c.rect(cx + x * k - (w * k) / 2, cy - y * k - (d * k) / 2, w * k, d * k);
      c.fill();
      c.stroke();
    }
    // The beam as the map draws it: full strength to 70% of its reach, then a short fade and a bright border.
    const g = c.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, 'rgba(232,229,255,0.62)');
    g.addColorStop(0.7, 'rgba(232,229,255,0.5)');
    g.addColorStop(1, 'rgba(232,229,255,0.06)');
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(cx, cy);
    c.arc(cx, cy, r, -Math.PI / 2 - a, -Math.PI / 2 + a);
    c.closePath();
    c.fill();
    c.strokeStyle = 'rgba(246,243,255,0.7)';
    c.lineWidth = 1.4;
    c.beginPath();
    c.arc(cx, cy, r, -Math.PI / 2 - a, -Math.PI / 2 + a);
    c.stroke();
    // The walker at its start, foot on the spot.
    c.save();
    c.translate(cx - 27, cy - 52);
    c.scale(54 / 64, 54 / 64);
    drawWalker(c, this.s.walker, poseAt('walk', 0, 0, true, this.s.walker), 0, this.ink);
    c.restore();
    // The bright corner to drag.
    const hx = cx + r * Math.sin(a), hy = cy - r * Math.cos(a);
    c.fillStyle = 'rgba(232,229,255,0.12)';
    c.beginPath();
    c.arc(hx, hy, 20, 0, 2 * Math.PI);
    c.fill();
    c.fillStyle = '#f2efff';
    c.strokeStyle = '#15152e';
    c.lineWidth = 2;
    c.beginPath();
    c.arc(hx, hy, 10, 0, 2 * Math.PI);
    c.fill();
    c.stroke();
  }
}
