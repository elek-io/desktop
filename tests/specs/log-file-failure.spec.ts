import { expect } from '@playwright/test';

import { closeApp, launchApp, test } from '../fixtures/electronApp.js';
import { errorScreenTitle } from '../helpers/error.js';
import {
  stubCoreReject,
  stubCoreRejectWithType,
  stubCoreResolve,
} from '../helpers/ipc.js';
import {
  failTheLogFileAtRotation,
  failTheLogFileAtStart,
  logFileFailures,
  recordLogsViaIpc,
  recordedLogs,
} from '../helpers/log.js';
import { navigate, reloadWindow } from '../helpers/navigation.js';
import { createProjectViaIpc } from '../helpers/project.js';
import {
  closeReportDialog,
  logFileGapLine,
  openReportDialogFromHeader,
  reportDialog,
} from '../helpers/report.js';
import { setUserViaIpc } from '../helpers/user.js';
import { openWindowAgain } from '../helpers/window.js';

/**
 * What Report an issue says once Core could not write its log file.
 *
 * The log file switch promises the last 24 hours of this computer, and a log
 * file that failed can hold less than that, so the dialog says beside it that
 * the file can miss what happened. Every failure of the log file here is a
 * real one: the arrangement makes Core's own log file fail and the app goes
 * on, as `tests/helpers/log.ts` says. So a spec that arranges one leaves the
 * `core:logger:*` handlers alone, rather than taking Core's own logger out of
 * the way with `recordLogsViaIpc`, which the spec of a refused read does use,
 * since nothing of the log file fails in it.
 */

/** The line, as the editor reads it. */
const GAP_LINE =
  'elek.io Desktop could not write the log file, so the file can miss what happened since then.';

/** The same line in German, with ci's own word for the file. */
const GAP_LINE_IN_GERMAN =
  'elek.io Desktop konnte die Logdatei nicht schreiben, deshalb kann darin fehlen, was seitdem passiert ist.';

