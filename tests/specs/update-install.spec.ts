import { expect, type TestInfo } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, realpathSync } from 'node:fs';
import path from 'node:path';

import { FEED_URL_VARIABLE } from '../../src/main/updater.js';
import {
  closeApp,
  installedAppExecutable,
  launchApp,
  test,
  testDataDirs,
} from '../fixtures/electronApp.js';
import { versionOfThisCommit } from '../helpers/app.js';
import { navigate } from '../helpers/navigation.js';
import { setUserViaIpc } from '../helpers/user.js';

/**
 * What an editor who has elek.io Desktop gets out of the next release: the
 * installed app finds it, installs it after one click and comes back as it.
 *
 * It runs where an app was installed and a feed names the files this build
 * wrote, which is the update check of the build workflow, see
 * contributing/testing.md. Everywhere else it is skipped: no other run has an
 * app to update, and `updates.spec.ts` drives the window and the dialog
 * against a stub of the feed instead.
 */

/** The version this build carries, which an installed app updates to. */
const CANDIDATE_VERSION = versionOfThisCommit();

/**
 * The file the installed app runs as, read before any update, or `undefined`
 * where no app was installed.
 *
 * A Linux package puts a link in the path and the app itself under `/opt`, and
 * an `.rpm` update takes that link away: rpm runs the replaced package's
 * scripts after the new package's, and those take out the link the install
 * just made. The app's own restart and its entry in the menu both name the
 * file under `/opt`, so the check follows the file rather than the link.
 */
const installedApp =
  installedAppExecutable === undefined
    ? undefined
    : realpathSync(installedAppExecutable);

/**
 * What `tasklist` answers for a program of that name, as comma separated
 * lines, or nothing at all.
 *
 * Windows carries `tasklist`, where a clean container carries no `ps`. It
 * answers a filter that matched nothing with a line that says so, and ends
 * with a code of its own while doing it, so that is read as no process rather
 * than thrown.
 */
function listedTasks(name: string): string {
  try {
    return execFileSync(
      'tasklist',
      ['/FI', `IMAGENAME eq ${name}`, '/NH', '/FO', 'CSV'],
      { encoding: 'utf8' }
    );
  } catch {
    return '';
  }
}

/**
 * The processes of the installed app that run right now, by their id.
 *
 * Linux reads them out of `/proc` itself, because a clean container carries no
 * `ps`. A line of `/proc` is read as text that begins with the app, rather
 * than as the arguments the process was given, because Chromium writes its own
 * process title over them.
 */
function installedAppProcesses(): string[] {
  if (installedApp === undefined) {
    return [];
  }

  if (process.platform === 'win32') {
    return [
      ...listedTasks(path.basename(installedApp)).matchAll(
        /^"[^"]*","(\d+)"/gm
      ),
    ].map((found) => found[1] ?? '');
  }

  return readdirSync('/proc').filter((entry) => {
    try {
      const line = readFileSync(
        path.join('/proc', entry, 'cmdline'),
        'utf8'
      ).replaceAll('\0', ' ');

      return line === installedApp || line.startsWith(`${installedApp} `);
    } catch {
      // Not a process, or one that ended while this read it.
      return false;
    }
  });
}

/**
 * Starts the installed app and answers the version it reports, which is the
 * version of the app on disk rather than the one its window bundles.
 *
 * Its data directories sit under the test's own, in a folder of their own, so
 * it reaches neither a real install nor the app the install started again.
 */
async function startedVersion(testInfo: TestInfo): Promise<string> {
  const root = path.join(
    path.dirname(testDataDirs(testInfo).dataDir),
    'updated'
  );
  const app = await launchApp(testInfo, {
    dataDir: path.join(root, 'core'),
    userDataDir: path.join(root, 'user'),
    executablePath: installedApp,
  });

  try {
    const window = await app.firstWindow({ timeout: 20000 });
    await expect(window.locator('#app')).toBeVisible();

    return await app.evaluate(({ app: started }) => started.getVersion());
  } finally {
    await closeApp(app);
  }
}

test.describe('Updating an installed elek.io Desktop', () => {
  test.skip(
    installedApp === undefined,
    'Only an app that was installed updates itself, see contributing/testing.md'
  );
  test.skip(
    (process.env[FEED_URL_VARIABLE] ?? '') === '',
    'The check serves this build as the update, see contributing/testing.md'
  );

  test('finds this build on the feed, installs it after the click and starts again as it', async ({
    electronApp,
    mainWindow,
  }, testInfo) => {
    // Longer than a test that only drives a window: it downloads a whole
    // installer, installs it through the system's package manager and starts
    // the app three times, the one the install starts included.
    test.setTimeout(240000);
    await setUserViaIpc(mainWindow);
    await navigate(mainWindow, '#/projects');

    // The installed app asked the feed of this build on its own and
    // downloaded what it found there, with nobody pressing anything.
    await mainWindow.getByRole('button', { name: 'Install update' }).click();
    const dialog = mainWindow.getByRole('dialog', {
      name: 'Update elek.io Desktop?',
    });
    const restartAndInstall = dialog.getByRole('button', {
      name: 'Restart and install',
    });
    await expect(restartAndInstall).toBeEnabled();

    // What it offers is this build. The notes are left out of this, because a
    // release build writes them into its feed and no other build has any, see
    // contributing/releasing.md. Read as one value, so a state that offers
    // nothing says its own status rather than a version it does not hold.
    const offered = await mainWindow.evaluate(async () =>
      window.ipc.electron.update.getState()
    );
    expect(offered.status === 'ready' ? offered.version : offered.status).toBe(
      CANDIDATE_VERSION
    );

    // Every process of the app that runs before the click, so the one the
    // install starts can be told from them. The app this spec launched stays
    // in that list after it quit, for as long as Playwright holds the
    // inspector it was launched with.
    const beforeTheClick = installedAppProcesses();

    // The click installs it through the system's package manager and the app
    // quits. An install that did not start leaves the app running and says so
    // in the dialog instead, see updates.spec.ts.
    const quit = electronApp.waitForEvent('close');
    await restartAndInstall.click();
    await quit;

    // The install started the app again, which is what the button promises.
    await expect
      .poll(
        () =>
          installedAppProcesses().some((pid) => !beforeTheClick.includes(pid)),
        {
          message: 'the update installed, but no app of it was started again',
          timeout: 60000,
        }
      )
      .toBe(true);

    // And the app on disk is this build now, which starts with its window.
    expect(await startedVersion(testInfo)).toBe(CANDIDATE_VERSION);
  });
});
