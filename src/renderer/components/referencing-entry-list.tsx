import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { parseIpcError } from '@root/src/shared/ipcError';
import { errorLogAttributes } from '@root/src/shared/logError';
import { useQueries } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useEffect, type ReactElement, type ReactNode } from 'react';

import { entryTitle } from '@renderer/components/fields/entry-title';
import { useProject } from '@renderer/hooks/useProject';
import { useQueryNoError } from '@renderer/hooks/useQueryNoError';
import { type EntryFieldReference } from '@renderer/lib/refusalCauses';
import { queryOptions } from '@renderer/queries';

import {
  flattenFieldDefinitions,
  type Collection,
  type Component,
} from '@elek-io/core';

/* eslint-disable react-refresh/only-export-components -- the rows, what a row
   reads and the list of them are one module, which both dialogs of a refusal
   import. */

// The rows a dialog names what Core refused with, and the one list of Entries
// two refusals both show: a sync whose references lost their targets, and a
// delete another Entry still links to.
//
// Every row names its object the way the rest of the app names it rather than
// by the id Core sent, so each row reads its object by its own id and answers a
// read that failed in its own place. One object a refusal names that the
// Project no longer holds would otherwise take the whole screen to the error
// screen, leaving the editor none of the names that can be read, see
// contributing/error-handling.md.

/** The rows a refusal names, in the ruled list ci draws a list as. */
export function RefusalList({
  children,
}: {
  children: ReactNode;
}): ReactElement {
  return <ul className="grid border-t">{children}</ul>;
}

/**
 * One row: what Core named on the left, what tells it from a row of the same
 * name after it, and what the refusal is about on the right.
 *
 * The moment the object was added stands beside its name only where another
 * row carries that same name, which is what two Collections added under one
 * slug on two computers usually leave: the slug is taken from the name, so the
 * two names are the same as well.
 */
export function RefusalRow({
  name,
  added,
  beside,
}: {
  /** The object by its own name, as a link where Desktop opens it. */
  name: ReactNode;
  /** When it was added, where its name alone would not tell it apart. */
  added?: string | undefined;
  /** What the refusal is about, such as the Value two Entries share. */
  beside?: ReactNode;
}): ReactElement {
  return (
    <li className="flex min-h-9 items-center gap-3 border-b py-1">
      {name}
      {added === undefined ? null : (
        <span className="shrink-0 text-small text-muted-foreground">
          {added}
        </span>
      )}
      {beside === undefined ? null : (
        <span className="ml-auto flex shrink-0 items-center gap-3 text-muted-foreground">
          {beside}
        </span>
      )}
    </li>
  );
}

/**
 * What a row stands as where it has no name to show, so no row ever shows an
 * id: that the object is being read, while it is, and that an object of its
 * kind cannot be read, where a read its name needs failed.
 */
export function WithoutAName({
  children,
}: {
  children: ReactNode;
}): ReactElement {
  return <span className="text-muted-foreground">{children}</span>;
}

/**
 * What makes a row's own read answer in that row rather than at the boundary.
 *
 * `throwOnError` is off for these reads alone rather than in the query's own
 * options, since every screen that reads the same query leaves a failure to its
 * pane. Nothing retries either: each object is read by the id Core named, so a
 * read that fails is one of an object the Project no longer holds, which no
 * retry makes readable and whose three retries would leave the row saying it is
 * still being read for seconds. See contributing/error-handling.md.
 */
export const ANSWERED_IN_ITS_ROW = {
  throwOnError: false,
  retry: false,
} as const;

/**
 * Which dialog a row stands in, which is what its log records are named after.
 *
 * A closed set rather than any string, so one grep of a log file finds every
 * read these rows made and nothing reads as text an editor sees.
 */
export type RefusalDialog = 'Sync dialog' | 'Delete dialog';

/**
 * The failures already written to the log file, so one of them reaches it once
 * however often its dialog renders, as `useProjectState` keeps its own.
 */
const logged = new WeakSet<Error>();

/**
 * Every read a dialog of these rows made that failed in the log file, the way a
 * pane's boundary writes one.
 *
 * These reads are answered in the row they belong to rather than by the
 * boundary, so nothing else would write them down. From an effect rather than
 * the render body, and once per error, so a re-render does not write the same
 * record again. `what` names the dialog the row stands in, so one grep of a log
 * file tells a refused sync's reads from a refused delete's. See
 * contributing/error-handling.md.
 */
