import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Block } from '../core/blocks';
import type { Fix } from '../core/types';
import { bboxOfCoords, metresPerDegree } from '../geo/geo';
import { GridIndex } from '../geo/spatialIndex';
import { createSimLocation, MOMENTS, nextBlock } from './simLocation';

// A made-up crossing near Sheridan Square, New York, in ground metres (x east, y north).
const LON0 = -74.0028, LAT0 = 40.7336, M = metresPerDegree(LAT0);
const pt = (x: number, y: number) => [LON0 + x / M.lon, LAT0 + y / M.lat];
const toX = (lon: number) => (lon - LON0) * M.lon;
const toY = (lat: number) => (lat - LAT0) * M.lat;

function block(id: string, ...xy: number[][]): Block {
  const coords = xy.flatMap(([x, y]) => pt(x, y));
  return { id, way: id, name: null, hw: 'minor', kind: 'road', pieces: [], coords, lenM: 50, bbox: bboxOfCoords(coords) };
}

/** Where a leg ends, rounded to metres. */
function end(leg: number[] | null): string {
  if (!leg) return 'none';
  return `${Math.round(toX(leg[leg.length - 2]))},${Math.round(toY(leg[leg.length - 1]))}`;
}

describe('nextBlock', () => {
  // The walker came from the west along "came" and stands at the crossing, heading east.
  const index = new GridIndex<Block>();
  for (const b of [
    block('came', [-50, 0], [0, 0]),
    block('north', [0, 0], [0, 50]),
    block('east', [1, 0], [50, 0]), // starts a metre off the crossing, as tile lines sometimes do
    block('south', [0, -50], [0, 0]), // drawn towards the crossing: the walk takes it backwards
  ]) index.insert(b);
  const rs = [0, 0.3, 0.6, 0.99];

  it('takes an unlit block ahead, never back', () => {
    const lit = new Set(['came', 'north']);
    const ends = new Set(rs.map((r) => end(nextBlock(index, LON0, LAT0, 90, (b) => lit.has(b.id), r))));
    expect(ends).toEqual(new Set(['50,0', '0,-50']));
  });

  it('takes any block ahead when all are lit', () => {
    const ends = new Set(rs.map((r) => end(nextBlock(index, LON0, LAT0, 90, () => true, r))));
    expect(ends.has('-50,0')).toBe(false);
    expect(ends.size).toBeGreaterThan(1);
  });

  it('turns back only where the street ends', () => {
    const deadEnd = new GridIndex<Block>();
    deadEnd.insert(block('came', [-50, 0], [0, 0]));
    expect(end(nextBlock(deadEnd, LON0, LAT0, 90, () => true, 0.5))).toBe('-50,0');
  });

  it('waits where no block is loaded', () => {
    expect(nextBlock(new GridIndex<Block>(), LON0, LAT0, 90, () => false, 0.5)).toBeNull();
  });
});

