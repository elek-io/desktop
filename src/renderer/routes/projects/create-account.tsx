import { useLingui } from '@lingui/react/macro';
import { createFileRoute } from '@tanstack/react-router';
import type { ReactElement } from 'react';

import { CreateAccountPage } from '@renderer/components/cloud-account-forms';
import { useBreadcrumb } from '@renderer/hooks/useBreadcrumb';

export const Route = createFileRoute('/projects/create-account')({
  component: RouteComponent,
});

function RouteComponent(): ReactElement | null {
  const { t } = useLingui();

  useBreadcrumb(Route, t`Create account`);

  return <CreateAccountPage origin="projects" />;
}
