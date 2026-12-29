import { QueryCache, QueryClient } from '@tanstack/react-query';

import { markReadFailure } from '@renderer/lib/readFailure';

/**
 * Every read that failed, marked as one.
 *
 * This is the one place a failed read is known as a read, which is what a
 * pane's error boundary needs to tell it from a failed write or a render bug
 * (see `lib/readFailure.ts`). It cannot be the hook that throws it, because
 * `throwOnError: true` makes TanStack Query itself throw during render, before
 * `useQueryNoError` looks at the result. A mutation has its own cache and is
 * never marked here.
 */
const queryCache = new QueryCache({
  onError: (error) => {
    markReadFailure(error);
  },
});

/**
 * Tanstack Query instance with agressive caching.
 *
 * `throwOnError` is on for every read, so a failure reaches the nearest error
 * boundary: the pane the read happened in, or the root error screen above it.
 * It is set once here rather than in each query's own options, so only the four
 * reads a screen answers itself say anything about it, see
 * contributing/error-handling.md.
 *
 * `retry: false` makes every read answer the first time it fails. No read
 * reaches elek.io Cloud, and the two that reach a Git repository offer a retry
 * of their own, so nothing is won by asking again: an address whose object is
 * gone stood on its skeleton for about seven seconds before it said so.
 *
 * `networkMode: 'always'` runs every read and every change whatever the browser
 * says about the network. Everything the app reads and writes is on this
 * computer, through Core, so an offline computer holds none of it up. TanStack
 * pauses both by default while offline, which left a screen nobody had opened
 * yet on its skeleton and a Save on its spinner until the computer was online
 * again. Nothing is paused, so `refetchOnReconnect` defaults to `false` beside
 * it, and a read that failed while offline is asked again by what its screen
 * offers, such as Try again in the pane.
 */
export const queryClient = new QueryClient({
  queryCache,
  defaultOptions: {
    queries: {
      networkMode: 'always',
      retry: false,
      staleTime: Infinity,
      throwOnError: true,
    },
    mutations: {
      networkMode: 'always',
    },
  },
});
