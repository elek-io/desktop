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
  type ReportMail,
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

    const mail = this.mailOf(report);

    try {
      await shell.openExternal(this.mailTo(mail.subject, mail.text));
    } catch (error) {
      this.core.logger.error({
        source: 'desktop',
        message: 'Could not open a mail app for a report',
        meta: errorLogAttributes(error),
      });
    }
  }

  /**
   * The subject and the text of the mail this report opens, for the dialog to
   * show and copy.
   *
   * It opens nothing and writes nothing. The mail comes out of the same
   * composition `openMail` hands the system, bounded the same way, so what the
   * mail app got and what the editor copies are the same text. An editor whose
   * mail app did not open, or who writes from webmail, pastes these two into a
   * new mail themselves.
   */
  async getMail(report: MailReport): Promise<ReportMail> {
    await this.speakTheEditorsLanguage();

    return this.mailOf(report);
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

  /**
   * The filled in mail, short enough for every system to open as an address.
   *
   * The one composition both channels answer out of: `openMail` hands the
   * address it makes to the system, and `getMail` hands the subject and the
   * text to the dialog.
   */
  private mailOf(report: MailReport): ReportMail {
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
    const savedFileName =
      report.type === 'bug' && report.hasLogFile
        ? this.savedLogFileName()
        : null;

    const candidate = (
      fileName: string | null,
      errorLines: string[],
      isShortened: boolean
    ): ReportMail => ({
      subject,
      text: this.mailText({ report, fileName, errorLines, isShortened }),
    });

    // What the mail says about an error takes room of its own, whether any of
    // the error fits or not: a line of it and the two notes below.
    const errorFrame = errorText === null ? [] : [''];

    // The editor names the log file themselves, so its name is the one part of
    // this mail that has no length of its own. It goes where the mail would not
    // fit with it, or where the mail would have no room left to say what became
    // of the error, since the dialog shows the saved file either way while the
    // error stands in the mail alone. A name is never cut, because half a name
    // points at no file.
    const fileName =
      this.addressLengthOf(
        candidate(savedFileName, errorFrame, errorText !== null)
      ) < addressLengthLimit
        ? savedFileName
        : null;

    const mailWith = (errorLines: string[], isShortened: boolean): ReportMail =>
      candidate(fileName, errorLines, isShortened);

    if (errorText === null) {
      return mailWith([], false);
    }

    const [errorLines, isShortened] = this.errorThatFits(errorText, mailWith);

    return mailWith(errorLines, isShortened);
  }

  /**
   * How long the address this mail opens as is, which is what every bound here
   * is measured against.
   */
  private addressLengthOf(mail: ReportMail): number {
    return this.mailTo(mail.subject, mail.text).length;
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
    mailWith: (lines: string[], isShortened: boolean) => ReportMail
  ): [string[], boolean] {
    // Only the first `addressLengthLimit` characters of the error can ever
    // reach the mail, since the error shares the address with the rest of it
    // and encoding only makes a character longer. The loop below builds and
    // encodes the whole address once per line, so it runs over that much
    // rather than over an error of any size: an error of 20000 lines held this
    // process for 48 seconds without the cut and takes 3 ms with it. The whole
    // error is in the log file, which the mail says.
    const lines = errorText.slice(0, addressLengthLimit).split('\n');

    for (let kept = lines.length; kept > 1; kept--) {
      const taken = lines.slice(0, kept);

      if (
        this.addressLengthOf(mailWith(taken, kept < lines.length)) <=
        addressLengthLimit
      ) {
        return [taken, kept < lines.length];
      }
    }

    const [first = ''] = lines;
    const isShortened = lines.length > 1;

    if (
      this.addressLengthOf(mailWith([first], isShortened)) <= addressLengthLimit
    ) {
      return [[first], isShortened];
    }

    const room =
      addressLengthLimit - this.addressLengthOf(mailWith([''], true));
    const cut = cutToEncodedLength(first, room);

    // Where not one character of the first line fits, the mail carries none of
    // the error rather than an empty line under its heading. It still says that
    // it shortened the error and where the whole of it is, which there is
    // always room for: the log file's name is kept only where those two
    // sentences fit beside it.
    return [cut === '' ? [] : [cut], true];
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

    if (errorLines.length > 0 || isShortened) {
      const notes = [t`The whole error is in the log file.`];

      if (isShortened) {
        notes.unshift(t`elek.io Desktop shortened the error to fit this mail.`);
      }

      // The heading stands only where a line of the error follows it. Where
      // nothing of the error fit, the two notes say that on their own, so
      // nobody looks in the mail for an error it does not carry.
      blocks.push(
        errorLines.length === 0
          ? notes.join('\n')
          : [t`The error this report is about:`, ...errorLines, ...notes].join(
              '\n'
            )
      );
    }

    // A mail body ends each of its lines with CRLF, which is what the mail
    // format says. Thunderbird reads CRLF and a bare line feed alike as one
    // line break and shows no carriage return as a character, on Windows and
    // on Linux, so CRLF is the ending both readings accept.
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
