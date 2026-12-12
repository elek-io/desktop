import { expect, test } from '@playwright/test';
import { type z } from 'zod';

import {
  createCollectionSchema,
  createComponentSchema,
  updateAssetSchema,
  updateEntrySchema,
  type Asset,
  type Collection,
  type Component,
  type Entry,
} from '@elek-io/core';

import {
  assetFormValuesOf,
  collectionSettingsValuesOf,
  componentSettingsValuesOf,
  entryFormValuesOf,
} from '../../src/renderer/lib/formValues.js';

/**
 * What a form that edits something starts from, which needs no window.
 *
 * Core answers a read with more about an object than the call that saves it
 * takes. The form's own parse drops such a key before it reaches the save, so
 * nothing on screen says it is there, and a parse that refuses a key it does
 * not know would answer the save with a refusal belonging to no field. The type
 * check does not see one that comes in through a spread either, so this is what
 * holds the three forms to their call's keys.
 */

const projectId = '6a1b4c1a-0e0e-4e1a-9b8f-1b4b3a0e9c21';
const collectionId = 'b2f0d7a5-7a7a-4a1c-8f0d-2c5e7a9b1d34';

/** The keys of what a form holds that the call's own props schema lacks. */
function keysOutside(
  values: object,
  schema: z.ZodObject<Record<string, z.ZodTypeAny>>
): string[] {
  return Object.keys(values).filter(
    (key) => Object.hasOwn(schema.shape, key) === false
  );
}

const storedEntry = {
  objectType: 'entry',
  id: 'd4a6f3b0-9c21-4c7e-8a3d-5f2b1e0c7a46',
  coreVersion: '0.30.0',
  created: '2026-12-01T09:00:00.000Z',
  updated: '2026-12-02T11:30:00.000Z',
  values: {
    title: {
      objectType: 'value',
      valueType: 'string',
      content: { en: 'Spring opening hours' },
    },
  },
} satisfies Entry;

const storedCollection = {
  objectType: 'collection',
  id: collectionId,
  coreVersion: '0.30.0',
  created: '2026-12-01T09:00:00.000Z',
  updated: '2026-12-02T11:30:00.000Z',
  name: {
    singular: { en: 'Article' },
    plural: { en: 'Articles' },
  },
  slug: { singular: 'article', plural: 'articles' },
  description: { en: 'What the site publishes' },
  // An icon name, which is the same in every language.
  icon: 'file-text',
  isSingleEntry: true,
  fieldDefinitions: [],
  entryTitleFieldDefinitionId: 'f0c9b8a7-1d2e-4f3a-8b5c-6d7e8f9a0b1c',
} satisfies Collection;

const storedComponent = {
  objectType: 'component',
  id: 'a7b6c5d4-3e2f-4a1b-9c8d-7e6f5a4b3c2d',
  coreVersion: '0.30.0',
  created: '2026-12-01T09:00:00.000Z',
  updated: null,
  name: { en: 'Teaser' },
  slug: 'teaser',
  description: { en: 'A headline and an image' },
  fieldDefinitions: [],
} satisfies Component;

const storedAsset = {
  objectType: 'asset',
  id: 'c3d2e1f0-4a5b-4c6d-8e9f-0a1b2c3d4e5f',
  coreVersion: '0.30.0',
  created: '2026-12-01T09:00:00.000Z',
  updated: null,
  name: 'showroom',
  slug: 'showroom',
  description: 'The showroom in the evening',
  extension: 'jpg',
  mimeType: 'image/jpeg',
  size: 204800,
  absolutePath: '/home/mara/projects/site/assets/showroom.jpg',
} satisfies Asset;

test.describe('What a form holds for something that already exists', () => {
  test("an Entry's form holds the keys its update takes, and no more", () => {
    // The Entry that was read carries keys the update does not take, so what
    // the form leaves out is in this object rather than only in Core's types.
    expect(keysOutside(storedEntry, updateEntrySchema)).toEqual([
      'objectType',
      'coreVersion',
      'created',
      'updated',
    ]);

    const values = entryFormValuesOf({
      entry: storedEntry,
      projectId,
      collectionId,
      values: storedEntry.values,
    });

    expect(keysOutside(values, updateEntrySchema)).toEqual([]);
    // And every key the update does take, so the save still carries the whole
    // Entry.
    expect(Object.keys(values).toSorted()).toEqual(
      Object.keys(updateEntrySchema.shape).toSorted()
    );
    expect(values.id).toBe(storedEntry.id);
    expect(values.values).toBe(storedEntry.values);
  });

  test("an Asset's pane holds the keys its update takes, and no more", () => {
    // The Asset that was read carries what the file is, which the update does
    // not take and no field of the pane offers.
    expect(keysOutside(storedAsset, updateAssetSchema)).toEqual([
      'objectType',
      'coreVersion',
      'created',
      'updated',
      'extension',
      'mimeType',
      'size',
      'absolutePath',
    ]);

    const values = assetFormValuesOf({ asset: storedAsset, projectId });

    expect(keysOutside(values, updateAssetSchema)).toEqual([]);
    expect(Object.keys(values).toSorted()).toEqual(
      Object.keys(updateAssetSchema.shape).toSorted()
    );
    // The pane edits what the Asset is called and nothing about its file, so
    // no new file goes with the save.
    expect(values.newFilePath).toBeUndefined();
    expect(values.id).toBe(storedAsset.id);
  });

  test("a Collection's settings hold the keys their save takes, and no more", () => {
    expect(keysOutside(storedCollection, createCollectionSchema)).toEqual([
      'objectType',
      'id',
      'coreVersion',
      'created',
      'updated',
    ]);

    const values = collectionSettingsValuesOf({
      collection: storedCollection,
      projectId,
    });

    expect(keysOutside(values, createCollectionSchema)).toEqual([]);
    expect(Object.keys(values).toSorted()).toEqual(
      Object.keys(createCollectionSchema.shape).toSorted()
    );
    // Whether the Collection holds one Entry is a key the save takes and no
    // field of the page offers, so it goes in as it was read.
    expect(values.isSingleEntry).toBe(true);
    expect(values.fieldDefinitions).toBe(storedCollection.fieldDefinitions);
  });

  test("a Component's settings hold the keys their save takes, and no more", () => {
    expect(keysOutside(storedComponent, createComponentSchema)).toEqual([
      'objectType',
      'id',
      'coreVersion',
      'created',
      'updated',
    ]);

    const values = componentSettingsValuesOf({
      component: storedComponent,
      projectId,
    });

    expect(keysOutside(values, createComponentSchema)).toEqual([]);
    expect(Object.keys(values).toSorted()).toEqual(
      Object.keys(createComponentSchema.shape).toSorted()
    );
    expect(values.fieldDefinitions).toBe(storedComponent.fieldDefinitions);
  });
});
