import { configDefaults, defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    // Candidate suites are input fixtures executed by their pinned runner.
    exclude: [...configDefaults.exclude, 'fixtures/billing/**'],
  },
})
