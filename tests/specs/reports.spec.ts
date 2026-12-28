import { expect } from '@playwright/test';
import path from 'node:path';

import { reportAddress } from '../../src/shared/report.js';
import { test } from '../fixtures/electronApp.js';
import { withOneLineBreak } from '../helpers/clipboard.js';
import { lastSaveDialogOptions } from '../helpers/dialog.js';
import {
  externalOpens,
  recordExternalOpensViaIpc,
  refuseExternalOpensViaIpc,
} from '../helpers/external.js';
import { stubCoreReject } from '../helpers/ipc.js';
import { recordLogsViaIpc, recordedLogs } from '../helpers/log.js';
import { navigate } from '../helpers/navigation.js';
import {
  answerSaveDialog,
  closeReportDialog,
  draggedFiles,
  lastOpenedMail,
  mailPart,
  mailParts,
  openReportDialogFromHeader,
  recordLogFileWays,
  savedLogFileRow,
  shownInFolder,
  switchReportMode,
} from '../helpers/report.js';
import { setUserViaIpc } from '../helpers/user.js';

/**
 * These cover the dialog itself: opening it, switching it, saving the log
 * file, writing the mail and what the dialog says once the mail app has it.
 *
 * Nothing is sent here and nothing can be. The editor writes the report in
 * their own mail app, so what a spec can see of it is the address the app
 * hands the system, which `recordExternalOpensViaIpc` collects. What that
 * address carries is covered in report-delivery.spec.ts.
 */
