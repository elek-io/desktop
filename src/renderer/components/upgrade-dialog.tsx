import { i18n, type MessageDescriptor } from '@lingui/core';
import { msg } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { parseIpcError } from '@root/src/shared/ipcError';
import { TriangleAlert } from 'lucide-react';
import { type ReactElement, useEffect, useRef, useState } from 'react';

import { NewerVersionMessage } from '@renderer/components/newer-version-message';
import { WhatCoreNamed } from '@renderer/components/sync-dialog';
import { Button } from '@renderer/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@renderer/components/ui/dialog';
import {
  useAppMutation,
  type CoreErrorHandlers,
} from '@renderer/hooks/useAppMutation';
import { refusalMessage } from '@renderer/lib/coreErrorText';
import {
  NOTHING_SYNCED,
  SYNC_CONFLICTS,
  SYNC_REFUSAL_CAUSES,
  SYNC_REFUSALS,
} from '@renderer/lib/sync';
import { syncConflictOf, type SyncConflict } from '@renderer/lib/syncRefusals';
import { ProjectProvider } from '@renderer/providers/ProjectProvider';
import queryOptions from '@renderer/queries/options';

import { type CoreErrorType } from '@elek-io/core';

/**
 * The `CoreError` types the Upgrade dialog answers in place.
 *
 * Core reads every file of the Project with the installed schemas before it
 * changes anything, then takes in what teammates shared, and only then writes,
 * so each of these says either that nothing was upgraded or that the upgrade
 * is in place and was not shared, see Core's
 * [upgrading a Project](../../../node_modules/@elek-io/core/docs/schema-changes.md#upgrading-a-project-to-this-core).
 * Every other type reaches the root error screen, see
 * contributing/error-handling.md.
 */
const UPGRADE_REFUSAL_TYPES = [
  'Conflict',
  'PreconditionFailed',
  'Unauthorized',
  'Internal',
  'UpgradeFailed',
  'VersionSkew',
] as const satisfies readonly CoreErrorType[];

/**
 * That nothing was upgraded, which the dialog leads a refusal with that
 * stopped before Core wrote anything.
 *
 * Core reads every file first, changes nothing while one does not read, and
 * puts `draft` back where it found it when the integrated tree does not read
 * either. A refusal of the sharing that follows the write is the other state,
 * which `isUpgraded` says.
 */
const NOTHING_UPGRADED = msg`Nothing was upgraded, and this Project is exactly as it was.`;

/**
 * What a refusal Desktop cannot name says after that line: the one next step
 * left, since naming a cause would be a guess.
 */
const UPGRADE_TRY_AGAIN = msg`Try again, and ask whoever set up this Project if it keeps failing.`;

/**
 * What a file this version cannot read says.
 *
 * The upgrade reads every file with the installed schemas, the Project's own
 * migrations applied, so a file it cannot read is a shape this build does not
 * know rather than something the editor can fix. The sync's own sentence for
 * unreadable files does not hold here: there they are what two merged writes
 * left behind, where here nothing was merged yet.
 */
const UNREADABLE_FILES = msg`This version of elek.io Desktop cannot read some of its files, so report an issue under Help.`;

/**
 * Why an upgrade stopped, per type that names no cause of its own.
 *
 * The two the Git repository answers with take the sync's own sentences, since
 * both calls talk to that repository the same way. Everything else falls back
 * to `UPGRADE_TRY_AGAIN`, because the sync's sentences for those two types say
 * that nothing was synced, which this dialog says about the upgrade instead.
 */
const UPGRADE_REFUSALS: Partial<Record<CoreErrorType, MessageDescriptor>> = {
  Unauthorized: SYNC_REFUSALS.Unauthorized,
  Internal: SYNC_REFUSALS.Internal,
};

/**
 * The `handled` map of the upgrade mutation: every type above answered the
 * same way, which is this dialog, since the editor is waiting in front of it.
 */
function upgradeRefusalHandlers(
  answer: (error: unknown) => void
): CoreErrorHandlers {
  const handlers: CoreErrorHandlers = {};

  for (const type of UPGRADE_REFUSAL_TYPES) {
    handlers[type] = answer;
  }

  return handlers;
}

/** What an upgrade Core refused left behind, and what the dialog says about it. */
interface UpgradeRefusal {
  /**
   * Whether a newer version of elek.io upgraded the Project in the Git
   * repository, which is the one refusal the message about a newer version
   * follows the line with.
   */
  isNewerVersion: boolean;
  /** What stopped it and what to do next, in the words of the catalog. */
  text: string;
  /** What Core named, for the list below the sentence, or nothing. */
  conflict: SyncConflict | undefined;
}

