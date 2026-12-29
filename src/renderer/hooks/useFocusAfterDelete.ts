import { useLayoutEffect, useRef, type RefObject } from 'react';

// Where the focus goes once Core has deleted what a row or a card stood for:
// the one that takes the deleted one's place, else the one before it, else the
// control that adds one, which is the last thing left inside the list.
//
// It is the same order `useListFocus` holds for every list in a form, and a
// hook of its own because these rows go only once Core has answered. A form's
// row goes as the handler removes it, so that hook is told how long the list
// was and waits for it to be drawn shorter. Here the delete comes back a whole
// navigation later, by which time the row may already be gone, so this one
// keeps where each row last stood and is told which one went.
//
// See contributing/renderer/forms.md#keeping-focus-after-a-row-is-removed.

export interface FocusAfterDelete {
  /**
   * Registers one row or card by the id it stands for, from its own `ref`.
   *
   * The rows are read in the order they stand in the document, so no list says
   * what it keys a row by.
   */
  register: (id: string, element: HTMLElement | null) => void;
}

/**
 * Takes the focus to where a deleted row stood, once the list is drawn without
 * it.
 *
 * `deleted` is what the delete answered, which the screen that deleted it says.
 * The place is held until the list no longer draws that row, so the focus never
 * lands on the row that is about to go, and `onPlaced` says it was taken, so
 * one delete places the focus once.
 */
export function useFocusAfterDelete({
  deleted,
  onPlaced,
  fallback,
}: {
  /** What was deleted, or `null` while nothing was. */
  deleted: string | null;
  /** Says the focus has been placed, which is what ends one removal. */
  onPlaced: () => void;
  /**
   * The control that adds a row, which takes the focus where the list is left
   * with none.
   */
  fallback: RefObject<HTMLElement | null>;
}): FocusAfterDelete {
  const elements = useRef(new Map<string, HTMLElement>());
  /**
   * Where each row last stood, which is kept after that row has gone: the
   * delete says which one went a render or more after the list dropped it, and
   * by then there is nothing left to read a place off. One number per row the
   * list has drawn, which is at most what it holds.
   */
  const places = useRef(new Map<string, number>());

  useLayoutEffect(() => {
    const drawn = [...elements.current.entries()]
      .filter(([, element]) => element.isConnected)
      .toSorted(([, one], [, other]) =>
        (one.compareDocumentPosition(other) &
          Node.DOCUMENT_POSITION_FOLLOWING) ===
        0
          ? 1
          : -1
      )
      .map(([id]) => id);

    drawn.forEach((id, at) => {
      places.current.set(id, at);
    });

    // Nothing was deleted, or the list still draws the row that was, which is
    // what the place waits for.
    if (deleted === null || drawn.includes(deleted)) {
      return;
    }

    const at = places.current.get(deleted);
    const next =
      at === undefined ? undefined : (drawn[at] ?? drawn[at - 1] ?? undefined);
    const row = next === undefined ? undefined : elements.current.get(next);

    (row ?? fallback.current)?.focus();
    onPlaced();
  });

  return useRef<FocusAfterDelete>({
    register: (id, element) => {
      if (element === null) {
        elements.current.delete(id);
        return;
      }
      elements.current.set(id, element);
    },
  }).current;
}
