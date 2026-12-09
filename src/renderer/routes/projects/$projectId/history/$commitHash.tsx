import { Trans, useLingui } from '@lingui/react/macro';
import { createFileRoute } from '@tanstack/react-router';
import { type ReactElement } from 'react';

import { AssetChange } from '@renderer/components/history/asset-change';
import { ChangePage } from '@renderer/components/history/change-page';
import { EntryChange } from '@renderer/components/history/entry-change';
import { ProjectChange } from '@renderer/components/history/project-change';
import { ReadFieldsSkeleton } from '@renderer/components/history/read-field';
import { ReleaseChange } from '@renderer/components/history/release-change';
import {
  CollectionChange,
  ComponentChange,
} from '@renderer/components/history/settings-change';
import { Pane } from '@renderer/components/pane';
import { useProject } from '@renderer/hooks/useProject';
import { useProjectState } from '@renderer/hooks/useProjectState';
import { useQueryNoError } from '@renderer/hooks/useQueryNoError';
import {
  changeSyncState,
  type ChangeSyncState,
} from '@renderer/lib/changeSyncState';
import { entryLanguageSearchSchema } from '@renderer/lib/entryLanguage';
import { queryOptions } from '@renderer/queries';

import {
  isVersionedTag,
  type GitCommit,
  type Project,
  type SupportedLanguage,
} from '@elek-io/core';

export const Route = createFileRoute(
  '/projects/$projectId/history/$commitHash'
)({
  component: ProjectHistoryCommitPage,
  // The language an Entry's change is read in lives in the address, as it does
  // in the Entry's own editor, so a link can name one and coming back opens
  // the language that was left open.
  validateSearch: entryLanguageSearchSchema,
});

/**
 * The head of a change this page shows nothing of, which says what changed and
 * nothing more.
 *
 * Two kinds of change land here. One is what a reference naming a Value, or an
 * Entry without its Collection, would leave, which Core writes no commit for
 * today. The other is a website and what a website needs: both are set up
 * outside elek.io Desktop, so the page names what changed and reads neither,
 * which is what keeps what either holds off the screen.
 */
function NothingToShow({
  commit,
  syncState,
  title,
  whatItIs,
}: {
  commit: GitCommit;
  syncState: ChangeSyncState;
  /** What changed, which is also the crumb above it, see `ChangePage`. */
  title: string;
  whatItIs: string;
}): ReactElement {
  return (
    <ChangePage
      commit={commit}
      title={title}
      whatItIs={whatItIs}
      syncState={syncState}
    >
      <p className="py-4 text-muted-foreground">
        <Trans>Desktop can&apos;t show what this change holds.</Trans>
      </p>
    </ChangePage>
  );
}

/**
 * What the chosen change changed, by the kind of object it was about.
 *
 * A Release is answered first, because Core writes it as a change of the
 * Project with the Release's own tag on it, and ci shows it as a Release
 * rather than as the Project.
 */
