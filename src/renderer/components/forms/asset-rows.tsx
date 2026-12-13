import { type ReactElement, type ReactNode } from 'react';
import { useFormState, type UseFormReturn } from 'react-hook-form';

import { AssetFields } from '@renderer/components/forms/asset-form';
import { FieldError } from '@renderer/components/ui/field';
import {
  rowPath,
  type AddAssets,
  type AddAssetsValues,
} from '@renderer/hooks/useAddAssets';
import { useErrorTarget } from '@renderer/hooks/useAppFormContext';
import { useSlugFollowingName } from '@renderer/hooks/useSlugFollowingName';
import { assetNameFromFilePath } from '@renderer/lib/assetFile';

import { slug } from '@elek-io/core';

// The rows of Add Asset: one per picked file, each a ruled group headed by its
// file's name, with the name, the slug and the description Core requires.
//
// One component for both places that add Assets, so a file reads here the way
// it reads there: the pane on the Assets screen and the Asset picker's own
// dialog. What the rows are bound to is in hooks/useAddAssets.ts.
//
// See contributing/renderer/forms.md#adding-several-assets-at-once.

/**
 * What Core refused this row with, where no field of it is wrong: the file
 * left the disk, the Project sits off the branch Core writes to, or Core knows
 * the file's type not at all.
 *
 * It stands below the file's own name, which is what the line above the button
 * points at, see `useAddAssets`. A slug another Asset holds is the one refusal
 * a field is wrong about, and that one stands below its own Slug.
 */
function AssetRowRefusal({
  form,
  at,
}: {
  form: UseFormReturn<AddAssetsValues>;
  at: number;
}): ReactNode {
  const path = rowPath(at, 'filePath');
  // Claimed, so AppForm's backstop never reports an error this line shows.
  useErrorTarget(path);
  // Subscribed to this path alone, so a refusal on another row re-renders that
  // row rather than all of them.
  const formState = useFormState({ control: form.control, name: path });
  const { error } = form.getFieldState(path, formState);

  if (error?.message === undefined) {
    return null;
  }

  return (
    <FieldError>
      {/* The words sit in a paragraph inside the alert, as every refusal of a
      field does, so the color is measured on the same slot. */}
      <p data-slot="form-message">{error.message}</p>
    </FieldError>
  );
}

/** One picked file: the file's own name, and the three things Core asks for. */
function AssetRowFields({
  form,
  at,
  filePath,
}: {
  form: UseFormReturn<AddAssetsValues>;
  /** Where this row stands on the form, which is what its fields are bound at. */
  at: number;
  /** The file this row is about, which nothing on the form changes. */
  filePath: string;
}): ReactElement {
  const fileName = filePath.split(/[/\\]/).pop() ?? '';
  // The slug follows the name while nobody has written one, and stops for good
  // once somebody writes their own, as a field definition's slug follows its
  // label. The row opened with the suggestion, which is what it follows from.
  useSlugFollowingName({
    form,
    namePath: rowPath(at, 'name'),
    slugPath: rowPath(at, 'slug'),
    slugSoFar: slug(assetNameFromFilePath(filePath)),
  });

  return (
    <div
      data-slot="asset-row"
      role="group"
      aria-label={fileName}
      // Ruled off the row before it, as ci draws a group of fields that
      // belongs to one thing.
      className="grid gap-3 border-t pt-4 first:border-t-0 first:pt-0"
    >
      <p className="truncate text-label">{fileName}</p>
      <AssetRowRefusal form={form} at={at} />
      <AssetFields
        assetForm={form}
        nameField={rowPath(at, 'name')}
        slugField={rowPath(at, 'slug')}
        descriptionField={rowPath(at, 'description')}
        className="gap-3"
      />
    </div>
  );
}

/**
 * The picked files as the rows that add them, in the order they were picked.
 *
 * Nothing removes a row but the add itself, so the focus is answered by the
 * refusal rather than by `useListFocus`: the first Slug Core refused takes it,
 * see `useAddAssets`.
 */
export function AssetRows({
  addAssets,
}: {
  addAssets: AddAssets;
}): ReactElement {
  return (
    <div className="grid gap-4">
      {addAssets.fields.map((field, at) => (
        <AssetRowFields
          key={field.id}
          form={addAssets.form}
          at={at}
          filePath={field.filePath}
        />
      ))}
    </div>
  );
}
