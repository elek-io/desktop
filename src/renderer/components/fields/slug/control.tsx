import { Trans } from '@lingui/react/macro';
import { RefreshCwIcon } from 'lucide-react';
import * as React from 'react';
import {
  useFormContext,
  useFormState,
  useWatch,
  type ControllerRenderProps,
  type FieldPath,
  type FieldValues,
} from 'react-hook-form';

import { Button } from '@renderer/components/ui/button';
import {
  TextControl,
  type FieldControlProps,
} from '@renderer/components/ui/field-controls';
import {
  InputGroup,
  InputGroupAddon,
} from '@renderer/components/ui/input-group';
import { useFieldDefinitions } from '@renderer/hooks/useFieldDefinitions';
import { cn } from '@renderer/lib/utils';

import { slug, type SlugFieldDefinition } from '@elek-io/core';

export interface FormSlugFieldProps<
  TFieldValues extends FieldValues,
  TName extends FieldPath<TFieldValues> = FieldPath<TFieldValues>,
> extends FieldControlProps {
  field: ControllerRenderProps<TFieldValues, TName>;
  fieldDefinition: SlugFieldDefinition;
  disabled: boolean;
}

/**
 * Input for slug Values. It follows the definition's source fields of the same
 * language live while the editor is typing in one of them and the value is
 * untouched (empty or still equal to the last value derived here for this
 * language). Typing in a source field is the only thing that fills it: a
 * stored slug is never rewritten and an empty one stays empty, since keeping
 * permalinks stable is the editor's responsibility. So a language switch,
 * which rebinds this control to another language's path, fills nothing.
 * Manual input is made canonical on blur and a button re-derives from the
 * sources on demand.
 */
export function SlugControl<TFieldValues extends FieldValues>({
  field,
  fieldDefinition,
  disabled,
  className,
  ...controlProps
}: FormSlugFieldProps<TFieldValues>): React.ReactElement {
  const fieldDefinitions = useFieldDefinitions();
  const { control, getFieldState } = useFormContext<TFieldValues>();
  // What this control derived last, per bound path, so each language keeps the
  // memory of its own slug rather than reading another language's.
  const lastDerivedRef = React.useRef<Record<string, string | null>>({});

  const slugOptions = {
    separator: fieldDefinition.separator,
    lowercase: fieldDefinition.lowercase,
    decamelize: fieldDefinition.decamelize,
  };

  // Entry forms bind Values as values.<slug>.content.<language>
  const language = field.name.split('.').at(-1) ?? '';

  // Resolve the source ids to sibling Value paths of the same language.
  // Outside an Entry form (no context) there is nothing to derive from.
  const sourcePaths = React.useMemo(
    () =>
      fieldDefinitions === null
        ? []
        : // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- react-hook-form cannot reduce a field's path on a form typed over its caller's values.
          (fieldDefinition.ofFieldDefinitions.flatMap((id) => {
            const source = fieldDefinitions.find(
              (definition) => definition.id === id
            );
            return source === undefined
              ? []
              : // A form field's path, which react-hook-form reads.
                // eslint-disable-next-line lingui/no-unlocalized-strings
                [`values.${source.slug}.content.${language}`];
          }) as FieldPath<TFieldValues>[]),
    [fieldDefinitions, fieldDefinition.ofFieldDefinitions, language]
  );

  // Whether the editor has typed in a source field of the language on screen,
  // which is the one thing that fills a slug. A language switch hands this
  // control another language's paths, whose sources nobody typed in, so it
  // leaves the slug it brings on screen as it is stored.
  const sourcesFormState = useFormState({ control, name: sourcePaths });
  const sourcesAreEdited = sourcePaths.some(
    (path) => getFieldState(path, sourcesFormState).isDirty
  );

  const sourceValues = useWatch({ control, name: sourcePaths });
  const derived = slug(
    sourceValues
      .map((value) => (typeof value === 'string' ? value : ''))
      .filter((value) => value !== '')
      .join(' '),
    slugOptions
  );
  const derivedOrNull = derived === '' ? null : derived;

  React.useEffect(() => {
    // A read-only field must not be rewritten when its sources change either,
    // otherwise isDisabled only locks the input and not the value behind it.
    if (sourcesAreEdited === false || disabled) {
      return;
    }
    const current: unknown = field.value;
    const isUntouched =
      current === null ||
      current === undefined ||
      current === '' ||
      current === lastDerivedRef.current[field.name];
    if (isUntouched && current !== derivedOrNull) {
      lastDerivedRef.current[field.name] = derivedOrNull;
      field.onChange(derivedOrNull);
    }
  }, [field, derivedOrNull, sourcesAreEdited, disabled]);

  return (
    <InputGroup>
      <TextControl
        field={field}
        data-slot="input-group-control"
        disabled={disabled}
        className={cn(
          'flex-1 rounded-none border-0 bg-transparent font-mono shadow-none focus-visible:ring-0 dark:bg-transparent',
          className
        )}
        {...controlProps}
        onBlur={() => {
          field.onBlur();
          // Core only accepts canonical slugs for this field's configuration
          if (typeof field.value === 'string' && field.value !== '') {
            const canonical = slug(field.value, slugOptions);
            if (canonical !== field.value) {
              field.onChange(canonical === '' ? null : canonical);
            }
          }
        }}
        type="text"
      />
      {sourcePaths.length > 0 ? (
        <InputGroupAddon align="inline-end">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            // A button is no input, so it takes no press while the form's own
            // save runs, see
            // contributing/renderer/forms.md#a-form-is-read-only-while-it-saves.
            disabled={disabled || controlProps.readOnly === true}
            Icon={RefreshCwIcon}
            onClick={() => {
              lastDerivedRef.current[field.name] = derivedOrNull;
              field.onChange(derivedOrNull);
            }}
          >
            <span className="sr-only">
              <Trans>Generate from the source Fields</Trans>
            </span>
          </Button>
        </InputGroupAddon>
      ) : null}
    </InputGroup>
  );
}
