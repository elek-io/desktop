import { plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { type ReactElement, type ReactNode } from 'react';
import { type SubmitHandler, type UseFormReturn } from 'react-hook-form';
import { type z } from 'zod';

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
import { type DefinitionsEditorState } from '@renderer/hooks/useDefinitionsEditor';
import { uniqueNote } from '@renderer/lib/fieldRules';
import { cn } from '@renderer/lib/utils';
import { paneDividerVariants } from '@renderer/lib/variants';

import {
  type CreateComponentProps,
  type getCreateComponentSchemaFromLanguages,
  type Project,
  type SupportedLanguage,
} from '@elek-io/core';

/**
 * A Component's settings as the form holds them, which is the input of Core's
 * own create schema. An update carries the Component's id beside the save
 * rather than in a field, so creating one and changing one are the same shape
 * and every name this screen binds is checked against it, see
 * contributing/renderer/forms.md#form-typing.
 */
export type ComponentSettingsValues = z.input<
  ReturnType<typeof getCreateComponentSchemaFromLanguages>
>;

// A Component's settings: one page with its name, its slug and its
// description, then the fields it defines as editors see them, and the pane of
// 296 px beside them. It stands beside the list of Components, which is what
// opens it.
//
// Laid out like a Collection's settings, which ci's rule for Components asks
// of it, and the whole screen stands inside the one form it is saved from, so
// the pane beside the fields edits the same unsaved state the fields do and
// the page has one Save, see
// contributing/renderer/forms.md#a-components-settings.

interface ComponentFormProps {
  componentForm: UseFormReturn<
    ComponentSettingsValues,
    unknown,
    CreateComponentProps
  >;
  project: Project;
  /**
   * The Core schema this form checks against, which its fields read their own
   * rules off, so no limit Core sets is written out here.
   */
  schema: unknown;
  /** The field definitions of this form, with which of them is open. */
  definitions: DefinitionsEditorState;
  /** The page's title, which the question before losing changes names too. */
  title: string;
  /** The screen's one primary button. */
  submit: ReactNode;
  /** The More menu beside it, which a Component that exists carries. */
  more?: ReactNode;
  /** The language every name, label and description is edited in. */
  language: SupportedLanguage;
  onLanguageChange: (language: SupportedLanguage) => void;
  /** How many texts each language is still missing. */
  missingByLanguage: Map<SupportedLanguage, number>;
  /** Why the Component cannot be saved yet, see `AppForm`. */
  blockedBy?: string | undefined;
  onFormSubmit?: SubmitHandler<CreateComponentProps>;
  /** The page's title, which turns the leave guard on, see `AppForm`. */
  unsavedChangesTitle?: string | undefined;
}

export function ComponentForm({
  componentForm,
  project,
  schema,
  definitions,
  title,
  submit,
  more,
  language,
  onLanguageChange,
  missingByLanguage,
  blockedBy,
  onFormSubmit = () => {},
  unsavedChangesTitle,
}: ComponentFormProps): ReactElement {
  const { t } = useLingui();
  const supportedLanguages = project.settings.language.supported;
  // A slug has to be unique within the Project, which Core enforces where it
  // saves rather than in the schema, so the field says it beside what the
  // schema says.
  const unique = [uniqueNote()];
  // Whether the pane beside the fields has anything to show, which is what
  // decides if the screen draws a third pane at all.
  const hasPane =
    definitions.isAddingField ||
    definitions.chosen !== undefined ||
    definitions.chosenGroup !== undefined;

  return (
    <AppForm
      form={componentForm}
      schema={schema}
      onSubmit={onFormSubmit}
      blockedBy={blockedBy}
      unsavedChangesTitle={unsavedChangesTitle}
      // The form stands where a pane would, beside the list of Components, so
      // the rule between the two is drawn here: the panes of these settings
      // are the form's own children, so the first of them draws none.
      // `min-w-0` on both, or the form cannot shrink below what its panes
      // measure and the pane of the chosen field is pushed out of the panel at
      // ci's smallest window. A `fieldset` is `min-inline-size: min-content` by
      // default, so the fieldset needs it as much as the form does.
      className={cn(
        'relative flex min-h-0 min-w-0 flex-1',
        paneDividerVariants()
      )}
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
              <FormActions form={componentForm} blockedBy={blockedBy}>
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
                <AppField
                  form={componentForm}
                  name={`name.${language}`}
                  label={<Trans>Component name</Trans>}
                  description={
                    <Trans>
                      What this group of fields is, in singular, such as
                      &quot;Teaser&quot;.
                    </Trans>
                  }
                  className="col-span-12 @min-[344px]:col-span-6"
                >
                  {({ field, controlProps }) => (
                    <TextControl field={field} type="text" {...controlProps} />
                  )}
                </AppField>

                <AppField
                  form={componentForm}
                  name="slug"
                  label={<Trans>Component slug</Trans>}
                  notes={unique}
                  description={
                    <Trans>Names this Component in your code.</Trans>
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
                  form={componentForm}
                  name={`description.${language}`}
                  label={<Trans>Description</Trans>}
                  description={
                    <Trans>
                      What this Component is used for, for your team.
                    </Trans>
                  }
                  className="col-span-12"
                >
                  {({ field, controlProps }) => (
                    <TextareaControl field={field} rows={2} {...controlProps} />
                  )}
                </AppField>
              </div>

              <FieldDefinitionsList
                form={componentForm}
                definitions={definitions}
                owner="component"
                // A form field's path, which react-hook-form reads.
                // eslint-disable-next-line lingui/no-unlocalized-strings
                ownerNamePath={`name.${language}`}
                name="fieldDefinitions"
              />
            </ScrollArea>
          </main>
        </Pane>
        {hasPane ? (
          <Pane width="list" name={t`the settings of the chosen field`}>
            <FieldDefinitionsPane
              form={componentForm}
              definitions={definitions}
              owner="component"
              supportedLanguages={supportedLanguages}
              language={language}
            />
          </Pane>
        ) : null}
      </Panes>
    </AppForm>
  );
}
