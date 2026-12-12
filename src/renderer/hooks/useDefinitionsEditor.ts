import { useEffect, useState } from 'react';
import {
  useController,
  type FieldPath,
  type FieldValues,
  type UseFormReturn,
} from 'react-hook-form';

import { fieldModule } from '@renderer/components/fields';
import {
  type DefinitionKey,
  type FieldDefinitionsOwner,
} from '@renderer/components/fields/module';
import { useListFocus, type ListFocus } from '@renderer/hooks/useListFocus';
import { translatableDefault } from '@renderer/lib/utils';

import {
  uuid,
  type FieldDefinition,
  type FieldDefinitionGroup,
  type FieldDefinitionOrGroup,
  type FieldType,
  type SupportedLanguage,
} from '@elek-io/core';

// The field definitions of a Collection or a Component, as the one form the
// page is saved from holds them, with the helpers that edit them and which of
// them is open.
//
// The whole array is one `Controller`-bound value rather than a
// `useFieldArray`, so react-hook-form never walks Core's recursive union and
// every definition keeps the id Core matches it by. Each helper writes a new
// array, which is what dirties the page and draws the preview again.
//
// A field group is one row of that array holding fields of its own, so every
// helper reads two levels: the Collection's own list and one group's
// `fieldDefinitions`. Core lets no group hold a group, so that is as deep as it
// goes.
//
// See contributing/renderer/forms.md#a-collections-settings.

/** What the pane beside the fields is showing. */
type OpenPane =
  | { kind: 'none' }
  /** The field types, to add one. */
  | { kind: 'types' }
  /** The settings of the definition with this id. */
  | { kind: 'field'; id: string }
  /** The settings of the field group with this id. */
  | { kind: 'group'; id: string };

/** Where a row goes, which is one list and one place in it. */
export type MoveTarget = {
  /** The field group it lands in, or `null` for the Collection's own list. */
  groupId: string | null;
  /**
   * Where it lands in that list, counted as the list stands once the row was
   * taken out of wherever it was. So the place one row holds now is where the
   * row before it lands when it moves down, which is how dragging reads it.
   */
  index: number;
};

/** Where the chosen row stands, which is what Move up and Move down read. */
export interface RowPlace {
  index: number;
  count: number;
}

/** Where one row sits: its list, its place in it, and the row itself. */
interface Spot {
  /** The group it sits in, or `undefined` in the Collection's own list. */
  group: FieldDefinitionGroup | undefined;
  /** Where that group stands in the Collection's own list, else `-1`. */
  groupIndex: number;
  /** Where the row stands in its own list. */
  index: number;
  /** How many rows that list holds. */
  count: number;
  found: FieldDefinitionOrGroup;
}

/** Where the row with this id sits, or `undefined` where no row holds it. */
function spotOf(list: FieldDefinitionOrGroup[], id: string): Spot | undefined {
  const at = list.findIndex((candidate) => candidate.id === id);
  const own = at === -1 ? undefined : list[at];

  if (own !== undefined) {
    return {
      group: undefined,
      groupIndex: -1,
      index: at,
      count: list.length,
      found: own,
    };
  }
  for (const [groupIndex, candidate] of list.entries()) {
    if ('isGroup' in candidate) {
      const inside = candidate.fieldDefinitions.findIndex(
        (member) => member.id === id
      );
      const member =
        inside === -1 ? undefined : candidate.fieldDefinitions[inside];

      if (member !== undefined) {
        return {
          group: candidate,
          groupIndex,
          index: inside,
          count: candidate.fieldDefinitions.length,
          found: member,
        };
      }
    }
  }

  return undefined;
}

/** Where a row sits on the form, such as `fieldDefinitions.1.fieldDefinitions.0`. */
function prefixOf(spot: Spot | undefined): string {
  if (spot === undefined) {
    // A path of a row that is no longer there, which nobody reads as words.
    // eslint-disable-next-line lingui/no-unlocalized-strings
    return 'fieldDefinitions.-1';
  }
  // A path, which nobody reads as words.
  // eslint-disable-next-line lingui/no-unlocalized-strings
  const own = `fieldDefinitions.${String(
    spot.group === undefined ? spot.index : spot.groupIndex
  )}`;

  return spot.group === undefined
    ? own
    : // The same key one level down, which Core nests a group's fields under.
      // eslint-disable-next-line lingui/no-unlocalized-strings
      `${own}.fieldDefinitions.${String(spot.index)}`;
}

/**
 * Where one key of the row at this prefix sits on the page's form, such as
 * `fieldDefinitions.2.isRequired`.
 *
 * The one path on that form that is asserted, since react-hook-form cannot
 * resolve a literal path for a form whose values are still a generic. The key
 * is checked rather than asserted: it is one of the keys a field definition of
 * some type holds, so a key no type holds is a compile error where it is
 * written. A field group's label and its description are the same two keys a
 * field definition holds, so a group's settings name them through this as well.
 *
 * See contributing/renderer/forms.md#form-typing.
 */
