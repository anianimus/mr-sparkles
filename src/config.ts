/** Tunable numbers for tracking, lighting, the camera and step estimates. No colours here: see theme.ts. */
export const CONFIG = {
  /** Target length of one street piece, in metres. */
  pieceLengthM: 20,

  /** Fixes with a worse accuracy than this (metres) are ignored. */
  maxAccuracyM: 35,
  /**
   * How far off a walked step may be: the GPS accuracy, and never less than a street's sidewalk
   * plus the error a phone has between tall houses.
   */
  radiusFactor: 1,
  radiusMinM: 15,
  radiusMaxM: 25,

  /** A walked position may belong to any street within this distance (metres); see core/pathMatch.ts. */
  walkAlongRadiusM: 25,
  /** A way along the streets that is this much (m) longer or shorter than the way walked is e times less likely. */
  matchDetourM: 5,
  /** What it costs to go on where no street leads on. Ways this much unlikelier than the best are dropped. */
  matchHopCost: 10,
  /** What you walked lights once any other way is this much less likely. Lower is sooner, but lights more wrong streets. */
  matchSureCost: 3,
  /** What you walked lights at the latest this far (m) behind you, even where it could be two streets. */
  matchLagM: 40,
  /** Walking off the streets for longer than this (m), the line ends, and a new one starts at the next street. */
  matchOffM: 150,
  /** Steps left out by the filter (a jump, a short burst of speed) are walked over up to this far (m). */
  matchBridgeM: 25,
  /** Streets whose lines come this close (m) meet: the tiles round and simplify them. */
  joinM: 4,
  /** A street end that meets nothing leads to the nearest street this close (m): the map leaves sidewalks out. */
  linkM: 18,

  /** A hole in the line of an earlier walk is mended up to this length (m); see core/mend.ts. */
  mendMaxM: 150,
  /** Both sides of it lit within this time: one walk went from one to the other, at `gapWalkMaxMps` at most. */
  mendMaxMs: 5 * 60_000,
  /** Lit further apart, they are the lines of two walks: those meet when they are this close (m). */
  mendOtherM: 40,

  /** Share of a ~20 m piece that must be walked along before that piece lights on its own. */
  pieceLightFraction: 0.4,
  /** Even a short piece needs this much walked-along length (or its whole length, if shorter). */
  pieceMinCoverM: 6,
  /** Share of a block's length that must be walked along before the whole block unlocks. */
  blockUnlockFraction: 0.5,
  /** Even a tiny block needs this much walked-along length (or its whole length, if shorter). */
  blockMinCoverM: 8,
  /** A block is also cut at least this often (m), so long ways unlock in stages. */
  maxBlockLengthM: 160,

  /** Houses whose outline comes within this distance (m) of an unlocked block light their windows. */
  houseRadiusM: 20,
  /** A block loaded from the map counts as lit when this share of it runs along lit streets. */
  relightFraction: 0.7,

  /** Straight-line speed over the speed window above this (m/s) means a vehicle: nothing lights. */
  walkMaxSpeedMps: 4,
  /** A single hop faster than this (m/s) that is larger than the GPS noise is a glitch. */
  jumpMaxSpeedMps: 7,
  /** Window used to judge sustained speed. */
  speedWindowMs: 20_000,
  /** The window must span at least this long before it can call "vehicle". */
  minWindowMs: 8_000,
  /**
   * No usable fix for longer than the speed window: you walked from the last place to the next only
   * if it is at most this far (m) and this fast (m/s), straight on. Otherwise a new chain starts.
   */
  gapWalkMaxM: 300,
  gapWalkMaxMps: 2,
  /** After this many glitches in a row, trust the new position. */
  rejectStreakReset: 5,
  /** Moves shorter than clamp(accuracy * 0.5, min, max) are treated as standing still (no distance). */
  minMoveMinM: 3,
  minMoveMaxM: 10,

  /** A walk shorter than this (and lighting nothing) is not saved. */
  minSavedWalkM: 50,

  /** Average adult walking step, metres. Steps are estimated as distance / this. */
  stepLengthM: 0.75,

  /** Zoom the camera settles on while walking. */
  walkZoom: 17,
  /** Zoom before a walk: more of the streets around (ADR 0040). */
  waitZoom: 16,
  /** After you pan the map away, the camera comes back to you this long after you let go (ms). */
  followResumeMs: 9000,
  /** Farther than this (m) from you, the camera flies back instead of sliding. */
  followFlyM: 600,
} as const;

export type Config = typeof CONFIG;
