import {
  expect,
  type Locator,
  type Page,
  type TestInfo,
} from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type {
  CreateProjectProps,
  DeleteProjectProps,
  Project,
  ProjectHistoryProps,
  ProjectHistoryResult,
  SetRemoteOriginUrlProjectProps,
  SupportedLanguage,
  UnreadableProject,
  UpdateProjectProps,
} from '@elek-io/core';

import { testDataDirs } from '../fixtures/electronApp.js';
import { navigate } from './navigation.js';

const defaultProjectProps: CreateProjectProps = {
  name: 'Test Project',
  description: 'A Project created by the E2E tests',
  settings: {
    language: {
      default: 'en',
      supported: ['en'],
    },
  },
};

/**
 * Create a Project directly over IPC, bypassing the UI.
 *
 * Use this to arrange a precondition a test depends on but does not itself
 * verify. To exercise the create flow through the form, use `createProject`.
 */
export async function createProjectViaIpc(
  page: Page,
  overrides: Partial<CreateProjectProps> = {}
): Promise<Project> {
  const props: CreateProjectProps = { ...defaultProjectProps, ...overrides };
  return page.evaluate(async (p) => window.ipc.core.projects.create(p), props);
}

/**
 * List every Project directly over IPC, bypassing the UI.
 *
 * Used to corroborate how many Projects a flow ended up making, which the
 * screen itself does not say.
 */
export async function listProjectsViaIpc(page: Page): Promise<{
  list: Project[];
  unreadable: UnreadableProject[];
  total: number;
}> {
  return page.evaluate(async () => window.ipc.core.projects.list({ limit: 0 }));
}

/**
 * Read a Project's History directly over IPC, bypassing the UI.
 *
 * Used to say what the History holds, newest first, where a screen's own claim
 * is about those changes rather than about the rows: `history` holds the
 * commits that touched the Project's own file and `fullHistory` every commit
 * of it, Assets, Collections and Entries included.
 */
export async function projectHistoryViaIpc(
  page: Page,
  props: ProjectHistoryProps
): Promise<ProjectHistoryResult> {
  return page.evaluate(async (p) => window.ipc.core.projects.history(p), props);
}

/**
 * Update a Project directly over IPC, bypassing the UI. `props` is the full
 * `UpdateProjectProps`, so pass a spread of the Project with the parts adjusted.
 */
export async function updateProjectViaIpc(
  page: Page,
  props: UpdateProjectProps
): Promise<Project> {
  return page.evaluate(async (p) => window.ipc.core.projects.update(p), props);
}

/**
 * Add a language to a Project's supported set directly over IPC.
 *
 * Core writes only the Project file, so everything written before keeps the
 * languages it had. That is the real way a Collection ends up missing a
 * language a later save then demands, which the strict language-aware form
 * schemas validate against.
 */
export async function addProjectLanguageViaIpc(
  page: Page,
  project: Project,
  language: SupportedLanguage
): Promise<Project> {
  return addProjectLanguagesViaIpc(page, project, [language]);
}

/**
 * Add several languages to a Project's supported set in one update over IPC.
 *
 * Core writes and commits the Project file once per update, so a spec that
 * wants many languages asks for them together. One call per language is what
 * the singular above is for, where the Project in between is what the spec is
 * about.
 */
export async function addProjectLanguagesViaIpc(
  page: Page,
  project: Project,
  languages: SupportedLanguage[]
): Promise<Project> {
  return updateProjectViaIpc(page, {
    id: project.id,
    name: project.name,
    description: project.description,
    settings: {
      ...project.settings,
      language: {
        ...project.settings.language,
        supported: [...project.settings.language.supported, ...languages],
      },
    },
  });
}

/**
 * Set a Project's remote `origin` URL directly over IPC, bypassing the UI.
 *
 * Use this to arrange a Project that points at a remote (paired with
 * `setupRemote`) before exercising a flow that depends on that origin.
 */
export async function setRemoteOriginUrlViaIpc(
  page: Page,
  props: SetRemoteOriginUrlProjectProps
): Promise<void> {
  await page.evaluate(
    async (p) => window.ipc.core.projects.setRemoteOriginUrl(p),
    props
  );
}

/**
 * Delete a Project directly over IPC, bypassing the UI.
 *
 * Pass `force: true` to skip Core's delete guards (no origin / unpushed work),
 * used to remove a local copy so a bare mirror holds a Project the local data
 * dir does not, as the clone flow needs.
 */
