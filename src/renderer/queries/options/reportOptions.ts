import { t } from '@lingui/core/macro';
import { type MailReport } from '@root/src/shared/report';
import { queryOptions } from '@tanstack/react-query';

import { customMutationOptions } from '../util';

/**
 * Report an issue, which is a mail the editor writes in their own mail app.
 *
 * Nothing here sends anything. The log file is written where the editor picks
 * it, and the mail opens in their mail app with the versions, the system and
 * the name of that file, so they send the report themselves from their own
 * address. See `components/report-dialog.tsx`.
 */
export const reportOptions = {
  saveLog: customMutationOptions({
    mutationFn: async () => window.ipc.electron.report.saveLog(),
    meta: {
      method: 'save',
      objectType: 'report',
    },
    toasts: {
      // The mail opens next and the dialog says what is left after it, so a
      // toast would answer a step that is not over.
      success: null,
      error: () => t`Could not save your log file`,
    },
    onSuccess: async (_saved, _variables, _result, context) => {
      // The file is written outside every Project, so nothing the app read of
      // a Project changed. The mail is read again, because the main process
      // puts the name of the file it just wrote into the mail's text and the
      // key of that read cannot say which file that is.
      await context.client.invalidateQueries({
        queryKey: ['report', 'mail'],
      });
    },
  }),
  openMail: customMutationOptions({
    mutationFn: window.ipc.electron.report.openMail,
    meta: {
      method: 'create',
      objectType: 'report',
    },
    toasts: {
      // The mail app opens with the mail in it, which the editor watches
      // happen, and the dialog says what is left to do with it. A mail app
      // that does not open is answered where that happens, so what is left
      // for this sentence is a report this app could not write at all.
      success: null,
      error: () => t`Could not write your report`,
    },
    onSuccess: () => {
      // A report is written in the editor's mail app. Nothing in the app reads
      // one back, so there is no cache to update.
    },
  }),
  /**
   * The subject and the text of the mail this report opens, which the dialog
   * shows for the editor to copy.
   *
   * A read the dialog answers itself, so `throwOnError` is off here rather than
   * at the dialog, because nothing else reads it: the dialog can be mounted
   * inside the root error boundary's own fallback, which cannot catch what it
   * renders, and an editor who has the address can send the report without
   * these two. Nothing retries, so a refusal leaves the dialog standing with
   * the address at once rather than after three waits, and the dialog logs the
   * failure the way a pane's boundary logs one. See
   * contributing/error-handling.md.
   *
   * It keeps nothing once the dialog closes: the mail is worded in the
   * editor's own language, which the key does not name, so a language changed
   * between two reports would otherwise show the words of the one before it.
   */
  mail: (report: MailReport) =>
    queryOptions({
      queryKey: ['report', 'mail', report],
      queryFn: async () => {
        return await window.ipc.electron.report.getMail(report);
      },
      throwOnError: false,
      retry: false,
      gcTime: 0,
    }),
};
