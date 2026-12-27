import {
  expect,
  type Locator,
  type Page,
  type TestInfo,
} from '@playwright/test';
import { format } from 'date-fns';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { uuid, type CoreErrorReason } from '@elek-io/core';

import { test, testDataDirs } from '../fixtures/electronApp.js';
import { coreVersionOfThisCommit } from '../helpers/app.js';
import { createAssetViaIpc, makeTempFile, pngBytes } from '../helpers/asset.js';
import {
  createCollectionViaIpc,
  dynamicFieldDefinition,
  emailFieldDefinition,
  referenceFieldDefinition,
  textFieldDefinition,
} from '../helpers/collection.js';
import { createComponentViaIpc } from '../helpers/component.js';
import { dismissAlertDialog } from '../helpers/dialog.js';
import {
  componentValue,
  createEntryViaIpc,
  referenceValue,
  stringValue,
  updateEntryViaIpc,
} from '../helpers/entry.js';
import { errorScreenTitle } from '../helpers/error.js';
import {
  stubCoreHang,
  stubCoreReject,
  stubCoreRejectWithType,
  stubCoreRejectWithTypeOnce,
  stubCoreResolve,
} from '../helpers/ipc.js';
import { recordLogsViaIpc, recordedLogs } from '../helpers/log.js';
import {
  projectCard,
  projectSidebar,
  verifyCurrentRouteHash,
  waitForProjectCard,
} from '../helpers/navigation.js';
import {
  createProjectViaIpc,
  navigateToProjectDashboard,
  setRemoteOriginUrlViaIpc,
} from '../helpers/project.js';
import {
  expectReleaseCreated,
  listReleasesViaIpc,
  navigateToReleases,
  openReleaseDialog,
} from '../helpers/release.js';
import {
  commitFileOnRemote,
  commitUnrelatedFileOnRemote,
  deleteEntryOnRemote,
  localDraftSha,
  pushMainAheadOnRemote,
  remoteBranches,
  remoteDraftSha,
  setupRemote,
} from '../helpers/remote.js';
import { setTheme } from '../helpers/theme.js';
import { setUserViaIpc } from '../helpers/user.js';
import {
  MINIMUM_WINDOW_SIZE,
  resizeWindow,
  waitForLayout,
} from '../helpers/window.js';

/**
 * The dialog that answers a failed sync.
 *
 * It carries `role="alertdialog"`, since it answers something the editor just
 * started and is waiting for, so it is addressed by that role rather than by
 * its title, which the card's own state line repeats.
 */
function syncDialog(page: Page): Locator {
  return page.getByRole('alertdialog');
}

/**
 * The one sentence the dialog leads with, which says what stopped the sync and
 * what to do next.
 *
 * Addressed as the dialog's own description, so an assertion on its whole text
 * says that this one sentence stands there and nothing else: a sentence naming
 * every cause the type could stand for would fail it.
 */
function syncDialogSentence(page: Page): Locator {
  return syncDialog(page).locator('[data-slot="dialog-description"]');
}

/**
 * Every cause Core names a refused synchronization with, and the sentence the
 * dialog leads with for it.
 *
 * Written out as an editor reads them, and typed against Core's own list, so a
 * cause a Core release adds fails this spec's type check until it is here with
 * a sentence of its own. Core carries a cause on every refusal of a sync, on
 * the `PreconditionFailed` of each state below and on the `VersionSkew` of the
 * two Core versions, see its git-and-sync doc.
 *
 * Four are arranged for real, each in a test of its own: a repository holding
 * something else, a file something outside the app left in the Project, a
 * `main` on the repository that was published on another computer, and the same
 * text changed on two computers. The rest are injected at the channel, since a
 * local bare repository on its own is none of the things they need: a Git host
 * that refuses an atomic push or cannot serve Git LFS, a repository that keeps
 * moving, a read-only Core, a provisioned copy, a Project set to another
 * version of its content, a git loader that fails or elek.io Cloud.
 *
 * Two of them no sync names at all, a theme's address without a tagged version
 * and a build that could not read an object of a provisioned copy, and two it
 * names as a `VersionSkew`: a Project an older or a newer elek.io Desktop
 * saved. They are worded all the same, because the map that words them is the
 * one place Core's list is kept, so each is injected here like the rest. A
 * newer version the sync meets as a `VersionSkew` takes the message about one
 * in place of its sentence, which `projects.spec.ts` drives.
 */
const SYNC_CAUSE_SENTENCES = {
  remote_holds_something_else:
    'The Git repository holds something other than this Project. Ask whoever set up this Project for an empty Git repository.',
  uncommitted_changes:
    "Something outside elek.io Desktop changed this Project's files, so they cannot be synced as they are. Ask whoever set up this Project.",
  not_on_draft:
    'Something outside elek.io Desktop set this Project to another version of its content, so ask whoever set up this Project.',
  remote_main_without_draft:
    'The Git repository holds a published Release this computer does not have. Sync on the computer that published it, then sync here again.',
  remote_without_atomic_push:
    'This Git host cannot take all of the changes in one go, which elek.io Desktop needs. Ask whoever set up this Project for another Git host.',
  git_lfs_endpoint_unusable:
    "The Git repository will not take this Project's Assets. Ask whoever set up this Project to turn on Git LFS there, or to use another Git host.",
  textual_conflict:
    'The same text was changed here and on another computer, so the two cannot be put together. Ask whoever set up this Project.',
  remote_advanced:
    'Somebody else kept syncing with the Git repository while this sync ran. Try again.',
  read_only_mode:
    'elek.io Desktop is set up to read content only, so it cannot sync. Ask whoever set it up on this computer.',
  provisioned_copy:
    'This Project is a copy made for building a site, so it cannot sync. Remove it and download the Project again to work on it.',
  git_library_missing:
    'Git on this computer is missing a part it needs. Ask whoever set up this computer to install it.',
  remote_names_no_project:
    'The address this Project syncs with names no Project on elek.io Cloud. Ask whoever set up this Project to check it.',
  project_on_another_host:
    'elek.io Cloud keeps this Project somewhere other than the address it syncs with. Ask whoever set up this Project to check that address.',
  cloud_unreachable:
    "Can't reach elek.io Cloud. Check your internet connection and try again.",
  git_host_unreachable:
    "elek.io Cloud could not reach this Project's Git host. Try again later.",
  theme_without_version:
    'The Git repository a website of this Project is built from has tagged no version yet. Ask whoever set up this Project.',
  unreadable_objects:
    "Some of this Project's files can't be read, so they cannot be used as they are. Ask whoever set up this Project.",
  older_core_version:
    'An older version of elek.io saved this Project. Upgrade it on the Projects page to open it in this version.',
  newer_core_version:
    'A newer version of elek.io saved this Project. Install the update to open it.',
} satisfies Record<CoreErrorReason, string>;

/** The line the dialog closes a cause's own sentence with. */
const NOTHING_SYNCED =
  'Nothing was synced, and your changes stay on this computer.';

/**
 * What the dialog leads with instead where it has no sentence for the cause:
 * the same fact, and the only next step left.
 */
const NOTHING_SYNCED_TRY_AGAIN = `${NOTHING_SYNCED} Try again, and ask whoever set up this Project if it keeps failing.`;

/** Where a Project's own git repository sits on this computer. */
function projectPathOf(testInfo: TestInfo, projectId: string): string {
  return join(testDataDirs(testInfo).dataDir, 'projects', projectId);
}

/**
 * One file of a Project on this computer, as the object Core wrote.
 *
 * What a second computer wrote is arranged from it: the same file under an id
 * of its own is what a Project cloned and worked on elsewhere brings back,
 * which no write of Core's own can produce in one repository.
 */
function projectFile(
  projectPath: string,
  relPath: string
): Record<string, unknown> {
  return JSON.parse(readFileSync(join(projectPath, relPath), 'utf8')) as Record<
    string,
    unknown
  >;
}

/**
 * A moment `seconds` after Core wrote the object of a Project's file, as Core
 * writes one.
 *
 * What the other computer's own copy of an object is stamped with, so the two
 * fall in the same minute: that is how far apart two people adding the same
 * Collection are, and it is what asks the moment beside each name to carry its
 * seconds.
 */
function createdSecondsAfter(
  projectPath: string,
  relPath: string,
  seconds: number
): string {
  const own = new Date(String(projectFile(projectPath, relPath)['created']));

  return new Date(own.getTime() + seconds * 1000).toISOString();
}

/**
 * A Project pointed at a reachable bare origin with one local commit on top,
 * opened on its Dashboard, and the Sync that is therefore enabled.
 *
 * The arrangement every injected refusal below starts from, so each test says
 * what it injects rather than repeating the mirror, the origin and the commit.
 */
async function arrangeSyncableProject(
  page: Page,
  testInfo: TestInfo,
  projectId: string
): Promise<Locator> {
  const projectPath = join(
    testDataDirs(testInfo).dataDir,
    'projects',
    projectId
  );
  const remote = setupRemote(testInfo, { mirror: projectPath });
  await setRemoteOriginUrlViaIpc(page, { id: projectId, url: remote.url });
  await createCollectionViaIpc(page, { projectId });

  await navigateToProjectDashboard(page, projectId);
  const synchronize = page.getByRole('button', { name: 'Sync' });
  await expect(synchronize).toBeEnabled();

  return synchronize;
}

