import { useRender } from '@base-ui/react/use-render';
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useDroppable,
  useSensor,
  useSensors,
  type Announcements,
  type DraggableAttributes,
  type DraggableSyntheticListeners,
  type DragEndEvent,
  type DragOverEvent,
  type ScreenReaderInstructions,
  type UniqueIdentifier,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
  type SortingStrategy,
} from '@dnd-kit/sortable';
import { CSS, isKeyboardEvent, useCombinedRefs } from '@dnd-kit/utilities';
import { Trans, useLingui } from '@lingui/react/macro';
import { GripVerticalIcon } from 'lucide-react';
import * as React from 'react';

import { Button } from '@renderer/components/ui/button';
import { type MoveTarget } from '@renderer/hooks/useDefinitionsEditor';
import { usePrefersReducedMotion } from '@renderer/hooks/usePrefersReducedMotion';
import { cn } from '@renderer/lib/utils';

// Dragging a row of a list to another place, for the fields a Collection
// defines: one drag that holds the Collection's own list and the fields inside
// each of its groups.
//
// Every word it says comes from the message catalog, which dnd-kit's own
// announcements do not: they read a row's id aloud in English. The place a row
// would land is named the way ci writes it, such as "in the field group
// Address, 2 of 3".
//
// Where the dragged row would land is the one thing a drag holds, and the rows
// are drawn from it. One drop is one write, through the `onMove` the list hands
// in, so a drag that is cancelled changes nothing at all.
//
// See contributing/renderer/forms.md#a-collections-settings.

/** One field, as the drag reads it. */
export interface SortableField {
  id: string;
  /** How the announcements name it, which is the label it carries. */
  label: string;
}

/** One row of the list: a field, or a field group with the fields in it. */
export interface SortableRow extends SortableField {
  /** The fields inside it, which is what makes this row a group. */
  fields?: SortableField[] | undefined;
}

/**
 * The id the area inside one group is registered under, so an empty group can
 * take a drop at all: it draws no row a drop could land on.
 */
function insideId(groupId: string): string {
  // An id dnd-kit pairs up, which nobody reads as words.
  // eslint-disable-next-line lingui/no-unlocalized-strings
  return `inside-${groupId}`;
}

/** The rows one list holds: the Collection's own, or one group's fields. */
function listIn(rows: SortableRow[], groupId: string | null): SortableField[] {
  if (groupId === null) {
    return rows;
  }

  return rows.find((row) => row.id === groupId)?.fields ?? [];
}

/** Which list the row with this id sits in, or `undefined` where it is gone. */
function listOf(rows: SortableRow[], id: string): string | null | undefined {
  if (rows.some((row) => row.id === id)) {
    return null;
  }

  return rows.find(
    (row) => row.fields?.some((field) => field.id === id) === true
  )?.id;
}

/** Where the row with this id stands, as the target a drop writes. */
function placeOf(rows: SortableRow[], id: string): MoveTarget | null {
  const groupId = listOf(rows, id);

  if (groupId === undefined) {
    return null;
  }
  const index = listIn(rows, groupId).findIndex((row) => row.id === id);

  return index === -1 ? null : { groupId, index };
}

/**
 * The same rows with one of them taken out of its list and put where the
 * target says, which is the list as the drop would leave it.
 *
 * It reads the target the way the write does: taken out first, so the place
 * the target names is the place the row ends up in.
 */
function rowsWithMove(
  rows: SortableRow[],
  id: string,
  target: MoveTarget
): SortableRow[] {
  const moved =
    rows.find((row) => row.id === id) ??
    rows.flatMap((row) => row.fields ?? []).find((field) => field.id === id);

  if (moved === undefined) {
    return rows;
  }
  const without = rows
    .filter((row) => row.id !== id)
    .map((row) =>
      row.fields === undefined
        ? row
        : { ...row, fields: row.fields.filter((field) => field.id !== id) }
    );

  if (target.groupId === null) {
    const next = [...without];
    next.splice(target.index, 0, moved);

    return next;
  }
  // Core lets no group hold a group, so a group stays where it is rather than
  // being drawn somewhere it could never land.
  if ('fields' in moved) {
    return rows;
  }

  return without.map((row) => {
    if (row.id !== target.groupId || row.fields === undefined) {
      return row;
    }
    const fields = [...row.fields];
    fields.splice(target.index, 0, moved);

    return { ...row, fields };
  });
}

