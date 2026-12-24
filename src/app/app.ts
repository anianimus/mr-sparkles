import { CONFIG } from '../config';
import { stepFilter } from '../core/gpsFilter';
import { Motion } from '../core/motion';
import { Progress } from '../core/progress';
import { RideSignal } from '../core/rideSignal';
import { Stand } from '../core/stand';
import { formatDistance, formatDurationWords } from '../core/stats';
import type { Fix, LitHouse, LitPiece, WalkRecord } from '../core/types';
import { StreetGraph } from '../data/graph';
import { TileSource, type GraphTile } from '../data/tiles';
import { POS_KEY, WALKING_KEY, refreshTemplate } from '../data/tileUrl';
import { bboxOfCoords, distanceM, expandBBox } from '../geo/geo';
import { LONG_AGO } from '../map/fog/geometry';
import { MapView } from '../map/mapView';
import { createCompass } from '../platform/compass';
import type { LocationError, LocationProvider } from '../platform/location';
import { isNativeApp } from '../platform/native';
import { createSimLocation, nextBlock, SIM_KEY, simFactor, type SimMoment } from '../platform/simLocation';
import { SIM_ROUTE } from '../platform/simRoute';
import { deleteStorage, openStorage, persistStorage } from '../platform/storage';
import { WakeLockKeeper } from '../platform/wakeLock';
import { nightTheme } from '../theme';
import { Hud } from '../ui/hud';
import { applySettings, loadSettings, SettingsSheet } from '../ui/settings';
import { drawShareCard, shareFile } from '../ui/shareCard';
import { Splash } from '../ui/splash';
import { badgeOf, heroOf } from '../ui/summaryText';
import { Toasts } from '../ui/toast';
import { createDrawing } from './drawing';
import { createLighting } from './lighting';
import { newSession, readJson, segsBBox, sessionAsWalk, writeLocal, type ActiveSession } from './session';
import { SightController } from './sightController';

/** Left on `window.__wl` by the boot script, src/page/boot.js. */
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
/** Location refused in the iPhone app: the demo walk asks for none. */
const LOCATION_OFF =
  '<b>Location is off for Mr. Sparkles.</b> It lights up the streets you walk, so it needs to know where you are; that never leaves this iPhone.<br>' +
  '<a href="app-settings:"><b>Open Settings</b></a> → Location → <b>While Using the App</b>, and keep Precise Location on.';