test.describe('When elek.io Desktop could not write its log file', () => {
  test('Report an issue says nothing about it while the log file is written', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    await navigate(mainWindow, '#/projects');

    const dialog = await openReportDialogFromHeader(mainWindow);

    // The switch and its promise of the last 24 hours, which is what holds
    // while nothing failed.
    await expect(
      dialog.getByRole('switch', { name: 'Add my log file' })
    ).toBeVisible();
    await expect(logFileGapLine(dialog)).toHaveCount(0);

    // Nothing failed, which is what the line stands and falls with.
    expect(await logFileFailures(mainWindow)).toEqual([]);

    await closeReportDialog(mainWindow);
  });

  test('Report an issue says it beside the log file switch, every time it opens', async ({
    electronApp,
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    await navigate(mainWindow, '#/projects');

    // Opened once before anything failed, which is the open whose answer the
    // dialog must not keep: the log file fails while it is closed.
    await openReportDialogFromHeader(mainWindow);
    await expect(logFileGapLine(reportDialog(mainWindow))).toHaveCount(0);
    await closeReportDialog(mainWindow);

    await failTheLogFileAtRotation(electronApp, mainWindow, testInfo);

    const dialog = await openReportDialogFromHeader(mainWindow);
    const gap = logFileGapLine(dialog);

    // One line, in its own words, which name no code of the system and no
    // count of the failures behind it.
    await expect(gap).toHaveText(GAP_LINE);

    // Beside the switch, right below the field that promises the last 24
    // hours, which is what the line is there to correct.
    const below = await dialog
      .locator('[data-slot="field"]')
      .first()
      .evaluate((field) => field.nextElementSibling?.getAttribute('data-slot'));
    expect(below).toBe('report-log-gap');

    // The switch is read out with it, so the promise of the last 24 hours is
    // not heard on its own.
    const gapId = await gap.getAttribute('id');
    const describedBy = await dialog
      .getByRole('switch', { name: 'Add my log file' })
      .getAttribute('aria-describedby');

    expect(gapId).not.toBeNull();
    expect(describedBy?.split(' ')).toContain(gapId);

    // Every time it opens, because the failure holds until the app quits and
    // the editor can open the dialog again at any point after it.
    await closeReportDialog(mainWindow);
    await openReportDialogFromHeader(mainWindow);
    await expect(logFileGapLine(reportDialog(mainWindow))).toHaveText(GAP_LINE);
    await closeReportDialog(mainWindow);

    // And after a Reload, which starts the window over while Core and its
    // failure stay as they are.
    await reloadWindow(mainWindow);
    await openReportDialogFromHeader(mainWindow);
    await expect(logFileGapLine(reportDialog(mainWindow))).toHaveText(GAP_LINE);
    await closeReportDialog(mainWindow);
  });

  test('the app stays open, and the editor goes on editing and saving', async ({
    electronApp,
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    await failTheLogFileAtRotation(electronApp, mainWindow, testInfo);

    // The app Core could not write a log file for is the app it was before,
    // so a Project's own Settings take a new name and save it.
    await navigate(mainWindow, `#/projects/${project.id}/settings/general`);
    await mainWindow
      .getByLabel('Name', { exact: true })
      .fill('Autohaus Ebersfelde');
    await mainWindow.getByRole('button', { name: 'Save' }).click();

    await expect(
      mainWindow.getByText('Project Autohaus Ebersfelde saved')
    ).toBeVisible();

    // The screen is the one the save was pressed on, rather than the screen a
    // failure that reached the boundary would have left.
    await expect(errorScreenTitle(mainWindow)).toHaveCount(0);
  });

  test('the error screen says it too, where a report is worth most', async ({
    electronApp,
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    await failTheLogFileAtRotation(electronApp, mainWindow, testInfo);

    // The screen the boundary replaces everything with, from which Report an
    // issue opens the same dialog inside the boundary's own fallback.
    await stubCoreRejectWithType(electronApp, 'core:projects:read', 'Internal');
    await navigate(mainWindow, `#/projects/${project.id}/dashboard`);
    await expect(errorScreenTitle(mainWindow)).toBeVisible({ timeout: 20000 });

    await mainWindow.getByRole('button', { name: 'Report an issue' }).click();
    const dialog = reportDialog(mainWindow);
    await expect(dialog).toBeVisible();
    await expect(logFileGapLine(dialog)).toHaveText(GAP_LINE);

    await closeReportDialog(mainWindow);
  });

  test('a window that opens later says it as well', async ({
    electronApp,
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    await navigate(mainWindow, '#/projects');
    await failTheLogFileAtRotation(electronApp, mainWindow, testInfo);

    // The window an editor gets back from the dock, which never saw the
    // failure happen and reads it for itself.
    const window = await openWindowAgain(electronApp);

    const dialog = await openReportDialogFromHeader(window);
    await expect(logFileGapLine(dialog)).toHaveText(GAP_LINE);

    await closeReportDialog(window);
  });

  test('a log file that failed before the first record says it as well', async (// No window of the fixture's own, since the log file has to be in the way
  // before the app starts.
  // eslint-disable-next-line no-empty-pattern
  {}, testInfo) => {
    failTheLogFileAtStart(testInfo);

    const app = await launchApp(testInfo);
    try {
      const window = await app.firstWindow({ timeout: 20000 });
      await expect(window.locator('#app')).toBeVisible();

      // The app is up and Core answers, which is what a log file that failed
      // leaves untouched.
      await setUserViaIpc(window, { language: 'de' });
      expect(await logFileFailures(window)).not.toHaveLength(0);

      // In German, where the file is a Logdatei, as every other word of the
      // dialog about it says.
      await window.getByRole('button', { name: 'Hilfe' }).click();
      await expect(window.getByRole('menu')).toBeVisible();
      await window.getByRole('menuitem', { name: 'Problem melden' }).click();

      const dialog = reportDialog(window);
      await expect(dialog).toBeVisible();
      await expect(logFileGapLine(dialog)).toHaveText(GAP_LINE_IN_GERMAN);
    } finally {
      // Launched here, so it is not the fixture's to close.
      await closeApp(app);
    }
  });

  test('a disk that is full reads the same, and says nothing of the code', async ({
    electronApp,
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    await navigate(mainWindow, '#/projects');

    // What Core answers for a disk with no room left on it, which no spec can
    // arrange. The words are the same for it as for a file Core could not
    // archive, write or remove, so the label itself is what this drives.
    await stubCoreResolve(electronApp, 'core:logger:fileErrors', ['ENOSPC']);

    const dialog = await openReportDialogFromHeader(mainWindow);

    await expect(logFileGapLine(dialog)).toHaveText(GAP_LINE);
    await expect(dialog).not.toContainText('ENOSPC');

    await closeReportDialog(mainWindow);
  });

  test('a read that cannot be answered leaves the dialog standing', async ({
    electronApp,
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    await navigate(mainWindow, '#/projects');
    await recordLogsViaIpc(electronApp);

    // The read itself refused, which is a failure of this dialog that nothing
    // else answers: it can be mounted inside the error boundary's own
    // fallback, which cannot catch what it renders.
    await stubCoreReject(electronApp, 'core:logger:fileErrors');

    const dialog = await openReportDialogFromHeader(mainWindow);

    // No line, since nothing is known then, and the dialog stands with
    // everything a report needs.
    await expect(
      dialog.getByRole('switch', { name: 'Add my log file' })
    ).toBeVisible();
    await expect(logFileGapLine(dialog)).toHaveCount(0);
    await expect(errorScreenTitle(mainWindow)).toHaveCount(0);

    // The failure is in the log file with its stack, the way a pane's boundary
    // writes one, since nothing else writes down a read answered in place.
    await expect
      .poll(async () =>
        (await recordedLogs(electronApp)).filter(
          (record) =>
            record.level === 'error' &&
            record.message.startsWith('Log file failures error')
        )
      )
      .toHaveLength(1);

    await closeReportDialog(mainWindow);
  });

  test('the feedback form says nothing about the log file', async ({
    electronApp,
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    await navigate(mainWindow, '#/projects');
    await failTheLogFileAtRotation(electronApp, mainWindow, testInfo);

    const dialog = await openReportDialogFromHeader(mainWindow);
    await expect(logFileGapLine(dialog)).toHaveText(GAP_LINE);

    // A piece of feedback adds no log file, so nothing there promises
    // anything about one.
    await dialog
      .getByRole('button', { name: 'Share feedback', exact: true })
      .click();
    await expect(logFileGapLine(dialog)).toHaveCount(0);

    await closeReportDialog(mainWindow);
  });
});