export function useLoggedReadFailures(
  errors: (Error | null)[],
  what: RefusalDialog
): void {
  useEffect(() => {
    for (const error of errors) {
      if (error === null || logged.has(error)) {
        continue;
      }

      logged.add(error);

      void window.ipc.core.logger.error({
        source: 'desktop',
        message: `${what} read error: ${parseIpcError(error).message}`,
        meta: errorLogAttributes(error),
      });
    }
  }, [errors, what]);
}

/**
 * What a row knows about the object Core named it for.
 *
 * `pending` while the reads its name needs are running, `failed` where one of
 * them did not come back, which is what a refusal naming an object the Project
 * no longer holds leaves, and the object itself once it is read.
 */
export type RowRead<T> =
  { status: 'pending' } | { status: 'failed' } | { status: 'read'; object: T };

/**
 * What one row's own read came back with.
 *
 * A read that failed is a state of the row rather than something for the
 * boundary: one object a refusal names that cannot be read would otherwise take
 * the whole screen to the error screen, leaving the editor none of the objects
 * that can be read. `undefined` is the read of a row whose query is not there
 * at all, which nothing produces and which reads as still pending.
 */
export function rowRead<T>(
  query: { isPending: boolean; data: T | undefined } | undefined
): RowRead<T> {
  if (query === undefined || query.isPending) {
    return { status: 'pending' };
  }

  return query.data === undefined
    ? { status: 'failed' }
    : { status: 'read', object: query.data };
}

/**
 * Which of the names a list holds is carried by more than one row.
 *
 * What tells two rows apart is added only where it is needed, so a list whose
 * names already differ reads as the names alone.
 */
export function namesSharedIn(names: (string | undefined)[]): Set<string> {
  const seen = new Set<string>();
  const shared = new Set<string>();

  for (const name of names) {
    if (name === undefined) {
      continue;
    }
    if (seen.has(name)) {
      shared.add(name);
    }
    seen.add(name);
  }

  return shared;
}

/**
 * When an object was added, where its own name would not tell it from another
 * row of the same list.
 *
 * `undefined` where no other row carries that name, so a list whose names
 * already differ reads as the names alone.
 *
 * To the second, which nothing else in the app shows a moment to: two computers
 * that added the same Collection in one minute leave two rows of one name whose
 * slug is the same by definition, so a moment without seconds would leave them
 * reading exactly alike.
 */
export function addedWhen({
  created,
  isNameShared,
  formatInUserLocale,
}: {
  created: string;
  isNameShared: boolean;
  formatInUserLocale: ReturnType<typeof useProject>['formatInUserLocale'];
}): string | undefined {
  if (isNameShared === false) {
    return undefined;
  }

  const when = formatInUserLocale(new Date(created), 'Ppp');

  return t`added ${when}`;
}

/**
 * One row per reference Core named: the Entry as a link, and the field inside
 * it at the right where the reference names one.
 *
 * The Entry is named the way every other place names one, through
 * `entryTitle`, rather than by the id Core sent, so the row reads as the Entry
 * somebody wrote. Its Collection carries the choice that naming needs, and the
 * field's own label comes from wherever the field is defined: the Collection
 * for a field of its own, and the Component for a field inside a Component
 * item. A reference that names no field at all, as a refused delete's does,
 * leaves the row the Entry alone.
 *
 * The Entry and its Collection are read by their ids rather than taken from a
 * list the screen behind the dialog already read: what a refused sync pulled is
 * already in the Project while such a list is still the one from before, and a
 * refused delete has just been scanned against the Project as it is now. The
 * Component keeps the list, because a reference can sit in a Component the
 * Project no longer holds, which leaves the row the field's own slug: a read by
 * its id would fail there, where a lookup in the list simply answers nothing.
 *
 * A row whose Entry or whose Collection did not come back says that an Entry
 * cannot be read, in its own place.
 */
