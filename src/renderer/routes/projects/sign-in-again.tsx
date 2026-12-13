import { useLingui } from '@lingui/react/macro';
import { createFileRoute } from '@tanstack/react-router';
import type { ReactElement } from 'react';

import { SignInAgainPage } from '@renderer/components/cloud-account-forms';
import { useBreadcrumb } from '@renderer/hooks/useBreadcrumb';

export const Route = createFileRoute('/projects/sign-in-again')({
  component: RouteComponent,
});

function RouteComponent(): ReactElement | null {
  const { t } = useLingui();

  useBreadcrumb(Route, t`Sign in again`);

  return <SignInAgainPage />;
}
