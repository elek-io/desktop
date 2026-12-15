import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
} from '@playwright/test';
import { chmodSync, existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';

import { STAGING_ID } from '../../src/main/updater.js';
import type { UpdateState } from '../../src/shared/updateState.js';
import { testDataDirs } from '../fixtures/electronApp.js';
import {
  INSTALLED_APP_IMAGE,
  NEWER_VERSION,
  RELEASE_NOTES,
  test,
} from '../fixtures/updateStub.js';
import { navigate } from '../helpers/navigation.js';
import { openReportDialogFromHeader } from '../helpers/report.js';
import { navigateToUserProfile, setUserViaIpc } from '../helpers/user.js';
import {
  recordUnsavedChangesClaims,
  waitForUnsavedChangesClaim,
} from '../helpers/window.js';

/** The version the unpacked build carries, which an update replaces. */
const CURRENT_VERSION = versionOf(
  JSON.parse(readFileSync('package.json', 'utf8'))
);

function versionOf(manifest: unknown): string {
  if (
    typeof manifest === 'object' &&
    manifest !== null &&
    'version' in manifest &&
    typeof manifest.version === 'string'
  ) {
    return manifest.version;
  }
  throw new Error('package.json names no version');
}

/** The update dialog, by the question it asks. */
function updateDialog(page: Page): Locator {
  return page.getByRole('dialog', { name: 'Update elek.io Desktop?' });
}

/** Where the update stands, as the main process answers the window. */
async function updateStateViaIpc(page: Page): Promise<UpdateState> {
  return page.evaluate(async () => window.ipc.electron.update.getState());
}

/**
 * Tell the window that the update stands somewhere else, as the main process
 * does on every change, for what only the window decides.
 */
async function sendUpdateState(
  app: ElectronApplication,
  state: UpdateState
): Promise<void> {
  await app.evaluate(({ BrowserWindow }, next) => {
    BrowserWindow.getAllWindows()[0]?.webContents.send(
      'electron:update:stateChanged',
      next
    );
  }, state);
}

/** Open the Projects page with a User, where the header shows the update. */
async function openTheApp(page: Page): Promise<void> {
  await setUserViaIpc(page);
  await navigate(page, '#/projects');
}

/** Wait until the update downloaded, and open its dialog from the header. */
async function openReadyUpdate(page: Page): Promise<Locator> {
  await page.getByRole('button', { name: 'Install update' }).click();
  const dialog = updateDialog(page);
  await expect(
    dialog.getByRole('button', { name: 'Restart and install' })
  ).toBeEnabled();

  return dialog;
}

test.describe('Updating elek.io Desktop', () => {
  test.skip(
    process.platform === 'darwin',
    'macOS updates come once the app is signed'
  );

  test.describe('while the update downloads', () => {
    test.use({ isDownloadHeld: true });

    test('downloads on its own, then offers to install in the header and the dialog', async ({
      mainWindow,
      updateStub,
    }) => {
      await openTheApp(mainWindow);

      // While it downloads, the button says so and the dialog waits.
      await mainWindow
        .getByRole('button', { name: 'Downloading the update' })
        .click();
      const dialog = updateDialog(mainWindow);
      await expect(dialog).toBeVisible();
      await expect(
        dialog.locator('[data-slot="update-warning"]')
      ).toBeVisible();
      await expect(
        dialog.getByRole('button', { name: 'Downloading the update' })
      ).toBeDisabled();
      await expect(
        dialog.getByRole('heading', { name: /What changed/ })
      ).toHaveCount(0);

      // Nobody pressed anything, and the download finishes on its own.
      updateStub.releaseDownload();
      await expect(
        dialog.getByRole('button', { name: 'Restart and install' })
      ).toBeEnabled();
      await expect(
        dialog.getByRole('heading', {
          name: `What changed in ${NEWER_VERSION}`,
        })
      ).toBeVisible();

      await dialog.getByRole('button', { name: 'Later' }).click();
      await expect(dialog).toBeHidden();
      await expect(
        mainWindow.getByRole('button', { name: 'Install update' })
      ).toBeVisible();
      await expect(mainWindow.getByRole('status')).toContainText(
        'An update of elek.io Desktop is ready to install.'
      );

      const asked = updateStub.requests.map(
        (request) => new URL(request.url, 'http://stub').pathname
      );
      expect(asked).toContain(
        process.platform === 'win32'
          ? '/desktop/latest.yml'
          : '/desktop/latest-linux.yml'
      );
      expect(asked).toContain(
        process.platform === 'win32'
          ? '/desktop/elek-io-desktop-setup.exe'
          : '/desktop/elek-io-desktop.AppImage'
      );
    });
  });

  test.describe('what the dialog shows before the click', () => {
    test.use({
      release: {
        version: NEWER_VERSION,
        releaseNotes: [
          RELEASE_NOTES,
          '- 9a8b7c6: Show <img src="x" onerror="window.notesRan = true"> as written.',
          '- 2b3c4d5: Rename **Sync** to `Sync now`, see [the docs](https://elek.io/en/documentation).',
          '',
          '  ```sh',
          '  git fetch --prune',
          '  ```',
        ].join('\n'),
      },
    });

    test('shows what changed as text, without its headings, ids or markdown, and the warning', async ({
      mainWindow,
    }) => {
      await openTheApp(mainWindow);
      const dialog = await openReadyUpdate(mainWindow);

      await expect(dialog).toContainText(
        `${CURRENT_VERSION} becomes ${NEWER_VERSION}`
      );
      await expect(dialog.locator('[data-slot="update-warning"]')).toHaveText(
        "elek.io Desktop is in Alpha. It is for trying elek.io, not yet for a client's live content. An update can leave a Project unopenable."
      );

      const notes = dialog.getByRole('region', {
        name: `What changed in ${NEWER_VERSION}`,
      });
      await expect(notes).toHaveText(
        [
          '- Add a clock to every Entry.',
          '',
          '- Keep the sidebar open after a restart.',
          '- Show <img src="x" onerror="window.notesRan = true"> as written.',
          '- Rename Sync to Sync now, see the docs (https://elek.io/en/documentation).',
          '',
          '  git fetch --prune',
        ].join('\n'),
        { useInnerText: true }
      );
      await expect(notes.locator('img')).toHaveCount(0);
      expect(await mainWindow.evaluate(() => 'notesRan' in window)).toBe(false);

      // Neither an AppImage nor Windows asks for a password.
      await expect(dialog).not.toContainText('password');
    });
  });

  test.describe('as a .deb install', () => {
    test.use({ packageType: 'deb' });

    test('says before the click that the system asks for a password to install it', async ({
      mainWindow,
      updateStub,
    }) => {
      test.skip(process.platform !== 'linux', 'Only Linux installs a .deb');
      await openTheApp(mainWindow);
      const dialog = await openReadyUpdate(mainWindow);

      // The updater of a .deb took the .deb, and the main process said that
      // it asks for a password.
      expect(
        updateStub.requests.some((request) =>
          request.url.endsWith('/elek-io-desktop.deb')
        )
      ).toBe(true);
      await expect(dialog).toContainText(
        "Your system asks for an administrator's password to install it."
      );
    });
  });

  test('says in German that the notes are in English, and marks them so', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow, { language: 'de' });
    await navigate(mainWindow, '#/projects');

    await mainWindow
      .getByRole('button', { name: 'Update installieren' })
      .click();
    const dialog = mainWindow.getByRole('dialog', {
      name: 'Update für elek.io Desktop installieren?',
    });
    await expect(
      dialog.getByRole('button', { name: 'Neu starten und installieren' })
    ).toBeEnabled();
    await expect(dialog).toContainText(
      'Diese Änderungen gibt es nur auf Englisch.'
    );
    await expect(
      dialog.getByRole('region', {
        name: `Was sich in ${NEWER_VERSION} geändert hat`,
      })
    ).toHaveAttribute('lang', 'en');
  });

  test('installs nothing when the app quits with an update ready', async ({
    electronApp,
    mainWindow,
    updatePaths,
  }) => {
    test.skip(
      process.platform !== 'linux',
      'Only the AppImage updater shows an install the test can read'
    );
    await openTheApp(mainWindow);
    await expect(
      mainWindow.getByRole('button', { name: 'Install update' })
    ).toBeVisible();

    await electronApp.close();

    expect(readFileSync(updatePaths.appImage, 'utf8')).toBe(
      INSTALLED_APP_IMAGE
    );
    expect(existsSync(updatePaths.started)).toBe(false);
  });

  test('installs the update and starts it once Restart and install is pressed', async ({
    electronApp,
    mainWindow,
    updatePaths,
    updateStub,
  }) => {
    test.skip(
      process.platform !== 'linux',
      'Only the AppImage updater installs a file the test can start'
    );
    await openTheApp(mainWindow);
    const dialog = await openReadyUpdate(mainWindow);

    const quit = electronApp.waitForEvent('close');
    await dialog.getByRole('button', { name: 'Restart and install' }).click();
    await quit;

    expect(readFileSync(updatePaths.appImage)).toEqual(updateStub.file);
    await expect.poll(() => existsSync(updatePaths.started)).toBe(true);
  });

  test('asks about changes nobody saved before it installs, as a close does', async ({
    electronApp,
    mainWindow,
    updatePaths,
  }) => {
    await setUserViaIpc(mainWindow);
    await navigateToUserProfile(mainWindow);
    await recordUnsavedChangesClaims(electronApp);
    const name = mainWindow.getByLabel('Name', { exact: true });
    await name.fill('Something nobody saved');
    await waitForUnsavedChangesClaim(electronApp, true);

    const dialog = await openReadyUpdate(mainWindow);
    await dialog.getByRole('button', { name: 'Restart and install' }).click();
    const question = mainWindow.locator('[data-slot="discard-changes-dialog"]');
    await expect(
      question.getByRole('heading', {
        name: 'Discard your changes to Profile?',
      })
    ).toBeVisible();

    // Keep editing keeps the app, what was typed and the version it runs.
    await question.getByRole('button', { name: 'Keep editing' }).click();
    await expect(question).toBeHidden();
    expect(mainWindow.isClosed()).toBe(false);
    await expect(name).toHaveValue('Something nobody saved');
    expect(readFileSync(updatePaths.appImage, 'utf8')).toBe(
      INSTALLED_APP_IMAGE
    );

    // Only Linux installs a file the test can start, see the test above.
    if (process.platform !== 'linux') {
      return;
    }

    await dialog.getByRole('button', { name: 'Restart and install' }).click();
    await expect(question).toBeVisible();
    const quit = electronApp.waitForEvent('close');
    await question
      .getByRole('button', { name: 'Discard' })
      .click()
      .catch(() => {
        // The app may be gone before the click returns.
      });
    await quit;
    await expect.poll(() => existsSync(updatePaths.started)).toBe(true);
  });

  test('says when an install did not start, keeps what was typed held, and installs on the next click', async ({
    electronApp,
    mainWindow,
    updatePaths,
  }) => {
    test.skip(
      process.platform !== 'linux',
      'Only the AppImage updater shows an install the test can read'
    );
    await setUserViaIpc(mainWindow);
    await navigateToUserProfile(mainWindow);
    await recordUnsavedChangesClaims(electronApp);
    const name = mainWindow.getByLabel('Name', { exact: true });
    await name.fill('Typed before the install');
    await waitForUnsavedChangesClaim(electronApp, true);
    const question = mainWindow.locator('[data-slot="discard-changes-dialog"]');
    const folder = path.dirname(updatePaths.appImage);

    // The AppImage's folder refuses the new file, as a cancelled password
    // prompt of a .deb refuses the install, so the install does not start.
    chmodSync(folder, 0o555);
    try {
      const dialog = await openReadyUpdate(mainWindow);
      await dialog.getByRole('button', { name: 'Restart and install' }).click();
      await question.getByRole('button', { name: 'Discard' }).click();

      await expect(dialog.getByRole('alert')).toHaveText(
        'Could not install the update. Try again, or choose Later.'
      );
      expect(mainWindow.isClosed()).toBe(false);
      expect(readFileSync(updatePaths.appImage, 'utf8')).toBe(
        INSTALLED_APP_IMAGE
      );
      expect((await updateStateViaIpc(mainWindow)).status).toBe(
        'installFailed'
      );

      // The app runs on with what was typed, so a close asks about it again.
      await dialog.getByRole('button', { name: 'Later' }).click();
      await name.fill('Typed after the install that did not start');
      await electronApp.evaluate(({ BrowserWindow }) => {
        BrowserWindow.getAllWindows()[0]?.close();
      });
      await expect(
        question.getByRole('heading', {
          name: 'Discard your changes to Profile?',
        })
      ).toBeVisible();
      await question.getByRole('button', { name: 'Keep editing' }).click();
      await expect(name).toHaveValue(
        'Typed after the install that did not start'
      );
    } finally {
      chmodSync(folder, 0o755);
    }

    // Once the folder takes the file, the same button installs the update.
    await mainWindow.getByRole('button', { name: 'Install update' }).click();
    await updateDialog(mainWindow)
      .getByRole('button', { name: 'Restart and install' })
      .click();
    const quit = electronApp.waitForEvent('close');
    await question
      .getByRole('button', { name: 'Discard' })
      .click()
      .catch(() => {
        // The app may be gone before the click returns.
      });
    await quit;
    await expect.poll(() => existsSync(updatePaths.started)).toBe(true);
  });

  test('installs nothing for a question a reload took away, so a later close only closes', async ({
    electronApp,
    mainWindow,
    updatePaths,
  }) => {
    test.skip(
      process.platform !== 'linux',
      'Only the AppImage updater shows an install the test can read'
    );
    await setUserViaIpc(mainWindow);
    await navigateToUserProfile(mainWindow);
    await recordUnsavedChangesClaims(electronApp);
    const name = mainWindow.getByLabel('Name', { exact: true });
    await name.fill('Typed before the reload');
    await waitForUnsavedChangesClaim(electronApp, true);
    const question = mainWindow.locator('[data-slot="discard-changes-dialog"]');

    // The install asks, and a reload takes the question away unanswered.
    const dialog = await openReadyUpdate(mainWindow);
    await dialog.getByRole('button', { name: 'Restart and install' }).click();
    await expect(question).toBeVisible();
    await mainWindow.reload();
    await navigateToUserProfile(mainWindow);

    // The new document holds changes of its own, and its close asks.
    await recordUnsavedChangesClaims(electronApp);
    await name.fill('Typed after the reload');
    await waitForUnsavedChangesClaim(electronApp, true);
    const closed = electronApp.waitForEvent('close');
    await electronApp.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]?.close();
    });
    await question
      .getByRole('button', { name: 'Discard' })
      .click()
      .catch(() => {
        // The app may be gone before the click returns.
      });
    await closed;

    // Discard closed the window, and the app went without installing.
    expect(readFileSync(updatePaths.appImage, 'utf8')).toBe(
      INSTALLED_APP_IMAGE
    );
    expect(existsSync(updatePaths.started)).toBe(false);
  });

  test.describe('with a file that is not the one the feed lists', () => {
    test.use({
      release: {
        version: NEWER_VERSION,
        releaseNotes: RELEASE_NOTES,
        sha512: Buffer.alloc(64).toString('base64'),
      },
    });

    test('offers nothing to install', async ({ mainWindow, updateStub }) => {
      await openTheApp(mainWindow);

      await expect
        .poll(async () => (await updateStateViaIpc(mainWindow)).status)
        .toBe('failed');
      expect(
        updateStub.requests.some((request) =>
          /elek-io-desktop(-setup\.exe|\.AppImage)$/.test(request.url)
        )
      ).toBe(true);
      await expect(
        mainWindow.getByRole('button', { name: /Install update|Downloading/ })
      ).toHaveCount(0);
    });
  });

  test.describe('with an older version on the feed', () => {
    test.use({ release: { version: '0.0.1', releaseNotes: null } });

    test('never moves to it', async ({ mainWindow, updateStub }) => {
      await openTheApp(mainWindow);

      await expect
        .poll(() =>
          updateStub.requests.some((request) =>
            /latest(-linux)?\.yml/.test(request.url)
          )
        )
        .toBe(true);
      await expect
        .poll(async () => (await updateStateViaIpc(mainWindow)).status)
        .toBe('none');
      expect(
        updateStub.requests.some((request) =>
          /elek-io-desktop(-setup\.exe|\.AppImage)$/.test(request.url)
        )
      ).toBe(false);
      await expect(
        mainWindow.getByRole('button', { name: /Install update|Downloading/ })
      ).toHaveCount(0);
    });
  });

  test('sends nothing in the check or the download that identifies the install', async ({
    mainWindow,
    updateStub,
  }, testInfo) => {
    await openTheApp(mainWindow);
    await expect(
      mainWindow.getByRole('button', { name: 'Install update' })
    ).toBeVisible();

    // electron-updater still makes up an id for the install and keeps it here.
    const installId = readFileSync(
      path.join(testDataDirs(testInfo).userDataDir, '.updaterId'),
      'utf8'
    );
    expect(installId).toMatch(/^[0-9a-f-]{36}$/);

    expect(updateStub.requests.length).toBeGreaterThanOrEqual(2);
    for (const request of updateStub.requests) {
      expect(request.headers['x-user-staging-id']).toBe(STAGING_ID);
    }
    expect(JSON.stringify(updateStub.requests)).not.toContain(installId);
  });

  test('keeps the id of the install out of the logs a report sends', async ({
    mainWindow,
    cloudStub,
  }, testInfo) => {
    await openTheApp(mainWindow);
    await expect(
      mainWindow.getByRole('button', { name: 'Install update' })
    ).toBeVisible();
    const installId = readFileSync(
      path.join(testDataDirs(testInfo).userDataDir, '.updaterId'),
      'utf8'
    );

    const dialog = await openReportDialogFromHeader(mainWindow);
    await dialog.getByLabel('What went wrong?').fill('The update took long.');
    await dialog.getByRole('switch', { name: 'Also send my logs' }).click();
    await dialog.getByRole('button', { name: 'Send report' }).click();
    await expect(dialog).toBeHidden();

    const logs = cloudStub.reports[0]?.logs;
    const tail = gunzipSync(Buffer.from(logs?.data ?? '', 'base64')).toString(
      'utf8'
    );
    // The updater's own lines are there, so the one left out is missed.
    expect(tail).toContain('Checking for update');
    expect(tail).not.toContain(installId);
  });
});

