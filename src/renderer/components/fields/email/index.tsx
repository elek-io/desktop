import { MailIcon } from 'lucide-react';

import { holdsNothing } from '@renderer/components/fields/empty-values';
import { scalarRules } from '@renderer/components/fields/rules';
import {
  emptyPreview,
  storedText,
  textTitle,
  translatableContent,
} from '@renderer/components/fields/value-contracts';
import { DefaultValueField } from '@renderer/components/forms/definition-controls';
import { baseDefaults } from '@renderer/components/forms/field-definition-defaults';
import { TextControl } from '@renderer/components/ui/field-controls';

import { emailFieldDefinitionSchema } from '@elek-io/core';

import { type FieldTypeModule } from '../module';

/** An email address. */
export const emailField: FieldTypeModule<'email'> = {
  translatable: true,
  acceptsAriaRequired: true,
  Icon: MailIcon,
  group: 'contact',
  rules: scalarRules,
  Control: ({ field, disabled, controlProps }) => (
    <TextControl
      field={field}
      type="email"
      disabled={disabled}
      {...controlProps}
    />
  ),
  defaultContent: (fieldDefinition, supportedLanguages) =>
    translatableContent(fieldDefinition.defaultValue, supportedLanguages),
  previewContent: emptyPreview,
  isEmpty: holdsNothing,
  readsAsWords: true,
  renderValue: storedText,
  titleText: textTitle,
  definitionSchema: () => emailFieldDefinitionSchema,
  newDefinition: ({ id, supportedLanguages }) => ({
    ...baseDefaults(supportedLanguages),
    id,
    valueType: 'string',
    fieldType: 'email',
    defaultValue: null,
  }),
  DefinitionEditor: ({ form, path }) => (
    <DefaultValueField form={form} name={path('defaultValue')}>
      {({ field, controlProps }) => (
        <TextControl field={field} type="email" {...controlProps} />
      )}
    </DefaultValueField>
  ),
};