export async function deleteProjectViaIpc(
  page: Page,
  props: DeleteProjectProps
): Promise<void> {
  await page.evaluate(async (p) => window.ipc.core.projects.delete(p), props);
}

/**
 * How long a real upgrade of a Project takes before its dialog answers.
 *
 * Core fetches the Git repository, takes in what it holds, writes every file
 * it migrates, commits, tags, squash-merges, checks the result the way a sync
 * does and pushes. The whole press answers in about a second on this
 * developer's computer, while one git call of it costs about ten times as much
 * on the Windows runner, so an assertion that waits for it takes this rather
 * than the default of one assertion, and its test takes `test.slow()`.
 */
export const UPGRADE_RUNS = 30000;

/** Where a Project's own git repository sits on this computer. */
export function projectPathOf(testInfo: TestInfo, projectId: string): string {
  return join(testDataDirs(testInfo).dataDir, 'projects', projectId);
}

/** The Project's own file, as the object Core wrote. */
export function readProjectFile(
  testInfo: TestInfo,
  projectId: string
): Record<string, unknown> {
  return JSON.parse(
    readFileSync(
      join(projectPathOf(testInfo, projectId), 'project.json'),
      'utf8'
    )
  ) as Record<string, unknown>;
}

/**
 * Write a file of a Project on this computer and commit it, out of band.
 *
 * `project.json` is the one file that carries the version of the Core that
 * wrote the Project, so writing another version into it is how a spec arranges
 * the Project an older or a newer elek.io Desktop saved, which no call of this
 * Core can write. It is committed, so the Project's working tree stays clean
 * and Core's own guards meet the state they would meet on another computer.
 */
export function commitProjectFile(
  testInfo: TestInfo,
  projectId: string,
  file: { relPath: string; content: string }
): void {
  const path = projectPathOf(testInfo, projectId);
  writeFileSync(join(path, file.relPath), file.content);
  execFileSync('git', ['-C', path, 'add', file.relPath]);
  execFileSync('git', [
    '-C',
    path,
    // Identity is set inline so the runner needs no global git config
    '-c',
    'user.name=E2E Other Version',
    '-c',
    'user.email=e2e-other-version@example.com',
    'commit',
    '--no-verify',
    '-m',
    `Write ${file.relPath} out of band`,
  ]);
}

/**
 * Delete one file of a Project on this computer and commit it, out of band.
 *
 * Core's own delete refuses to leave a reference that leads nowhere, so this
 * is how a spec arranges the tree two merged writes leave behind, which the
 * check Core runs before it shares an upgrade or a sync refuses.
 */
export function deleteFileInProject(
  testInfo: TestInfo,
  projectId: string,
  relPath: string
): void {
  const path = projectPathOf(testInfo, projectId);
  execFileSync('git', ['-C', path, 'rm', relPath]);
  execFileSync('git', [
    '-C',
    path,
    // Identity is set inline so the runner needs no global git config
    '-c',
    'user.name=E2E Other Version',
    '-c',
    'user.email=e2e-other-version@example.com',
    'commit',
    '--no-verify',
    '-m',
    `Delete ${relPath} out of band`,
  ]);
}

/**
 * Say that another version of elek.io saved the Project, out of band.
 *
 * Core opens a Project while the major and the minor of the version in its
 * `project.json` match its own, so another minor there is what makes the
 * Project one this build does not open.
 */
export function saveProjectWithCoreVersion(
  testInfo: TestInfo,
  projectId: string,
  coreVersion: string
): void {
  const project = readProjectFile(testInfo, projectId);
  commitProjectFile(testInfo, projectId, {
    relPath: 'project.json',
    content: JSON.stringify({ ...project, coreVersion }, null, 2),
  });
}

/**
 * Leave a Project's own file unreadable, out of band.
 *
 * Text that is no JSON at all, which is what a file a backup or a merge left
 * behind reads as. Core then knows neither the Project's name nor its version,
 * so the list answers it among the ones it could not read and names it by
 * nothing.
 */
export function breakProjectFile(testInfo: TestInfo, projectId: string): void {
  commitProjectFile(testInfo, projectId, {
    relPath: 'project.json',
    content: 'not a Project at all',
  });
}

