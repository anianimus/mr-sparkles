import { expect, it } from 'vitest';

/** Agents pay for every line they read, again on every step after it (ADR 0041). In characters. */
const LIMITS: [RegExp, number][] = [
  [/^\/AGENTS\.md$/, 8_000],
  [/^\/docs\/adr\//, 8_000],
  [/^\/(index\.html|src\/(?!.*\.test\.ts$))/, 30_000],
];

const FILES = import.meta.glob<string>(
  ['/AGENTS.md', '/README.md', '/docs/**/*.md', '/index.html', '/landing-page/*.html', '/src/**/*.{ts,css,js}', '/scripts/*', '/ios/App/App/*.swift', '/*.config.ts', '/.github/workflows/*.yml'],
  { query: '?raw', import: 'default', eager: true },
);

it('keeps the files small enough to read', () => {
  expect(Object.keys(FILES).filter((f) => !FILES[f])).toEqual([]);
  for (const [files] of LIMITS) expect(Object.keys(FILES).some((f) => files.test(f))).toBe(true);
  const long = Object.entries(FILES).filter(([f, text]) => LIMITS.some(([files, max]) => files.test(f) && text.length > max));
  expect(long.map(([f, text]) => `${f}: ${text.length}`)).toEqual([]);
});

it('cites only decisions that are in force', () => {
  const inForce = new Set(Object.entries(FILES).flatMap(([f, text]) => (f.startsWith('/docs/adr/') ? [...text.matchAll(/^## (\d{4}) /gm)].map((m) => m[1]) : [])));
  // A list may be split by a line break and a comment's star.
  const cited = Object.entries(FILES).flatMap(([f, text]) => [...text.matchAll(/\bADRs?[\s*/]+(\d{4})/g)].map((m) => [f, m[1]]));
  expect(cited.length).toBeGreaterThan(50);
  expect(cited.filter(([, n]) => !inForce.has(n))).toEqual([]);
});
