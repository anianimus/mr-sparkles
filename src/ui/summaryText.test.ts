import { describe, expect, it } from 'vitest';
import { badgeOf, fullMoon, noteOf, type WalkLike } from './summaryText';

const walk = (newStreets: string[], newPieces = newStreets.length * 4, distanceM = 1570) => ({
  distanceM,
  newPieces,
  newStreets,
});

describe('noteOf', () => {
  it('counts the streets so far, unless this walk lit them all', () => {
    expect(noteOf(walk(['Bank Street', 'Jane Street']), 1204)).toBe('1,204 streets lit so far');
    expect(noteOf(walk(['Bank Street', 'Jane Street']), 2)).toBe('');
  });

  it('speaks of stretches when no new street was lit', () => {
    expect(noteOf(walk([], 6), 12)).toBe('New stretches of street on your map.');
  });

  it('says why nothing lit up', () => {
    expect(noteOf(walk([], 0, 20), 12)).toBe('Walk along a street to light it.');
    expect(noteOf(walk([], 0, 900), 12)).toBe('All of it was lit already. Try a new street next time.');
  });
});

describe('badgeOf', () => {
  const day = (d: number, h = 12) => new Date(2026, 10, d, h).getTime();
  const w = (startedAt: number, distanceM = 1000, streets = 1): WalkLike => ({
    startedAt,
    distanceM,
    newStreets: Array.from({ length: streets }, (_, i) => `Street ${i}`),
  });
  const before = [w(day(1), 2000, 3), w(day(5), 2000, 3)];

  it('names the first walk, then milestones, then bests, then a streak', () => {
    expect(badgeOf(w(day(9)), [], 1)).toBe('Your first walk');
    expect(badgeOf(w(day(9), 1000, 4), before, 101)).toBe('Your 100th street');
    expect(badgeOf(w(day(9)), Array.from({ length: 9 }, (_, i) => w(day(i + 1), 2000, 3)), 40)).toBe('Your 10th walk');
    expect(badgeOf(w(day(9), 1000, 4), before, 30)).toBe('Most new streets in one walk');
    expect(badgeOf(w(day(9), 2500, 1), before, 30)).toBe('Your longest walk yet');
    expect(badgeOf(w(day(7)), [...before, w(day(6), 2000, 3), w(day(5, 8), 2000, 3)], 30)).toBe('3 days in a row');
    expect(badgeOf(w(day(9)), before, 30)).toBeNull();
  });

  it('counts no bests before the third walk', () => {
    expect(badgeOf(w(day(9), 9000, 9), [w(day(1))], 20)).toBeNull();
  });

  it('finds the full moon, and names it only at night', () => {
    // A full moon: 2024-01-25 17:54 UTC.
    expect(fullMoon(Date.UTC(2024, 0, 25, 17, 54))).toBe(true);
    expect(fullMoon(Date.UTC(2024, 0, 18, 17, 54))).toBe(false);
    expect(badgeOf(w(new Date(2024, 0, 25, 21).getTime()), before, 30)).toBe('A walk under the full moon');
    expect(badgeOf(w(new Date(2024, 0, 25, 12).getTime()), before, 30)).toBeNull();
  });
});
