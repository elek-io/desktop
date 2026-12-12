import { Trans } from '@lingui/react/macro';
import { type ReactNode } from 'react';
import {
  type FieldPath,
  type FieldValues,
  type SubmitHandler,
  type UseFormReturn,
} from 'react-hook-form';

import { AppField, AppForm } from '@renderer/components/ui/app-form';
import {
  TextControl,
  TextareaControl,
} from '@renderer/components/ui/field-controls';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupText,
} from '@renderer/components/ui/input-group';
import { uniqueNote } from '@renderer/lib/fieldRules';
import { rawTextFromInput } from '@renderer/lib/fieldValues';
import { cn } from '@renderer/lib/utils';

interface AssetFieldsProps<TFieldValues extends FieldValues> {
  assetForm: UseFormReturn<TFieldValues>;
  /** The path holding the Asset's name on the form that is passed in. */
  nameField: NoInfer<FieldPath<TFieldValues>>;
  /** The path holding the Asset's slug on the form that is passed in. */
  slugField: NoInfer<FieldPath<TFieldValues>>;
  /** The path holding the Asset's description on the form that is passed in. */
  descriptionField: NoInfer<FieldPath<TFieldValues>>;
  /**
   * The extension Core stored for this Asset's file, which stands muted at the
   * end of the slug, as ci draws it, because that is what names the file where
   * a site serves it. An Asset that does not exist yet has none, since Core
   * derives it from the file on the create.
   */
  extension?: string;
  /** Classes for the column the fields stand in, which carries their spacing. */
  className?: string;
  /** What stands below the fields, inside the same column, such as its Save. */
  children?: ReactNode;
}

/**
 * The name, the slug and the description Core asks of every Asset, as one
 * column.
 *
 * Name and Slug share a line where each of them gets the 160 px ci asks of a
 * field beside another, and stack below that, which is what the 296 px pane
 * leaves them. It is measured against the column rather than the window, as
 * every field side by side is.
 *
 * On that line the two are laid out in the rows of their column, so Name's
 * control and Slug's sit on one line however many lines their rules take: at
 * 197 px in the picker's dialog "Required, up to 128 characters, unique" wraps
 * where Name's rules still fit, and no dialog of ci's 448 px can give the pair
 * the width that line needs in every language.
 */
export function AssetFields<TFieldValues extends FieldValues>({
  assetForm,
  nameField,
  slugField,
  descriptionField,
  extension,
  className,
  children,
}: AssetFieldsProps<TFieldValues>): React.JSX.Element {
  return (
    <div className={cn('@container flex flex-col gap-4', className)}>
      {/* 332 px is ci's 160 px per field plus the 12 px between them, so the
      two share a line exactly where each of them gets that 160 px. The four
      rows are the parts of the taller of the two fields, which both of them
      stand in through `grid-rows-subgrid`, so the label, the control and what
      is below it line up across the pair. */}
      <div className="grid grid-cols-1 gap-3 @min-[332px]:grid-cols-2 @min-[332px]:grid-rows-[auto_auto_auto_auto]">
        <AppField
          form={assetForm}
          name={nameField}
          label={<Trans>Name</Trans>}
          className="grid @min-[332px]:row-span-4 @min-[332px]:grid-rows-subgrid"
        >
          {({ field, controlProps }) => (
            <TextControl field={field} type="text" {...controlProps} />
          )}
        </AppField>

        <AppField
          form={assetForm}
          name={slugField}
          label={<Trans>Slug</Trans>}
          className="grid @min-[332px]:row-span-4 @min-[332px]:grid-rows-subgrid"
          // Core keeps a slug unique within the Project where it writes rather
          // than in its schema, so the field says it itself.
          notes={[uniqueNote()]}
          description={
            <Trans>The file&apos;s address on your site follows it.</Trans>
          }
        >
          {({ field, controlProps }) =>
            extension === undefined ? (
              <TextControl
                field={field}
                type="text"
                transform={rawTextFromInput}
                className="font-mono"
                {...controlProps}
              />
            ) : (
              <InputGroup>
                <TextControl
                  field={field}
                  type="text"
                  transform={rawTextFromInput}
                  data-slot="input-group-control"
                  className="flex-1 rounded-none border-0 bg-transparent font-mono shadow-none focus-visible:ring-0 dark:bg-transparent"
                  {...controlProps}
                />
                {/* The file's extension is Core's rather than anybody's to
                type, so it stands at the end of the field instead of in it. */}
                <InputGroupAddon align="inline-end">
                  <InputGroupText>{`.${extension}`}</InputGroupText>
                </InputGroupAddon>
              </InputGroup>
            )
          }
        </AppField>
      </div>

      <AppField
        form={assetForm}
        name={descriptionField}
        label={<Trans>Description</Trans>}
      >
        {({ field, controlProps }) => (
          <TextareaControl field={field} {...controlProps} />
        )}
      </AppField>

      {children}
    </div>
  );
}

interface AssetFormProps<
  TFieldValues extends FieldValues,
> extends AssetFieldsProps<TFieldValues> {
  onFormSubmit: SubmitHandler<TFieldValues>;
  /** The Core schema the caller's form checks against, which its fields read their rules off. */
  schema: unknown;
  /**
   * Why the form cannot be saved yet, which blocks the submit however it
   * arrives. The caller passes the same reason to the `FormActions` that holds
   * its Save, see contributing/renderer/forms.md#saves-block.
   */
  blockedBy?: string | undefined;
  /**
   * The title the question before leaving names, where this form stands on a
   * page or a pane of its own rather than in a dialog.
   */
  unsavedChangesTitle?: string | undefined;
  /**
   * Associates the form with a submit button rendered outside it (in the
   * dialog's `DialogFooter`). The footer button carries `type="submit"` and the
   * same `form={id}`, so it submits this form natively from outside its subtree.
   */
  id?: string;
}

/**
 * One Asset's own form: the three fields Core asks for and whatever the caller
 * puts below them.
 *
 * It is the pane of a stored Asset. Adding Assets asks for the same three per
 * picked file, in one form of its own, see
 * [`asset-rows.tsx`](./asset-rows.tsx).
 *
 * Generic over the form values, since the create (`filePath`) and update
 * (`id`/`newFilePath`) shapes diverge and cannot be one union prop. The paths
 * it edits come in from the caller, where the form type is concrete, so a path
 * the form does not hold is a compile error at the call site rather than an
 * assertion here. See contributing/renderer/forms.md#form-typing.
 */
export function AssetForm<TFieldValues extends FieldValues>({
  onFormSubmit,
  schema,
  blockedBy,
  unsavedChangesTitle,
  id,
  ...fields
}: AssetFormProps<TFieldValues>): React.JSX.Element {
  return (
    <AppForm
      form={fields.assetForm}
      onSubmit={onFormSubmit}
      schema={schema}
      id={id}
      blockedBy={blockedBy}
      unsavedChangesTitle={unsavedChangesTitle}
    >
      <AssetFields {...fields} />
    </AppForm>
  );
}
