import { expect, test } from '@playwright/test';

import type { BaseFile, PaginatedList } from '@elek-io/core';

import { mergeListWithObject } from '../../src/renderer/queries/listMerge.js';

/**
 * What one write leaves in a cached list.
 *
 * The merge is driven here rather than through a screen, because the case that
 * mattered needs a list the app read before a sync Core refused and an object
 * that list never held, which no screen can be put into on purpose. That a
 * delete takes its row out of the list, keeps the count right and says so in
 * its toast is what the Entries, Assets, Collections, Components and Projects
 * specs drive in the app.
 */

/** One object of a list, of what little the merge reads. */
function object(id: string): BaseFile {
  return {
    objectType: 'entry',
    id,
    created: '2026-12-12T10:00:00.000Z',
    updated: null,
  };
}

/** A list of two objects, with one file Core could not read beside them. */
function listOfTwo(): PaginatedList<BaseFile> {
  return {
    total: 2,
    limit: 0,
    offset: 0,
    list: [
      object('aaaaaaaa-0000-4000-8000-000000000001'),
      object('aaaaaaaa-0000-4000-8000-000000000002'),
    ],
    unreadable: [
      {
        id: 'aaaaaaaa-0000-4000-8000-00000000000f',
        type: 'NotFound',
        message: 'Could not read this Entry',
      },
    ],
  };
}

test.describe('A write into a cached list', () => {
  test('takes out the object a delete removed and counts one down', () => {
    const merged = mergeListWithObject(listOfTwo(), {
      method: 'delete',
      id: 'aaaaaaaa-0000-4000-8000-000000000002',
    });

    expect(merged.list.map((entry) => entry.id)).toEqual([
      'aaaaaaaa-0000-4000-8000-000000000001',
    ]);
    expect(merged.total).toBe(1);
    // A write to one object says nothing about the files Core failed to read.
    expect(merged.unreadable).toEqual(listOfTwo().unreadable);
  });

  test('takes out the object a delete removed from what could not be read', () => {
    // A Project Core could not read is deleted from its own card, so the row
    // the list named it in goes with it and the count follows.
    const merged = mergeListWithObject(listOfTwo(), {
      method: 'delete',
      id: 'aaaaaaaa-0000-4000-8000-00000000000f',
    });

    expect(merged.unreadable).toEqual([]);
    expect(merged.total).toBe(1);
    expect(merged.list.map((entry) => entry.id)).toEqual(
      listOfTwo().list.map((entry) => entry.id)
    );
  });

  test('leaves a list a delete was never in alone', () => {
    const before = listOfTwo();
    const merged = mergeListWithObject(before, {
      method: 'delete',
      id: 'aaaaaaaa-0000-4000-8000-0000000000ff',
    });

    expect(merged.list.map((entry) => entry.id)).toEqual(
      before.list.map((entry) => entry.id)
    );
    expect(merged.total).toBe(2);
  });

  test('adds what a create answered with and counts one up', () => {
    const merged = mergeListWithObject(listOfTwo(), {
      method: 'create',
      object: object('aaaaaaaa-0000-4000-8000-000000000003'),
    });

    expect(merged.list.map((entry) => entry.id)).toEqual([
      'aaaaaaaa-0000-4000-8000-000000000001',
      'aaaaaaaa-0000-4000-8000-000000000002',
      'aaaaaaaa-0000-4000-8000-000000000003',
    ]);
    expect(merged.total).toBe(3);
  });

  test('replaces the row an update answered for and counts the same', () => {
    const saved = {
      ...object('aaaaaaaa-0000-4000-8000-000000000002'),
      updated: '2026-12-12T11:00:00.000Z',
    };
    const merged = mergeListWithObject(listOfTwo(), {
      method: 'update',
      object: saved,
    });

    expect(merged.list).toEqual([
      object('aaaaaaaa-0000-4000-8000-000000000001'),
      saved,
    ]);
    expect(merged.total).toBe(2);
  });
});
