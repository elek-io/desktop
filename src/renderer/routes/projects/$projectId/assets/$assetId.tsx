import { useLingui } from '@lingui/react/macro';
import {
  createFileRoute,
  type ErrorComponentProps,
} from '@tanstack/react-router';
import { type ReactElement } from 'react';

import { AssetPane, AssetPaneSkeleton } from '@renderer/components/asset-pane';
import { NoLongerExists } from '@renderer/components/no-longer-exists';
import { Pane } from '@renderer/components/pane';
import { useBreadcrumb } from '@renderer/hooks/useBreadcrumb';
import { useQueryNoError } from '@renderer/hooks/useQueryNoError';
import { assetFileName } from '@renderer/lib/assetFile';
import { queryOptions } from '@renderer/queries';

export const Route = createFileRoute('/projects/$projectId/assets/$assetId')({
  component: ProjectAssetPage,
  errorComponent: AssetNoLongerExists,
});

/**
 * An address kept from a deleted Asset, in the pane of 296 px the Asset would
 * stand in, so the grid beside it stays.
 */
function AssetNoLongerExists({ error }: ErrorComponentProps): ReactElement {
  const { t } = useLingui();
  const { projectId } = Route.useParams();

  return (
    <Pane width="list" name={t`this Asset`}>
      <NoLongerExists
        error={error}
        kind="asset"
        backTo={{ to: '/projects/$projectId/assets', params: { projectId } }}
      />
    </Pane>
  );
}

/** The open Asset, in the pane of 296 px beside the grid. */
function ProjectAssetPage(): ReactElement {
  const { t } = useLingui();

  const { projectId, assetId } = Route.useParams();
  const { data: asset, isPending: isReadingAsset } = useQueryNoError(
    queryOptions.assets.read({ projectId: projectId, id: assetId })
  );
  useBreadcrumb(Route, isReadingAsset ? undefined : assetFileName(asset));

  return (
    <Pane width="list" name={t`this Asset`}>
      {isReadingAsset ? <AssetPaneSkeleton /> : <AssetPane asset={asset} />}
    </Pane>
  );
}
