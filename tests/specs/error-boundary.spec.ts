import {
  expect,
  type ElectronApplication,
  type Locator,
  type Page,
} from '@playwright/test';
import { homedir } from 'node:os';

import { IPC_CORE_ERROR_SENTINEL } from '../../src/shared/ipcError.js';
import { test } from '../fixtures/electronApp.js';
import { expectNoAxeViolations } from '../helpers/accessibility.js';
import {
  clearClipboard,
  clipboardText,
  withOneLineBreak,
} from '../helpers/clipboard.js';
import { errorScreenTitle } from '../helpers/error.js';
import { recordExternalOpensViaIpc } from '../helpers/external.js';
import {
  holdCoreCalls,
  releaseHeldCoreCalls,
  stubCoreReject,
  stubCoreRejectWithType,
} from '../helpers/ipc.js';
import { recordLogsViaIpc, recordedLogs } from '../helpers/log.js';
import { navigate, verifyCurrentRouteHash } from '../helpers/navigation.js';
import { createProjectViaIpc } from '../helpers/project.js';
import {
  answerSaveDialog,
  closeReportDialog,
  lastOpenedMail,
  mailPart,
  reportDialog,
} from '../helpers/report.js';
import { setTheme } from '../helpers/theme.js';
import { setUserViaIpc } from '../helpers/user.js';
import { MINIMUM_WINDOW_SIZE, resizeWindow } from '../helpers/window.js';

// The clipboard belongs to the whole computer, and the tests below clear it
// and read back what the app put there, so this spec runs its tests in order
// rather than at the same time as each other.
test.describe.configure({ mode: 'default' });

/**
 * A token nothing else on this machine carries, so finding it anywhere a
 * person reads or pastes can only come from this error.
 *
 * Core masks the user and the password of an address, not a token standing on
 * its own, so it rides in the address of a Git repository, which is where one
 * reaches Desktop from (see Core's usage docs).
 */
const SENTINEL_TOKEN = 'ghp_sentinel00000000000000000000000000';

/** An email address, which Core masks as `[email]` wherever it stands. */
const SENTINEL_EMAIL = 'mara.klein@autohaus-ebersfelde.de';

/**
 * A `CoreError` carrying all three shapes at once: a credential in an address,
 * an email address and the home folder of this computer.
 *
 * Shaped like Core's message for a git command that failed, with git's own
 * output after it and the home folder in a stack frame, which is what a stack
 * of a renderer loaded from a file looks like. No repository a spec can arrange
 * raises all three in one error, so it is injected.
 */
const errorWithSecrets = {
  message: `Git command "git clone --branch draft https://mara-klein:${SENTINEL_TOKEN}@example.invalid/website.git ${homedir()}/elek.io/tmp/website" failed with exit code "128": ${SENTINEL_EMAIL}: Permission denied`,
  // Long enough to scroll past the 200 px the block keeps, which is what the
  // copy button in its corner and the keyboard inside it are for.
  stack: [
    'CoreError: Git command failed',
    ...Array.from(
      { length: 8 },
      (_frame, index) =>
        `    at GitService.git (file://${homedir()}/elek.io/app/core.mjs:${2290 + index}:24)`
    ),
  ].join('\n'),
};

/**
 * Drive the app onto the root error boundary with one error of our own,
 * through the Project a route reads above every pane.
 *
 * A Project of its own rather than an address that holds none: a Project that
 * is not there fails more than one read, and which of them reaches the
 * boundary first is a race. With the Project there, the one read that fails is
 * the one this replaces.
 */
