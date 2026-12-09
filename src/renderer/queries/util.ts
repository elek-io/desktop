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
    // elek.io Cloud account
    'signUp',
    'signIn',
    'signOut',
  ]),
  objectType: z.enum([
    ...objectTypeSchema.options,
    'api',
    'user',
    'report',
    'account',
  ]),
  /**
   * Replaces the generic success toast and log line with the app's own copy,
   * or turns the toast off with `false` when the page says what happened.
   */
  successToast: z.union([z.string(), z.literal(false)]).optional(),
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
 * `toasts` replaces the text both notifications are built from, for a mutation
 * whose outcome needs to be said in words rather than as `{method} {objectType}`.
 * Without it the generated text is used, so an existing mutation reads the same.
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
  toasts?: {
    success: (data: TData) => string;
    error: string;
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
        const { method, objectType, successToast } = logableMutationMeta.data;

        // `toasts` builds the text from the mutation's data, `successToast` is
        // a fixed line, or `false` where the page itself says what happened.
        if (successToast !== false) {
          toast.success(
            toasts
              ? toasts.success(data)
              : (successToast ?? `${method} ${objectType}`)
          );
        }

        await window.ipc.core.logger.info({
          source: 'desktop',
          message:
            typeof successToast === 'string'
              ? successToast
              : `Successfully ran ${method} on ${objectType}`,
          meta: mutationLogAttributes(logableMutationMeta.data),
        });
      }

      // Awaited, so a mutation resolves only once its own onSuccess is done.
      // A caller that awaits `mutateAsync` and then navigates or closes a
      // dialog can rely on the cache being up to date, and a rejection here
      // reaches the mutation instead of becoming an unhandled rejection.
      await originalOnSuccess(data, variables, result, context);
    },
    onError: async (error, _variables, _result, context) => {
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
        toast.error(
          toasts
            ? toasts.error
            : `${logableMutationMeta.data.method} ${logableMutationMeta.data.objectType}`
        );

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
    // No list exists yet, create a new one with just the object
    return {
      total: 1,
      limit: 0,
      offset: 0,
      list: [object],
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
      // Object exists in the list, remove it
      return {
        total: oldList.total - 1,
        limit: oldList.limit,
        offset: oldList.offset,
        list: oldList.list.filter((oldObject) => oldObject.id !== object.id),
      };
    }
  } else {
    // Object does not exist in the list, add it
    return {
      total: oldList.total + 1,
      limit: oldList.limit,
      offset: oldList.offset,
      list: [...oldList.list, object],
    };
  }
}
