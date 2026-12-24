import { describe, expect, it } from 'vitest';
import { bboxOfCoords, metresPerDegree } from '../geo/geo';
import { GridIndex } from '../geo/spatialIndex';
import type { Block } from './blocks';
import { waysFrom } from './ways';

// A made-up crossing near Sheridan Square, New York, in ground metres (x east, y north).
const LON0 = -74.0028, LAT0 = 40.7336, M = metresPerDegree(LAT0);
const pt = (x: number, y: number) => [LON0 + x / M.lon, LAT0 + y / M.lat];

function streets(...lines: [kind: Block['kind'], ...xy: number[][]][]): GridIndex<Block> {
  const index = new GridIndex<Block>();
  lines.forEach(([kind, a, b], i) => {
    const coords = [...pt(a[0], a[1]), ...pt(b[0], b[1])];
    index.insert({
      id: `b${i}`, way: `b${i}`, name: null, hw: 'minor', kind, pieces: [], coords,
      lenM: Math.hypot(b[0] - a[0], b[1] - a[1]), bbox: bboxOfCoords(coords),
    });
  });
  return index;
}
const at = (index: GridIndex<Block>, x: number, y: number) => {
  const [lon, lat] = pt(x, y);
  return waysFrom(index, lon, lat).map((h) => Math.round(h) % 360);
};

describe('waysFrom', () => {
  const corner = streets(
    ['road', [-60, 0], [0, 0]], ['road', [0, 0], [0, 60]], ['road', [1, 0], [60, 0]],
    ['side', [0, 0], [50, -50]], // a sidewalk crossing the corner
  );

  it('looks down every street that meets at a corner, and at no sidewalk', () => {
    expect(at(corner, 0, 0)).toEqual([0, 90, 270]);
  });

  it('looks both ways along a street, from beside it too, and not down the next one', () => {
    expect(at(corner, -35, 6)).toEqual([90, 270]);
  });

  it('counts a path beside a road as the same way', () => {
    expect(at(streets(['road', [-60, 0], [60, 0]], ['path', [-60, 3], [60, 3]]), 0, 0)).toEqual([90, 270]);
  });

  it('has nowhere to look before the streets are there, or far from any', () => {
    expect(at(streets(), 0, 0)).toEqual([]);
    expect(at(corner, -60, 80)).toEqual([]);
  });
});
