import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/**/*.test.ts', 'modules/**/*.test.ts', 'apps/**/*.test.{ts,tsx}'],
    environment: 'node',
    // The UI tests render whole layouts; under full parallel load (and on CI runners) the
    // default 5 s is too short. Same value the maintainer used locally (--testTimeout=90000).
    testTimeout: 90_000,
    // The demo data the apps import is generated, not committed (beispiele-bundle.mjs).
    globalSetup: ['./vitest.global-setup.ts'],
  },
});
