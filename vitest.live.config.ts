import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: [
      'src/**/*.live.test.ts',
      'src/**/*.live.test.tsx'
    ],
    exclude: configDefaults.exclude,
    alias: {
      '@dimforge/rapier3d': '@dimforge/rapier3d-compat'
    },
    testTimeout: 60_000,
    hookTimeout: 10_000
  }
});
