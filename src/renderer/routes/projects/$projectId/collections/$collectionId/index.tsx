import { Trans, useLingui } from '@lingui/react/macro';
import { Navigate, createFileRoute } from '@tanstack/react-router';
import { type ReactElement } from 'react';

import { Pane } from '@renderer/components/pane';
import { useQueryNoError } from '@renderer/hooks/useQueryNoError';
import { queryOptions } from '@renderer/queries';

export const Route = createFileRoute(
  '/projects/$projectId/collections/$collectionId/'
)({
  component: ProjectCollectionIndexPage,
});

/**
 * What stands beside the list of Entries while none is open, and what a Single
 * Entry opens instead.
 *
 * A Collection says in plain text that none of its Entries is chosen, without
 * the gradient, because the Collection itself is not empty, which is the same
 * reason a filter without matches says so plainly. The list beside it holds
 * both ways on, the Entry to open and the one that creates a new one, so
 * nothing here repeats either.
 *
 * A Single Entry holds one Entry and has no list, so this is where its own
 * address leads on: to that Entry's editor, or to the form that writes the
 * first one while it holds none. Both are addresses of their own, so the
 * editor is not drawn under a second one, and both are read here rather than
 * in a route guard, which is what keeps a failed read inside this pane, see
 * contributing/renderer/routing.md.
 */
function ProjectCollectionIndexPage(): ReactElement {
  const { t } = useLingui();

  const { projectId, collectionId } = Route.useParams();
  const { data: collection, isPending: isReadingCollection } = useQueryNoError(
    queryOptions.collections.read({ projectId, id: collectionId })
  );
  // The Entries of this Collection, which the layout above reads through the
  // same query, so a Single Entry costs no read of its own.
  const { data: entries, isPending: isListingEntries } = useQueryNoError(
    queryOptions.entries.list({ projectId, collectionId, limit: 0 })
  );

  // Which of the two this is decides what stands here, so nothing is drawn
  // before the Collection says it.
  if (isReadingCollection) {
    return <></>;
  }

  if (collection.isSingleEntry) {
    if (isListingEntries) {
      return <></>;
    }

    // The one Entry it holds. Core refuses a second, and answers a pull or a
    // merge that brought one in with a Conflict of its own, so the first is
    // the one this opens either way.
    const entry = entries.list[0];

    if (entry === undefined) {
      return (
        <Navigate
          to="/projects/$projectId/collections/$collectionId/create"
          params={{ projectId, collectionId }}
          replace
        />
      );
    }

    return (
      <Navigate
        to="/projects/$projectId/collections/$collectionId/$entryId/update"
        params={{ projectId, collectionId, entryId: entry.id }}
        replace
      />
    );
  }

  return (
    <Pane name={t`this Collection`}>
      <div className="flex flex-1 items-center justify-center p-(--pane-edge)">
        <p className="text-center text-muted-foreground">
          <Trans>No Entry chosen</Trans>
        </p>
      </div>
    </Pane>
  );
}
