import { CONFIG } from '../config';
import type { Block } from '../core/blocks';
import { newFilterState, stepFilter, type FilterState } from '../core/gpsFilter';
import { wrap180 } from '../core/heading';
import { mend } from '../core/mend';
import { Motion } from '../core/motion';
import { Progress, toStoredHouse, toStoredLit } from '../core/progress';
import { RideSignal } from '../core/rideSignal';
import { Stand } from '../core/stand';
import { estimateSteps, formatDistance, formatDurationWords } from '../core/stats';
import type { Building, Fix, LitHouse, LitPiece, Piece, WalkRecord } from '../core/types';
import { JOIN, WalkAlong, type Walked } from '../core/walkAlong';
import { waysFrom } from '../core/ways';
import { SightController } from './sightController';
import { StreetGraph } from '../data/graph';
import { TileSource, type GraphTile } from '../data/tiles';
import { POS_KEY, WALKING_KEY, refreshTemplate } from '../data/tileUrl';
import {
  bboxIntersects, bboxOfCoords, distanceM, expandBBox, parseCellKey, polylineDistanceM, projectOnPolylineM, tileToBBox, type BBox,
} from '../geo/geo';
import { pageTime } from '../map/fog/fogLayer';
import { LONG_AGO } from '../map/fog/geometry';
import { EARTH_CIRCUMFERENCE_M } from '../map/gl';
import { MapView } from '../map/mapView';
import { nameLines } from '../map/names';
import { createCompass } from '../platform/compass';
import type { LocationError, LocationProvider } from '../platform/location';
import { isNativeApp } from '../platform/native';
import { createSimLocation, nextBlock, SIM_KEY, simFactor, type SimMoment } from '../platform/simLocation';
import { SIM_ROUTE } from '../platform/simRoute';
import { deleteStorage, openStorage, persistStorage } from '../platform/storage';
import { WakeLockKeeper } from '../platform/wakeLock';
import { nightTheme } from '../theme';
import { moodOf, type Mood, SAY } from '../ui/ghost';
import { Hud } from '../ui/hud';
import { applySettings, loadSettings, SettingsSheet } from '../ui/settings';
import { drawShareCard, shareFile } from '../ui/shareCard';
import { Splash } from '../ui/splash';
import { badgeOf, heroOf } from '../ui/summaryText';
import { Toasts } from '../ui/toast';

/** The walk in progress. Saved as it goes, so a reload mid-walk carries on. */
interface ActiveSession {
  id: string;
  startedAt: number;
  distanceM: number;
  newPieces: number;
  newLenM: number;
  newStreets: string[];
  newHouses?: number;
  /** Walked steps [aLon, aLat, bLon, bLat, radius, ...], replayed when streets load late. */
  segs: number[];
  filter: FilterState;
  lastFix: Fix | null;
  fixes: number;
}

/** Left on `window.__wl` by the boot script in index.html. */
interface Boot {
  sim: boolean;
  /** Suffix of the localStorage keys ('-ny' for the demo walk, ADR 0021). */
  sfx: string;
  /** When the switch was slid before the app had loaded (0: not). */
  tapped: number;
  /** How far the flashlight switch is slid, 0..1, and what slides it (ADR 0040). */
  slide: number;
  slideTo: (v: number) => void;
  app: unknown;
}

const NO_PADDING = { top: 0, bottom: 0, left: 0, right: 0 };

/** Walks left open longer than this (the phone closed the tab mid-walk) are closed on the next start. */
const STALE_WALK_MS = 3 * 3600_000;
/** How long a start waits for your first position before the walk view shows anyway. */
const FIRST_FIX_WAIT_MS = 8000;
/** How long Mr. Sparkles' bubble stays up (ms, ADR 0032). */
const SAY_MS = 6000;
/** Before a walk he is this big, and looks down a street this long (ms) before the next (ADR 0040). */
const WAIT_SCALE = 1.9;
const LOOK_MS = 2300;
const DEG = Math.PI / 180;

function sessionAsWalk(s: ActiveSession, now: number): WalkRecord {
  return {
    id: s.id,
    startedAt: s.startedAt,
    endedAt: now,
    distanceM: s.distanceM,
    durationMs: Math.max(0, now - s.startedAt),
    newPieces: s.newPieces,
    newLenM: s.newLenM,
    newStreets: [...s.newStreets],
  };
}

/** The box around a walk's steps [aLon, aLat, bLon, bLat, radius, ...], or null before its first step. */
function segsBBox(g: readonly number[]): BBox | null {
  if (g.length < 5) return null;
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (let i = 0; i < g.length; i += 5) {
    w = Math.min(w, g[i], g[i + 2]);
    e = Math.max(e, g[i], g[i + 2]);
    s = Math.min(s, g[i + 1], g[i + 3]);
    n = Math.max(n, g[i + 1], g[i + 3]);
  }
  return [w, s, e, n];
}

function readJson<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null;
  } catch {
    return null;
  }
}

function writeLocal(key: string, value: unknown): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
  } catch {
    /* private mode: the app still works, it just forgets */
  }
}