export async function startApp(): Promise<void> {
  const params = new URLSearchParams(location.search);
  // Only the iPhone app walks for real, with native GPS that goes on with the screen locked; a
  // browser walks the demo (ADR 0013). The boot script, src/page/boot.js, decides it before first paint.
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

  // ---- State ----
  const progress = new Progress();
  const graph = new StreetGraph();
  const motion = new Motion();
  /** Unlocked blocks of the loaded tiles, with when they were lit. */
  const litBlocks = new Map<string, number>();
  let walks: WalkRecord[] = [];
  /** The share image of the last walk's summary (ADR 0030). */
  let card: Promise<File> | null = null;
  let session: ActiveSession | null = null;
  let stopWatch: (() => void) | null = null;
  let ready = false;
  const rideSignal = new RideSignal();
  const stand = new Stand();
  let revealTimer = 0;
  let sessionTimer = 0;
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
  const lighting = createLighting({
    theme, view, graph, progress, sight, storage, litBlocks, solidSince,
    walk: () => session, where: () => motion.position ?? here, save: persistSession,
  });
  const drawing = createDrawing({
    view, graph, sight, motion, stand, rideSignal, splash,
    walk: () => session, here: () => here, slide: () => boot.slide, looked: queueSeen,
  });
  lighting.refreshNames(true);
  ready = true;
  // Tiles that arrived while the records loaded.
  const early = [...graph.blocks.values()];
  lighting.relight(early);
  if (early.length) lighting.mendSoon(bboxOfCoords(early.flatMap((b) => b.bbox)));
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

  /** The seen memory changes with every look: saved every few seconds, not every look. */
  function queueSeen(): void {
    if (!seenTimer && sight.hasSaves) seenTimer = window.setTimeout(() => void flushSeen(), 5000);
  }
  async function flushSeen(): Promise<void> {
    clearTimeout(seenTimer);
    seenTimer = 0;
    const saves = sight.takeSaves();
    const { tiles: t, houses } = saves;
    try {
      await Promise.all([
        t.length ? storage.putMany('seen', t) : null,
        houses.length ? storage.putMany('seenHouses', houses) : null,
      ]);
    } catch (e) {
      // Kept for the next save; what you saw is never worth losing the walk over.
      console.warn('Could not save what you saw', e);
      sight.giveBack(saves);
    }
  }

  const saveNow = () => {
    void lighting.flush();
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

  // ---- Streets and houses arriving ----
  function onTile(t: GraphTile): void {
    const added = graph.addTile(t.key, t.blocks, t.houses);
    if (!ready) return;
    lighting.relight(added);
    sight.tileArrived();
    queueSeen();
    lighting.tileArrived(t);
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
      lighting.step(from, to, verdict.radiusM);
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
    drawing.moved(far);
    posSavedAt = 0;
    savePos(fix);
    if (!view.isArmed) view.arm();
    tiles.ensureAround(fix.lon, fix.lat);
    splash.message(null);
    // Nearby, he floats over and the camera with him.
    if (far) {
      view.map.jumpTo({ center: [fix.lon, fix.lat], zoom: CONFIG.waitZoom, padding: waitPadding() });
    }
    splash.overMap(true);
  }

  function onFirstFix(fix: Fix): void {
    // The switch has turned his flashlight on already: the walk starts with the beam where it points.
    if (splash.waiting && drawing.aim !== null) {
      motion.face(drawing.aim, performance.now());
      sight.face(drawing.aim);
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
    drawing.quiet();
    view.puck.riding(false);
    view.puck.faint = false;
    motion.reset();
    view.puck.set(null);
    view.fog.setLantern(null);
    sight.stop();
  }

  function startWalk(): void {
    if (session || !ready) return;
    boot.tapped ||= Date.now();
    splash.message(null);
    splash.busy(true);
    const t = provider.now();
    session = newSession(t);
    lighting.start();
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
    view.setWalk([]);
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
    lighting.finish();
    const s = session;
    session = null;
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
    await Promise.all([lighting.flush(), flushSeen()]);
    await storage.delete('meta', 'activeSession');
    provider.reset?.();
    hud.hideAll();
    if (showSummary) {
      const badge = kept ? badgeOf(rec, before, progress.streetsMet) : null;
      splash.summary({ walk: rec, badge, streets: progress.streetsMet });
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
    lighting.drop();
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

  /** Above the summary, the walk itself: pull back to all of it, its streets brighter than the rest. */
  function frameWalk(s: ActiveSession): void {
    view.setWalk([...progress.lit.values()].filter((p) => p.lastWalk === s.id));
    const box = segsBBox(s.segs);
    if (!box) return;
    const [w, so, e, n] = box;
    // Between the settings button and the summary, clear of the card's fade.
    const h = view.map.getContainer().clientHeight;
    const gear = document.getElementById('wl-set-open')!.getBoundingClientRect().bottom;
    const cardTop = document.querySelector('.wl-card')?.getBoundingClientRect().top ?? h * 0.45;
    // The map adds this to what it keeps free already, and the screen before a walk may have left some.
    view.map.setPadding(NO_PADDING);
    view.map.fitBounds([[w, so], [e, n]], {
      padding: { top: Math.max(48, gear + 12), bottom: Math.max(40, Math.round(h - cardTop + 56)), left: 32, right: 32 },
      maxZoom: 16.5,
      duration: 1400,
      essential: true,
    });
  }

  drawing.start();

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
    lighting.replay();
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
        walkBlocks: lighting.walkBlocks.size,
        houses: graph.houses.size,
        housesLit: progress.housesLit,
        piecesLit: progress.piecesLit,
        streets: progress.streetNames(),
        fog: view.fog.stats,
        seen: {
          tiles: sight.memory.grid.tiles.size,
          houses: sight.memory.houses.size,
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
