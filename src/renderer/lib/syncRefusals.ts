import { parseIpcError } from '@root/src/shared/ipcError';
import { z } from 'zod';

import {
  objectTypeSchema,
  type DanglingReference,
  type ObjectType,
  type ReferenceComponentPathSegment,
  type UnreadableObject,
} from '@elek-io/core';

// Reading what Core named a refused synchronization with, one typed reader per
// kind of refusal its scan of the integrated tree raises.
//
// Core checks that tree for what each write keeps out on its own but two
// merged writes can bring in, throws `Conflict` on the first kind it finds and
// puts that kind's items on the cause, one shape per kind (see Core's
// git-and-sync doc). It names the kind nowhere else, so every reader is strict
// about the shape Core documents: a Single Entry's `{ collectionId, entryIds }`
// is otherwise a unique Value's item with the rest of its keys left off.
//
// One typed reader per shape, as the readers of an Entry's refusals are
// (`lib/entryRefusals.ts`), so nothing branches on a raw `cause`. It holds no
// words and no React, which is what lets it be read without a window: the
// sentence each kind shows is in `lib/sync.ts`.
//
// See contributing/error-handling.md.

/**
 * The kinds of object two of Core's shapes name, which are the ones a write
 * keeps unique and the ones a field definition points at.
 *
 * Written out rather than taken from Core's whole list, because a shape that
 * named another kind would be a shape this reader does not know.
 */
const keptUniqueSchema = z.enum([
  'collection',
  'component',
  'asset',
  'destination',
]);
const definingObjectSchema = z.enum(['collection', 'component']);

/**
 * One file of the integrated tree Core could not read.
 *
 * Narrower than what Core attaches, which also carries the object's id, the
 * `CoreError` type reading it raised and that error's own message. The message
 * can hold a Value a schema rejected, so it is for whoever repairs the file and
 * never for a screen, and the id names an object nothing can read and so
 * nothing can name. The dialog says which kinds of file they are and whom to
 * ask, which is what the kind alone is for.
 *
 * The keys are typed against Core's own `UnreadableObject`, so one renamed
 * there fails the type check here rather than quietly matching nothing.
 */
const unreadableObjectSchema = z.strictObject({
  objectType: objectTypeSchema,
  id: z.string(),
  type: z.string(),
  message: z.string(),
  // Core names what it refused for beside the type wherever it has a value for
  // it, which reading a file it cannot parse usually has none.
  reason: z.string().optional(),
  // The Collection of an Entry and the version of a Contract copy, which Core
  // adds to those two kinds and to no other.
  collectionId: z.string().optional(),
  version: z.string().optional(),
} satisfies Record<keyof UnreadableObject, z.ZodType> &
  Record<string, z.ZodType>);

/**
 * One hop from an Entry's own field down into a Component item, which a
 * reference nested inside a dynamic field carries one of per level.
 */
const componentPathSegmentSchema = z.strictObject({
  fieldSlug: z.string(),
  itemId: z.string(),
  componentId: z.string(),
} satisfies Record<keyof ReferenceComponentPathSegment, z.ZodType>);

/**
 * One reference of the integrated tree whose target is gone.
 *
 * Typed against Core's own `DanglingReference` the same way, and read in full
 * rather than in the part the dialog shows, because that is what tells this
 * shape from every other one Core attaches.
 */
const danglingReferenceSchema = z.strictObject({
  collectionId: z.string(),
  entryId: z.string(),
  fieldSlug: z.string(),
  via: z.enum(['reference', 'mdast']),
  componentPath: z.array(componentPathSegmentSchema),
  targetKind: z.enum(['asset', 'entry', 'collection']),
  targetId: z.string(),
  targetCollectionId: z.string().nullable(),
} satisfies Record<keyof DanglingReference, z.ZodType>);

/**
 * One row of a website's Mapping that the Contract at the version it uses does
 * not hold.
 *
 * Core names the website, the version and the Collection or field of the
 * Contract the row is keyed by. Only the website can be named on screen, since
 * the Contract is the theme's rather than the Project's, so the reader keeps
 * that one id.
 */
