import { queryOptions } from '@tanstack/react-query';

/**
 * What Core's own log file raised, which is the one thing the renderer asks
 * its logger rather than tells it.
 *
 * Core keeps the labels, so Desktop only gives them words: Report an issue
 * says beside the log file switch that the file can miss what happened, see
 * `components/report-dialog.tsx`.
 */
export const loggerOptions = {
  /**
   * Each label Core's log file raised since Core started, and nothing while
   * it was written.
   *
   * Read again every time the bug form mounts, which `staleTime` is what
   * allows: the client holds every read as fresh forever, so a form opened
   * before a failure would keep answering with the list from then on. Core's
   * list holds every failure since it started, so a failure at start, a
   * Reload and a window that opened later all read the same one.
   *
   * A read the dialog answers itself, so `throwOnError` is off here rather
   * than at the dialog, because nothing else reads it: the dialog can be
   * mounted inside the root error boundary's own fallback, which cannot catch
   * what it renders. Nothing retries either, and the line stays away while the
   * read failed, as it does while nothing failed. The dialog logs the failure
   * the way a pane's boundary logs one. See contributing/error-handling.md.
   */
  fileErrors: () =>
    queryOptions({
      queryKey: ['logger', 'fileErrors'],
      queryFn: async () => {
        return await window.ipc.core.logger.fileErrors();
      },
      staleTime: 0,
      throwOnError: false,
      retry: false,
    }),
};