export function definitionPath<TFieldValues extends FieldValues>(
  prefix: string,
  key: DefinitionKey<FieldType>
): FieldPath<TFieldValues> {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- react-hook-form cannot reduce a field's path on a form typed over its caller's values.
  return `${prefix}.${key}` as FieldPath<TFieldValues>;
}

/**
 * The rows the list draws, in the order they stand in the document: every row
 * of the Collection's own list, with a group's head followed by its fields.
 *
 * `useListFocus` orders what it holds the same way, so a removal names the
 * place a row stood at by counting this.
 */
function rowIds(list: FieldDefinitionOrGroup[]): string[] {
  return list.flatMap((candidate) =>
    'isGroup' in candidate
      ? [candidate.id, ...candidate.fieldDefinitions.map((member) => member.id)]
      : [candidate.id]
  );
}

export interface DefinitionsEditorState {
  /** The definitions the form holds right now. */
  list: FieldDefinitionOrGroup[];
  /** The definition whose settings are open, if any. */
  chosen: FieldDefinition | undefined;
  /**
   * Where that definition sits on the form, such as `fieldDefinitions.2` or
   * `fieldDefinitions.2.fieldDefinitions.0` for a field inside a group.
   */
  chosenPrefix: string;
  /** The field group whose settings are open, if any. */
  chosenGroup: FieldDefinitionGroup | undefined;
  /** Where that group sits on the form, such as `fieldDefinitions.2`. */
  chosenGroupPrefix: string;
  /**
   * Where the chosen row stands in its own list, which is the Collection's own
   * list or one group's fields, and `undefined` while nothing is chosen.
   */
  place: RowPlace | undefined;
  /** Whether the pane is offering the field types. */
  isAddingField: boolean;
  /** Opens the settings of one definition or one field group. */
  choose: (id: string) => void;
  /** Offers the field types, to add one. */
  addField: () => void;
  /** Closes the pane. */
  close: () => void;
  /** Adds a field of this type and opens its settings. */
  add: (fieldType: FieldType) => void;
  /** Adds an empty field group and opens its settings. */
  addGroup: () => void;
  /** Takes the open definition to another type, keeping its id. */
  changeType: (fieldType: FieldType) => void;
  /**
   * Removes one definition, and every reference the others held to it. A group
   * goes with the fields inside it, and a group's last field leaves the group
   * standing until that is removed or filled.
   */
  remove: (id: string) => void;
  /**
   * Where the focus goes once a field is removed, which is the list's own
   * business while the removal is pressed in the pane beside it, see
   * `useListFocus`.
   */
  focus: ListFocus;
  /** Moves one definition one place up or down, within its own list. */
  moveBy: (id: string, offset: number) => void;
  /** Moves one definition to where another one stands, which dragging does. */
  move: (activeId: string, overId: string) => void;
  /** The one write every move goes through, however it was asked for. */
  moveTo: (id: string, target: MoveTarget) => void;
  /** Moves one field into a group, after the fields it already holds. */
  moveInto: (id: string, groupId: string) => void;
  /** Takes one field out of its group, to right after it. */
  moveOut: (id: string) => void;
}

export interface UseDefinitionsEditorProps<
  TFieldValues extends FieldValues,
  TTransformedValues extends FieldValues = TFieldValues,
> {
  form: UseFormReturn<TFieldValues, unknown, TTransformedValues>;
  /**
   * Where that form holds the field definitions, which the page names, since
   * that is where the form type is concrete and a path it does not hold is a
   * compile error, see contributing/renderer/forms.md#form-typing.
   */
  name: FieldPath<TFieldValues>;
  owner: FieldDefinitionsOwner;
  supportedLanguages: SupportedLanguage[];
}

export function useDefinitionsEditor<
  TFieldValues extends FieldValues,
  TTransformedValues extends FieldValues = TFieldValues,