const mappingRowSchema = z.strictObject({
  destinationId: z.string(),
  version: z.string(),
  contractCollectionId: z.string(),
  contractFieldDefinitionId: z.string().optional(),
});

/** One Collection that holds one Entry only, with the Entries it ended up with. */
const crowdedSingleEntrySchema = z.strictObject({
  collectionId: z.string(),
  entryIds: z.array(z.string()),
});

/** One Value several Entries of one Collection hold in one unique field. */
const uniqueValueCollisionSchema = z.strictObject({
  collectionId: z.string(),
  fieldDefinitionId: z.string(),
  fieldSlug: z.string(),
  language: z.string(),
  value: z.string(),
  entryIds: z.array(z.string()),
});

/** One field whose list of Components names one the Project does not hold. */
const missingComponentFieldSchema = z.strictObject({
  objectType: definingObjectSchema,
  id: z.string(),
  fieldDefinitionId: z.string(),
  componentId: z.string(),
});

/** One group of objects a write keeps apart that ended up under one key. */
const sharedKeyGroupSchema = z.strictObject({
  objectType: keptUniqueSchema,
  ids: z.array(z.string()),
});

/**
 * One reference a sync would have integrated whose target is gone.
 *
 * Deliberately narrower than Core's `DanglingReference`, which also carries
 * which carrier held the id, every hop of the chain down to the field and what
 * the missing target was. The dialog names the Entry to open and the field
 * inside it, so it reads those and the one hop that says where the field is
 * defined.
 */
export interface SyncConflictReference {
  collectionId: string;
  entryId: string;
  fieldSlug: string;
  /**
   * The Component whose own field definitions hold the field, or `null` where
   * the field is one of the Collection's own.
   */
  componentId: string | null;
}

/** One Collection that holds one Entry only, and the Entries it ended up with. */
export interface CrowdedSingleEntry {
  collectionId: string;
  entryIds: string[];
}

/** One Value several Entries hold in a field that has to be unique. */
export interface SyncUniqueValueCollision {
  collectionId: string;
  /**
   * The field definition that has to be unique, by the id the Collection
   * matches it by, which is what the dialog reads its label from.
   */
  fieldDefinitionId: string;
  /** The Value all of them hold, which is the one thing they share. */
  value: string;
  entryIds: string[];
}

/** One field of a Collection or a Component naming a Component that is gone. */
export interface MissingComponentField {
  objectType: 'collection' | 'component';
  /** The Collection or Component whose settings define the field. */
  id: string;
  fieldDefinitionId: string;
}

/** One group of Collections, Components or Assets that ended up under one slug. */
export interface SharedSlugGroup {
  objectType: 'collection' | 'component' | 'asset';
  ids: string[];
}

/**
 * What Core refused a synchronization over, as the one kind it found with the
 * items it named.
 *
 * One value per kind Core's scan raises, so the sentence `lib/sync.ts` picks
 * and the list `SyncDialog` shows cannot disagree about which refusal this is.
 * Two of Core's eight kinds are told apart by the objects they name rather than
 * by their shape: a slug two Collections, two Components or two Assets share is
 * the editor's to fix, where a name two websites share is not.
 */
export type SyncConflict =
  | { kind: 'unreadable'; objects: ObjectType[] }
  | { kind: 'dangling_references'; references: SyncConflictReference[] }
  | { kind: 'mapping_rows'; websiteIds: string[] }
  | { kind: 'crowded_single_entries'; collections: CrowdedSingleEntry[] }
  | { kind: 'unique_values'; collisions: SyncUniqueValueCollision[] }
  | { kind: 'missing_components'; fields: MissingComponentField[] }
  | { kind: 'component_rings'; rings: string[][] }
  | { kind: 'shared_slugs'; groups: SharedSlugGroup[] }
  | { kind: 'shared_names'; websiteIds: string[] };

/**
 * Every element of the cause, parsed against one shape, or an empty list.
 *
 * Strict, so an array of another kind's items answers nothing at all rather
 * than the elements that happen to fit: a refusal carries one kind, and a kind
 * nothing here matches is answered by the sentence that holds whatever stopped
 * the sync.
 */
