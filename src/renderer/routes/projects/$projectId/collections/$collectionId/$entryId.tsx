import { useLingui } from '@lingui/react/macro';
import {
  Outlet,
  createFileRoute,
  type ErrorComponentProps,
} from '@tanstack/react-router';
import type { ReactElement } from 'react';

import { entryTitle } from '@renderer/components/fields/entry-title';
import { NoLongerExists } from '@renderer/components/no-longer-exists';
import { Pane } from '@renderer/components/pane';
import { useBreadcrumb } from '@renderer/hooks/useBreadcrumb';
import { useProject } from '@renderer/hooks/useProject';
import { useQueryNoError } from '@renderer/hooks/useQueryNoError';
import { queryClient, queryOptions } from '@renderer/queries';

export const Route = createFileRoute(
  '/projects/$projectId/collections/$collectionId/$entryId'
)({
  component: ProjectCollectionEntryLayout,
  errorComponent: EntryNoLongerExists,
});

/**
 * An address kept from a deleted Entry, in one pane in place of the editor and
 * its History, so the Collection's list of Entries beside it stays.
 *
 * The way back is the Collection, named by what somebody called it. Its name is
 * read out of the cache rather than fetched, because the list beside this pane
 * was drawn from the same read, and a fetch that failed here would escape this
 * boundary. Without it the way back is the list of Collections, which is one
 * step further out and says nothing that is not true.
 */
function EntryNoLongerExists({ error }: ErrorComponentProps): ReactElement {
  const { t } = useLingui();
  const { projectId, collectionId } = Route.useParams();
  const { translateContent } = useProject();
  const collection = queryClient.getQueryData(
    queryOptions.collections.read({ projectId, id: collectionId }).queryKey
  );
  const listName =
    collection === undefined
      ? undefined
      : translateContent({
          key: 'collection.name.plural',
          record: collection.name.plural,
        });

  return (
    <Pane name={t`this Entry`}>
      {listName === undefined ? (
        <NoLongerExists
          error={error}
          kind="collection"
          backTo={{
            to: '/projects/$projectId/collections',
            params: { projectId },
          }}
        />
      ) : (
        <NoLongerExists
          error={error}
          kind="entry"
          listName={listName}
          backTo={{
            to: '/projects/$projectId/collections/$collectionId',
            params: { projectId, collectionId },
          }}
        />
      )}
    </Pane>
  );
}

function ProjectCollectionEntryLayout(): ReactElement {
  const { projectId, collectionId, entryId } = Route.useParams();
  const {
    userQuery: { data: user },
  } = useProject();
  const { data: entry, isPending: isReadingEntry } = useQueryNoError(
    queryOptions.entries.read({
      projectId,
      collectionId,
      id: entryId,
    })
  );
  const { data: collection, isPending: isReadingCollection } = useQueryNoError(
    queryOptions.collections.read({ projectId, id: collectionId })
  );
  // The crumb names the Entry the way every other place does, in the language
  // the person reads the app in.
  useBreadcrumb(
    Route,
    isReadingEntry || isReadingCollection || user === null || user === undefined
      ? undefined
      : entryTitle({ entry, collection, language: user.language })
  );

  return <Outlet />;
}
