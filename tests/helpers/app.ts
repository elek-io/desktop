import {
  type ElectronApplication,
  type Page,
  type TestInfo,
} from '@playwright/test';
import { readFileSync } from 'node:fs';

import { closeApp, launchApp, testDataDirs } from '../fixtures/electronApp.js';

/** `package.json` as an object, read rather than imported, see `branding.spec.ts`. */
function manifestOfThisCommit(): object {
  const manifest: unknown = JSON.parse(readFileSync('package.json', 'utf8'));

  if (typeof manifest !== 'object' || manifest === null) {
    throw new Error('package.json holds no object');
  }

  return manifest;
}

/**
 * The version `package.json` names.
 *
 * Every build of this commit bundles it into the window, and a packaged build
 * reports it as its own version unless the build was given another one, which
 * is how the update check builds the version before this one.
 */
export function versionOfThisCommit(): string {
  const manifest = manifestOfThisCommit();

  if ('version' in manifest && typeof manifest.version === 'string') {
    return manifest.version;
  }

  throw new Error('package.json names no version');
}

/**
 * The version of `@elek-io/core` this commit installs, which is the version a
 * report names beside Desktop's own.
 */
export function coreVersionOfThisCommit(): string {
  const manifest = manifestOfThisCommit();

  if ('dependencies' in manifest) {
    const { dependencies } = manifest;

    if (
      typeof dependencies === 'object' &&
      dependencies !== null &&
      '@elek-io/core' in dependencies &&
      typeof dependencies['@elek-io/core'] === 'string'
    ) {
      return dependencies['@elek-io/core'];
    }
  }

  throw new Error('package.json names no version of @elek-io/core');
}

/**
 * Close the running app and relaunch it against the same data directory, to
 * model a real restart and test that content survives a full main-process and
 * Core restart (not just a renderer reload, which `reloadWindow` covers).
 *
 * Closing first releases the data dir, then a fresh app is launched with the
 * same ELEK_IO_DATA_DIR and userData dir the fixture used. The returned window
 * is a new first window and is not covered by the `mainWindow` fixture's
 * console and axe teardown, which watch the original window.
 *
 * The close goes through `closeApp`, like every other, so a spec may relaunch
 * with a form left changed. `lang` sets the language of the computer the app
 * comes back on, for a spec about where the app takes its language from.
 */
export async function relaunchApp(
  testInfo: TestInfo,
  app: ElectronApplication,
  overrides: { lang?: string } = {}
): Promise<{ app: ElectronApplication; window: Page }> {
  await closeApp(app);

  const relaunched = await launchApp(testInfo, {
    ...testDataDirs(testInfo),
    ...overrides,
  });
  const window = await relaunched.firstWindow({ timeout: 20000 });

  return { app: relaunched, window };
}