function itemsOf<T extends z.ZodType>(error: unknown, schema: T): z.infer<T>[] {
  const { cause } = parseIpcError(error);
  const parsed = z.array(schema).min(1).safeParse(cause);

  return parsed.success ? parsed.data : [];
}

/**
 * The kinds of file the sync would have integrated that Core cannot read, or an
 * empty list where the refusal is about something else.
 *
 * One entry per file, in the order Core named them, which is the order its own
 * repair steps follow. The dialog shows each kind once.
 */
export function unreadableObjectsOf(error: unknown): ObjectType[] {
  return itemsOf(error, unreadableObjectSchema).map(
    (object) => object.objectType
  );
}

/**
 * The Component a reference's chain of hops ends in, or `null` for a field the
 * Collection itself defines.
 *
 * Core walks a reference inside a `dynamic` field as a chain of hops, each
 * naming the Component of the item it stepped into. Only the last one defines
 * the leaf field, so only the last one's Component carries its label.
 */
function innermostComponentId(
  componentPath: ReferenceComponentPathSegment[]
): string | null {
  return componentPath.at(-1)?.componentId ?? null;
}

/**
 * The references behind a sync Core refused whose targets are gone, or an empty
 * list where the refusal is about something else.
 *
 * Two records can name the same field of the same Entry, once per carrier Core
 * found the id in and once per item of a Component that holds it, so the list
 * is deduplicated: the dialog offers one way into each field rather than one
 * per broken id. A leaf slug two Components both define stays two rows, since
 * each is named by its own Component's label.
 */
