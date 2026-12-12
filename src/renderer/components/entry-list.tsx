import { plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { Link } from '@tanstack/react-router';
import { PlusIcon, SettingsIcon, TriangleAlertIcon } from 'lucide-react';
import { useMemo, useRef, useState, type ReactElement } from 'react';

import { entryTitle } from '@renderer/components/fields/entry-title';
import { missingRequiredValues } from '@renderer/components/fields/missing-values';
import { PaneHead } from '@renderer/components/pane';
import { Badge } from '@renderer/components/ui/badge';
import { FilterInput } from '@renderer/components/ui/filter-input';
import { ScrollArea } from '@renderer/components/ui/scroll-area';
import { SkeletonRows } from '@renderer/components/ui/skeleton';
import { useComponentResolver } from '@renderer/hooks/useComponentResolver';
import { useFocusAfterDelete } from '@renderer/hooks/useFocusAfterDelete';
import { useProject } from '@renderer/hooks/useProject';
import { languageName } from '@renderer/lib/utils';
import { buttonVariants } from '@renderer/lib/variants';

import {
  flattenFieldDefinitions,
  type Collection,
  type Entry,
  type Project,
  type SupportedLanguage,
} from '@elek-io/core';

// The Entries of a Collection as ci's list of 296 px beside the editor: one
// ruled row each, with the Entry's title, when it last changed, and the one
// badge that says it misses a required Value.
//
// ci draws who changed it beside the date as well. Core stores no author on an
// Entry, only on each of its changes, so saying it would cost a read of every
// Entry's history, see contributing/renderer/loading-and-updating-data.md.

/**
 * One Entry of the list: its title, when it last changed, and the badge for a
 * required Value it is still missing.
 *
 * The whole row is the link, so there is one way in, and the Entry it opens is
 * in the address, which is what lets the question before losing changes catch a
 * click on the next Entry. The open row takes the muted surface and the bar,
 * and its focus ring is drawn inside the row, which the pane's edge would
 * otherwise clip.
 */
function EntryRow({
  entry,
  collection,
  project,
  missing,
  onMounted,
}: {
  entry: Entry;
  collection: Collection;
  project: Project;
  /** How many required Values each language is missing, or null while unknown. */
  missing: Map<SupportedLanguage, number> | null;
  /** Hands the row over, so the list can take the focus back to it. */
  onMounted: (id: string, row: HTMLAnchorElement | null) => void;
}): ReactElement {
  const { t } = useLingui();
  const {
    formatDatetime,
    userQuery: { data: user },
  } = useProject();
  const title = entryTitle({
    entry,
    collection,
    language: user?.language ?? project.settings.language.default,
  });
  // The first language that misses a Value, and how many, which is what a
  // screen reader hears for the badge. The badge itself has no room for it.
  const found =
    missing === null
      ? undefined
      : [...missing.entries()].find(([, count]) => count > 0);
  const language = found === undefined ? '' : languageName(found[0]);
  const missingValues = found?.[1] ?? 0;
  const says =
    found === undefined
      ? null
      : t`${language} is missing ${plural(missingValues, {
          one: '# Value',
          other: '# Values',
        })}`;

  return (
    <Link
      data-slot="entry-row"
      to="/projects/$projectId/collections/$collectionId/$entryId/update"
      params={{
        projectId: project.id,
        collectionId: collection.id,
        entryId: entry.id,
      }}
      activeProps={{ 'data-active': true }}
      ref={(row) => {
        onMounted(entry.id, row);
      }}
      className="flex items-start gap-2.5 border-b px-(--pane-edge) py-2.5 no-underline hover:bg-muted/50 focus-visible:-outline-offset-4 data-active:bg-muted data-active:shadow-[inset_2px_0_0_var(--color-foreground)]"
    >
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-medium">{title}</span>
        <span className="truncate text-small text-muted-foreground">
          {
            formatDatetime({ datetime: entry.updated ?? entry.created })
              .relative
          }
        </span>
      </span>
      {says === null ? null : (
        <Badge variant="warning">
          {/* The badge's color alone would carry it, so the icon says it
          again, which Nils decided on 2026-10-03. */}
          <TriangleAlertIcon aria-hidden />
          <Trans>Missing</Trans>
          {/* What exactly is missing, which the badge itself has no room for. */}
          <span className="sr-only">: {says}</span>
        </Badge>
      )}
    </Link>
  );
}

export interface EntryListPaneProps {
  project: Project;
  /** The Collection, or `undefined` while it is still being read. */
  collection: Collection | undefined;
  /** The Collection's Entries, or `undefined` while they are still being read. */
  entries: Entry[] | undefined;
  /**
   * The Entry a delete took, or `null` while none was deleted. The list takes
   * the focus back to the row that stands where it stood, since the editor it
   * was deleted from is gone by then.
   */
  deletedEntry: string | null;
  /** Says the focus was taken back, which ends that one delete. */
  onDeletedEntryLeft: () => void;
}

/**
 * The pane of 296 px beside the editor: the Collection's name and how many
 * Entries it holds, the way to its settings and the way to a new Entry, the
 * filter, and one row per Entry.
 *
 * The filter stands above the rows rather than scrolling with them, so it is
 * still there once somebody has scrolled the list.
 */
export function EntryListPane({
  project,
  collection,
  entries,
  deletedEntry,
  onDeletedEntryLeft,
}: EntryListPaneProps): ReactElement {
  const { t, i18n } = useLingui();
  const {
    translateContent,
    userQuery: { data: user },
  } = useProject();
  const [filter, setFilter] = useState('');
  // Where the focus goes once an Entry was deleted: the row that took its
  // place, else the one before it, else the way to a new Entry, which is the
  // last thing left inside the list.
  const createEntryRef = useRef<HTMLAnchorElement>(null);
  const focus = useFocusAfterDelete({
    deleted: deletedEntry,
    onPlaced: onDeletedEntryLeft,
    fallback: createEntryRef,
  });
  const collectionName =
    collection === undefined
      ? ''
      : translateContent({
          key: 'currentCollection.name.plural',
          record: collection.name.plural,
        });
  const entryName =
    collection === undefined
      ? ''
      : translateContent({
          key: 'currentCollection.name.singular',
          record: collection.name.singular,
        });
  // A section's own required Values count too, so the badge needs the field
  // definitions of each Component a section is built from. Until those are
  // read, no row claims anything rather than claiming a count that is too low.
  const { componentResolver, isReadingComponents } = useComponentResolver(
    project.id
  );
  const fieldDefinitions = useMemo(
    () =>
      collection === undefined
        ? []
        : flattenFieldDefinitions(collection.fieldDefinitions),
    [collection]
  );
  const { supported, default: defaultLanguage } = project.settings.language;
  const missingByEntry = useMemo(() => {
    if (
      entries === undefined ||
      collection === undefined ||
      isReadingComponents
    ) {
      return new Map<string, Map<SupportedLanguage, number>>();
    }

    return new Map(
      entries.map((entry) => [
        entry.id,
        missingRequiredValues({
          values: entry.values,
          fieldDefinitions,
          supportedLanguages: supported,
          defaultLanguage,
          componentFieldDefinitions: componentResolver,
        }),
      ])
    );
  }, [
    entries,
    collection,
    fieldDefinitions,
    supported,
    defaultLanguage,
    componentResolver,
    isReadingComponents,
  ]);

  // The filter reads each row's own title, in the language the row shows it
  // in, so what is typed matches what is on screen rather than the Project's
  // default language. The Collection holds the field a title is read from, so
  // while it has not arrived nothing is named and nothing matches, which is
  // the same answer the rows give.
  const shownLanguage = user?.language ?? defaultLanguage;
  const needle = filter.trim().toLowerCase();
  const shown = (entries ?? []).filter(
    (entry) =>
      needle === '' ||
      (collection !== undefined &&
        entryTitle({ entry, collection, language: shownLanguage })
          .toLowerCase()
          .includes(needle))
  );

  return (
    // The rows are the way from one Entry to the next, which is what makes
    // this a navigation rather than a column of content, and what keeps every
    // part of the screen inside a landmark.
    <nav
      aria-label={collection === undefined ? t`Entries` : collectionName}
      className="flex min-h-0 flex-1 flex-col"
    >
      <PaneHead>
        {/* The editor beside it carries the screen's h1, so the list's own
        title is the heading below it. */}
        <h2 className="flex min-w-0 flex-1 items-baseline gap-2 text-label">
          <span className="truncate">{collectionName}</span>
          {entries === undefined ? null : (
            <span className="font-normal text-muted-foreground">
              {i18n.number(entries.length)}
            </span>
          )}
        </h2>
        {/*
          The head gains its two ways on once the Collection is read, since
          both are named after it. A link rather than a button, because each
          leads to an address of its own, which is what lets the question
          before losing changes catch it. They take the ghost icon button's own
          look, as ci draws them.
        */}
        {collection === undefined ? null : (
          <>
            <Link
              to="/projects/$projectId/collections/$collectionId/update"
              params={{ projectId: project.id, collectionId: collection.id }}
              aria-label={t`Settings of the ${collectionName} Collection`}
              className={buttonVariants({ variant: 'ghost', size: 'icon-sm' })}
            >
              <SettingsIcon />
            </Link>
            <Link
              ref={createEntryRef}
              to="/projects/$projectId/collections/$collectionId/create"
              params={{ projectId: project.id, collectionId: collection.id }}
              aria-label={t`Create ${entryName}`}
              className={buttonVariants({ variant: 'ghost', size: 'icon-sm' })}
            >
              <PlusIcon />
            </Link>
          </>
        )}
      </PaneHead>
      {collection === undefined ? null : (
        <div className="px-(--pane-edge) pb-3">
          <FilterInput
            name={t`Filter ${collectionName}`}
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          />
        </div>
      )}
      <ScrollArea className="flex-1">
        {/* The rows span the pane rather than its text edge, so a row's rule
        ends on the pane's divider the way ci draws it, which is what the
        negative margin takes back, and each row carries the edge itself. */}
        <div className="px-(--pane-edge) pb-6">
          {entries === undefined || collection === undefined ? (
            <EntryListSkeleton />
          ) : shown.length === 0 ? (
            <p className="py-4 text-muted-foreground">
              <Trans>No results.</Trans>
            </p>
          ) : (
            <div
              data-slot="entry-list"
              className="-mx-(--pane-edge) border-t [&>*:last-child]:border-b-0"
            >
              {shown.map((entry) => (
                <EntryRow
                  key={entry.id}
                  entry={entry}
                  collection={collection}
                  project={project}
                  missing={missingByEntry.get(entry.id) ?? null}
                  onMounted={focus.register}
                />
              ))}
            </div>
          )}
        </div>
      </ScrollArea>
    </nav>
  );
}

/** The same rows while the Entries are still being read. */
export function EntryListSkeleton(): ReactElement {
  const { t } = useLingui();

  return <SkeletonRows label={t`Loading Entries`} />;
}
