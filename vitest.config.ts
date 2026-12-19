import { defineConfig } from 'vitest/config';

// Unit tests for the frontend's pure logic, co-located as src/**/*.test.ts.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
