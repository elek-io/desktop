import { parseIpcError } from '@root/src/shared/ipcError';
import { errorLogAttributes } from '@root/src/shared/logError';
import { useEffect } from 'react';

import { logToCore } from '@renderer/lib/logToCore';

/**
 * The failures already written to the log file, so one of them reaches it once
 * however often the screen that read it renders, and however many screens read
 * the same thing.
 *
 * Two readers of one read are the normal case: the sidebar's card stands above
 * every pane, and the screen beside it reads the same check. A `WeakSet`, so
 * nothing is added to the error itself and a failure is forgotten with the
 * object that carried it.
 */
const logged = new WeakSet<Error>();

/**
 * Every read a screen answers itself that failed, in the log file, the way a
 * pane's boundary writes one.
 *
 * These reads are answered where they belong rather than by the boundary, so
 * nothing else would write them down, see contributing/error-handling.md. From
 * an effect rather than the render body, and once per error, so a re-render
 * does not write the same record again.
 *
 * `prefix` is what the record is named after, such as `Project card check
 * error`, so one grep of a log file finds the reads of one screen and nothing
 * else. It names the read rather than anything an editor typed, and a log file
 * is diagnostics, so it stays in one language.
 */
export function useLoggedReadFailures(
  errors: (Error | null)[],
  prefix: string
): void {
  useEffect(() => {
    for (const error of errors) {
      if (error === null || logged.has(error)) {
        continue;
      }

      logged.add(error);

      void logToCore(
        'error',
        `${prefix}: ${parseIpcError(error).message}`,
        errorLogAttributes(error)
      );
    }
  }, [errors, prefix]);
}
