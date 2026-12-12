import { i18n } from '@lingui/core';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { parseIpcError } from '@root/src/shared/ipcError';
import { errorLogAttributes } from '@root/src/shared/logError';
import { useQueries, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useEffect, type ReactElement, type ReactNode } from 'react';

import { entryTitle } from '@renderer/components/fields/entry-title';
import { Button } from '@renderer/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@renderer/components/ui/dialog';
import { useProject } from '@renderer/hooks/useProject';
import { useQueryNoError } from '@renderer/hooks/useQueryNoError';
import { assetFileName } from '@renderer/lib/assetFile';
import { NOTHING_SYNCED, syncRefusalSentence } from '@renderer/lib/sync';
import {
  type SyncConflict,
  type SyncConflictReference,
} from '@renderer/lib/syncRefusals';
import { queryOptions } from '@renderer/queries';

import {
  flattenFieldDefinitions,
  type Asset,
  type Collection,
  type Component,
  type FieldDefinition,
  type ObjectType,
} from '@elek-io/core';

/**
 * What stopped a synchronization the editor started, and what to do about it.
 *
 * It answers a sync the editor started while focus was still on Sync, which is
 * where ci puts a failure somebody is waiting for, and Show why in the Project
 * card reopens it afterwards. One sentence says the one thing that stopped the
 * sync and what to do next, below it stands every object Core named, and one
 * line says that nothing was synced, which holds because Core pushes nothing
 * until every step before it went through.
 *
 * What stands below the sentence is one of three lists, by what Core refused
 * over: the Entries to open, the Collections and Components whose settings to
 * open, or rows the editor cannot open at all, which are the files Desktop
 * cannot read and the Project's websites. Each object is named the way every
 * other screen names it, never by the ids Core sent, and where two of them
 * share that name the moment it was added tells them apart.
 *
 * A refusal Core named neither a cause nor a kind for leads with the fact that
 * nothing was synced instead, since there is nothing else true to say about
 * what stopped it, and with the one next step left. It stands once then rather
 * than twice.
 *
 * It never shows Core's error type, the cause's own name, Core's own message or
 * what git wrote, since a Git repository's address can carry a credential, see
 * contributing/error-handling.md.
 */
export function SyncDialog({
  open,
  onOpenChange,
  error,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The refusal the dialog is about, held by the Project card. */
  error: unknown;
}): ReactElement {
  const { text, saysNothingWasSynced, conflict } = syncRefusalSentence(error);
  // Nothing to put below the sentence where Core named no object and the
  // sentence already says what the line below the others says.
  const hasBody = conflict !== undefined || saysNothingWasSynced === false;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/*
        An alert dialog, because it answers something the editor just started
        and is waiting for, which is what ci draws it as. It keeps the dialog
        shell rather than the alert dialog's, since its list of objects is as
        long as Core makes it and so needs a body that scrolls.
      */}
      <DialogContent role="alertdialog" className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            <Trans>Sync failed</Trans>
          </DialogTitle>
          {/*
            The cause or the kind Core named, or what a refusal that names
            neither is left with. The dialog opens from the mutation's
            `handled` map alone, which `SYNC_REFUSAL_TYPES` fills, and every
            other type reaches the error screen instead.
          */}
          <DialogDescription>{text}</DialogDescription>
        </DialogHeader>

        {hasBody === false ? null : (
          <DialogBody>
            <div className="grid gap-3">
              {conflict === undefined ? null : (
                <WhatCoreNamed conflict={conflict} />
              )}

              {saysNothingWasSynced ? null : (
                <p className="text-small text-muted-foreground">
                  {i18n._(NOTHING_SYNCED)}
                </p>
              )}
            </div>
          </DialogBody>
        )}

        <DialogFooter>
          <DialogClose render={<Button type="button" />}>
            <Trans>Close</Trans>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Everything Core named, as the one list the kind of refusal asks for.
 *
 * Which list a kind takes follows what the editor does with it: an Entry is
 * opened where its Values are, a Collection and a Component in their settings,
 * and neither a file Desktop cannot read nor a website can be opened at all.
 */
