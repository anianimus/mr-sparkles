import { expect, it } from 'vitest';
import type { Building } from '../core/types';
import { StreetGraph } from './graph';

const house = (id: string, lon: number, lat: number): Building => {
  const coords = [lon, lat, lon + 1e-4, lat, lon + 1e-4, lat + 1e-4, lon, lat];
  return { id, coords, bbox: [lon, lat, lon + 1e-4, lat + 1e-4] };
};

it('adds the houses with their tile once, and drops them with it', () => {
  const g = new StreetGraph();
  g.addTile('14/1/1', [], [house('a', -74.004, 40.733), house('b', -74.003, 40.734)]);
  g.addTile('14/2/1', [], [house('c', -73.984, 40.733)]);
  expect(g.houses.size).toBe(3);
  // A tile already loaded adds nothing.
  const v = g.version;
  g.addTile('14/1/1', [], [house('z', -74.004, 40.733)]);
  expect(g.version).toBe(v);
  g.removeTile('14/1/1');
  expect(g.version).toBeGreaterThan(v);
  expect([...g.houses.values()].map((h) => h.id)).toEqual(['c']);
});

it('keeps a house another tile still holds', () => {
  const g = new StreetGraph();
  const h = house('twice', -74.004, 40.733);
  g.addTile('14/1/1', [], [h]);
  g.addTile('14/2/1', [], [{ ...h }]);
  g.removeTile('14/2/1');
  expect(g.houses.get('twice')).toBe(h);
  g.removeTile('14/1/1');
  expect(g.houses.size).toBe(0);
});