describe('createSimLocation', () => {
  afterEach(() => vi.useRealTimers());

  it('keeps walking past the end of its route', async () => {
    vi.useFakeTimers();
    // A 5 m route, then legs of 20 m east from wherever the last one ended.
    const route = [...pt(0, 0), ...pt(5, 0)];
    const sim = createSimLocation(10, route, (lon, lat) => [lon, lat, lon + 20 / M.lon, lat]);
    const fixes: Fix[] = [];
    const stop = sim.watch((f) => fixes.push(f), () => {});
    await Promise.resolve();
    vi.advanceTimersByTime(4000); // 40 steps of ~1.4 m
    stop();
    const last = fixes[fixes.length - 1];
    expect(last.speed).toBeGreaterThan(0);
    expect(toX(last.lon)).toBeGreaterThan(45);
  });

  it('with Auto, stands, rides and loses its signal in its windows, so Mr. Sparkles shows them', async () => {
    vi.useFakeTimers();
    // A 2 km route east: it never ends in this test.
    const sim = createSimLocation(10, [...pt(0, 0), ...pt(2000, 0)]);
    sim.moment = 'auto';
    const fixes: Fix[] = [];
    const errors: string[] = [];
    const stop = sim.watch((f) => fixes.push(f), (e) => errors.push(e.kind));
    await Promise.resolve();
    vi.advanceTimersByTime(26_000); // 260 steps
    stop();
    // The fix of step i of the clock, a second apart (the first comes at once); none while lost.
    const at = (i: number) => fixes.find((f) => Math.round((f.t - fixes[0].t) / 1000) === i)!;
    const mid = ([a, b]: readonly [number, number]) => Math.floor((a + b) / 2);
    expect(at(mid(MOMENTS.stand)).speed).toBe(0);
    expect(toX(at(MOMENTS.stand[1] - 1).lon)).toBeCloseTo(toX(at(MOMENTS.stand[0] + 1).lon), -1);
    expect(at(mid(MOMENTS.ride)).speed).toBeGreaterThan(6);
    expect(at(mid(MOMENTS.weak)).acc).toBeGreaterThan(35);
    expect(at(MOMENTS.weak[0] - 2).acc).toBeLessThan(35);
    expect(at(30).speed).toBeCloseTo(1.4, 5);
    // Lost: a timeout each silent step, and it walks on, so the next fix glides on (under 10 s).
    expect(at(mid(MOMENTS.lost))).toBeUndefined();
    expect(errors).toEqual(Array(MOMENTS.lost[1] - MOMENTS.lost[0]).fill('timeout'));
    const gap = fixes.findIndex((f, i) => i > 0 && f.t - fixes[i - 1].t > 1500);
    expect(fixes[gap].t - fixes[gap - 1].t).toBeLessThan(10_000);
    expect(toX(fixes[gap].lon) - toX(fixes[gap - 1].lon)).toBeGreaterThan(7);
  });

  it('only walks by default, and holds the moment the buttons pick', async () => {
    vi.useFakeTimers();
    // A 2 km route east: it never ends in this test.
    const sim = createSimLocation(10, [...pt(0, 0), ...pt(2000, 0)]);
    const fixes: Fix[] = [];
    let errors = 0;
    expect(sim.moment).toBe('walk');
    const stop = sim.watch((f) => fixes.push(f), () => errors++);
    await Promise.resolve();
    /** Holds `m` for `steps` steps of the clock; the fixes it sent. */
    const run = (m: typeof sim.moment, steps = 20) => {
      sim.moment = m;
      fixes.length = errors = 0;
      vi.advanceTimersByTime(steps * 100);
      return fixes;
    };
    // Through Auto's first stand (steps 60 to 75), it walks on.
    expect(run('walk', 80).every((f) => f.speed === 1.4)).toBe(true);
    expect(errors).toBe(0);
    expect(run('stand').every((f) => f.speed === 0)).toBe(true);
    expect(run('ride').every((f) => f.speed! > 6)).toBe(true);
    expect(run('weak').every((f) => f.acc > 35)).toBe(true);
    expect([run('lost').length, errors]).toEqual([0, 20]);
    expect(sim.moment).toBe('lost');
    stop();
  });

  it('waits where it is with No GPS, so the signal comes back where it went', async () => {
    vi.useFakeTimers();
    const sim = createSimLocation(10, [...pt(0, 0), ...pt(2000, 0)]);
    const fixes: Fix[] = [];
    const stop = sim.watch((f) => fixes.push(f), () => {});
    await Promise.resolve();
    vi.advanceTimersByTime(500);
    const before = toX(fixes[fixes.length - 1].lon);
    sim.moment = 'lost';
    vi.advanceTimersByTime(3000);
    sim.moment = 'walk';
    vi.advanceTimersByTime(100);
    stop();
    expect(toX(fixes[fixes.length - 1].lon) - before).toBeLessThan(10); // walking on: 40 m
  });

  it('wanders from the start instead of the route once something is lit', async () => {
    vi.useFakeTimers();
    // A 50 m route east; legs go 20 m north from wherever the last one ended.
    const route = [...pt(0, 0), ...pt(50, 0)];
    const sim = createSimLocation(10, route, (lon, lat) => [lon, lat, lon, lat + 20 / M.lat], () => false);
    const fixes: Fix[] = [];
    const stop = sim.watch((f) => fixes.push(f), () => {});
    await Promise.resolve();
    vi.advanceTimersByTime(1000); // 10 steps of ~1.4 m
    stop();
    const last = fixes[fixes.length - 1];
    expect(toY(last.lat)).toBeGreaterThan(8);
    expect(Math.abs(toX(last.lon))).toBeLessThan(4);
  });
});