function centroid(flat: ArrayLike<number>): [number, number] {
  let x = 0, y = 0;
  const n = flat.length / 2;
  for (let i = 0; i < flat.length; i += 2) {
    x += flat[i];
    y += flat[i + 1];
  }
  return [x / n, y / n];
}

/** Location refused in the iPhone app: the demo walk asks for none. */
const LOCATION_OFF =
  '<b>Location is off for Mr. Sparkles.</b> It lights up the streets you walk, so it needs to know where you are; that never leaves this iPhone.<br>' +
  '<a href="app-settings:"><b>Open Settings</b></a> → Location → <b>While Using the App</b>, and keep Precise Location on.';

export async function startApp(): Promise<void> {
  const params = new URLSearchParams(location.search);
  // Only the iPhone app walks for real, with native GPS that goes on with the screen locked; a
  // browser walks the demo (ADR 0013). The boot script in index.html decides it before first paint.
  const boot: Boot = (window as unknown as { __wl?: Boot }).__wl ?? {
    sim: !isNativeApp(), sfx: isNativeApp() ? '' : '-ny', tapped: 0, slide: 1, slideTo: () => {}, app: null,
  };
  const sim = boot.sim;
  const key = (k: string) => k + boot.sfx;
  // After its route, the demo walk wanders the loaded streets, unlit ones first (ADR 0021);
  // with streets lit, it wanders from the route's start instead (ADR 0025).
  const demoWalk = sim
    ? createSimLocation(
        simFactor(params.get('sim')),
        SIM_ROUTE,
        (lon, lat, heading, r) => nextBlock(graph.blocks.index, lon, lat, heading, (b) => litBlocks.has(b.id), r),
        () => progress.lit.size === 0,
      )
    : null;
  const provider: LocationProvider = demoWalk ?? (await import('../platform/nativeLocation')).createNativeLocation();
  const theme = nightTheme;
  // Who walks and how far the flashlight reaches, picked on the start screen (ADR 0022).
  const settings = loadSettings();
  applySettings(theme, settings);

  const splash = new Splash(boot.slideTo);
  const hud = new Hud(() => void endWalk());
  const toasts = new Toasts();
  const say = new Toasts('wl-say');
  const sayEl = document.getElementById('wl-say')!;

  // ---- State ----
  const progress = new Progress();
  const graph = new StreetGraph();
  const motion = new Motion();
  /** Unlocked blocks of the loaded tiles, with when they were lit. */
  const litBlocks = new Map<string, number>();
  /** Blocks unlocked on this walk: houses beside them that load later still light up. */
  const walkBlocks = new Set<string>();
  let walks: WalkRecord[] = [];
  /** The share image of the last walk's summary (ADR 0030). */
  let card: Promise<File> | null = null;
  let session: ActiveSession | null = null;
  let walkAlong: WalkAlong | null = null;
  let stopWatch: (() => void) | null = null;
  let ready = false;
  /** What Mr. Sparkles says (ADR 0032): riding, a weak or lost signal, standing still. */
  let mood: Mood | null = null;
  const rideSignal = new RideSignal();
  const stand = new Stand();
  let sayPos = '';
  let revealTimer = 0;
  let sessionTimer = 0;
  let litTimer = 0;
  let replayTimer = 0;
  let mendTimer = 0;
  /** Where streets arrived since the last look for holes in the lit lines. */
  const toMend: BBox[] = [];
  let namesTimer = 0;
  let seenTimer = 0;
  let posSavedAt = 0;

  const lastPos = readJson<{ lon: number; lat: number }>(key(POS_KEY));
  const known = lastPos && Number.isFinite(lastPos.lon) && Number.isFinite(lastPos.lat) ? lastPos : null;
  // The demo always starts on its route, so its first open shows the streets there.
  const start = known ?? (sim ? { lon: SIM_ROUTE[0], lat: SIM_ROUTE[1] } : null);
  /** Where you are: the last fix, and before one the place you were last. */
  let here: { lon: number; lat: number } | null = start;

  const tiles = new TileSource({
    onTile: (t) => onTile(t),
    onDrop: (k) => graph.removeTile(k),
    onWaiting: (w) => onWaiting(w),
  });
  const view = new MapView(document.getElementById('map')!, theme, tiles, start && { ...start, zoom: CONFIG.waitZoom });
  makeRoom();
  view.map.on('resize', makeRoom);
  view.puck.walker = settings.walker;
  new SettingsSheet(
    settings,
    theme.puck,
    (s) => {
      applySettings(theme, s);
      view.puck.walker = s.walker;
    },
    // The demo can start dark again (ADR 0025); the iPhone app's lit streets stay lit.
    sim ? () => void clearDemo() : undefined,
  );
  // During a demo walk, buttons that come with the tap card pick what it does, to see each of his
  // moments (ADR 0034). A tap on one keeps both up.
  if (demoWalk) {
    const box = document.getElementById('wl-moments')!;
    const press = () => {
      for (const b of box.querySelectorAll<HTMLElement>('[data-moment]')) b.setAttribute('aria-pressed', String(b.dataset.moment === demoWalk.moment));
    };
    box.hidden = false;
    box.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-moment]');
      if (b) demoWalk.moment = b.dataset.moment as SimMoment;
      press();
      hud.show();
    });
    press();
  }
  hud.source(() => ({
    elapsedMs: session ? provider.now() - session.startedAt : 0,
    distanceM: session?.distanceM ?? 0,
  }));

  // The demo keeps the screen on while it walks. The iPhone app records with the screen locked,
  // so it lets the phone lock as usual.
  const wake = sim ? new WakeLockKeeper() : null;

  // ---- What you lit so far ----
  const storage = await openStorage(sim ? 'wanderlight-ny' : undefined);
  const [litRecords, walkRecords, houseRecords, saved, solid] = await Promise.all([
    storage.getAll<LitPiece>('lit'),
    storage.getAll<WalkRecord>('walks'),
    storage.getAll<LitHouse>('houses'),
    storage.get<ActiveSession>('meta', 'activeSession'),
    storage.get<number>('meta', 'solidSince'),
  ]);
  // From this app version on, a walk lights whole lines; what lit before may have holes (ADR 0039).
  const solidSince = solid ?? Date.now();
  if (!solid) void storage.set('solidSince', solidSince);
  progress.load(litRecords);
  progress.loadHouses(houseRecords);
  walks = walkRecords.sort((a, b) => a.startedAt - b.startedAt);
  for (const p of progress.lit.values()) view.fog.addPiece(p);
  for (const h of progress.houses.values()) view.fog.addHouse(h, LONG_AGO);
  // What you have seen from the streets you walked, moonlit.
  // The demo reads nothing live from the phone: no compass, its beam follows the demo walk (ADR 0027).
  const sight = new SightController(theme, view, graph, tiles, (id) => progress.houses.has(id), sim ? null : createCompass());
  await sight.load(storage);
  refreshNames(true);
  ready = true;
  // Tiles that arrived while the records loaded.
  const early = [...graph.blocks.values()];
  relight(early);
  if (early.length) mendSoon(bboxOfCoords(early.flatMap((b) => b.bbox)));
  if (start) tiles.ensureAround(start.lon, start.lat);

  /** The demo as on a first open: its records, its last place and its walk's place go, then a reload. */
  async function clearDemo(): Promise<void> {
    writeLocal(key(POS_KEY), null);
    writeLocal(key(WALKING_KEY), null);
    try {
      sessionStorage.removeItem(SIM_KEY);
      await deleteStorage('wanderlight-ny');
    } catch (e) {
      console.warn('Could not clear the demo', e);
    }
    location.reload();
  }

  // ---- Saving ----
  /**
   * Saves the walk in progress at most every 2 s: a throttle, not a debounce, since fixes come
   * every second and a debounce would put the write off until the page closes.
   */
  function persistSession(immediately = false): void {
    const write = () => {
      clearTimeout(sessionTimer);
      sessionTimer = 0;
      if (session) void storage.set('activeSession', session);
    };
    if (immediately) write();
    else if (!sessionTimer) sessionTimer = window.setTimeout(write, 2000);
  }

  const litQueue = new Map<string, LitPiece>();
  const houseQueue = new Map<string, LitHouse>();
  function queue(lit: LitPiece[], houses: LitHouse[]): void {
    for (const r of lit) litQueue.set(r.id, r);
    for (const r of houses) houseQueue.set(r.id, r);
    if (!litTimer && (litQueue.size || houseQueue.size)) litTimer = window.setTimeout(() => void flushLit(), 1000);
  }
  async function flushLit(): Promise<void> {
    clearTimeout(litTimer);
    litTimer = 0;
    const lit = [...litQueue.values()].map(toStoredLit);
    const houses = [...houseQueue.values()].map(toStoredHouse);
    litQueue.clear();
    houseQueue.clear();
    await Promise.all([
      lit.length ? storage.putMany('lit', lit) : null,
      houses.length ? storage.putMany('houses', houses) : null,
    ]);
  }

  /** The seen memory changes with every look: saved every few seconds, not every look. */
  function queueSeen(): void {
    if (!seenTimer && sight.hasSaves) seenTimer = window.setTimeout(() => void flushSeen(), 5000);
  }
  async function flushSeen(): Promise<void> {
    clearTimeout(seenTimer);
    seenTimer = 0;
    const saves = sight.takeSaves();
    const { tiles: t, houses, places } = saves;
    try {
      await Promise.all([
        t.length ? storage.putMany('seen', t) : null,
        houses.length ? storage.putMany('seenHouses', houses) : null,
        places.length ? storage.putMany('places', places) : null,
      ]);
    } catch (e) {
      // Kept for the next save; what you saw is never worth losing the walk over.
      console.warn('Could not save what you saw', e);
      sight.giveBack(saves);
    }
  }

  const saveNow = () => {
    void flushLit();
    void flushSeen();
    persistSession(true);
  };
  window.addEventListener('pagehide', saveNow);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') return saveNow();
    // Back from the background: put the walker where you are, no slide across town.
    motion.snap();
    view.repaint();
    if (splash.waiting && !session) void findYou();
  });

  function savePos(f: Fix): void {
    if (Date.now() - posSavedAt < 10_000) return;
    posSavedAt = Date.now();
    writeLocal(key(POS_KEY), { lon: Math.round(f.lon * 1e5) / 1e5, lat: Math.round(f.lat * 1e5) / 1e5 });
  }

  /** Gold names follow the lit streets; rebuilt at most about once a second. */
  function refreshNames(now = false): void {
    if (!now) {
      if (!namesTimer) namesTimer = window.setTimeout(() => refreshNames(true), 700);
      return;
    }
    clearTimeout(namesTimer);
    namesTimer = 0;
    view.setNames(nameLines(progress.lit.values()));
    // Moonlit names under the fog, except where the gold one is.
    view.setLitStreetNames(progress.streetNames());
  }

  // ---- Streets and houses arriving ----
  const newWalkAlong = () => new WalkAlong(graph.blocks, (b) => litBlocks.has(b.id));

  function onTile(t: GraphTile): void {
    const added = graph.addTile(t.key, t.blocks, t.houses, t.places);
    if (!ready) return;
    relight(added);
    sight.tileArrived();
    queueSeen();
    const { x, y, z } = parseCellKey(t.key);
    const area = expandBBox(tileToBBox(x, y, z), CONFIG.mendMaxM);
    mendSoon(area);
    if (!session) return;
    walkAlong?.blocksChanged();
    // The walk so far, over streets that just arrived where it went; once for tiles that come together.
    const walked = segsBBox(session.segs);
    if (walked && bboxIntersects(walked, area) && !replayTimer) replayTimer = window.setTimeout(replayWalk, 250);
    lightLateHouses(t.houses);
  }

  function replayWalk(): void {
    clearTimeout(replayTimer);
    replayTimer = 0;
    if (!session) return;
    walkAlong = newWalkAlong();
    light(walkAlong.replay(session.segs));
  }

  function mendSoon(area: BBox): void {
    toMend.push(area);
    if (!mendTimer) mendTimer = window.setTimeout(mendWalks, 500);
  }

  /** Closes the holes in the lines of walks from before walks lit whole lines (ADR 0039). */
  function mendWalks(): void {
    mendTimer = 0;
    let changed = false;
    for (const area of toMend.splice(0)) {
      for (const { pieces, beside } of mend(progress, graph.blocks, area, solidSince)) {
        changed = true;
        const res = progress.apply(pieces, beside.lastWalk, beside.litAt);
        const houses: LitHouse[] = [];
        for (const p of res.newPieces) {
          view.fog.addPiece(p);
          houses.push(...progress.applyHouses(graph.housesNear(p.coords, p.bbox, CONFIG.houseRadiusM), '', beside.litAt));
        }
        for (const h of houses) view.fog.addHouse(h, LONG_AGO);
        sight.housesLit(houses);
        queue(res.changed, houses);
      }
    }
    if (!changed) return;
    refreshNames();
    view.repaint();
  }

  /**
   * Blocks lit before (on an earlier walk, or with older map data under other ids) are known by
   * their geometry: most of their length runs along lit pieces.
   */
  function relight(blocks: Block[]): void {
    for (const b of blocks) {
      if (litBlocks.has(b.id)) continue;
      let litAt = Infinity;
      let all = true;
      for (const p of b.pieces) {
        const r = progress.lit.get(p.id);
        if (!r) {
          all = false;
          break;
        }
        litAt = Math.min(litAt, r.litAt);
      }
      if (all) {
        litBlocks.set(b.id, litAt);
        continue;
      }
      const cov = progress.coverage(b.coords, b.bbox);
      if (cov.fraction >= CONFIG.relightFraction) litBlocks.set(b.id, cov.litAt);
    }
  }

  /** Houses in a tile that loaded after the block beside them unlocked on this walk. */
  function lightLateHouses(houses: Building[]): void {
    if (!walkBlocks.size) return;
    const byBlock = new Map<string, Building[]>();
    for (const h of houses) {
      if (progress.houses.has(h.id)) continue;
      for (const b of graph.blocks.index.query(expandBBox(h.bbox, CONFIG.houseRadiusM))) {
        if (!walkBlocks.has(b.id) || polylineDistanceM(h.coords, b.coords) > CONFIG.houseRadiusM) continue;
        const list = byBlock.get(b.id);
        if (list) list.push(h);
        else byBlock.set(b.id, [h]);
        break;
      }
    }
    const t0 = pageTime();
    for (const [id, hs] of byBlock) {
      const lit = progress.applyHouses(hs, id, Date.now());
      for (const h of lit) view.fog.addHouse(h, t0 + Math.random() * 0.8);
      sight.housesLit(lit);
      queue([], lit);
      if (session) session.newHouses = (session.newHouses ?? 0) + lit.length;
    }
  }

  function onWaiting(waiting: boolean): void {
    if (!waiting) return toasts.clear('net');
    if (!session) return;
    toasts.show(
      'net',
      navigator.onLine ? 'Can’t load the streets here yet. Your walk is still recorded.' : 'You’re offline. Your walk is still recorded.',
      'warn',
    );
  }

  /** What a walked step (or the walk so far, replayed) lit. */
  function light(walked: Walked): void {
    if (walked.pieces.length) lightPieces(walked.pieces);
    if (walked.blocks.length) unlockBlocks(walked.blocks);
  }

  /**
   * Stretches walked in a block that is not complete yet: each ~20 m piece lights where you
   * walked it, with the houses beside it, so nothing you walked stays dark.
   */
  function lightPieces(pieces: Piece[]): void {
    if (!session) return;
    const now = Date.now();
    const t0 = pageTime();
    const pos = motion.position ?? here;
    let changed = false;
    for (const piece of pieces) {
      if (progress.isLit(piece.id)) continue;
      const blockId = graph.blocks.blockOf(piece.id)?.id ?? '';
      // Lit before under another id: an older map's piece, or the line between two streets of another walk.
      if (
        (piece.hw === JOIN || litBlocks.has(blockId)) &&
        progress.coverage(piece.coords, piece.bbox).fraction >= CONFIG.relightFraction
      ) continue;
      const res = progress.apply([piece], session.id, now);
      res.newHouses = progress.applyHouses(
        graph.housesNear(piece.coords, piece.bbox, CONFIG.houseRadiusM), blockId, now,
      );
      queue(res.changed, res.newHouses);
      if (!res.newPieces.length && !res.newHouses.length) continue;
      changed = true;
      const fromM = pos ? projectOnPolylineM(pos.lon, pos.lat, piece.coords).alongM : 0;
      if (res.newPieces.length) view.fog.addPiece(piece, { offsetM: 0, fromM, t0 });
      for (const h of res.newHouses) view.fog.addHouse(h, t0 + 0.15 + Math.random() * 0.4);
      sight.housesLit(res.newHouses);
      session.newPieces += res.newPieces.length;
      session.newLenM += res.newPieces.reduce((s, p) => s + p.len, 0);
      session.newStreets.push(...res.newStreets);
      if (res.newStreets.length) view.puck.claim();
      session.newHouses = (session.newHouses ?? 0) + res.newHouses.length;
    }
    if (!changed) return;
    refreshNames();
    persistSession();
  }

  /**
   * Blocks completed: each lights up as a wave running out from where you are along it, its
   * houses switch on as the wave passes them, and its name is written in gold.
   */
  function unlockBlocks(blocks: Block[]): void {
    if (!session) return;
    const now = Date.now();
    const t0 = pageTime();
    const pos = motion.position ?? here;
    const speed = theme.fog.sweepMps;
    let changed = false;
    for (const block of blocks) {
      if (litBlocks.has(block.id)) continue;
      litBlocks.set(block.id, now);
      walkBlocks.add(block.id);
      const houses = graph.housesNear(block.coords, block.bbox, CONFIG.houseRadiusM);
      const res = progress.applyBlock(block, houses, session.id, now);
      queue(res.changed, res.newHouses);
      if (!res.newPieces.length && !res.newHouses.length) continue;
      changed = true;
      const fromM = pos ? projectOnPolylineM(pos.lon, pos.lat, block.coords).alongM : 0;
      const fresh = new Set(res.newPieces.map((p) => p.id));
      let offsetM = 0;
      for (const p of block.pieces) {
        if (fresh.has(p.id)) view.fog.addPiece(p, { offsetM, fromM, t0 });
        offsetM += p.len;
      }
      for (const h of res.newHouses) {
        const [cx, cy] = centroid(h.coords);
        const along = projectOnPolylineM(cx, cy, block.coords).alongM;
        view.fog.addHouse(h, t0 + Math.abs(along - fromM) / speed + 0.15);
      }
      sight.housesLit(res.newHouses);
      session.newPieces += res.newPieces.length;
      session.newLenM += res.newPieces.reduce((s, p) => s + p.len, 0);
      session.newStreets.push(...res.newStreets);
      if (res.newStreets.length) view.puck.claim();
      session.newHouses = (session.newHouses ?? 0) + res.newHouses.length;
    }
    if (!changed) return;
    refreshNames();
    persistSession();
  }

  // ---- Location ----
  function onFix(fix: Fix): void {
    here = fix;
    toasts.clear('gps');
    if (!view.isArmed) view.arm();
    tiles.ensureAround(fix.lon, fix.lat);
    savePos(fix);
    if (!session) return;

    const first = !motion.hasFix;
    motion.push(fix, performance.now());
    if (first && motion.hasFix) onFirstFix(fix);

    session.fixes++;
    session.lastFix = fix;
    const { state, verdict } = stepFilter(session.filter, fix);
    session.filter = state;
    // Riding, or a weak signal for a while: Mr. Sparkles takes the tram, or fades, and says so.
    rideSignal.fix(fix.t, verdict);
    view.puck.riding(rideSignal.riding);
    view.puck.faint = rideSignal.signal !== null;
    stand.fix(fix.speed);
    if (verdict.kind === 'walk') {
      const { from, to } = verdict;
      session.distanceM += verdict.distM;
      session.segs.push(from.lon, from.lat, to.lon, to.lat, Math.round(verdict.radiusM * 10) / 10);
      walkAlong ??= newWalkAlong();
      light(walkAlong.add(from.lon, from.lat, to.lon, to.lat, verdict.radiusM));
      // Recorded while the screen was off: what you saw meanwhile, looking the way you walked.
      sight.fix(to, from, provider.now());
    }
    queueSeen();
    persistSession();
  }

  /**
   * Where he stands before a walk (ADR 0040): asked on every open, back in the app and after a
   * walk. On the iPhone app's first open iOS asks you, and the map comes with the answer.
   */
  async function findYou(): Promise<void> {
    let fix: Fix;
    try {
      fix = await provider.current();
    } catch {
      if ((await provider.permission()) !== 'denied' || !splash.waiting || session) return;
      splash.message(LOCATION_OFF);
      return;
    }
    // A walk that started meanwhile has its own fixes.
    if (!splash.waiting || session) return;
    const far = !here || distanceM(here.lon, here.lat, fix.lon, fix.lat) > CONFIG.followFlyM;
    here = fix;
    lookAt = 0;
    posSavedAt = 0;
    savePos(fix);
    if (!view.isArmed) view.arm();
    tiles.ensureAround(fix.lon, fix.lat);
    splash.message(null);
    // Nearby, he floats over and the camera with him.
    if (far) {
      prev = null;
      view.map.jumpTo({ center: [fix.lon, fix.lat], zoom: CONFIG.waitZoom, padding: waitPadding() });
    }
    splash.overMap(true);
  }

  function onFirstFix(fix: Fix): void {
    // The switch has turned his flashlight on already: the walk starts with the beam where it points.
    if (splash.waiting && aim !== null) {
      motion.face(aim, performance.now());
      sight.face(aim);
    }
    const c = view.map.getCenter();
    // From across town (or the open sea), jump; nearby, the camera slides over by itself.
    if (view.map.getZoom() < 14 || distanceM(c.lng, c.lat, fix.lon, fix.lat) > CONFIG.followFlyM) {
      view.map.jumpTo({ center: [fix.lon, fix.lat], zoom: CONFIG.walkZoom });
    }
    reveal();
  }

  function onLocError(e: LocationError): void {
    if (e.kind === 'denied') {
      void abandonWalk();
      return;
    }
    if (!session) return;
    if (e.kind === 'unavailable') toasts.show('gps', 'No GPS signal yet. Check that Location is on.', 'warn');
    else if (!motion.hasFix) toasts.show('gps', 'Finding you…');
    else {
      // He is on the map: he fades and says so (ADR 0032).
      rideSignal.lost();
      view.puck.faint = true;
    }
  }

  /**
   * Fixes recorded while the screen was locked arrive together: the walker jumps to where you are
   * now (no slide across town), the streets lit meanwhile light up in front of you, and the walk's
   * numbers show for a moment.
   */
  function onCatchUp(): void {
    motion.snap();
    view.repaint();
    if (session && !splash.visible) hud.show(3000);
  }

  // ---- Walk ----
  function beginTracking(s: ActiveSession): void {
    stopWatch?.();
    stopWatch = provider.watch(onFix, onLocError, { walk: s.id, since: s.lastFix?.t, onCatchUp });
    void wake?.enable();
    view.camera.start(CONFIG.walkZoom);
    sight.start();
  }

  function stopTracking(): void {
    stopWatch?.();
    stopWatch = null;
    void wake?.disable();
    view.camera.stop();
    clearTimeout(revealTimer);
    toasts.clear();
    rideSignal.reset();
    stand.reset();
    setMood(null);
    view.puck.riding(false);
    view.puck.faint = false;
    motion.reset();
    view.puck.set(null);
    view.fog.setLantern(null);
    sight.stop();
  }

  function startWalk(): void {
    if (session || !ready) return;
    // Tells the service worker (main.ts) that from now on a new version waits for a quiet moment.
    boot.tapped ||= Date.now();
    splash.message(null);
    splash.busy(true);
    const t = provider.now();
    session = {
      id: `w${t.toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      startedAt: t,
      distanceM: 0,
      newPieces: 0,
      newLenM: 0,
      newStreets: [],
      newHouses: 0,
      segs: [],
      filter: newFilterState(),
      lastFix: null,
      fixes: 0,
    };
    walkBlocks.clear();
    walkAlong = newWalkAlong();
    motion.reset();
    persistSession(true);
    writeLocal(key(WALKING_KEY), '1');
    beginTracking(session);
    sight.askOnNextTap();
    clearTimeout(revealTimer);
    revealTimer = window.setTimeout(reveal, motion.hasFix ? 0 : FIRST_FIX_WAIT_MS);
  }

  /** Before a walk the map centres him in the space above the switch. */
  function waitPadding() {
    const top = document.getElementById('wl-go')!.getBoundingClientRect().top;
    return { top: 96, bottom: Math.max(0, Math.round(view.map.getContainer().clientHeight - top)), left: 0, right: 0 };
  }
  function makeRoom(): void {
    if (splash.waiting) view.map.setPadding(waitPadding());
  }

  /** To the map before a walk, from wherever the map is. */
  function wait(): void {
    view.camera.start(CONFIG.waitZoom);
    view.camera.hold(750);
    view.map.easeTo({
      padding: waitPadding(),
      zoom: CONFIG.waitZoom,
      ...(here && { center: [here.lon, here.lat] as [number, number] }),
      duration: 700,
      essential: true,
    });
    void findYou();
  }

  /** The walk begins: the switch fades as the map slides you to its middle, and he stretches. */
  function reveal(): void {
    clearTimeout(revealTimer);
    if (!session || !splash.visible) return;
    splash.hide();
    const pos = motion.hasFix ? motion.position : null;
    view.camera.hold(750);
    view.map.easeTo({
      padding: NO_PADDING,
      zoom: CONFIG.walkZoom,
      ...(pos && { center: [pos.lon, pos.lat] as [number, number] }),
      duration: 700,
      essential: true,
    });
    view.puck.closeUp(false);
    view.puck.claim();
    // The card comes where the switch was, once that has faded.
    window.setTimeout(() => session && hud.show(4500), 600);
    if (!motion.hasFix) toasts.show('gps', 'Finding you…');
  }

  async function endWalk(showSummary = true): Promise<void> {
    if (!session) return;
    if (replayTimer) replayWalk();
    if (walkAlong) light(walkAlong.finish());
    const s = session;
    session = null;
    walkAlong = null;
    stopTracking();
    writeLocal(key(WALKING_KEY), null);
    clearTimeout(sessionTimer);
    sessionTimer = 0;
    s.newStreets = streetsByLength(s);
    const rec = sessionAsWalk(s, provider.now());
    const kept = rec.distanceM >= CONFIG.minSavedWalkM || rec.newPieces > 0;
    const before = walks.slice();
    if (kept) {
      walks.push(rec);
      await storage.putMany('walks', [rec]);
      persistStorage();
    }
    await Promise.all([flushLit(), flushSeen()]);
    await storage.delete('meta', 'activeSession');
    provider.reset?.();
    hud.hideAll();
    if (showSummary) {
      const badge = kept ? badgeOf(rec, before, progress.streetsMet) : null;
      const steps = estimateSteps(walks.reduce((m, w) => m + w.distanceM, 0));
      const far = { streets: progress.streetsMet, steps, walks: walks.length };
      splash.summary({ walk: rec, newHouses: s.newHouses ?? 0, badge, far });
      card = shareCardOf(s, rec, badge);
    } else splash.intro();
    splash.overMap(view.isArmed);
    splash.show();
    if (showSummary) frameWalk(s);
    else wait();
  }

  /** Longest first: the streets you really walked lead the summary, not a 20 m alley. */
  function streetsByLength(s: ActiveSession): string[] {
    const len = new Map<string, number>();
    for (const p of progress.lit.values()) {
      if (p.name && p.lastWalk === s.id) len.set(p.name, (len.get(p.name) ?? 0) + p.len);
    }
    return [...new Set(s.newStreets)].sort((a, b) => (len.get(b) ?? 0) - (len.get(a) ?? 0));
  }

  /** Not a walk after all (no location): forget it. */
  async function cancelWalk(): Promise<void> {
    if (!session) return;
    session = null;
    walkAlong = null;
    stopTracking();
    writeLocal(key(WALKING_KEY), null);
    clearTimeout(sessionTimer);
    sessionTimer = 0;
    await storage.delete('meta', 'activeSession');
    hud.hideAll();
    splash.intro();
    splash.show();
    wait();
  }

  async function abandonWalk(): Promise<void> {
    if (session && session.distanceM > 0) await endWalk(false);
    else await cancelWalk();
    splash.message(LOCATION_OFF);
  }

  /**
   * The share image of the walk that just ended (ADR 0030), drawn once the camera has settled
   * behind the summary, so a tap on Share hands it over at once.
   */
  function shareCardOf(s: ActiveSession, rec: WalkRecord, badge: string | null): Promise<File> {
    const box = segsBBox(s.segs);
    const time = formatDurationWords(rec.durationMs);
    return new Promise((ok) => setTimeout(ok, 1600)).then(() =>
      drawShareCard(
        {
          pieces: box ? progress.lit.query(expandBBox(box, 300)) : [],
          walkId: rec.id,
          bbox: box && expandBBox(box, 30),
          badge,
          hero: heroOf(rec),
          line: rec.newStreets.length ? `${formatDistance(rec.distanceM)} · ${time}` : time,
          streets: progress.streetsMet,
          walker: view.puck.walker,
        },
        nightTheme,
      ),
    );
  }

  /** Behind the summary, pull back to show the streets this walk went along. */
  function frameWalk(s: ActiveSession): void {
    const box = segsBBox(s.segs);
    if (!box) return;
    const [w, so, e, n] = box;
    // Into the space above the summary card.
    const h = view.map.getContainer().clientHeight;
    const cardTop = document.querySelector('.wl-card')?.getBoundingClientRect().top ?? h * 0.45;
    view.map.fitBounds([[w, so], [e, n]], {
      padding: { top: 56, bottom: Math.max(40, Math.round(h - cardTop + 40)), left: 36, right: 36 },
      maxZoom: 16.5,
      duration: 1400,
      essential: true,
    });
  }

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

  // ---- Drawing ----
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

  /**
   * Before a walk (ADR 0040) he waits where you are and looks down one street after the other,
   * and his beam opens as far as the switch is slid. Nothing lights and nothing is remembered.
   */
  function waitFrame(at: { lon: number; lat: number }, now: number, dt: number): void {
    const open = boot.slide;
    // Dragged away, the map comes back to him as the flashlight goes on.
    if (open > 0 && !view.camera.following) view.camera.start(session ? CONFIG.walkZoom : CONFIG.waitZoom);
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
      const open = boot.slide;
      view.fog.setLantern(open > 0 ? { ...light, open } : null);
      fast ||= open < 1;
      moving = f.moving || light.settling;
      // Turning to look around: the beam and its shadows follow at full speed.
      if (light.heading !== null && prevHeading !== null) {
        const turn = Math.abs(((light.heading - prevHeading + 540) % 360) - 180);
        if (turn / dt > 20) moving = true;
      }
      prevHeading = light.heading;
      queueSeen();
      if (moving && prev && distanceM(prev.lon, prev.lat, f.lon, f.lat) / mpp / dt > 24) fast = true;
      prev = { lon: f.lon, lat: f.lat };
    } else if (here && splash.waiting) {
      prevHeading = null;
      waitFrame(here, now, dt);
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
  requestAnimationFrame(frame);

  // A tap shows the walk's numbers; on Mr. Sparkles, he only wobbles: nothing lights (ADR 0004).
  view.map.on('click', (e) => {
    if (view.puck.hit(e.point)) view.puck.tap();
    if (session && !splash.visible) hud.show();
  });

  // ---- Start ----
  splash.onStart(() => startWalk());
  splash.onDone(wait);
  splash.onShare(() => void card?.then(shareFile).catch((e) => console.warn('Share failed', e)));
  boot.app = { start: startWalk };

  // The iPhone app may have recorded more of the walk than the page saved (screen locked).
  const lastFixT = saved ? Math.max(saved.lastFix?.t ?? 0, (await provider.lastFixTime?.(saved.id)) ?? 0) : 0;
  if (saved) {
    session = saved;
    session.newHouses ??= 0;
    replayWalk();
  }
  if (saved && lastFixT && provider.now() - lastFixT > STALE_WALK_MS) {
    await endWalk(false);
  } else if (session) {
    // Carry on with the walk the page was closed in.
    writeLocal(key(WALKING_KEY), '1');
    splash.hide();
    beginTracking(session);
    sight.askOnNextTap();
    const f = session.lastFix;
    if (f) {
      view.arm();
      view.map.jumpTo({ center: [f.lon, f.lat], zoom: CONFIG.walkZoom });
      motion.push(f, performance.now());
      tiles.ensureAround(f.lon, f.lat);
    } else {
      revealTimer = window.setTimeout(reveal, 0);
    }
    hud.show(3000);
  } else {
    writeLocal(key(WALKING_KEY), null);
    splash.show();
    wait();
    // The switch was slid while the app loaded: carry on.
    if (boot.tapped) startWalk();
  }
  if (!session) hud.hideAll();

  // A newer map build, if there is one, is used from the next start on.
  window.setTimeout(() => void refreshTemplate(), 5000);

  if (sim) {
    // Test hook for the demo walk only.
    (window as unknown as Record<string, unknown>).__sparkles = {
      view, tiles, graph, progress, motion, walks, sight,
      get session() {
        return session;
      },
      /** Look this way (degrees, null: the way you walk), as a phone with a compass would. */
      look: (deg: number | null) => {
        sight.simLook = deg;
      },
      summary: () => ({
        tiles: graph.tileCount,
        blocks: graph.blocks.size,
        blocksLit: litBlocks.size,
        walkBlocks: walkBlocks.size,
        houses: graph.houses.size,
        housesLit: progress.housesLit,
        piecesLit: progress.piecesLit,
        streets: progress.streetNames(),
        fog: view.fog.stats,
        seen: {
          tiles: sight.memory.grid.tiles.size,
          houses: sight.memory.houses.size,
          places: [...sight.memory.places.values()].map((p) => p.name),
        },
        net: tiles.stats,
        session: session && {
          distanceM: Math.round(session.distanceM),
          newPieces: session.newPieces,
          newStreets: session.newStreets,
          segs: session.segs.length / 5,
          fixes: session.fixes,
        },
      }),
    };
  }
}