/**
 * What a refused upgrade says: the cause Core named, the kind of refusal it
 * put on the cause, or, where it named neither, the one next step left.
 *
 * It says nothing about which of the two states the Project is left in, since
 * no type, cause or kind tells them apart: a git command that failed while
 * Core fetched and one that failed while it pushed are both `Internal`. The
 * Project's own version answers that instead, which the Projects page reads
 * back with its list, see `isUpgraded` below.
 *
 * The cause wins over the kind, the way a refused sync reads them, so a
 * refusal that names what stopped it says that rather than what its type could
 * stand for.
 */
function upgradeRefusalOf(error: unknown): UpgradeRefusal {
  const { type, reason } = parseIpcError(error);
  const isNewerVersion = type === 'VersionSkew';
  const conflict =
    reason !== undefined && Object.hasOwn(SYNC_REFUSAL_CAUSES, reason)
      ? undefined
      : syncConflictOf(error);
  const message =
    conflict === undefined
      ? refusalMessage(
          { type, reason },
          { causes: SYNC_REFUSAL_CAUSES, types: UPGRADE_REFUSALS },
          UPGRADE_TRY_AGAIN
        )
      : conflict.kind === 'unreadable'
        ? UNREADABLE_FILES
        : SYNC_CONFLICTS[conflict.kind];

  return {
    isNewerVersion,
    text: i18n._(message),
    conflict,
  };
}

/** What the Upgrade dialog needs to know about the Project it upgrades. */
export interface ProjectToUpgrade {
  id: string;
  /**
   * `null` for a Project whose own file holds no name to read, which the
   * dialog says "this Project" for rather than its id.
   */
  name: string | null;
}

/**
 * What an upgrade does to a Project an older version of elek.io saved, before
 * the click, and what stopped it afterwards.
 *
 * elek.io Desktop never upgrades a Project on its own, so this dialog is the
 * one way: it says what the upgrade needs of the Git repository, what it means
 * for everyone else on the Project, and that an upgrade can fail in the Alpha
 * and then changes nothing.
 *
 * A refusal that stopped the upgrade before anything was written leads with
 * the fact that nothing was upgraded, and Upgrade Project stays, because the
 * same press tries again. Core writes the upgrade before it shares it, so a
 * refusal of that sharing leaves the Project upgraded and open in this
 * version: the dialog then says what the sync dialog says and the card joins
 * the Projects that open. Which of the two it is comes from `isUpgraded`,
 * never from the type, the cause or the kind.
 *
 * It never shows Core's error type, the cause's own name, Core's own message or
 * what git wrote, since a Git repository's address can carry a credential, see
 * contributing/error-handling.md.
 */
