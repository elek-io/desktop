import { defineConfig } from '@playwright/test';

/**
 * The specs that read or write the app's own source under `src`.
 *
 * Each writes a probe file there and runs the project's own type check, lint
 * or catalog check over all of it, so two of them at once would read each
 * other's probe. They run in a Playwright project of their own, which takes
 * one worker, beside the specs that drive the app.
 */
const sourceSpecs = [
  '**/field-registry.spec.ts',
  '**/form-typing.spec.ts',
  '**/i18n-catalog.spec.ts',
  '**/linting.spec.ts',
  '**/refusal-words.spec.ts',
  '**/sync-causes.spec.ts',
];

/**
 * Playwright configuration for Electron E2E testing
 * @see https://playwright.dev/docs/test-configuration
 */
export default defineConfig({
  testDir: './tests/specs',
  // Every test launches its own app instance against data directories of its
  // own, so the tests of one file run at once as well. How many run at once is
  // Playwright's default of half the machine's cores, or whatever --workers
  // passes in
  fullyParallel: true,
  reporter: 'html',
  // Matches Playwright's default. Pinned so the relationship to the fixture's
  // 20s firstWindow timeout, which must stay below it, stays visible
  timeout: 30000,

  // Fail the build on CI if you accidentally left test.only in the source code.
  forbidOnly: !!process.env['CI'],

  // Retry on CI only
  retries: process.env['CI'] ? 2 : 0,

  // Keep only failed tests' output. Passed tests' output, including their
  // per-test Core data directory, is deleted so it does not pile up on disk
  // or in the CI failure artifact
  preserveOutput: 'failures-only',

  projects: [
    {
      name: 'source',
      testMatch: sourceSpecs,
      // One at a time, and no `dependencies` on the project beside it, which
      // would skip every test here as soon as one app test fails. First in the
      // list, since a worker takes them up in this order: their chain runs
      // beside the app's specs rather than after the last of them
      workers: 1,
    },
    {
      name: 'app',
      testIgnore: sourceSpecs,
    },
  ],

  use: {
    // Collect a trace when retrying a failed test. For Electron this is the
    // runner-level trace (step timeline, stdio, attachments) only, since
    // Playwright does not trace the Electron window's DOM, screencast or
    // network. Screenshot and video options are omitted because Playwright
    // only captures those for its built-in browser fixtures, which these
    // Electron tests do not use. @see https://playwright.dev/docs/trace-viewer
    trace: 'on-first-retry',
  },
});