export function syncConflictReferencesOf(
  error: unknown
): SyncConflictReference[] {
  const references: SyncConflictReference[] = [];
  const seen = new Set<string>();

  for (const found of itemsOf(error, danglingReferenceSchema)) {
    const componentId = innermostComponentId(found.componentPath);
    const key = `${found.collectionId}/${found.entryId}/${componentId ?? ''}/${found.fieldSlug}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    references.push({
      collectionId: found.collectionId,
      entryId: found.entryId,
      fieldSlug: found.fieldSlug,
      componentId,
    });
  }

  return references;
}

/**
 * The websites whose Mapping holds a row their Contract does not, each once, or
 * an empty list where the refusal is about something else.
 *
 * One website can hold several such rows, and each of them is the same thing to
 * fix, so the dialog names the website once.
 */
export function mappingRowWebsitesOf(error: unknown): string[] {
  return [
    ...new Set(
      itemsOf(error, mappingRowSchema).map((row) => row.destinationId)
    ),
  ];
}

/**
 * The Collections that hold one Entry only and ended up with several, or an
 * empty list where the refusal is about something else.
 */
export function crowdedSingleEntriesOf(error: unknown): CrowdedSingleEntry[] {
  return itemsOf(error, crowdedSingleEntrySchema).map((crowded) => ({
    collectionId: crowded.collectionId,
    entryIds: crowded.entryIds,
  }));
}

/**
 * The Values several Entries hold in one unique field, or an empty list where
 * the refusal is about something else.
 *
 * The Value itself is kept, because it is the one fact the editor changes and
 * the dialog shows it beside the Entries that hold it. Core's own message names
 * the ids and never the Value, and no log, no Details and no Copy details
 * carries a cause at all, see contributing/error-handling.md.
 *
 * The language Core names is dropped: the Value stands in the dialog as it is,
 * and the Entry it is in is opened in the language the editor works in.
 */
export function uniqueValueCollisionsOf(
  error: unknown
): SyncUniqueValueCollision[] {
  return itemsOf(error, uniqueValueCollisionSchema).map((collision) => ({
    collectionId: collision.collectionId,
    fieldDefinitionId: collision.fieldDefinitionId,
    value: collision.value,
    entryIds: collision.entryIds,
  }));
}

/**
 * The fields whose list of Components names one the Project does not hold, or
 * an empty list where the refusal is about something else.
 *
 * The Component that is not there is dropped, because a Component the Project
 * no longer holds has no name to show. What the dialog opens is the Collection
 * or the Component whose settings define the field.
 */
export function missingComponentFieldsOf(
  error: unknown
): MissingComponentField[] {
  return itemsOf(error, missingComponentFieldSchema).map((field) => ({
    objectType: field.objectType,
    id: field.id,
    fieldDefinitionId: field.fieldDefinitionId,
  }));
}

/**
 * The rings of Components that hold each other, or an empty list where the
 * refusal is about something else.
 *
 * Core names each ring as its ids with the first repeated at its end, which
 * says where the ring closes. The repeat is dropped here, so the dialog names
 * each Component of a ring once.
 */
export function componentRingsOf(error: unknown): string[][] {
  const { cause } = parseIpcError(error);
  const parsed = z.array(z.array(z.string()).min(2)).min(1).safeParse(cause);

  if (parsed.success === false) {
    return [];
  }

  return parsed.data.map((ring) =>
    ring.at(0) === ring.at(-1) ? ring.slice(0, -1) : ring
  );
}

/**
 * The groups of Collections, Components or Assets that ended up under one slug,
 * or an empty list where the refusal is about something else.
 *
 * One refusal can hold both a slug two Collections share and a name two
 * websites share, because Core looks for them in one pass, and the two are a
 * different thing to do: a slug is the editor's own to change, where a website
 * is whoever set the Project up to rename. So each has a reader of its own.
 */
export function sharedSlugGroupsOf(error: unknown): SharedSlugGroup[] {
  const groups: SharedSlugGroup[] = [];

  for (const group of itemsOf(error, sharedKeyGroupSchema)) {
    if (group.objectType === 'destination') {
      continue;
    }
    groups.push({ objectType: group.objectType, ids: group.ids });
  }

  return groups;
}

/**
 * The websites that ended up under one name, or an empty list where the refusal
 * is about something else.
 *
 * Flat rather than one list per name, because the dialog names each of them and
 * what they share is the name it names them by.
 */
export function sharedWebsiteNamesOf(error: unknown): string[] {
  return itemsOf(error, sharedKeyGroupSchema)
    .filter((group) => group.objectType === 'destination')
    .flatMap((group) => group.ids);
}

/**
 * What Core refused this synchronization over, or `undefined` where no reader
 * matched what it named.
 *
 * The kinds are tried in the order Core checks them, so the one that answers is
 * the one Core stopped on. `undefined` is the answer for a refusal of another
 * type, for a `Conflict` Core raised without a cause and for a kind a later
 * Core adds, which the dialog leads with the one sentence that holds whatever
 * stopped the sync.
 *
 * A refusal holding both a shared slug and a shared name answers the slug,
 * because that is the one the editor can fix. The next sync names the websites,
 * since Core scans the tree again.
 */
export function syncConflictOf(error: unknown): SyncConflict | undefined {
  const unreadable = unreadableObjectsOf(error);
  if (unreadable.length > 0) {
    return { kind: 'unreadable', objects: unreadable };
  }

  const references = syncConflictReferencesOf(error);
  if (references.length > 0) {
    return { kind: 'dangling_references', references };
  }

  const websiteIds = mappingRowWebsitesOf(error);
  if (websiteIds.length > 0) {
    return { kind: 'mapping_rows', websiteIds };
  }

  const collections = crowdedSingleEntriesOf(error);
  if (collections.length > 0) {
    return { kind: 'crowded_single_entries', collections };
  }

  const collisions = uniqueValueCollisionsOf(error);
  if (collisions.length > 0) {
    return { kind: 'unique_values', collisions };
  }

  const fields = missingComponentFieldsOf(error);
  if (fields.length > 0) {
    return { kind: 'missing_components', fields };
  }

  const rings = componentRingsOf(error);
  if (rings.length > 0) {
    return { kind: 'component_rings', rings };
  }

  const slugs = sharedSlugGroupsOf(error);
  if (slugs.length > 0) {
    return { kind: 'shared_slugs', groups: slugs };
  }

  const websiteNames = sharedWebsiteNamesOf(error);
  if (websiteNames.length > 0) {
    return { kind: 'shared_names', websiteIds: websiteNames };
  }

  return undefined;
}
