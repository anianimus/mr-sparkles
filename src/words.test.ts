import { expect, it } from 'vitest';

/** Everything a walker or an agent reads here, but the records and AGENTS.md, which name the phrase to forbid it. */
const TEXTS = import.meta.glob<string>(
  ['/index.html', '/landing-page/*.html', '/src/**/*.ts', '/scripts/*', '/ios/App/App/*.swift', '/ios/App/App/Info.plist', '/capacitor.config.ts', '/README.md', '/docs/*.md'],
  { query: '?raw', import: 'default', eager: true },
);

const files = Object.keys(TEXTS);

it('reads the texts', () => {
  for (const f of ['/index.html', '/landing-page/index.html', '/src/app/app.ts', '/ios/App/App/Info.plist', '/capacitor.config.ts', '/README.md', '/docs/guide.md', '/docs/brief.md'])
    expect(files).toContain(f);
});

// Words may be split by a line break and a comment's star.
it('never says the phrase that ADR 0037 forbids', () => {
  expect(files.filter((f) => /\bfor[\s*/]+good\b/i.test(TEXTS[f]))).toEqual([]);
});

it('writes the name with its dot (ADR 0038)', () => {
  expect(files.filter((f) => /\bMr[\s*/]+Sparkles/.test(TEXTS[f]))).toEqual([]);
});
