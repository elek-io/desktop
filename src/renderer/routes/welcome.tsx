import { useLingui } from '@lingui/react/macro';
import { createFileRoute, Outlet } from '@tanstack/react-router';
import type { ReactElement } from 'react';

import { useBreadcrumb } from '@renderer/hooks/useBreadcrumb';

export const Route = createFileRoute('/welcome')({
  component: WelcomeLayout,
});

/**
 * The first start and the account pages opened from it, before any User
 * exists. The gate on the root route sends a start without a User here and
 * leaves every route below once there is one, see
 * contributing/renderer/routing.md.
 *
 * Only the Welcome crumb. Each screen below renders its own panel, because the
 * first start stands on the gradient and the account pages on the panel.
 */
function WelcomeLayout(): ReactElement {
  const { t } = useLingui();

  useBreadcrumb(Route, t`Welcome`);

  return <Outlet />;
}
