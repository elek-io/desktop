// What one write leaves in a cached list of objects.
//
// Its own module beside `queries/util.ts`, which holds the write to the cache
// itself: this one imports nothing at run time, so a spec drives the merge in
// Node without a window, a QueryClient or a toast around it. See
// contributing/testing.md.
import type { BaseFile, PaginatedList } from '@elek-io/core';

/**
 * What one mutation wrote: the object a create, an update or a clone answered
 * with, or the id a delete took.
 *
 * A delete answers with nothing, so it names what went by its id rather than
 * carrying a stub object of one. The method is required, so no write reaches
 * the cache without saying what it was.
 */
export type CacheWrite<T extends BaseFile> =
  { method: 'create' | 'update'; object: T } | { method: 'delete'; id: string };

/**
 * The list one write leaves behind.
 *
 * A delete takes its object's row out and counts one down, whether the list
 * read that object or named it among the ones it could not read, so deleting a
 * Project whose files Core cannot read takes its card off the page too. A
 * delete of an object the list does not hold at all leaves the list as it is:
 * it used to add a row carrying only an id and count one up, which is what a
 * list read before a sync Core refused was left with.
 *
 * A create and an update write the object itself, in place where the list
 * already holds it and at the end where it does not. What the list could not
 * read is carried over either way, because a write to one object says nothing
 * about the files Core failed to read.
 */
export function mergeListWithObject<T extends BaseFile>(
  list: PaginatedList<T>,
  write: CacheWrite<T>
): PaginatedList<T> {
  if (write.method === 'delete') {
    const kept = list.list.filter((object) => object.id !== write.id);
    const keptUnreadable = list.unreadable.filter(
      (object) => object.id !== write.id
    );
    const wasHeld =
      kept.length !== list.list.length ||
      keptUnreadable.length !== list.unreadable.length;

    return wasHeld
      ? {
          ...list,
          total: list.total - 1,
          list: kept,
          unreadable: keptUnreadable,
        }
      : list;
  }

  const isInTheList = list.list.some((object) => object.id === write.object.id);

  return isInTheList
    ? {
        ...list,
        list: list.list.map((object) =>
          object.id === write.object.id ? write.object : object
        ),
      }
    : { ...list, total: list.total + 1, list: [...list.list, write.object] };
}
