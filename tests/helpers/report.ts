import {
  expect,
  type ElectronApplication,
  type Locator,
  type Page,
} from '@playwright/test';

import type { MailReport } from '../../src/shared/report.js';
import { externalOpens } from './external.js';

/**
 * The report dialog, scoped so its controls are never confused with the
 * triggers that opened it (the dialog's title, the Help item and the error
 * screen's button all say "Report an issue").
 */
export function reportDialog(page: Page): Locator {
  return page.getByRole('dialog');
}

/**
 * Open the report dialog from Help, which is on every route.
 *
 * Help holds the documentation, Report an issue and the versions, so the dialog
 * is two steps away rather than one.
 */
export async function openReportDialogFromHeader(page: Page): Promise<Locator> {
  await openHelpMenu(page);
  await page.getByRole('menuitem', { name: 'Report an issue' }).click();

  const dialog = reportDialog(page);
  await expect(dialog).toBeVisible();

  return dialog;
}

/** Open the header's Help menu and wait for its items. */
export async function openHelpMenu(page: Page): Promise<Locator> {
  await page.getByRole('button', { name: 'Help' }).click();

  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();

  return menu;
}

/**
 * Switch the open dialog between its two forms. The dialog's title says
 * "Report an issue" in both, so this asserts the pressed button, which is what
 * says which form is shown.
 */
export async function switchReportMode(
  dialog: Locator,
  mode: 'Report a bug' | 'Share feedback'
): Promise<void> {
  const kind = dialog.getByRole('button', { name: mode, exact: true });

  await kind.click();
  await expect(kind).toHaveAttribute('aria-pressed', 'true');
}

/**
 * Close the report dialog with its secondary button, which says Cancel until
 * a mail was written and Close after it. Escape and a click outside do not
 * close it, so a stray one cannot take away the address and the file that are
 * left to use.
 */
export async function closeReportDialog(page: Page): Promise<void> {
  const dialog = reportDialog(page);
  await expect(dialog).toBeVisible();
  await dialog
    .getByRole('button', { name: 'Cancel' })
    .or(dialog.getByRole('button', { name: 'Close' }))
    .click();
  await expect(dialog).toBeHidden();
}

/** The log file row of the dialog, which the editor drags into their mail. */
export function savedLogFileRow(dialog: Locator): Locator {
  return dialog.locator('[data-slot="report-log-file"]');
}

/**
 * The line beside the log file switch that says the file can miss what
 * happened, which stands only once Core's log file failed.
 */
export function logFileGapLine(dialog: Locator): Locator {
  return dialog.locator('[data-slot="report-log-gap"]');
}

/**
 * One of the three parts of the mail the dialog shows to copy, by its own
 * marking rather than by the words of its label, which are translated.
 */
export function mailPart(
  dialog: Locator,
  part: 'address' | 'subject' | 'text'
): Locator {
  return dialog.locator(`[data-slot="report-mail-${part}"]`);
}

/** The three parts of the mail together, in the order they stand in. */
export function mailParts(dialog: Locator): Locator {
  return dialog.locator(
    '[data-slot="report-mail-address"], [data-slot="report-mail-subject"], [data-slot="report-mail-text"]'
  );
}

/** A mail elek.io Desktop asked the system to open, read back apart. */
export interface OpenedMail {
  /** Who the mail goes to */
  address: string;
  /** Its subject */
  subject: string;
  /** Its text, with the line breaks it carries */
  body: string;
}

/**
 * The last mail the app asked the system to open, or `null` for none.
 *
 * Read off the addresses `recordExternalOpensViaIpc` collects, because that is
 * all a test can see of a mail: the app hands the address to the system and
 * the mail itself is drawn by the editor's own mail app.
 */
export async function lastOpenedMail(
  electronApp: ElectronApplication
): Promise<OpenedMail | null> {
  const opened = await externalOpens(electronApp);
  const mail = opened.filter((address) => address.startsWith('mailto:')).at(-1);

  if (mail === undefined) {
    return null;
  }

  const address = new URL(mail);

  return {
    address: decodeURIComponent(address.pathname),
    subject: address.searchParams.get('subject') ?? '',
    body: address.searchParams.get('body') ?? '',
  };
}