export function ReferencingEntryList({
  references,
  loggedAs,
}: {
  references: EntryFieldReference[];
  /** The dialog these rows stand in, which their log records name. */
  loggedAs: RefusalDialog;
}): ReactElement {
  const {
    projectId,
    translateContent,
    userQuery: { data: user },
  } = useProject();
  const collectionIds = [
    ...new Set(references.map((reference) => reference.collectionId)),
  ];
  const collectionQueries = useQueries({
    queries: collectionIds.map((id) => ({
      ...queryOptions.collections.read({ projectId, id }),
      ...ANSWERED_IN_ITS_ROW,
    })),
  });
  const { data: componentList, isPending: isListingComponents } =
    useQueryNoError(queryOptions.components.list({ projectId, limit: 0 }));
  const entryQueries = useQueries({
    queries: references.map((reference) => ({
      ...queryOptions.entries.read({
        projectId,
        collectionId: reference.collectionId,
        id: reference.entryId,
      }),
      ...ANSWERED_IN_ITS_ROW,
    })),
  });
  useLoggedReadFailures(
    [
      ...collectionQueries.map((query) => query.error),
      ...entryQueries.map((query) => query.error),
    ],
    loggedAs
  );

  const collectionOf = (reference: EntryFieldReference): RowRead<Collection> =>
    rowRead(collectionQueries[collectionIds.indexOf(reference.collectionId)]);

  const componentOf = (
    reference: EntryFieldReference
  ): Component | undefined =>
    isListingComponents || reference.componentId === null
      ? undefined
      : componentList.list.find(
          (candidate) => candidate.id === reference.componentId
        );

  return (
    <RefusalList>
      {references.map((reference, index) => {
        const read = collectionOf(reference);
        const collection = read.status === 'read' ? read.object : undefined;
        const entryQuery = entryQueries[index];
        const entry =
          entryQuery === undefined || entryQuery.isPending
            ? undefined
            : entryQuery.data;
        const collectionDefinitions =
          collection === undefined
            ? []
            : flattenFieldDefinitions(collection.fieldDefinitions);
        // Where the field is defined: a field inside a Component item by that
        // Component, whose own list Core's component file holds flat, and a
        // field of the Collection's own by the Collection.
        const component = componentOf(reference);
        const fieldDefinitions =
          reference.componentId === null
            ? collectionDefinitions
            : (component?.fieldDefinitions ?? []);
        const fieldDefinition = fieldDefinitions.find(
          (candidate) => candidate.slug === reference.fieldSlug
        );
        // The field by the label somebody gave it, where the reference names
        // one. It falls back to the slug a site reads the Value under while the
        // definitions are still being read, and where the field is no longer
        // defined at all, which is what a field removed between the write and
        // the sync leaves. A reference that names no field leaves the row the
        // Entry alone.
        const field =
          reference.fieldSlug === null
            ? undefined
            : fieldDefinition === undefined
              ? reference.fieldSlug
              : translateContent({
                  key: 'fieldDefinition.label',
                  record: fieldDefinition.label,
                });
        // Named the way every other place names an Entry, and left as the
        // field's own row while the Entry is still being read, so the row
        // never shows an id of its own. An Entry is named by the field its
        // Collection chose, whichever field the broken reference sits in.
        const title =
          entry === undefined ||
          collection === undefined ||
          user === null ||
          user === undefined
            ? undefined
            : entryTitle({ entry, collection, language: user.language });
        // A read that failed is one of an Entry or a Collection the Project no
        // longer holds, which the row says in its own place rather than taking
        // the whole screen to the error screen.
        const cannotBeRead =
          read.status === 'failed' || entryQuery?.isError === true;

        return (
          <RefusalRow
            key={`${reference.entryId}/${reference.componentId ?? ''}/${reference.fieldSlug ?? ''}`}
            name={
              cannotBeRead ? (
                <WithoutAName>
                  <Trans>An Entry that can't be read</Trans>
                </WithoutAName>
              ) : title === undefined ? (
                <WithoutAName>
                  <Trans>Reading this Entry</Trans>
                </WithoutAName>
              ) : (
                <Link
                  to="/projects/$projectId/collections/$collectionId/$entryId/update"
                  params={{
                    projectId,
                    collectionId: reference.collectionId,
                    entryId: reference.entryId,
                  }}
                  className="truncate underline decoration-link-underline decoration-2 underline-offset-2"
                >
                  {title}
                </Link>
              )
            }
            beside={field}
          />
        );
      })}
    </RefusalList>
  );
}
