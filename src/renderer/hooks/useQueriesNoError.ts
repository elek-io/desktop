import {
  type DefaultError,
  type QueryKey,
  useQueries,
  type UseQueryOptions,
} from '@tanstack/react-query';

import type { UseQueryResultNoError } from './useQueryNoError';

/**
 * A wrapper around useQueries that ensures the correct types are returned,
 * since every read throws on error.
 *
 * This is the multi-query equivalent of `useQueryNoError`. It takes an array of query options
 * (all of the same type) and returns an array of results with the error state excluded.
 *
 * If any query has an error, it throws the first error found to the nearest error boundary.
 *
 * @see https://github.com/TanStack/query/discussions/6805
 *
 * @example
 * const results = useQueriesNoError(
 *   collections.map((c) => queryOptions.entries.list({ projectId, collectionId: c.id }))
 * );
 * const allPending = results.some((r) => r.isPending);
 * if (allPending) return <Loading />;
 * // Each result's data is now guaranteed to be defined
 */
export function useQueriesNoError<
  TQueryFnData = unknown,
  TError extends Error = DefaultError,
  TData = TQueryFnData,
  TQueryKey extends QueryKey = QueryKey,
>(
  options: Array<UseQueryOptions<TQueryFnData, TError, TData, TQueryKey>>
): Array<UseQueryResultNoError<TQueryFnData, TError, TData>> {
  const queries = useQueries({
    queries: options,
  });

  for (const query of queries) {
    if (query.isError) {
      // `useQueries` types the error of a list it was handed as a condition
      // over `TError`, which is an Error either way, so it is named here.
      const failure: Error = query.error;

      throw failure;
    }
  }

  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Every error was thrown above, which react-query's own result type cannot say.
  return queries as Array<UseQueryResultNoError<TQueryFnData, TError, TData>>;
}
