import { defineConfig } from '@playwright/test'

// Playwright starts the dev server the README documents and stops it again,
// unless one is already running on the machine.
export default defineConfig({
  testDir: '.',
  // Bun's runner claims *.test.* and *.spec.*, so this check uses its own name.
  testMatch: '*.e2e.ts',
  timeout: 30_000,
  use: { baseURL: 'http://127.0.0.1:3000' },
  webServer: {
    command: 'bun run dev',
    cwd: '../..',
    url: 'http://127.0.0.1:3000',
    reuseExistingServer: true,
    timeout: 60_000,
  },
})