export function UpgradeDialog({
  project,
  isUpgraded,
  open,
  onOpenChange,
  onUpgraded,
}: {
  project: ProjectToUpgrade;
  /**
   * Whether the Project opens in this version by now, off the Projects the
   * page listed. Core writes the upgrade, switches back to `draft` and
   * squash-merges before it checks the result and pushes, and undoes
   * everything it did when a step before that stopped it. So the version in
   * the Project's own file says which of the two states a refusal left, and
   * the card and the dialog read it from the one list.
   */
  isUpgraded: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /**
   * The press went through, which the Projects the page lists may not say yet
   * while the dialog closes in the same step.
   */
  onUpgraded: () => void;
}): ReactElement {
  const { t } = useLingui();
  const [error, setError] = useState<unknown>(null);
  // Whether this dialog's own press went through, which is what decides where
  // the focus goes when it closes right after: the card the dialog was opened
  // from is gone then, because that card took a shape of its own, and the
  // Projects the page lists are still the ones from before.
  const wentThrough = useRef(false);
  // Whether this dialog is still the one on screen. Cancel does not stop the
  // upgrade it started, so another Project's Upgrade can take this dialog's
  // place while that one runs, and what comes back then closes nothing.
  const isCurrent = useRef(true);
  const {
    mutateAsync: upgradeProject,
    isPending: isUpgrading,
    handleError: handleUpgradeError,
  } = useAppMutation(queryOptions.projects.upgrade, {
    handled: upgradeRefusalHandlers((refused) => setError(refused)),
  });
  const refusal = error === null ? null : upgradeRefusalOf(error);
  const { name } = project;

  useEffect(() => {
    // Set here as well, because React's StrictMode runs this setup, its cleanup
    // and this setup again in development. A dialog that only cleared the ref
    // would answer that it is gone while it stands on screen.
    isCurrent.current = true;

    return () => {
      isCurrent.current = false;
    };
  }, []);

  const onUpgrade = async (): Promise<void> => {
    setError(null);
    try {
      await upgradeProject({ id: project.id });
      wentThrough.current = true;

      if (isCurrent.current) {
        onUpgraded();
        onOpenChange(false);
      }
    } catch (refused) {
      handleUpgradeError(refused);
    }
  };

  // The upgrade is in place and only sharing it was refused, so the dialog
  // says what the sync dialog says about the same check.
  const isShared = refusal !== null && isUpgraded;

  return (
    <Dialog
      open={open}
      onOpenChange={(isOpen) => {
        onOpenChange(isOpen);
        setError(null);
      }}
    >
      {/*
        One popup for both of what the dialog says, so the one that answers the
        upgrade takes the place of the question rather than mounting beside it:
        a popup that is dropped while it is open leaves the screen behind it
        inert. As wide as the sync dialog where it lists what Core named.
      */}
      <DialogContent
        {...(isShared ? { role: 'alertdialog' } : {})}
        className={isShared ? 'sm:max-w-xl' : undefined}
        // Once the Project is upgraded, the card the dialog was opened from is
        // drawn as a Project that opens, so the control the focus would go
        // back to is gone. The Projects page puts the focus on that card
        // instead. A refusal that changed nothing gives the focus back to
        // Upgrade, which is still there.
        finalFocus={() => isUpgraded === false && wentThrough.current === false}
      >
        <DialogHeader>
          <DialogTitle>
            {isShared ? (
              <Trans>Sync failed</Trans>
            ) : name === null ? (
              t`Upgrade this Project?`
            ) : (
              t`Upgrade ${name}?`
            )}
          </DialogTitle>
          <DialogDescription render={<div />}>
            {isShared ? (
              <>
                <span className="block">
                  {name === null
                    ? t`This Project was upgraded on this computer.`
                    : t`${name} was upgraded on this computer.`}
                </span>
                <span className="block">{refusal.text}</span>
              </>
            ) : (
              <Trans>
                If this Project syncs, the upgrade first syncs with its Git
                repository, so it needs a connection.
              </Trans>
            )}
          </DialogDescription>
        </DialogHeader>

        <DialogBody>
          {isShared ? (
            <div className="grid gap-3">
              {refusal.conflict === undefined ? null : (
                // Every row reads its object through the Project, which opens
                // in this version now that the upgrade is in place.
                <ProjectProvider projectId={project.id}>
                  <WhatCoreNamed conflict={refusal.conflict} />
                </ProjectProvider>
              )}
              <p className="text-small text-muted-foreground">
                {i18n._(NOTHING_SYNCED)}
              </p>
            </div>
          ) : (
            <>
              {/* In the warning color, because elek.io Desktop cannot undo an
              upgrade. */}
              <div
                data-slot="upgrade-warning"
                className="flex gap-2 text-small text-warning"
              >
                <TriangleAlert
                  aria-hidden="true"
                  className="mt-0.5 size-4 shrink-0"
                />
                <p>
                  <Trans>
                    Everyone on this Project then needs this version of elek.io
                    Desktop or a newer one to sync it. Until they update, their
                    changes wait on their computer.
                  </Trans>
                </p>
              </div>
              <p className="text-small text-muted-foreground">
                <Trans>
                  elek.io Desktop is in Alpha, so an upgrade can fail. If it
                  fails, this Project stays exactly as it was.
                </Trans>
              </p>

              {/* One line above the buttons, as a Release that failed shows
              it. A newer version in the Git repository follows that line with
              the message about one, since what to do then is the update rather
              than another press. */}
              {refusal === null ? null : (
                <div
                  role="alert"
                  className="flex flex-col items-start gap-2 text-sm text-error"
                >
                  {refusal.isNewerVersion ? (
                    <>
                      <p>{i18n._(NOTHING_UPGRADED)}</p>
                      <NewerVersionMessage place="upgrade" />
                    </>
                  ) : (
                    <p>
                      {i18n._(NOTHING_UPGRADED)} {refusal.text}
                    </p>
                  )}
                </div>
              )}
            </>
          )}
        </DialogBody>

        <DialogFooter>
          <DialogClose
            render={
              <Button type="button" variant={isShared ? 'default' : 'ghost'} />
            }
          >
            {isShared ? <Trans>Close</Trans> : <Trans>Cancel</Trans>}
          </DialogClose>
          {isShared ? null : (
            <Button
              type="button"
              isLoading={isUpgrading}
              onClick={() => void onUpgrade()}
            >
              <Trans>Upgrade Project</Trans>
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
