import { type ElectronApplication, type TestInfo } from '@playwright/test';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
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
  const logs = path.join(testDataDirs(testInfo).dataDir, 'logs');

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