test.describe('Reporting a bug or feedback', () => {
  test('the report dialog opens from the header on any route', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    await navigate(mainWindow, '#/projects');

    const dialog = await openReportDialogFromHeader(mainWindow);

    // The title is what Help and the error screen send the editor here under,
    // so it reads the same in both forms and says nothing about the kind.
    await expect(
      dialog.getByRole('heading', { name: 'Report an issue' })
    ).toBeVisible();

    // Opens on the bug form, since that is what the alpha needs most, which
    // the pressed kind says.
    await expect(
      dialog.getByRole('button', { name: 'Report a bug', exact: true })
    ).toHaveAttribute('aria-pressed', 'true');

    // The two kinds are the one choice in the dialog, so the group that holds
    // them has a name of its own.
    await expect(
      dialog.getByRole('group', { name: 'Report an issue' })
    ).toBeVisible();

    // The line says where the mail goes and that it goes from the editor's
    // own address, which is why the dialog asks for no name and no email.
    await expect(
      dialog.getByText(
        `Write it in your mail app. It goes to ${reportAddress} from your own address.`
      )
    ).toBeVisible();

    // Write email is the one primary button, and the GitHub way is offered
    // beside it without being the primary path.
    await expect(
      dialog.getByRole('button', { name: 'Write email' })
    ).toBeVisible();
    await expect(
      dialog.getByRole('button', { name: 'Open an issue on GitHub' })
    ).toBeVisible();

    await closeReportDialog(mainWindow);
  });

  test('the report dialog is reachable before a User exists', async ({
    mainWindow,
  }) => {
    // No setUserViaIpc on purpose. Report an issue sits in the header's Help
    // menu, outside everything that depends on a User, because a broken first
    // run is the thing most worth reporting, and every other spec here seeds a
    // User, so without this one a refactor that moved it behind the User would
    // pass CI. The first start is the one screen then, since the gate settles
    // every address on it until a User exists.
    await navigate(mainWindow, '#/welcome');

    const dialog = await openReportDialogFromHeader(mainWindow);
    await expect(
      dialog.getByRole('heading', { name: 'Report an issue' })
    ).toBeVisible();
    await expect(
      dialog.getByRole('button', { name: 'Write email' })
    ).toBeVisible();

    await closeReportDialog(mainWindow);
  });

  test('switching between the bug and feedback forms swaps the log file switch', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    await navigate(mainWindow, '#/projects');

    const dialog = await openReportDialogFromHeader(mainWindow);

    // The log file belongs to the bug form alone: a piece of feedback is about
    // nothing that went wrong on this computer.
    await expect(
      dialog.getByRole('switch', { name: 'Add my log file' })
    ).toBeVisible();

    await switchReportMode(dialog, 'Share feedback');

    await expect(
      dialog.getByRole('switch', { name: 'Add my log file' })
    ).toBeHidden();

    // The title stands still under the editor, so the name they were sent here
    // under is the name they read whichever kind they pick.
    await expect(
      dialog.getByRole('heading', { name: 'Report an issue' })
    ).toBeVisible();

    await closeReportDialog(mainWindow);
  });

  test('the log file switch is off by default when reporting from the header', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    await navigate(mainWindow, '#/projects');

    const dialog = await openReportDialogFromHeader(mainWindow);

    // Nothing of this computer is saved unless the editor says so. The error
    // boundary is the one place this defaults the other way, which
    // report-delivery.spec.ts covers.
    await expect(
      dialog.getByRole('switch', { name: 'Add my log file' })
    ).not.toBeChecked();

    await closeReportDialog(mainWindow);
  });

  test('the dialog stays open after the mail app has the mail and names the address', async ({
    electronApp,
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    await navigate(mainWindow, '#/projects');
    await recordExternalOpensViaIpc(electronApp);

    const dialog = await openReportDialogFromHeader(mainWindow);

    // What is left to do stands in the document before it says anything, so a
    // screen reader meets the live region before its sentence arrives in it.
    const whatIsLeft = dialog.getByRole('status');
    await expect(whatIsLeft).toHaveCount(1);
    await expect(whatIsLeft).toHaveText('');

    await dialog.getByRole('button', { name: 'Write email' }).click();

    // The system was asked to open the mail, and nothing was sent.
    await expect
      .poll(async () => (await lastOpenedMail(electronApp))?.address)
      .toBe(reportAddress);

    // An editor whose mail app does not open, or who writes from webmail,
    // reads the address here instead, so the dialog stays open and says it.
    await expect(dialog).toBeVisible();
    await expect(whatIsLeft).toHaveText(
      `Send the email to ${reportAddress}. If no email opened, or you write from webmail, copy the parts below into a new email.`
    );

    // Without the log file there is no file to drag either.
    await expect(savedLogFileRow(dialog)).toHaveCount(0);

    // Cancel becomes Close, because there is nothing left to cancel.
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Close' })).toBeVisible();

    await closeReportDialog(mainWindow);
  });

  test('the three parts of the email stand once the mail was written', async ({
    electronApp,
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    await navigate(mainWindow, '#/projects');
    await recordExternalOpensViaIpc(electronApp);

    const dialog = await openReportDialogFromHeader(mainWindow);

    // Not before the press: no log file is saved yet and, from the error
    // screen, the error reaches the mail only with that file, so an editor who
    // copied here would paste a report the mail app never got.
    await expect(mailParts(dialog)).toHaveCount(0);

    await dialog.getByRole('button', { name: 'Write email' }).click();

    await expect.poll(async () => lastOpenedMail(electronApp)).not.toBeNull();
    const mail = await lastOpenedMail(electronApp);

    // The three parts in the order they are read in, each under its own label.
    // Waited for first: the address stands the moment the mail was written and
    // the other two arrive one IPC round trip later, while the snapshot below
    // reads what matches right then and waits for nothing.
    await expect(mailParts(dialog)).toHaveCount(3);
    expect(
      await mailParts(dialog).evaluateAll((parts) =>
        parts.map((part) => part.getAttribute('data-slot'))
      )
    ).toEqual([
      'report-mail-address',
      'report-mail-subject',
      'report-mail-text',
    ]);

    const address = mailPart(dialog, 'address');
    await expect(address.getByText('Email address')).toBeVisible();
    await expect(address).toContainText(reportAddress);
    await expect(
      address.getByRole('button', { name: 'Copy email address' })
    ).toBeVisible();

    const subject = mailPart(dialog, 'subject');
    await expect(subject.getByText('Subject', { exact: true })).toBeVisible();
    await expect(subject).toContainText(mail?.subject ?? '');
    await expect(
      subject.getByRole('button', { name: 'Copy subject' })
    ).toBeVisible();

    const text = mailPart(dialog, 'text');
    await expect(text.getByText('Text', { exact: true })).toBeVisible();
    await expect(text.getByRole('button', { name: 'Copy text' })).toBeVisible();

    // The mail's own text, line for line, so what the mail app got and what
    // stands here to copy are the same. Both read with one kind of line break,
    // since a mail body ends its lines with a carriage return and a line feed.
    const shown = text.getByRole('region', { name: 'Text' });
    expect(withOneLineBreak((await shown.textContent()) ?? '')).toBe(
      withOneLineBreak(mail?.body ?? '')
    );

    // A block that scrolls has to take the keyboard, or its text is out of
    // reach for anybody who does not use a pointer.
    await expect(shown).toHaveAttribute('tabindex', '0');

    // Reading the mail for these three opens nothing and writes nothing: one
    // mail went to the system, which is the press, and no save panel came up,
    // which is the only thing that writes a file here.
    expect(await externalOpens(electronApp)).toHaveLength(1);
    expect(await lastSaveDialogOptions(electronApp)).toBeNull();

    await closeReportDialog(mainWindow);
  });

  test('a mail that cannot be read leaves the dialog with the address', async ({
    electronApp,
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    await navigate(mainWindow, '#/projects');
    await recordExternalOpensViaIpc(electronApp);
    await recordLogsViaIpc(electronApp);

    // The read of the mail refused, which is the one failure of this dialog
    // that nothing else answers: it can be mounted inside the error boundary's
    // own fallback, which cannot catch what it renders.
    await stubCoreReject(electronApp, 'electron:report:getMail');

    const dialog = await openReportDialogFromHeader(mainWindow);
    await dialog.getByRole('button', { name: 'Write email' }).click();

    // The mail itself opened, so the dialog stands with what is left to do and
    // with the address, which is a constant rather than part of that read.
    await expect
      .poll(async () => (await lastOpenedMail(electronApp))?.address)
      .toBe(reportAddress);
    await expect(dialog).toBeVisible();
    await expect(mailPart(dialog, 'address')).toContainText(reportAddress);

    // Nothing of the subject and the text, rather than an empty block of
    // either, and nothing took the screen.
    await expect(mailPart(dialog, 'subject')).toHaveCount(0);
    await expect(mailPart(dialog, 'text')).toHaveCount(0);

    // The failure is in the log file with its stack, the way a pane's boundary
    // writes one, since nothing else writes down a read answered in place.
    await expect
      .poll(async () =>
        (await recordedLogs(electronApp)).filter(
          (record) =>
            record.level === 'error' &&
            record.message.startsWith('Report mail error')
        )
      )
      .toHaveLength(1);

    await closeReportDialog(mainWindow);
  });

  test('the editor is asked where to save the log file, and the dialog shows it', async ({
    electronApp,
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    await navigate(mainWindow, '#/projects');
    await recordExternalOpensViaIpc(electronApp);
    await recordLogFileWays(electronApp);

    const filePath = testInfo.outputPath('elek-io-desktop-log.txt');
    await answerSaveDialog(electronApp, { filePath });

    const dialog = await openReportDialogFromHeader(mainWindow);
    await dialog.getByRole('switch', { name: 'Add my log file' }).click();
    await dialog.getByRole('button', { name: 'Write email' }).click();

    // The save panel comes first, under a name of its own, and only then does
    // the mail open.
    await expect
      .poll(async () => (await lastSaveDialogOptions(electronApp))?.defaultPath)
      .toMatch(/^elek-io-desktop-log-\d{4}-\d{2}-\d{2}\.txt$/);

    // The dialog says what is left and shows the file by its name, which is
    // what the mail asks the editor to attach.
    const fileName = path.basename(filePath);
    await expect(
      dialog.getByText(
        `Drag ${fileName} into the email, then send it to ${reportAddress}.`
      )
    ).toBeVisible();

    const row = savedLogFileRow(dialog);
    await expect(row).toBeVisible();
    await expect(row).toContainText(fileName);

    // The file is dragged out of the main process, which drags the one it
    // wrote, so the renderer never names a path.
    await row.dispatchEvent('dragstart');
    await expect
      .poll(async () => draggedFiles(electronApp))
      .toEqual([filePath]);

    // Show in folder is the way to the same file for everybody who does not
    // drag, which is what WCAG 2.5.7 asks for.
    await row.getByRole('button', { name: 'Show in folder' }).click();
    await expect
      .poll(async () => shownInFolder(electronApp))
      .toEqual([filePath]);

    // The mail the dialog shows names the file that was saved for it.
    await expect(mailPart(dialog, 'text')).toContainText(
      `Attach the file ${fileName}`
    );

    // A second mail saves a second file, and the text names that one: the mail
    // is read again for it, since its name is in the text and nothing else
    // says which file it was.
    const nextPath = testInfo.outputPath('elek-io-desktop-log-again.txt');
    await answerSaveDialog(electronApp, { filePath: nextPath });
    await dialog.getByRole('button', { name: 'Write email' }).click();
    await expect(mailPart(dialog, 'text')).toContainText(
      `Attach the file ${path.basename(nextPath)}`
    );
    await expect(mailPart(dialog, 'text')).not.toContainText(
      `Attach the file ${fileName}`
    );

    await closeReportDialog(mainWindow);
  });

  test('a cancelled save of the log file opens no mail', async ({
    electronApp,
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    await navigate(mainWindow, '#/projects');
    await recordExternalOpensViaIpc(electronApp);
    await answerSaveDialog(electronApp, 'cancel');

    const dialog = await openReportDialogFromHeader(mainWindow);
    await dialog.getByRole('switch', { name: 'Add my log file' }).click();
    await dialog.getByRole('button', { name: 'Write email' }).click();

    // The editor took the way out, so the flow ends there: no file, no mail
    // and the dialog as it stood.
    await expect
      .poll(async () => lastSaveDialogOptions(electronApp))
      .not.toBeNull();
    expect(await lastOpenedMail(electronApp)).toBeNull();
    await expect(dialog).toBeVisible();
    await expect(savedLogFileRow(dialog)).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeVisible();

    await closeReportDialog(mainWindow);
  });

  test('a log file that cannot be saved says why and opens no mail', async ({
    electronApp,
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    await navigate(mainWindow, '#/projects');
    await recordExternalOpensViaIpc(electronApp);

    // A folder that is not there, which Core refuses to write into rather than
    // making it. Nothing else about the machine has to be arranged for it.
    await answerSaveDialog(electronApp, {
      filePath: testInfo.outputPath('no-such-folder/elek-io-desktop-log.txt'),
    });

    const dialog = await openReportDialogFromHeader(mainWindow);
    await dialog.getByRole('switch', { name: 'Add my log file' }).click();
    await dialog.getByRole('button', { name: 'Write email' }).click();

    // The dialog says why, and no mail names a file that is not there.
    await expect(
      dialog.getByText('Could not save your log file')
    ).toBeVisible();
    expect(await lastOpenedMail(electronApp)).toBeNull();
    await expect(savedLogFileRow(dialog)).toHaveCount(0);

    await closeReportDialog(mainWindow);
  });

  test('a mail app that does not open still leaves the address and the file', async ({
    electronApp,
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    await navigate(mainWindow, '#/projects');

    // The system refuses the address, the way Windows refuses one nothing on
    // the machine handles.
    await refuseExternalOpensViaIpc(electronApp);
    const filePath = testInfo.outputPath('elek-io-desktop-log.txt');
    await answerSaveDialog(electronApp, { filePath });

    const dialog = await openReportDialogFromHeader(mainWindow);
    await dialog.getByRole('switch', { name: 'Add my log file' }).click();
    await dialog.getByRole('button', { name: 'Write email' }).click();

    // Nothing of the report is lost with the mail app: the dialog says the
    // address to write to and shows the saved file to attach, which is what
    // an editor on webmail needs as well.
    const fileName = path.basename(filePath);
    await expect(
      dialog.getByText(
        `Drag ${fileName} into the email, then send it to ${reportAddress}.`
      )
    ).toBeVisible();
    await expect(savedLogFileRow(dialog)).toContainText(fileName);

    // Nothing tells the app that the mail app did not open, so the three parts
    // of the mail stand here as they do after one that did, which is what an
    // editor pastes into a new mail themselves.
    await expect(mailParts(dialog)).toHaveCount(3);
    await expect(mailPart(dialog, 'address')).toContainText(reportAddress);
    await expect(mailPart(dialog, 'text')).toContainText(
      `Attach the file ${fileName}`
    );

    await closeReportDialog(mainWindow);
  });

  test('Escape and a click outside keep the dialog', async ({ mainWindow }) => {
    await setUserViaIpc(mainWindow);
    await navigate(mainWindow, '#/projects');

    const dialog = await openReportDialogFromHeader(mainWindow);

    // Either would close an ordinary dialog and take away the address and the
    // file the editor still needs, so only Cancel and Close close this one.
    await mainWindow.keyboard.press('Escape');
    await expect(dialog).toBeVisible();

    // The overlay's bottom left corner is beside the centered dialog and clear
    // of the header's window drag region, which swallows clicks.
    const overlay = mainWindow.locator('[data-slot="dialog-overlay"]');
    const box = await overlay.boundingBox();
    if (box === null) {
      throw new Error('The dialog overlay is not rendered');
    }
    await overlay.click({ position: { x: 5, y: box.height - 5 } });
    await expect(dialog).toBeVisible();

    await closeReportDialog(mainWindow);
  });
});
