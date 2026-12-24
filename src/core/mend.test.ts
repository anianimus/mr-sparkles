import { describe, expect, it } from 'vitest';
import { metresPerDegree, type BBox } from '../geo/geo';
import { splitWay } from '../geo/pieces';
import { Blocks } from './blocks';
import { mend } from './mend';
import { Progress } from './progress';

const lat0 = 40.734, lon0 = -74.003;
const m = metresPerDegree(lat0);
const p = (x: number, y: number): [number, number] => [lon0 + x / m.lon, lat0 + y / m.lat];
const area: BBox = [...p(-500, -500), ...p(500, 500)];
const MIN = 60_000;

/** Two streets side by side, 15 m apart, and one across at x=200. */
function setUp() {
  const blocks = new Blocks();
  const progress = new Progress();
  const add = (id: string, from: [number, number], to: [number, number]) => {
    const way = { id, name: id, highway: 'residential', kind: 'road' as const, coords: [...p(...from), ...p(...to)] };
    blocks.add(way, splitWay(way));
  };
  add('a', [0, 0], [200, 0]);
  add('b', [0, 15], [200, 15]);
  add('c', [200, 0], [200, 200]);
  const light = (ids: string[], walk: string, at: number) =>
    progress.apply(ids.map((id) => blocks.blockOf(id)!.pieces.find((q) => q.id === id)!), walk, at);
  /** Mends everything; gives what it lit. */
  const run = (before?: number) => {
    const lit: string[] = [];
    for (const { pieces, beside } of mend(progress, blocks, area, before)) {
      lit.push(...progress.apply(pieces, beside.lastWalk, beside.litAt).newPieces.map((q) => (q.hw === 'join' ? 'join' : q.id)));
    }
    return lit.sort();
  };
  return { progress, light, run };
}

describe('mend', () => {
  it('closes a hole in the line of one walk, once', () => {
    const { light, run, progress } = setUp();
    light(['a:0', 'a:1'], 'w1', MIN);
    light(['a:6', 'a:7'], 'w1', 3 * MIN);
    expect(run()).toEqual(['a:2', 'a:3', 'a:4', 'a:5']);
    expect(progress.lit.get('a:3')).toMatchObject({ lastWalk: 'w1', visits: 1 });
    expect(run()).toEqual([]);
  });

  it('goes round a corner, and over to the line on the other side of the street', () => {
    const { light, run } = setUp();
    light(['a:0', 'a:1'], 'w1', MIN);
    light(['b:5', 'b:6', 'b:7'], 'w1', 3 * MIN);
    light(['a:9'], 'w1', 4 * MIN);
    light(['c:2'], 'w1', 5 * MIN);
    const lit = run();
    expect(lit).toEqual(expect.arrayContaining(['a:2', 'a:3', 'c:0', 'c:1', 'join']));
    expect(run()).toEqual([]);
  });

  it('leaves the way of a ride dark', () => {
    const { light, run } = setUp();
    light(['a:0'], 'w1', MIN);
    light(['a:6'], 'w1', MIN + 15_000);
    expect(run()).toEqual([]);
  });

  it('but not the way of a walk that lit all at once later', () => {
    const { light, run } = setUp();
    light(['a:0', 'c:0', 'c:1', 'c:2', 'c:3', 'c:4', 'c:5', 'c:6', 'c:7', 'c:8', 'c:9', 'b:8', 'b:9'], 'w1', MIN);
    light(['a:6'], 'w1', MIN + 15_000);
    expect(run()).toEqual(expect.arrayContaining(['a:1', 'a:2', 'a:3', 'a:4', 'a:5']));
  });

  it('leaves the space between two walks dark', () => {
    const { light, run } = setUp();
    light(['a:0'], 'w1', MIN);
    light(['a:6'], 'w2', 600 * MIN);
    expect(run()).toEqual([]);
  });

  it('leaves what lit since whole lines light alone', () => {
    const { light, run } = setUp();
    light(['a:0', 'a:1'], 'w1', 10 * MIN);
    light(['a:6'], 'w1', 12 * MIN);
    expect(run(5 * MIN)).toEqual([]);
  });
});
