import { useEffect, useRef } from 'react';
import {
  useWatch,
  type FieldPath,
  type FieldValues,
  type UseFormReturn,
} from 'react-hook-form';

import { slug } from '@elek-io/core';

// The one answer for a slug nobody has to type: it follows the name it is made
// from while the field still holds what that name put there, and stops for
// good once somebody writes their own.
//
// A field definition's slug follows its label and an Asset's follows its Name,
// and both come through here, so the two cannot drift apart. Core never
// derives a slug itself, so the suggestion is Desktop's to make, through
// Core's own `slug()`.
//
// See contributing/renderer/forms.md#a-slug-that-follows-a-name.

/**
 * Keeps a slug field following the name field it is made from.
 *
 * It writes nothing once the slug holds something the name did not write, so a
 * slug somebody typed is never taken away from them, and nor is a stored one.
 */
export function useSlugFollowingName<
  TFieldValues extends FieldValues,
  TTransformedValues extends FieldValues = TFieldValues,
>({
  form,
  namePath,
  slugPath,
  slugSoFar,
}: {
  form: UseFormReturn<TFieldValues, unknown, TTransformedValues>;
  /**
   * Where the text the slug is made from sits on the form, such as
   * `label.en` or `rows.0.name`.
   */
  namePath: FieldPath<TFieldValues>;
  /** Where the slug sits on the form. */
  slugPath: FieldPath<TFieldValues>;
  /**
   * The slug the name has written so far, which is what the field holds while
   * it still follows: an empty string for an object that has no slug yet, the
   * suggestion a row was opened with, or `null` for one that came with a slug
   * of its own, which the name never overwrites.
   */
  slugSoFar: string | null;
}): void {
  const nameText = useWatch({ control: form.control, name: namePath }) as
    string | null | undefined;
  const suggested = slug(nameText ?? '');
  const written = useRef<string | null>(slugSoFar);

  useEffect(() => {
    if (form.getValues(slugPath) === written.current) {
      written.current = suggested;
      // This form's own value, which react-hook-form cannot reduce from a path
      // on an unresolved generic form, so it is handed over as it is.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- This form's own value, which react-hook-form cannot reduce from a path on an unresolved generic form.
      form.setValue(slugPath, suggested as never, { shouldDirty: true });
    }
  }, [form, slugPath, suggested]);
}
