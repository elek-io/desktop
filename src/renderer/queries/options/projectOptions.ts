import { t } from '@lingui/core/macro';
import {
  queryOptions,
  type MutationFunctionContext,
} from '@tanstack/react-query';

import type {
  DeleteProjectProps,
  ListProjectsProps,
  ProjectHistoryProps,
  ReadProjectProps,
  UpgradeProjectProps,
} from '@elek-io/core';

import { queryClient } from '../client';
import { customMutationOptions, writeToCache } from '../util';

/**
 * What the check of a Project's Git repository needs to know about it: which
 * Project it is, and whether it has a Git repository at all.
 *
 * Narrower than a `Project`, because a Project of another version and one
 * whose files Core cannot read are checked too, and the list answers each of
 * those with its id and its Git repository alone. Every `Project` is one of
 * these.
 */
export interface CheckableProject {
  id: string;
  remoteOriginUrl: string | null;
}

/** The commits a Project's branch is ahead of and behind its remote. Core declares no name for it. */
export type ProjectChanges = Awaited<
  ReturnType<ContextBridgeApi['core']['projects']['getChanges']>
>;

/**
 * How far a Project's branch is ahead of and behind its remote, fetched from the
 * remote first.
 *
 * The one place the call is made, so every caller moves `origin` the same way
 * and the answer can be published to the `getChanges` query below. Anything that
 * needs it outside that query reads it through here and writes what it got into
 * the query's cache, rather than opening a second query over the same call.
 */
export async function fetchProjectChanges(id: string): Promise<ProjectChanges> {
  return await window.ipc.core.projects.getChanges({ id });
}

/**
 * What a Project was last shown as, or `undefined` when the cache no longer
 * holds it.
 *
 * A delete and an upgrade both answer with nothing, so the Project itself is
 * only still reachable out of the cache. Its own read key holds one that
 * opens, and the list holds one that does not: a Project of another version
 * and one whose files Core cannot read stand in the list's `unreadable`, with
 * the name and the Git repository Core read for them anyway. The toast is
 * built before the mutation's own `onSuccess` writes to the cache, see
 * `queries/util.ts`.
 *
 * `name` is `null` for a Project whose own file holds no name to read, which
 * is what leaves a toast saying "Project" in place of one.
 */
function shownProject(
  id: string,
  context: MutationFunctionContext
): { name: string | null; hasGitRepository: boolean } | undefined {
  const read = context.client.getQueryData(
    projectOptions.read({ id }).queryKey
  );

  if (read !== undefined) {
    return { name: read.name, hasGitRepository: read.remoteOriginUrl !== null };
  }

  const list = context.client.getQueryData(projectOptions.list().queryKey);
  const unreadable = list?.unreadable.find((project) => project.id === id);

  return unreadable === undefined
    ? undefined
    : {
        name: unreadable.name,
        hasGitRepository: unreadable.remoteOriginUrl !== null,
      };
}

/**
 * What the toast of a delete says, which is what the dialog that asked said:
 * a Project with a Git repository is removed from this computer, and one
 * without it is deleted, because its folder here was its only copy.
 */
function deletedProjectWords(
  variables: DeleteProjectProps,
  context: MutationFunctionContext
): string {
  const project = shownProject(variables.id, context);

  if (project === undefined || project.name === null) {
    return project?.hasGitRepository === true
      ? t`Project removed from this computer`
      : t`Project deleted`;
  }

  const { name } = project;

  return project.hasGitRepository
    ? t`${name} removed from this computer`
    : t`${name} deleted`;
}

