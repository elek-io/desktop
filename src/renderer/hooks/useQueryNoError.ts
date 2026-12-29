import {
  type DefaultError,
  type QueryKey,
  type QueryObserverLoadingResult,
  type QueryObserverPendingResult,
  type QueryObserverPlaceholderResult,
  type QueryObserverSuccessResult,
  useQuery,
  type UseQueryOptions,
} from '@tanstack/react-query';

export type UseQueryResultNoError<
  TQueryFnData = unknown,
  TError = DefaultError,
  TData = TQueryFnData,
> =
  | QueryObserverSuccessResult<NoInfer<TData>, TError>
  | QueryObserverLoadingResult<NoInfer<TData>, TError>
  | QueryObserverPendingResult<NoInfer<TData>, TError>
  | QueryObserverPlaceholderResult<NoInfer<TData>, TError>;

/**
 * A wrapper around useQuery that ensures the correct type is returned, since
 * every read throws on error.
 *
 * `throwOnError: true` is the QueryClient's default (see `queries/client.ts`),
 * which propagates errors to the nearest error boundary but doesn't change the
 * TypeScript type, which still is `T | undefined`. We therefore would have to
 * manually check for errors every time we use useQuery, just to satisfy
 * TypeScript.
 *
 * @see https://github.com/TanStack/query/discussions/6805
 *
 * This hook wraps useQuery and throws the error if it exists, so that the returned type
 * no longer includes the error state.
 *
 * Either way the error is already marked as a failed read, by the query cache
 * in `queries/client.ts`, so the pane it was read in answers it in its own
 * place instead of the whole view going to the root error screen. See
 * `lib/readFailure.ts` and `components/pane.tsx`.
 *
 * @example
 * const { data, isPending } = useQueryNoError(options);
 * if (isPending) return <Loading />;
 * // data is now guaranteed to be defined
 * return <Component data={data} />;
 */
export function useQueryNoError<
  TQueryFnData = unknown,
  TError extends Error = DefaultError,
  TData = TQueryFnData,
  TQueryKey extends QueryKey = QueryKey,
>(
  options: UseQueryOptions<TQueryFnData, TError, TData, TQueryKey>
): UseQueryResultNoError<TQueryFnData, TError, TData> {
  const query = useQuery(options);

  if (query.isError) {
    throw query.error;
  }

  return query;
}
