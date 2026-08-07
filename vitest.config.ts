import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
    // Without this, vitest stubs ALL .css imports to '' — including ?raw ones,
    // which md-print.ts relies on to inline the print stylesheet.
    css: true,
  },
})