/**
 * The rows move nothing, which is what the list a drag has drawn a row into
 * asks of dnd-kit: the rows around the place it would land have given way by
 * standing where the drop leaves them, and the displacement dnd-kit reads off
 * the row the drop is over would move them one place further again.
 */
const stays: SortingStrategy = () => ({ x: 0, y: 0, scaleX: 1, scaleY: 1 });

/** What every row of one drag reads off the drag it is part of. */
const DragScope = React.createContext<{
  /** Whether what is dragged may go inside a group, which a group may not. */
  entersGroups: boolean;
  /** The group the dragged row would land in, and `null` where that is none. */
  entering: string | null;
  /**
   * The rows as they stand, which is not what the drag draws while a row is
   * drawn in another list than its own.
   */
  rows: SortableRow[];
}>({ entersGroups: true, entering: null, rows: [] });

/**
 * The one `useSortable` of a row, which its grip takes rather than calling for
 * itself.
 *
 * dnd-kit keeps one node per draggable id, so a second `useSortable` on the
 * same id replaces the row's own element with the grip's and takes the row out
 * of the drag again when the grip goes. The grip is the row's activator, which
 * is also what the focus goes back to after a drop from the keyboard.
 */
const RowDrag = React.createContext<{
  attributes: DraggableAttributes;
  listeners: DraggableSyntheticListeners;
  setActivatorNodeRef: (element: HTMLElement | null) => void;
  /** What a row whose head is the drop target registers that head with. */
  headRef: (element: HTMLElement | null) => void;
} | null>(null);

/**
 * The head of a row, where a drop on the row is a drop on its head rather than
 * anywhere in it, see `DraggableComponent`.
 *
 * Outside a row it draws the head as it is, which is how a group is drawn
 * where nothing is dragged at all.
 */
function DragHead({
  children,
}: {
  /** The head itself. It takes the ref, so it has to be one element. */
  children: React.ReactElement;
}): React.ReactElement {
  const drag = React.useContext(RowDrag);

  return useRender({
    render: children,
    ...(drag === null ? {} : { ref: drag.headRef }),
  });
}

function DragHandle({
  className,
}: {
  className?: string;
}): React.ReactElement | null {
  const drag = React.useContext(RowDrag);

  // Nothing to drag outside a row, which only a row draws.
  if (drag === null) {
    return null;
  }

  return (
    <Button
      ref={drag.setActivatorNodeRef}
      {...drag.attributes}
      {...drag.listeners}
      Icon={GripVerticalIcon}
      variant="secondary"
      size="icon"
      className={cn('hover:cursor-grab', className)}
    >
      <span className="sr-only">
        <Trans>Drag to reorder</Trans>
      </span>
    </Button>
  );
}

function DraggableComponent({
  id,
  children,
  className,
  dropOnHead = false,
  insideGroup = false,
}: {
  id: string;
  // The row to drag. It takes the drag props, so it has to be one element.
  children: React.ReactElement;
  className?: string;
  /**
   * Whether a drop on this row is a drop on its head rather than anywhere in
   * it, which a field group needs: its own box holds the rows inside it, so a
   * drop over one of those would read as a drop on the group itself. The whole
   * of it still moves and is measured as one row, which is what gives way.
   */
  dropOnHead?: boolean;
  /** Whether this row stands inside a group rather than in the list itself. */
  insideGroup?: boolean;
}): React.ReactElement {
  const { t } = useLingui();
  const prefersReducedMotion = usePrefersReducedMotion();
  const { entersGroups } = React.useContext(DragScope);
  const {
    attributes,
    listeners,
    setActivatorNodeRef,
    setDraggableNodeRef,
    setDroppableNodeRef,
    transform,
    transition,
    setNodeRef,
    isDragging,
  } = useSortable({
    id,
    // While a group is dragged nothing inside a group is a target at all,
    // since Core lets no group hold a group. This and the same on a group's
    // inside are where that is said: dnd-kit offers collision detection the
    // targets that are left, and `sortableKeyboardCoordinates` steps between
    // those same ones, so neither the pointer nor a key reaches a place
    // inside a group and nothing filters the targets a second time.
    disabled: {
      draggable: false,
      droppable: insideGroup && entersGroups === false,
    },
    // What a screen reader calls this, which dnd-kit otherwise words itself in
    // English.
    attributes: { roleDescription: t`draggable` },
    // A row that gives way moves in dnd-kit's own 200 ms, and stands where it
    // ends up at once where less motion was asked for, as ci asks of every
    // part. No transition at all is how dnd-kit itself drops that movement,
    // and the style it hands back is written on the row right below.
    ...(prefersReducedMotion ? { transition: null } : {}),
  });
  // A group's head is the row dnd-kit knows: what a drop on the group pairs
  // up with, and what every other row is measured against. Its own box holds
  // the rows inside it, so measuring that would have dnd-kit pair a 205 px
  // group up against heads of 37 px, which leaves places in the list a group
  // cannot be dragged to at all. The whole of it still moves, since the style
  // below is written on the row itself.
  const headRef = useCombinedRefs(setDroppableNodeRef, setDraggableNodeRef);
  const drag = React.useMemo(
    () => ({
      attributes,
      listeners,
      setActivatorNodeRef,
      headRef,
    }),
    [attributes, listeners, setActivatorNodeRef, headRef]
  );
  const rendered = useRender({
    render: children,
    ...(dropOnHead ? {} : { ref: setNodeRef }),
    props: {
      'data-dragging': isDragging,
      className: cn(
        'relative z-0 data-[dragging=true]:z-10 data-[dragging=true]:opacity-80',
        className
      ),
      style: {
        // The move alone, never the scale dnd-kit hands back with it: without
        // an overlay the row itself carries this style, and that scale is the
        // size of whatever the drag is over, which would squash a row of
        // another height to it. ci asks that the lifted row stay as built.
        transform: CSS.Translate.toString(transform),
        transition: transition,
      },
    },
  });

  return <RowDrag value={drag}>{rendered}</RowDrag>;
}

