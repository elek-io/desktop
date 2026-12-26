import { t } from '@lingui/core/macro';
import { app, dialog, nativeImage, shell } from 'electron';
import Path from 'node:path';

import type ElekIoCore from '@elek-io/core';

import icon from '../../resources/icon.png?asset';
import { activateAppLocale } from '../shared/i18n.js';
import { errorLogAttributes } from '../shared/logError.js';
import {
  reportAddress,
  type MailReport,
  type ReportError,
} from '../shared/report.js';

/**
 * The longest address `shell.openExternal` takes.
 *
 * Windows refuses a longer one, which is the one platform with a limit. The
 * same limit holds on every platform here, so one mail is composed the same
 * way everywhere and the editor reads the same report wherever they send it
 * from.
 */
const addressLengthLimit = 2081;

/** How wide the file the editor drags out of the dialog is drawn. */
const dragIconSize = 64;

/**
 * Report an issue, which is a mail the editor writes in their own mail app.
 *
 * Nothing leaves elek.io Desktop here. The editor saves their log file where
 * they pick, the app fills in a new mail to elek.io with the versions, the
 * system and the name of that file, and the editor sends it themselves from
 * their own address. See contributing/error-handling.md.
 */
export class Report {
  /**
   * The log file the editor last saved, or `null` until they saved one.
   *
   * Kept here rather than handed back and forth, so the renderer names no path
   * and the drag and Show in folder can only reach the file this process
   * wrote.
   */
  private savedLogFilePath: string | null = null;

  constructor(private readonly core: ElekIoCore) {}

  /**
   * Asks the editor where to save their log file and lets Core write it there.
   *
   * Answers the name of the file, or `null` when the editor cancels, after
   * which no mail opens. A failure of the write is thrown on, so the dialog
   * says why and names no file that is not there.
   */
  async saveLog(
    window: Electron.BrowserWindow | null
  ): Promise<{ fileName: string } | null> {
    await this.speakTheEditorsLanguage();

    const options: Electron.SaveDialogOptions = {
      title: t`Save your log file`,
      buttonLabel: t`Save log file`,
      defaultPath: this.logFileName(),
      filters: [{ name: t`Text file`, extensions: ['txt'] }],
    };
    const result =
      window === null
        ? await dialog.showSaveDialog(options)
        : await dialog.showSaveDialog(window, options);

    if (result.canceled === true) {
      return null;
    }

    await this.core.logger.saveTail({ filePath: result.filePath });
    this.savedLogFilePath = result.filePath;

    return { fileName: Path.basename(result.filePath) };
  }

  /**
   * Hands the saved log file to whatever the editor drags it into, which is
   * their mail app or their browser's webmail.
   *
   * It drags the file this process saved last, since the renderer sends no
   * path. Before anything was saved there is nothing to drag.
   */
  dragLog(webContents: Electron.WebContents): void {
    if (this.savedLogFilePath === null) {
      return;
    }

    webContents.startDrag({
      file: this.savedLogFilePath,
      icon: nativeImage
        .createFromPath(icon)
        .resize({ width: dragIconSize, height: dragIconSize }),
    });
  }

  /**
   * Opens the folder the saved log file is in, with the file marked.
   *
   * The way to the file for everybody who does not drag, which is what WCAG
   * 2.5.7 asks for beside a drag.
   */
  showLog(): void {
    if (this.savedLogFilePath === null) {
      return;
    }

    shell.showItemInFolder(this.savedLogFilePath);
  }

  /**
   * Opens a new mail to elek.io in the editor's own mail app, filled in.
   *
   * Nothing is sent here: the mail app shows the mail, and the editor sends it
   * from their own address once they have written what happened.
   *
   * A system where nothing handles a mail address opens nothing, which Windows
   * reports and Linux does not, so it is written down rather than answered.
   * The dialog names the address and the log file either way, which is what an
   * editor on webmail needs as well.
   */
  async openMail(report: MailReport): Promise<void> {
    await this.speakTheEditorsLanguage();

    const address = this.mailAddress(report);

    try {
      await shell.openExternal(address);
    } catch (error) {
      this.core.logger.error({
        source: 'desktop',
        message: 'Could not open a mail app for a report',
        meta: errorLogAttributes(error),
      });
    }
  }

  /**
   * Puts the editor's language on the catalog of this process, which carries
   * no active one of its own.
   *
   * The save panel and the mail are read by the editor, so they are worded in
   * the language the window speaks. It is read per call rather than once at
   * the start, so a language the editor changes in their profile is the
   * language of their next report. A User that cannot be read leaves the
   * system's language, which the box of a start that failed takes as well.
   */
  private async speakTheEditorsLanguage(): Promise<void> {
    const user = await this.core.user.get().catch(() => null);

    activateAppLocale(user?.language ?? app.getLocale());
  }

  /** The address of the filled in mail, short enough for every system. */
  private mailAddress(report: MailReport): string {
    const subject =
      report.type === 'bug'
        ? t`Bug report from elek.io Desktop ${app.getVersion()}`
        : t`Feedback on elek.io Desktop ${app.getVersion()}`;
    // A report carries the error only when the editor added their log file,
    // because the log file is where they said what may leave this computer.
    const errorText =
      report.type === 'bug' && report.hasLogFile && report.error !== null
        ? this.errorTextOf(report.error)
        : null;
    const fileName =
      report.type === 'bug' && report.hasLogFile
        ? this.savedLogFileName()
        : null;

    const addressOf = (errorLines: string[], isShortened: boolean): string =>
      this.mailTo(
        subject,
        this.mailText({ report, fileName, errorLines, isShortened })
      );

    if (errorText === null) {
      return addressOf([], false);
    }

    const [errorLines, isShortened] = this.errorThatFits(errorText, addressOf);

    return addressOf(errorLines, isShortened);
  }

