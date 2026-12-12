import * as React from 'react';

import { Avatar, AvatarFallback } from '@renderer/components/ui/avatar';
import { initials } from '@renderer/lib/utils';

/**
 * A person's avatar: their initials, since Desktop keeps no picture of them.
 * The initials sit on ink, which is what ci draws every avatar in, and never
 * on the brand color.
 */
function UserAvatar({
  name,
  ...props
}: React.ComponentProps<typeof Avatar> & {
  name: string;
}): React.JSX.Element {
  return (
    <Avatar {...props}>
      <AvatarFallback className="bg-foreground text-xs font-semibold text-background">
        {initials(name)}
      </AvatarFallback>
    </Avatar>
  );
}

/**
 * The same circle while the person is still being read.
 */
function UserAvatarSkeleton(
  props: React.ComponentProps<typeof Avatar>
): React.JSX.Element {
  return (
    <Avatar {...props}>
      <AvatarFallback />
    </Avatar>
  );
}

export { UserAvatar, UserAvatarSkeleton };