>({
  form,
  name,
  owner,
  supportedLanguages,
}: UseDefinitionsEditorProps<
  TFieldValues,
  TTransformedValues
>): DefinitionsEditorState {
  const [pane, setPane] = useState<OpenPane>({ kind: 'none' });
  const focus = useListFocus();
  const { field: bound } = useController({ control: form.control, name });
  // Kept as state and read again on every change at or below the array, rather
  // than off the bound field: a `Controller` is told about its own path, so a
  // write inside the array, which is what a field's settings do, would leave
  // the previews drawing what the array held before. A new array is set each
  // time, since the definitions inside it are written in place.
  const [list, setList] = useState<FieldDefinitionOrGroup[]>(() => [
    ...(form.getValues(name) ?? []),
  ]);

  useEffect(() => {
    const keep = (): void => {
      setList([...(form.getValues(name) ?? [])]);
    };

    // Read here as well as on every change, because the stored definitions
    // land from a read of their own, which no change follows.
    keep();
    return form.subscribe({
      name,
      formState: { values: true },
      callback: keep,
    });
  }, [form, name]);
  const write = (next: FieldDefinitionOrGroup[]): void => {
    bound.onChange(next);
  };
  // The row the pane is open on, wherever it sits: a field of the Collection's
  // own list, a field inside a group, or a group itself.
  const open =
    pane.kind === 'field' || pane.kind === 'group'
      ? spotOf(list, pane.id)
      : undefined;
  const found = open?.found;
  const chosen =
    pane.kind !== 'field' || found === undefined || 'isGroup' in found
      ? undefined
      : found;
  const chosenGroup =
    pane.kind === 'group' && found !== undefined && 'isGroup' in found
      ? found
      : undefined;
  const prefix = prefixOf(open);
  const chosenPrefix = chosen === undefined ? prefixOf(undefined) : prefix;
  const chosenGroupPrefix =
    chosenGroup === undefined ? prefixOf(undefined) : prefix;
  const place =
    open === undefined || found === undefined
      ? undefined
      : { index: open.index, count: open.count };

  /** The same list with one row written in place of the one that holds its id. */
  const replace = (definition: FieldDefinition): void => {
    write(
      list.map((candidate) => {
        if ('isGroup' in candidate) {
          return candidate.fieldDefinitions.some(
            (member) => member.id === definition.id
          )
            ? {
                ...candidate,
                fieldDefinitions: candidate.fieldDefinitions.map((member) =>
                  member.id === definition.id ? definition : member
                ),
              }
            : candidate;
        }
        return candidate.id === definition.id ? definition : candidate;
      })
    );
  };

  const add = (fieldType: FieldType): void => {
    const definition = fieldModule({ fieldType }).newDefinition({
      id: uuid(),
      supportedLanguages,
    });
    write([...list, definition]);
    setPane({ kind: 'field', id: definition.id });
  };

  // A group is no field type, so it is written here rather than by a module of
  // its own. It starts empty, which is what makes room for the fields moved
  // into it, and Core takes it that way.
  const addGroup = (): void => {
    const group: FieldDefinitionGroup = {
      isGroup: true,
      id: uuid(),
      label: translatableDefault({ supportedLanguages, defaultValue: '' }),
      // No description at all rather than one that is blank in every language,
      // which is Core's own canonical "no description", as a field starts.
      description: null,
      fieldDefinitions: [],
    };
    write([...list, group]);
    setPane({ kind: 'group', id: group.id });
  };

  const changeType = (fieldType: FieldType): void => {
    if (chosen === undefined) {
      return;
    }
    const module = fieldModule({ fieldType });
    // The id is what Core matches a definition by, so the field keeps the
    // Values every Entry holds for it and the change is a type change rather
    // than a removal and an addition.
    const next = module.newDefinition({
      id: chosen.id,
      supportedLanguages,
    });
    // Everything every definition holds is kept, so a type change changes the
    // type and nothing else. Core takes `isDisabled` on every type, so it
    // needs no answer from the type the field becomes.
    replace({
      ...next,
      slug: chosen.slug,
      label: chosen.label,
      description: chosen.description,
      inputWidth: chosen.inputWidth,
      isDisabled: chosen.isDisabled,
    });
    // Required and Unique are carried over only where the new type leaves
    // either a choice, since Core pins both on a type that has none. They are
    // written by path rather than onto the definition, so a type whose schema
    // pins one is never handed the other field's answer.
    if (module.requiredNote?.(next) == null) {
      form.setValue(
        definitionPath<TFieldValues>(chosenPrefix, 'isRequired'),
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- This definition's own value, which react-hook-form cannot reduce from a path on an unresolved generic form.
        chosen.isRequired as never,
        { shouldDirty: true }
      );
    }
    if (owner === 'collection' && module.uniquenessNote?.(next) == null) {
      form.setValue(
        definitionPath<TFieldValues>(chosenPrefix, 'isUnique'),
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- This definition's own value, which react-hook-form cannot reduce from a path on an unresolved generic form.
        chosen.isUnique as never,
        { shouldDirty: true }
      );
    }
  };

  // Removing a definition also asks every other definition to forget it, which
  // only a slug field has to do. Each type's folder answers that, so this never
  // reads a field type. A group is removed with the fields inside it, so every
  // one of them is forgotten at once.
  //
  // The focus goes to the row that takes the removed one's place, else the one
  // before it, else Add field. The menu it was pressed in returns the focus
  // once it has closed, so the place is kept for it.
  const remove = (id: string): void => {
    const spot = spotOf(list, id);

    if (spot === undefined) {
      return;
    }
    const removed =
      'isGroup' in spot.found
        ? [spot.found.id, ...spot.found.fieldDefinitions.map((one) => one.id)]
        : [spot.found.id];
    const forget = (definition: FieldDefinition): FieldDefinition =>
      removed.reduce(
        (kept, gone) =>
          fieldModule(kept).withoutDefinition?.(kept, gone) ?? kept,
        definition
      );
    const staying =
      spot.group === undefined
        ? list.filter((candidate) => candidate.id !== id)
        : list.map((candidate) =>
            candidate.id === spot.group?.id && 'isGroup' in candidate
              ? {
                  ...candidate,
                  fieldDefinitions: candidate.fieldDefinitions.filter(
                    (member) => member.id !== id
                  ),
                }
              : candidate
          );

    // Where the row stood among the rows the list draws, a group's head
    // included, since the head is a row of its own that the focus can land on.
    focus.afterRemovalOnceClosed(rowIds(list).indexOf(id));
    write(
      staying.map((definition) =>
        'isGroup' in definition
          ? {
              ...definition,
              fieldDefinitions: definition.fieldDefinitions.map(forget),
            }
          : forget(definition)
      )
    );
    setPane((current) =>
      (current.kind === 'field' || current.kind === 'group') &&
      removed.includes(current.id)
        ? { kind: 'none' }
        : current
    );
  };

  /**
   * The one write every move goes through: the row leaves the list it was in
   * and lands in the list the target names, at the place it names.
   *
   * A group is offered only the Collection's own list, because Core lets no
   * group hold a group.
   */
  const moveTo = (id: string, target: MoveTarget): void => {
    const spot = spotOf(list, id);

    if (spot === undefined) {
      return;
    }
    const moved = spot.found;

    if ('isGroup' in moved && target.groupId !== null) {
      return;
    }
    // Taken out first, so the target's place is read on the list the drop
    // leaves behind, whichever list that is.
    const without =
      spot.group === undefined
        ? list.filter((candidate) => candidate.id !== id)
        : list.map((candidate) =>
            'isGroup' in candidate && candidate.id === spot.group?.id
              ? {
                  ...candidate,
                  fieldDefinitions: candidate.fieldDefinitions.filter(
                    (member) => member.id !== id
                  ),
                }
              : candidate
          );

    if (target.groupId === null) {
      const next = [...without];
      next.splice(target.index, 0, moved);
      write(next);
      return;
    }
    if ('isGroup' in moved) {
      return;
    }
    write(
      without.map((candidate) => {
        if ('isGroup' in candidate && candidate.id === target.groupId) {
          const members = [...candidate.fieldDefinitions];
          members.splice(target.index, 0, moved);

          return { ...candidate, fieldDefinitions: members };
        }
        return candidate;
      })
    );
  };

  const move = (activeId: string, overId: string): void => {
    const over = spotOf(list, overId);

    if (over === undefined || activeId === overId) {
      return;
    }
    moveTo(activeId, {
      groupId: over.group?.id ?? null,
      index: over.index,
    });
  };

  // Dragging is not the only way to reorder, as WCAG 2.1.1 and 2.5.7 ask. Both
  // ways go through the same helper, so there is one move path either way.
  const moveBy = (id: string, offset: number): void => {
    const spot = spotOf(list, id);

    if (spot === undefined) {
      return;
    }
    const siblings =
      spot.group === undefined ? list : spot.group.fieldDefinitions;
    const target = siblings[spot.index + offset];

    if (target === undefined) {
      return;
    }
    move(id, target.id);
  };

  const moveInto = (id: string, groupId: string): void => {
    const group = spotOf(list, groupId)?.found;

    if (group === undefined || 'isGroup' in group === false) {
      return;
    }
    // After the fields it holds, so a field moved in lands where it was added.
    moveTo(id, { groupId, index: group.fieldDefinitions.length });
  };

  const moveOut = (id: string): void => {
    const spot = spotOf(list, id);

    if (spot === undefined || spot.group === undefined) {
      return;
    }
    // Right after the group it was in, so the field stays where it was read.
    // Its own list is the group's, so taking it out shifts nothing above.
    moveTo(id, { groupId: null, index: spot.groupIndex + 1 });
  };

  return {
    list,
    chosen,
    chosenPrefix,
    chosenGroup,
    chosenGroupPrefix,
    place,
    isAddingField: pane.kind === 'types',
    choose: (id) => {
      const spot = spotOf(list, id)?.found;

      if (spot === undefined) {
        return;
      }
      setPane({ kind: 'isGroup' in spot ? 'group' : 'field', id });
    },
    addField: () => setPane({ kind: 'types' }),
    close: () => setPane({ kind: 'none' }),
    add,
    addGroup,
    changeType,
    remove,
    focus,
    moveBy,
    move,
    moveTo,
    moveInto,
    moveOut,
  };
}
