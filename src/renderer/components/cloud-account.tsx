import { useLingui } from '@lingui/react/macro';
import { Cloud, HardDrive, TriangleAlert, type LucideIcon } from 'lucide-react';
import type { ReactElement } from 'react';

import type { CloudAccountState } from '@renderer/hooks/useCloudAccount';
import { cn } from '@renderer/lib/utils';

/**
 * Where the person works, shown under their name in the header without
 * opening the menu.
 *
 * Each state has its own icon beside the words, and the one that stops sync
 * takes the warning color, which ci asks for, see its docs/desktop.md.
 */
export function AccountLine({
  state,
  className,
}: {
  state: CloudAccountState;
  className?: string;
}): ReactElement {
  const { t } = useLingui();
  const lines: Record<
    CloudAccountState,
    { label: string; Icon: LucideIcon; className: string }
  > = {
    local: {
      label: t`On this computer`,
      Icon: HardDrive,
      className: 'text-muted-foreground',
    },
    cloud: {
      // The product's name, which is never translated, see ci's naming rules.
      // eslint-disable-next-line lingui/no-unlocalized-strings
      label: 'elek.io Cloud',
      Icon: Cloud,
      className: 'text-muted-foreground',
    },
    paused: {
      label: t`Sync paused`,
      Icon: TriangleAlert,
      className: 'text-warning',
    },
  };
  const { label, Icon, className: colorClassName } = lines[state];

  return (
    <span
      className={cn(
        'flex items-center gap-1 text-small',
        colorClassName,
        className
      )}
    >
      <Icon className="size-3 shrink-0" aria-hidden="true" />
      <span className="truncate">{label}</span>
    </span>
  );
}
