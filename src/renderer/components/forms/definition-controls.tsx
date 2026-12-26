import { Trans, useLingui } from '@lingui/react/macro';
import { PlusIcon, XIcon } from 'lucide-react';
import { useId, type ReactElement, type ReactNode } from 'react';
import {
  type FieldPath,
  type FieldValues,
  type UseFormReturn,
} from 'react-hook-form';

import { contentInLanguage } from '@renderer/components/fields/value-contracts';
import { AppField, type AppFieldProps } from '@renderer/components/ui/app-form';
import { Button } from '@renderer/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuTrigger,
} from '@renderer/components/ui/dropdown-menu';
import { FieldDescription } from '@renderer/components/ui/field';
import { TextControl } from '@renderer/components/ui/field-controls';
import { useListFocus } from '@renderer/hooks/useListFocus';
import { languageName } from '@renderer/lib/utils';

import { supportedLanguageSchema, type SupportedLanguage } from '@elek-io/core';

// The controls more than one field type's settings are built from: the Default
// Value every type offers, a pair of bounds, and a list a type takes as rows
// with Add and Remove.
//
// They hold nothing about a single field type, so a type's folder stays the one
// place that knows about that type. They import no registry either, so a
// folder can build on them, see contributing/renderer/dynamic-form-field-generation.md.

/**
 * The same per-language Default Value with one language written into it, or
 * `null` where no language holds one any more.
 *
 * Core takes such a Default Value as a record that names at least one language,
 * and `null` for no default at all, so a language somebody cleared again is
 * dropped from the record rather than kept as an empty text, and the record
 * goes back to `null` once the last language goes. A text of spaces alone is no
 * default either, because Core trims one before it reads it. See Core's
 * docs/fields.md#default-values-per-language.
 *
 * A key that is no language of Core's own list is dropped, so what the control
 * writes back is a record Core reads.
 */
function defaultValueWith(
  held: unknown,
  language: SupportedLanguage,
  written: unknown
): Partial<Record<SupportedLanguage, string>> | null {
  const kept: Partial<Record<SupportedLanguage, string>> = {};

  if (held !== null && typeof held === 'object') {
    for (const [key, text] of Object.entries(held)) {
      const candidate = supportedLanguageSchema.safeParse(key);

      if (candidate.success && typeof text === 'string' && text.trim() !== '') {
        kept[candidate.data] = text;
      }
    }
  }

  if (typeof written === 'string' && written.trim() !== '') {
    kept[language] = written;
  } else {
    delete kept[language];
  }

  return Object.keys(kept).length === 0 ? null : kept;
}

/**
 * The Default Value of a field type, which every new Entry starts with.
 *
 * One field for the twelve types that offer one, so each of their folders
 * passes the control the Default Value is filled in with and nothing else. A
 * type whose Default Value needs more said about it passes its own
 * `description` beside it, as the datetime field does, and one whose control
 * stands beside its label rather than below it passes `orientation`, as the
 * toggle field does.
 *
 * A type that holds one default per language passes `language`, the one the
 * switch above the settings shows: its control then reads and writes that
 * language of the record, and the line below it names the language, so nobody
 * reads a default as the one every language starts with. The field itself stays
 * bound to the whole Default Value, because Core refuses one of these fields
 * for the Default Value as a whole as well as for one language of it, and both
 * belong below this field rather than away from it.
 */
export function DefaultValueField<
  TFieldValues extends FieldValues,
  TName extends FieldPath<TFieldValues>,
  TTransformedValues extends FieldValues = TFieldValues,
>({
  form,
  name,
  language,
  description,
  orientation,
  children,
}: {
  form: UseFormReturn<TFieldValues, unknown, TTransformedValues>;
  /** Where the Default Value sits on the form, such as `fieldDefinitions.2.defaultValue`. */
  name: TName;
  /**
   * The language the switch above the settings shows, for a type that holds one
   * default per language. Left out by every type that holds one default for
   * every language.
   */
  language?: SupportedLanguage;
  description?: ReactNode;
  orientation?: 'horizontal';
  children: AppFieldProps<TFieldValues, TName, TTransformedValues>['children'];
}): ReactElement {
  const shown = language === undefined ? null : languageName(language);

  return (
    <AppField
      form={form}
      name={name}
      label={<Trans>Default Value</Trans>}
      {...(orientation === undefined ? {} : { orientation })}
      description={
        description ??
        (shown === null ? (
          <Trans>Every new Entry starts with it, in every language.</Trans>
        ) : (
          <Trans>In {shown}, every new Entry starts with it.</Trans>
        ))
      }
    >
      {language === undefined
        ? children
        : (props): ReactNode =>
            children({
              ...props,
              field: {
                ...props.field,
                // The text of the language on screen, typed against the record
                // it is read out of. react-hook-form cannot reduce the value
                // type of a path on an unresolved generic form, so it is handed
                // over as it is, as `field-definition-editor.tsx` hands one
                // back. What the control writes goes back as the whole record,
                // which is the shape Core stores.
                value: (contentInLanguage(props.field.value, language) ??
                  null) as never,
                onChange: (written: unknown) =>
                  props.field.onChange(
                    defaultValueWith(props.field.value, language, written)
                  ),
              },
            })}
    </AppField>
  );
}

/**
 * Two bounds side by side under one sentence, as ci draws a type's Minimum and
 * Maximum.
 *
 * The sentence stands once, below both, and each control names it, so what a
 * screen reader reads with either of them is what somebody reads under them.
 */
export function DefinitionBounds<
  TFieldValues extends FieldValues,
  TTransformedValues extends FieldValues = TFieldValues,
