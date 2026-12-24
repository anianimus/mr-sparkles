import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    // Vitest hands out empty CSS files otherwise, and src/words.test.ts and src/size.test.ts read them.
    css: true,
  },
});
