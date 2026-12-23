import { expect, it } from 'vitest';

/** Everything a walker or an agent reads here, but the records and AGENTS.md, which name the phrase to forbid it. */
const TEXTS = import.meta.glob<string>(
  ['/index.html', '/walk/*.html', '/src/**/*.ts', '/scripts/*', '/ios/App/App/*.swift', '/README.md', '/docs/*.md'],
  { query: '?raw', import: 'default', eager: true },
);

it('never says the phrase that ADR 0037 forbids', () => {
  const files = Object.keys(TEXTS);
  for (const f of ['/index.html', '/walk/index.html', '/src/app/app.ts', '/README.md', '/docs/guide.md']) expect(files).toContain(f);
  // Words may be split by a line break and a comment's star.
  expect(files.filter((f) => /\bfor[\s*/]+good\b/i.test(TEXTS[f]))).toEqual([]);
});
