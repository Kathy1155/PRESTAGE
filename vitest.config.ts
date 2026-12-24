import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: { include: ['{shared,frontend,backend}/**/*.test.ts'], environment: 'node' },
});
