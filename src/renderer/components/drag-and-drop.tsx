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
  type CollisionDetection,
  type DraggableAttributes,
  type DraggableSyntheticListeners,
  type DragEndEvent,
  type ScreenReaderInstructions,
  type UniqueIdentifier,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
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
// One drop is one write, through the `onMove` the list hands in, so a drag
// that is cancelled changes nothing at all.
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
}): React.ReactElement {
  const { t } = useLingui();
  const prefersReducedMotion = usePrefersReducedMotion();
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
    // What a screen reader calls this, which dnd-kit otherwise words itself in
    // English.
    attributes: { roleDescription: t`draggable` },
    // A row that gives way moves in dnd-kit's own 200 ms, and stands where it
    // ends up at once where less motion was asked for, as ci asks of every
    // part. No transition at all is how dnd-kit itself drops that movement,
    // and the style it hands back is written on the row right below.
    ...(prefersReducedMotion ? { transition: null } : {}),
  });
  const drag = React.useMemo(
    () => ({
      attributes,
      listeners,
      setActivatorNodeRef,
      headRef: setDroppableNodeRef,
    }),
    [attributes, listeners, setActivatorNodeRef, setDroppableNodeRef]
  );
  const rendered = useRender({
    render: children,
    ref: dropOnHead ? setDraggableNodeRef : setNodeRef,
    props: {
      'data-dragging': isDragging,
      className: cn(
        'relative z-0 data-[dragging=true]:z-10 data-[dragging=true]:opacity-80',
        className
      ),
      style: {
        transform: CSS.Transform.toString(transform),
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
 * It is a drop target only while the group is empty, so an arrow key steps
 * from row to row rather than onto an area the rows already cover.
 */
function SortableGroupFields({
  groupId,
  fields,
  className,
  children,
}: {
  groupId: string;
  /** The fields the group holds, in the order it draws them. */
  fields: { id: string }[];
  className?: string;
  children: React.ReactNode;
}): React.ReactElement {
  const { active, isOver, over, setNodeRef } = useDroppable({
    id: insideId(groupId),
    disabled: fields.length > 0,
  });
  const holds = (row: { id: UniqueIdentifier } | null): boolean =>
    row !== null && fields.some((field) => field.id === String(row.id));
  // A field already in this group is not entering it, so nothing is marked
  // while its own rows give way around it. The over is one of its fields where
  // the group holds any, and the area itself where it is empty.
  const wouldEnter = holds(active) === false && (isOver || holds(over));

  return (
    <SortableContext items={fields} strategy={verticalListSortingStrategy}>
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
  children: React.ReactNode;
  /** The rows to reorder, each with the fields it holds where it is a group. */
  items: SortableRow[];
  /** Writes one move, which is what a drop comes down to. */
  onMove: (id: string, target: MoveTarget) => void;
  /** Whether this row may go inside a group, which a group may not. */
  canEnterGroup: (id: string) => boolean;
}): React.ReactElement {
  const { t } = useLingui();
  const sensors = useSensors(
    useSensor(MouseSensor, {}),
    useSensor(TouchSensor, {}),
    // Without the sortable's own coordinates an arrow key moves the row by a
    // fixed 25 px, which says nothing about the list it is in.
    //
    // A row that would land outside the pane's view is brought into it first,
    // which dnd-kit spends one arrow key on. That scroll is at once rather
    // than smooth, as ci asks of a part that moves, so the next arrow key
    // steps the drag rather than being swallowed by a scroll still running.
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      scrollBehavior: 'auto',
    })
  );

  /** Which list the row with this id sits in, or `undefined` where it is gone. */
  function listOf(id: string): string | null | undefined {
    if (items.some((row) => row.id === id)) {
      return null;
    }
    return items.find(
      (row) => row.fields?.some((field) => field.id === id) === true
    )?.id;
  }

  /** How many rows one list holds right now. */
  function rowsIn(groupId: string | null): number {
    if (groupId === null) {
      return items.length;
    }
    return items.find((row) => row.id === groupId)?.fields?.length ?? 0;
  }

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
      rowsIn(target.groupId) + (listOf(activeId) === target.groupId ? 0 : 1);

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
    overId: string | undefined
  ): {
    name: string;
    place: string | null;
  } {
    return {
      name: labelOf(activeId),
      place:
        overId === undefined ? null : placeWords(activeId, targetOf(overId)),
    };
  }

  const announcements: Announcements = {
    onDragStart: ({ active }) => {
      const { name, place } = said(String(active.id), String(active.id));

      return place === null
        ? t`Picked up ${name}.`
        : t`Picked up ${name}, ${place}.`;
    },
    onDragOver: ({ active, over }) => {
      // Over itself, which is where a drag starts, nothing would change, so
      // the words of the pickup stand rather than being said again. dnd-kit
      // reads this region out on every change.
      if (over !== null && over.id === active.id) {
        return undefined;
      }
      const { name, place } = said(
        String(active.id),
        over === null ? undefined : String(over.id)
      );

      return place === null
        ? t`${name} would stay where it is.`
        : t`${name} would go ${place}.`;
    },
    onDragEnd: ({ active, over }) => {
      const { name, place } = said(
        String(active.id),
        over === null ? undefined : String(over.id)
      );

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
  // A group holds no group, so a dragged group is offered the rows of the
  // Collection's own list and nothing inside a group.
  const collisionDetection: CollisionDetection = (args) => {
    if (canEnterGroup(String(args.active.id))) {
      return closestCenter(args);
    }
    const top = new Set(items.map((row) => row.id));

    return closestCenter({
      ...args,
      droppableContainers: args.droppableContainers.filter((container) =>
        top.has(String(container.id))
      ),
    });
  };

  // The one write of a drag, so Escape and a drop back where it started
  // change nothing.
  function handleDragEnd(event: DragEndEvent): void {
    const { active, over } = event;

    if (over === null || active.id === over.id) {
      return;
    }
    const target = targetOf(String(over.id));

    if (target === null) {
      return;
    }
    onMove(String(active.id), target);
  }

  return (
    <DndContext
      accessibility={{ announcements, screenReaderInstructions }}
      collisionDetection={collisionDetection}
      onDragEnd={handleDragEnd}
      sensors={sensors}
    >
      <SortableContext items={items} strategy={verticalListSortingStrategy}>
        {children}
      </SortableContext>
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
