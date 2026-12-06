import { expect, test } from '@playwright/test';

import type { FieldDefinition, FieldDefinitionGroup } from '@elek-io/core';

import { definitionMarks } from '../../src/renderer/lib/definitionMarks.js';
import {
  dateFieldDefinition,
  textareaFieldDefinition,
  textFieldDefinition,
  toggleFieldDefinition,
} from '../helpers/collection.js';

/**
 * What the History marks about the fields a Collection or a Component defines,
 * checked without a window.
 *
 * The marks and the order they stand in are built from two states of the same
 * list, which needs no app, so the shapes they meet are driven here. That the
 * marks reach the screen as an underlined, a struck through and a changed
 * field is what the History spec drives, in the app.
 */

/** A group of fields, which only Core writes today. */
function group(id: string, members: FieldDefinition[]): FieldDefinitionGroup {
  return {
    isGroup: true,
    id,
    label: { en: 'Address' },
    description: null,
    fieldDefinitions: members,
  };
}

test.describe('What changed about the fields of a Collection', () => {
  test('marks what came, what went and what changed, by id', () => {
    const title = textFieldDefinition({ id: 'a', slug: 'title' });
    const teaser = textareaFieldDefinition({ id: 'b', slug: 'teaser' });
    const published = dateFieldDefinition({ id: 'c', slug: 'published' });
    const featured = toggleFieldDefinition({ id: 'd', slug: 'featured' });

    const marked = definitionMarks(
      [title, teaser, published],
      [{ ...title, max: 80 }, published, featured]
    );

    // A field is the same field however it was edited, since Core matches it
    // by its id, and the one that went stands where it stood.
    expect(
      marked.map((item) => [item.definition.id, item.mark?.kind ?? null])
    ).toEqual([
      ['a', 'changed'],
      ['b', 'removed'],
      ['c', null],
      ['d', 'added'],
    ]);
    // A changed field carries the state it was in, which is what the rules it
    // had are built from.
    expect(marked[0]?.mark).toEqual({ kind: 'changed', before: title });
    expect(marked.every((item) => item.members.length === 0)).toBe(true);
  });

  test('keeps a removed field in the place it stood in', () => {
    const fields = ['a', 'b', 'c', 'd'].map((id) =>
      textFieldDefinition({ id, slug: `field-${id}` })
    );
    const [first, second, third, fourth] = fields;
    if (
      first === undefined ||
      second === undefined ||
      third === undefined ||
      fourth === undefined
    ) {
      throw new Error('The list is shorter than it was built');
    }

    // The first and the third of four go, so each stands again where it was,
    // rather than at the end of what is left.
    expect(
      definitionMarks(fields, [second, fourth]).map((item) => [
        item.definition.id,
        item.mark?.kind ?? null,
      ])
    ).toEqual([
      ['a', 'removed'],
      ['b', null],
      ['c', 'removed'],
      ['d', null],
    ]);

    // The last of a list that has since grown shorter stands at its end.
    expect(
      definitionMarks([first, second, third], [first]).map((item) => [
        item.definition.id,
        item.mark?.kind ?? null,
      ])
    ).toEqual([
      ['a', null],
      ['b', 'removed'],
      ['c', 'removed'],
    ]);
  });

  test("marks a group's members like the fields beside them", () => {
    const street = textFieldDefinition({ id: 'a', slug: 'street' });
    const city = textFieldDefinition({ id: 'b', slug: 'city' });
    const zip = textFieldDefinition({ id: 'c', slug: 'zip' });
    const title = textFieldDefinition({ id: 'd', slug: 'title' });

    const marked = definitionMarks(
      [title, group('g', [street, city])],
      [title, group('g', [{ ...street, max: 60 }, zip])]
    );

    // The group itself is not marked, since what a change to one of them shows
    // is the member that changed.
    expect(marked.map((item) => item.mark)).toEqual([null, null]);
    expect(
      marked[1]?.members.map((item) => [
        item.definition.id,
        item.mark?.kind ?? null,
      ])
    ).toEqual([
      ['a', 'changed'],
      ['b', 'removed'],
      ['c', 'added'],
    ]);
  });

  test('marks every member of a group that came or went', () => {
    const title = textFieldDefinition({ id: 'a', slug: 'title' });
    const street = textFieldDefinition({ id: 'b', slug: 'street' });
    const city = textFieldDefinition({ id: 'c', slug: 'city' });
    const address = group('g', [street, city]);

    const added = definitionMarks([title], [title, address]);
    expect(added[1]?.mark).toEqual({ kind: 'added' });
    expect(added[1]?.members.map((item) => item.mark?.kind)).toEqual([
      'added',
      'added',
    ]);

    const removed = definitionMarks([title, address], [title]);
    expect(removed[1]?.mark).toEqual({ kind: 'removed' });
    expect(removed[1]?.members.map((item) => item.mark?.kind)).toEqual([
      'removed',
      'removed',
    ]);
  });

  test('marks nothing where the change has one state only', () => {
    const fields = [
      textFieldDefinition({ id: 'a', slug: 'title' }),
      textFieldDefinition({ id: 'b', slug: 'teaser' }),
    ];

    // Everything a create added is new and a delete shows what stood last, so
    // neither marks anything, which is also what a copy of the repository that
    // does not reach back to the state before a change leaves.
    expect(definitionMarks(undefined, fields).map((item) => item.mark)).toEqual(
      [null, null]
    );
    expect(definitionMarks(fields, undefined).map((item) => item.mark)).toEqual(
      [null, null]
    );
    expect(definitionMarks(undefined, undefined)).toEqual([]);
  });
});
