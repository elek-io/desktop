import {
  expect,
  type ElectronApplication,
  type Page,
  type TestInfo,
} from '@playwright/test';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

import { testDataDirs } from '../fixtures/electronApp.js';

/**
 * Record what the app logs, instead of letting it reach Core's log files.
 *
 * Core's logger is the app's one sink and everything the renderer logs goes to
 * it over the `core:logger:*` channels, so replacing those handlers in the main
 * process records every record the renderer writes, through the app's own code
 * path and the real IPC hop. It is the way to observe what the renderer logs,
 * since a log file is Core's own output. What the main process logs reaches no
 * channel, so a spec about one of those records reads the files with
 * `coreLogRecords` below.
 *
 * Scoped to the current test's app instance, like the other main-process stubs.
 * Core writes nothing while it is in place, which is what makes the records
 * readable, so a spec that needs the real logger does not call this and reads
 * what Core wrote with `coreLogRecords` instead.
 */
export async function recordLogsViaIpc(
  electronApp: ElectronApplication
): Promise<void> {
  await electronApp.evaluate(({ ipcMain }) => {
    globalThis.recordedLogs = [];

    for (const level of ['info', 'warn', 'error']) {
      const channel = `core:logger:${level}`;
      ipcMain.removeHandler(channel);
      // What the app sends over these channels, which is Core's own
      // `LogProps`. Annotated rather than narrowed, since Electron types a
      // handler's arguments as `any`.
      ipcMain.handle(
        channel,
        (
          _event,
          record: {
            source?: string;
            message?: string;
            meta?: Record<string, unknown>;
          }
        ) => {
          globalThis.recordedLogs?.push({
            level,
            source: record.source ?? '',
            message: record.message ?? '',
            meta: record.meta ?? {},
          });
        }
      );
    }
  });
}

/** Every record written since `recordLogsViaIpc`, newest last. */
export async function recordedLogs(
  electronApp: ElectronApplication
): Promise<RecordedLog[]> {
  return electronApp.evaluate(() => globalThis.recordedLogs ?? []);
}

/** What a record of Core's log files says, of the little a spec reads. */
const logFileRecordSchema = z.object({
  level: z.string(),
  message: z.string(),
});

/**
 * What one line of a log file holds, or nothing for a line that is no JSON.
 *
 * A spec polls the files while Core is still writing them, so a line can be
 * half of a record. Such a line is nothing the schema below reads, rather than
 * a failure that leaves the poll.
 */
function jsonOfLine(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch {
    return undefined;
  }
}

/**
 * Every record Core wrote to its log files for this test, newest last.
 *
 * The main process logs through Core itself rather than over the channels
 * `recordLogsViaIpc` watches, so a record of the main process is readable only
 * where Core wrote it. Each test has a data directory of its own, so these are
 * its own records and nobody else's. A line Core wrote in another shape is
 * left out rather than read as something it is not.
 */
export function coreLogRecords(
  testInfo: TestInfo
): { level: string; message: string }[] {
  const logs = coreLogDirectory(testInfo);

  if (existsSync(logs) === false) {
    return [];
  }

  return readdirSync(logs)
    .filter((name) => name.endsWith('.log'))
    .sort()
    .flatMap((name) =>
      readFileSync(path.join(logs, name), 'utf8')
        .split('\n')
        .filter((line) => line.trim() !== '')
        .map((line) => logFileRecordSchema.safeParse(jsonOfLine(line)))
        .flatMap((parsed) => (parsed.success ? [parsed.data] : []))
    );
}

/** Where Core writes the log files of this test, one directory per test. */
export function coreLogDirectory(testInfo: TestInfo): string {
  return path.join(testDataDirs(testInfo).dataDir, 'logs');
}

/**
 * Leave a file where Core makes the directory of its log files, so the log
 * file of a launch after this fails before the app has written a record.
 *
 * It is the failure Core names as the one where it cannot even make the
 * directory the log file belongs in. No system holds a file inside a file, so
 * Core either cannot make that directory or cannot open the log file in it,
 * and which of the two it is, is the system's own answer. Nothing of that
 * answer reaches a screen, so a spec reads the line rather than the code.
 *
 * Call it before the launch whose data directory this is, which is why a spec
 * that uses it launches the app itself.
 */
export function failTheLogFileAtStart(testInfo: TestInfo): void {
  const { dataDir } = testDataDirs(testInfo);

  mkdirSync(dataDir, { recursive: true });
  writeFileSync(coreLogDirectory(testInfo), '');
}

/**
 * Make the log file of a running app fail at its next rotation, and wait until
 * Core has it.
 *
 * It puts a directory where the log file of the next day goes and moves the
 * app's own clock a day on, so the next record rotates the day as it does at
 * midnight: Core archives the day before and then cannot open the new file,
 * because no system opens a directory to write to it. The clock stays moved,
 * which is what an app that ran past midnight is, and from here Core's records
 * reach its console, since the file they were going to could not be opened.
 *
 * The record that rotates is written over the app's own channel, so Core's
 * real logger is what fails. A spec that uses this therefore cannot replace
 * those handlers with `recordLogsViaIpc`.
 */
export async function failTheLogFileAtRotation(
  electronApp: ElectronApplication,
  page: Page,
  testInfo: TestInfo
): Promise<void> {
  // The day the app will rotate to, as the app itself names it: the rotation
  // reads the local day of the machine it runs on, and the file is named after
  // it.
  const nextDay = await electronApp.evaluate(() => {
    const at = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const part = (of: number): string => String(of).padStart(2, '0');

    return `${at.getFullYear()}-${part(at.getMonth() + 1)}-${part(at.getDate())}`;
  });

  mkdirSync(path.join(coreLogDirectory(testInfo), `${nextDay}.log`), {
    recursive: true,
  });

  await electronApp.evaluate(() => {
    const realNow = Date.now;
    const aDayOn = 24 * 60 * 60 * 1000;

    Date.now = () => realNow() + aDayOn;
  });

  // One record of the app's own, which is what rotates the day.
  await page.evaluate(async () =>
    window.ipc.core.logger.info({
      source: 'desktop',
      message: 'A record on the next day',
    })
  );

  // The open of the new file is answered a tick later, so the spec waits for
  // Core to hold the failure rather than for the record to be written.
  await expect
    .poll(async () => logFileFailures(page), {
      message: 'Core never raised a failure of its log file',
    })
    .not.toHaveLength(0);
}

/** What Core says its log file raised, read the way the dialog reads it. */
export async function logFileFailures(page: Page): Promise<string[]> {
  return page.evaluate(async () => window.ipc.core.logger.fileErrors());
}