export const projectOptions = {
  create: customMutationOptions({
    mutationFn: window.ipc.core.projects.create,
    meta: {
      method: 'create',
      objectType: 'project',
    },
    toasts: {
      success: (createdProject) => {
        const { name } = createdProject;
        return t`Project ${name} created`;
      },
      error: () => t`Could not create the Project`,
    },
    onSuccess: (createdProject, _variables, _result, context) => {
      writeToCache(
        context.client,
        {
          read: projectOptions.read({ id: createdProject.id }).queryKey,
          list: projectOptions.list().queryKey,
        },
        { method: 'create', object: createdProject }
      );
    },
  }),
  read: (props: ReadProjectProps) =>
    queryOptions({
      queryKey: [
        'projects',
        props.id,
        props.commitHash === undefined ? 'current' : props.commitHash,
      ],
      queryFn: async () => {
        return await window.ipc.core.projects.read(props);
      },
    }),
  history: (props: ProjectHistoryProps) =>
    queryOptions({
      queryKey: ['projects', props.id, 'history'],
      queryFn: async () => {
        return await window.ipc.core.projects.history(props);
      },
    }),
  update: customMutationOptions({
    mutationFn: window.ipc.core.projects.update,
    meta: {
      method: 'update',
      objectType: 'project',
    },
    toasts: {
      success: (updatedProject) => {
        const { name } = updatedProject;
        return t`Project ${name} saved`;
      },
      error: () => t`Could not save the Project`,
    },
    onSuccess: (updatedProject, _variables, _result, context) => {
      writeToCache(
        context.client,
        {
          read: projectOptions.read({ id: updatedProject.id }).queryKey,
          list: projectOptions.list().queryKey,
        },
        { method: 'update', object: updatedProject }
      );
    },
  }),
  /**
   * Brings a Project an older version of elek.io Desktop saved to this one,
   * which is the only way such a Project opens again.
   *
   * It never runs on its own: the editor asks for it on the Project's card,
   * and the dialog there says what the upgrade means for everyone on the
   * Project before anything changes.
   *
   * Core writes the upgrade before it checks the result and pushes it, and
   * undoes everything it did when a step before that stopped it, see Core's
   * `docs/schema-changes.md`. So a refusal leaves the Project either exactly
   * as it was or upgraded and unshared, and which of the two it is stands in
   * the Project's own file. The Projects are therefore read again before the
   * refusal reaches the dialog, so the dialog and the card say the same thing
   * about one Project.
   *
   * The whole Project changes with it, so every read of it is invalidated, the
   * way a synchronization invalidates them.
   */
  upgrade: customMutationOptions({
    mutationFn: async (props: UpgradeProjectProps) => {
      try {
        return await window.ipc.core.projects.upgrade(props);
      } catch (refused) {
        // Awaited, so the dialog that catches this refusal reads a list that
        // already says whether the Project opens in this version.
        await queryClient.invalidateQueries({
          queryKey: projectOptions.list().queryKey,
          refetchType: 'all',
        });
        throw refused;
      }
    },
    meta: {
      method: 'upgrade',
      objectType: 'project',
    },
    toasts: {
      success: (_upgradedProject, variables, context) => {
        const name = shownProject(variables.id, context)?.name;

        return name === undefined || name === null
          ? t`Project upgraded`
          : t`${name} upgraded`;
      },
      error: () => t`Could not upgrade the Project`,
    },
    onSuccess: (_data, variables, _result, context) => {
      // Not awaited: the editor waits in front of the Upgrade dialog, which
      // closes as soon as the upgrade is done. Reading the whole Project again
      // takes seconds, and the page behind the dialog shows what it brings
      // when it lands.
      void context.client.invalidateQueries({
        queryKey: projectOptions.list().queryKey,
        refetchType: 'all',
      });
      void context.client.invalidateQueries({
        queryKey: ['projects', variables.id],
        refetchType: 'all',
      });
    },
  }),
  delete: customMutationOptions({
    mutationFn: window.ipc.core.projects.delete,
    meta: {
      method: 'delete',
      objectType: 'project',
    },
    toasts: {
      success: (_deletedProject, variables, context) =>
        deletedProjectWords(variables, context),
      error: () => t`Could not delete the Project`,
    },
    onSuccess: (_deletedProject, variables, _result, context) => {
      writeToCache(
        context.client,
        {
          read: projectOptions.read({ id: variables.id }).queryKey,
          list: projectOptions.list().queryKey,
        },
        { method: 'delete', id: variables.id }
      );
    },
  }),
  list: (props?: ListProjectsProps) =>
    queryOptions({
      queryKey: ['projects', 'list'],
      queryFn: async () => {
        const projects = await window.ipc.core.projects.list(props);

        // Cache each project individually too
        // so that we can access them directly without refetching later
        projects.list.forEach((project) => {
          queryClient.setQueryData(
            ['projects', project.id, 'current'],
            project
          );
        });

        return projects;
      },
    }),
  clone: customMutationOptions({
    mutationFn: window.ipc.core.projects.clone,
    meta: {
      method: 'clone',
      objectType: 'project',
    },
    toasts: {
      success: (clonedProject) => {
        const { name } = clonedProject;
        return t`Project ${name} cloned`;
      },
      error: () => t`Could not clone the Project`,
    },
    onSuccess: async (_clonedProject, _variables, _result, context) => {
      // The Projects page reads its Projects again rather than taking the one
      // Core answered with into the list it holds. Core clones a Project an
      // older version of elek.io saved as well, and such a Project belongs
      // among the ones the list could not read, with its Upgrade, rather than
      // among the ones that open.
      await context.client.invalidateQueries({
        queryKey: projectOptions.list().queryKey,
        refetchType: 'all',
      });
    },
  }),
  /**
   * The check of the Git repository the Project card runs, on its own every
   * three minutes and at once when Check now is pressed.
   *
   * A read the card answers itself. `throwOnError` is off here rather than at
   * the card, because nothing else reads it, and nothing retries, so a
   * repository that cannot be reached or refused access becomes a state line in
   * the card at once, rather than three retries of waiting and then the root
   * error screen. The card logs the failure the way a pane's boundary logs one,
   * so it still reaches the log file, and Sync and Check now are the retry. The
   * card's reads are the exception to the rule that a screen does not catch a
   * failed read, see contributing/error-handling.md.
   */
  getChanges: (project?: CheckableProject) =>
    queryOptions({
      enabled: project !== undefined && project.remoteOriginUrl !== null,
      queryKey: ['projects', project?.id, 'current', 'changes'],
      queryFn: async () => {
        return await fetchProjectChanges(project!.id);
      },
      throwOnError: false,
      retry: false,
      refetchInterval: 180000, // Refetch changes every 3 minutes
    }),
  synchronize: customMutationOptions({
    mutationFn: window.ipc.core.projects.synchronize,
    meta: {
      method: 'synchronize',
      objectType: 'project',
    },
    toasts: {
      success: () => t`Changes synced`,
      error: () => t`Sync failed`,
    },
    onSuccess: async (_data, variables, _result, context) => {
      // On synchronization anything inside the Project may have changed
      // so we invalidate it entirely
      await context.client.invalidateQueries({
        queryKey: ['projects', 'list'],
        refetchType: 'all',
      });
      await context.client.invalidateQueries({
        queryKey: ['projects', variables.id],
        refetchType: 'all',
      });
    },
  }),
  setRemoteOriginUrl: customMutationOptions({
    mutationFn: window.ipc.core.projects.setRemoteOriginUrl,
    meta: {
      method: 'update',
      objectType: 'project',
    },
    toasts: {
      success: () => t`Git repository saved`,
      error: () => t`Could not save the Git repository`,
    },
    onSuccess: async (_data, variables, _result, context) => {
      // Remote origin URL is part of the Project data
      // so we invalidate it entirely
      await context.client.invalidateQueries({
        queryKey: ['projects', 'list'],
        refetchType: 'all',
      });
      await context.client.invalidateQueries({
        queryKey: ['projects', variables.id],
        refetchType: 'all',
      });
    },
  }),
};
