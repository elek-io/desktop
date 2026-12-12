import { parseIpcError } from '@root/src/shared/ipcError';
import { z } from 'zod';

import { type ReferenceComponentPathSegment } from '@elek-io/core';

// What every reader of a refusal Core named shares: how the items on a cause
// are read, and the one reference shape two of those readers answer with.
//
// Core attaches the items of a refusal to the `cause` of its `Conflict` and
// names the kind of refusal nowhere else, so each reader is strict about the
// shape Core documents and answers nothing at all for another one. The readers
// themselves are `lib/syncRefusals.ts`, for a refused synchronization, and
// `lib/deleteRefusals.ts`, for a refused delete.
//
// It holds no words and no React, which is what lets a reader be read without a
// window. See contributing/error-handling.md.

/**
 * Every element of the cause, parsed against one shape, or an empty list.
 *
 * Strict, so an array of another kind's items answers nothing at all rather
 * than the elements that happen to fit: a refusal carries one kind, and a kind
 * no reader matches is answered by the sentence that holds whatever stopped the
 * call.
 */
export function itemsOf<T extends z.ZodType>(
  error: unknown,
  schema: T
): z.infer<T>[] {
  const { cause } = parseIpcError(error);
  const parsed = z.array(schema).min(1).safeParse(cause);

  return parsed.success ? parsed.data : [];
}

/**
 * One hop from an Entry's own field down into a Component item, which a
 * reference nested inside a dynamic field carries one of per level.
 */
export const componentPathSegmentSchema = z.strictObject({
  fieldSlug: z.string(),
  itemId: z.string(),
  componentId: z.string(),
} satisfies Record<keyof ReferenceComponentPathSegment, z.ZodType>);

/**
 * One Entry a refusal names, by the field the reference sits in.
 *
 * Deliberately narrower than the records Core attaches, which also carry which
 * carrier held the id and every hop of the chain down to the field. A list of
 * these names the Entry to open and, where it names the field as well, the
 * field inside it, so it reads those and the one hop that says where the field
 * is defined.
 */
export interface EntryFieldReference {
  collectionId: string;
  entryId: string;
  /**
   * The field the reference sits in, or `null` where the list names the Entry
   * alone, as a refused delete does.
   */
  fieldSlug: string | null;
  /**
   * The Component whose own field definitions hold the field, or `null` where
   * the field is one of the Collection's own.
   */
  componentId: string | null;
}
