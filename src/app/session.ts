import { newFilterState, type FilterState } from '../core/gpsFilter';
import type { Fix, WalkRecord } from '../core/types';
import type { BBox } from '../geo/geo';

/** The walk in progress. Saved as it goes, so a reload mid-walk carries on. */
export interface ActiveSession {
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

export function newSession(t: number): ActiveSession {
  return {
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
}

export function sessionAsWalk(s: ActiveSession, now: number): WalkRecord {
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
export function segsBBox(g: readonly number[]): BBox | null {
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

export function readJson<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null;
  } catch {
    return null;
  }
}

export function writeLocal(key: string, value: unknown): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
  } catch {
    /* private mode: the app still works, it just forgets */
  }
}
