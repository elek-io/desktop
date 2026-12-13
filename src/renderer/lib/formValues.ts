import { type z } from 'zod';

import {
  type Asset,
  type Collection,
  type Component,
  type Entry,
  type UpdateAssetProps,
  type getCreateCollectionSchemaFromLanguages,
  type getCreateComponentSchemaFromLanguages,
  type getUpdateEntrySchemaFromFieldDefinitions,
} from '@elek-io/core';

// What an Entry's form, an Asset's pane, a Collection's settings and a
// Component's settings start from, picked key by key out of the object that was
// read.
//
// Core answers a read with more about an object than the call that saves it
// takes, such as `objectType`, `created` and `updated`. A form that went in as
// a copy of what it read would hold them beside the keys of its call,
// which a parse that refuses a key it does not know would answer with a refusal
// belonging to no field, see
// contributing/renderer/loading-and-updating-data.md.
//
// It imports nothing of the renderer, so the spec that holds every one of these
// against Core's own props schema runs in Node.

/**
 * What an Entry's form holds, which is the input of Core's own update schema.
 *
 * The Values are the one part this module takes as it is given, because what a
 * field type starts an empty Value with is that type's own answer and the form
 * is filled from the Entry's Values on top of it.
 */
type EntryFormValues = z.input<
  ReturnType<typeof getUpdateEntrySchemaFromFieldDefinitions>
>;

/**
 * A Collection's settings as the form holds them, which is the input of Core's
 * own create schema. An update carries the Collection's id beside the save
 * rather than in a field, so creating one and changing one are the same shape
 * and every name this screen binds is checked against it, see
 * contributing/renderer/forms.md#form-typing.
 */
export type CollectionSettingsValues = z.input<
  ReturnType<typeof getCreateCollectionSchemaFromLanguages>
>;

/**
 * A Component's settings as the form holds them, which is the input of Core's
 * own create schema. An update carries the Component's id beside the save
 * rather than in a field, so creating one and changing one are the same shape
 * and every name this screen binds is checked against it, see
 * contributing/renderer/forms.md#form-typing.
 */
export type ComponentSettingsValues = z.input<
  ReturnType<typeof getCreateComponentSchemaFromLanguages>
>;

/**
 * What an Entry's form holds for an Entry that already exists.
 *
 * The Entry's own id is the only thing the save takes of what was read, and
 * where the Entry lives comes from the address rather than from a field.
 */
export function entryFormValuesOf({
  entry,
  projectId,
  collectionId,
  values,
}: {
  entry: Entry;
  projectId: string;
  collectionId: string;
  values: EntryFormValues['values'];
}): EntryFormValues {
  return {
    id: entry.id,
    projectId,
    collectionId,
    values,
  };
}

/**
 * What a Collection's settings hold for a Collection that already exists.
 *
 * Whether the Collection holds one Entry goes in as it was read, because the
 * save takes it and no field of this page offers it.
 */
export function collectionSettingsValuesOf({
  collection,
  projectId,
}: {
  collection: Collection;
  projectId: string;
}): CollectionSettingsValues {
  return {
    projectId,
    name: collection.name,
    slug: collection.slug,
    description: collection.description,
    icon: collection.icon,
    isSingleEntry: collection.isSingleEntry,
    entryTitleFieldDefinitionId: collection.entryTitleFieldDefinitionId,
    // The stored field definitions go back as they are, ids included, which is
    // what keeps the content of every Entry of this Collection: Core matches
    // field definitions by id, so a new id would read as a removal plus an
    // addition.
    fieldDefinitions: collection.fieldDefinitions,
  };
}

/**
 * What a Component's settings hold for a Component that already exists.
 */
export function componentSettingsValuesOf({
  component,
  projectId,
}: {
  component: Component;
  projectId: string;
}): ComponentSettingsValues {
  return {
    projectId,
    name: component.name,
    slug: component.slug,
    description: component.description,
    // Kept by id for the same reason a Collection's are.
    fieldDefinitions: component.fieldDefinitions,
  };
}

/**
 * What an Asset's pane holds for an Asset that already exists: the three fields
 * Core takes, and the Asset's own id beside them.
 *
 * `newFilePath` is left undefined, because the pane edits what the Asset is
 * called and nothing about its file. Replace file sends a path of its own.
 */
export function assetFormValuesOf({
  asset,
  projectId,
}: {
  asset: Asset;
  projectId: string;
}): UpdateAssetProps {
  return {
    id: asset.id,
    projectId,
    name: asset.name,
    slug: asset.slug,
    description: asset.description,
    newFilePath: undefined,
  };
}
