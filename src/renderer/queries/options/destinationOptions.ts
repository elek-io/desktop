import { queryOptions } from '@tanstack/react-query';

import type { ListDestinationsProps } from '@elek-io/core';

export const destinationOptions = {
  /**
   * The websites of a Project, newest first.
   *
   * A website is the one kind of Destination there is. Nothing in the app adds
   * or changes one yet, so this is read where a website has to be named by the
   * name it was given, which today is the sync dialog, see
   * `components/sync-dialog.tsx`. There is no read of one website, because a
   * refusal names several at once and the list answers them in one call.
   */
  list: (props: ListDestinationsProps) =>
    queryOptions({
      queryKey: [
        'projects',
        props.projectId,
        'current',
        'destinations',
        'list',
      ],
      queryFn: async () => {
        return await window.ipc.core.destinations.list(props);
      },
      throwOnError: true,
    }),
};
