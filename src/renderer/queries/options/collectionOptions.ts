import { t } from '@lingui/core/macro';
import {
  queryOptions,
  type MutationFunctionContext,
  type QueryClient,
} from '@tanstack/react-query';

import type {
  Collection,
  DeleteCollectionProps,
  ListCollectionsProps,
  ReadCollectionProps,
} from '@elek-io/core';

import { queryClient } from '../client';
import { translateContentFromCache } from '../translateContentFromCache';
import { customMutationOptions, writeToCache } from '../util';

/**
 * A Collection's name in plural, which is what the app names a Collection by.
 *
 * The name is stored per language, so it is read through the same chain a
 * screen reads it through, rather than in whichever language happens to be
 * filled in. See contributing/renderer/internationalization.md.
 */
function collectionName(
  collection: Collection,
  projectId: string,
  context: MutationFunctionContext
): string {
  return translateContentFromCache(context.client, projectId, {
    key: 'collection.name.plural',
    record: collection.name.plural,
  });
}

/**
 * The deleted Collection as it was last read, or `undefined` when the cache no
 * longer holds it.
 *
 * A delete answers with nothing, so the Collection itself is only still
 * reachable under its own read key. That is also where the toast reads whether
 * it was a Single Entry, since the call itself carries the id alone. The toast
 * is built before the mutation's own `onSuccess` writes to the cache, see
 * `queries/util.ts`.
 */
function deletedCollection(
  variables: DeleteCollectionProps,
  client: QueryClient
): Collection | undefined {
  return client.getQueryData(
    collectionOptions.read({ projectId: variables.projectId, id: variables.id })
      .queryKey
  );
}

export const collectionOptions = {
  create: customMutationOptions({
    mutationFn: window.ipc.core.collections.create,
    meta: {
      method: 'create',
      objectType: 'collection',
    },
    toasts: {
      success: (createdCollection, variables, context) => {
        const name = collectionName(
          createdCollection,
          variables.projectId,
          context
        );

        if (createdCollection.isSingleEntry) {
          return t`Single Entry ${name} created`;
        }

        return t`Collection ${name} created`;
      },
      error: (variables) =>
        variables.isSingleEntry === true
          ? t`Could not create the Single Entry`
          : t`Could not create the Collection`,
    },
    onSuccess: (createdCollection, variables, _result, context) => {
      writeToCache(
        context.client,
        {
          read: collectionOptions.read({
            projectId: variables.projectId,
            id: createdCollection.id,
          }).queryKey,
          list: collectionOptions.list({ projectId: variables.projectId })
            .queryKey,
        },
        { method: 'create', object: createdCollection }
      );
    },
  }),
  read: (props: ReadCollectionProps) =>
    queryOptions({
      queryKey: [
        'projects',
        props.projectId,
        'current',
        'collections',
        props.id,
        props.commitHash === undefined ? 'current' : props.commitHash,
      ],
      queryFn: async () => {
        return await window.ipc.core.collections.read(props);
      },
    }),
  update: customMutationOptions({
    mutationFn: window.ipc.core.collections.update,
    meta: {
      method: 'update',
      objectType: 'collection',
    },
    toasts: {
      success: (updatedCollection, variables, context) => {
        const name = collectionName(
          updatedCollection,
          variables.projectId,
          context
        );

        if (updatedCollection.isSingleEntry) {
          return t`Single Entry ${name} saved`;
        }

        return t`Collection ${name} saved`;
      },
      error: (variables) =>
        variables.isSingleEntry === true
          ? t`Could not save the Single Entry`
          : t`Could not save the Collection`,
    },
    onSuccess: (updatedCollection, variables, _result, context) => {
      writeToCache(
        context.client,
        {
          read: collectionOptions.read({
            projectId: variables.projectId,
            id: updatedCollection.id,
          }).queryKey,
          list: collectionOptions.list({ projectId: variables.projectId })
            .queryKey,
        },
        { method: 'update', object: updatedCollection }
      );
    },
  }),
  delete: customMutationOptions({
    mutationFn: window.ipc.core.collections.delete,
    meta: {
      method: 'delete',
      objectType: 'collection',
    },
    toasts: {
      success: (_deletedCollection, variables, context) => {
        const collection = deletedCollection(variables, context.client);

        if (collection === undefined) {
          return t`Collection deleted`;
        }

        const name = collectionName(collection, variables.projectId, context);

        if (collection.isSingleEntry) {
          return t`Single Entry ${name} deleted`;
        }

        return t`Collection ${name} deleted`;
      },
      // A delete that failed changed nothing, so the Collection the words name
      // is still the one the cache holds.
      error: (variables) =>
        deletedCollection(variables, queryClient)?.isSingleEntry === true
          ? t`Could not delete the Single Entry`
          : t`Could not delete the Collection`,
    },
    onSuccess: (_deletedCollection, variables, _result, context) => {
      writeToCache(
        context.client,
        {
          read: collectionOptions.read({
            projectId: variables.projectId,
            id: variables.id,
          }).queryKey,
          list: collectionOptions.list({ projectId: variables.projectId })
            .queryKey,
        },
        { method: 'delete', id: variables.id }
      );
    },
  }),
  list: (props: ListCollectionsProps) =>
    queryOptions({
      queryKey: ['projects', props.projectId, 'current', 'collections', 'list'],
      queryFn: async () => {
        const collections = await window.ipc.core.collections.list(props);

        // Cache each collection individually too
        // so that we can access them directly without refetching later
        collections.list.forEach((collection) => {
          queryClient.setQueryData(
            [
              'projects',
              props.projectId,
              'current',
              'collections',
              collection.id,
              'current',
            ],
            collection
          );
        });

        return collections;
      },
    }),
};
