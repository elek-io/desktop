import { expect } from '@playwright/test';
import { renameSync } from 'node:fs';
import { join } from 'node:path';

import { test, testDataDirs } from '../fixtures/electronApp.js';
import { createCollectionViaIpc } from '../helpers/collection.js';
import {
  createEntryViaIpc,
  deleteOpenEntry,
  entryRow,
  fillEntryForm,
  navigateToEntryUpdate,
  stringValue,
} from '../helpers/entry.js';
import { errorScreenTitle } from '../helpers/error.js';
import { projectCard, projectSidebar } from '../helpers/navigation.js';
import { goOffline } from '../helpers/network.js';
import {
  createProjectViaIpc,
  navigateToProjectDashboard,
  setRemoteOriginUrlViaIpc,
} from '../helpers/project.js';
import { setupRemote } from '../helpers/remote.js';
import { setUserViaIpc } from '../helpers/user.js';

/**
 * What the app does while the computer is offline.
 *
 * Everything a Project holds is a folder of files on this computer, which Core
 * reads and writes, so nothing an editor does to it needs a connection. The one
 * thing that does is the Git repository, which answers nothing then, and the
 * app says so where it says every other state of it.
 *
 * Each test goes offline after the last boot of the window, since the app
 * learns of the connection from the window's own two events and a window that
 * boots starts over as connected, see `helpers/network.ts`.
 */

/** Where a Project's own git repository sits on this computer. */
function projectPathOf(dataDir: string, projectId: string): string {
  return join(dataDir, 'projects', projectId);
}

test.describe('Offline, a screen of a Project', () => {
  test('opens a Collection nobody opened yet, and an Entry in it', async ({
    electronApp,
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
    });
    await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: { title: stringValue({ en: 'Spring opening hours' }) },
    });

    // The Project is open, and nothing has read what the Collection holds.
    await navigateToProjectDashboard(mainWindow, project.id);
    const articles = projectSidebar(mainWindow).getByRole('link', {
      name: /^Articles/,
    });
    await expect(articles).toBeVisible({ timeout: 20000 });

    await goOffline(electronApp, mainWindow);

    // The list of Entries is read offline, in the time a read of this computer
    // takes, which is what the default wait asserts.
    await articles.click();
    await expect(entryRow(mainWindow, 'Spring opening hours')).toBeVisible();

    // And so is the Entry itself, with everything beside its fields.
    await entryRow(mainWindow, 'Spring opening hours').click();
    await expect(mainWindow.getByLabel('Title', { exact: true })).toHaveValue(
      'Spring opening hours'
    );
    await expect(mainWindow.locator('[data-slot="skeleton"]')).toHaveCount(0);
    await expect(errorScreenTitle(mainWindow)).toBeHidden();
  });
});

test.describe('Offline, a change', () => {
  test('saves an Entry, and deletes the one that was saved', async ({
    electronApp,
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
    });
    const entry = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: { title: stringValue({ en: 'Spring opening hours' }) },
    });

    await navigateToEntryUpdate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      entryId: entry.id,
    });
    await expect(mainWindow.getByLabel('Title', { exact: true })).toHaveValue(
      'Spring opening hours'
    );

    await goOffline(electronApp, mainWindow);

    // Save goes through and says so, rather than standing on its spinner with
    // nothing written and nothing said.
    await fillEntryForm(mainWindow, { Title: 'Winter opening hours' });
    await mainWindow.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(mainWindow.getByText('Entry saved')).toBeVisible();

    // Every other change on this computer goes the same way, such as deleting
    // the Entry that was just saved.
    await deleteOpenEntry(mainWindow, {
      title: 'Winter opening hours',
      entryName: 'Article',
    });
    await expect(mainWindow.getByText('No Entry chosen')).toBeVisible();
    await expect(entryRow(mainWindow, 'Winter opening hours')).toHaveCount(0);
    await expect(errorScreenTitle(mainWindow)).toBeHidden();
  });
});

test.describe('Offline, the Git repository', () => {
  test('is said to be out of reach by the check', async ({
    electronApp,
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const remote = setupRemote(testInfo, {
      mirror: projectPathOf(testDataDirs(testInfo).dataDir, project.id),
    });
    await setRemoteOriginUrlViaIpc(mainWindow, {
      id: project.id,
      url: remote.url,
    });
    await createCollectionViaIpc(mainWindow, { projectId: project.id });

    // The card has checked once, with the repository answering, so what the
    // check says next is what the offline check made of it.
    await navigateToProjectDashboard(mainWindow, project.id);
    const card = projectCard(mainWindow);
    await expect(card.getByText(/not synced/)).toBeVisible({ timeout: 20000 });

    // Nothing answers at the repository's address any more, which is what an
    // offline computer leaves of it.
    renameSync(remote.path, `${remote.path}-gone`);
    await goOffline(electronApp, mainWindow);

    // Check now checks, and the line stands in place of the counts rather than
    // the card keeping a count nothing has checked since.
    await card.getByRole('button', { name: 'Check now' }).click();
    await expect(
      card.getByText("Can't reach the Git repository")
    ).toBeVisible();
    await expect(card.getByText(/not synced/)).toHaveCount(0);
    await expect(errorScreenTitle(mainWindow)).toBeHidden();
  });

  test('is said to be out of reach by a Sync, which synced nothing', async ({
    electronApp,
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const remote = setupRemote(testInfo, {
      mirror: projectPathOf(testDataDirs(testInfo).dataDir, project.id),
    });
    await setRemoteOriginUrlViaIpc(mainWindow, {
      id: project.id,
      url: remote.url,
    });
    await createCollectionViaIpc(mainWindow, { projectId: project.id });

    await navigateToProjectDashboard(mainWindow, project.id);
    const card = projectCard(mainWindow);
    const synchronize = card.getByRole('button', { name: 'Sync' });
    await expect(synchronize).toBeEnabled({ timeout: 20000 });

    renameSync(remote.path, `${remote.path}-gone`);
    await goOffline(electronApp, mainWindow);

    // The sync runs and the dialog says what stopped it, rather than the
    // button standing on its spinner with nothing said and nothing written.
    await synchronize.click();
    const dialog = mainWindow.getByRole('alertdialog');
    await expect(dialog.locator('[data-slot="dialog-description"]')).toHaveText(
      'The Git repository could not be reached, so check your connection and try again.'
    );
    await expect(
      dialog.getByText(
        'Nothing was synced, and your changes stay on this computer.'
      )
    ).toHaveCount(1);
    await expect(errorScreenTitle(mainWindow)).toBeHidden();
  });
});
