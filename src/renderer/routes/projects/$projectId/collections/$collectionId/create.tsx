import { zodResolver } from '@hookform/resolvers/zod';
import { plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { Link, createFileRoute, useRouter } from '@tanstack/react-router';
import { Check, Settings } from 'lucide-react';
import React, { useCallback, useEffect, useId, useMemo, useRef } from 'react';
import { type SubmitHandler } from 'react-hook-form';

import { defaultEntryValues } from '@renderer/components/fields';
import { EntryForm } from '@renderer/components/forms/entry-form';
import { LanguageSwitch } from '@renderer/components/language-switch';
import { Pane, PaneHead } from '@renderer/components/pane';
import { FormActions, SubmitButton } from '@renderer/components/ui/app-form';
import { ScrollArea } from '@renderer/components/ui/scroll-area';
import { useAppForm } from '@renderer/hooks/useAppForm';
import { useAppMutation } from '@renderer/hooks/useAppMutation';
import { useBreadcrumb } from '@renderer/hooks/useBreadcrumb';
import { useCollectionScreen } from '@renderer/hooks/useCollectionScreen';
import { useComponentResolver } from '@renderer/hooks/useComponentResolver';
import { useEntryRefusals } from '@renderer/hooks/useEntryRefusals';
import { useMissingValues } from '@renderer/hooks/useMissingValues';
import { useProject } from '@renderer/hooks/useProject';
import { useQueryNoError } from '@renderer/hooks/useQueryNoError';
import { useSaveRefusals } from '@renderer/hooks/useSaveRefusals';
import {
  entryLanguage,
  entryLanguageSearchSchema,
} from '@renderer/lib/entryLanguage';
import { languagesWithErrors } from '@renderer/lib/formErrors';
import { languageName } from '@renderer/lib/utils';
import { buttonVariants } from '@renderer/lib/variants';
import { queryOptions } from '@renderer/queries';

import {
  type CreateEntryProps,
  flattenFieldDefinitions,
  getCreateEntrySchemaFromFieldDefinitions,
  type SupportedLanguage,
} from '@elek-io/core';

export const Route = createFileRoute(
  '/projects/$projectId/collections/$collectionId/create'
)({
  component: CreateEntryPage,
  validateSearch: entryLanguageSearchSchema,
});

function CreateEntryPage(): React.JSX.Element {
  const { t } = useLingui();

  const router = useRouter();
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
  // The Entries of this Collection, which the layout above reads through the
  // same query, so this costs no read of its own.
  const { data: entries, isPending: isListingEntries } = useQueryNoError(
    queryOptions.entries.list({ projectId, collectionId, limit: 0 })
  );
  // Where the focus goes after the one Entry of a Collection that holds one
  // was deleted, which the screen that deleted it says through the
  // Collection's screen.
  const { deletedEntry, onDeletedEntryLeft } = useCollectionScreen();
  const takeFocusAfterDelete = useCallback(
    (heading: HTMLHeadingElement | null) => {
      if (heading === null || deletedEntry === null) {
        return;
      }
      heading.focus();
      onDeletedEntryLeft();
    },
    [deletedEntry, onDeletedEntryLeft]
  );
  useBreadcrumb(Route, isReadingCollection ? undefined : t`Create`);
  // A dynamic field's Values are checked against the field definitions of the
  // Components it embeds, so the schema needs Core's resolver for them.
  const { componentResolver, isReadingComponents } =
    useComponentResolver(projectId);
  // The Collection's fields, a section's own included, as one list. Kept rather
  // than flattened per render, because what counts the missing Values is read
  // against it and takes its count again whenever it changes.
  const fieldDefinitions = useMemo(
    () =>
      collection === undefined
        ? []
        : flattenFieldDefinitions(collection.fieldDefinitions),
    [collection]
  );
  // The Project's languages, or nothing while the Project is still being read.
  const languages = isReadingProject ? undefined : project.settings.language;
  const generatedCreateEntrySchema =
    languages !== undefined &&
    isReadingCollection === false &&
    isReadingComponents === false
      ? getCreateEntrySchemaFromFieldDefinitions(
          fieldDefinitions,
          languages.supported,
          componentResolver
        )
      : getCreateEntrySchemaFromFieldDefinitions([], []);
  const formId = useId();
  const createEntryForm = useAppForm({
    resolver: zodResolver(generatedCreateEntrySchema),
    defaultValues: {
      projectId: projectId,
      collectionId: collectionId,
      values: {},
    },
    // A default Value per field definition, filled from the queries rather than
    // reset in an effect, so what is already typed survives a refetch.
    ...(isReadingProject || isReadingCollection
      ? {}
      : {
          values: {
            projectId: projectId,
            collectionId: collectionId,
            values: defaultEntryValues(
              fieldDefinitions,
              project.settings.language.supported
            ),
          },
        }),
    disabled: isReadingProject || isReadingCollection,
  });

  // Each refusal Core answers a save with lands on its own field, in its
  // section and its language, and a refusal about no field at all stands on
  // the form. See contributing/error-handling.md.
  const refusals = useEntryRefusals(createEntryForm);
  const saveRefusals = useSaveRefusals(createEntryForm);
  const { mutateAsync: createEntry, handleError: handleRefusal } =
    useAppMutation(queryOptions.entries.create, {
      handled: { ...saveRefusals, ...refusals },
    });

  const onCreateEntry: SubmitHandler<CreateEntryProps> = async (props) => {
    try {
      await createEntry(props);
      await router.navigate({
        to: '/projects/$projectId/collections/$collectionId',
        params: {
          projectId,
          collectionId,
        },
      });
    } catch (error) {
      // A refusal that belongs on a field is marked there. Every other failure
      // was already routed to the boundary, so this is a no-op for it.
      handleRefusal(error);
    }
  };

  // What keeps this Entry from being created, in the words below Save. Core
  // refuses it until every language of the Project holds each required Value,
  // the same as for an Entry that already exists.
  const supportedLanguages = languages?.supported ?? [];
  const missingByLanguage = useMissingValues({
    form: createEntryForm,
    name: 'values',
    fieldDefinitions,
    // Nothing is counted while the form is still filling, the same as above.
    languages: isReadingCollection ? undefined : languages,
    // A section's own required Values count too, which needs the field
    // definitions of the Component each section is built from.
    ...(isReadingComponents
      ? {}
      : { componentFieldDefinitions: componentResolver }),
  });
  const [missingLanguage, missingValues] = [
    ...missingByLanguage.entries(),
  ].find(([, count]) => count > 0) ?? [undefined, 0];
  const language =
    missingLanguage === undefined ? undefined : languageName(missingLanguage);
  const blockedBy =
    language === undefined
      ? undefined
      : t`${language} is missing ${plural(missingValues, { one: '# Value', other: '# Values' })}`;

  // The language the whole Entry is written in, which stays in the address, so
  // the language a new Entry was started in survives a reload.
  const navigate = Route.useNavigate();
  const shownLanguage = entryLanguage({
    search: Route.useSearch(),
    supportedLanguages,
    defaultLanguage: isReadingProject
      ? undefined
      : project.settings.language.default,
  });
  const setLanguage = (next: SupportedLanguage): void => {
    void navigate({
      search: (previous) => ({ ...previous, language: next }),
      replace: true,
      resetScroll: false,
    });
  };
  const refused = languagesWithErrors(
    createEntryForm.formState.errors,
    supportedLanguages
  );

  // The Collection's name in singular, or the domain term while the Collection
  // is still loading, so each sentence below takes one placeholder rather than
  // being assembled around it.
  const entryName = collection
    ? translateContent({
        key: 'currentCollection.name',
        record: collection.name.singular,
      })
    : t`Entry`;
  // The page's own title, which the question before what was typed is lost
  // names, as every page form that writes something does.
  const title = t`Create a new ${entryName}`;
  // A Collection that holds one Entry and holds none yet opens this form, and
  // has no list beside it either, so the way to its settings stands in this
  // head.
  const isSingleEntry =
    isReadingCollection === false && collection.isSingleEntry;
  const collectionName = isReadingCollection
    ? ''
    : translateContent({
        key: 'collection.name.plural',
        record: collection.name.plural,
      });
  // The Entry such a Collection already holds, if it holds one and this form
  // holds nothing somebody typed. Core refuses a second Entry in it, so such
  // an address has no first Entry to write and leads to that Entry's editor,
  // the way the Collection's own address does, see `$collectionId/index.tsx`.
  // A form that was typed into keeps the screen, because what it writes itself
  // arrives in this same list and its own save is what leaves for the editor,
  // and because nothing takes a form off the screen under what was typed.
  const writtenEntry =
    isSingleEntry &&
    isListingEntries === false &&
    createEntryForm.formState.isDirty === false
      ? entries.list[0]
      : undefined;
  // Leading on happens once rather than on every render: this screen draws
  // again while that navigation is still running, and a second navigation
  // would cancel the first and leave the screen standing here.
  const isLeadingOn = useRef(false);

  useEffect(() => {
    if (writtenEntry === undefined || isLeadingOn.current) {
      return;
    }
    isLeadingOn.current = true;
    void router.navigate({
      to: '/projects/$projectId/collections/$collectionId/$entryId/update',
      params: { projectId, collectionId, entryId: writtenEntry.id },
      replace: true,
    });
  }, [writtenEntry, router, projectId, collectionId]);

  if (writtenEntry !== undefined) {
    return <></>;
  }

  // Such a Collection draws nothing until its Entries say whether it holds
  // one, so the form for a first Entry never stands where the Entry is already
  // written. Without that, what was typed into it would keep the screen here,
  // as `writtenEntry` says, and Core would refuse the second Entry.
  if (
    isReadingProject ||
    isReadingCollection ||
    isReadingComponents ||
    (isSingleEntry && isListingEntries)
  ) {
    return <></>;
  }

  return (
    <Pane name={t`a new Entry`}>
      <PaneHead className="pb-1.5">
        <h1
          className="min-w-0 flex-1 truncate text-h3"
          // Where the focus lands once the one Entry of such a Collection was
          // deleted: that screen is gone by then and it has no list to take
          // the focus back, so this form says where the delete left the
          // editor. Taken from the ref rather than from an effect,
          // because the delete is answered a navigation later and the heading
          // is drawn after it, see `useFocusAfterDelete`.
          ref={takeFocusAfterDelete}
          tabIndex={-1}
        >
          <Trans>Create a new {entryName}</Trans>
        </h1>
        {isSingleEntry ? (
          <Link
            to="/projects/$projectId/collections/$collectionId/update"
            params={{ projectId, collectionId }}
            aria-label={t`Settings of the ${collectionName} Collection`}
            className={buttonVariants({ variant: 'ghost', size: 'icon' })}
          >
            <Settings />
          </Link>
        ) : null}
        <FormActions form={createEntryForm} id={formId} blockedBy={blockedBy}>
          <SubmitButton requireDirty Icon={Check}>
            <Trans>Create {entryName}</Trans>
          </SubmitButton>
        </FormActions>
      </PaneHead>
      {/* The switch stands below the title and above the fields, which is
      where ci draws it. A Project of one language has nothing to switch
      between, so it carries no row. */}
      {supportedLanguages.length > 1 ? (
        <div className="flex items-center gap-3 px-(--pane-edge) pb-4">
          <LanguageSwitch
            languages={supportedLanguages.map((candidate) => ({
              language: candidate,
              missing: missingByLanguage.get(candidate) ?? 0,
              hasError: refused.has(candidate),
            }))}
            language={shownLanguage}
            onLanguageChange={setLanguage}
          />
        </div>
      ) : null}
      <ScrollArea className="flex-1">
        <EntryForm
          id={formId}
          entryForm={createEntryForm}
          fieldDefinitions={collection.fieldDefinitions}
          project={project}
          language={shownLanguage}
          onFormSubmit={onCreateEntry}
          blockedBy={blockedBy}
          unsavedChangesTitle={title}
        />
      </ScrollArea>
    </Pane>
  );
}