test.describe('A build that asks no feed', () => {
  test.describe('without the variable', () => {
    test.use({ isFeedNamed: false });

    test('asks nothing, on every system', async ({
      mainWindow,
      updateStub,
    }, testInfo) => {
      await openTheApp(mainWindow);

      // electron-updater makes up the id of the install the first time it
      // asks any feed, so an updater that never started left none behind.
      expect(await updateStateViaIpc(mainWindow)).toEqual({ status: 'none' });
      expect(updateStub.requests).toEqual([]);
      expect(
        existsSync(path.join(testDataDirs(testInfo).userDataDir, '.updaterId'))
      ).toBe(false);
    });
  });

  test('asks nothing on macOS, where updates come once the app is signed', async ({
    mainWindow,
    updateStub,
  }, testInfo) => {
    test.skip(process.platform !== 'darwin', 'Windows and Linux update');
    await openTheApp(mainWindow);

    expect(await updateStateViaIpc(mainWindow)).toEqual({ status: 'none' });
    expect(updateStub.requests).toEqual([]);
    expect(
      existsSync(path.join(testDataDirs(testInfo).userDataDir, '.updaterId'))
    ).toBe(false);
  });
});

test.describe('What the update dialog draws of a state', () => {
  // No updater runs, so only the state a test sends reaches the window.
  test.use({ isFeedNamed: false });

  test('says the password line only for a state that asks for one', async ({
    electronApp,
    mainWindow,
  }) => {
    await openTheApp(mainWindow);
    const ready = (isPasswordAsked: boolean): UpdateState => ({
      status: 'ready',
      version: NEWER_VERSION,
      releaseNotes: RELEASE_NOTES,
      isPasswordAsked,
    });

    await sendUpdateState(electronApp, ready(true));
    const dialog = await openReadyUpdate(mainWindow);
    await expect(dialog).toContainText(
      "Your system asks for an administrator's password to install it."
    );

    await sendUpdateState(electronApp, ready(false));
    await expect(dialog).not.toContainText('password');
  });

  test('closes once there is no update, rather than waiting for one', async ({
    electronApp,
    mainWindow,
  }) => {
    await openTheApp(mainWindow);
    await sendUpdateState(electronApp, { status: 'downloading' });
    await mainWindow
      .getByRole('button', { name: 'Downloading the update' })
      .click();
    await expect(updateDialog(mainWindow)).toBeVisible();

    await sendUpdateState(electronApp, { status: 'failed' });
    await expect(updateDialog(mainWindow)).toBeHidden();
    await expect(
      mainWindow.getByRole('button', { name: /Install update|Downloading/ })
    ).toHaveCount(0);
  });
});