function WhatCoreNamed({ conflict }: { conflict: SyncConflict }): ReactElement {
  switch (conflict.kind) {
    case 'dangling_references':
      return <SyncConflictList references={conflict.references} />;
    case 'crowded_single_entries':
      return (
        <RefusedEntryList
          rows={conflict.collections.flatMap((crowded) =>
            crowded.entryIds.map((entryId) => ({
              collectionId: crowded.collectionId,
              entryId,
              shared: null,
            }))
          )}
        />
      );
    case 'unique_values':
      return (
        <RefusedEntryList
          rows={conflict.collisions.flatMap((collision) =>
            collision.entryIds.map((entryId) => ({
              collectionId: collision.collectionId,
              entryId,
              shared: {
                fieldDefinitionId: collision.fieldDefinitionId,
                value: collision.value,
              },
            }))
          )}
        />
      );
    case 'missing_components':
      return (
        <RefusedObjectList
          rows={conflict.fields.map((field) => ({
            objectType: field.objectType,
            id: field.id,
            shared: { fieldDefinitionId: field.fieldDefinitionId },
          }))}
        />
      );
    case 'component_rings':
      return (
        <RefusedObjectList
          rows={conflict.rings.flatMap((ring) =>
            ring.map((id) => ({
              objectType: 'component' as const,
              id,
              shared: null,
            }))
          )}
        />
      );
    case 'shared_slugs':
      return (
        <RefusedObjectList
          rows={conflict.groups.flatMap((group) =>
            group.ids.map((id) => ({
              objectType: group.objectType,
              id,
              shared: 'slug' as const,
            }))
          )}
        />
      );
    case 'unreadable':
      return <UnreadableKindList objectTypes={conflict.objects} />;
    // Both of these are a website's own to fix: one is set to fill something
    // its theme no longer asks for, and two of them carry one name.
    case 'mapping_rows':
    case 'shared_names':
      return <WebsiteList websiteIds={conflict.websiteIds} />;
  }
}

