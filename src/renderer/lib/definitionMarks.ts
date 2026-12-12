import type { FieldDefinition, FieldDefinitionOrGroup } from '@elek-io/core';

import { holdsSameContent } from './valueMarks.js';

// What a change did to the fields a Collection or a Component defines: which
// were added, which went, which changed, and in which order they stand.
//
// It matches by id, as Core does, so a field that was renamed or retyped is
// still the same field, and a removed one keeps the place it stood in.
//
// It holds no words, no React and no path alias, which is what lets the spec
// read it without the app, as `lib/valueMarks.ts` is read, and why the one
// module it does read is imported by its own path.
//
// See contributing/renderer/forms.md#a-value-that-is-read-rather-than-edited.

/** What one change did to one field definition. */
export type DefinitionMark =
  | { kind: 'added' }
  | { kind: 'removed' }
  /**
   * The field as it stood before the change, rather than a flag saying what
   * about it changed: the line a rule changed from is
   * `fieldRulesLine(fieldModule(before).rules(before))`, which only the field
   * registry can build, and a field's type may have changed with it.
   */
  | { kind: 'changed'; before: FieldDefinition };

/** One field definition as a change shows it, in the place it stands. */
export interface MarkedDefinition {
  definition: FieldDefinitionOrGroup;
  /** What the change did to it, or `null` where it did nothing. */
  mark: DefinitionMark | null;
  /** A group's members, marked the same way. Empty for a field. */
  members: MarkedDefinition[];
}

/** Whether this is a group of fields rather than a field. */
function isGroup(
  definition: FieldDefinitionOrGroup
): definition is Extract<FieldDefinitionOrGroup, { isGroup: true }> {
  return 'isGroup' in definition;
}

/** The definitions as they stand, with nothing marked. */
function asTheyStand(
  definitions: FieldDefinitionOrGroup[]
): MarkedDefinition[] {
  return definitions.map((definition) => ({
    definition,
    mark: null,
    members: isGroup(definition)
      ? asTheyStand(definition.fieldDefinitions)
      : [],
  }));
}

/** The same definitions, every one of them marked the one way. */
function allMarked(
  definitions: FieldDefinitionOrGroup[],
  kind: 'added' | 'removed'
): MarkedDefinition[] {
  return definitions.map((definition) => ({
    definition,
    mark: { kind },
    members: isGroup(definition)
      ? allMarked(definition.fieldDefinitions, kind)
      : [],
  }));
}

/**
 * One definition of the state after the change, against the state before it.
 *
 * A group is added or removed whole, with each of its members marked the same,
 * and a group that stands in both states has its members matched like
 * top-level fields. A group carries no `changed`, since what a change to one
 * of them shows is the member that changed.
 */
function marked(
  definition: FieldDefinitionOrGroup,
  before: FieldDefinitionOrGroup | undefined
): MarkedDefinition {
  if (before === undefined) {
    return {
      definition,
      mark: { kind: 'added' },
      members: isGroup(definition)
        ? allMarked(definition.fieldDefinitions, 'added')
        : [],
    };
  }

  if (isGroup(definition)) {
    return {
      definition,
      mark: null,
      members: isGroup(before)
        ? definitionMarks(before.fieldDefinitions, definition.fieldDefinitions)
        : allMarked(definition.fieldDefinitions, 'added'),
    };
  }

  // Both states are JSON Core read off disk, so what says the field changed is
  // comparing them structurally, however deep its own settings nest.
  if (isGroup(before) || holdsSameContent(before, definition)) {
    return { definition, mark: null, members: [] };
  }

  return { definition, mark: { kind: 'changed', before }, members: [] };
}

/**
 * What a change did to the fields of a Collection or a Component, in the order
 * they are drawn.
 *
 * The list is the state after the change with each removed definition back in
 * the place it stood in, so one answer carries the order and the marks.
 *
 * A change that has only one state marks nothing: everything a create added is
 * new, and a delete shows what stood last, which is what ci asks for. That is
 * also what a shallow copy of the repository leaves, where the state before a
 * change was never cloned.
 *
 * Call it during a render.
 */
export function definitionMarks(
  /** The definitions before the change, or nothing where there are none. */
  before: FieldDefinitionOrGroup[] | undefined,
  /** The definitions the change left, or nothing where it deleted them. */
  after: FieldDefinitionOrGroup[] | undefined
): MarkedDefinition[] {
  if (before === undefined || after === undefined) {
    return asTheyStand(after ?? before ?? []);
  }

  const list = after.map((definition) =>
    marked(
      definition,
      before.find((candidate) => candidate.id === definition.id)
    )
  );

  // Each definition the change took out, back where it stood. Inserted in the
  // order they stood in, so two that were next to each other still are, and at
  // the end where the list has grown shorter than its old place.
  before.forEach((definition, at) => {
    if (after.some((candidate) => candidate.id === definition.id)) {
      return;
    }
    list.splice(Math.min(at, list.length), 0, {
      definition,
      mark: { kind: 'removed' },
      members: isGroup(definition)
        ? allMarked(definition.fieldDefinitions, 'removed')
        : [],
    });
  });

  return list;
}