async function openErrorBoundaryWith(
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

/**
 * Drive the app onto the root error boundary through a read of a Project that
 * Core refuses for something the app cannot answer. The `projects.read` query
 * fails and `useQueryNoError` re-throws it in render, so the root
 * ErrorComponent replaces the whole view. React Query retries the read a few
 * times first (~8s), so the boundary needs a longer wait.
 *
 * It is refused rather than missing on purpose: an address whose Project is
 * not on this computer says so itself and never reaches this screen.
 */
async function openErrorBoundary(
  electronApp: ElectronApplication,
  mainWindow: Page
): Promise<void> {
  await openErrorBoundaryWith(electronApp, mainWindow, {
    message: 'Core could not read this Project',
    stack:
      'CoreError: Core could not read this Project\n    at ProjectService.read',
  });
}

/** The Details disclosure, its button and the text it opens. */
function details(page: Page): {
  disclosure: Locator;
  button: Locator;
  text: Locator;
} {
  return {
    disclosure: page.locator('[data-slot="error-details"]'),
    button: page.locator('[data-slot="error-details-summary"]'),
    text: page.locator('[data-slot="error-details-text"]'),
  };
}

test.describe('Not found', () => {
  test('an unknown route renders the not-found screen', async ({
    mainWindow,
  }) => {
    // A User, since without one the gate on the root route settles every
    // address on the first start and no other screen is reached.
    await setUserViaIpc(mainWindow);

    // An unmatched hash is a normal router state (no thrown error), so this
    // stays console-clean and must NOT opt into the console allow-list, which
    // would mask a real regression.
    const unknownHash = '#/definitely-not-a-route';
    await navigate(mainWindow, unknownHash);

    // The NotFoundComponent renders: its title, the address it tried, and the
    // two recovery controls.
    await expect(
      mainWindow.getByRole('heading', { name: 'This screen does not exist' })
    ).toBeVisible();

    // The address inside the app, which is its hash. The whole of
    // `location.href` is the file the window is loaded from, so it would carry
    // the folder the app sits in, which is the home folder the screen beside
    // this one masks.
    await expect(
      mainWindow.getByText(`elek.io Desktop has no screen at ${unknownHash}.`)
    ).toBeVisible();
    await expect(mainWindow.getByRole('main')).not.toContainText(homedir());

    // It renders inside the root component, which draws the header and the
    // ground already, so this screen carries the app's one header rather than
    // a second of its own.
    await expect(mainWindow.locator('header')).toHaveCount(1);

    await expect(
      mainWindow.getByRole('button', { name: 'Back to Projects' })
    ).toBeVisible();
    await expect(
      mainWindow.getByRole('button', { name: 'Reload' })
    ).toBeVisible();

    // It takes the error screen's layout and nothing of its Details: there is
    // no error here to show the cause of.
    await expect(details(mainWindow).disclosure).toHaveCount(0);
  });
});

test.describe('Root error boundary', () => {
  test('a failed route read renders the error boundary, logs it and recovers', async ({
    electronApp,
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    await recordLogsViaIpc(electronApp);
    await openErrorBoundary(electronApp, mainWindow);

    // What the screen shows of the error is behind Details, and neither it nor
    // anything else on screen carries the raw IPC sentinel JSON. Opened first,
    // so the assertion reads the text itself rather than a block nobody has
    // opened yet (the `<pre>` before the fix still leaked the encoded form).
    await details(mainWindow).button.click();
    await expect(details(mainWindow).text).toBeVisible();
    await expect(mainWindow.getByRole('main')).not.toContainText(
      IPC_CORE_ERROR_SENTINEL
    );

    // This screen replaces the root component rather than rendering inside it,
    // so the header is its own, and there is one of it.
    await expect(mainWindow.locator('header')).toHaveCount(1);

    // It logs what it caught, the way a pane's boundary logs what it catches,
    // so the error that took the whole view is in the log file with its type,
    // message and stack.
    const records = await recordedLogs(electronApp);
    const logged = records.filter(
      (record) =>
        record.level === 'error' &&
        record.message.startsWith('Uncaught route error')
    );
    expect(logged).toHaveLength(1);
    expect(logged[0]?.source).toBe('desktop');
    expect(Object.keys(logged[0]?.meta ?? {})).toContain(
      'exception.stacktrace'
    );

    // Recovery: Back to Projects returns to the Projects list and the app is
    // usable again. The Project whose read was refused is still listed, since
    // the refusal was of the read and not of the Project.
    await mainWindow.getByRole('button', { name: 'Back to Projects' }).click();
    await verifyCurrentRouteHash(mainWindow, '#/projects');
    await expect(
      mainWindow.getByRole('heading', { name: 'Projects', level: 1 })
    ).toBeVisible();
    await expect(
      mainWindow.getByRole('button', { name: 'Create Project' })
    ).toBeVisible();
  });

  test('Details stays closed until it is opened, and then says what Core raised', async ({
    electronApp,
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    // The message and the stack are Core's own, so they are driven rather than
    // arranged: what the block has to show is the type, the message and the
    // frames, whatever the failure was.
    await openErrorBoundaryWith(electronApp, mainWindow, {
      message: 'Git command failed with exit code "128"',
      stack:
        'CoreError: Git command failed with exit code "128"\n    at GitService.git (file:///app/core.mjs:2290:24)',
    });

    // Closed until somebody asks for it: the technical cause is not what an
    // editor is here for, see ci's docs/desktop.md.
    const { disclosure, button, text } = details(mainWindow);
    await expect(button).toBeVisible();
    await expect(disclosure).not.toHaveAttribute('open', '');
    await expect(text).toBeHidden();

    await button.click();
    await expect(text).toBeVisible();

    // Core's type in brackets, then its message, then the frames of its stack.
    const shown = (await text.textContent()) ?? '';
    expect(shown).toContain('CoreError [Internal]');
    expect(shown).toContain('Git command failed with exit code "128"');
    expect(shown).toContain('at GitService.git');

    // The message stands once rather than twice, since a stack opens with the
    // message it was thrown with and the line above already carries it.
    expect(shown.split('Git command failed')).toHaveLength(2);
  });

  test('an error that carries no type opens Details with its own message', async ({
    electronApp,
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    // A plain `Error` rather than a `CoreError`, which is what an ordinary bug
    // in our own IPC plumbing arrives as: no type, and the frameless error
    // Electron reconstructs on this side.
    const project = await createProjectViaIpc(mainWindow);
    await stubCoreReject(electronApp, 'core:projects:read');
    await navigate(mainWindow, `#/projects/${project.id}/dashboard`);
    await expect(errorScreenTitle(mainWindow)).toBeVisible({ timeout: 20000 });

    const { button, text } = details(mainWindow);
    await button.click();
    const shown = (await text.textContent()) ?? '';

    // Its own message, with no type in brackets in front of it and no sentinel
    // of the encoding either.
    expect(shown).toContain('E2E injected failure');
    expect(shown).not.toContain('CoreError [');
    expect(shown).not.toContain(IPC_CORE_ERROR_SENTINEL);
  });

  test('Copy details copies exactly what Details shows and says it copied', async ({
    electronApp,
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    await clearClipboard(electronApp);
    await openErrorBoundary(electronApp, mainWindow);

    const { button, text } = details(mainWindow);
    await button.click();
    const shown = await text.textContent();
    await mainWindow.getByRole('button', { name: 'Copy details' }).click();

    // The toast is the only evidence the clipboard took it, since nothing else
    // on screen changes, see ci's messages table.
    await expect(mainWindow.getByText('Details copied')).toBeVisible();

    // Both read with one kind of line break: Windows keeps a clipboard text
    // with CRLF, so there the same text comes back with a `\r` on every line.
    expect(withOneLineBreak(await clipboardText(electronApp))).toBe(
      withOneLineBreak(shown ?? '')
    );
  });

  test('neither Details nor the clipboard holds a token, an email address or the home folder', async ({
    electronApp,
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    await clearClipboard(electronApp);
    await openErrorBoundaryWith(electronApp, mainWindow, errorWithSecrets);

    const { button, text } = details(mainWindow);
    await button.click();
    await expect(text).toBeVisible();
    await mainWindow.getByRole('button', { name: 'Copy details' }).click();
    await expect(mainWindow.getByText('Details copied')).toBeVisible();

    const shown = (await text.textContent()) ?? '';
    const copied = await clipboardText(electronApp);

    for (const read of [shown, copied]) {
      expect(read).not.toContain(SENTINEL_TOKEN);
      expect(read).not.toContain(SENTINEL_EMAIL);
      expect(read).not.toContain(homedir());
      // Masked rather than dropped, so the line still says what it was about:
      // the address keeps its host, and the home folder becomes `~`.
      expect(read).toContain('[redacted]@example.invalid/website.git');
      expect(read).toContain('[email]');
      expect(read).toContain('~/elek.io/tmp/website');
    }
  });

  test('Details stands where it will stand while the masking is on its way', async ({
    electronApp,
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    // The masking is held in the main process, so the screen before it answers
    // is as stable to measure as the screen after it. Held rather than delayed,
    // because a delay races the measurement, and held rather than refused,
    // because what both states have to be is the same.
    await holdCoreCalls(electronApp, 'core:logger:mask');
    await openErrorBoundaryWith(electronApp, mainWindow, {
      message: 'Git command failed with exit code "128"',
      stack: 'CoreError: Git command failed with exit code "128"',
    });

    // Details is on screen before there is anything behind it, which is what
    // keeps the column's height from changing when the text arrives.
    const { button, text } = details(mainWindow);
    await expect(button).toBeVisible();
    await expect(text).toHaveCount(0);

    const title = errorScreenTitle(mainWindow);
    const report = mainWindow.getByRole('button', { name: 'Report an issue' });
    const waiting = {
      title: await title.boundingBox(),
      details: await button.boundingBox(),
      report: await report.boundingBox(),
    };

    await releaseHeldCoreCalls(electronApp);
    await expect(text).toHaveCount(1);

    // Nothing moved: the centered column is as tall as it was, so the button
    // somebody is about to press is still under the pointer.
    expect({
      title: await title.boundingBox(),
      details: await button.boundingBox(),
      report: await report.boundingBox(),
    }).toEqual(waiting);
  });

  test('a masking that cannot answer shows and copies nothing of the error', async ({
    electronApp,
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    await clearClipboard(electronApp);
    // Nothing unmasked may stand in for the masked text, so the screen says it
    // has no details rather than showing Core's own.
    await stubCoreReject(electronApp, 'core:logger:mask');
    await openErrorBoundaryWith(electronApp, mainWindow, errorWithSecrets);

    const { button, text } = details(mainWindow);
    await button.click();
    await expect(
      mainWindow.getByText(
        'elek.io Desktop could not prepare the details of this error'
      )
    ).toBeVisible();
    await expect(text).toHaveCount(0);
    await expect(
      mainWindow.getByRole('button', { name: 'Copy details' })
    ).toHaveCount(0);

    expect(await mainWindow.getByRole('main').textContent()).not.toContain(
      SENTINEL_TOKEN
    );
    expect(await clipboardText(electronApp)).toBe('');
  });

  test('a copy the clipboard refuses says so and keeps the details', async ({
    electronApp,
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    await recordLogsViaIpc(electronApp);
    await openErrorBoundary(electronApp, mainWindow);

    const { button, text } = details(mainWindow);
    await button.click();
    await expect(text).toBeVisible();

    // A clipboard can refuse a write, and the toast is the only thing that
    // would say so, so the refusal is driven: `writeText` is replaced with one
    // that rejects, the way a system that holds the clipboard back does.
    await mainWindow.evaluate(() => {
      navigator.clipboard.writeText = async (): Promise<void> => {
        await Promise.reject(new Error('E2E clipboard refusal'));
      };
    });
    await mainWindow.getByRole('button', { name: 'Copy details' }).click();

    // It says so in the app's own words, and never says it copied.
    await expect(
      mainWindow.getByText('elek.io Desktop could not copy the details')
    ).toBeVisible();
    await expect(mainWindow.getByText('Details copied')).toHaveCount(0);

    // The details stay open, so trying again needs no second error.
    await expect(text).toBeVisible();

    // A toast is gone in a few seconds, so the failure is in the log file too,
    // which is what a report carries.
    const records = await recordedLogs(electronApp);
    expect(
      records.filter(
        (record) =>
          record.level === 'error' &&
          record.message === 'Failed to copy the details of an uncaught error'
      )
    ).toHaveLength(1);
  });

  for (const theme of ['light', 'dark'] as const) {
    test(`the screen and its Details fit the smallest window in ${theme} mode`, async ({
      electronApp,
      mainWindow,
    }) => {
      await setUserViaIpc(mainWindow);
      await openErrorBoundaryWith(electronApp, mainWindow, errorWithSecrets);
      await setTheme(mainWindow, theme);
      await resizeWindow(electronApp, mainWindow, MINIMUM_WINDOW_SIZE);

      const { button, text } = details(mainWindow);
      const closed = await button.boundingBox();
      await button.click();
      await expect(text).toBeVisible();
      const open = await button.boundingBox();

      // The text opens below Details out of the flow, so the button somebody
      // just pressed stays where it was rather than moving out from under the
      // pointer.
      expect(open).toEqual(closed);

      // The block takes the keyboard, so the arrow keys scroll it and what it
      // holds is not out of reach for anybody who uses no pointer. The focus
      // ring is the one every control takes, 2 px in the ring color.
      await button.press('Tab');
      await expect(text).toBeFocused();
      const outline = await text.evaluate((element) => {
        const style = getComputedStyle(element);
        return { width: style.outlineWidth, style: style.outlineStyle };
      });
      expect(outline).toEqual({ width: '2px', style: 'solid' });

      // Nothing of the screen is cut off: the pane scrolls as far as the open
      // block reaches, and the whole of it is inside the pane once it has.
      const fits = await text.evaluate((element) => {
        const pane = element.closest('[data-slot="error-screen"]');

        if (pane === null) {
          throw new Error('The error screen is not on the page');
        }

        pane.scrollTop = pane.scrollHeight;
        const block = element.getBoundingClientRect();
        const box = pane.getBoundingClientRect();

        return {
          within: block.top >= box.top - 1 && block.bottom <= box.bottom + 1,
          clipped: element.scrollWidth > element.clientWidth,
        };
      });
      expect(fits).toEqual({ within: true, clipped: false });

      // Every text and control of the open screen passes every axe rule,
      // `color-contrast` included, in this mode at this size.
      await expectNoAxeViolations(mainWindow);
    });
  }

  test('the boundary offers to report the problem, with logs on', async ({
    electronApp,
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    await openErrorBoundary(electronApp, mainWindow);

    // The screen's own sentence, which says why a report is worth anything:
    // nothing of this error left the machine on its own.
    await expect(
      mainWindow.getByText(
        'Nothing about it was sent to us, so a report is how we find out.'
      )
    ).toBeVisible();

    // Report an issue, then the two ways on from here, in ci's order.
    await expect(
      mainWindow.locator('[data-slot="empty-actions"] button')
    ).toHaveText(['Report an issue', 'Reload', 'Back to Projects']);

    // Nothing is reported automatically any more, so the boundary has to ask.
    // It is the one primary button, since a report is how the error reaches us
    // at all and the user will not go hunting for the header button. The brand
    // fill is what makes it that one, so it is read off the screen rather than
    // trusted.
    const primary = mainWindow.getByRole('main').locator('button.bg-primary');
    await expect(primary).toHaveCount(1);
    await expect(primary).toHaveText('Report an issue');

    const report = mainWindow.getByRole('button', { name: 'Report an issue' });
    await expect(report).toBeVisible();
    await report.click();

    // It opens the bug form, not the feedback one: the user is not here to
    // share an opinion. The title says what the dialog is, the pressed kind
    // which of the two forms it shows.
    const dialog = reportDialog(mainWindow);
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByRole('heading', { name: 'Report an issue' })
    ).toBeVisible();
    await expect(
      dialog.getByRole('button', { name: 'Report a bug', exact: true })
    ).toHaveAttribute('aria-pressed', 'true');

    // The report is written in the user's own mail app, so the dialog asks
    // for no text, and for no name and no email address either.
    await expect(dialog.getByRole('textbox')).toHaveCount(0);
    await expect(dialog.getByLabel('Name', { exact: true })).toHaveCount(0);
    await expect(dialog.getByLabel('Email', { exact: true })).toHaveCount(0);

    // The log file defaults ON here and only here: it carries the error, and
    // the user is looking at the failure while deciding.
    await expect(
      dialog.getByRole('switch', { name: 'Add my log file' })
    ).toBeChecked();

    // Dismissing the dialog leaves the boundary's own recovery working.
    await closeReportDialog(mainWindow);
    await mainWindow.getByRole('button', { name: 'Back to Projects' }).click();
    await verifyCurrentRouteHash(mainWindow, '#/projects');
  });

  test('a step of a report that failed stays in the dialog and keeps the screen', async ({
    electronApp,
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);

    // Nothing of this run may reach a mail app, whatever the dialog does.
    await recordExternalOpensViaIpc(electronApp);

    // A folder that is not there, which Core refuses to write the log file
    // into rather than making it.
    await answerSaveDialog(electronApp, {
      filePath: testInfo.outputPath('no-such-folder/elek-io-desktop-log.txt'),
    });
    await openErrorBoundary(electronApp, mainWindow);

    await mainWindow.getByRole('button', { name: 'Report an issue' }).click();
    const dialog = reportDialog(mainWindow);
    await dialog.getByRole('button', { name: 'Write email' }).click();

    // The dialog renders inside the boundary's own fallback, which cannot
    // catch what it renders, so a failure let through here would replace this
    // screen with TanStack Router's bare one. That is why the dialog handles
    // every error type in place.
    await expect(
      dialog.getByText('Could not save your log file')
    ).toBeVisible();

    await closeReportDialog(mainWindow);
    await expect(errorScreenTitle(mainWindow)).toBeVisible();
  });

  /*
    The two below take the computer's own clipboard, so they stand in this file
    rather than beside the other tests of the report dialog: a spec that takes
    something the whole computer holds goes into the file of the spec that
    takes it already, see testing.md.
  */

  test('each part of the report email is copied as the mail app got it', async ({
    electronApp,
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    await clearClipboard(electronApp);
    await recordExternalOpensViaIpc(electronApp);
    await answerSaveDialog(electronApp, {
      filePath: testInfo.outputPath('elek-io-desktop-log.txt'),
    });
    await openErrorBoundary(electronApp, mainWindow);

    await mainWindow.getByRole('button', { name: 'Report an issue' }).click();
    const dialog = reportDialog(mainWindow);
    await dialog.getByRole('button', { name: 'Write email' }).click();

    // What the app handed the system, which is what each part is compared
    // against: the dialog shows the mail itself rather than a text of its own.
    await expect.poll(async () => lastOpenedMail(electronApp)).not.toBeNull();
    const mail = await lastOpenedMail(electronApp);

    const parts = [
      {
        button: 'Copy email address',
        toast: 'Email address copied',
        of: mail?.address,
      },
      { button: 'Copy subject', toast: 'Subject copied', of: mail?.subject },
      { button: 'Copy text', toast: 'Text copied', of: mail?.body },
    ];

    for (const part of parts) {
      await dialog.getByRole('button', { name: part.button }).click();

      // The toast is the only evidence the clipboard took it, since nothing
      // else on screen changes, see ci's messages table.
      await expect(mainWindow.getByText(part.toast)).toBeVisible();

      // Both read with one kind of line break: a mail body ends its lines with
      // a carriage return and a line feed, and Windows keeps a clipboard text
      // that way as well.
      expect(withOneLineBreak(await clipboardText(electronApp))).toBe(
        withOneLineBreak(part.of ?? '')
      );
    }

    await closeReportDialog(mainWindow);
  });

  test('a copy the clipboard refuses says so and keeps the part to select', async ({
    electronApp,
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    await clearClipboard(electronApp);
    await recordExternalOpensViaIpc(electronApp);
    await openErrorBoundary(electronApp, mainWindow);

    await mainWindow.getByRole('button', { name: 'Report an issue' }).click();
    const dialog = reportDialog(mainWindow);
    // Without the log file, so no save panel has to be answered for a mail.
    await dialog.getByRole('switch', { name: 'Add my log file' }).click();
    await dialog.getByRole('button', { name: 'Write email' }).click();

    // A clipboard can refuse a write, the way a system that holds it back
    // does, which is replaced here with one that rejects.
    await mainWindow.evaluate(() => {
      navigator.clipboard.writeText = async (): Promise<void> => {
        await Promise.reject(new Error('E2E clipboard refusal'));
      };
    });
    await dialog.getByRole('button', { name: 'Copy subject' }).click();

    // One sentence for all three parts, and it says the way out, which is the
    // part itself: it stands on screen to select by hand.
    await expect(
      mainWindow.getByText(
        'elek.io Desktop could not copy it. You can select the text and copy it yourself.'
      )
    ).toBeVisible();
    expect(await clipboardText(electronApp)).toBe('');
    await expect(mailPart(dialog, 'subject')).toBeVisible();

    await closeReportDialog(mainWindow);
  });
});
