import { errorLogAttributes } from '@root/src/shared/logError';
import {
  mutationOptions,
  type DataTag,
  type DefaultError,
  type MutationFunction,
  type MutationFunctionContext,
  type QueryClient,
  type QueryKey,
  type UseMutationOptions,
} from '@tanstack/react-query';
import { toast } from 'sonner';

import { logToCore } from '@renderer/lib/logToCore';
import {
  mergeListWithObject,
  type CacheWrite,
} from '@renderer/queries/listMerge';

import type { BaseFile, ObjectType, PaginatedList } from '@elek-io/core';

/**
 * What a mutation is, for the record it writes.
 *
 * Every mutation declares it in its own options, where it is typed, so it is
 * read from there rather than parsed back out of `context.meta` at run time.
 * A mutation without it does not compile, which is what the parse used to
 * answer at run time.
 */
type LogableMutationMeta = {
  method:
    // CRUD
    | 'create'
    | 'update'
    | 'delete'
    | 'clone'
    // A Project of an older major or minor
    | 'upgrade'
    // User and Assets
    | 'set'
    | 'save'
    // Git remote
    | 'synchronize'
    // Releases
    | 'release'
    // API Lifecycle
    | 'start'
    | 'stop'
    // An update of elek.io Desktop
    | 'install';
  objectType: ObjectType | 'api' | 'user' | 'report' | 'update';
};

/**
 * Which mutation a record is about, under the names Core declares for exactly
 * this (`elek.method`, `elek.object.type`), so one query answers it across both
 * sources.
 */
function mutationLogAttributes(
  meta: LogableMutationMeta
): Record<string, unknown> {
  return {
    'elek.method': meta.method,
    'elek.object.type': meta.objectType,
  };
}

/**
 * Custom mutation options wrapper with automatic display
 * of a toast notification whenever a mutation succeeds or fails
 *
 * This should be used for all mutations instead of the default `mutationOptions`.
 *
 * `meta` says which mutation a record is about. It is required and typed, so
 * every record is named from the options themselves rather than from what a
 * parse of `context.meta` finds at run time.
 *
 * `toasts` is required, and it is what the two notifications say. Each sentence
 * is written for the person in front of the app and read from the message
 * catalog when the toast shows, never built from the call, so no toast can read
 * as a method and an object. A mutation without it does not compile. A success
 * `null` is the one way out, for a change the person watches happen, which is
 * its own answer, and for one a caller runs several times over and says once
 * itself. A failure always has words.
 *
 * It adds `throwOnError: true` to propagate errors to the nearest error boundary (__root.tsx).
 *
 * Additionally it logs all mutations with Core to enable full E2E debugging.
 * A failure carries the error itself, not just which mutation failed, so the
 * record explains itself instead of having to be paired with Core's own by
 * timestamp.
 *
 * It deliberately logs neither `variables` nor `context`. `context` holds the
 * QueryClient, whose functions and circular references would fail the structured
 * clone and lose the log silently, and `variables` is the payload, which for an
 * Entry is the content the user wrote. Core never writes that to a log file and
 * neither do we.
 */
export function customMutationOptions<
  TData = unknown,
  TError = DefaultError,
  TVariables = void,
  TOnMutateResult = unknown,
>(options: {
  mutationFn: MutationFunction<TData, TVariables>;
  onSuccess: (
    data: TData,
    variables: TVariables,
    result: TOnMutateResult,
    context: MutationFunctionContext
  ) => Promise<unknown> | unknown;
  meta: LogableMutationMeta;
  toasts: {
    /**
     * What happened, named by what it happened to wherever there is a name to
     * read: out of the answer, or out of the cache where the answer carries
     * none.
     *
     * `context` carries the QueryClient, so content stored per language, such
     * as a Collection's name, is read in the language a screen reads it in
     * through `translateContentFromCache`. It is called before this mutation's
     * own `onSuccess`, so a delete, whose answer is empty, reads the object as
     * that handler found it.
     *
     * `null` where the change is its own answer, such as the app's words
     * changing language, so nothing says in a corner what somebody just
     * watched happen, and where one screen runs the mutation several times
     * over and says once what all of them did. ci keeps a toast for an outcome
     * nobody can see, and one of them for one action.
     */
    success:
      | ((
          data: TData,
          variables: TVariables,
          context: MutationFunctionContext
        ) => string)
      | null;
    /** What did not happen. It names no call, type, id or git output. */
    error: (variables: TVariables) => string;
  };
}): Omit<
  UseMutationOptions<TData, TError, TVariables, TOnMutateResult>,
  'mutationKey'
> {
  const {
    meta,
    onSuccess: originalOnSuccess,
    toasts,
    ...mutationOnlyOptions
  } = options;

  return mutationOptions({
    ...mutationOnlyOptions,
    meta,
    throwOnError: true,
    onSuccess: async (data, variables, result, context) => {
      // Before `originalOnSuccess` below, so a delete's sentence reads the
      // object it removed out of the cache as that handler found it.
      if (toasts.success !== null) {
        toast.success(toasts.success(data, variables, context));
      }

      await logToCore(
        'info',
        `Successfully ran ${meta.method} on ${meta.objectType}`,
        mutationLogAttributes(meta)
      );

      // Awaited, so a mutation resolves only once its own onSuccess is done.
      // A caller that awaits `mutateAsync` and then navigates or closes a
      // dialog can rely on everything that handler awaits, and a rejection
      // here reaches the mutation instead of becoming an unhandled rejection.
      // A handler that leaves a read to land behind the screen says so itself,
      // as the upgrade of a Project does in `options/projectOptions.ts`.
      await originalOnSuccess(data, variables, result, context);
    },
    onError: async (error, variables) => {
      toast.error(toasts.error(variables));

      await logToCore(
        'error',
        `Failed to run ${meta.method} on ${meta.objectType}`,
        {
          ...mutationLogAttributes(meta),
          ...errorLogAttributes(error),
        }
      );
    },
  });
}

/**
 * Writes what a mutation did into the cache: the object's own read, and the
 * list it belongs to.
 *
 * Every create, update, delete and clone calls this from its `onSuccess`, so
 * one place decides what a write does to the cache. The keys are the query
 * options' own, which carry the type of what they hold, so no caller shapes a
 * key or an object by hand.
 *
 * A delete empties the object's own read, through the query's own `reset`,
 * rather than writing `undefined` over it, which TanStack Query ignores, so
 * the deleted object stayed in the cache and its own address showed it again.
 * It is `reset` rather than `removeQueries`, because a query that is removed
 * is built again by the observer a screen that is still open holds, which
 * reads the deleted object from Core once more. A query that is reset keeps
 * its place with no data and starts no read of its own, so the next read of
 * that address goes to Core. A read of the same object at a commit hash is a
 * key of its own and stays, since the History still reads it.
 *
 * A list nobody read stays unwritten. A list of the one object a write touched
 * is not what Core holds, and the screen that mounts the list next would read
 * it as the whole one.
 */
export function writeToCache<T extends BaseFile>(
  client: QueryClient,
  keys: {
    read: DataTag<QueryKey, T, unknown>;
    list: DataTag<QueryKey, PaginatedList<T>, unknown>;
  },
  write: CacheWrite<T>
): void {
  if (write.method === 'delete') {
    client.getQueryCache().find({ queryKey: keys.read, exact: true })?.reset();
  } else {
    client.setQueryData(keys.read, write.object);
  }

  // An updater that answers `undefined` leaves the query alone, which is
  // TanStack Query's own way of writing nothing.
  client.setQueryData(keys.list, (list) =>
    list === undefined ? undefined : mergeListWithObject(list, write)
  );
}