  /**
   * The lines of the error the mail has room for, and whether it dropped any.
   *
   * Whole lines go first, from the end, because a line is one frame of what
   * went wrong. A first line that is longer than the mail on its own is cut to
   * what fits, so the mail still says which error this report is about. The
   * whole error is in the log file either way, which the mail says.
   */
  private errorThatFits(
    errorText: string,
    address: (lines: string[], isShortened: boolean) => string
  ): [string[], boolean] {
    const lines = errorText.split('\n');

    for (let kept = lines.length; kept > 1; kept--) {
      const taken = lines.slice(0, kept);

      if (address(taken, kept < lines.length).length <= addressLengthLimit) {
        return [taken, kept < lines.length];
      }
    }

    const [first = ''] = lines;
    const isShortened = lines.length > 1;

    if (address([first], isShortened).length <= addressLengthLimit) {
      return [[first], isShortened];
    }

    const room = addressLengthLimit - address([''], true).length;

    // Nothing of the error fits beside the rest of the mail, so the mail
    // carries none of it rather than an empty line under its heading.
    return room <= 0 ? [[], false] : [[cutToEncodedLength(first, room)], true];
  }

  /**
   * The whole mail, as the address that opens it.
   *
   * The recipient stands as it is, which is how every mail address is written
   * and what every mail app reads. Only the subject and the text are encoded,
   * since those carry whatever the report says.
   */
  private mailTo(subject: string, text: string): string {
    return `mailto:${reportAddress}?subject=${encodeURIComponent(
      subject
    )}&body=${encodeURIComponent(text)}`;
  }

  /**
   * What the mail says, which is what the editor writes on top of.
   *
   * The versions and the system stand below it as they are, the way the error
   * screen's details do: they are read by whoever answers the report, and no
   * language has a form of its own for a version number.
   */
  private mailText({
    report,
    fileName,
    errorLines,
    isShortened,
  }: {
    report: MailReport;
    fileName: string | null;
    errorLines: string[];
    isShortened: boolean;
  }): string {
    const blocks: string[] = [
      report.type === 'bug'
        ? t`Write what went wrong: what you did just before it, roughly when, and what you expected instead.`
        : t`Write what you would like to tell us: what is missing, what got in your way, or what you would like to see next.`,
    ];

    if (fileName !== null) {
      blocks.push(
        t`Attach the file ${fileName}, which elek.io Desktop saved on this computer.`
      );
    }

    blocks.push(this.versionLines().join('\n'));

    if (errorLines.length > 0) {
      const notes = [t`The whole error is in the log file.`];

      if (isShortened) {
        notes.unshift(t`elek.io Desktop shortened the error to fit this mail.`);
      }

      blocks.push(
        [t`The error this report is about:`, ...errorLines, ...notes].join('\n')
      );
    }

    // A mail app reads the end of a line as CRLF, which is what a mail body
    // holds, see contributing/error-handling.md.
    return blocks.join('\n\n').replaceAll('\n', '\r\n');
  }

  /**
   * Which elek.io Desktop, which elek.io Core and which system this report
   * comes from.
   *
   * Every name here is a product's or a runtime's own, which no language
   * translates, and every value is a version.
   */
  private versionLines(): string[] {
    const { electron, chrome, node } = process.versions;

    return [
      `elek.io Desktop ${app.getVersion()}`,
      `elek.io Core ${this.core.coreVersion}`,
      `Electron ${electron}, Chromium ${chrome}, Node ${node}`,
      `${process.platform} ${process.getSystemVersion()} ${process.arch}`,
    ];
  }

  /**
   * The error as the error screen opens its Details, masked the same way.
   *
   * Core's own text, so it is masked where Core runs: the home folder, an
   * address with a credential in it and an email address do not reach the mail
   * either.
   */
  private errorTextOf(error: ReportError): string {
    // Core's own error, which it writes in English and no language has a form
    // of its own for, the way the type itself has none. An error that carries
    // no type is no `CoreError`, so it opens with its message alone.
    const text =
      error.type === null
        ? error.message
        : `CoreError [${error.type}]: ${error.message}`;

    return this.core.logger.mask(text);
  }

  /** The name of the log file the editor saved, or `null` for none. */
  private savedLogFileName(): string | null {
    return this.savedLogFilePath === null
      ? null
      : Path.basename(this.savedLogFilePath);
  }

  /** What the save dialog offers as the name of the log file. */
  private logFileName(): string {
    // The name of a file rather than a word, and the same in every language.
    return `elek-io-desktop-log-${new Date().toISOString().slice(0, 10)}.txt`;
  }
}

/**
 * As much of a text as fits into `room` characters once it is encoded.
 *
 * Counted per code point, since one character can take up to twelve
 * characters encoded and a pair must not be cut in half.
 */
function cutToEncodedLength(text: string, room: number): string {
  let taken = '';
  let length = 0;

  for (const character of text) {
    length += encodeURIComponent(character).length;

    if (length > room) {
      return taken;
    }

    taken += character;
  }

  return taken;
}
