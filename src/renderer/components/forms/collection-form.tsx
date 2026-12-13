import { plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { type ReactElement, type ReactNode } from 'react';
import {
  useWatch,
  type SubmitHandler,
  type UseFormReturn,
} from 'react-hook-form';

import { CollectionIconControl } from '@renderer/components/collection-icon';
import {
  FieldDefinitionsList,
  FieldDefinitionsPane,
} from '@renderer/components/forms/field-definitions-editor';
import { LanguageSwitch } from '@renderer/components/language-switch';
import { Pane, PaneHead, Panes } from '@renderer/components/pane';
import {
  AppField,
  AppForm,
  FormActions,
} from '@renderer/components/ui/app-form';
import {
  TextareaControl,
  TextControl,
} from '@renderer/components/ui/field-controls';
import { ScrollArea } from '@renderer/components/ui/scroll-area';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@renderer/components/ui/select';
import { type DefinitionsEditorState } from '@renderer/hooks/useDefinitionsEditor';
import { useFieldLabel } from '@renderer/hooks/useFieldGroupLabel';
import { alwaysFilledFieldRules, uniqueNote } from '@renderer/lib/fieldRules';
import { type CollectionSettingsValues } from '@renderer/lib/formValues';
import {
  goneEntryTitleFieldText,
  unusableEntryTitleFieldText,
} from '@renderer/lib/settingsRefusals';

import {
  entryTitleFieldTypeSchema,
  flattenFieldDefinitions,
  type CreateCollectionProps,
  type Project,
  type SupportedLanguage,
} from '@elek-io/core';

// A Collection's settings: one page with its names, its slugs and its
// description, then the fields it defines as editors see them, and the pane of
// 296 px beside them.
//
// The whole screen stands inside the one form it is saved from, so the pane
// beside the fields edits the same unsaved state the fields do and the page has
// one Save, see contributing/renderer/forms.md#a-collections-settings.

interface CollectionFormProps {
  collectionForm: UseFormReturn<
    CollectionSettingsValues,
    unknown,
    CreateCollectionProps
  >;
  project: Project;
  /**
   * The Core schema this form checks against, which its fields read their own
   * rules off, so no limit Core sets is written out here.
   */
  schema: unknown;
  /** The field definitions of this form, with which of them is open. */
  definitions: DefinitionsEditorState;
  /**
   * Whether these settings belong to a Single Entry, which Core keeps as a
   * Collection that holds one Entry. The form serves both the same way and
   * only names what it edits by what it is.
   */
  isSingleEntry: boolean;
  /** The page's title, which the question before losing changes names too. */
  title: string;
  /** The screen's one primary button. */
  submit: ReactNode;
  /** The More menu beside it, which a Collection that exists carries. */
  more?: ReactNode;
  /** The language every name, label and description is edited in. */
  language: SupportedLanguage;
  onLanguageChange: (language: SupportedLanguage) => void;
  /** How many texts each language is still missing. */
  missingByLanguage: Map<SupportedLanguage, number>;
  /**
   * Why the page knows the Collection cannot be saved yet, such as a language
   * that is missing a text, see `AppForm`. The choice of the field that titles
   * an Entry is added to it here, since the form is what holds that choice.
   */
  blockedBy?: string | undefined;
  onFormSubmit?: SubmitHandler<CreateCollectionProps>;
  /** The page's title, which turns the leave guard on, see `AppForm`. */
  unsavedChangesTitle?: string | undefined;
}

export function CollectionForm({
  collectionForm,
  project,
  schema,
  definitions,
  isSingleEntry,
  title,
  submit,
  more,
  language,
  onLanguageChange,
  missingByLanguage,
  blockedBy,
  onFormSubmit = () => {},
  unsavedChangesTitle,
}: CollectionFormProps): ReactElement {
  const { t } = useLingui();
  const supportedLanguages = project.settings.language.supported;
  // A slug has to be unique within the Project, which Core enforces where it
  // saves rather than in the schema, so the field says it beside what the
  // schema says.
  const unique = [uniqueNote()];
  // Every field definition of this Collection, a group's members included, as
  // the form holds them right now, so the choice below follows an edit nobody
  // has saved yet.
  const fieldDefinitions = flattenFieldDefinitions(definitions.list);
  // The ones Core lets title an Entry, which is exactly what the choice
  // offers: Core owns that list, so Desktop keeps none of its own.
  const titleFields = fieldDefinitions.filter(
    (fieldDefinition) =>
      entryTitleFieldTypeSchema.safeParse(fieldDefinition.fieldType).success
  );
  // A field by the label somebody gave it, the way every other part of this
  // screen names one.
  const fieldLabel = useFieldLabel();
  const chosenTitleFieldId: unknown = useWatch({
    control: collectionForm.control,
    name: 'entryTitleFieldDefinitionId',
  });
  const standsChosen = titleFields.some(
    (fieldDefinition) => fieldDefinition.id === chosenTitleFieldId
  );
  // Why the Collection cannot be saved while no field of it titles its
  // Entries. Core refuses the same two cases after a save, and both read the
  // same sentence, see `lib/settingsRefusals.ts`.
  const entryTitleBlockedBy = standsChosen
    ? undefined
    : titleFields.length === 0
      ? t`Add a text field, then choose it for the Entry title.`
      : typeof chosenTitleFieldId !== 'string' || chosenTitleFieldId === ''
        ? t`Choose the field for the Entry title.`
        : fieldDefinitions.some(
              (fieldDefinition) => fieldDefinition.id === chosenTitleFieldId
            )
          ? unusableEntryTitleFieldText()
          : goneEntryTitleFieldText();
  // The one reason below Save. The choice comes first, because a Collection
  // with no field to name its Entries by is refused whatever else is still
  // missing.
  const blocked = entryTitleBlockedBy ?? blockedBy;
  // Whether the pane beside the fields has anything to show, which is what
  // decides if the screen draws a second pane at all.
  const hasPane =
    definitions.isAddingField ||
    definitions.chosen !== undefined ||
    definitions.chosenGroup !== undefined;

  return (
    <AppForm
      form={collectionForm}
      schema={schema}
      onSubmit={onFormSubmit}
      blockedBy={blocked}
      unsavedChangesTitle={unsavedChangesTitle}
      // `min-w-0` on both, or the form cannot shrink below what its panes
      // measure and the pane of the chosen field is pushed out of the panel at
      // ci's smallest window. A `fieldset` is `min-inline-size: min-content` by
      // default, so the fieldset needs it as much as the form does.
      className="flex min-h-0 min-w-0 flex-1"
      fieldsetClassName="flex min-h-0 w-full min-w-0 flex-1"
    >
      <Panes>
        {/* The settings are what the screen is about, so they are the one main
        landmark, with the pane of the chosen field beside them. */}
        <Pane name={t`these settings`}>
          <main className="flex min-h-0 flex-1 flex-col">
            <PaneHead className="pb-1.5">
              <h1 className="min-w-0 flex-1 truncate text-h3">{title}</h1>
              {more}
              <FormActions form={collectionForm} blockedBy={blocked}>
                {submit}
              </FormActions>
            </PaneHead>
            {/* The switch stands below the title and above the fields, which
            is where ci draws it, with the line that says what it switches. A
            Project of one language has nothing to switch between, so it
            carries no row. */}
            {supportedLanguages.length > 1 ? (
              <div className="flex items-center gap-3 px-(--pane-edge) pb-4">
                <LanguageSwitch
                  languages={supportedLanguages.map((candidate) => ({
                    language: candidate,
                    missing: missingByLanguage.get(candidate) ?? 0,
                    hasError: false,
                  }))}
                  language={language}
                  onLanguageChange={onLanguageChange}
                  missingWords={(count) =>
                    plural(count, {
                      one: '# translation',
                      other: '# translations',
                    })
                  }
                />
                {/* The sentence gives way rather than taking the room the
                switch needs for ci's segments, so it wraps instead of the
                switch collapsing to a dropdown. */}
                <p className="min-w-0 flex-1 text-small text-muted-foreground">
                  <Trans>
                    Switches names, labels and descriptions. Slugs and fields
                    are the same in every language.
                  </Trans>
                </p>
              </div>
            ) : null}
            <ScrollArea className="flex-1">
              {/* A query container, so a pair of fields stacks by the room the
              editor has rather than by the width of the window, which is the
              measure ci draws them against. */}
              <div className="@container grid grid-cols-12 gap-x-6 gap-y-4 px-(--pane-edge) pb-6">
                {/* The icon leads the row the two names share, so what an
                editor finds a Collection by stands with what it is called.
                Each of the three takes four columns, which keeps them above
                ci's floor of 160 px even with the pane of a chosen field
                open. */}
                <AppField
                  form={collectionForm}
                  name="icon"
                  label={<Trans>Icon</Trans>}
                  // A Collection always holds an icon, so Required would name
                  // a rule nobody can break, see `lib/fieldRules.ts`.
                  rules={alwaysFilledFieldRules()}
                  description={
                    isSingleEntry ? (
                      <Trans>Shown wherever this Single Entry appears.</Trans>
                    ) : (
                      <Trans>Shown wherever this Collection appears.</Trans>
                    )
                  }
                  className="col-span-12 @min-[528px]:col-span-4"
                >
                  {({ field, controlProps, disabled, readOnly }) => (
                    <CollectionIconControl
                      field={field}
                      label={t`Icon`}
                      disabled={disabled || readOnly}
                      {...controlProps}
                    />
                  )}
                </AppField>

                <AppField
                  form={collectionForm}
                  name={`name.plural.${language}`}
                  label={
                    isSingleEntry ? (
                      <Trans>Single Entry name</Trans>
                    ) : (
                      <Trans>Collection name</Trans>
                    )
                  }
                  description={
                    <Trans>In plural, such as &quot;Blog posts&quot;.</Trans>
                  }
                  className="col-span-12 @min-[528px]:col-span-4"
                >
                  {({ field, controlProps }) => (
                    <TextControl field={field} type="text" {...controlProps} />
                  )}
                </AppField>

                <AppField
                  form={collectionForm}
                  name={`name.singular.${language}`}
                  label={<Trans>Entry name</Trans>}
                  description={
                    <Trans>
                      In singular, for one Entry, such as &quot;Blog post&quot;.
                    </Trans>
                  }
                  className="col-span-12 @min-[528px]:col-span-4"
                >
                  {({ field, controlProps }) => (
                    <TextControl field={field} type="text" {...controlProps} />
                  )}
                </AppField>

                <AppField
                  form={collectionForm}
                  name="slug.plural"
                  label={
                    isSingleEntry ? (
                      <Trans>Single Entry slug</Trans>
                    ) : (
                      <Trans>Collection slug</Trans>
                    )
                  }
                  notes={unique}
                  description={
                    isSingleEntry ? (
                      <Trans>
                        Names this Single Entry in your code and in API paths.
                      </Trans>
                    ) : (
                      <Trans>
                        Names this Collection in your code and in API paths.
                      </Trans>
                    )
                  }
                  className="col-span-12 @min-[344px]:col-span-6"
                >
                  {({ field, controlProps }) => (
                    <TextControl
                      field={field}
                      type="text"
                      className="font-mono"
                      {...controlProps}
                    />
                  )}
                </AppField>

                <AppField
                  form={collectionForm}
                  name="slug.singular"
                  label={<Trans>Entry slug</Trans>}
                  notes={unique}
                  description={
                    isSingleEntry ? (
                      <Trans>The Single Entry slug in singular.</Trans>
                    ) : (
                      <Trans>The Collection slug in singular.</Trans>
                    )
                  }
                  className="col-span-12 @min-[344px]:col-span-6"
                >
                  {({ field, controlProps }) => (
                    <TextControl
                      field={field}
                      type="text"
                      className="font-mono"
                      {...controlProps}
                    />
                  )}
                </AppField>

                <AppField
                  form={collectionForm}
                  name={`description.${language}`}
                  label={<Trans>Description</Trans>}
                  description={
                    isSingleEntry ? (
                      <Trans>
                        What this Single Entry holds, for your team.
                      </Trans>
                    ) : (
                      <Trans>What this Collection holds, for your team.</Trans>
                    )
                  }
                  className="col-span-12"
                >
                  {({ field, controlProps }) => (
                    <TextareaControl field={field} rows={2} {...controlProps} />
                  )}
                </AppField>

                {/* The choice stands right above the fields it is made from,
                so what names an Entry is read next to the fields that could.
                Its words say what is wrong where the choice no longer holds,
                which is the same thing the line below Save says. */}
                <AppField
                  form={collectionForm}
                  name="entryTitleFieldDefinitionId"
                  label={<Trans>Entry title</Trans>}
                  {...(entryTitleBlockedBy === undefined
                    ? {}
                    : { warning: entryTitleBlockedBy })}
                  description={
                    <Trans>
                      The Value of the chosen field names each Entry.
                    </Trans>
                  }
                  className="col-span-12 @min-[344px]:col-span-6"
                >
                  {({ field, controlProps, disabled, readOnly }) => (
                    <Select
                      items={Object.fromEntries(
                        titleFields.map((fieldDefinition) => [
                          fieldDefinition.id,
                          fieldLabel(fieldDefinition),
                        ])
                      )}
                      // A choice the Collection can no longer hold shows
                      // nothing rather than the id it stored, and the words
                      // below the control say why.
                      value={standsChosen ? field.value : null}
                      onValueChange={(value) => field.onChange(value)}
                      disabled={disabled}
                      // Read-only rather than disabled while the form's own
                      // save runs, so the choice keeps its focus and its look
                      // and takes no other option, see
                      // contributing/renderer/forms.md#a-form-is-read-only-while-it-saves.
                      readOnly={readOnly}
                    >
                      {/* The trigger is the real focusable control, so the
                      control-association props land there rather than on the
                      root, which forwards none of them. */}
                      <SelectTrigger className="w-full" {...controlProps}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {titleFields.map((fieldDefinition) => (
                          <SelectItem
                            key={fieldDefinition.id}
                            value={fieldDefinition.id}
                          >
                            {fieldLabel(fieldDefinition)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </AppField>
              </div>

              <FieldDefinitionsList
                form={collectionForm}
                definitions={definitions}
                owner="collection"
                isSingleEntry={isSingleEntry}
                // A form field's path, which react-hook-form reads.
                // eslint-disable-next-line lingui/no-unlocalized-strings
                ownerNamePath={`name.plural.${language}`}
                name="fieldDefinitions"
              />
            </ScrollArea>
          </main>
        </Pane>
        {hasPane ? (
          <Pane width="list" name={t`the settings of the chosen field`}>
            <FieldDefinitionsPane
              form={collectionForm}
              definitions={definitions}
              owner="collection"
              supportedLanguages={supportedLanguages}
              language={language}
            />
          </Pane>
        ) : null}
      </Panes>
    </AppForm>
  );
}
