import { plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Trash2, TriangleAlert } from 'lucide-react';
import { type ReactElement, type ReactNode } from 'react';

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@renderer/components/ui/alert-dialog';
import { Button } from '@renderer/components/ui/button';
import { queryOptions } from '@renderer/queries';

// Taking a Project off this computer, from its Settings and from its card on
// the Projects page.
//
// One component, because every Project on this computer can be taken off it,
// also one that does not open: a Project another version of elek.io saved, and
// one whose files Core cannot read. Those have no Settings to reach, so their
// card is the only way, and the card asks exactly what the Settings ask, with
// the same guards. Core keeps `projects.delete()` and the check its guards ask
// outside the rule that holds every other call to the Project's own version,
// see Core's `docs/schema-changes.md`.
//
// See contributing/error-handling.md.

/**
 * What taking a Project off this computer needs to know about it.
 *
 * The id, the name and the Git repository, which a Project that opens and a
 * Project the list could not read both carry. `name` is `null` for a Project
 * whose own file holds no name to read, and the dialog then says "this
 * Project" in place of one, never the id, which tells nobody which Project it
 * is.
 */
export interface ProjectToRemove {
  id: string;
  name: string | null;
  remoteOriginUrl: string | null;
  /**
   * Whether the Project opens in this version, which is whether elek.io
   * Desktop could read it at all.
   *
   * For a Project it could not read, `remoteOriginUrl` is null both where the
   * folder's git names no remote and where that git could not answer, and
   * nothing tells the two apart. So the dialog says that it could not read
   * where such a Project syncs, rather than that this folder is the only copy,
   * which is false for every one of them that does sync.
   */
  opens: boolean;
}

/**
 * What the action is called: removing a Project from this computer, or
 * deleting one whose folder here is its only copy.
 *
 * The Settings' own button and a card's menu item both say it, so it is
 * written once.
 */
export function RemoveProjectAction({
  project,
}: {
  project: ProjectToRemove;
}): ReactElement {
  return project.remoteOriginUrl === null ? (
    <Trans>Delete Project</Trans>
  ) : (
    <Trans>Remove from this computer</Trans>
  );
}

/**
 * What goes with the Project and where its other copies are, in one sentence.
 *
 * A Project elek.io Desktop could not read says only what goes, because
 * whether it syncs is exactly what could not be read.
 */
export function WhatGoesWithIt({
  project,
}: {
  project: ProjectToRemove;
}): ReactElement {
  if (project.remoteOriginUrl !== null) {
    return (
      <Trans>
        Its folder here goes. Its Git repository and the copies on other
        computers stay.
      </Trans>
    );
  }

  return project.opens ? (
    <Trans>
      Its folder here is its only copy, since it has no Git repository.
    </Trans>
  ) : (
    <Trans>Its folder here goes, with everything in it.</Trans>
  );
}

/**
 * What cannot be brought back by removing the Project, in the warning color.
 *
 * It reads the one check of the Git repository, which the Project card beside
 * it reads too, so this dialog costs no second call. A check that could not be
 * made says that changes may be lost rather than that there are none, because
 * a Project whose repository cannot be reached is exactly the one whose
 * changes have not left this computer. A failed check says only that the
 * changes could not be counted, since the check fails on this computer too
 * when the Project's git is broken, which is the state a Project Core cannot
 * read is often in. A Project with no Git repository to check says what is
 * gone for good instead, and one elek.io Desktop could not read says that it
 * could not read where the Project syncs, since it is not the Project that
 * names none. See contributing/error-handling.md.
 *
 * It reads the check alone rather than everything `useProjectState` reads, so
 * a Project that does not open asks for no Releases, which Core refuses for
 * it.
 */
export function WhatCannotBeRecovered({
  project,
}: {
  project: ProjectToRemove;
}): ReactElement | null {
  const { t } = useLingui();

  const check = useQuery(queryOptions.projects.getChanges(project));
  const line = (words: ReactNode): ReactElement => (
    <span className="mt-2 flex items-start gap-1.5 text-warning">
      <TriangleAlert aria-hidden="true" className="mt-0.5 size-3 flex-none" />
      <span>{words}</span>
    </span>
  );

  if (project.remoteOriginUrl === null) {
    return line(
      project.opens ? (
        <Trans>Once deleted, it can&apos;t be brought back.</Trans>
      ) : (
        <Trans>
          elek.io Desktop could not read where this Project syncs, so its folder
          here may be its only copy.
        </Trans>
      )
    );
  }

  if (check.error !== null) {
    return line(
      <Trans>
        Changes that aren&apos;t synced may be lost. Desktop could not count
        them.
      </Trans>
    );
  }

  if (check.isPending) {
    return line(
      <Trans>
        Changes that aren&apos;t synced may be lost. Desktop is still counting
        them.
      </Trans>
    );
  }

  const notSynced = check.data.ahead.length;

  if (notSynced === 0) {
    return null;
  }

  return line(
    t`${plural(notSynced, {
      one: "# change isn't synced. Removing loses it.",
      other: "# changes aren't synced. Removing loses them.",
    })}`
  );
}

/**
 * The dialog that removes a Project from this computer, or deletes one that
 * has no Git repository anywhere else to come back from.
 *
 * It names what goes and what cannot be brought back, which is what makes the
 * press an informed one, so the removal itself is forced: Core refuses an
 * unforced delete of a Project whose work has not left this computer, and that
 * refusal is the warning this dialog has already given. Any other failure of it
 * is unexpected and reaches the root error screen, see
 * contributing/error-handling.md.
 *
 * It is controlled by whoever opened it, so the Settings page and a card can
 * each take their own way out once the Project is gone: the Settings leave for
 * the Projects page, and a card leaves the focus on the page it stands on.
 */
export function RemoveProjectDialog({
  project,
  open,
  onOpenChange,
  onRemoved,
}: {
  project: ProjectToRemove;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** What the screen does once the Project is off this computer. */
  onRemoved: () => void | Promise<void>;
}): ReactElement {
  const { mutateAsync: deleteProject, isPending: isDeletingProject } =
    useMutation(queryOptions.projects.delete);
  const hasGitRepository = project.remoteOriginUrl !== null;
  const { name } = project;

  const onRemove = async (): Promise<void> => {
    try {
      await deleteProject({ id: project.id, force: true });
      await onRemoved();
    } catch {
      // The mutation handles no type, so `throwOnError` has already carried
      // the failure to the root error screen. Close this dialog, so it is not
      // left in front of it.
      onOpenChange(false);
    }
  };

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {name === null ? (
              hasGitRepository ? (
                <Trans>Remove this Project from this computer?</Trans>
              ) : (
                <Trans>Delete this Project?</Trans>
              )
            ) : hasGitRepository ? (
              <Trans>Remove {name} from this computer?</Trans>
            ) : (
              <Trans>Delete {name}?</Trans>
            )}
          </AlertDialogTitle>
          {/*
            A div rather than the default paragraph, so what cannot be brought
            back stands in its own line inside the dialog's description, which
            is what a screen reader reads out with it.
          */}
          <AlertDialogDescription render={<div />}>
            <span className="block">
              <WhatGoesWithIt project={project} />
            </span>
            <WhatCannotBeRecovered project={project} />
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel variant="ghost">
            <Trans>Cancel</Trans>
          </AlertDialogCancel>
          <Button
            variant="destructive"
            Icon={Trash2}
            isLoading={isDeletingProject}
            onClick={() => void onRemove()}
          >
            {hasGitRepository ? (
              <Trans>Remove Project</Trans>
            ) : (
              <Trans>Delete Project</Trans>
            )}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
