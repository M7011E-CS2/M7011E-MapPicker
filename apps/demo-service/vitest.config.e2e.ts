import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // The e2e tests start a real Postgres in Docker (Testcontainers): the first run pulls the image.
    hookTimeout: 180_000,
    testTimeout: 30_000,
  },
});