test.describe('Sync', () => {
  test('round-trips a local change to the remote and clears the ahead count', async ({
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);

    // Mirror the Project's draft branch into a bare origin, so it starts
    // level with the remote. clone --bare copies the refs without a working tree
    // or an LFS push, which a plain bare remote cannot serve.
    const projectPath = join(
      testDataDirs(testInfo).dataDir,
      'projects',
      project.id
    );
    const remote = setupRemote(testInfo, { mirror: projectPath });
    await setRemoteOriginUrlViaIpc(mainWindow, {
      id: project.id,
      url: remote.url,
    });

    // One real local write moves draft ahead of the remote by one commit, so
    // there is something to push.
    await createCollectionViaIpc(mainWindow, { projectId: project.id });

    // The sidebar's Sync lives on Project routes and enables only when there is
    // something to sync (ahead 1 here).
    await navigateToProjectDashboard(mainWindow, project.id);
    const synchronize = mainWindow.getByRole('button', { name: 'Sync' });
    await expect(synchronize).toBeEnabled();

    // The commit the push should land on the remote. A pull that rebases onto an
    // ancestor is a no-op, so the local draft SHA does not move during the sync.
    const expectedSha = localDraftSha(projectPath);

    await synchronize.click();

    // Corroborate the round-trip on the runner: the remote's draft ref reaches the
    // local commit, proving the push landed, without inspecting file contents.
    // Poll until it arrives, since the sync (fetch, rebase, push) is in flight.
    await expect
      .poll(() => remoteDraftSha(remote.path), { timeout: 30000 })
      .toBe(expectedSha);

    // Sync resolved, so ahead/behind are back to zero and the button returns to
    // disabled. The button lives in the sidebar, so its still being there (rather
    // than gone with the whole view) also shows the sync did not hit the root
    // error boundary, and the fixture's console check backs that up.
    await expect(synchronize).toBeDisabled();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/${project.id}/dashboard`)
    );
  });

  test('makes the first push to an empty remote with main and draft', async ({
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);

    // An empty bare repository, as a Git host creates one without a README.
    // Since Core 0.25 synchronize() makes the first push there itself.
    const remote = setupRemote(testInfo);
    await setRemoteOriginUrlViaIpc(mainWindow, {
      id: project.id,
      url: remote.url,
    });

    // Before the first push every local commit counts as ahead, so the
    // control is enabled without a further write
    await navigateToProjectDashboard(mainWindow, project.id);
    const synchronize = mainWindow.getByRole('button', { name: 'Sync' });
    await expect(synchronize).toBeEnabled();

    await synchronize.click();

    // The remote now holds both branches, draft at the local commit. Which
    // refs land is Core's, so only the branch names and the draft ref are
    // observed, not their contents.
    await expect
      .poll(() => remoteBranches(remote.path), { timeout: 30000 })
      .toEqual(['draft', 'main']);
    const projectPath = join(
      testDataDirs(testInfo).dataDir,
      'projects',
      project.id
    );
    expect(remoteDraftSha(remote.path)).toBe(localDraftSha(projectPath));
    await expect(synchronize).toBeDisabled();
  });

  test('surfaces a repository holding something else in place', async ({
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);

    // A repository a Git host created with a README holds refs that share no
    // history with the Project, which Core refuses rather than merging.
    const remote = setupRemote(testInfo);
    commitUnrelatedFileOnRemote(testInfo, remote.path, {
      relPath: 'README.md',
      content: '# Created by the Git host\n',
    });
    await setRemoteOriginUrlViaIpc(mainWindow, {
      id: project.id,
      url: remote.url,
    });

    await navigateToProjectDashboard(mainWindow, project.id);
    const synchronize = mainWindow.getByRole('button', { name: 'Sync' });
    await expect(synchronize).toBeEnabled();

    await synchronize.click();

    // Core refuses with PreconditionFailed, which the card answers in the sync
    // dialog, not the root error boundary (the fixture's console check confirms
    // no error escaped). The description names the one cause Core named it
    // with, not the others that type stands for, and the dialog says once that
    // nothing was synced.
    const dialog = syncDialog(mainWindow);
    await expect(
      dialog.getByRole('heading', { name: 'Sync failed' })
    ).toBeVisible();
    await expect(syncDialogSentence(mainWindow)).toHaveText(
      SYNC_CAUSE_SENTENCES.remote_holds_something_else
    );
    await expect(
      dialog.getByText(
        'Nothing was synced, and your changes stay on this computer.'
      )
    ).toHaveCount(1);

    // Nothing was pushed: the remote still holds only the branch it came with.
    expect(remoteBranches(remote.path)).toEqual(['main']);

    // Dismissing the dialog leaves the app usable, as the Project is untouched,
    // and the card keeps one line about the failure with the way back into the
    // dialog.
    await dismissAlertDialog(mainWindow);
    await expect(synchronize).toBeEnabled();
    const card = projectCard(mainWindow);
    await expect(card.getByText('Sync failed')).toBeVisible();
    await card.getByRole('button', { name: 'Show why' }).click();
    await expect(dialog).toBeVisible();
  });

  test('stops a sync that would orphan a reference and pushes nothing', async ({
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);

    // A Collection whose Entries can point at one another (an optional single
    // entry reference alongside the required title).
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [textFieldDefinition(), referenceFieldDefinition()],
    });

    // E2 references E1. Both are valid writes, so Core's write-time gate passes.
    // Core requires a value for the optional reference field even when it holds
    // no target, so E1 carries an empty reference.
    const target = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({ en: 'Target' }),
        related: referenceValue(),
      },
    });
    await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({ en: 'Source' }),
        related: referenceValue(target.id, collection.id),
      },
    });

    // Mirror the current draft (with both Entries and the reference) into a bare
    // origin, then point the Project at it.
    const projectPath = join(
      testDataDirs(testInfo).dataDir,
      'projects',
      project.id
    );
    const remote = setupRemote(testInfo, { mirror: projectPath });
    await setRemoteOriginUrlViaIpc(mainWindow, {
      id: project.id,
      url: remote.url,
    });

    // Delete the reference target on the remote, out of band. This bypasses
    // Core's delete gate, so the remote's draft tree now holds a dangling
    // reference (the Source Entry still points at the deleted Target).
    deleteEntryOnRemote(
      testInfo,
      remote.path,
      `collections/${collection.id}/${target.id}.json`
    );

    // A local commit so the histories diverge: now local is ahead by this Entry
    // and behind by the remote's delete commit.
    await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({ en: 'Local only' }),
        related: referenceValue(),
      },
    });

    const beforeSha = remoteDraftSha(remote.path);

    await navigateToProjectDashboard(mainWindow, project.id);
    const synchronize = mainWindow.getByRole('button', { name: 'Sync' });
    await expect(synchronize).toBeEnabled();

    await synchronize.click();

    // The pull rebases the local Entry onto the remote (Target deleted), then the
    // pre-push integrity scan finds the dangling reference and rejects with a
    // Conflict without pushing. The desktop app answers that in the sync
    // dialog, not the root error boundary (the fixture's console check confirms
    // no error escaped).
    const dialog = syncDialog(mainWindow);
    await expect(
      dialog.getByRole('heading', { name: 'Sync failed' })
    ).toBeVisible();
    // The description reflects the preserved CoreError type: the integrity gate
    // rejects with a Conflict, so the dialog names the reference whose target is
    // gone rather than falling back to the generic sentence.
    await expect(
      dialog.getByText(
        'Each field below points at an Entry or an Asset that no longer exists, because it was deleted here or on another computer. Open each Entry, choose something else or empty the field, then sync again.'
      )
    ).toBeVisible();

    // Core names the Entry that holds the broken reference and the field it
    // sits in, which the dialog lists as a link by the Entry's own title and
    // the field's own label, never by the ids Core sent. Following the link
    // opens that Entry.
    const row = dialog.getByRole('listitem');
    await expect(row).toHaveCount(1);
    await expect(row.getByRole('link', { name: 'Source' })).toBeVisible();
    await expect(row.getByText('Related')).toBeVisible();
    await expect(dialog.getByText(target.id)).toBeHidden();
    await expect(dialog.getByText('Conflict', { exact: true })).toBeHidden();

    // Nothing was pushed: the remote's draft ref is exactly where it was, so the
    // local-only Entry never reached the shared remote.
    expect(remoteDraftSha(remote.path)).toBe(beforeSha);

    const source = await dialog
      .getByRole('link', { name: 'Source' })
      .getAttribute('href');
    expect(source).toContain(`/collections/${collection.id}/`);

    // Dismissing the dialog leaves the app usable (not crashed or mid-rebase):
    // the dashboard and its sidebar still render.
    await dismissAlertDialog(mainWindow);
    await expect(synchronize).toBeVisible();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/${project.id}/dashboard`)
    );
  });

  test('pulls a remote commit so the behind count drives to zero', async ({
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);

    // Mirror the Project's draft into a bare origin (starts level), point
    // the Project at it, then advance the remote by one commit out of band. Now
    // local is behind the remote by that commit with nothing ahead.
    const projectPath = join(
      testDataDirs(testInfo).dataDir,
      'projects',
      project.id
    );
    const remote = setupRemote(testInfo, { mirror: projectPath });
    await setRemoteOriginUrlViaIpc(mainWindow, {
      id: project.id,
      url: remote.url,
    });
    // A Core-shaped commit (its trailers mark it an "update project"), so
    // getChanges counts it as behind. A plain out-of-band commit would be
    // invisible to getChanges (it filters to Core commits), so the sidebar
    // would never see the behind change. This mirrors a collaborator's push.
    commitFileOnRemote(
      testInfo,
      remote.path,
      { relPath: 'note.txt', content: 'from the remote' },
      { method: 'update', reference: { objectType: 'project', id: project.id } }
    );

    // Local is behind: its draft ref differs from the (now advanced) remote's.
    // This runner-side ref check corroborates the arrangement without inspecting
    // file contents, the mirror image of the ahead-path round-trip above.
    const remoteSha = remoteDraftSha(remote.path);
    expect(localDraftSha(projectPath)).not.toBe(remoteSha);

    // The sidebar detected the behind change (ahead is 0 here, so an enabled
    // Synchronize can only mean behind > 0). Exact counts are Core's, so the
    // button state, not the number, is what proves the desktop reflected it.
    await navigateToProjectDashboard(mainWindow, project.id);
    const synchronize = mainWindow.getByRole('button', { name: 'Sync' });
    await expect(synchronize).toBeEnabled();

    await synchronize.click();

    // The pull brings the remote commit into the local draft: the local draft ref
    // reaches the remote's (a pure fast-forward, so the remote does not move).
    // Poll while the sync (fetch, rebase, push) is in flight.
    await expect
      .poll(() => localDraftSha(projectPath), { timeout: 30000 })
      .toBe(remoteSha);

    // Sync resolved, so ahead/behind are back to zero and the button returns to
    // disabled, still in the sidebar (so the view was not replaced by the root
    // error boundary, backed by the fixture's console check).
    await expect(synchronize).toBeDisabled();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/${project.id}/dashboard`)
    );
  });

  test('routes a sync failure that carries no type to the root error boundary', async ({
    mainWindow,
    electronApp,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const synchronize = await arrangeSyncableProject(
      mainWindow,
      testInfo,
      project.id
    );

    // Make the sync reject with an error that carries no CoreError type at all.
    // The sync mutation answers four types in the sync dialog, so everything
    // else must reach the root error boundary. Guards the throwOnError
    // predicate against a regression to a blanket throwOnError: false (see the
    // projects delete spec for the full rationale).
    await stubCoreReject(electronApp, 'core:projects:synchronize');

    await synchronize.click();

    // The failure propagates: the root error boundary replaces the view and the
    // sync dialog never opens.
    await expect(errorScreenTitle(mainWindow)).toBeVisible();
    await expect(syncDialog(mainWindow)).toBeHidden();
  });

  test('routes a sync failure of an unhandled type to the root error boundary, and logs it', async ({
    mainWindow,
    electronApp,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const synchronize = await arrangeSyncableProject(
      mainWindow,
      testInfo,
      project.id
    );

    await recordLogsViaIpc(electronApp);
    // A type that does carry a CoreError type and is still not one of the four
    // the dialog answers, which is the other leg of the predicate: the dialog's
    // set is read off one list, so a type outside it reaches the error screen.
    await stubCoreRejectWithType(
      electronApp,
      'core:projects:synchronize',
      'NotFound'
    );

    await synchronize.click();

    await expect(errorScreenTitle(mainWindow)).toBeVisible();
    await expect(syncDialog(mainWindow)).toBeHidden();

    // It is logged with its type, which is what the suppression of a handled
    // type must not reach.
    const logged = (await recordedLogs(electronApp)).filter(
      (record) =>
        record.level === 'error' &&
        record.meta['error.type'] === 'NotFound' &&
        record.meta['elek.method'] === 'synchronize'
    );
    expect(logged.length).toBeGreaterThan(0);
  });

  test('answers a refusal in a toast with Retry once focus has moved on', async ({
    mainWindow,
    electronApp,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const synchronize = await arrangeSyncableProject(
      mainWindow,
      testInfo,
      project.id
    );

    // The refusal is held back long enough to move focus away from Sync while
    // the sync is in flight, which is the state ci answers with a toast rather
    // than a dialog: a dialog would take the keyboard from whatever the editor
    // moved to.
    await stubCoreRejectWithType(
      electronApp,
      'core:projects:synchronize',
      'Unauthorized',
      { delayMs: 1500 }
    );

    await synchronize.click();
    await expect(synchronize).toBeFocused();
    await projectSidebar(mainWindow)
      .getByRole('link', { name: 'Dashboard' })
      .focus();

    // The toast says what did not happen and offers the way back, and no dialog
    // opens over whatever the editor moved to.
    const toast = mainWindow.getByText('Sync failed').first();
    await expect(toast).toBeVisible({ timeout: 20000 });
    await expect(
      mainWindow.getByRole('button', { name: 'Retry' })
    ).toBeVisible();
    await expect(syncDialog(mainWindow)).toBeHidden();

    // The card keeps the failure as a lasting state, and Show why opens the
    // dialog the toast did not, with the sentence for the type Core raised.
    const card = projectCard(mainWindow);
    await expect(card.getByText('Sync failed')).toBeVisible();
    await card.getByRole('button', { name: 'Show why' }).click();
    await expect(
      syncDialog(mainWindow).getByText(
        'The Git repository refused access, so ask whoever set up this Project.'
      )
    ).toBeVisible();
  });

  test('syncs again when Retry in the toast is pressed', async ({
    mainWindow,
    electronApp,
  }, testInfo) => {
    // Two synchronizations, one of them a real push, and the invalidation each
    // one awaits.
    test.slow();
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const synchronize = await arrangeSyncableProject(
      mainWindow,
      testInfo,
      project.id
    );

    // The first sync is refused late enough to move focus off Sync, which is
    // what answers in a toast, and every sync after it reaches Core, so Retry
    // has something that can go through.
    await stubCoreRejectWithTypeOnce(
      electronApp,
      'core:projects:synchronize',
      'Unauthorized',
      { delayMs: 1500 }
    );

    await synchronize.click();
    await expect(synchronize).toBeFocused();
    await projectSidebar(mainWindow)
      .getByRole('link', { name: 'Dashboard' })
      .focus();

    const retry = mainWindow.getByRole('button', { name: 'Retry' });
    await expect(retry).toBeVisible({ timeout: 20000 });

    await retry.click();

    // Retry starts the synchronization again rather than only closing the
    // toast: this one goes through, so the Project ends up level with its Git
    // repository and the card holds no failure any more. The failure goes last,
    // because the card clears it only once the reads the sync invalidated have
    // come back.
    const card = projectCard(mainWindow);
    await expect(card.getByText('Everything synced')).toBeVisible({
      timeout: 20000,
    });
    await expect(synchronize).toBeDisabled();
    await expect(card.getByText('Sync failed')).toBeHidden({ timeout: 20000 });
  });

  test('keeps the Sync failed line with Show why until a sync goes through', async ({
    mainWindow,
    electronApp,
  }, testInfo) => {
    // Two synchronizations, one of them a real push, and the invalidation each
    // one awaits.
    test.slow();
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const synchronize = await arrangeSyncableProject(
      mainWindow,
      testInfo,
      project.id
    );

    // One refusal and then a Core that answers as usual, so the line the card
    // holds can be watched across a sync that goes through.
    await stubCoreRejectWithTypeOnce(
      electronApp,
      'core:projects:synchronize',
      'Unauthorized'
    );

    await synchronize.click();
    await expect(
      syncDialog(mainWindow).getByRole('heading', { name: 'Sync failed' })
    ).toBeVisible();
    await dismissAlertDialog(mainWindow);

    // The dialog is gone and the card still says what happened, with the way
    // back into it.
    const card = projectCard(mainWindow);
    const failed = card.getByText('Sync failed');
    const showWhy = card.getByRole('button', { name: 'Show why' });
    await expect(failed).toBeVisible();
    await expect(showWhy).toBeVisible();

    // The line is announced, since it arrives while the editor may be looking
    // somewhere else, and it is told by its word and its icon rather than by
    // its color.
    const told = await mainWindow.evaluate(() => {
      const line = Array.from(
        document.querySelectorAll('[data-slot="project-card"] [role="status"]')
      ).find(
        (candidate) => candidate.textContent?.includes('Sync failed') === true
      );
      if (line === undefined) {
        throw new Error('The card says nothing about the failed sync');
      }
      return {
        role: line.getAttribute('role'),
        icons: line.querySelectorAll('svg').length,
      };
    });
    expect(told.role).toBe('status');
    expect(told.icons).toBe(1);

    // A sync that goes through ends it: neither the line nor Show why outlives
    // the failure it is about.
    await expect(synchronize).toBeEnabled();
    await synchronize.click();
    await expect(failed).toBeHidden({ timeout: 20000 });
    await expect(showWhy).toHaveCount(0);
  });

  test('names each field Core named once, by its own label inside a Component item and by its slug where the field is gone', async ({
    mainWindow,
    electronApp,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    // A Component whose own reference field carries the slug the Collection
    // uses too, which is what tells the two labels apart: a field inside a
    // Component item is defined by the Component, not by the Collection.
    const component = await createComponentViaIpc(mainWindow, {
      projectId: project.id,
      name: { en: 'Hero' },
      slug: 'hero',
      fieldDefinitions: [
        referenceFieldDefinition({ label: { en: 'Hero image' } }),
      ],
    });
    const naming = textFieldDefinition({
      slug: 'name',
      label: { en: 'Name' },
    });
    // Its own slug, since the arrangement below adds a Collection of its own
    // and Core refuses a second one under the same slug.
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      name: { singular: { en: 'Blog post' }, plural: { en: 'Blog posts' } },
      slug: { singular: 'blog-post', plural: 'blog-posts' },
      fieldDefinitions: [
        textFieldDefinition(),
        naming,
        referenceFieldDefinition(),
        dynamicFieldDefinition({ ofComponents: [component.id] }),
      ],
      // The second field names the Entries, so each row below reads the field
      // the Collection chose rather than the first one holding text.
      entryTitleFieldDefinitionId: naming.id,
    });
    const section = uuid();
    const entry = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({ en: 'The first field' }),
        name: stringValue({ en: 'Spring opening hours' }),
        related: referenceValue(),
        sections: componentValue([
          {
            id: section,
            componentId: component.id,
            values: { related: referenceValue() },
          },
        ]),
      },
    });
    const synchronize = await arrangeSyncableProject(
      mainWindow,
      testInfo,
      project.id
    );

    // The set of references Core can name that no local repository can be
    // arranged into: the same field reached through both carriers it stores a
    // reference in, one inside a Component item, which Core names with the
    // chain of hops down to it, and one in a field the Collection no longer
    // has, which is what a field removed between the write and the sync
    // leaves.
    await stubCoreRejectWithType(
      electronApp,
      'core:projects:synchronize',
      'Conflict',
      {
        cause: [
          {
            collectionId: collection.id,
            entryId: entry.id,
            fieldSlug: 'related',
            via: 'reference',
            componentPath: [],
            targetKind: 'entry',
            targetId: entry.id,
            targetCollectionId: collection.id,
          },
          {
            collectionId: collection.id,
            entryId: entry.id,
            fieldSlug: 'related',
            via: 'mdast',
            componentPath: [],
            targetKind: 'entry',
            targetId: entry.id,
            targetCollectionId: collection.id,
          },
          {
            collectionId: collection.id,
            entryId: entry.id,
            fieldSlug: 'related',
            via: 'reference',
            componentPath: [
              {
                fieldSlug: 'sections',
                itemId: section,
                componentId: component.id,
              },
            ],
            targetKind: 'entry',
            targetId: entry.id,
            targetCollectionId: collection.id,
          },
          {
            collectionId: collection.id,
            entryId: entry.id,
            fieldSlug: 'a-field-that-went',
            via: 'reference',
            componentPath: [],
            targetKind: 'asset',
            targetId: entry.id,
            targetCollectionId: null,
          },
        ],
      }
    );

    await synchronize.click();

    // One row per field rather than one per broken id, so the dialog offers one
    // way into each field.
    const dialog = syncDialog(mainWindow);
    const rows = dialog.getByRole('listitem');
    await expect(rows).toHaveCount(3);
    await expect(
      rows.filter({ hasText: 'Related' }).getByRole('link')
    ).toHaveText('Spring opening hours');
    await expect(dialog.getByText('The first field')).toHaveCount(0);

    // The field inside the Component item keeps a row of its own, named by the
    // label that Component gave it rather than by the Collection's label for
    // the same slug, or by the slug itself.
    const nested = rows.filter({ hasText: 'Hero image' });
    await expect(nested).toHaveCount(1);
    await expect(nested.getByRole('link')).toHaveText('Spring opening hours');

    // A field no longer defined at all is named by the slug a site reads its
    // Value under, since there is no label left to read.
    await expect(rows.filter({ hasText: 'a-field-that-went' })).toHaveCount(1);
  });

  test('answers a refusal in the dialog while focus is still on Sync, and gives focus back', async ({
    mainWindow,
    electronApp,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const synchronize = await arrangeSyncableProject(
      mainWindow,
      testInfo,
      project.id
    );

    // The fourth type the dialog answers, which no local bare repository can
    // produce: a git command that failed at all, most often a repository
    // nothing can reach.
    await stubCoreRejectWithType(
      electronApp,
      'core:projects:synchronize',
      'Internal'
    );

    await synchronize.click();

    const dialog = syncDialog(mainWindow);
    await expect(
      dialog.getByText(
        'The Git repository could not be reached, so check your connection and try again.'
      )
    ).toBeVisible();

    // Nothing of the refusal but the app's own sentence: no type, and no list
    // where Core named nothing.
    await expect(dialog.getByText('Internal')).toBeHidden();
    await expect(dialog.getByRole('listitem')).toHaveCount(0);

    // The dialog took focus, and gives it back to Sync when it closes. While
    // it is open the rest of the window is inert, so where focus is is read
    // off the document rather than through a role outside the dialog. Polled,
    // because the dialog moves focus a frame after it is on screen.
    await expect
      .poll(async () =>
        mainWindow.evaluate(
          () => document.activeElement?.closest('[role="alertdialog"]') !== null
        )
      )
      .toBe(true);
    await dialog.getByRole('button', { name: 'Close' }).first().click();
    await expect(dialog).toBeHidden();
    await expect(synchronize).toBeFocused();
  });

  test('names the files something outside the app left in the Project', async ({
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const synchronize = await arrangeSyncableProject(
      mainWindow,
      testInfo,
      project.id
    );

    // A file nothing in the app wrote, sitting in the Project's folder. Core
    // counts it as a change nobody committed and refuses to rebase against
    // one, so this is the second cause a local repository can be arranged
    // into.
    writeFileSync(
      join(
        testDataDirs(testInfo).dataDir,
        'projects',
        project.id,
        'left-behind.txt'
      ),
      'Written outside elek.io Desktop\n'
    );

    await synchronize.click();

    await expect(syncDialogSentence(mainWindow)).toHaveText(
      SYNC_CAUSE_SENTENCES.uncommitted_changes
    );
    // Core attaches the files nobody committed as the cause of this one, each
    // a path inside the repository. Nothing reads them, so the dialog neither
    // names one nor draws a row out of them.
    await expect(
      syncDialog(mainWindow).getByText('left-behind.txt')
    ).toBeHidden();
    await expect(syncDialog(mainWindow).getByRole('listitem')).toHaveCount(0);
  });

  test('names a published Release the Git repository holds and this computer does not', async ({
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);

    // A repository holding this Project's `main` one commit further on than
    // this computer, and no `draft`, which is what a Release published on
    // another computer and pushed on its own leaves behind. Core refuses
    // rather than pushing a `draft` that would leave the two apart, so this is
    // the third cause a local repository can be arranged into.
    const remote = setupRemote(testInfo);
    pushMainAheadOnRemote(
      join(testDataDirs(testInfo).dataDir, 'projects', project.id),
      remote.path
    );
    await setRemoteOriginUrlViaIpc(mainWindow, {
      id: project.id,
      url: remote.url,
    });

    await navigateToProjectDashboard(mainWindow, project.id);
    const synchronize = mainWindow.getByRole('button', { name: 'Sync' });
    await expect(synchronize).toBeEnabled();

    await synchronize.click();

    await expect(syncDialogSentence(mainWindow)).toHaveText(
      SYNC_CAUSE_SENTENCES.remote_main_without_draft
    );
    await expect(syncDialog(mainWindow).getByText(NOTHING_SYNCED)).toHaveCount(
      1
    );
    // Nothing was pushed: the repository still holds the one branch it was
    // given, so the `draft` Core refused to push is not there.
    expect(remoteBranches(remote.path)).toEqual(['main']);
  });

  test('names the same text changed on two computers', async ({
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [textFieldDefinition()],
    });
    const entry = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: { title: stringValue({ en: 'Written here' }) },
    });

    const projectPath = join(
      testDataDirs(testInfo).dataDir,
      'projects',
      project.id
    );
    const remote = setupRemote(testInfo, { mirror: projectPath });
    await setRemoteOriginUrlViaIpc(mainWindow, {
      id: project.id,
      url: remote.url,
    });

    // The same Value written differently on the remote, out of band, and then
    // here, so the rebase meets two changes to one line and stops on them.
    const relPath = `collections/${collection.id}/${entry.id}.json`;
    commitFileOnRemote(
      testInfo,
      remote.path,
      {
        relPath,
        content: readFileSync(join(projectPath, relPath), 'utf8').replace(
          'Written here',
          'Written on another computer'
        ),
      },
      {
        method: 'update',
        reference: {
          objectType: 'entry',
          id: entry.id,
          collectionId: collection.id,
        },
      }
    );
    await updateEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      id: entry.id,
      values: { title: stringValue({ en: 'Written here again' }) },
    });

    await navigateToProjectDashboard(mainWindow, project.id);
    const synchronize = mainWindow.getByRole('button', { name: 'Sync' });
    await expect(synchronize).toBeEnabled();

    await synchronize.click();

    await expect(syncDialogSentence(mainWindow)).toHaveText(
      SYNC_CAUSE_SENTENCES.textual_conflict
    );
    // Core's own message, which names the rebase, and git's output, which Core
    // hands it as the cause, both stay out of the dialog.
    const dialog = syncDialog(mainWindow);
    await expect(dialog.getByText('Rebase')).toBeHidden();
    await expect(dialog.getByText(relPath)).toBeHidden();
    await expect(dialog.getByText(NOTHING_SYNCED)).toHaveCount(1);
  });

  test('names the one cause Core refused the sync for, and no other', async ({
    mainWindow,
    electronApp,
  }, testInfo) => {
    // One refusal per cause Core has a value for, each with its own dialog.
    test.slow();
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const synchronize = await arrangeSyncableProject(
      mainWindow,
      testInfo,
      project.id
    );

    const dialog = syncDialog(mainWindow);

    for (const [reason, sentence] of Object.entries(SYNC_CAUSE_SENTENCES)) {
      await stubCoreRejectWithType(
        electronApp,
        'core:projects:synchronize',
        'PreconditionFailed',
        { reason }
      );

      await synchronize.click();

      // The whole description, so the sentence for this one cause is all it
      // says: a sentence listing the causes the type stands for would fail it.
      await expect(syncDialogSentence(mainWindow)).toHaveText(sentence);
      // What Core named is a value for code to branch on, so the cause's own
      // name never reaches the editor, and nor does the type.
      await expect(dialog.getByText(reason)).toBeHidden();
      await expect(
        dialog.getByText('PreconditionFailed', { exact: true })
      ).toBeHidden();
      // Said once, below the sentence, for every cause.
      await expect(dialog.getByText(NOTHING_SYNCED)).toHaveCount(1);

      await dismissAlertDialog(mainWindow);
    }
  });

  test('names both Collections that ended up under one slug, with the slug they share, and opens each in one step', async ({
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      name: { singular: { en: 'Blog post' }, plural: { en: 'Blog posts' } },
      slug: { singular: 'blog-post', plural: 'blog-posts' },
    });
    const projectPath = projectPathOf(testInfo, project.id);
    const remote = setupRemote(testInfo, { mirror: projectPath });
    await setRemoteOriginUrlViaIpc(mainWindow, {
      id: project.id,
      url: remote.url,
    });

    // The same Collection added on another computer, under an id of its own.
    // Its name is the same as well, since a slug is taken from the name, which
    // is what makes this the ordinary case rather than the rare one. It was
    // added two seconds after this one, so the two fall in the same minute.
    const twin = uuid();
    commitFileOnRemote(
      testInfo,
      remote.path,
      {
        relPath: `collections/${twin}/collection.json`,
        content: JSON.stringify({
          ...projectFile(
            projectPath,
            `collections/${collection.id}/collection.json`
          ),
          id: twin,
          created: createdSecondsAfter(
            projectPath,
            `collections/${collection.id}/collection.json`,
            2
          ),
        }),
      },
      { method: 'create', reference: { objectType: 'collection', id: twin } }
    );

    // A local commit, so the Project is ahead of its repository and behind it.
    await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      name: { singular: { en: 'Event' }, plural: { en: 'Events' } },
      slug: { singular: 'event', plural: 'events' },
    });

    const beforeSha = remoteDraftSha(remote.path);

    await navigateToProjectDashboard(mainWindow, project.id);
    const synchronize = mainWindow.getByRole('button', { name: 'Sync' });
    await expect(synchronize).toBeEnabled();

    await synchronize.click();

    // The sentence is the one for a slug two of them share, and nothing about
    // a deleted Entry or Asset.
    await expect(syncDialogSentence(mainWindow)).toHaveText(
      'The Collections, Components or Assets below ended up under one slug, because each was added here and on another computer. Open each and give all but one another slug, then sync again.'
    );

    // Both are named by the name the Project knows them under, each with the
    // slug they share beside it, and neither by the ids Core sent.
    const dialog = syncDialog(mainWindow);
    const rows = dialog.getByRole('listitem');
    await expect(rows).toHaveCount(2);
    await expect(rows.getByRole('link', { name: 'Blog posts' })).toHaveCount(2);
    await expect(rows.filter({ hasText: 'blog-posts' })).toHaveCount(2);
    await expect(dialog.getByText(twin)).toBeHidden();
    await expect(dialog.getByText(collection.id)).toBeHidden();
    await expect(dialog.getByText(NOTHING_SYNCED)).toHaveCount(1);

    // They carry one name, so what tells them apart is the moment each was
    // added, which no two rows read the same.
    const texts = await rows.allInnerTexts();
    expect(texts[0]).not.toBe(texts[1]);

    // Each row opens its own settings, in one step from the dialog.
    const hrefs = await rows
      .getByRole('link')
      .evaluateAll((links) =>
        links.map((link) => link.getAttribute('href') ?? '')
      );
    expect(new Set(hrefs).size).toBe(2);
    await rows.first().getByRole('link').click();
    await expect(mainWindow).toHaveURL(
      new RegExp(
        `#/projects/${project.id}/collections/(${collection.id}|${twin})/update`
      )
    );

    // Nothing was pushed: the repository's draft is where the other computer's
    // own commit left it, so the local Collection never reached it.
    expect(remoteDraftSha(remote.path)).toBe(beforeSha);
  });

  test('names both Components that ended up under one slug, and opens each in one step', async ({
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const component = await createComponentViaIpc(mainWindow, {
      projectId: project.id,
      name: { en: 'Hero' },
      slug: 'hero',
    });
    const projectPath = projectPathOf(testInfo, project.id);
    const remote = setupRemote(testInfo, { mirror: projectPath });
    await setRemoteOriginUrlViaIpc(mainWindow, {
      id: project.id,
      url: remote.url,
    });

    // The same Component added on the other computer, under its own id and
    // another name, so this one is told apart by the name alone.
    const twin = uuid();
    commitFileOnRemote(
      testInfo,
      remote.path,
      {
        relPath: `components/${twin}/component.json`,
        content: JSON.stringify({
          ...projectFile(
            projectPath,
            `components/${component.id}/component.json`
          ),
          id: twin,
          name: { en: 'Opening hours' },
        }),
      },
      { method: 'create', reference: { objectType: 'component', id: twin } }
    );

    await createCollectionViaIpc(mainWindow, { projectId: project.id });

    await navigateToProjectDashboard(mainWindow, project.id);
    const synchronize = mainWindow.getByRole('button', { name: 'Sync' });
    await expect(synchronize).toBeEnabled();

    await synchronize.click();

    await expect(syncDialogSentence(mainWindow)).toHaveText(
      'The Collections, Components or Assets below ended up under one slug, because each was added here and on another computer. Open each and give all but one another slug, then sync again.'
    );

    // Each by its own name, with the slug they share beside it, and neither
    // with the moment it was added, since their names already differ.
    const dialog = syncDialog(mainWindow);
    const rows = dialog.getByRole('listitem');
    await expect(rows).toHaveCount(2);
    await expect(rows.getByRole('link', { name: 'Hero' })).toHaveCount(1);
    await expect(rows.getByRole('link', { name: 'Opening hours' })).toHaveCount(
      1
    );
    await expect(rows.filter({ hasText: 'hero' })).toHaveCount(2);
    await expect(rows.getByText(/^added /)).toHaveCount(0);

    await dialog.getByRole('link', { name: 'Opening hours' }).click();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/${project.id}/components/${twin}`)
    );
  });

  test('names both Assets that ended up under one slug, with the slug they share, and opens each in one step', async ({
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const asset = await createAssetViaIpc(mainWindow, {
      projectId: project.id,
      filePath: makeTempFile(testInfo, 'showroom.png', pngBytes),
      name: 'showroom',
      slug: 'showroom',
    });
    const projectPath = projectPathOf(testInfo, project.id);
    const remote = setupRemote(testInfo, { mirror: projectPath });
    await setRemoteOriginUrlViaIpc(mainWindow, {
      id: project.id,
      url: remote.url,
    });

    // The same file added on another computer, under an id of its own and the
    // slug this one holds, which is what two editors adding one photo leave.
    // Its name is the same as well, since both are suggested from the file, so
    // the moment each was added is what tells the two rows apart.
    const twin = uuid();
    commitFileOnRemote(
      testInfo,
      remote.path,
      {
        relPath: `assets/${twin}.json`,
        content: JSON.stringify({
          ...projectFile(projectPath, `assets/${asset.id}.json`),
          id: twin,
          created: createdSecondsAfter(
            projectPath,
            `assets/${asset.id}.json`,
            2
          ),
        }),
      },
      { method: 'create', reference: { objectType: 'asset', id: twin } }
    );

    // A local commit, so the Project is ahead of its repository and behind it.
    await createCollectionViaIpc(mainWindow, { projectId: project.id });

    const beforeSha = remoteDraftSha(remote.path);

    await navigateToProjectDashboard(mainWindow, project.id);
    const synchronize = mainWindow.getByRole('button', { name: 'Sync' });
    await expect(synchronize).toBeEnabled();

    await synchronize.click();

    // The sentence is the one for a slug two of them share, and it names
    // Assets among what can end up under one.
    await expect(syncDialogSentence(mainWindow)).toHaveText(
      'The Collections, Components or Assets below ended up under one slug, because each was added here and on another computer. Open each and give all but one another slug, then sync again.'
    );

    // Both are named by the file name the Project knows them under, each with
    // the slug they share beside it, and neither by the ids Core sent.
    const dialog = syncDialog(mainWindow);
    const rows = dialog.getByRole('listitem');
    await expect(rows).toHaveCount(2);
    await expect(rows.getByRole('link', { name: 'showroom.png' })).toHaveCount(
      2
    );
    await expect(rows.filter({ hasText: 'showroom' })).toHaveCount(2);
    await expect(dialog.getByText(twin)).toBeHidden();
    await expect(dialog.getByText(asset.id)).toBeHidden();
    await expect(dialog.getByText(NOTHING_SYNCED)).toHaveCount(1);

    // They carry one name, so what tells them apart is the moment each was
    // added, which no two rows read the same.
    const texts = await rows.allInnerTexts();
    expect(texts[0]).not.toBe(texts[1]);

    // Each row opens its own pane, in one step from the dialog, which is where
    // an Asset carries its Slug.
    const hrefs = await rows
      .getByRole('link')
      .evaluateAll((links) =>
        links.map((link) => link.getAttribute('href') ?? '')
      );
    expect(new Set(hrefs).size).toBe(2);
    expect(hrefs.map((href) => href.slice(href.indexOf('#'))).sort()).toEqual(
      [
        `#/projects/${project.id}/assets/${asset.id}`,
        `#/projects/${project.id}/assets/${twin}`,
      ].sort()
    );
    // The one this computer added is the one followed, because the other's
    // binary never arrived with the refused sync, so its pane would draw a
    // preview of a file that is not there.
    await rows
      .getByRole('link')
      .and(mainWindow.locator(`[href$="${asset.id}"]`))
      .click();
    await expect(mainWindow).toHaveURL(
      (url) => url.hash === `#/projects/${project.id}/assets/${asset.id}`
    );

    // Nothing was pushed: the repository's draft is where the other computer's
    // own commit left it.
    expect(remoteDraftSha(remote.path)).toBe(beforeSha);
  });

  test('names each Component of a ring and opens its settings', async ({
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    // Two Components one way round, which is every write Core takes: a ring
    // can only come out of two computers' changes meeting.
    const inner = await createComponentViaIpc(mainWindow, {
      projectId: project.id,
      name: { en: 'Hero' },
      slug: 'hero',
      fieldDefinitions: [textFieldDefinition()],
    });
    const outer = await createComponentViaIpc(mainWindow, {
      projectId: project.id,
      name: { en: 'Teaser' },
      slug: 'teaser',
      fieldDefinitions: [dynamicFieldDefinition({ ofComponents: [inner.id] })],
    });
    const projectPath = projectPathOf(testInfo, project.id);
    const remote = setupRemote(testInfo, { mirror: projectPath });
    await setRemoteOriginUrlViaIpc(mainWindow, {
      id: project.id,
      url: remote.url,
    });

    // The other computer gave the inner Component a field holding the outer
    // one, which closes the ring once the two trees are put together.
    commitFileOnRemote(
      testInfo,
      remote.path,
      {
        relPath: `components/${inner.id}/component.json`,
        content: JSON.stringify({
          ...projectFile(projectPath, `components/${inner.id}/component.json`),
          fieldDefinitions: [
            dynamicFieldDefinition({ ofComponents: [outer.id] }),
          ],
        }),
      },
      { method: 'update', reference: { objectType: 'component', id: inner.id } }
    );

    await createCollectionViaIpc(mainWindow, { projectId: project.id });

    await navigateToProjectDashboard(mainWindow, project.id);
    const synchronize = mainWindow.getByRole('button', { name: 'Sync' });
    await expect(synchronize).toBeEnabled();

    await synchronize.click();

    await expect(syncDialogSentence(mainWindow)).toHaveText(
      'The Components below hold each other in a ring, so each of them would contain itself. Open one of them and take the Component it holds off its field, then sync again.'
    );

    // Each Component of the ring once, by its own name, each a link into its
    // own settings.
    const dialog = syncDialog(mainWindow);
    const rows = dialog.getByRole('listitem');
    await expect(rows).toHaveCount(2);
    await expect(rows.getByRole('link', { name: 'Hero' })).toHaveCount(1);
    await expect(rows.getByRole('link', { name: 'Teaser' })).toHaveCount(1);
    await expect(dialog.getByText(inner.id)).toBeHidden();

    await dialog.getByRole('link', { name: 'Hero' }).click();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/${project.id}/components/${inner.id}`)
    );
  });

  test('names the Entries that ended up in a Collection holding one', async ({
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      holdsOneEntry: true,
      name: {
        singular: { en: 'Contact details' },
        plural: { en: 'Contact details' },
      },
      slug: { singular: 'contact-detail', plural: 'contact-details' },
      fieldDefinitions: [textFieldDefinition()],
    });
    const entry = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: { title: stringValue({ en: 'Written here' }) },
    });
    const projectPath = projectPathOf(testInfo, project.id);
    const remote = setupRemote(testInfo, { mirror: projectPath });
    await setRemoteOriginUrlViaIpc(mainWindow, {
      id: project.id,
      url: remote.url,
    });

    // A second Entry of that Collection, written on the other computer, which
    // Core refuses on a write of its own and a merge brings in all the same.
    const second = uuid();
    commitFileOnRemote(
      testInfo,
      remote.path,
      {
        relPath: `collections/${collection.id}/${second}.json`,
        content: JSON.stringify({
          ...projectFile(
            projectPath,
            `collections/${collection.id}/${entry.id}.json`
          ),
          id: second,
          values: { title: stringValue({ en: 'Written on another computer' }) },
        }),
      },
      {
        method: 'create',
        reference: {
          objectType: 'entry',
          id: second,
          collectionId: collection.id,
        },
      }
    );

    await createCollectionViaIpc(mainWindow, { projectId: project.id });

    await navigateToProjectDashboard(mainWindow, project.id);
    const synchronize = mainWindow.getByRole('button', { name: 'Sync' });
    await expect(synchronize).toBeEnabled();

    await synchronize.click();

    await expect(syncDialogSentence(mainWindow)).toHaveText(
      'The Entries below ended up in a Collection that holds one Entry only, because they were added here and on another computer. Delete all but one, then sync again.'
    );

    // Both Entries by the title somebody wrote, each a link into the Entry.
    const dialog = syncDialog(mainWindow);
    const rows = dialog.getByRole('listitem');
    await expect(rows).toHaveCount(2);
    await expect(rows.getByRole('link', { name: 'Written here' })).toHaveCount(
      1
    );
    await expect(
      rows.getByRole('link', { name: 'Written on another computer' })
    ).toHaveCount(1);
    await expect(dialog.getByText(second)).toBeHidden();
    await expect(dialog.getByText(NOTHING_SYNCED)).toHaveCount(1);

    await dialog
      .getByRole('link', { name: 'Written on another computer' })
      .click();
    await expect(mainWindow).toHaveURL(
      new RegExp(
        `#/projects/${project.id}/collections/${collection.id}/${second}/update`
      )
    );
  });

  test('names the two Entries holding one unique Value, with the Value they share', async ({
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const naming = textFieldDefinition({ slug: 'name', label: { en: 'Name' } });
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [naming, emailFieldDefinition({ isUnique: true })],
      entryTitleFieldDefinitionId: naming.id,
    });
    const entry = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        name: stringValue({ en: 'Mara Klein' }),
        email: stringValue({ en: 'mara@autohaus-ebersfelde.de' }),
      },
    });
    const projectPath = projectPathOf(testInfo, project.id);
    const remote = setupRemote(testInfo, { mirror: projectPath });
    await setRemoteOriginUrlViaIpc(mainWindow, {
      id: project.id,
      url: remote.url,
    });

    // The same person written again on the other computer, with the one
    // address the field keeps unique and the same title beside it, two seconds
    // after this one, so the two fall in the same minute.
    const second = uuid();
    commitFileOnRemote(
      testInfo,
      remote.path,
      {
        relPath: `collections/${collection.id}/${second}.json`,
        content: JSON.stringify({
          ...projectFile(
            projectPath,
            `collections/${collection.id}/${entry.id}.json`
          ),
          id: second,
          created: createdSecondsAfter(
            projectPath,
            `collections/${collection.id}/${entry.id}.json`,
            2
          ),
        }),
      },
      {
        method: 'create',
        reference: {
          objectType: 'entry',
          id: second,
          collectionId: collection.id,
        },
      }
    );

    await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      name: { singular: { en: 'Event' }, plural: { en: 'Events' } },
      slug: { singular: 'event', plural: 'events' },
    });

    await navigateToProjectDashboard(mainWindow, project.id);
    const synchronize = mainWindow.getByRole('button', { name: 'Sync' });
    await expect(synchronize).toBeEnabled();

    await synchronize.click();

    await expect(syncDialogSentence(mainWindow)).toHaveText(
      'The Entries below hold one Value in a field that has to differ in each, because they were changed here and on another computer. Open each and change all but one, then sync again.'
    );

    // Both Entries, the field they share by its own label, and the one Value
    // they both hold, which is what the editor changes.
    const dialog = syncDialog(mainWindow);
    const rows = dialog.getByRole('listitem');
    await expect(rows).toHaveCount(2);
    await expect(rows.getByRole('link', { name: 'Mara Klein' })).toHaveCount(2);
    await expect(rows.filter({ hasText: 'Email' })).toHaveCount(2);
    await expect(
      rows.filter({ hasText: 'mara@autohaus-ebersfelde.de' })
    ).toHaveCount(2);

    // They carry one title as well, so the moment each was added tells them
    // apart.
    const texts = await rows.allInnerTexts();
    expect(texts[0]).not.toBe(texts[1]);

    // The Value reaches the dialog and nothing else: no row shows the ids Core
    // named, and the error screen was never reached.
    await expect(dialog.getByText(second)).toBeHidden();
    await expect(errorScreenTitle(mainWindow)).toBeHidden();
  });

  test('names the kinds of file Core cannot read, and whom to ask', async ({
    mainWindow,
    electronApp,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const synchronize = await arrangeSyncableProject(
      mainWindow,
      testInfo,
      project.id
    );

    // What a line by line merge of two files that each parse can leave, which
    // no local repository can be arranged into: Core names each file with the
    // error reading it raised and that error's own message, which can hold a
    // Value a schema rejected.
    const unreadableEntry = uuid();
    const contract = uuid();
    await stubCoreRejectWithType(
      electronApp,
      'core:projects:synchronize',
      'Conflict',
      {
        cause: [
          {
            objectType: 'collection',
            id: uuid(),
            type: 'BadRequest',
            message: 'Invalid collection file: icon "Blog posts" is unknown',
          },
          {
            objectType: 'entry',
            collectionId: uuid(),
            id: unreadableEntry,
            type: 'BadRequest',
            message:
              'Invalid entry file: values.email.content.en holds "mara@autohaus"',
          },
          {
            objectType: 'entry',
            collectionId: uuid(),
            id: uuid(),
            type: 'BadRequest',
            message: 'Invalid entry file: values.title is missing',
          },
          // Two copies of what one website needs, which is what a Contract's
          // folder holds one of per version, so the row counts its files
          // rather than its websites.
          {
            objectType: 'contract',
            id: contract,
            version: '1.0.0',
            type: 'BadRequest',
            message: 'Invalid contract file',
          },
          {
            objectType: 'contract',
            id: contract,
            version: '1.1.0',
            type: 'BadRequest',
            message: 'Invalid contract file',
          },
        ],
      }
    );

    await synchronize.click();

    await expect(syncDialogSentence(mainWindow)).toHaveText(
      "The files below can't be read any more, because the same file was changed here and on another computer. Ask whoever set up this Project."
    );

    // One row per kind rather than one per file, since a file nothing can read
    // has no name to be named by, with how many files of that kind Core named,
    // which is what whoever repairs them acts on one at a time.
    const dialog = syncDialog(mainWindow);
    const rows = dialog.getByRole('listitem');
    await expect(rows).toHaveCount(3);
    await expect(rows.filter({ hasText: 'A Collection' })).toHaveCount(1);
    await expect(rows.filter({ hasText: '2 Entries' })).toHaveCount(1);
    await expect(
      rows.filter({ hasText: 'What a website needs, in 2 files' })
    ).toHaveCount(1);
    // The kind Core named twice reads as neither the one it named once nor as
    // a row per file.
    await expect(rows.filter({ hasText: '2 Collections' })).toHaveCount(0);
    await expect(rows.filter({ hasText: /^An Entry/ })).toHaveCount(0);

    // Neither the ids Core named nor the messages it sent, which hold what
    // somebody wrote.
    await expect(dialog.getByText(unreadableEntry)).toBeHidden();
    await expect(dialog.getByText('mara@autohaus')).toBeHidden();
    await expect(dialog.getByText('BadRequest')).toBeHidden();
    await expect(dialog.getByText(NOTHING_SYNCED)).toHaveCount(1);
  });

  test('names the settings holding a field that points at a Component that is gone', async ({
    mainWindow,
    electronApp,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const component = await createComponentViaIpc(mainWindow, {
      projectId: project.id,
    });
    const sections = dynamicFieldDefinition({
      ofComponents: [component.id],
      label: { en: 'Sections' },
    });
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      name: { singular: { en: 'Blog post' }, plural: { en: 'Blog posts' } },
      slug: { singular: 'blog-post', plural: 'blog-posts' },
      fieldDefinitions: [textFieldDefinition(), sections],
    });
    const synchronize = await arrangeSyncableProject(
      mainWindow,
      testInfo,
      project.id
    );

    // A field left naming a Component the other computer deleted, which no
    // write of Core's own leaves behind.
    await stubCoreRejectWithType(
      electronApp,
      'core:projects:synchronize',
      'Conflict',
      {
        cause: [
          {
            objectType: 'collection',
            id: collection.id,
            fieldDefinitionId: sections.id,
            componentId: uuid(),
          },
        ],
      }
    );

    await synchronize.click();

    await expect(syncDialogSentence(mainWindow)).toHaveText(
      'Each field below points at a Component that is no longer in this Project, because it was deleted here or on another computer. Open each and take that Component off the field, then sync again.'
    );

    // The settings that define the field, by the Collection's own name, with
    // the field's own label beside it.
    const dialog = syncDialog(mainWindow);
    const rows = dialog.getByRole('listitem');
    await expect(rows).toHaveCount(1);
    await expect(rows.getByRole('link', { name: 'Blog posts' })).toHaveCount(1);
    await expect(rows.filter({ hasText: 'Sections' })).toHaveCount(1);
    await expect(dialog.getByText(sections.id)).toBeHidden();

    await rows.getByRole('link').click();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/${project.id}/collections/${collection.id}/update`)
    );
  });

  test('names a website by its own name, and whom to ask about it', async ({
    mainWindow,
    electronApp,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const synchronize = await arrangeSyncableProject(
      mainWindow,
      testInfo,
      project.id
    );

    // Two websites of the Project, which nothing in the app adds yet: one is
    // given to Core through its CLI, by whoever set the Project up. Their
    // answer is canned rather than arranged, because a website comes from a
    // theme's git repository with a Contract tagged in it.
    const website = {
      id: uuid(),
      objectType: 'destination',
      name: 'autohaus-ebersfelde.de',
      kind: 'website',
      created: '2026-11-02T09:00:00.000Z',
      updated: null,
    };
    // Added two seconds after the first, so the two fall in the same minute.
    const twin = {
      ...website,
      id: uuid(),
      created: '2026-11-02T09:00:02.000Z',
    };
    await stubCoreResolve(electronApp, 'core:destinations:list', {
      total: 2,
      limit: 0,
      offset: 0,
      list: [twin, website],
      unreadable: [],
    });

    // A row of one website's Mapping its theme no longer asks for, which is
    // the one of the two that names a single website.
    await stubCoreRejectWithType(
      electronApp,
      'core:projects:synchronize',
      'Conflict',
      {
        cause: [
          {
            destinationId: website.id,
            version: '1.1.0',
            contractCollectionId: uuid(),
            contractFieldDefinitionId: uuid(),
          },
          {
            destinationId: website.id,
            version: '1.1.0',
            contractCollectionId: uuid(),
          },
        ],
      }
    );

    await synchronize.click();

    await expect(syncDialogSentence(mainWindow)).toHaveText(
      'The websites below are set to fill something they no longer ask for, because the Project and the website changed apart. Ask whoever set up this Project.'
    );

    // The website by the name it was given, once for the two rows Core named,
    // and with no way in: elek.io Desktop has no screen for a website.
    const dialog = syncDialog(mainWindow);
    const rows = dialog.getByRole('listitem');
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText('autohaus-ebersfelde.de');
    await expect(rows.getByRole('link')).toHaveCount(0);
    await expect(dialog.getByText(website.id)).toBeHidden();

    await dismissAlertDialog(mainWindow);

    // And two websites under one name, which only whoever set the Project up
    // can rename. Each is named all the same, and the moment each was added
    // tells the two apart.
    await stubCoreRejectWithType(
      electronApp,
      'core:projects:synchronize',
      'Conflict',
      {
        cause: [{ objectType: 'destination', ids: [website.id, twin.id] }],
      }
    );

    await synchronize.click();

    await expect(syncDialogSentence(mainWindow)).toHaveText(
      'The websites below ended up under one name, because each was added here and on another computer. Ask whoever set up this Project.'
    );
    await expect(rows).toHaveCount(2);
    await expect(
      rows.filter({ hasText: 'autohaus-ebersfelde.de' })
    ).toHaveCount(2);
    const texts = await rows.allInnerTexts();
    expect(texts[0]).not.toBe(texts[1]);
  });

  test('reads the Project websites again every time the dialog opens', async ({
    mainWindow,
    electronApp,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const synchronize = await arrangeSyncableProject(
      mainWindow,
      testInfo,
      project.id
    );

    // One website of the Project, whose answer is canned because a website
    // comes from a theme's git repository with a Contract tagged in it.
    const website = {
      id: uuid(),
      objectType: 'destination',
      name: 'autohaus-ebersfelde.de',
      kind: 'website',
      created: '2026-11-02T09:00:00.000Z',
      updated: null,
    };
    const listed = (name: string): Record<string, unknown> => ({
      total: 1,
      limit: 0,
      offset: 0,
      list: [{ ...website, name }],
      unreadable: [],
    });
    await stubCoreResolve(
      electronApp,
      'core:destinations:list',
      listed(website.name)
    );
    await stubCoreRejectWithType(
      electronApp,
      'core:projects:synchronize',
      'Conflict',
      {
        cause: [
          {
            destinationId: website.id,
            version: '1.1.0',
            contractCollectionId: uuid(),
          },
        ],
      }
    );

    await synchronize.click();

    const rows = syncDialog(mainWindow).getByRole('listitem');
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText(website.name);

    await dismissAlertDialog(mainWindow);

    // What the rebase of the next refused sync brings in. The app caches every
    // read forever and only a sync that went through invalidates the Project,
    // so a dialog reading the list it read before would name the website that
    // is no longer there.
    await stubCoreResolve(
      electronApp,
      'core:destinations:list',
      listed('ebersfelde-motors.de')
    );

    await projectCard(mainWindow)
      .getByRole('button', { name: 'Show why' })
      .click();

    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText('ebersfelde-motors.de');
    await expect(rows).not.toContainText(website.name);
  });

  test('names the Entry of a Collection no list in the cache holds, read by its own id', async ({
    mainWindow,
    electronApp,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const synchronize = await arrangeSyncableProject(
      mainWindow,
      testInfo,
      project.id
    );

    // A Collection and an Entry added after the screen behind the dialog read
    // its Collections, which is what a refused sync leaves: Core's scan runs
    // after the rebase, so what it pulled is in the Project while every list
    // in the cache is still the one from before.
    const naming = textFieldDefinition({ slug: 'name', label: { en: 'Name' } });
    const arrived = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      name: { singular: { en: 'Offer' }, plural: { en: 'Offers' } },
      slug: { singular: 'offer', plural: 'offers' },
      fieldDefinitions: [naming, referenceFieldDefinition()],
      entryTitleFieldDefinitionId: naming.id,
    });
    const entry = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: arrived.id,
      values: {
        name: stringValue({ en: 'Winter tires' }),
        related: referenceValue(),
      },
    });

    await stubCoreRejectWithType(
      electronApp,
      'core:projects:synchronize',
      'Conflict',
      {
        cause: [
          {
            collectionId: arrived.id,
            entryId: entry.id,
            fieldSlug: 'related',
            via: 'reference',
            componentPath: [],
            targetKind: 'asset',
            targetId: uuid(),
            targetCollectionId: null,
          },
        ],
      }
    );

    await synchronize.click();

    // By the title somebody wrote, with the way into the Entry, and the field
    // by its own label rather than by the slug a site reads its Value under,
    // both of which the Collection carries.
    const rows = syncDialog(mainWindow).getByRole('listitem');
    await expect(rows).toHaveCount(1);
    await expect(rows.getByRole('link', { name: 'Winter tires' })).toHaveCount(
      1
    );
    // By its label rather than by its slug, which `hasText` could not tell
    // apart: it matches a substring and ignores case.
    await expect(rows.getByText('Related', { exact: true })).toHaveCount(1);
    await expect(rows.filter({ hasText: 'Reading this Entry' })).toHaveCount(0);
  });

  test('says which object it cannot read in that row, and names the rest', async ({
    mainWindow,
    electronApp,
  }, testInfo) => {
    // One refusal per list of the dialog, each naming an object the Project no
    // longer holds beside one it does, which is what pressing Show why leaves
    // once the editor did what the sentence asked.
    test.slow();
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const naming = textFieldDefinition({ slug: 'name', label: { en: 'Name' } });
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      name: { singular: { en: 'Blog post' }, plural: { en: 'Blog posts' } },
      slug: { singular: 'blog-post', plural: 'blog-posts' },
      fieldDefinitions: [naming, referenceFieldDefinition()],
      entryTitleFieldDefinitionId: naming.id,
    });
    const entry = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        name: stringValue({ en: 'Spring opening hours' }),
        related: referenceValue(),
      },
    });
    const component = await createComponentViaIpc(mainWindow, {
      projectId: project.id,
      name: { en: 'Hero' },
      slug: 'hero',
    });
    const asset = await createAssetViaIpc(mainWindow, {
      projectId: project.id,
      filePath: makeTempFile(testInfo, 'showroom.png', pngBytes),
      name: 'showroom',
      slug: 'showroom',
    });
    const website = {
      id: uuid(),
      objectType: 'destination',
      name: 'autohaus-ebersfelde.de',
      kind: 'website',
      created: '2026-11-02T09:00:00.000Z',
      updated: null,
    };
    await stubCoreResolve(electronApp, 'core:destinations:list', {
      total: 1,
      limit: 0,
      offset: 0,
      list: [website],
      unreadable: [],
    });
    const synchronize = await arrangeSyncableProject(
      mainWindow,
      testInfo,
      project.id
    );

    const rows = syncDialog(mainWindow).getByRole('listitem');
    const reference = (entryId: string): Record<string, unknown> => ({
      collectionId: collection.id,
      entryId,
      fieldSlug: 'related',
      via: 'reference',
      componentPath: [],
      targetKind: 'asset',
      targetId: uuid(),
      targetCollectionId: null,
    });

    // One case per list: the Entries to open, the settings to open for a
    // Collection and for a Component, the websites, and the references, each
    // with one id the Project no longer holds.
    const cases: { cause: unknown[]; named: string; cannot: string }[] = [
      {
        cause: [{ collectionId: collection.id, entryIds: [entry.id, uuid()] }],
        named: 'Spring opening hours',
        cannot: "An Entry that can't be read",
      },
      {
        cause: [reference(entry.id), reference(uuid())],
        named: 'Spring opening hours',
        cannot: "An Entry that can't be read",
      },
      {
        cause: [{ objectType: 'collection', ids: [collection.id, uuid()] }],
        named: 'Blog posts',
        cannot: "A Collection that can't be read",
      },
      {
        cause: [[component.id, uuid()]],
        named: 'Hero',
        cannot: "A Component that can't be read",
      },
      {
        cause: [{ objectType: 'asset', ids: [asset.id, uuid()] }],
        named: 'showroom.png',
        cannot: "An Asset that can't be read",
      },
      {
        cause: [{ objectType: 'destination', ids: [website.id, uuid()] }],
        named: website.name,
        cannot: "A website that can't be read",
      },
    ];

    for (const { cause, named, cannot } of cases) {
      await stubCoreRejectWithType(
        electronApp,
        'core:projects:synchronize',
        'Conflict',
        { cause }
      );

      await synchronize.click();

      // The row says that one cannot be read, in its own place, rather than
      // saying it is being read for good or taking the whole screen with it.
      await expect(rows.filter({ hasText: cannot })).toHaveCount(1);
      await expect(rows.filter({ hasText: named })).toHaveCount(1);
      await expect(rows).toHaveCount(2);
      await expect(errorScreenTitle(mainWindow)).toBeHidden();
      await expect(rows.filter({ hasText: /^Reading this/ })).toHaveCount(0);
      // Nothing to open for what cannot be read, and the one way in for what
      // can, except for a website, which Desktop has no screen for.
      await expect(
        rows.filter({ hasText: cannot }).getByRole('link')
      ).toHaveCount(0);

      await dismissAlertDialog(mainWindow);
    }
  });

  test('says that nothing was synced and to try again where it cannot tell the refusal apart', async ({
    mainWindow,
    electronApp,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const synchronize = await arrangeSyncableProject(
      mainWindow,
      testInfo,
      project.id
    );

    const dialog = syncDialog(mainWindow);

    // A refusal of the scan this build cannot tell apart: a kind a later Core
    // adds, a shape that holds some of a kind's keys and not the rest, git's
    // own output, and a refusal carrying nothing at all. None of them may be
    // answered with another kind's sentence.
    const causes: unknown[] = [
      [{ aShapeFromANewerCore: true }],
      [{ collectionId: uuid() }],
      'fatal: the remote end hung up unexpectedly',
      undefined,
    ];

    for (const cause of causes) {
      await stubCoreRejectWithType(
        electronApp,
        'core:projects:synchronize',
        'Conflict',
        cause === undefined ? {} : { cause }
      );

      await synchronize.click();

      // The whole description, so the one thing that holds whatever stopped it
      // is all it says, and the line it closes the others with stands once.
      await expect(syncDialogSentence(mainWindow)).toHaveText(
        NOTHING_SYNCED_TRY_AGAIN
      );
      await expect(dialog.getByText(NOTHING_SYNCED)).toHaveCount(1);
      await expect(dialog.getByRole('listitem')).toHaveCount(0);
      // And no other kind's sentence, which is what reading a shape loosely
      // would leave: the one about a deleted Entry or Asset is the sentence
      // every refusal of the scan used to carry.
      await expect(dialog.getByText('no longer exists')).toBeHidden();
      await expect(dialog.getByText('one slug')).toBeHidden();

      await dismissAlertDialog(mainWindow);
    }
  });

  test('says that nothing was synced and to try again where it has no sentence for the cause', async ({
    mainWindow,
    electronApp,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const synchronize = await arrangeSyncableProject(
      mainWindow,
      testInfo,
      project.id
    );

    const dialog = syncDialog(mainWindow);

    // A cause a Core release added after this build, which has no sentence
    // here, a name that is an inherited key of any object, which must answer
    // nothing rather than something of `Object.prototype`, and a refusal that
    // names no cause at all. Each leaves the one thing that is true whatever
    // stopped it and the one next step left, and it is said once rather than
    // twice.
    const refusals: { reason?: string }[] = [
      { reason: 'a_cause_from_a_newer_core' },
      { reason: 'toString' },
      {},
    ];

    for (const refusal of refusals) {
      await stubCoreRejectWithType(
        electronApp,
        'core:projects:synchronize',
        'PreconditionFailed',
        refusal
      );

      await synchronize.click();

      // The whole description, so what the dialog leads with is that fact and
      // the next step and nothing else, and the line it closes the others with
      // stands once rather than twice.
      await expect(syncDialogSentence(mainWindow)).toHaveText(
        NOTHING_SYNCED_TRY_AGAIN
      );
      await expect(dialog.getByText(NOTHING_SYNCED)).toHaveCount(1);
      // No cause named, neither in words nor by the value Core sent.
      if (refusal.reason !== undefined) {
        await expect(dialog.getByText(refusal.reason)).toBeHidden();
      }
      await expect(dialog.getByRole('listitem')).toHaveCount(0);

      // With nothing below it the head takes its own inset below the sentence,
      // which is the 20 px ci gives a dialog between its head and its buttons,
      // rather than the quarter of it a head above a body keeps. Read against
      // the inset the head keeps at its sides, so the assertion holds at every
      // zoom the window is at.
      const spacing = await bodylessDialogSpacing(mainWindow);
      expect(spacing.bodies).toBe(0);
      expect(spacing.paddingBottom).toBe(spacing.paddingInline);
      // Nothing but that inset stands between the sentence and the footer,
      // with a pixel of room for the half pixel a centered dialog lands on.
      expect(
        Math.abs(spacing.sentenceToFooter - parseFloat(spacing.paddingBottom))
      ).toBeLessThanOrEqual(1);

      await dismissAlertDialog(mainWindow);
    }
  });
});

/**
 * What the open dialog's head keeps below its sentence and at its sides, how
 * far the sentence stands from the footer, and how many bodies the dialog
 * holds.
 *
 * Measured in the window rather than off the class strings, because the rule
 * reads the element after the head, so anything the dialog renders between the
 * two would turn it off.
 */
async function bodylessDialogSpacing(page: Page): Promise<{
  bodies: number;
  paddingBottom: string;
  paddingInline: string;
  sentenceToFooter: number;
}> {
  return await page.evaluate(() => {
    const dialog = document.querySelector('[role="alertdialog"]');
    const head = dialog?.querySelector('[data-slot="dialog-header"]');
    const sentence = dialog?.querySelector('[data-slot="dialog-description"]');
    const footer = dialog?.querySelector('[data-slot="dialog-footer"]');
    if (
      head === null ||
      head === undefined ||
      sentence === null ||
      sentence === undefined ||
      footer === null ||
      footer === undefined
    ) {
      throw new Error('The sync dialog has no head, no sentence or no footer');
    }
    const headStyle = getComputedStyle(head);
    return {
      bodies:
        dialog?.querySelectorAll('[data-slot="dialog-body"]').length ?? -1,
      paddingBottom: headStyle.paddingBottom,
      paddingInline: headStyle.paddingLeft,
      sentenceToFooter: Math.round(
        footer.getBoundingClientRect().top -
          sentence.getBoundingClientRect().bottom
      ),
    };
  });
}

/**
 * What the Project card says the Project's state is, and what it offers for
 * it.
 *
 * ci draws one card per state, so each state is driven here through the
 * arrangement Core answers it from: a repository the Project is level with, one
 * it is ahead and behind of, no repository at all, one that cannot be reached
 * and one that refuses access.
 */
test.describe('A sync a newer version of elek.io stopped', () => {
  test('says so and what to do next, and blames no file that changed on two computers', async ({
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const projectPath = projectPathOf(testInfo, project.id);
    const remote = setupRemote(testInfo, { mirror: projectPath });
    await setRemoteOriginUrlViaIpc(mainWindow, {
      id: project.id,
      url: remote.url,
    });

    // The Project's own file as a newer version of elek.io saved it, committed
    // on the remote out of band. That version is the one thing no call of this
    // Core can write, and the remote is where a teammate's upgrade arrives
    // from. It moves the remote one commit ahead, so there is a sync to start.
    commitFileOnRemote(
      testInfo,
      remote.path,
      {
        relPath: 'project.json',
        content: JSON.stringify(
          {
            ...projectFile(projectPath, 'project.json'),
            coreVersion: '0.33.0',
          },
          null,
          2
        ),
      },
      { method: 'update', reference: { objectType: 'project', id: project.id } }
    );

    await navigateToProjectDashboard(mainWindow, project.id);
    const synchronize = mainWindow.getByRole('button', { name: 'Sync' });
    await expect(synchronize).toBeEnabled();
    await synchronize.click();

    // Core reads the remote's own file after the fetch and before it
    // integrates anything, so the dialog says what a newer version saved and
    // what to do about it, which is the update of elek.io Desktop. This build
    // asks no feed, so it found none when it started.
    const dialog = syncDialog(mainWindow);
    await expect(dialog).toBeVisible();
    await expect(syncDialogSentence(mainWindow)).toContainText(
      'On another computer, a newer version of elek.io saved changes to this Project.'
    );
    await expect(syncDialogSentence(mainWindow)).toContainText(
      'Start elek.io Desktop again to look for an update, and ask whoever set up this Project if none opens it.'
    );

    // It no longer says that the same text was changed on two computers, which
    // is what a sync of a newer remote used to be blamed on.
    await expect(
      dialog.getByText(SYNC_CAUSE_SENTENCES.textual_conflict)
    ).toBeHidden();
    await expect(dialog.getByText(NOTHING_SYNCED)).toHaveCount(1);
    await expect(dialog.getByText('VersionSkew')).toBeHidden();
    await expect(errorScreenTitle(mainWindow)).toBeHidden();

    // Nothing was integrated and nothing was pushed, so the Project is exactly
    // as it was.
    expect(projectFile(projectPath, 'project.json')['coreVersion']).toBe(
      coreVersionOfThisCommit()
    );
  });
});

test.describe('The Project card', () => {
  test('says what is not synced, what is incoming and when it last checked', async ({
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const projectPath = join(
      testDataDirs(testInfo).dataDir,
      'projects',
      project.id
    );
    const remote = setupRemote(testInfo, { mirror: projectPath });
    await setRemoteOriginUrlViaIpc(mainWindow, {
      id: project.id,
      url: remote.url,
    });

    // One local write, so the Project is ahead by one, and two Core-shaped
    // commits on the remote, so it is behind by two. Each count is Core's, from
    // the one check the card runs.
    await createCollectionViaIpc(mainWindow, { projectId: project.id });
    for (const note of ['first.txt', 'second.txt']) {
      commitFileOnRemote(
        testInfo,
        remote.path,
        { relPath: note, content: 'from another computer' },
        {
          method: 'update',
          reference: { objectType: 'project', id: project.id },
        }
      );
    }

    await navigateToProjectDashboard(mainWindow, project.id);
    const card = projectCard(mainWindow);

    // What is not synced and what is incoming, each on a line of its own and
    // each in words rather than as a bare number.
    await expect(card.getByText('1 change not synced')).toBeVisible();
    await expect(card.getByText('2 incoming changes')).toBeVisible();

    // Sync takes the card's full width, which is the 206 px ci measured for it,
    // and no second button stands beside it: a Release is cut from the Releases
    // screen, which the sidebar's own row leads to.
    const sync = card.getByRole('button', { name: 'Sync' });
    await expect(sync).toBeEnabled();
    const measured = await mainWindow.evaluate(() => {
      const element = document.querySelector('[data-slot="project-card"]');
      if (element === null) {
        throw new Error('The sidebar has no Project card');
      }
      const state = element.querySelector(':scope > div:last-of-type');
      const button = element.querySelector('button[data-slot="button"]');
      if (state === null || button === null) {
        throw new Error('The card has no state block or no Sync');
      }
      return {
        buttonWidth: Math.round(button.getBoundingClientRect().width),
        stateWidth: Math.round(
          state.getBoundingClientRect().width -
            parseFloat(getComputedStyle(state).paddingLeft) -
            parseFloat(getComputedStyle(state).paddingRight)
        ),
      };
    });
    expect(measured.buttonWidth).toBe(measured.stateWidth);
    expect(measured.buttonWidth).toBe(206);
    await expect(card.getByRole('button', { name: /Release/ })).toHaveCount(0);

    // The card says when it last checked, and Check now checks at once: the
    // remote gains one more commit out of band, which only another check can
    // find, and it does without the three minutes the card waits on its own.
    await expect(card.getByText(/^Checked /)).toBeVisible();
    commitFileOnRemote(
      testInfo,
      remote.path,
      { relPath: 'third.txt', content: 'from another computer' },
      { method: 'update', reference: { objectType: 'project', id: project.id } }
    );
    await card.getByRole('button', { name: 'Check now' }).click();
    await expect(card.getByText('3 incoming changes')).toBeVisible({
      timeout: 20000,
    });
  });

  test('checks the Git repository again on its own, with nothing pressed', async ({
    mainWindow,
  }, testInfo) => {
    // The card keeps checking on a clock of its own, which is driven here by
    // taking the window's clock over: three minutes of it pass in one step
    // rather than in real time. It is installed before the Project is opened,
    // so the app loads with it in place and time keeps flowing until the jump,
    // which is what keeps the window from getting stuck while it loads.
    await mainWindow.clock.install();
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const projectPath = join(
      testDataDirs(testInfo).dataDir,
      'projects',
      project.id
    );
    const remote = setupRemote(testInfo, { mirror: projectPath });
    await setRemoteOriginUrlViaIpc(mainWindow, {
      id: project.id,
      url: remote.url,
    });

    await navigateToProjectDashboard(mainWindow, project.id);
    const card = projectCard(mainWindow);
    await expect(card.getByText('Everything synced')).toBeVisible();

    // One Core-shaped commit on the remote, which nothing but another check
    // can find.
    commitFileOnRemote(
      testInfo,
      remote.path,
      { relPath: 'note.txt', content: 'from another computer' },
      { method: 'update', reference: { objectType: 'project', id: project.id } }
    );

    // Nobody presses Sync or Check now: the three minutes the card waits on
    // its own are all that passes.
    await mainWindow.clock.fastForward('03:10');

    await expect(card.getByText('1 incoming change')).toBeVisible({
      timeout: 20000,
    });
  });

  test('says a Project with no Git repository is on this computer only', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);

    await navigateToProjectDashboard(mainWindow, project.id);
    const card = projectCard(mainWindow);

    // Nothing can be synced or checked without a repository, so neither is
    // offered, and the one way to change that is linked.
    await expect(card.getByText('This computer only')).toBeVisible();
    await expect(card.getByRole('button', { name: 'Sync' })).toHaveCount(0);
    await expect(card.getByRole('button', { name: 'Check now' })).toHaveCount(
      0
    );
    const link = card.getByRole('link', { name: 'Set up sync in Settings' });
    await expect(link).toBeVisible();
    await link.click();
    await verifyCurrentRouteHash(
      mainWindow,
      `#/projects/${project.id}/settings/version-control`
    );
  });

  test('names the last Release with its date', async ({ mainWindow }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);

    // A Release of a Project without a remote, which Core makes locally, so the
    // card's own line is what this measures rather than a push. One Collection
    // first, since a Project with nothing changed has nothing to release.
    await createCollectionViaIpc(mainWindow, { projectId: project.id });
    await navigateToReleases(mainWindow, project.id);
    await openReleaseDialog(mainWindow);
    await mainWindow
      .getByRole('dialog')
      .getByRole('button', { name: 'Create Release' })
      .click();
    await expectReleaseCreated(mainWindow, '0.1.0');

    const card = projectCard(mainWindow);
    await expect(card.getByText('Release 0.1.0')).toBeVisible();

    // The day it went out, in the User's own locale rather than as the stored
    // ISO string. The User is in English here, which is the locale date-fns
    // falls back to, so the expected words are the pattern's own.
    const released = (
      await listReleasesViaIpc(mainWindow, { projectId: project.id })
    ).list[0];
    if (released === undefined) {
      throw new Error('The Project holds no Release');
    }
    await expect(
      card.getByText(format(new Date(released.datetime), 'PP'))
    ).toBeVisible();
    await expect(card.getByText(released.datetime)).toHaveCount(0);
  });

  test('says a Git repository it cannot reach, keeps Sync as the retry and logs it', async ({
    mainWindow,
    electronApp,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const projectPath = join(
      testDataDirs(testInfo).dataDir,
      'projects',
      project.id
    );
    const remote = setupRemote(testInfo, { mirror: projectPath });
    await setRemoteOriginUrlViaIpc(mainWindow, {
      id: project.id,
      url: remote.url,
    });

    await recordLogsViaIpc(electronApp);
    // Core raises Internal when the git command fails at all, which is what a
    // repository nothing can reach leaves behind.
    await stubCoreRejectWithType(
      electronApp,
      'core:projects:getChanges',
      'Internal'
    );

    await navigateToProjectDashboard(mainWindow, project.id);
    const card = projectCard(mainWindow);

    // The warning line stands in place of the counts, since Core asks the
    // repository before it counts and so can count nothing then.
    const warning = card.getByText("Can't reach the Git repository");
    await expect(warning).toBeVisible();
    await expect(card.getByText(/not synced/)).toHaveCount(0);
    await expect(card.getByText(/incoming/)).toHaveCount(0);

    // Opening the Project never reaches the error screen, and the rest of the
    // window carries on.
    await expect(errorScreenTitle(mainWindow)).toBeHidden();
    await expect(projectSidebar(mainWindow)).toBeVisible();

    // Sync stays as the retry, rather than being disabled because nothing
    // could be counted.
    await expect(card.getByRole('button', { name: 'Sync' })).toBeEnabled();

    // The line is told by its word and its icon, and it is announced, since it
    // arrives while the editor is looking somewhere else.
    const told = await mainWindow.evaluate(() => {
      const line = Array.from(
        document.querySelectorAll('[data-slot="project-card"] [role="status"]')
      ).find(
        (candidate) =>
          candidate.textContent?.includes('reach the Git repository') === true
      );
      if (line === undefined) {
        throw new Error('The card says nothing about the Git repository');
      }
      return {
        role: line.getAttribute('role'),
        icons: line.querySelectorAll('svg').length,
      };
    });
    expect(told.role).toBe('status');
    expect(told.icons).toBe(1);

    // The failed check is in the log file with its type, message and stack,
    // the way a pane's boundary writes one.
    const logged = (await recordedLogs(electronApp)).filter(
      (record) =>
        record.level === 'error' && record.message.startsWith('Project card')
    );
    expect(logged.length).toBeGreaterThan(0);
    expect(logged[0]?.source).toBe('desktop');
    expect(logged[0]?.meta['error.type']).toBe('Internal');
    expect(Object.keys(logged[0]?.meta ?? {})).toContain(
      'exception.stacktrace'
    );

    // Nothing of Core's own answer reaches the card: not its type, and not the
    // message it wrote.
    await expect(card.getByText('Internal')).toHaveCount(0);
    await expect(card.getByText(/E2E injected/)).toHaveCount(0);
  });

  test('says a Git repository that refused access, rather than one it cannot reach', async ({
    mainWindow,
    electronApp,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const projectPath = join(
      testDataDirs(testInfo).dataDir,
      'projects',
      project.id
    );
    const remote = setupRemote(testInfo, { mirror: projectPath });
    await setRemoteOriginUrlViaIpc(mainWindow, {
      id: project.id,
      url: remote.url,
    });

    // A repository that answered and refused the credentials, which Core
    // raises as Unauthorized. It is not unreachable, so it gets its own line.
    await stubCoreRejectWithType(
      electronApp,
      'core:projects:getChanges',
      'Unauthorized'
    );

    await navigateToProjectDashboard(mainWindow, project.id);
    const card = projectCard(mainWindow);

    await expect(
      card.getByText('The Git repository refused access')
    ).toBeVisible();
    await expect(card.getByText("Can't reach the Git repository")).toHaveCount(
      0
    );
    await expect(errorScreenTitle(mainWindow)).toBeHidden();
    await expect(card.getByRole('button', { name: 'Sync' })).toBeEnabled();

    // Only a repository that answered and refused gets that line. Every other
    // way this one call can fail leaves nothing counted, so the card says what
    // is true of all of them, and still reaches no error screen.
    await stubCoreRejectWithType(
      electronApp,
      'core:projects:getChanges',
      'NotFound'
    );
    await card.getByRole('button', { name: 'Check now' }).click();
    await expect(
      card.getByText("Can't reach the Git repository")
    ).toBeVisible();
    await expect(
      card.getByText('The Git repository refused access')
    ).toHaveCount(0);
    await expect(errorScreenTitle(mainWindow)).toBeHidden();
  });

  test('stands on the sidebar column and fits the smallest window in both themes', async ({
    electronApp,
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);

    for (const theme of ['light', 'dark'] as const) {
      await navigateToProjectDashboard(mainWindow, project.id);
      await setTheme(mainWindow, theme);
      await navigateToProjectDashboard(mainWindow, project.id);
      await resizeWindow(electronApp, mainWindow, MINIMUM_WINDOW_SIZE);
      await waitForLayout(mainWindow);
      // The filled card, so the probe below has initials to measure.
      await waitForProjectCard(mainWindow, project.name);

      const lockup = await mainWindow
        .getByRole('banner')
        .getByRole('link', { name: 'elek.io Desktop, Projects' })
        .boundingBox();
      const measured = await mainWindow.evaluate(() => {
        const sidebar = document.querySelector('[data-slot="sidebar"]');
        const card = document.querySelector('[data-slot="project-card"]');
        const search = sidebar?.querySelector(
          '[data-slot="sidebar-group"] button'
        );
        const initials = card?.querySelector('span[aria-hidden="true"]');
        const row = sidebar?.querySelector('[data-slot="sidebar-menu-button"]');
        if (
          sidebar === null ||
          card === null ||
          search === null ||
          search === undefined ||
          initials === null ||
          initials === undefined ||
          row === null ||
          row === undefined
        ) {
          throw new Error('The sidebar has no card, no search or no rows');
        }
        const box = (element: ProbedElement): number =>
          Math.round(element.getBoundingClientRect().x);

        return {
          cardBox: box(card),
          searchBox: box(search),
          rowBox: box(row),
          cardContent: box(initials),
          // Nothing of the card is cut off or pushed past its own box, which
          // is what a line too long for 206 px would do.
          overflow:
            card.scrollWidth - card.clientWidth > 1 ||
            card.scrollHeight - card.clientHeight > 1,
          fitsTheWindow:
            card.getBoundingClientRect().right <= window.innerWidth &&
            card.getBoundingClientRect().bottom <= window.innerHeight,
        };
      });

      if (lockup === null) {
        throw new Error('The header has no lockup');
      }

      // The card's box stands where the search's and every row's box does, and
      // its content on the one column ci draws the sidebar on, which is the
      // column the header lockup takes.
      expect(measured.cardBox).toBe(measured.searchBox);
      expect(measured.cardBox).toBe(measured.rowBox);
      expect(measured.cardContent).toBe(Math.round(lockup.x));
      expect(measured.overflow).toBe(false);
      expect(measured.fitsTheWindow).toBe(true);
    }
  });

  test('stands its Syncing icon still under reduced motion', async ({
    mainWindow,
    electronApp,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const synchronize = await arrangeSyncableProject(
      mainWindow,
      testInfo,
      project.id
    );

    await mainWindow.emulateMedia({ reducedMotion: 'reduce' });
    // A sync that never settles, so the waiting state is stable to measure
    // instead of racing the answer.
    await stubCoreHang(electronApp, 'core:projects:synchronize');
    await synchronize.click();

    // The button says what it is doing in words, so nothing is told by the
    // movement alone, and the icon stands still.
    const syncing = mainWindow.getByRole('button', { name: 'Syncing' });
    await expect(syncing).toBeVisible();
    const animation = await mainWindow.evaluate(() => {
      const spinner = document.querySelector(
        '[data-slot="project-card"] [data-slot="spinner"]'
      );
      if (spinner === null) {
        throw new Error('Sync shows no spinner while it syncs');
      }
      return getComputedStyle(spinner).animationName;
    });
    expect(animation).toBe('none');
  });
});
