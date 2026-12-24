import { CONFIG } from '../config';
import { wrap180 } from '../core/heading';
import type { Motion } from '../core/motion';
import type { RideSignal } from '../core/rideSignal';
import type { Stand } from '../core/stand';
import { waysFrom } from '../core/ways';
import type { StreetGraph } from '../data/graph';
import { distanceM } from '../geo/geo';
import { EARTH_CIRCUMFERENCE_M } from '../map/gl';
import type { MapView } from '../map/mapView';
import { moodOf, type Mood, SAY } from '../ui/ghost';
import type { Splash } from '../ui/splash';
import { Toasts } from '../ui/toast';
import type { ActiveSession } from './session';
import type { SightController } from './sightController';

/** How long Mr. Sparkles' bubble stays up (ms, ADR 0032). */
const SAY_MS = 6000;
/** Before a walk he is this big, and looks down a street this long (ms) before the next (ADR 0040). */
const WAIT_SCALE = 1.9;
const LOOK_MS = 2300;
const DEG = Math.PI / 180;

interface Parts {
  view: MapView;
  graph: StreetGraph;
  sight: SightController;
  motion: Motion;
  stand: Stand;
  rideSignal: RideSignal;
  splash: Splash;
  walk: () => ActiveSession | null;
  /** Where you are: the last fix, and before one the place you were last. */
  here: () => { lon: number; lat: number } | null;
  /** How far the flashlight switch is slid, 0..1. */
  slide: () => number;
  /** The beam moved: what you saw may need a save. */
  looked: () => void;
}