/** The rows a refusal names, in the ruled list ci draws a list as. */
function RefusalList({ children }: { children: ReactNode }): ReactElement {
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
function RefusalRow({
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
function WithoutAName({ children }: { children: ReactNode }): ReactElement {
  return <span className="text-muted-foreground">{children}</span>;
}

/**
 * What makes one of this dialog's own reads answer in its row rather than at
 * the boundary.
 *
 * `throwOnError` is off for these reads alone rather than in the query's own
 * options, since every screen that reads the same query leaves a failure to its
 * pane. Nothing retries either: each object is read by the id Core named, so a
 * read that fails is one of an object the Project no longer holds, which no
 * retry makes readable and whose three retries would leave the row saying it is
 * still being read for seconds. See contributing/error-handling.md.
 */
const ANSWERED_IN_ITS_ROW = { throwOnError: false, retry: false } as const;

/**
 * The failures already written to the log file, so one of them reaches it once
 * however often the dialog renders, as `useProjectState` keeps its own.
 */
const logged = new WeakSet<Error>();

/**
 * Every read of this dialog's own that failed in the log file, the way a pane's
 * boundary writes one.
 *
 * These reads are answered in the row they belong to rather than by the
 * boundary, so nothing else would write them down. From an effect rather than
 * the render body, and once per error, so a re-render does not write the same
 * record again. See contributing/error-handling.md.
 */
function useLoggedReadFailures(errors: (Error | null)[]): void {
  useEffect(() => {
    for (const error of errors) {
      if (error === null || logged.has(error)) {
        continue;
      }

      logged.add(error);

      void window.ipc.core.logger.error({
        source: 'desktop',
        message: `Sync dialog read error: ${parseIpcError(error).message}`,
        meta: errorLogAttributes(error),
      });
    }
  }, [errors]);
}

/**
 * What a row knows about the object Core named it for.
 *
 * `pending` while the reads its name needs are running, `failed` where one of
 * them did not come back, which is what a refusal naming an object the Project
 * no longer holds leaves, and the object itself once it is read.
 */
type RowRead<T> =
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
function rowRead<T>(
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
function namesSharedIn(names: (string | undefined)[]): Set<string> {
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
function addedWhen({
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

/** One row of the Entries a refusal named, before they have been read. */
interface EntryRow {
  collectionId: string;
  entryId: string;
  /**
   * The Value every Entry of this row's group holds in one unique field, with
   * the field it is in, or `null` where the refusal is about the Entries
   * themselves.
   */
  shared: { fieldDefinitionId: string; value: string } | null;
}

/**
 * The Entries Core named, each a link by its own title, with the Value they
 * share beside it where a unique field is what stopped the sync.
 *
 * Each Entry and each Collection is read by its id rather than taken from a
 * list the screen behind this dialog already read: a refused sync has already
 * integrated what it pulled, so an Entry that arrived with it is in the Project
 * while such a list is still the one from before. A row whose Entry or whose
 * Collection did not come back says that an Entry cannot be read, in its own
 * place, so the rows beside it still name what they can.
 *
 * The Value is shown because it is the one fact the editor changes to get past
 * the refusal. It reaches no log, no Details and no Copy details, which carry
 * no cause at all, see contributing/error-handling.md.
 */
function RefusedEntryList({ rows }: { rows: EntryRow[] }): ReactElement {
  const {
    projectId,
    translateContent,
    formatInUserLocale,
    userQuery: { data: user },
  } = useProject();
  const collectionIds = [...new Set(rows.map((row) => row.collectionId))];
  const collectionQueries = useQueries({
    queries: collectionIds.map((id) => ({
      ...queryOptions.collections.read({ projectId, id }),
      ...ANSWERED_IN_ITS_ROW,
    })),
  });
  const entryQueries = useQueries({
    queries: rows.map((row) => ({
      ...queryOptions.entries.read({
        projectId,
        collectionId: row.collectionId,
        id: row.entryId,
      }),
      ...ANSWERED_IN_ITS_ROW,
    })),
  });
  useLoggedReadFailures([
    ...collectionQueries.map((query) => query.error),
    ...entryQueries.map((query) => query.error),
  ]);
  const collectionOf = (row: EntryRow): RowRead<Collection> =>
    rowRead(collectionQueries[collectionIds.indexOf(row.collectionId)]);
  // The title needs the Entry, its Collection, which carries the field the
  // title is read from, and the User's language. So a row is read once all
  // three are there, pending while any of them is still being read, and
  // unreadable where either read failed.
  const titles = rows.map(
    (row, index): RowRead<{ text: string; created: string }> => {
      const collection = collectionOf(row);
      const entry = rowRead(entryQueries[index]);

      if (collection.status === 'failed' || entry.status === 'failed') {
        return { status: 'failed' };
      }
      if (
        collection.status === 'pending' ||
        entry.status === 'pending' ||
        user === null ||
        user === undefined
      ) {
        return { status: 'pending' };
      }

      return {
        status: 'read',
        object: {
          text: entryTitle({
            entry: entry.object,
            collection: collection.object,
            language: user.language,
          }),
          created: entry.object.created,
        },
      };
    }
  );
  const shared = namesSharedIn(
    titles.map((title) =>
      title.status === 'read' ? title.object.text : undefined
    )
  );

  return (
    <RefusalList>
      {rows.map((row, index) => {
        const title = titles[index] ?? { status: 'pending' as const };
        const collection = collectionOf(row);
        const fieldDefinition =
          row.shared === null || collection.status !== 'read'
            ? undefined
            : flattenFieldDefinitions(collection.object.fieldDefinitions).find(
                (candidate) => candidate.id === row.shared?.fieldDefinitionId
              );

        return (
          <RefusalRow
            key={`${row.collectionId}/${row.entryId}`}
            name={
              title.status === 'pending' ? (
                <WithoutAName>
                  <Trans>Reading this Entry</Trans>
                </WithoutAName>
              ) : title.status === 'failed' ? (
                <WithoutAName>
                  <Trans>An Entry that can't be read</Trans>
                </WithoutAName>
              ) : (
                <Link
                  to="/projects/$projectId/collections/$collectionId/$entryId/update"
                  params={{
                    projectId,
                    collectionId: row.collectionId,
                    entryId: row.entryId,
                  }}
                  className="truncate underline decoration-link-underline decoration-2 underline-offset-2"
                >
                  {title.object.text}
                </Link>
              )
            }
            added={
              title.status !== 'read'
                ? undefined
                : addedWhen({
                    created: title.object.created,
                    isNameShared: shared.has(title.object.text),
                    formatInUserLocale,
                  })
            }
            {...(row.shared === null
              ? {}
              : {
                  beside: (
                    <>
                      <span className="text-small">
                        {fieldLabel({
                          fieldDefinition,
                          translateContent,
                        })}
                      </span>
                      <span className="max-w-48 truncate text-foreground">
                        {row.shared.value}
                      </span>
                    </>
                  ),
                })}
          />
        );
      })}
    </RefusalList>
  );
}

/** What a row reads as while the read its name needs is still running. */
function whileReading(objectType: ObjectRow['objectType']): ReactNode {
  switch (objectType) {
    case 'collection':
      return <Trans>Reading this Collection</Trans>;
    case 'component':
      return <Trans>Reading this Component</Trans>;
    case 'asset':
      return <Trans>Reading this Asset</Trans>;
  }
}

/** What a row reads as where that read did not come back. */
function withoutARead(objectType: ObjectRow['objectType']): ReactNode {
  switch (objectType) {
    case 'collection':
      return <Trans>A Collection that can't be read</Trans>;
    case 'component':
      return <Trans>A Component that can't be read</Trans>;
    case 'asset':
      return <Trans>An Asset that can't be read</Trans>;
  }
}

/**
 * The one place this object's slug is changed, as the link the row is named by.
 *
 * A Collection and a Component open their own settings, an Asset its pane
 * beside the Assets grid.
 */
function ObjectLink({
  row,
  projectId,
  name,
}: {
  row: ObjectRow;
  projectId: string;
  name: string;
}): ReactElement {
  const className =
    'truncate underline decoration-link-underline decoration-2 underline-offset-2';

  switch (row.objectType) {
    case 'collection':
      return (
        <Link
          to="/projects/$projectId/collections/$collectionId/update"
          params={{ projectId, collectionId: row.id }}
          className={className}
        >
          {name}
        </Link>
      );
    case 'component':
      return (
        <Link
          to="/projects/$projectId/components/$componentId"
          params={{ projectId, componentId: row.id }}
          className={className}
        >
          {name}
        </Link>
      );
    case 'asset':
      return (
        <Link
          to="/projects/$projectId/assets/$assetId"
          params={{ projectId, assetId: row.id }}
          className={className}
        >
          {name}
        </Link>
      );
  }
}

/** One row of the Collections, Components and Assets a refusal named. */
interface ObjectRow {
  objectType: 'collection' | 'component' | 'asset';
  id: string;
  /**
   * What the row says on the right: the slug the rows of a group share, the
   * field the refusal is about, or nothing where it is about the object itself.
   */
  shared: 'slug' | { fieldDefinitionId: string } | null;
}

/**
 * The Collections, Components and Assets Core named, each a link into the one
 * place its slug is changed, with the slug they share or the field the refusal
 * is about beside it.
 *
 * A Collection and a Component open their own settings and an Asset opens its
 * pane, which is where each of them carries its Slug.
 *
 * Read by id for the same reason the Entries are: what a refused sync pulled is
 * already in the Project while the lists in the cache are still the ones the
 * screen behind the dialog read.
 */
function RefusedObjectList({ rows }: { rows: ObjectRow[] }): ReactElement {
  const { projectId, translateContent, formatInUserLocale } = useProject();
  const idsOf = (objectType: ObjectRow['objectType']): string[] =>
    rows.filter((row) => row.objectType === objectType).map((row) => row.id);
  const collectionIds = idsOf('collection');
  const componentIds = idsOf('component');
  const assetIds = idsOf('asset');
  const collectionQueries = useQueries({
    queries: collectionIds.map((id) => ({
      ...queryOptions.collections.read({ projectId, id }),
      ...ANSWERED_IN_ITS_ROW,
    })),
  });
  const componentQueries = useQueries({
    queries: componentIds.map((id) => ({
      ...queryOptions.components.read({ projectId, id }),
      ...ANSWERED_IN_ITS_ROW,
    })),
  });
  const assetQueries = useQueries({
    queries: assetIds.map((id) => ({
      ...queryOptions.assets.read({ projectId, id }),
      ...ANSWERED_IN_ITS_ROW,
    })),
  });
  useLoggedReadFailures([
    ...collectionQueries.map((query) => query.error),
    ...componentQueries.map((query) => query.error),
    ...assetQueries.map((query) => query.error),
  ]);
  const read = (row: ObjectRow): RowRead<Collection | Component | Asset> =>
    rowRead<Collection | Component | Asset>(
      row.objectType === 'collection'
        ? collectionQueries[collectionIds.indexOf(row.id)]
        : row.objectType === 'component'
          ? componentQueries[componentIds.indexOf(row.id)]
          : assetQueries[assetIds.indexOf(row.id)]
    );
  // A Collection is named by its plural, which is what every list of them
  // shows, a Component by its one name, and an Asset by its file's name, which
  // is what its own grid shows.
  const nameOf = (row: ObjectRow): string | undefined => {
    const object = read(row);

    if (object.status !== 'read') {
      return undefined;
    }

    if (object.object.objectType === 'asset') {
      return assetFileName(object.object);
    }

    return object.object.objectType === 'collection'
      ? translateContent({
          key: 'collection.name.plural',
          record: object.object.name.plural,
        })
      : translateContent({ key: 'component.name', record: object.object.name });
  };
  const names = rows.map(nameOf);
  const shared = namesSharedIn(names);

  return (
    <RefusalList>
      {rows.map((row, index) => {
        const state = read(row);
        const object = state.status === 'read' ? state.object : undefined;
        const name = names[index];
        const field =
          row.shared === null || row.shared === 'slug' ? null : row.shared;
        // An Asset defines no field, so no refusal about one ever names it.
        const fieldDefinition =
          object === undefined ||
          object.objectType === 'asset' ||
          field === null
            ? undefined
            : flattenFieldDefinitions(object.fieldDefinitions).find(
                (candidate) => candidate.id === field.fieldDefinitionId
              );

        return (
          <RefusalRow
            key={`${row.objectType}/${row.id}`}
            name={
              state.status === 'pending' ? (
                <WithoutAName>{whileReading(row.objectType)}</WithoutAName>
              ) : state.status === 'failed' || name === undefined ? (
                <WithoutAName>{withoutARead(row.objectType)}</WithoutAName>
              ) : (
                <ObjectLink row={row} projectId={projectId} name={name} />
              )
            }
            added={
              object === undefined || name === undefined
                ? undefined
                : addedWhen({
                    created: object.created,
                    isNameShared: shared.has(name),
                    formatInUserLocale,
                  })
            }
            {...(row.shared === null
              ? {}
              : {
                  beside:
                    row.shared === 'slug' ? (
                      object === undefined ? null : (
                        <span className="text-foreground">
                          {object.objectType === 'collection'
                            ? object.slug.plural
                            : object.slug}
                        </span>
                      )
                    ) : (
                      <span className="text-small">
                        {fieldLabel({ fieldDefinition, translateContent })}
                      </span>
                    ),
                })}
          />
        );
      })}
    </RefusalList>
  );
}

/**
 * The kinds of file Core cannot read, each named once with how many of it there
 * are.
 *
 * Nothing but the kind and the count is shown: Core sends the object's id, the
 * error reading it raised and that error's own message, and a file nothing can
 * read has no name to be shown under. Which kinds they are and how many of each
 * is what the editor passes on to whoever set the Project up, who repairs one
 * file at a time, which the sentence above asks them to.
 *
 * In the order Core named them, which is the order its own repair steps follow.
 */
function UnreadableKindList({
  objectTypes,
}: {
  objectTypes: ObjectType[];
}): ReactElement {
  const counts = new Map<ObjectType, number>();
  for (const objectType of objectTypes) {
    counts.set(objectType, (counts.get(objectType) ?? 0) + 1);
  }

  return (
    <RefusalList>
      {[...counts].map(([objectType, count]) => (
        <RefusalRow key={objectType} name={unreadableKind(objectType, count)} />
      ))}
    </RefusalList>
  );
}

/**
 * The websites Core named, each by the name it was given.
 *
 * ci's rule for a website is its own name, such as autohaus-ebersfelde.de,
 * rather than "the website", which is why the Project's websites are read for
 * this list. None of them is a link: elek.io Desktop has no screen for a
 * website, so there is nothing to open, and the sentence above says whom to
 * ask instead.
 *
 * The list is read fresh every time the dialog opens, since a refused sync has
 * already integrated what it pulled, see `queries/options/destinationOptions.ts`.
 * A row whose website that list does not hold, and one the list failed to read
 * at all, says that a website cannot be read rather than that it is being read.
 */
function WebsiteList({ websiteIds }: { websiteIds: string[] }): ReactElement {
  const { projectId, formatInUserLocale } = useProject();
  const {
    data: websites,
    isPending,
    error,
  } = useQuery({
    ...queryOptions.destinations.list({ projectId, limit: 0 }),
    ...ANSWERED_IN_ITS_ROW,
  });
  useLoggedReadFailures([error]);
  const found = websiteIds.map((id) =>
    websites?.list.find((candidate) => candidate.id === id)
  );
  const shared = namesSharedIn(found.map((website) => website?.name));

  return (
    <RefusalList>
      {websiteIds.map((id, index) => {
        const website = found[index];

        return (
          <RefusalRow
            key={id}
            name={
              website !== undefined ? (
                <span className="truncate">{website.name}</span>
              ) : isPending ? (
                <WithoutAName>
                  <Trans>Reading this website</Trans>
                </WithoutAName>
              ) : (
                <WithoutAName>
                  <Trans>A website that can't be read</Trans>
                </WithoutAName>
              )
            }
            added={
              website === undefined
                ? undefined
                : addedWhen({
                    created: website.created,
                    isNameShared: shared.has(website.name),
                    formatInUserLocale,
                  })
            }
          />
        );
      })}
    </RefusalList>
  );
}

/**
 * What one kind of object Core cannot read is called, in the words the rest of
 * the app uses for it, with how many files of that kind it named.
 *
 * Exhaustive over Core's own list, so a kind of object a Core release adds
 * fails the type check here until it has a word. A sync can name all but two:
 * it reads the Collections, Components, Assets, Entries, websites and Contracts
 * of the integrated tree, so neither the Project's own file nor a Value, which
 * is part of an Entry, is ever the file it stopped on. Both carry a word all the
 * same, rather than a case that cannot happen.
 *
 * A Project has one settings file, so that kind is never named twice and says
 * no count. A Contract counts its files rather than its websites, because a
 * Contract's folder holds one copy per version, so two files of that kind can
 * be two versions of what one website needs.
 */
function unreadableKind(objectType: ObjectType, count: number): string {
  switch (objectType) {
    case 'project':
      return t`This Project's own settings`;
    case 'collection':
      return plural(count, { one: 'A Collection', other: '# Collections' });
    case 'component':
      return plural(count, { one: 'A Component', other: '# Components' });
    case 'entry':
      return plural(count, { one: 'An Entry', other: '# Entries' });
    case 'asset':
      return plural(count, { one: 'An Asset', other: '# Assets' });
    case 'value':
      return plural(count, { one: 'A Value', other: '# Values' });
    case 'destination':
      return plural(count, { one: 'A website', other: '# websites' });
    case 'contract':
      return plural(count, {
        one: 'What a website needs',
        other: 'What a website needs, in # files',
      });
  }
}

/**
 * The field a refusal is about, by the label somebody gave it.
 *
 * It falls back to nothing rather than to an id, because a field definition the
 * object no longer holds has no label and its id is not for an editor to read.
 */
function fieldLabel({
  fieldDefinition,
  translateContent,
}: {
  fieldDefinition: FieldDefinition | undefined;
  translateContent: ReturnType<typeof useProject>['translateContent'];
}): string {
  return fieldDefinition === undefined
    ? ''
    : translateContent({
        key: 'fieldDefinition.label',
        record: fieldDefinition.label,
      });
}

/**
 * One row per reference Core named: the Entry as a link, and the field inside
 * it at the right.
 *
 * The Entry is named the way every other place names one, through
 * `entryTitle`, rather than by the id Core sent, so the row reads as the Entry
 * somebody wrote. Its Collection carries the choice that naming needs, and the
 * field's own label comes from wherever the field is defined: the Collection
 * for a field of its own, and the Component for a field inside a Component
 * item.
 *
 * The Entry and its Collection are read by their ids, for the same reason the
 * other two lists are: what a refused sync pulled is already in the Project
 * while the lists in the cache are still the ones the screen behind the dialog
 * read. The Component keeps the list, because a reference can sit in a
 * Component the Project no longer holds, which leaves the row the field's own
 * slug: a read by its id would fail there, where a lookup in the list simply
 * answers nothing.
 *
 * A row whose Entry or whose Collection did not come back says that an Entry
 * cannot be read, in its own place.
 */
function SyncConflictList({
  references,
}: {
  references: SyncConflictReference[];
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
  useLoggedReadFailures([
    ...collectionQueries.map((query) => query.error),
    ...entryQueries.map((query) => query.error),
  ]);

  const collectionOf = (
    reference: SyncConflictReference
  ): RowRead<Collection> =>
    rowRead(collectionQueries[collectionIds.indexOf(reference.collectionId)]);

  const componentOf = (
    reference: SyncConflictReference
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
        // The field by the label somebody gave it. It falls back to the slug a
        // site reads the Value under while the definitions are still being
        // read, and where the field is no longer defined at all, which is what
        // a field removed between the write and the sync leaves.
        const field =
          fieldDefinition === undefined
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
            key={`${reference.entryId}/${reference.componentId ?? ''}/${reference.fieldSlug}`}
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
