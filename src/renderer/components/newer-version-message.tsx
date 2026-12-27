import { plural } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import { useQuery } from '@tanstack/react-query';
import { type ReactElement, useState } from 'react';

import { Button } from '@renderer/components/ui/button';
import { UpdateDialog } from '@renderer/components/update-dialog';
import { cn } from '@renderer/lib/utils';
import queryOptions from '@renderer/queries/options';

/**
 * Where the message about something a newer version of elek.io saved stands,
 * which is what its first sentence and its next step are about.
 *
 * Each place is a refusal of its own: the Projects page names the Projects on
 * this computer such a version saved, a sync meets one in the Git repository,
 * a download meets one in the repository it would clone, and an upgrade meets
 * one a teammate already upgraded.
 */
export type NewerVersionPlace = 'projects' | 'sync' | 'download' | 'upgrade';

/**
 * What a newer version of elek.io saved, and what to do about it.
 *
 * One component for the four places such a refusal happens, because the next
 * step is the same in all of them and only elek.io Desktop knows it: it
 * depends on where the update of elek.io Desktop stands, which the main
 * process says and which the header's update button writes into the one query
 * every screen reads, see `components/app-header.tsx`.
 *
 * The first sentence says what a newer version saved, named for the place it
 * is read in. The second says what to do, by the update's state. Both of them
 * are one status message, which is read as a whole, so a screen reader hears
 * the step change while the focus stays where it is and never hears that step
 * without the sentence that says why. Install update opens the update dialog
 * as this message's own instance of it, the way the header's button does, and
 * that dialog waits while the update downloads.
 *
 * elek.io Desktop looks for an update only when it starts, so "found none"
 * holds for that start alone and no sentence says that no update opens the
 * Project. Nor can it tell which version the update brings, so after the
 * install a Project shows with Upgrade where the update is newer than it, and
 * under this message again where the update is still older.
 *
 * It carries no color of its own. The screen it stands on gives it one, since
 * it is a state on the Projects page and a refusal in each of the dialogs.
 */
export function NewerVersionMessage({
  place,
  count = 1,
  className,
}: {
  place: NewerVersionPlace;
  /**
   * How many Projects on this computer a newer version saved, which the
   * Projects page counts. Every dialog is about the one Project it was opened
   * on, so its words read in the singular.
   */
  count?: number;
  className?: string;
}): ReactElement {
  const { t } = useLingui();
  const { data: state } = useQuery(queryOptions.update.state());
  const [isUpdateDialogOpen, setIsUpdateDialogOpen] = useState(false);
  const status = state?.status;
  // A download that is still running, one that is done and an install that did
  // not go through all leave the same thing to do: install the update. The
  // update dialog itself is what waits while the download runs.
  const isInstallable =
    status === 'downloading' ||
    status === 'ready' ||
    status === 'installFailed';

  const saved = ((): string => {
    switch (place) {
      case 'projects':
        return t`${plural(count, {
          one: 'A newer version of elek.io saved # Project on this computer.',
          other:
            'A newer version of elek.io saved # Projects on this computer.',
        })}`;
      // An upgrade meets a newer version in the Git repository, which is the
      // same thing a sync meets there, so both say it the same way.
      case 'sync':
      case 'upgrade':
        return t`On another computer, a newer version of elek.io saved changes to this Project.`;
      case 'download':
        return t`A newer version of elek.io saved this Project.`;
    }
  })();

  const install = ((): string => {
    switch (place) {
      case 'projects':
        return t`${plural(count, {
          one: 'Install the update to open it.',
          other: 'Install the update to open them.',
        })}`;
      // After the install this copy of the Project is the older one, so the
      // next step is the upgrade rather than the sync that was refused.
      case 'sync':
        return t`Install the update, then upgrade this Project on the Projects page.`;
      case 'upgrade':
        return t`Install the update, then upgrade this Project again.`;
      case 'download':
        return t`Install the update, then download it again.`;
    }
  })();

  const nextStep = ((): string | null => {
    if (status === undefined) {
      return null;
    }
    if (status === 'checking') {
      return t`elek.io Desktop is looking for an update.`;
    }
    if (isInstallable) {
      return install;
    }
    // A check that failed and a download that failed read the same, because
    // neither says whether an update exists.
    if (status === 'failed') {
      return t`elek.io Desktop could not get an update. Check your internet connection and start elek.io Desktop again.`;
    }

    return t`${plural(count, {
      one: 'Start elek.io Desktop again to look for an update, and ask whoever set up this Project if none opens it.',
      other:
        'Start elek.io Desktop again to look for an update, and ask whoever set up each one if none opens them.',
    })}`;
  })();

  return (
    <div
      data-slot="newer-version-message"
      className={cn('flex flex-col items-start gap-2', className)}
    >
      {/*
        The whole message is the status region, and it is read as a whole, so a
        screen reader never hears the next step without the sentence that says
        why: the step changes while the update moves on without anybody
        pressing anything, and on its own it names nothing. Install update
        stands outside the region, so it is not read out again with it.
      */}
      <p role="status" aria-atomic="true">
        <span>{saved}</span> <span>{nextStep}</span>
      </p>
      {isInstallable ? (
        <>
          {/* An outline button, since the screen it stands on keeps its own
          primary button. */}
          <Button variant="outline" onClick={() => setIsUpdateDialogOpen(true)}>
            {t`Install update`}
          </Button>
          <UpdateDialog
            open={isUpdateDialogOpen}
            onOpenChange={setIsUpdateDialogOpen}
          />
        </>
      ) : null}
    </div>
  );
}