/** Draws Mr. Sparkles, his beam and his bubble, with the camera behind him, frame by frame. */
export function createDrawing({ view, graph, sight, motion, stand, rideSignal, splash, walk, here, slide, looked }: Parts) {
  const say = new Toasts('wl-say');
  const sayEl = document.getElementById('wl-say')!;
  let sayPos = '';
  /** What Mr. Sparkles says (ADR 0032): riding, a weak or lost signal, standing still. */
  let mood: Mood | null = null;
  let lastDraw = 0;
  let fast = true;
  let moving = false;
  let prev: { lon: number; lat: number } | null = null;
  let prevHeading: number | null = null;
  /** Before a walk: the street he looks down, the way he faces as he turns to it, when he picks the next. */
  let street = -1;
  let aim: number | null = null;
  let lookAt = 0;
  let prevSlide = 0;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  /** He has something to say (ADR 0032): close up, with his bubble; nothing, and he steps back. */
  function setMood(m: Mood | null): void {
    if (m === mood) return;
    if (!m !== !mood) {
      view.camera.closeUp(!!m);
      view.puck.closeUp(!!m);
    }
    mood = m;
    if (m) say.show(m, SAY[m], m === 'weak' || m === 'lost' ? 'warn' : 'info', SAY_MS);
    else say.clear();
  }

  /** His bubble's tail on his head, once a frame while he has something to say. */
  function placeSay(): void {
    const p = view.puck.top();
    const pos = p ? `${p.x.toFixed(1)}px ${p.y.toFixed(1)}px` : '';
    if (pos !== sayPos) sayEl.style.translate = sayPos = pos;
  }

  /**
   * Before a walk (ADR 0040) he waits where you are and looks down one street after the other,
   * and his beam opens as far as the switch is slid. Nothing lights and nothing is remembered.
   */
  function waitFrame(at: { lon: number; lat: number }, now: number, dt: number): void {
    const open = slide();
    // Dragged away, the map comes back to him as the flashlight goes on.
    if (open > 0 && !view.camera.following) view.camera.start(walk() ? CONFIG.walkZoom : CONFIG.waitZoom);
    const k = prev ? 1 - Math.exp(-dt / 0.3) : 1;
    const from = prev ?? at;
    prev = { lon: from.lon + (at.lon - from.lon) * k, lat: from.lat + (at.lat - from.lat) * k };
    view.camera.update(prev.lon, prev.lat, now);
    if (now >= lookAt) {
      const ways = waysFrom(graph.blocks.index, at.lon, at.lat);
      street = (calm.matches ? undefined : ways.find((w) => w > street + 1)) ?? ways[0] ?? 45;
      lookAt = now + (ways.length ? LOOK_MS : 200);
    }
    const turn = aim === null || calm.matches ? 0 : wrap180(street - aim) * Math.exp(-dt / 0.25);
    aim = street - turn;
    view.puck.closeUp(true, WAIT_SCALE);
    view.puck.set({ ...prev, heading: aim, walking: false, awake: true });
    view.fog.setLantern(open > 0 ? { ...sight.preview(prev.lon, prev.lat), heading: aim, cone: 1, open } : null);
    fast ||= view.camera.settling || open !== prevSlide;
    moving = open > 0 && Math.abs(turn) > 0.5;
    prevSlide = open;
  }

  /**
   * One loop draws the walker, the lantern and the camera in step with the map. Fast things (an
   * unlock wave, the camera sliding back) draw every frame; a walk at walking pace at 30 fps,
   * which still moves less than a pixel a frame; standing still at 15 fps, enough for the mist
   * and your glow to breathe.
   */
  const frame = (now: number) => {
    requestAnimationFrame(frame);
    const interval = fast ? 0 : moving ? 1000 / 30 : 1000 / 15;
    if (now - lastDraw < interval - 3) return;
    const dt = Math.max(1e-3, (now - lastDraw) / 1000);
    lastDraw = now;
    fast = view.fog.animating(now / 1000) || view.puck.animating(now);
    moving = false;
    // A map pixel in metres: standing still, the walker (and the camera on it) holds within one.
    const mpp = (EARTH_CIRCUMFERENCE_M * Math.cos((prev?.lat ?? 0) * DEG)) / (512 * 2 ** view.map.getZoom());
    const session = walk();
    const at = here();
    const f = session && motion.hasFix ? motion.frame(now, prev ? mpp : 0) : null;
    if (f) {
      view.camera.update(f.lon, f.lat, now);
      fast ||= view.camera.settling;
      // The light comes from you and points where you look (compass), else where you walk.
      const light = sight.frame(now, f);
      const standing = stand.frame(f.lon, f.lat, now);
      // Standing, GPS drift no longer walks him: he looks around in his close-up, then dozes off.
      view.puck.set({ lon: f.lon, lat: f.lat, heading: f.heading, walking: f.moving && !standing });
      setMood(moodOf(rideSignal.riding, rideSignal.signal, standing, (session?.distanceM ?? 0) > 0, view.puck.asleep));
      if (mood) placeSay();
      const open = slide();
      view.fog.setLantern(open > 0 ? { ...light, open } : null);
      fast ||= open < 1;
      moving = f.moving || light.settling;
      // Turning to look around: the beam and its shadows follow at full speed.
      if (light.heading !== null && prevHeading !== null) {
        const turn = Math.abs(((light.heading - prevHeading + 540) % 360) - 180);
        if (turn / dt > 20) moving = true;
      }
      prevHeading = light.heading;
      looked();
      if (moving && prev && distanceM(prev.lon, prev.lat, f.lon, f.lat) / mpp / dt > 24) fast = true;
      prev = { lon: f.lon, lat: f.lat };
    } else if (at && splash.waiting) {
      prevHeading = null;
      waitFrame(at, now, dt);
    } else {
      prev = null;
      prevHeading = null;
      view.puck.set(null);
      view.fog.setLantern(null);
      // Nowhere to show yet: the start screen's night covers the map.
      if (splash.waiting && !fast) return;
    }
    view.repaint();
  };

  return {
    start: () => void requestAnimationFrame(frame),
    /** The walk is over: he has nothing to say. */
    quiet: () => setMood(null),
    /** Before a walk: the way he faces, or null. */
    get aim() {
      return aim;
    },
    /** You are somewhere else: he looks around anew, and from across town he does not float over. */
    moved(far: boolean): void {
      lookAt = 0;
      if (far) prev = null;
    },
  };
}
