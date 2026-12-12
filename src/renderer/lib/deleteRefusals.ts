import { z } from 'zod';

import {
  componentPathSegmentSchema,
  itemsOf,
  type EntryFieldReference,
} from '@renderer/lib/refusalCauses';

import { type ReferencingEntry } from '@elek-io/core';

// Reading what Core named a refused delete with, which is the Entries that
// still point at what was to be deleted.
//
// Core scans every surviving Entry of the Project before it deletes an Asset,
// an Entry or a Collection, throws `Conflict` when one of them still points at
// the target and puts one record per referring Entry on the cause, its first
// match (see Core's references doc). It names the kind of refusal nowhere else,
// so the reader is strict about the shape Core documents and answers nothing at
// all for another one.
//
// One typed reader, as the readers of a refused synchronization are
// (`lib/syncRefusals.ts`), so nothing branches on a raw `cause`. It holds no
// words and no React, which is what lets it be read without a window: the
// sentence a refused delete shows stands with the dialog that shows it.
//
// See contributing/error-handling.md.

/**
 * One Entry that still points at what the delete would have taken.
 *
 * Typed against Core's own `ReferencingEntry`, so a key renamed there fails the
 * type check here rather than quietly matching nothing, and read in full rather
 * than in the part the dialog shows, because that is what tells this shape from
 * every other one Core attaches. A dangling reference of a refused sync carries
 * its missing target besides, which this strict shape refuses.
 */
const referencingEntrySchema = z.strictObject({
  collectionId: z.string(),
  entryId: z.string(),
  fieldSlug: z.string(),
  via: z.enum(['reference', 'mdast']),
  componentPath: z.array(componentPathSegmentSchema),
} satisfies Record<keyof ReferencingEntry, z.ZodType>);

/**
 * The Entries that still point at what a delete Core refused would have taken,
 * each once, or an empty list where the refusal is about something else.
 *
 * Core sends one record per referring Entry, so a list of them is one row per
 * Entry to open. The field each reference sits in is dropped: Core names the
 * first match of an Entry alone, so an Entry that points at the target from two
 * fields would read as the one field it was found in first, and the editor
 * takes the links out of the Entry itself. The Component a nested reference
 * sits in goes with the field, since it is what carries that field's own label.
 * Two records naming one Entry are deduplicated for the same reason, so the
 * dialog offers one way into each Entry.
 */
export function referencingEntriesOf(error: unknown): EntryFieldReference[] {
  const references: EntryFieldReference[] = [];
  const seen = new Set<string>();

  for (const found of itemsOf(error, referencingEntrySchema)) {
    const key = `${found.collectionId}/${found.entryId}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    references.push({
      collectionId: found.collectionId,
      entryId: found.entryId,
      fieldSlug: null,
      componentId: null,
    });
  }

  return references;
}
