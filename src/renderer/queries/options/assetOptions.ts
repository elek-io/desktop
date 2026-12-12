import { t } from '@lingui/core/macro';
import {
  queryOptions,
  type MutationFunctionContext,
} from '@tanstack/react-query';

import type {
  Asset,
  CountAssetsProps,
  DeleteAssetProps,
  ListAssetsProps,
  PaginatedList,
  ReadAssetProps,
} from '@elek-io/core';

import { queryClient } from '../client';
import { customMutationOptions, mergeListWithObject } from '../util';

/** What the Assets grid calls an Asset, so a toast names it the same way. */
function assetFileName(asset: Asset): string {
  return `${asset.name}.${asset.extension}`;
}

/**
 * What a deleted Asset was last shown as, or `undefined` when the cache no
 * longer holds it.
 *
 * A delete answers with nothing, so the Asset itself is only still reachable
 * under its own read key. The toast is built before the mutation's own
 * `onSuccess` writes to the cache, see `queries/util.ts`.
 */
function deletedAssetFileName(
  variables: DeleteAssetProps,
  context: MutationFunctionContext
): string | undefined {
  const asset = context.client.getQueryData(
    assetOptions.read({ projectId: variables.projectId, id: variables.id })
      .queryKey
  );

  if (asset === undefined) {
    return undefined;
  }

  return assetFileName(asset);
}

export const assetOptions = {
  create: customMutationOptions({
    mutationFn: window.ipc.core.assets.create,
    meta: {
      method: 'create',
      objectType: 'asset',
    },
    toasts: {
      // Said once for every file that was added rather than once per call,
      // because Add Asset takes several files and creates one Asset per row,
      // see components/forms/asset-rows.tsx.
      success: null,
      // No row's failure reaches this either: the one caller answers every
      // type on the row it refused, which suppresses the wrapper's toast for
      // all of them, see hooks/useAddAssets.ts. It stands for a caller that
      // leaves a type to the boundary, which the wrapper needs words for.
      error: () => t`Could not add the Asset`,
    },
    onSuccess: async (createdAsset, variables, _result, context) => {
      // Add Asset to cache individually
      context.client.setQueryData(
        [
          'projects',
          variables.projectId,
          'current',
          'assets',
          createdAsset.id,
          'current',
        ],
        createdAsset
      );

      // And update the Assets list cache too
      context.client.setQueryData<PaginatedList<Asset>>(
        ['projects', variables.projectId, 'current', 'assets', 'list'],
        (oldList) => mergeListWithObject(oldList, createdAsset)
      );

      // The count behind the sidebar's Assets row is Core's number rather than
      // ours to add to, so it is read again instead of incremented here.
      await context.client.invalidateQueries({
        queryKey: assetOptions.count({ projectId: variables.projectId })
          .queryKey,
      });
    },
  }),
  read: (props: ReadAssetProps) =>
    queryOptions({
      queryKey: [
        'projects',
        props.projectId,
        'current',
        'assets',
        props.id,
        props.commitHash === undefined ? 'current' : props.commitHash,
      ],
      queryFn: async () => {
        return await window.ipc.core.assets.read(props);
      },
      throwOnError: true,
    }),
  update: customMutationOptions({
    mutationFn: window.ipc.core.assets.update,
    meta: {
      method: 'update',
      objectType: 'asset',
    },
    toasts: {
      success: (updatedAsset) => {
        const fileName = assetFileName(updatedAsset);
        return t`Asset ${fileName} saved`;
      },
      error: () => t`Could not save the Asset`,
    },
    onSuccess: (updatedAsset, variables, _result, context) => {
      // Update Asset in cache individually
      context.client.setQueryData(
        [
          'projects',
          variables.projectId,
          'current',
          'assets',
          updatedAsset.id,
          'current',
        ],
        updatedAsset
      );

      // And update the Assets list cache too
      context.client.setQueryData<PaginatedList<Asset>>(
        ['projects', variables.projectId, 'current', 'assets', 'list'],
        (oldList) => mergeListWithObject(oldList, updatedAsset, 'update')
      );
    },
  }),
  delete: customMutationOptions({
    mutationFn: window.ipc.core.assets.delete,
    meta: {
      method: 'delete',
      objectType: 'asset',
    },
    toasts: {
      success: (_deletedAsset, variables, context) => {
        const fileName = deletedAssetFileName(variables, context);

        if (fileName === undefined) {
          return t`Asset deleted`;
        }

        return t`Asset ${fileName} deleted`;
      },
      error: () => t`Could not delete the Asset`,
    },
    onSuccess: async (_deletedAsset, variables, _result, context) => {
      // Remove Asset from cache individually
      context.client.setQueryData(
        [
          'projects',
          variables.projectId,
          'current',
          'assets',
          variables.id,
          'current',
        ],
        undefined
      );

      // And update the Assets list cache too
      context.client.setQueryData<PaginatedList<Asset>>(
        ['projects', variables.projectId, 'current', 'assets', 'list'],
        (oldList) =>
          mergeListWithObject(oldList, { id: variables.id } as Asset, 'delete')
      );

      await context.client.invalidateQueries({
        queryKey: assetOptions.count({ projectId: variables.projectId })
          .queryKey,
      });
    },
  }),
  save: customMutationOptions({
    mutationFn: window.ipc.core.assets.save,
    meta: {
      method: 'save',
      objectType: 'asset',
    },
    toasts: {
      success: () => t`Asset saved to your computer`,
      error: () => t`Could not save the Asset to your computer`,
    },
    onSuccess: async (_data, variables, _result, context) => {
      // Invalidate asset queries to refetch updated data
      await context.client.invalidateQueries({
        queryKey: ['projects', variables.projectId, 'current', 'assets'],
      });
    },
  }),
  list: (props: ListAssetsProps) =>
    queryOptions({
      queryKey: ['projects', props.projectId, 'current', 'assets', 'list'],
      queryFn: async () => {
        const assets = await window.ipc.core.assets.list(props);

        // Cache each asset individually too
        // so that we can access them directly without refetching later
        assets.list.forEach((asset) => {
          queryClient.setQueryData(
            [
              'projects',
              props.projectId,
              'current',
              'assets',
              asset.id,
              'current',
            ],
            asset
          );
        });

        return assets;
      },
      throwOnError: true,
    }),
  /**
   * How many Assets the Project holds.
   *
   * Core counts the sidecars in one directory read, so the sidebar's Assets row
   * says how many there are without the whole list being read for it. Every
   * mutation that adds or removes one invalidates this key, which is how the
   * number follows a create and a delete.
   */
  count: (props: CountAssetsProps) =>
    queryOptions({
      queryKey: ['projects', props.projectId, 'current', 'assets', 'count'],
      queryFn: async () => {
        return await window.ipc.core.assets.count(props);
      },
      throwOnError: true,
    }),
};
