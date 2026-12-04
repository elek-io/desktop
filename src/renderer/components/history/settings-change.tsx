import { i18n } from '@lingui/core';
import { plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { Link } from '@tanstack/react-router';
import {
  useLayoutEffect,
  useRef,
  type ReactElement,
  type ReactNode,
} from 'react';

import { CollectionIcon } from '@renderer/components/collection-icon';
import {
  FieldDefinitionGroup,
  FieldDefinitionPreview,
} from '@renderer/components/fields/field-from-definition';
import { changeBefore } from '@renderer/components/history/change-before';
import { ChangePage } from '@renderer/components/history/change-page';
import {
  ReadField,
  ReadFields,
  ReadFieldsSkeleton,
  ReadValue,
} from '@renderer/components/history/read-field';
import { textReading } from '@renderer/components/history/value-reading';
import { LanguageSwitch } from '@renderer/components/language-switch';
import { Button } from '@renderer/components/ui/button';
import { useProject } from '@renderer/hooks/useProject';
import { useQueryNoError } from '@renderer/hooks/useQueryNoError';
import { type ChangeSyncState } from '@renderer/lib/changeSyncState';
import { collectionIconWord } from '@renderer/lib/collectionIcons';
import {
  definitionMarks,
  type MarkedDefinition,
} from '@renderer/lib/definitionMarks';
import {
  entryLanguage,
  type EntryLanguageSearch,
} from '@renderer/lib/entryLanguage';
import { queryOptions } from '@renderer/queries';

import {
  flattenFieldDefinitions,
  type Collection,
  type Component,
  type GitCommit,
  type Project,
  type SupportedLanguage,
} from '@elek-io/core';

// A change of one Collection or one Component, as ci shows it: its settings
// once, read rather than edited, laid out like the settings screen, with the
// texts that changed marked in place and each added, removed and changed field
// marked where it stands.
//
// The two are one module because they differ only in the lines above their
// fields. What a changed field definition is marked with is
// `lib/definitionMarks.ts`, and the preview draws it.

/** How many fields this change added, took out and changed. */
interface FieldChanges {
  added: number;
  removed: number;
  changed: number;
}

/**
 * What happened to the fields, in the words beside the language switch: only
 * the kinds this change did, as ci's "1 field added" says one of them.
 *
 * A change that added one field and took one out says both rather than
 * counting three kinds as changed, which would say "changed" of a field that
 * carries no such mark. The parts are joined the way the language the app is
 * read in joins a list of units, so nothing is worded around them.
 *
 * Call it during a render: each part is read from the catalog as it is built.
 */
function fieldChangeWords({
  added,
  removed,
  changed,
}: FieldChanges): string | null {
  const parts = [
    added === 0
      ? null
      : plural(added, { one: '# field added', other: '# fields added' }),
    removed === 0
      ? null
      : plural(removed, { one: '# field removed', other: '# fields removed' }),
    changed === 0
      ? null
      : plural(changed, { one: '# field changed', other: '# fields changed' }),
  ].filter((part): part is string => part !== null);

  if (parts.length === 0) {
    return null;
  }

  return new Intl.ListFormat(i18n.locale, {
    // Intl's own option names, which nobody reads, as the Project's languages
    // are joined in `history/project-change.tsx`. A list of counts rather
    // than of things, so English joins it with commas alone where German
    // still ends it with "und".
    /* eslint-disable-next-line lingui/no-unlocalized-strings */
    style: 'long',
    type: 'unit',
  }).format(parts);
}

/**
 * The marks counted, for the line beside the language switch.
 *
 * A group is not counted itself, since what a change to one of them shows is
 * the member that changed, which is counted. A field counts in every language,
 * as it is marked in every language: what a field says about itself is the same
 * everywhere, and its label is the one text of it that is not.
 */
function fieldChanges(marked: MarkedDefinition[]): FieldChanges {
  return marked.reduce<FieldChanges>(
    (counted, item) => {
      if ('isGroup' in item.definition) {
        const inside = fieldChanges(item.members);
        return {
          added: counted.added + inside.added,
          removed: counted.removed + inside.removed,
          changed: counted.changed + inside.changed,
        };
      }

      return {
        added: counted.added + (item.mark?.kind === 'added' ? 1 : 0),
        removed: counted.removed + (item.mark?.kind === 'removed' ? 1 : 0),
        changed: counted.changed + (item.mark?.kind === 'changed' ? 1 : 0),
      };
    },
    { added: 0, removed: 0, changed: 0 }
  );
}

/**
 * The fields of the settings, each as editors see it, with its mark.
 *
 * One row per marked definition rather than a component of its own, so a group
 * is handed its members as the rows they are and a group that holds none says
 * so, as it does everywhere else a group is drawn.
 */
function markedFields(marked: MarkedDefinition[]): ReactNode[] {
  return marked.map((item) =>
    'isGroup' in item.definition ? (
      <FieldDefinitionGroup
        key={item.definition.id}
        fieldDefinitionGroup={item.definition}
        bodyClassName="gap-y-2"
      >
        {markedFields(item.members)}
      </FieldDefinitionGroup>
    ) : (
      <FieldDefinitionPreview
        key={item.definition.id}
        fieldDefinition={item.definition}
        mark={item.mark}
      />
    )
  );
}

interface SettingsChangeProps {
  commit: GitCommit;
  syncState: ChangeSyncState;
  /** What the page is called, such as "Settings of the Articles Collection". */
  title: string;
  /** What it is, which the line below the title leads with. */
  whatItIs: string;
  /** The way into the settings, or nothing where the change deleted them. */
  open?: ReactElement | undefined;
  isReading: boolean;
  /** The heading above the fields, as the settings screen words it. */
  heading: ReactNode;
  /** What the fields are filled in for, in the same words. */
  fieldsFor: ReactNode;
  /** The settings above the fields, drawn as read fields. */
  children: ReactNode;
  marked: MarkedDefinition[];
  /** Whether this change marks what it touched, which a create and a delete do not. */
  isMarked: boolean;
  language: SupportedLanguage;
  supportedLanguages: SupportedLanguage[];
  onLanguageChange: (language: SupportedLanguage) => void;
}

/**
 * The chosen change of a Collection or a Component: its settings read rather
 * than edited, and the fields it defines below them.
 *
 * It opens scrolled to the change, starting at the edge of a whole field,
 * which is what ci asks for, so a change deep in a long list of fields is on
 * screen without anybody scrolling for it.
 */
function SettingsChange({
  commit,
  syncState,
  title,
  whatItIs,
  open,
  isReading,
  heading,
  fieldsFor,
  children,
  marked,
  isMarked,
  language,
  supportedLanguages,
  onLanguageChange,
}: SettingsChangeProps): ReactElement {
  const { t } = useLingui();
  const body = useRef<HTMLDivElement>(null);
  // Which change the pane was scrolled for, so it is scrolled once per change
  // rather than once per render: switching the language and a read that lands
  // later must not pull the pane back to the first mark.
  const scrolledFor = useRef<string | null>(null);
  const counted = fieldChanges(marked);
  const changedFields = isMarked ? fieldChangeWords(counted) : null;

  useLayoutEffect(() => {
    if (isReading || scrolledFor.current === commit.hash) {
      return;
    }
    scrolledFor.current = commit.hash;
    // The first thing this change touched, in the order the settings are
    // read, which is where ci opens the page: at the edge of a whole field
    // rather than in the middle of one. The gap above it is the `scroll-mt-3`
    // a read field and a marked preview carry, plus the 6 px of
    // `scroll-padding` every scroll container in the app keeps for the focus
    // ring, `src/renderer/index.css:56`.
    body.current
      /* eslint-disable-next-line lingui/no-unlocalized-strings -- the
      attribute a marked field carries, which nobody reads */
      ?.querySelector('[data-changed="true"]')
      ?.scrollIntoView({ block: 'start' });
  }, [commit.hash, isReading]);

  return (
    <ChangePage
      commit={commit}
      title={title}
      whatItIs={whatItIs}
      syncState={syncState}
      {...(open === undefined ? {} : { open })}
      // The parts below pad themselves, so the rule above the fields crosses
      // the whole pane, as the settings screen draws it.
      bodyClassName="px-0"
      {...(isReading === false &&
      (changedFields !== null || supportedLanguages.length > 1)
        ? {
            belowHead: (
              /* The switch stands below the head and above the settings, where
              ci draws it, with what changed in the fields beside it, and it
              stays there while the settings scroll. A Project of one language
              has nothing to switch between, so it shows the count alone.

              The row takes the room it needs rather than the pane's width, so
              the sentence beside the switch stands 12 px after it the way ci
              draws it, as an Entry's change does, and no more than that width,
              so the sentence wraps inside the pane rather than reaching past
              it. */
              <div className="flex w-fit max-w-full items-center gap-3 pb-2">
                {supportedLanguages.length > 1 ? (
                  <LanguageSwitch
                    languages={supportedLanguages.map((candidate) => ({
                      language: candidate,
                      missing: 0,
                      hasError: false,
                    }))}
                    language={language}
                    onLanguageChange={onLanguageChange}
                  />
                ) : null}
                {changedFields === null ? null : (
                  /* It gives way where the switch needs the room for ci's
                  segments, so it wraps instead of the switch collapsing to a
                  dropdown. */
                  <span
                    data-slot="changed-fields"
                    className="min-w-0 text-small text-muted-foreground"
                  >
                    {changedFields}
                  </span>
                )}
              </div>
            ),
          }
        : {})}
    >
      {isReading ? (
        <ReadFieldsSkeleton label={t`Reading this change`} />
      ) : (
        <div ref={body}>
          <div className="px-(--pane-edge)">
            <ReadFields>{children}</ReadFields>
          </div>
          {/* The fields in a section of their own, as the settings screen
          draws them: what they are for, then each field as editors see it. */}
          {/* The rule above the heading crosses the whole pane, as the
          settings screen draws it, which is why this section carries the
          pane's text edge itself rather than taking it from the body. */}
          <section className="mt-6 flex flex-col gap-4 border-t px-(--pane-edge) pt-6">
            <div>
              <h2 className="text-h4">{heading}</h2>
              <p className="mt-1 text-small text-muted-foreground">
                {fieldsFor}
              </p>
            </div>
            <div className="@container grid grid-cols-12 gap-x-6 gap-y-2">
              {markedFields(marked)}
            </div>
          </section>
        </div>
      )}
    </ChangePage>
  );
}

/**
 * The languages of the Project, the one that changed first.
 *
 * A change opens on the language whose texts it touched, as an Entry's change
 * does, and on the Project's default language where it touched none of them.
 */
function languageThatChanged({
  project,
  isMarked,
  textsIn,
}: {
  project: Project;
  isMarked: boolean;
  /** The texts the screen draws in one language, before and after. */
  textsIn: (language: SupportedLanguage) => { before: string; after: string }[];
}): SupportedLanguage | undefined {
  if (isMarked === false) {
    return undefined;
  }
  const defaultLanguage = project.settings.language.default;

  return [
    defaultLanguage,
    ...project.settings.language.supported.filter(
      (language) => language !== defaultLanguage
    ),
  ].find((language) =>
    textsIn(language).some((text) => text.before !== text.after)
  );
}

export interface SettingsChangeViewProps {
  project: Project;
  commit: GitCommit;
  /** Every change of the Project, newest first, to find the one before this. */
  history: GitCommit[];
  syncState: ChangeSyncState;
  /** The language the address names, or nothing while it names none. */
  search: EntryLanguageSearch;
  onLanguageChange: (language: SupportedLanguage) => void;
}

/**
 * The chosen change of a Collection.
 *
 * Both states are read at their own commit, so the settings are shown as they
 * stood rather than as they stand. A change that created the Collection has no
 * state before it, and one that deleted it none after it, so each of those
 * shows the one state it has without marks, as ci asks.
 */
export function CollectionChange({
  project,
  commit,
  history,
  syncState,
  search,
  onLanguageChange,
}: SettingsChangeViewProps): ReactElement {
  const { t } = useLingui();
  const { translateContent } = useProject();
  const { method, reference } = commit.message;
  const projectId = project.id;
  const previous =
    method === 'create' ? undefined : changeBefore(history, commit);
  const isMarked =
    method !== 'create' && method !== 'delete' && previous !== undefined;
  /** The label of the field this Collection titled its Entries by. */
  const entryTitleFieldLabel = (collection: Collection | undefined): string => {
    if (collection === undefined) {
      return '';
    }
    const titling = flattenFieldDefinitions(collection.fieldDefinitions).find(
      (fieldDefinition) =>
        fieldDefinition.id === collection.entryTitleFieldDefinitionId
    );

    return titling === undefined
      ? ''
      : translateContent({
          key: 'fieldDefinition.label',
          record: titling.label,
        });
  };

  // A change that deleted the Collection has no state after it to read.
  const afterQuery = useQueryNoError({
    ...queryOptions.collections.read({
      projectId,
      id: reference.id,
      commitHash: commit.hash,
    }),
    enabled: method !== 'delete',
  });
  const beforeQuery = useQueryNoError({
    ...queryOptions.collections.read({
      projectId,
      id: reference.id,
      ...(previous === undefined ? {} : { commitHash: previous.hash }),
    }),
    enabled: previous !== undefined,
  });

  const isReading =
    (method !== 'delete' && afterQuery.isPending) ||
    (previous !== undefined && beforeQuery.isPending);
  const before = beforeQuery.data;
  const after = afterQuery.data;
  // The Collection as this change left it, which is what the page names and
  // shows: the state after it, or the last one there was where it was deleted.
  const shown = after ?? before;
  const textsIn = (
    language: SupportedLanguage
  ): { before: string; after: string }[] => {
    const texts = (
      collection: Collection | undefined
    ): { plural: string; singular: string; description: string } => ({
      plural: collection?.name.plural[language] ?? '',
      singular: collection?.name.singular[language] ?? '',
      description: collection?.description[language] ?? '',
    });
    const was = texts(before);
    const is = texts(after);

    return [
      { before: was.plural, after: is.plural },
      { before: was.singular, after: is.singular },
      { before: was.description, after: is.description },
    ];
  };
  const language = entryLanguage({
    search,
    supportedLanguages: project.settings.language.supported,
    defaultLanguage:
      languageThatChanged({ project, isMarked, textsIn }) ??
      project.settings.language.default,
  });
  const texts = textsIn(language);
  const reading = (at: number): ReturnType<typeof textReading> =>
    textReading({
      before: texts[at]?.before ?? '',
      after: texts[at]?.after ?? '',
      isMarked,
    });
  const nameReading = reading(0);
  const entryNameReading = reading(1);
  const descriptionReading = reading(2);
  // A slug is the same in every language, and reads as the key it is.
  const slugReading = textReading({
    before: before?.slug.plural ?? '',
    after: after?.slug.plural ?? '',
    isMarked,
  });
  const entrySlugReading = textReading({
    before: before?.slug.singular ?? '',
    after: after?.slug.singular ?? '',
    isMarked,
  });
  // The icon reads as the word editors choose it by, which is how its own
  // control draws it, with the icon beside the word as decoration. It is one
  // choice rather than words, so a change shows the old word beside the new.
  const iconReading = textReading({
    before: before === undefined ? '' : collectionIconWord(before.icon),
    after: after === undefined ? '' : collectionIconWord(after.icon),
    isMarked,
    readsAsWords: false,
  });
  // The field that titles an Entry reads as that field's own label, as the
  // settings show it. The ids are what decide whether the choice changed,
  // since the label of a field that stayed chosen can change on its own, as a
  // Value is compared by what is stored rather than by what it reads as. It is
  // one choice rather than words, so a change shows the old label beside the
  // new.
  const entryTitleReading = textReading({
    before: entryTitleFieldLabel(before),
    after: entryTitleFieldLabel(after),
    isMarked:
      isMarked &&
      before?.entryTitleFieldDefinitionId !==
        after?.entryTitleFieldDefinitionId,
    readsAsWords: false,
  });
  // A create and a delete mark nothing, so neither is given a state to mark
  // against: everything a create added is new, and a delete shows what stood
  // last, which is what ci asks for.
  const marked = definitionMarks(
    isMarked ? before?.fieldDefinitions : undefined,
    shown?.fieldDefinitions
  );
  // ci names the Collection by its plural here, as the Collection's own
  // settings do.
  const collectionName =
    shown === undefined
      ? ''
      : translateContent({
          key: 'collection.name.plural',
          record: shown.name.plural,
        });
  // The same name under the name the sentence below the fields is worded with,
  // so this screen and the Collection's own settings share that one message
  // rather than giving a translator two of it.
  const name = collectionName;

  return (
    <SettingsChange
      commit={commit}
      syncState={syncState}
      title={t`Settings of the ${collectionName} Collection`}
      whatItIs={t`A Collection`}
      open={
        // Nothing to open where the change deleted the Collection. The way in
        // carries the language on screen, so the settings open in the language
        // the change is read in.
        method === 'delete' ? undefined : (
          <Button
            variant="outline"
            className="no-underline"
            render={
              <Link
                to="/projects/$projectId/collections/$collectionId/update"
                params={{ projectId, collectionId: reference.id }}
                search={{ language }}
              />
            }
          >
            <Trans>Open settings</Trans>
          </Button>
        )
      }
      isReading={isReading || shown === undefined}
      heading={<Trans>Define this Collection&apos;s fields</Trans>}
      fieldsFor={
        collectionName === '' ? (
          <Trans>
            Editors fill in these fields for every Entry, in this order.
          </Trans>
        ) : (
          <Trans>
            Editors fill in these fields for all {name}, in this order.
          </Trans>
        )
      }
      marked={marked}
      isMarked={isMarked}
      language={language}
      supportedLanguages={project.settings.language.supported}
      onLanguageChange={onLanguageChange}
    >
      {/* The icon leads the row the two names share, as the settings draw
      them, each of the three at four of the twelve columns. */}
      <ReadField
        label={<Trans>Icon</Trans>}
        isChanged={iconReading.isChanged}
        className="col-span-12 @min-[528px]:col-span-4"
      >
        <div className="flex items-center gap-2">
          <CollectionIcon
            name={(after ?? before)?.icon ?? ''}
            className="size-4 shrink-0 text-muted-foreground"
          />
          <ReadValue marks={iconReading.marks} className="min-w-0 flex-1" />
        </div>
      </ReadField>
      <ReadField
        label={<Trans>Collection name</Trans>}
        isChanged={nameReading.isChanged}
        className="col-span-12 @min-[528px]:col-span-4"
      >
        <ReadValue marks={nameReading.marks} />
      </ReadField>
      <ReadField
        label={<Trans>Entry name</Trans>}
        isChanged={entryNameReading.isChanged}
        className="col-span-12 @min-[528px]:col-span-4"
      >
        <ReadValue marks={entryNameReading.marks} />
      </ReadField>
      <ReadField
        label={<Trans>Collection slug</Trans>}
        isChanged={slugReading.isChanged}
        className="col-span-12 @min-[344px]:col-span-6"
      >
        <ReadValue marks={slugReading.marks} className="font-mono" />
      </ReadField>
      <ReadField
        label={<Trans>Entry slug</Trans>}
        isChanged={entrySlugReading.isChanged}
        className="col-span-12 @min-[344px]:col-span-6"
      >
        <ReadValue marks={entrySlugReading.marks} className="font-mono" />
      </ReadField>
      <ReadField
        label={<Trans>Description</Trans>}
        isChanged={descriptionReading.isChanged}
        className="col-span-12"
      >
        <ReadValue marks={descriptionReading.marks} />
      </ReadField>
      {/* The choice stands where the settings put it, above the fields it is
      made from. */}
      <ReadField
        label={<Trans>Entry title</Trans>}
        isChanged={entryTitleReading.isChanged}
        className="col-span-12 @min-[344px]:col-span-6"
      >
        <ReadValue marks={entryTitleReading.marks} />
      </ReadField>
    </SettingsChange>
  );
}

/**
 * The chosen change of a Component, drawn like a Collection's.
 *
 * It has one name and one slug where a Collection has two of each, which is
 * the only difference between the two screens, as it is in their settings.
 */
export function ComponentChange({
  project,
  commit,
  history,
  syncState,
  search,
  onLanguageChange,
}: SettingsChangeViewProps): ReactElement {
  const { t } = useLingui();
  const { translateContent } = useProject();
  const { method, reference } = commit.message;
  const projectId = project.id;
  const previous =
    method === 'create' ? undefined : changeBefore(history, commit);
  const isMarked =
    method !== 'create' && method !== 'delete' && previous !== undefined;

  const afterQuery = useQueryNoError({
    ...queryOptions.components.read({
      projectId,
      id: reference.id,
      commitHash: commit.hash,
    }),
    enabled: method !== 'delete',
  });
  const beforeQuery = useQueryNoError({
    ...queryOptions.components.read({
      projectId,
      id: reference.id,
      ...(previous === undefined ? {} : { commitHash: previous.hash }),
    }),
    enabled: previous !== undefined,
  });

  const isReading =
    (method !== 'delete' && afterQuery.isPending) ||
    (previous !== undefined && beforeQuery.isPending);
  const before = beforeQuery.data;
  const after = afterQuery.data;
  const shown = after ?? before;
  const textsIn = (
    language: SupportedLanguage
  ): { before: string; after: string }[] => {
    const texts = (
      component: Component | undefined
    ): { name: string; description: string } => ({
      name: component?.name[language] ?? '',
      description: component?.description?.[language] ?? '',
    });
    const was = texts(before);
    const is = texts(after);

    return [
      { before: was.name, after: is.name },
      { before: was.description, after: is.description },
    ];
  };
  const language = entryLanguage({
    search,
    supportedLanguages: project.settings.language.supported,
    defaultLanguage:
      languageThatChanged({ project, isMarked, textsIn }) ??
      project.settings.language.default,
  });
  const texts = textsIn(language);
  const nameReading = textReading({
    before: texts[0]?.before ?? '',
    after: texts[0]?.after ?? '',
    isMarked,
  });
  const descriptionReading = textReading({
    before: texts[1]?.before ?? '',
    after: texts[1]?.after ?? '',
    isMarked,
  });
  const slugReading = textReading({
    before: before?.slug ?? '',
    after: after?.slug ?? '',
    isMarked,
  });
  // A create and a delete mark nothing, so neither is given a state to mark
  // against: everything a create added is new, and a delete shows what stood
  // last, which is what ci asks for.
  const marked = definitionMarks(
    isMarked ? before?.fieldDefinitions : undefined,
    shown?.fieldDefinitions
  );
  // The Component's own name, under the name both messages below are worded
  // with, so this screen and the Component's own settings share them rather
  // than giving a translator two of each.
  const name =
    shown === undefined
      ? ''
      : translateContent({ key: 'component.name', record: shown.name });

  return (
    <SettingsChange
      commit={commit}
      syncState={syncState}
      title={t`Settings of the ${name} Component`}
      whatItIs={t`A Component`}
      open={
        method === 'delete' ? undefined : (
          <Button
            variant="outline"
            className="no-underline"
            render={
              <Link
                to="/projects/$projectId/components/$componentId"
                params={{ projectId, componentId: reference.id }}
                search={{ language }}
              />
            }
          >
            <Trans>Open settings</Trans>
          </Button>
        )
      }
      isReading={isReading || shown === undefined}
      heading={<Trans>Define this Component&apos;s fields</Trans>}
      fieldsFor={
        name === '' ? (
          <Trans>
            Editors fill in these fields in every section built from this
            Component, in this order.
          </Trans>
        ) : (
          <Trans>
            Editors fill in these fields in every section built from {name}, in
            this order.
          </Trans>
        )
      }
      marked={marked}
      isMarked={isMarked}
      language={language}
      supportedLanguages={project.settings.language.supported}
      onLanguageChange={onLanguageChange}
    >
      <ReadField
        label={<Trans>Component name</Trans>}
        isChanged={nameReading.isChanged}
        className="col-span-12 @min-[344px]:col-span-6"
      >
        <ReadValue marks={nameReading.marks} />
      </ReadField>
      <ReadField
        label={<Trans>Component slug</Trans>}
        isChanged={slugReading.isChanged}
        className="col-span-12 @min-[344px]:col-span-6"
      >
        <ReadValue marks={slugReading.marks} className="font-mono" />
      </ReadField>
      <ReadField
        label={<Trans>Description</Trans>}
        isChanged={descriptionReading.isChanged}
        className="col-span-12"
      >
        <ReadValue marks={descriptionReading.marks} />
      </ReadField>
    </SettingsChange>
  );
}