/**
 * The fields inside one group, as a list of their own with a drop area around
 * them.
 *
 * The area is what an empty group takes a drop on, and it marks the group a
 * field would enter, as ci asks: the 1 px ring in the input color around the
 * group's inside, rather than a surface, which would not reach WCAG 1.4.11.
 * It is a drop target only while the group itself holds no field, so an arrow
 * key steps from row to row rather than onto an area the rows already cover.
 */
function SortableGroupFields({
  groupId,
  fields,
  className,
  children,
}: {
  groupId: string;
  /** The fields the group holds, in the order the drag draws them. */
  fields: { id: string }[];
  className?: string;
  children: React.ReactNode;
}): React.ReactElement {
  const { entersGroups, entering, rows } = React.useContext(DragScope);
  const { setNodeRef } = useDroppable({
    id: insideId(groupId),
    // A group that holds a row of its own is reached by that row, and no group
    // at all takes a group. Which fields the group holds is read off the rows
    // as they stand rather than off the ones the drag draws, so drawing the
    // dragged row in here leaves the area it would land on standing.
    disabled: listIn(rows, groupId).length > 0 || entersGroups === false,
  });
  // A field already in this group is not entering it, so nothing is marked
  // while its own rows give way around it.
  const wouldEnter = entering === groupId;

  return (
    <SortableContext
      items={fields}
      strategy={wouldEnter ? stays : verticalListSortingStrategy}
    >
      <div
        ref={setNodeRef}
        data-slot="field-group-inside"
        data-would-enter={wouldEnter}
        className={cn(
          'rounded-md',
          wouldEnter ? 'ring-1 ring-input' : null,
          className
        )}
      >
        {children}
      </div>
    </SortableContext>
  );
}

