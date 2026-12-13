import { useLingui } from '@lingui/react/macro';
import {
  Outlet,
  createFileRoute,
  useMatches,
  type ErrorComponentProps,
} from '@tanstack/react-router';
import { useCallback, useMemo, useState, type ReactElement } from 'react';

import { EntryListPane } from '@renderer/components/entry-list';
import { NoLongerExists } from '@renderer/components/no-longer-exists';
import { Pane, Panes } from '@renderer/components/pane';
import { useBreadcrumb } from '@renderer/hooks/useBreadcrumb';
import { CollectionScreenContext } from '@renderer/hooks/useCollectionScreen';
import { useProject } from '@renderer/hooks/useProject';
import { useQueryNoError } from '@renderer/hooks/useQueryNoError';
import { queryOptions } from '@renderer/queries';

export const Route = createFileRoute(
  '/projects/$projectId/collections/$collectionId'
)({
  component: ProjectCollectionLayout,
  errorComponent: CollectionNoLongerExists,
});

/**
 * An address kept from a deleted Collection, which fills the panel: a
 * Collection has no list beside it, since every one of them is a row of the
 * Project's own sidebar.
 */
function CollectionNoLongerExists({
  error,
}: ErrorComponentProps): ReactElement {
  const { projectId } = Route.useParams();

  return (
    <NoLongerExists
      error={error}
      kind="collection"
      backTo={{ to: '/projects/$projectId/collections', params: { projectId } }}
    />
  );
}

/**
 * The settings of a Collection, which ci draws as one page rather than beside
 * the list of its Entries.
 */
// The route's own id, which nobody reads as words.
// eslint-disable-next-line lingui/no-unlocalized-strings
const SETTINGS_ROUTE = '/projects/$projectId/collections/$collectionId/update';

/**
 * A Collection's Entries beside whatever of it is open: an Entry's editor with
 * its History, the form for a new Entry, or nothing at all.
 *
 * It is a layout route, so the list stays as it is while an Entry opens, is
 * saved or is left, which is what keeps a filter somebody typed and the place
 * they had scrolled to.
 *
 * A Single Entry holds one Entry, so it gets no list beside it and its index
 * opens that Entry itself, see `$collectionId/index.tsx`.
 */
function ProjectCollectionLayout(): ReactElement {
  const { t } = useLingui();

  const { projectId, collectionId } = Route.useParams();
  const {
    projectQuery: { data: project, isPending: isReadingProject },
    translateContent,
  } = useProject();
  const { data: collection, isPending: isReadingCollection } = useQueryNoError(
    queryOptions.collections.read({
      projectId: projectId,
      id: collectionId,
    })
  );
  const { data: entries, isPending: isListingEntries } = useQueryNoError(
    queryOptions.entries.list({ projectId, collectionId, limit: 0 })
  );
  useBreadcrumb(
    Route,
    isReadingCollection
      ? undefined
      : translateContent({
          key: 'collection.name.plural',
          record: collection.name.plural,
        })
  );
  // The Entry a delete took, which the list beside the editor reads to take
  // the focus back to the row that stands where it stood, and which the form
  // for a Single Entry's first Entry reads where there is no list. It is kept
  // here rather than in the editor, because the editor is gone by then.
  const [deletedEntry, setDeletedEntry] = useState<string | null>(null);
  const onDeletedEntryLeft = useCallback(() => setDeletedEntry(null), []);
  // What those two read, as one value, so a render of this layout draws
  // neither of them again on its own.
  const screen = useMemo(
    () => ({
      onEntryDeleted: setDeletedEntry,
      deletedEntry,
      onDeletedEntryLeft,
    }),
    [deletedEntry, onDeletedEntryLeft]
  );
  // The settings take the whole panel, so the list of Entries stands beside
  // the screens it belongs to and nothing else.
  const isSettingsOpen = useMatches({
    select: (matches) =>
      matches.some((match) => match.routeId === SETTINGS_ROUTE),
  });

  if (isSettingsOpen) {
    return <Outlet />;
  }

  // A Single Entry has one Entry, so there is no list to put beside it: the
  // pane the list would take goes to the Entry itself. The flag comes from the
  // Collection Core keeps it as, so nothing here counts its Entries.
  const isSingleEntry =
    isReadingCollection === false && collection.isSingleEntry;

  return (
    <CollectionScreenContext value={screen}>
      <Panes>
        {isSingleEntry ? null : (
          <Pane width="list" name={t`the Entries of this Collection`}>
            {isReadingProject ? null : (
              <EntryListPane
                project={project}
                collection={isReadingCollection ? undefined : collection}
                entries={isListingEntries ? undefined : entries.list}
                deletedEntry={deletedEntry}
                onDeletedEntryLeft={onDeletedEntryLeft}
              />
            )}
          </Pane>
        )}
        <Outlet />
      </Panes>
    </CollectionScreenContext>
  );
}