/**
 * Route to a Project's dashboard and confirm the app rendered there. The
 * dashboard is a Project route, so the ProjectSidebar (with the Project card
 * and its Sync) renders alongside it.
 */
export async function navigateToProjectDashboard(
  page: Page,
  projectId: string
): Promise<void> {
  await navigate(page, `#/projects/${projectId}/dashboard`);
}

/** Route to a Project's general settings (update) page and confirm it rendered. */
export async function navigateToProjectSettings(
  page: Page,
  projectId: string
): Promise<void> {
  await navigate(page, `#/projects/${projectId}/settings/general`);
}

/** Route to a Project's commit history and confirm the app rendered there. */
export async function navigateToHistory(
  page: Page,
  projectId: string
): Promise<void> {
  await navigate(page, `#/projects/${projectId}/history`);
}

/** Route to the Sync page of a Project's Settings and confirm it rendered. */
export async function navigateToSync(
  page: Page,
  projectId: string
): Promise<void> {
  await navigate(page, `#/projects/${projectId}/settings/version-control`);
}

/** Route to a Project's Assets list and confirm the app rendered there. */
export async function navigateToAssets(
  page: Page,
  projectId: string
): Promise<void> {
  await navigate(page, `#/projects/${projectId}/assets`);
}

/** Route to the Create Project page and confirm the app rendered there. */
export async function navigateToProjectCreate(page: Page): Promise<void> {
  await navigate(page, '#/projects/create');
}

/** Fill the visible fields of the Project form. */
export async function fillProjectForm(
  page: Page,
  props: { name: string; description: string }
): Promise<void> {
  await page.getByLabel('Name', { exact: true }).fill(props.name);
  await page.getByLabel('Description', { exact: true }).fill(props.description);
}

/**
 * One Project's card on the Projects page, by the name the card shows.
 *
 * The card itself rather than its link, because a card of a Project that does
 * not open has none: a card holds a More menu, and a menu cannot stand inside
 * a link, so the name is the link and the card is the cell around it.
 */
export function projectCardOf(page: Page, name: string): Locator {
  return page
    .getByRole('main')
    .locator('[data-slot="project-card"]')
    .filter({ has: page.getByText(name, { exact: true }) });
}

/** The More menu of one Project's card, by the name the card shows. */
export async function openProjectCardMenu(
  page: Page,
  name: string
): Promise<Locator> {
  await projectCardOf(page, name)
    .getByRole('button', { name: `More for ${name}` })
    .click();

  return page.getByRole('menu');
}

/**
 * Open the dialog that downloads a Project from another Git host, from the
 * Projects page or from the Welcome screen.
 */
export async function openDownloadDialog(page: Page): Promise<Locator> {
  await page
    .getByRole('button', { name: 'Download from another Git host' })
    .click();
  const dialog = page.getByRole('dialog');
  await expect(
    dialog.getByRole('heading', { name: 'Download from another Git host' })
  ).toBeVisible();

  return dialog;
}

/** Download a Project from an address through the dialog. */
export async function downloadProject(
  page: Page,
  url: string
): Promise<Locator> {
  const dialog = await openDownloadDialog(page);
  await dialog.getByLabel('Address', { exact: true }).fill(url);
  await dialog.getByRole('button', { name: 'Download' }).click();

  return dialog;
}

/**
 * Create a Project through the form and wait for the redirect to its dashboard.
 * Starts from the Projects list, where the create flow begins, and returns the
 * new Project's id parsed from the resulting route.
 */
export async function createProject(
  page: Page,
  props: { name: string; description: string }
): Promise<string> {
  // Open the create form from the Projects page, whose head carries the button
  // while it lists Projects and whose Welcome screen carries it while it does
  // not.
  await page.getByRole('button', { name: 'Create Project' }).click();
  await expect(page).toHaveURL(/#\/projects\/create/);

  await fillProjectForm(page, props);

  // Submit. create navigates to /projects/{id}, which redirects to the dashboard
  await page.getByRole('button', { name: 'Create Project' }).click();
  await expect(page).toHaveURL(/#\/projects\/[^/]+\/dashboard/);

  const hash = new URL(page.url()).hash;
  const id = hash.split('/')[2];
  if (id === undefined) {
    throw new Error(`Expected a project id in the route, got "${hash}"`);
  }
  return id;
}
