import { zodResolver } from '@hookform/resolvers/zod';
import { plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { createFileRoute } from '@tanstack/react-router';
import { Check, History } from 'lucide-react';
import { useId, useMemo, useState, type ReactElement } from 'react';
import { type SubmitHandler } from 'react-hook-form';

import { EntryHistoryPane } from '@renderer/components/entry-history';
import { defaultEntryValues } from '@renderer/components/fields';
import { entryTitle } from '@renderer/components/fields/entry-title';
import { EntryForm } from '@renderer/components/forms/entry-form';
import { LanguageSwitch } from '@renderer/components/language-switch';
import { Pane, PaneHead } from '@renderer/components/pane';
import { FormActions, SubmitButton } from '@renderer/components/ui/app-form';
import { Button } from '@renderer/components/ui/button';
import { ScrollArea } from '@renderer/components/ui/scroll-area';
import { useAppForm } from '@renderer/hooks/useAppForm';
import { useAppMutation } from '@renderer/hooks/useAppMutation';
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
import { entryFormValuesOf } from '@renderer/lib/formValues';
import { languageName } from '@renderer/lib/utils';
import { queryOptions } from '@renderer/queries';

import {
  flattenFieldDefinitions,
  getUpdateEntrySchemaFromFieldDefinitions,
  type SupportedLanguage,
  type UpdateEntryProps,
} from '@elek-io/core';

export const Route = createFileRoute(
  '/projects/$projectId/collections/$collectionId/$entryId/update'
)({
  component: UpdateEntryPage,
  validateSearch: entryLanguageSearchSchema,
});

function UpdateEntryPage(): ReactElement {
  const { t } = useLingui();

  const { projectId, collectionId, entryId } = Route.useParams();
  const {
    projectQuery: { data: project, isPending: isReadingProject },
    userQuery: { data: user },
  } = useProject();
  const { data: collection, isPending: isReadingCollection } = useQueryNoError(
    queryOptions.collections.read({
      projectId,
      id: collectionId,
    })
  );
  const { data: entry, isPending: isReadingEntry } = useQueryNoError(
    queryOptions.entries.read({
      projectId,
      collectionId,
      id: entryId,
    })
  );
  // The Entry's own changes, read beside the Entry rather than before it, so
  // the form draws without waiting for a read of the Project's git history.
  const { data: changes, isPending: isReadingChanges } = useQueryNoError(
    queryOptions.entries.history({ projectId, collectionId, id: entryId })
  );
  // The Project's Releases, which is where the author of a Release is. The
  // sidebar above every pane reads the same query, so this is what it already
  // holds rather than a read of its own.
  const { data: releases, isPending: isReadingReleases } = useQueryNoError(
    queryOptions.releases.list({ projectId })
  );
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
  const generatedUpdateEntrySchema =
    languages !== undefined && isReadingComponents === false
      ? getUpdateEntrySchemaFromFieldDefinitions(
          fieldDefinitions,
          languages.supported,
          componentResolver
        )
      : getUpdateEntrySchemaFromFieldDefinitions([], []);

  const formId = useId();
  const isReadingEntryForm =
    isReadingEntry || isReadingCollection || isReadingProject;
  // A default Value for any field the Collection has gained since the Entry was
  // created, so the form always holds a complete Value per current field
  // definition. The Entry's own Values take precedence.
  const storedValues = isReadingEntryForm
    ? {}
    : {
        ...defaultEntryValues(
          fieldDefinitions,
          project.settings.language.supported
        ),
        ...entry.values,
      };
  const updateEntryForm = useAppForm({
    resolver: zodResolver(generatedUpdateEntrySchema),
    defaultValues: {
      id: entryId,
      values: {},
    },
    // Filled from the queries rather than reset in an effect, so a refetch
    // while somebody is typing keeps what they typed, and filled with the keys
    // the save takes rather than with the whole Entry that was read, see
    // contributing/renderer/loading-and-updating-data.md.
    ...(isReadingEntryForm
      ? {}
      : {
          values: entryFormValuesOf({
            entry,
            projectId,
            collectionId,
            values: storedValues,
          }),
        }),
    disabled: isReadingEntry,
  });

  // Each refusal Core answers a save with lands on its own field, in its
  // section and its language, and a refusal about no field at all stands on
  // the form. See contributing/error-handling.md.
  const refusals = useEntryRefusals(updateEntryForm);
  const saveRefusals = useSaveRefusals(updateEntryForm);
  const { mutateAsync: updateEntry, handleError: handleRefusal } =
    useAppMutation(queryOptions.entries.update, {
      handled: { ...saveRefusals, ...refusals },
    });

  const onUpdateEntry: SubmitHandler<UpdateEntryProps> = async (entry) => {
    try {
      await updateEntry(entry);
    } catch (error) {
      // A refusal that belongs on a field is marked there. Every other failure
      // was already routed to the boundary, so this is a no-op for it.
      handleRefusal(error);
    }
  };

  // The Entry by the one name Desktop gives it, which is what its row, its
  // crumb and every picker say, so the question before leaving names the page
  // the way the person found it.
  const title =
    isReadingEntryForm || user === null || user === undefined
      ? ''
      : entryTitle({ entry, collection, language: user.language });

  // What keeps this Entry from being saved, in the words below Save. Core
  // refuses it until every language of the Project holds each required Value,
  // so the line names the first language that misses one and how many.
  const supportedLanguages = languages?.supported ?? [];
  const missingByLanguage = useMissingValues({
    form: updateEntryForm,
    name: 'values',
    fieldDefinitions,
    // Nothing is counted while the form is still filling, so the line never
    // names a Value an Entry that has not arrived yet is missing.
    languages: isReadingEntryForm ? undefined : languages,
    // A section's own required Values count too, which needs the field
    // definitions of the Component each section is built from.
    ...(isReadingComponents
      ? {}
      : { componentFieldDefinitions: componentResolver }),
  });
  // The first language that misses one, since the person opens one language at
  // a time. The sentence names it by its word in the language the app is read
  // in, as ci writes it, rather than by the code the switch above the fields
  // carries.
  const [missingLanguage, missingValues] = [
    ...missingByLanguage.entries(),
  ].find(([, count]) => count > 0) ?? [undefined, 0];
  const language =
    missingLanguage === undefined ? undefined : languageName(missingLanguage);
  const blockedBy =
    language === undefined
      ? undefined
      : t`${language} is missing ${plural(missingValues, { one: '# Value', other: '# Values' })}`;

  // The language the whole Entry is edited in, which stays in the address, so
  // coming back to this Entry opens the language that was left open.
  const navigate = Route.useNavigate();
  const shownLanguage = entryLanguage({
    search: Route.useSearch(),
    supportedLanguages,
    defaultLanguage: isReadingProject
      ? undefined
      : project.settings.language.default,
  });
  const setLanguage = (next: SupportedLanguage): void => {
    // It replaces rather than pushes, so the way back leads out of the Entry
    // rather than through every language that was looked at, and the editor
    // stays where it was scrolled to.
    void navigate({
      search: (previous) => ({ ...previous, language: next }),
      replace: true,
      resetScroll: false,
    });
  };
  const refused = languagesWithErrors(
    updateEntryForm.formState.errors,
    supportedLanguages
  );
  // The History pane is open until it is closed, which ci draws as the state
  // it opens in. It is a state of this screen rather than of the address,
  // because it says nothing about which Entry is open.
  const [isHistoryOpen, setIsHistoryOpen] = useState(true);

  if (isReadingProject || isReadingCollection || isReadingComponents) {
    return <></>;
  }

  return (
    <>
      <Pane name={t`this Entry`}>
        {/* The editor is what the screen is about, so it is the one main
        landmark, with the list of Entries and the History beside it. */}
        <main className="flex min-h-0 flex-1 flex-col">
          <PaneHead className="pb-1.5">
            <h1 className="min-w-0 flex-1 truncate text-h3">{title}</h1>
            {isHistoryOpen ? null : (
              <Button
                variant="ghost"
                size="icon"
                Icon={History}
                aria-label={t`Show the History of this Entry`}
                onClick={() => setIsHistoryOpen(true)}
              />
            )}
            <FormActions
              form={updateEntryForm}
              id={formId}
              blockedBy={blockedBy}
            >
              {/* "Save", as ci draws it, rather than the Collection's own
              name: the title beside it needs the room, and the Entry the
              button saves is the one the title names. */}
              <SubmitButton requireDirty Icon={Check}>
                <Trans>Save</Trans>
              </SubmitButton>
            </FormActions>
          </PaneHead>
          {/* The switch stands below the title and above the fields, which is
          where ci draws it, so it is the first thing in the editor. A Project of
          one language has nothing to switch between, so it carries no row. */}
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
              entryForm={updateEntryForm}
              fieldDefinitions={collection.fieldDefinitions}
              project={project}
              language={shownLanguage}
              onFormSubmit={onUpdateEntry}
              blockedBy={blockedBy}
              unsavedChangesTitle={title}
            />
          </ScrollArea>
        </main>
      </Pane>
      {isHistoryOpen ? (
        <Pane width="list" name={t`the History of this Entry`}>
          <EntryHistoryPane
            changes={isReadingChanges ? undefined : changes}
            releases={isReadingReleases ? undefined : releases.list}
            onClose={() => setIsHistoryOpen(false)}
          />
        </Pane>
      ) : null}
    </>
  );
}
