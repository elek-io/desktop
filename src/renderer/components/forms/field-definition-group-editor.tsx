import { Trans } from '@lingui/react/macro';
import { type ReactElement } from 'react';
import { type FieldValues, type UseFormReturn } from 'react-hook-form';

import { DefinitionTexts } from '@renderer/components/forms/field-definition-editor';

import { type SupportedLanguage } from '@elek-io/core';

// The settings of one field group, in the pane beside a Collection's fields:
// its label and its description, in the language on screen.
//
// A group holds no type, no slug and no rules, so its settings are those two
// texts and nothing else, drawn by the part a field's settings draw them with.
// Both are bound into the one form the page is saved from, at the path the
// chosen group sits at.
//
// See contributing/renderer/forms.md#a-collections-settings.

export interface FieldDefinitionGroupEditorProps<
  TFieldValues extends FieldValues,
  TTransformedValues extends FieldValues = TFieldValues,
> {
  form: UseFormReturn<TFieldValues, unknown, TTransformedValues>;
  /** Where the group sits on the form, such as `fieldDefinitions.2`. */
  prefix: string;
  /** The language the switch above the page shows. */
  language: SupportedLanguage;
}

/**
 * One field group's settings, filled with what is stored.
 *
 * Core asks a group for a label in every language of the Project, and for a
 * description either in every language or in none, which is the same rule a
 * field's two texts follow.
 */
export function FieldDefinitionGroupEditor<
  TFieldValues extends FieldValues,
  TTransformedValues extends FieldValues = TFieldValues,
>({
  form,
  prefix,
  language,
}: FieldDefinitionGroupEditorProps<
  TFieldValues,
  TTransformedValues
>): ReactElement {
  return (
    <DefinitionTexts
      form={form}
      prefix={prefix}
      language={language}
      labelHint={
        <Trans>
          Shown above the fields in this group, such as &quot;Address&quot;.
        </Trans>
      }
      descriptionHint={
        <Trans>What this group of fields holds, for your team.</Trans>
      }
    />
  );
}