function SortableFieldArray({
  children,
  items,
  onMove,
  canEnterGroup,
}: {
  /** The rows as the drag draws them, which is where a dragged row would land. */
  children: (rows: SortableRow[]) => React.ReactNode;
  /** The rows to reorder, each with the fields it holds where it is a group. */
  items: SortableRow[];
  /** Writes one move, which is what a drop comes down to. */
  onMove: (id: string, target: MoveTarget) => void;
  /** Whether this row may go inside a group, which a group may not. */
  canEnterGroup: (id: string) => boolean;
}): React.ReactElement {
  const { t } = useLingui();
  // The row a drag holds, with where it would land while that is another list
  // than its own, and nothing at all while no drag holds a row.
  //
  // It is written when a row crosses a list's edge and nowhere else, since a
  // step within one list is dnd-kit's own and a write per step of one would
  // have it measure the rows again under every render it brings.
  const [drag, setDrag] = React.useState<{
    id: string;
    landing: MoveTarget | null;
    /**
     * Where dnd-kit's own collision box for the drag stood when that landing
     * was read, on both axes, see `handleDragOver`.
     */
    at: { left: number; top: number } | null;
  } | null>(null);
  // The landing the last `onDragOver` left the drag with, which the words
  // read: dnd-kit asks for them in the render the state is written from, where
  // the state is still the one before, and hands them no move of the person's
  // own to read a landing against, see `boxOf`. It is cleared with the state,
  // so the two have one lifetime.
  const decided = React.useRef<{
    id: string;
    landing: MoveTarget | null;
  } | null>(null);
  // The rows as the drag draws them: a row that would land in another list is
  // drawn in that list, so the row and the rows it would stand among are in
  // one `SortableContext`. dnd-kit reads the transform that makes a row give
  // way off that one context, and across an edge it has no index for either
  // side, so nothing moves at all and the lifted row stands still.
  //
  // Drawing it there is the rows giving way, so while one is drawn in another
  // list no row is moved by a transform on top of that, see `stays`.
  //
  // Where it lands and what it says are read off the rows as they stand, so
  // what a drop writes is the place that was announced. A group that holds no
  // field is the one list a row is not drawn into, see `intoAnEmptyGroup`
  // below and contributing/renderer/forms.md#a-collections-settings.
  const landing = drag?.landing ?? null;
  // The group the dragged row would land in, while that is not the list it
  // came from, which is the group the drag marks.
  const entering = landing === null ? null : landing.groupId;
  // A group that holds no field is not drawn into, because the layout that
  // would follow disagrees with the one the landing was read off: the row
  // grows the group's inside to its own height and closes the place it came
  // from above it, so the area and the row after the group each end up under
  // the pointer in the other's layout, and the two answers write each other
  // until React gives up. The group keeps its one sentence under the ring
  // instead, which is the whole of what an empty group shows.
  //
  // While such a landing stands no row of the dragged row's own list carries a
  // transform, the lifted row included, because dnd-kit has no index for that
  // area in that `SortableContext`. That is what the loop costs, rather than
  // something to answer by drawing the row in again.
  const intoAnEmptyGroup =
    landing !== null &&
    landing.groupId !== null &&
    listIn(items, landing.groupId).length === 0;
  const drawn =
    drag === null || landing === null || intoAnEmptyGroup
      ? items
      : rowsWithMove(items, drag.id, landing);
  // One object per render, built here rather than in the element below, which
  // is where `react/jsx-no-constructed-context-values` wants it. It holds
  // while the rows and the group check stand, which the group check does. The
  // rows are built from labels the editor reads fresh on every render, so a
  // render of the editor still changes this, see
  // forms/field-definitions-editor.tsx.
  const dragScope = React.useMemo(
    () => ({
      entersGroups: drag === null || canEnterGroup(drag.id),
      entering,
      rows: items,
    }),
    [drag, canEnterGroup, entering, items]
  );
  const sensors = useSensors(
    useSensor(MouseSensor, {}),
    useSensor(TouchSensor, {}),
    // Without the sortable's own coordinates an arrow key moves the row by a
    // fixed 25 px, which says nothing about the list it is in.
    //
    // The pane scrolls along where a step would take the row outside its
    // view, at once rather than smooth, as ci asks of a part that moves, so
    // every key steps the drag rather than being swallowed by a scroll still
    // running.
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      scrollBehavior: 'auto',
    })
  );

  /** Where the row the drop is over would put what is dragged. */
  function targetOf(overId: string): MoveTarget | null {
    const top = items.findIndex((row) => row.id === overId);

    if (top !== -1) {
      // A group's head belongs to the Collection's own list, so a field
      // dropped on it lands before or after the group rather than inside it.
      return { groupId: null, index: top };
    }
    for (const row of items) {
      if (row.fields === undefined) {
        continue;
      }
      if (insideId(row.id) === overId) {
        return { groupId: row.id, index: row.fields.length };
      }
      const inside = row.fields.findIndex((field) => field.id === overId);

      if (inside !== -1) {
        return { groupId: row.id, index: inside };
      }
    }

    return null;
  }

  /** The label of the row with this id, which names it in a sentence. */
  function labelOf(id: string): string {
    const row = items.find((candidate) => candidate.id === id);

    if (row !== undefined) {
      return row.label;
    }
    for (const candidate of items) {
      const field = candidate.fields?.find((one) => one.id === id);

      if (field !== undefined) {
        return field.label;
      }
    }

    return '';
  }

  /** Where a row would land, in the words ci gives the announcements. */
  function placeWords(
    activeId: string,
    target: MoveTarget | null
  ): string | null {
    if (target === null) {
      return null;
    }
    const at = target.index + 1;
    // The list as it stands once the row has landed in it, so a field moving
    // into a group is counted among the fields it joins.
    const count =
      listIn(items, target.groupId).length +
      (listOf(items, activeId) === target.groupId ? 0 : 1);

    if (target.groupId === null) {
      return t`among the fields, ${at} of ${count}`;
    }
    const group = items.find((row) => row.id === target.groupId);

    if (group === undefined) {
      return null;
    }
    const name = group.label;

    return t`in the field group ${name}, ${at} of ${count}`;
  }

  /** What the row being dragged is called, and where it would land. */
  function said(
    activeId: string,
    target: MoveTarget | null
  ): {
    name: string;
    place: string | null;
  } {
    return {
      name: labelOf(activeId),
      place: placeWords(activeId, target),
    };
  }

  const announcements: Announcements = {
    onDragStart: ({ active }) => {
      const id = String(active.id);
      const { name, place } = said(id, placeOf(items, id));

      return place === null
        ? t`Picked up ${name}.`
        : t`Picked up ${name}, ${place}.`;
    },
    onDragOver: ({ active, over }) => {
      // Over itself, which is where a drag starts and where it stands once the
      // row is drawn where it would land, nothing would change, so the words
      // of the pickup stand rather than being said again. dnd-kit reads this
      // region out on every change.
      if (over !== null && over.id === active.id) {
        return undefined;
      }
      const id = String(active.id);
      // Where this `over` would leave the row, off the landing it leaves the
      // drag with, which is what the ring marks and what a drop then writes,
      // so somebody who hears this and somebody who sees the ring are told the
      // same place.
      const { name, place } = said(
        id,
        placeOfDrop(
          id,
          over,
          decided.current?.id === id ? decided.current.landing : null
        )
      );

      return place === null
        ? t`${name} would stay where it is.`
        : t`${name} would go ${place}.`;
    },
    onDragEnd: ({ active, over }) => {
      const id = String(active.id);
      const { name, place } = said(id, landedAt(id, over));

      return place === null
        ? t`${name} stays where it is.`
        : t`${name} is now ${place}.`;
    },
    onDragCancel: ({ active }) => {
      const name = labelOf(String(active.id));

      return t`Moving ${name} was stopped. It stays where it was.`;
    },
  };
  const screenReaderInstructions: ScreenReaderInstructions = {
    draggable: t`Press space or enter to pick this up. Use the arrow keys to choose where it goes, then press space or enter to drop it. Press escape to stop.`,
  };

  /**
   * Where a drop leaves the dragged row, given the landing a drag holds: the
   * landing itself, and the place the `over` names while it holds none.
   *
   * The landing is the one truth of a drag, because it is what the ring marks
   * and what the announcements say. dnd-kit's `over` can stand on the row
   * after a group while the landing is that group's inside, see
   * `landingAfter`, so reading the `over` instead would write a place the drag
   * never showed. A drag that holds no landing has its row in its own list,
   * and there the `over` is the place.
   */
  function placeOfDrop(
    activeId: string,
    over: { id: UniqueIdentifier } | null,
    held: MoveTarget | null
  ): MoveTarget | null {
    if (held !== null) {
      return held;
    }
    if (over === null || String(over.id) === activeId) {
      return null;
    }

    return targetOf(String(over.id));
  }

  /** Where a drop leaves the dragged row, off the landing the drag holds now. */
  function landedAt(
    activeId: string,
    over: { id: UniqueIdentifier } | null
  ): MoveTarget | null {
    return placeOfDrop(
      activeId,
      over,
      drag?.id === activeId ? drag.landing : null
    );
  }

  /** Where the dragged row would land, as the `over` of one moment reads it. */
  function landingFor(
    activeId: string,
    over: { id: UniqueIdentifier } | null
  ): MoveTarget | null {
    // Over the row itself nothing would change, so what the drag holds stands:
    // the row it draws in another list is over itself as soon as it is drawn
    // there.
    if (over === null || String(over.id) === activeId) {
      return drag?.id === activeId ? drag.landing : null;
    }
    return targetOf(String(over.id));
  }

  /**
   * Where the person has moved this drag to in the list, which the two sensors
   * measure differently.
   *
   * A pointer moves it by the translate alone, so a pointer is read against
   * the box dnd-kit ranks its collisions against, the row's place as it was
   * picked up plus that translate. The pane's own auto-scroll under a pointer
   * that rests is dnd-kit moving the list rather than the person moving the
   * drag, and that box does not follow it.
   *
   * A key moves it either by translating the row or, where the step would take
   * the row outside the pane, by scrolling the pane under a standing box and
   * returning before `handleMove` (`core.esm.js:1275`, `:1286`). So a key is
   * read against the row's place plus dnd-kit's own `delta`, which is that
   * translate and the scroll since the pickup.
   *
   * Drawing the row somewhere else moves its place and the translate that
   * follows it by the same step, so both stand still while the person does.
   */
  function boxOf(event: DragOverEvent): { left: number; top: number } | null {
    const { active, activatorEvent, delta } = event;

    if (isKeyboardEvent(activatorEvent)) {
      const node = active.rect.current.initial;

      return node === null
        ? null
        : { left: node.left + delta.x, top: node.top + delta.y };
    }
    const box = active.rect.current.translated;

    return box === null ? null : { left: box.left, top: box.top };
  }

  /**
   * The landing one `over` leaves the drag with, which is the state it holds,
   * the group the ring marks and the place the words say.
   *
   * `handleDragOver` is the one caller, and what it decides is what the words
   * read, because dnd-kit says them in the render the state is written from,
   * where the state itself is still the one before.
   */
  function landingAfter(event: DragOverEvent): MoveTarget | null {
    const { active, over } = event;
    const id = String(active.id);
    const held = drag?.id === id ? drag.landing : null;
    const target = landingFor(id, over);
    const at = boxOf(event);

    if (target === null) {
      return held;
    }
    // A landing is what the person pointed at, so it is read again only once
    // they have moved the drag through the list, on either axis, since
    // `closestCenter` ranks on both and a group's inside is inset from a row's
    // full width, and by a key that scrolls the pane as much as by one that
    // translates the row, see `boxOf`. Drawing a row where
    // it would land moves the rows it lands among, which hands dnd-kit another
    // row to be over, and taking that for a move would have the two answers
    // write each other until React gives up: the place after a group and the
    // inside of one are near enough that each layout names the other.
    if (
      at !== null &&
      drag !== null &&
      drag.id === id &&
      drag.at !== null &&
      drag.at.left === at.left &&
      drag.at.top === at.top
    ) {
      return held;
    }

    // Drawn in another list while it would land in one, and back in its own
    // the moment it would land there again.
    return target.groupId === listOf(items, id) ? null : target;
  }

  function handleDragOver(event: DragOverEvent): void {
    const id = String(event.active.id);
    const next = landingAfter(event);

    decided.current = { id, landing: next };
    if (
      next?.groupId !== landing?.groupId ||
      next?.index !== landing?.index ||
      drag?.id !== id
    ) {
      setDrag({ id, landing: next, at: boxOf(event) });
    }
  }

  // The one write of a drag, so Escape and a drop back where it started
  // change nothing.
  function handleDragEnd(event: DragEndEvent): void {
    const { active, over } = event;
    const id = String(active.id);
    const target = landedAt(id, over);
    const from = placeOf(items, id);

    decided.current = null;
    setDrag(null);
    if (
      target === null ||
      from === null ||
      (target.groupId === from.groupId && target.index === from.index)
    ) {
      return;
    }
    onMove(id, target);
  }

  return (
    <DndContext
      accessibility={{ announcements, screenReaderInstructions }}
      // The row whose middle is nearest, over dnd-kit's own default of the
      // first rectangle the dragged row overlaps, which says nothing while a
      // row stands over two of them. Which rows it is offered is the drop
      // targets a row has, and that is where a group is kept out of a group.
      collisionDetection={closestCenter}
      onDragStart={({ active }) => {
        decided.current = { id: String(active.id), landing: null };
        setDrag({ id: String(active.id), landing: null, at: null });
      }}
      onDragOver={handleDragOver}
      onDragEnd={handleDragEnd}
      onDragCancel={() => {
        decided.current = null;
        setDrag(null);
      }}
      sensors={sensors}
    >
      <DragScope value={dragScope}>
        <SortableContext
          items={drawn}
          strategy={drawn === items ? verticalListSortingStrategy : stays}
        >
          {children(drawn)}
        </SortableContext>
      </DragScope>
    </DndContext>
  );
}

export {
  DraggableComponent,
  DragHandle,
  DragHead,
  SortableFieldArray,
  SortableGroupFields,
};
