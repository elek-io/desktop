import { t } from '@lingui/core/macro';
import { queryOptions } from '@tanstack/react-query';

import { customMutationOptions } from '../util';

/**
 * Where an update of elek.io Desktop stands, and the click that installs it.
 *
 * The main process says every change of the state itself, which the header's
 * update button writes into this one query, so every screen that reads it
 * reads the same state. See `components/app-header.tsx`.
 */
export const updateOptions = {
  state: () =>
    queryOptions({
      queryKey: ['update'],
      queryFn: async () => {
        return await window.ipc.electron.update.getState();
      },
    }),
  install: customMutationOptions({
    mutationFn: async () => {
      await window.ipc.electron.update.install();
    },
    meta: {
      method: 'install',
      objectType: 'update',
    },
    toasts: {
      // The app closes and starts again, which is its own answer.
      success: null,
      error: () => t`Could not install the update`,
    },
    onSuccess: () => undefined,
  }),
};
