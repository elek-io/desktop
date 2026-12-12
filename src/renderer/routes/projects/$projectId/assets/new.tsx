import { useLingui } from '@lingui/react/macro';
import { createFileRoute, Navigate } from '@tanstack/react-router';
import { type ReactElement } from 'react';

import { NewAssetPane } from '@renderer/components/asset-pane';
import { Pane } from '@renderer/components/pane';
import { useAssetsScreen } from '@renderer/hooks/useAssetsScreen';
import { useBreadcrumb } from '@renderer/hooks/useBreadcrumb';

export const Route = createFileRoute('/projects/$projectId/assets/new')({
  component: ProjectAssetNewPage,
});

/**
 * The pane that adds Assets: the files are picked, and this is where the name,
 * the slug and the description of each are asked for.
 *
 * Without a picked file there is nothing to add, which is what a window
 * reloaded on this address is, so it goes back to the grid.
 */
function ProjectAssetNewPage(): ReactElement {
  const { t } = useLingui();

  const { projectId } = Route.useParams();
  const { pickedFilePaths } = useAssetsScreen();
  useBreadcrumb(Route, t`Add Asset`);

  if (pickedFilePaths.length === 0) {
    return (
      <Navigate
        to="/projects/$projectId/assets"
        params={{ projectId: projectId }}
        replace
      />
    );
  }

  return (
    <Pane width="list" name={t`the Assets being added`}>
      <NewAssetPane filePaths={pickedFilePaths} />
    </Pane>
  );
}