>({
  form,
  minName,
  maxName,
  description,
}: {
  form: UseFormReturn<TFieldValues, unknown, TTransformedValues>;
  minName: FieldPath<TFieldValues>;
  maxName: FieldPath<TFieldValues>;
  description: ReactNode;
}): ReactElement {
  const descriptionId = useId();

  return (
    <div className="flex flex-col gap-1.5">
      <div className="grid grid-cols-2 gap-4">
        <AppField
          form={form}
          name={minName}
          label={<Trans>Minimum</Trans>}
          describedBy={descriptionId}
        >
          {({ field, controlProps }) => (
            <TextControl field={field} type="number" {...controlProps} />
          )}
        </AppField>
        <AppField
          form={form}
          name={maxName}
          label={<Trans>Maximum</Trans>}
          describedBy={descriptionId}
        >
          {({ field, controlProps }) => (
            <TextControl field={field} type="number" {...controlProps} />
          )}
        </AppField>
      </div>
      <FieldDescription id={descriptionId}>{description}</FieldDescription>
    </div>
  );
}

/** One thing a list holds or can be given, by the key it is stored under. */
export interface DefinitionChoice {
  /** What is stored, such as a Collection's id or a feature's key. */
  key: string;
  /** What it reads as, which is what the row and the menu entry say. */
  title: string;
}

export interface DefinitionChoiceRowsProps<
  TFieldValues extends FieldValues,
  TTransformedValues extends FieldValues = TFieldValues,
> {
  form: UseFormReturn<TFieldValues, unknown, TTransformedValues>;
  /** The path the list sits at, so a refusal of it lands on this field. */
  name: FieldPath<TFieldValues>;
  /**
   * What the list is called, as text, because each row's Remove says what it
   * removes the row from and the list names itself to a screen reader with it.
   */
  label: string;
  description: ReactNode;
  /** What the list holds now, in the order it is stored. */
  chosen: DefinitionChoice[];
  /** What Add offers, which is everything not chosen yet. */
  offered: DefinitionChoice[];
  /** What Add says, such as "Add Collection". */
  addLabel: string;
  /** What stands in place of the rows while the list is empty. */
  emptyNote: ReactNode;
  /** What stands in place of Add once there is nothing left to add. */
  nothingToAddNote?: ReactNode;
  onAdd: (key: string) => void;
  onRemove: (key: string) => void;
}

/**
 * A list a field type takes, as rows with Add and Remove, which is how ci draws
 * every one of them: a select's options, the Collections an Entry field
 * allows, the Components a dynamic field allows, the blocks a markdown field
 * allows and the fields a slug is made from.
 *
 * Add offers what is not in the list yet rather than toggling a row that is
 * already there, so the rows are what the field holds and nothing else.
 *
 * A row is one line with its own Remove, so that Remove is what stands for the
 * row the focus goes to once a row is removed. How many rows a removal takes is
 * the consumer's own: a markdown field's blocks takes Task lists out with
 * Lists, and the focus still lands on a row the list holds, because the place
 * is taken once the list has been drawn again, see `useListFocus`.
 */
export function DefinitionChoiceRows<
  TFieldValues extends FieldValues,
  TTransformedValues extends FieldValues = TFieldValues,
>({
  form,
  name,
  label,
  description,
  chosen,
  offered,
  addLabel,
  emptyNote,
  nothingToAddNote,
  onAdd,
  onRemove,
}: DefinitionChoiceRowsProps<TFieldValues, TTransformedValues>): ReactElement {
  const { t } = useLingui();
  const focus = useListFocus();

  return (
    <AppField form={form} name={name} label={label} description={description}>
      {({ controlProps, disabled, readOnly }) => (
        <div
          className="flex flex-col gap-2"
          {...controlProps}
          ref={focus.listRef}
          // The rows and the control that adds one are several controls rather
          // than one, so this is a group named by the field's own label, and
          // it is focusable only to be focused: it is where the focus lands
          // once the last row was removed and nothing else can take it.
          role="group"
          aria-label={label}
          tabIndex={-1}
        >
          {chosen.length === 0 ? (
            <p className="text-small text-muted-foreground">{emptyNote}</p>
          ) : (
            <ul className="flex flex-col divide-y rounded-md border">
              {chosen.map(({ key, title }, index) => (
                <li
                  key={key}
                  className="flex items-center gap-2 py-1 pr-1 pl-2.5"
                >
                  <span className="min-w-0 flex-1 truncate">{title}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    Icon={XIcon}
                    ref={focus.rowRef}
                    disabled={disabled || readOnly}
                    onClick={() => {
                      onRemove(key);
                      focus.afterRemoval(index);
                    }}
                  >
                    {/* The name says what goes and what it goes from, since a
                    row of icons says nothing on its own. */}
                    <span className="sr-only">
                      {t`Remove ${title} from ${label}`}
                    </span>
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {offered.length === 0 ? (
            nothingToAddNote === undefined ? null : (
              <p className="text-small text-muted-foreground">
                {nothingToAddNote}
              </p>
            )
          ) : (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    Icon={PlusIcon}
                    ref={focus.addRef}
                    disabled={disabled || readOnly}
                    className="w-fit"
                  />
                }
              >
                {addLabel}
              </DropdownMenuTrigger>
              <DropdownMenuPortal>
                <DropdownMenuContent align="start">
                  {offered.map((choice) => (
                    <DropdownMenuItem
                      key={choice.key}
                      onClick={() => onAdd(choice.key)}
                    >
                      {choice.title}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenuPortal>
            </DropdownMenu>
          )}
        </div>
      )}
    </AppField>
  );
}
