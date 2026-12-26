import { t } from '@lingui/core/macro';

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
    onSuccess: () => {
      // The file is written outside every Project, so nothing the app read
      // changed and no query is invalidated.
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
};
