import { expect, type ElectronApplication, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';

import { reportAddress } from '../../src/shared/report.js';
import { test } from '../fixtures/electronApp.js';
import {
  coreVersionOfThisCommit,
  versionOfThisCommit,
} from '../helpers/app.js';
import { lastSaveDialogOptions } from '../helpers/dialog.js';
import { errorScreenTitle } from '../helpers/error.js';
import {
  externalOpens,
  recordExternalOpensViaIpc,
} from '../helpers/external.js';
import { stubCoreReject, stubCoreRejectWithType } from '../helpers/ipc.js';
import { navigate } from '../helpers/navigation.js';
import { createProjectViaIpc } from '../helpers/project.js';
import {
  answerSaveDialog,
  closeReportDialog,
  lastOpenedMail,
  mailPart,
  openReportDialogFromHeader,
  reportDialog,
  switchReportMode,
} from '../helpers/report.js';
import {
  chooseAppLanguage,
  setUserViaIpc,
  waitForUserLoaded,
} from '../helpers/user.js';

/**
 * These cover what the mail carries, which is what reaches whoever answers the
 * report.
 *
 * Nothing is sent and nothing can be: the app hands the system an address and
 * the editor's own mail app draws the mail from it, so the address is what a
 * spec reads. The dialog around it is covered in reports.spec.ts.
 */

/** What `package.json` names, which is what a report says of this build. */
const desktopVersion = versionOfThisCommit();
const coreVersion = coreVersionOfThisCommit();

/**
 * A token nothing else on this machine carries, so finding it in the mail can
 * only come from this error.
 */
const SENTINEL_TOKEN = 'ghp_sentinel00000000000000000000000000';

/** An email address, which Core masks as `[email]` wherever it stands. */
const SENTINEL_EMAIL = 'mara.klein@autohaus-ebersfelde.de';

/**
 * A `CoreError` carrying a credential in an address, an email address and the
 * home folder of this computer, shaped like Core's message for a git command
 * that failed. No repository a spec can arrange raises all three in one error,
 * so it is injected, the way the error screen's own spec injects it.
 */
const errorWithSecrets = {
  message: `Git command "git clone --branch draft https://mara-klein:${SENTINEL_TOKEN}@example.invalid/website.git ${homedir()}/elek.io/tmp/website" failed with exit code "128": ${SENTINEL_EMAIL}: Permission denied`,
  stack:
    'CoreError: Git command failed\n    at GitService.git (file:///app/core.mjs:2290:24)',
};

/**
 * Drive the app onto the root error boundary with one error of our own,
 * through the Project a route reads above every pane, as
 * error-boundary.spec.ts does.
 */
async function openErrorScreen(
  electronApp: ElectronApplication,
  mainWindow: Page,
  text: { message: string; stack: string }
): Promise<void> {
  const project = await createProjectViaIpc(mainWindow);
  await stubCoreRejectWithType(electronApp, 'core:projects:read', 'Internal', {
    text,
  });
  await navigate(mainWindow, `#/projects/${project.id}/dashboard`);
  await expect(errorScreenTitle(mainWindow)).toBeVisible({ timeout: 20000 });
}

/** Open the report dialog from the error screen, where it opens itself. */
async function openReportDialogFromErrorScreen(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Report an issue' }).click();
  await expect(reportDialog(page)).toBeVisible();
}

/**
 * Open the report dialog from Help with the app in German, which the helper
 * cannot do: it finds Help and the item by the words they read in English.
 */
async function openReportDialogInGerman(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Hilfe' }).click();
  await expect(page.getByRole('menu')).toBeVisible();
  await page.getByRole('menuitem', { name: 'Problem melden' }).click();
  await expect(reportDialog(page)).toBeVisible();
}

test.describe('What a report mail carries', () => {
  test('a bug mail goes to elek.io with the versions and the system', async ({
    electronApp,
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    await navigate(mainWindow, '#/projects');
    await recordExternalOpensViaIpc(electronApp);

    const dialog = await openReportDialogFromHeader(mainWindow);
    await dialog.getByRole('button', { name: 'Write email' }).click();

    await expect.poll(async () => lastOpenedMail(electronApp)).not.toBeNull();
    const mail = await lastOpenedMail(electronApp);

    // It goes to the one address elek.io reads its mail at, and nowhere else.
    // Written out here rather than read from the app's own constant, which
    // every other assertion of an address in these specs compares against, so
    // an address that changed would pass all of them.
    expect(mail?.address).toBe('info@elek.io');
    expect(reportAddress).toBe('info@elek.io');

    // The subject says which app and which version it is about, so whoever
    // answers reads that before they open the mail.
    expect(mail?.subject).toBe(
      `Bug report from elek.io Desktop ${desktopVersion}`
    );

    // The versions of Desktop, Core and the runtime under them, and the
    // system, which is what the editor cannot be asked to look up.
    expect(mail?.body).toContain(`elek.io Desktop ${desktopVersion}`);
    expect(mail?.body).toContain(`elek.io Core ${coreVersion}`);
    expect(mail?.body).toMatch(
      /Electron \d+[^,]*, Chromium \d+[^,]*, Node \d+/
    );
    expect(mail?.body).toContain(process.platform);

    // A mail body ends its lines with a carriage return and a line feed, which
    // is what every mail app reads as one line break.
    expect(mail?.body).toContain('\r\n');
    expect(mail?.body.replaceAll('\r\n', '')).not.toContain('\n');

    // Without the log file the mail names no file to attach, and from the
    // header no error opened the dialog, so it carries none.
    expect(mail?.body).not.toContain('Attach the file');
    expect(mail?.body).not.toContain('CoreError');

    await closeReportDialog(mainWindow);
  });

  test('a feedback mail carries its own subject and no log file', async ({
    electronApp,
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    await navigate(mainWindow, '#/projects');
    await recordExternalOpensViaIpc(electronApp);

    const dialog = await openReportDialogFromHeader(mainWindow);
    await switchReportMode(dialog, 'Share feedback');
    await dialog.getByRole('button', { name: 'Write email' }).click();

    await expect.poll(async () => lastOpenedMail(electronApp)).not.toBeNull();
    const mail = await lastOpenedMail(electronApp);

    expect(mail?.subject).toBe(`Feedback on elek.io Desktop ${desktopVersion}`);
    expect(mail?.body).toContain('Write what you would like to tell us');
    expect(mail?.body).not.toContain('Attach the file');

    await closeReportDialog(mainWindow);
  });

  test('a bug mail with the log file names it, and the file reads as plain text', async ({
    electronApp,
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    await navigate(mainWindow, '#/projects');
    await recordExternalOpensViaIpc(electronApp);

    const filePath = testInfo.outputPath('elek-io-desktop-log.txt');
    await answerSaveDialog(electronApp, { filePath });

    const dialog = await openReportDialogFromHeader(mainWindow);
    await dialog.getByRole('switch', { name: 'Add my log file' }).click();
    await dialog.getByRole('button', { name: 'Write email' }).click();

    await expect.poll(async () => lastOpenedMail(electronApp)).not.toBeNull();
    const mail = await lastOpenedMail(electronApp);

    // The mail names the file by its name, because a mail app attaches
    // nothing a link can hand it.
    expect(mail?.body).toContain(`Attach the file ${path.basename(filePath)}`);

    // The editor can open what they send and read it: plain text, with Core's
    // own header saying what is in it, and this app's own records below.
    const saved = await readFile(filePath, 'utf8');
    expect(saved).toContain('# elek.io Core log tail');
    expect(saved).toContain('starting (electron');

    // One record per line below the header, each of them readable JSON, which
    // is what Core writes and what the editor opens the file to read.
    const records: unknown[] = saved
      .split('\n')
      .filter((line) => line.startsWith('{'))
      .map((line) => JSON.parse(line));
    expect(records.length).toBeGreaterThan(0);
    expect(
      records.some(
        (record) =>
          typeof record === 'object' &&
          record !== null &&
          'message' in record &&
          typeof record.message === 'string'
      )
    ).toBe(true);

    await closeReportDialog(mainWindow);
  });

  test('from the error screen the mail carries the masked error with the log file', async ({
    electronApp,
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    await recordExternalOpensViaIpc(electronApp);
    await answerSaveDialog(electronApp, {
      filePath: testInfo.outputPath('elek-io-desktop-log.txt'),
    });
    await openErrorScreen(electronApp, mainWindow, errorWithSecrets);
    await openReportDialogFromErrorScreen(mainWindow);

    const dialog = reportDialog(mainWindow);

    // The log file starts on here, where it is the point, so one click writes
    // the mail.
    await expect(
      dialog.getByRole('switch', { name: 'Add my log file' })
    ).toBeChecked();
    await dialog.getByRole('button', { name: 'Write email' }).click();

    await expect.poll(async () => lastOpenedMail(electronApp)).not.toBeNull();
    const mail = await lastOpenedMail(electronApp);

    // The error that opened the dialog, opened the way the error screen's
    // Details open it.
    expect(mail?.body).toContain('The error this report is about:');
    expect(mail?.body).toContain('CoreError [Internal]:');

    // Masked as Core masks its log: no credential in an address, no email
    // address and no home folder.
    expect(mail?.body).not.toContain(SENTINEL_TOKEN);
    expect(mail?.body).not.toContain(SENTINEL_EMAIL);
    expect(mail?.body).not.toContain(homedir());

    // The stack stays in the log file, which the mail says, so nobody looks
    // for it in the mail.
    expect(mail?.body).toContain('The whole error is in the log file.');

    await closeReportDialog(mainWindow);
  });

  test('an error that carries no type reaches the mail as its message alone', async ({
    electronApp,
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    await recordExternalOpensViaIpc(electronApp);
    await answerSaveDialog(electronApp, {
      filePath: testInfo.outputPath('elek-io-desktop-log.txt'),
    });

    // A plain `Error` rather than a `CoreError`, which is what an ordinary bug
    // in our own IPC plumbing arrives as, see error-boundary.spec.ts. It has
    // no type, so the mail opens with the message alone, the way the error
    // screen's Details open it.
    const project = await createProjectViaIpc(mainWindow);
    await stubCoreReject(electronApp, 'core:projects:read');
    await navigate(mainWindow, `#/projects/${project.id}/dashboard`);
    await expect(errorScreenTitle(mainWindow)).toBeVisible({ timeout: 20000 });

    await openReportDialogFromErrorScreen(mainWindow);
    await reportDialog(mainWindow)
      .getByRole('button', { name: 'Write email' })
      .click();

    await expect.poll(async () => lastOpenedMail(electronApp)).not.toBeNull();
    const mail = await lastOpenedMail(electronApp);

    expect(mail?.body).toContain('The error this report is about:');
    expect(mail?.body).toContain('E2E injected failure');
    expect(mail?.body).not.toContain('CoreError [');

    await closeReportDialog(mainWindow);
  });

  test('an error too long for one mail is shortened, and the mail says so', async ({
    electronApp,
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    await recordExternalOpensViaIpc(electronApp);
    await answerSaveDialog(electronApp, {
      filePath: testInfo.outputPath('elek-io-desktop-log.txt'),
    });

    // Longer than a mail address can be on Windows, which is the cap every
    // platform keeps here, so the error cannot go into the mail whole.
    await openErrorScreen(electronApp, mainWindow, {
      message: `Core refused this Project: ${'detail '.repeat(500)}`,
      stack: 'CoreError: Core refused this Project\n    at ProjectService.read',
    });
    await openReportDialogFromErrorScreen(mainWindow);
    await reportDialog(mainWindow)
      .getByRole('button', { name: 'Write email' })
      .click();

    await expect.poll(async () => lastOpenedMail(electronApp)).not.toBeNull();
    const mail = await lastOpenedMail(electronApp);

    // The mail still says which error it is about, says that it cut it, and
    // says where the whole of it is.
    expect(mail?.body).toContain('CoreError [Internal]:');
    expect(mail?.body).toContain(
      'elek.io Desktop shortened the error to fit this mail.'
    );
    expect(mail?.body).toContain('The whole error is in the log file.');

    // What the app handed the system is short enough for every system to open.
    const opened = await externalOpens(electronApp);
    expect(opened.at(-1)?.length).toBeLessThanOrEqual(2081);

    await closeReportDialog(mainWindow);
  });

  test('from the error screen without the log file the mail carries no error', async ({
    electronApp,
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    await recordExternalOpensViaIpc(electronApp);
    await openErrorScreen(electronApp, mainWindow, errorWithSecrets);
    await openReportDialogFromErrorScreen(mainWindow);

    const dialog = reportDialog(mainWindow);

    // Switched off again, which is the editor saying that nothing of this
    // computer goes along. The error goes with the log file and only with it.
    await dialog.getByRole('switch', { name: 'Add my log file' }).click();
    await dialog.getByRole('button', { name: 'Write email' }).click();

    await expect.poll(async () => lastOpenedMail(electronApp)).not.toBeNull();
    const mail = await lastOpenedMail(electronApp);

    expect(mail?.body).not.toContain('The error this report is about:');
    expect(mail?.body).not.toContain('CoreError');
    expect(mail?.body).not.toContain('Attach the file');

    await closeReportDialog(mainWindow);
  });

  test("the save panel and the mail are worded in the editor's own language", async ({
    electronApp,
    mainWindow,
  }, testInfo) => {
    // The window reads the editor's language off their profile, and so do the
    // two things the main process words itself: the save panel and the mail.
    await setUserViaIpc(mainWindow, { language: 'de' });
    await recordExternalOpensViaIpc(electronApp);

    const filePath = testInfo.outputPath('elek-io-desktop-log.txt');
    await answerSaveDialog(electronApp, { filePath });

    await openReportDialogInGerman(mainWindow);
    const dialog = reportDialog(mainWindow);

    await dialog
      .getByRole('switch', { name: 'Meine Logdatei hinzufügen' })
      .click();
    await dialog.getByRole('button', { name: 'E-Mail schreiben' }).click();

    // The save panel comes up in German, under a name of its own.
    await expect
      .poll(async () => (await lastSaveDialogOptions(electronApp))?.title)
      .toBe('Deine Logdatei speichern');

    // So does the mail, whose subject and every word of whose text the main
    // process writes.
    await expect.poll(async () => lastOpenedMail(electronApp)).not.toBeNull();
    const mail = await lastOpenedMail(electronApp);

    expect(mail?.subject).toBe(
      `Fehlerbericht aus elek.io Desktop ${desktopVersion}`
    );
    expect(mail?.body).toContain('Schreib, was schiefgegangen ist');
    expect(mail?.body).toContain(
      `Hänge die Datei ${path.basename(filePath)} an`
    );

    // The versions stand as they are in every language.
    expect(mail?.body).toContain(`elek.io Core ${coreVersion}`);

    // So are the three parts the dialog shows of that mail: each label, each
    // button and the sentence that points at them.
    await expect(
      dialog.getByText('kopiere die Angaben unten in eine neue E-Mail')
    ).toBeVisible();
    await expect(
      mailPart(dialog, 'address').getByText('E-Mail-Adresse', { exact: true })
    ).toBeVisible();
    await expect(
      mailPart(dialog, 'subject').getByText('Betreff', { exact: true })
    ).toBeVisible();
    await expect(
      dialog.getByRole('button', { name: 'E-Mail-Adresse kopieren' })
    ).toBeVisible();
    await expect(
      dialog.getByRole('button', { name: 'Betreff kopieren' })
    ).toBeVisible();
    await expect(
      dialog.getByRole('button', { name: 'Text kopieren' })
    ).toBeVisible();

    await dialog.getByRole('button', { name: 'Schließen' }).click();
    await expect(dialog).toBeHidden();
  });

  test('a report written after a language change carries the new language', async ({
    electronApp,
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow, { name: 'Mara Klein', language: 'en' });
    await navigate(mainWindow, '#/projects');
    await waitForUserLoaded(mainWindow, 'Mara Klein');
    await recordExternalOpensViaIpc(electronApp);

    // One report in English first, so the dialog has read a mail already.
    const inEnglish = await openReportDialogFromHeader(mainWindow);
    await inEnglish.getByRole('button', { name: 'Write email' }).click();
    await expect(inEnglish.getByText('Subject', { exact: true })).toBeVisible();
    await expect
      .poll(async () => (await lastOpenedMail(electronApp))?.subject)
      .toBe(`Bug report from elek.io Desktop ${desktopVersion}`);
    await closeReportDialog(mainWindow);

    await chooseAppLanguage(mainWindow, {
      user: 'Mara Klein',
      language: 'Deutsch',
    });

    // Both menus stand open where the language was chosen, the user menu and
    // the languages inside it, so each Escape closes one of them. The header
    // behind them takes no press while either is open.
    await mainWindow.keyboard.press('Escape');
    await mainWindow.keyboard.press('Escape');
    await expect(
      mainWindow.locator('[data-slot="dropdown-menu-content"]')
    ).toHaveCount(0);

    // The next report is German in the mail and in the dialog alike, rather
    // than the words of the report before it.
    await openReportDialogInGerman(mainWindow);
    const inGerman = reportDialog(mainWindow);
    await inGerman.getByRole('button', { name: 'E-Mail schreiben' }).click();

    await expect
      .poll(async () => (await lastOpenedMail(electronApp))?.subject)
      .toBe(`Fehlerbericht aus elek.io Desktop ${desktopVersion}`);
    await expect(mailPart(inGerman, 'subject')).toContainText(
      `Fehlerbericht aus elek.io Desktop ${desktopVersion}`
    );
    await expect(mailPart(inGerman, 'text')).toContainText(
      'Schreib, was schiefgegangen ist'
    );

    await inGerman.getByRole('button', { name: 'Schließen' }).click();
    await expect(inGerman).toBeHidden();
  });

  test('nothing of a report reaches elek.io Cloud', async ({
    electronApp,
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    await navigate(mainWindow, '#/projects');
    await recordExternalOpensViaIpc(electronApp);

    // The window can no longer ask Core to send a report at all: the bridge
    // carries no Cloud surface, so there is nothing a report could be sent
    // through.
    expect(
      await mainWindow.evaluate(() => Object.keys(window.ipc.core))
    ).not.toContain('cloud');

    const dialog = await openReportDialogFromHeader(mainWindow);
    await dialog.getByRole('button', { name: 'Write email' }).click();

    // What a whole report asks the system for is one mail to elek.io, and
    // nothing else leaves.
    await expect
      .poll(async () => (await lastOpenedMail(electronApp))?.address)
      .toBe(reportAddress);

    await closeReportDialog(mainWindow);
  });
});
