import { useLingui } from '@lingui/react/macro';
import { getRouteApi } from '@tanstack/react-router';
import { type ReactElement, type ReactNode } from 'react';

import { LanguageSwitch } from '@renderer/components/language-switch';
import { Page } from '@renderer/components/page';
import { StateMarker } from '@renderer/components/project-state';
import { useBreadcrumb } from '@renderer/hooks/useBreadcrumb';
import { useProject } from '@renderer/hooks/useProject';
import { changeAuthorSentence } from '@renderer/lib/changeSentence';
import { type ChangeSyncState } from '@renderer/lib/changeSyncState';
import { cn } from '@renderer/lib/utils';

import { type GitCommit, type SupportedLanguage } from '@elek-io/core';

// The one page every chosen change of the History is shown on: the name of
// what changed, the way into it, and one line saying what it is, who changed
// it, when, and whether it is synced.
//
// One component, because ci draws that head the same above an Entry, a
// Collection, an Asset, the Project and a Release, and only what stands below
// it differs.

/**
 * The route every chosen change is drawn in, which is what its crumb is set
 * on.
 *
 * Read through the router rather than imported from the route, which draws
 * this page: what changed is only known once the object has been read, so the
 * crumb is set here, beside the title it shows.
 */
/* eslint-disable-next-line lingui/no-unlocalized-strings -- the id of a route,
which nobody reads */
const changeRoute = getRouteApi('/projects/$projectId/history/$commitHash');

/**
 * The line below the name: the marker, what changed, who changed it and when,
 * and whether it has reached the Git repository.
 *
 * A Release takes the brand marker, which is the History's one highlight, and
 * every other change the marker of its sync state. The words say the state as
 * well, so nothing here is told by a marker or a color alone.
 */
function WhoChangedIt({
  commit,
  whatItIs,
  syncState,
}: {
  commit: GitCommit;
  whatItIs: string;
  syncState: ChangeSyncState;
}): ReactElement {
  const { t } = useLingui();
  const {
    formatRelativeShort,
    userQuery: { data: user },
  } = useProject();
  // How long ago it was rather than the moment it happened, which is how ci
  // words this line, in the shortest words the language has for it so the
  // sentence keeps one line. Under a minute every language words it as
  // something other than a count, which is what the sentence of its own is
  // for, see `formatRelativeShort`.
  const when = formatRelativeShort(commit.datetime) ?? t`just now`;
  const byYou = user?.email === commit.author.email;
  // Whether it is synced is only said where the check answered, since a
  // Project without a Git repository has nothing to sync with and a check that
  // failed counts nothing, see contributing/error-handling.md.
  const syncWord =
    syncState === 'not-synced'
      ? t`not synced yet`
      : syncState === 'synced'
        ? t`synced`
        : null;

  return (
    <span data-slot="change-who" className="flex items-center gap-2">
      <StateMarker
        variant={
          commit.message.method === 'release'
            ? 'release'
            : syncState === 'unknown'
              ? 'none'
              : syncState
        }
        arrives={commit.message.method === 'release'}
      />
      <span>
        {whatItIs}. {changeAuthorSentence(commit, byYou, when)}
        {syncWord === null ? null : <>, {syncWord}</>}
      </span>
    </span>
  );
}

export interface ChangePageProps {
  commit: GitCommit;
  /** What changed, by the name the app knows it under. */
  title: string;
  /** What it is, such as "An Entry in the Blog posts Collection". */
  whatItIs: string;
  /** Whether the change has reached the Git repository. */
  syncState: ChangeSyncState;
  /**
   * The way into what changed, such as Open Entry. Nothing where there is
   * nothing to open, which a change that deleted something leaves behind.
   */
  open?: ReactElement | undefined;
  /**
   * A row below the head that stays while the change scrolls, such as the
   * language switch of a changed Collection, see `Page`.
   */
  belowHead?: ReactElement | undefined;
  /** Classes for the body the change is drawn in, see `Page`. */
  bodyClassName?: string | undefined;
  children?: ReactNode;
}

/** The chosen change: its head, then what it changed. */
export function ChangePage({
  commit,
  title,
  whatItIs,
  syncState,
  open,
  belowHead,
  bodyClassName,
  children,
}: ChangePageProps): ReactElement {
  // The crumb names what changed, as ci's own does and as the title below it
  // says it, rather than repeating what happened to it.
  useBreadcrumb(changeRoute, title);

  return (
    <Page
      title={title}
      description={
        <WhoChangedIt
          commit={commit}
          whatItIs={whatItIs}
          syncState={syncState}
        />
      }
      {...(open === undefined ? {} : { actions: open })}
      {...(belowHead === undefined ? {} : { belowHead })}
      {...(bodyClassName === undefined ? {} : { bodyClassName })}
    >
      {children}
    </Page>
  );
}

/**
 * The row below a change's head: the language switch, with what the change
 * touched in that language beside it.
 *
 * One row for an Entry's change and for the settings of a Collection, a
 * Component and the Project, because ci draws it the same above all of them.
 * The row takes the room it needs rather than the pane's width, so the sentence
 * stands 12 px after the switch the way ci draws it rather than at the pane's
 * right edge, and the sentence gives way where the switch needs the room for
 * ci's segments, so it wraps instead of the switch collapsing to a dropdown.
 *
 * A Project of one language has nothing to switch between, so the row shows
 * the sentence alone, and nothing at all where there is neither.
 */
export function ChangeLanguageRow({
  supportedLanguages,
  language,
  onLanguageChange,
  says,
  saysSlot,
  className,
}: {
  supportedLanguages: SupportedLanguage[];
  language: SupportedLanguage;
  onLanguageChange: (language: SupportedLanguage) => void;
  /** What the change touched, or `null` where it marks nothing. */
  says: ReactNode | null;
  /** The slot the sentence carries, which each screen's own spec reads it by. */
  saysSlot: string;
  className?: string;
}): ReactElement | null {
  if (supportedLanguages.length < 2 && says === null) {
    return null;
  }

  return (
    <div className={cn('flex w-fit items-center gap-3 pb-2', className)}>
      {supportedLanguages.length > 1 ? (
        <LanguageSwitch
          languages={supportedLanguages.map((candidate) => ({
            language: candidate,
            missing: 0,
            hasError: false,
          }))}
          language={language}
          onLanguageChange={onLanguageChange}
        />
      ) : null}
      {says === null ? null : (
        <span
          data-slot={saysSlot}
          className="min-w-0 text-small text-muted-foreground"
        >
          {says}
        </span>
      )}
    </div>
  );
}
