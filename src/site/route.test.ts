import { describe, expect, it } from 'vitest';
import page from '../../walk/index.html?raw';
import { cumulative, pointAt, projSeg } from '../data/tileParse';
import { nightTheme } from '../theme';
import city from './city.json';
import { START, WALK } from './route';

const offStreet = (x: number, y: number) => {
  let best = Infinity;
  for (const s of city.streets) {
    for (let i = 2; i < s.length; i += 2) best = Math.min(best, projSeg(10 * x, 10 * y, s[i - 2], s[i - 1], s[i], s[i + 1])[0]);
  }
  return Math.sqrt(best) / 10;
};

describe('the walk of the website', () => {
  it('ends on a page in his own colours, which the canvas paints too', () => {
    expect(page).toContain(`--him: ${nightTheme.puck.body};`);
    expect(page).toContain(`--eye: ${nightTheme.puck.eye};`);
  });

  it('stays on the stored streets, but for the 40 m square it crosses on Bank Street', () => {
    const pts = [...START, ...WALK.flatMap((l) => l.to)], cum = cumulative(pts);
    let crossing = 0;
    for (let d = 0; d <= cum[cum.length - 1]; d += 5) {
      const [x, y] = pointAt(pts, cum, d);
      crossing = offStreet(x, y) < 3 ? 0 : crossing + 5;
      expect(crossing, `${d} m along, at ${Math.round(x)}, ${Math.round(y)}`).toBeLessThanOrEqual(40);
    }
  });

  it('writes each line along a street that is long and straight enough', () => {
    let from = [...START];
    for (const l of WALK) {
      const [bx, by] = l.to.slice(-2);
      if (l.says) {
        expect(Math.hypot(bx - from[0], by - from[1]), l.street).toBeGreaterThan(200);
        for (let i = 0; i < l.to.length; i += 2) expect(Math.sqrt(projSeg(l.to[i], l.to[i + 1], from[0], from[1], bx, by)[0]), l.street).toBeLessThan(6);
      }
      from = [bx, by];
    }
    expect(WALK.flatMap((l) => l.says ?? []).join(' ')).toBe('Walk a new street and your map lights up');
  });
});
