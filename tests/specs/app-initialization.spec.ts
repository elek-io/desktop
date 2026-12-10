import { expect } from '@playwright/test';

import { installedAppExecutable, test } from '../fixtures/electronApp.js';
import { verifyCurrentRouteHash } from '../helpers/navigation.js';

test.describe('App Initialization', () => {
  test('should be able to launch the app successfully', async ({
    mainWindow,
  }) => {
    // Verify the renderer loaded and its mount point is visible
    await expect(mainWindow.locator('#app')).toBeVisible();

    // Verify the title set by the root route
    await expect(mainWindow).toHaveTitle('elek.io Desktop');

    // Verify the initial "/" to "/projects" redirect happened
    await verifyCurrentRouteHash(mainWindow, '#/projects');
  });

  test("should run with Chromium's sandbox on when it was installed", async ({
    electronApp,
    mainWindow,
  }) => {
    test.skip(
      installedAppExecutable === undefined,
      'Only an installed app brings what the sandbox needs, see testing.md'
    );

    // Verify the window opened, so a refused start cannot pass this test
    await expect(mainWindow.locator('#app')).toBeVisible();

    // An app that starts without the sandbox starts without the renderer's
    // isolation. A launcher can turn it off on its own, so read what this
    // process really runs with instead of what the launch asked for
    const sandboxIsOff = await electronApp.evaluate(({ app }) =>
      app.commandLine.hasSwitch('no-sandbox')
    );

    expect(sandboxIsOff).toBe(false);
  });
});
