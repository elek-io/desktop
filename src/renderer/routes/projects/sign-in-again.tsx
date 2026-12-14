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

  // ci's Signing in table names Sign in, Create account and Reset password, so
  // the crumb of this page reads Sign in like the other one does.
  useBreadcrumb(Route, t`Sign in`);

  return <SignInAgainPage />;
}
