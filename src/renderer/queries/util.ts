import { errorLogAttributes } from '@root/src/shared/logError';
import {
  mutationOptions,
  type DefaultError,
  type MutationFunction,
  type MutationFunctionContext,
  type UseMutationOptions,
} from '@tanstack/react-query';
import { toast } from 'sonner';

import {
  objectTypeSchema,
  z,
  type BaseFile,
  type PaginatedList,
} from '@elek-io/core';

const logableMutationMetaSchema = z.object({
  method: z.enum([
    // CRUD
    'create',
    'update',
    'delete',
    'clone',
    // User and Assets
    'set',
    'save',
    // Git remote
    'synchronize',
    // Releases
    'release',
    // API Lifecycle
    'start',
    'stop',
  ]),
  objectType: z.enum([...objectTypeSchema.options, 'api', 'user', 'report']),
});
type LogableMutationMeta = z.infer<typeof logableMutationMetaSchema>;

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
 * The display of a notification depends on the availability of the meta object with
 * method and objectType keys, which is enforced here too.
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
    onSuccess: originalOnSuccess,
    toasts,
    ...mutationOnlyOptions
  } = options;

  return mutationOptions({
    ...mutationOnlyOptions,
    throwOnError: true,
    onSuccess: async (data, variables, result, context) => {
      const logableMutationMeta = logableMutationMetaSchema.safeParse(
        context.meta
      );

      if (logableMutationMeta.success === false) {
        await window.ipc.core.logger.error({
          source: 'desktop',
          message: 'Detected mutation without meta',
          meta: errorLogAttributes(logableMutationMeta.error),
        });
      } else {
        // Before `originalOnSuccess` below, so a delete's sentence reads the
        // object it removed out of the cache as that handler found it.
        if (toasts.success !== null) {
          toast.success(toasts.success(data, variables, context));
        }

        await window.ipc.core.logger.info({
          source: 'desktop',
          message: `Successfully ran ${logableMutationMeta.data.method} on ${logableMutationMeta.data.objectType}`,
          meta: mutationLogAttributes(logableMutationMeta.data),
        });
      }

      // Awaited, so a mutation resolves only once its own onSuccess is done.
      // A caller that awaits `mutateAsync` and then navigates or closes a
      // dialog can rely on the cache being up to date, and a rejection here
      // reaches the mutation instead of becoming an unhandled rejection.
      await originalOnSuccess(data, variables, result, context);
    },
    onError: async (error, variables, _result, context) => {
      const logableMutationMeta = logableMutationMetaSchema.safeParse(
        context.meta
      );

      if (logableMutationMeta.success === false) {
        await window.ipc.core.logger.error({
          source: 'desktop',
          message: 'Detected mutation without meta',
          meta: errorLogAttributes(error),
        });
      } else {
        toast.error(toasts.error(variables));

        await window.ipc.core.logger.error({
          source: 'desktop',
          message: `Failed to run ${logableMutationMeta.data.method} on ${logableMutationMeta.data.objectType}`,
          meta: {
            ...mutationLogAttributes(logableMutationMeta.data),
            ...errorLogAttributes(error),
          },
        });
      }
    },
  });
}

/**
 * Helper function to merge an object into a paginated list.
 *
 * Used in mutation onSuccess handlers to update list caches when
 * an individual object is created or updated.
 */
export function mergeListWithObject<T extends BaseFile>(
  oldList: PaginatedList<T> | undefined,
  object: T,
  method?: 'update' | 'delete'
): PaginatedList<T> {
  if (!oldList) {
    // No list exists yet, create a new one with just the object. Nothing was
    // read, so nothing could fail to read either.
    return {
      total: 1,
      limit: 0,
      offset: 0,
      list: [object],
      unreadable: [],
    };
  }

  if (oldList.list.find((oldObject) => oldObject.id === object.id)) {
    if (method === undefined) {
      throw new Error(
        'mergeListWithObject: method must be provided when object exists in the list'
      );
    }

    if (method === 'update') {
      // Object exists in the list, update it
      return {
        ...oldList,
        list: oldList.list.map((oldObject) => {
          if (oldObject.id === object.id) {
            return object;
          }
          return oldObject;
        }),
      };
    } else {
      // Object exists in the list, remove it. What the list could not read
      // is carried over, because a write to one object says nothing about the
      // files Core failed to read.
      return {
        total: oldList.total - 1,
        limit: oldList.limit,
        offset: oldList.offset,
        list: oldList.list.filter((oldObject) => oldObject.id !== object.id),
        unreadable: oldList.unreadable,
      };
    }
  } else {
    // Object does not exist in the list, add it
    return {
      total: oldList.total + 1,
      limit: oldList.limit,
      offset: oldList.offset,
      list: [...oldList.list, object],
      unreadable: oldList.unreadable,
    };
  }
}