/**
 * Answer the save panel of the report with a path, or with a cancel, and
 * record what the app asked it for.
 *
 * The panel is opened by the main process itself rather than over the window's
 * dialog channel, because the renderer sends no path, so this replaces
 * Electron's own call the way `recordExternalOpensViaIpc` replaces the one
 * that opens an address. No test can drive a native panel, so what the app
 * asks for is what a spec asserts.
 */
export async function answerSaveDialog(
  electronApp: ElectronApplication,
  answer: { filePath: string } | 'cancel'
): Promise<void> {
  await electronApp.evaluate(({ dialog }, canned) => {
    globalThis.fileDialogCalls = globalThis.fileDialogCalls ?? [];
    // Both of Electron's own shapes in one, since the main process calls it
    // with a window and without one. The real one is async, so the
    // replacement has to be too, and it has nothing to await, as
    // `recordExternalOpensViaIpc` has not either.
    const answerPanel = async (
      first: Electron.BrowserWindow | Electron.SaveDialogOptions,
      second?: Electron.SaveDialogOptions
    ): Promise<Electron.SaveDialogReturnValue> => {
      await Promise.resolve(
        globalThis.fileDialogCalls?.push({
          dialog: 'save',
          options: second ?? first,
        })
      );

      return canned === 'cancel'
        ? { canceled: true, filePath: '' }
        : { canceled: false, filePath: canned.filePath };
    };

    dialog.showSaveDialog = answerPanel;
  }, answer);
}

/**
 * Record what the app asks the system to show in a folder, and what it hands
 * to a drag, instead of opening a file manager or starting one.
 *
 * Both are scoped to the current test's app instance, like the other main
 * process stubs. A drag is replaced on the window's own `webContents`, which
 * is what the main process drags from.
 */
export async function recordLogFileWays(
  electronApp: ElectronApplication
): Promise<void> {
  await electronApp.evaluate(({ BrowserWindow, shell }) => {
    globalThis.shownInFolder = [];
    globalThis.draggedFiles = [];

    shell.showItemInFolder = (fullPath: string): void => {
      globalThis.shownInFolder?.push(fullPath);
    };

    for (const window of BrowserWindow.getAllWindows()) {
      window.webContents.startDrag = (item: { file: string }): void => {
        globalThis.draggedFiles?.push(item.file);
      };
    }
  });
}

/** Every file the app asked the system to show in its folder, in order. */
export async function shownInFolder(
  electronApp: ElectronApplication
): Promise<string[]> {
  return electronApp.evaluate(() => globalThis.shownInFolder ?? []);
}

/**
 * Hand one of the two channels that compose a mail something that is no
 * report, and read back what it refused it with.
 *
 * Each shape is named here and built inside the window, where a renderer would
 * build it. No screen can send any of them, so the guard is observed here
 * rather than through the dialog, as the masking guard beside it is. Both
 * channels parse the same schema, so each one is handed the same shapes.
 */
export async function reportMailViaIpc(
  page: Page,
  channel: 'openMail' | 'getMail',
  shape: 'two problems at once' | 'a BigInt' | 'a value that points at itself'
): Promise<{ accepted: boolean; text: string }> {
  return page.evaluate(
    async ({ channel: which, shape: what }) => {
      const shapes: Record<string, () => unknown> = {
        'two problems at once': () => ({
          type: 'bug',
          hasLogFile: 'yes',
          error: { type: '' },
        }),
        'a BigInt': () => ({ type: 'bug', hasLogFile: 1n, error: null }),
        'a value that points at itself': () => {
          const loop: Record<string, unknown> = {
            type: 'bug',
            hasLogFile: true,
          };
          loop['error'] = loop;

          return loop;
        },
      };
      const value = shapes[what]?.();
      const call =
        which === 'openMail'
          ? window.ipc.electron.report.openMail
          : window.ipc.electron.report.getMail;

      try {
        // The cast is the point of the test: the bridge is typed to the one
        // thing it takes, so handing it anything else needs the type out of the
        // way. What the main process does with it is what this measures.
        await call(value as MailReport);

        return { accepted: true, text: '' };
      } catch (error) {
        return { accepted: false, text: String(error) };
      }
    },
    { channel, shape }
  );
}

/** Every file the app handed to a drag, in order. */
export async function draggedFiles(
  electronApp: ElectronApplication
): Promise<string[]> {
  return electronApp.evaluate(() => globalThis.draggedFiles ?? []);
}