function WhatItChanged({
  project,
  commit,
  history,
  syncState,
  language,
  onLanguageChange,
}: {
  project: Project;
  commit: GitCommit;
  history: GitCommit[];
  syncState: ChangeSyncState;
  language: SupportedLanguage | undefined;
  onLanguageChange: (language: SupportedLanguage) => void;
}): ReactElement {
  const { t } = useLingui();
  const { method, reference } = commit.message;
  const { tag } = commit;

  if (method === 'release' && tag !== null && isVersionedTag(tag)) {
    return (
      <ReleaseChange
        project={project}
        commit={commit}
        tag={tag}
        syncState={syncState}
      />
    );
  }

  switch (reference.objectType) {
    case 'entry':
      // Core writes an Entry's Collection into the commit, and an Entry cannot
      // be read without it.
      return reference.collectionId === undefined ? (
        <NothingToShow
          commit={commit}
          syncState={syncState}
          title={t`This change`}
          whatItIs={t`A change of this Project`}
        />
      ) : (
        <EntryChange
          project={project}
          commit={commit}
          collectionId={reference.collectionId}
          history={history}
          syncState={syncState}
          search={{ language }}
          onLanguageChange={onLanguageChange}
        />
      );
    case 'asset':
      return (
        <AssetChange
          project={project}
          commit={commit}
          history={history}
          syncState={syncState}
        />
      );
    case 'project':
      return (
        <ProjectChange
          project={project}
          commit={commit}
          history={history}
          syncState={syncState}
        />
      );
    case 'collection':
      return (
        <CollectionChange
          project={project}
          commit={commit}
          history={history}
          syncState={syncState}
          search={{ language }}
          onLanguageChange={onLanguageChange}
        />
      );
    case 'component':
      return (
        <ComponentChange
          project={project}
          commit={commit}
          history={history}
          syncState={syncState}
          search={{ language }}
          onLanguageChange={onLanguageChange}
        />
      );
    // A website and the Contract it follows are named as what they are. Both
    // are added and changed outside elek.io Desktop, which has no screen for
    // either, and neither is read here, so the page says nothing of what they
    // hold.
    case 'destination':
      return (
        <NothingToShow
          commit={commit}
          syncState={syncState}
          title={t`A website`}
          whatItIs={t`A website of this Project`}
        />
      );
    case 'contract':
      return (
        <NothingToShow
          commit={commit}
          syncState={syncState}
          title={t`What a website needs`}
          whatItIs={t`What a website of this Project needs`}
        />
      );
    // A Value belongs to an Entry, whose own id the commit does not carry, so
    // there is nothing to read it from.
    case 'value':
      return (
        <NothingToShow
          commit={commit}
          syncState={syncState}
          title={t`This change`}
          whatItIs={t`A change of this Project`}
        />
      );
  }
}

/** The chosen change, with the state of the Git repository it is read against. */
function ChosenChange({
  project,
  commit,
  history,
}: {
  project: Project;
  commit: GitCommit;
  history: GitCommit[];
}): ReactElement {
  const navigate = Route.useNavigate();
  const { language } = Route.useSearch();
  // The same check the sidebar's Project card runs above this pane, so the
  // head here and the groups of the list beside it cannot disagree, and a
  // check that failed is a state rather than the error screen, see
  // contributing/error-handling.md.
  const state = useProjectState(project);
  const syncState = changeSyncState({ state, whenUntold: 'plain' })(commit);

  return (
    <WhatItChanged
      project={project}
      commit={commit}
      history={history}
      syncState={syncState}
      language={language}
      onLanguageChange={(next) => {
        // It replaces rather than pushes, so the way back leads out of the
        // change rather than through every language that was looked at, and
        // the change stays where it was scrolled to.
        void navigate({
          search: (previous) => ({ ...previous, language: next }),
          replace: true,
          resetScroll: false,
        });
      }}
    />
  );
}

/**
 * The change the address names, shown in the pane beside the list.
 *
 * Which change it is comes out of the Project's History, which the list beside
 * this pane already read, so opening one change after another costs no read of
 * its own.
 */
function ProjectHistoryCommitPage(): ReactElement {
  const { t } = useLingui();

  const { projectId, commitHash } = Route.useParams();
  const {
    projectQuery: { data: project, isPending: isReadingProject },
  } = useProject();
  const { data: history, isPending: isReadingHistory } = useQueryNoError(
    queryOptions.projects.history({ id: projectId })
  );
  const commit = isReadingHistory
    ? undefined
    : history.fullHistory.find((listed) => listed.hash === commitHash);

  return (
    <Pane name={t`this change`}>
      {isReadingProject || isReadingHistory ? (
        <div className="p-(--pane-edge)">
          <ReadFieldsSkeleton label={t`Reading this change`} />
        </div>
      ) : commit === undefined ? (
        // In plain text without the gradient, because the Project's History is
        // not empty, as a filter without matches says so plainly.
        <div className="flex flex-1 items-center justify-center p-(--pane-edge)">
          <p className="text-center text-muted-foreground">
            <Trans>This change isn&apos;t in the History of this Project</Trans>
          </p>
        </div>
      ) : (
        <ChosenChange
          project={project}
          commit={commit}
          history={history.fullHistory}
        />
      )}
    </Pane>
  );
}
