import { expect, type Locator, type Page } from '@playwright/test';
import { format } from 'date-fns';
import { join } from 'node:path';

import { colors } from '@elek-io/branding';
import {
  uuid,
  type FieldDefinition,
  type FieldDefinitionGroup,
} from '@elek-io/core';

import { test, testDataDirs } from '../fixtures/electronApp.js';
import {
  createAssetViaIpc,
  deleteAssetViaIpc,
  deleteOpenAsset,
  jpegBytes,
  makeTempFile,
  openAsset,
  pngBytes,
  updateAssetViaIpc,
} from '../helpers/asset.js';
import {
  assetFieldDefinition,
  collectionUpdateProps,
  createCollectionViaIpc,
  dateFieldDefinition,
  deleteCollectionViaIpc,
  markdownFieldDefinition,
  readCollectionViaIpc,
  referenceFieldDefinition,
  selectFieldDefinition,
  slugFieldDefinition,
  textareaFieldDefinition,
  textFieldDefinition,
  toggleFieldDefinition,
  updateCollectionViaIpc,
} from '../helpers/collection.js';
import { contrastRatio, parseColor, toBytes } from '../helpers/color.js';
import {
  componentUpdateProps,
  createComponentViaIpc,
  updateComponentViaIpc,
} from '../helpers/component.js';
import {
  assetReferenceValue,
  booleanValue,
  createEntryViaIpc,
  deleteEntryViaIpc,
  markdownEditorSurface,
  markdownValue,
  mdAstParagraph,
  referenceValue,
  stringValue,
  temporalValue,
  updateEntryViaIpc,
} from '../helpers/entry.js';
import { errorScreenTitle } from '../helpers/error.js';
import { stubCoreRejectWithType } from '../helpers/ipc.js';
import { recordedLogs, recordLogsViaIpc } from '../helpers/log.js';
import { mainPanel, navigate, projectCard } from '../helpers/navigation.js';
import {
  createProjectViaIpc,
  navigateToHistory,
  projectHistoryViaIpc,
  setRemoteOriginUrlViaIpc,
  updateProjectViaIpc,
} from '../helpers/project.js';
import { createReleaseViaIpc } from '../helpers/release.js';
import { commitObjectChangeInProject, setupRemote } from '../helpers/remote.js';
import { setTheme } from '../helpers/theme.js';
import { setUserViaIpc } from '../helpers/user.js';
import {
  layoutFaultsIn,
  MINIMUM_WINDOW_SIZE,
  resizeWindow,
  waitForLayout,
} from '../helpers/window.js';

/**
 * The History of a Project: every change in one column of ruled rows, and the
 * chosen change showing the Entry, the Asset or the Project once, read rather
 * than edited, with what changed marked in place.
 */

/** Every row of the list, newest first. */
function changeRows(page: Page): Locator {
  return page.locator('[data-slot="change-row"]');
}

/**
 * One row, by what its sentence says.
 *
 * Scoped to the list, because the breadcrumb above it names the chosen change
 * by the same sentence.
 */
function changeRow(page: Page, says: string | RegExp): Locator {
  return page
    .locator('[data-slot="change-list"]')
    .getByRole('link', { name: says });
}

/** The heading above each group of rows, in the order they stand. */
async function groupLabelsOf(page: Page): Promise<string[]> {
  return page
    .locator('[data-slot="change-group"]')
    .evaluateAll((groups) =>
      groups.map((group) => group.textContent?.trim() ?? '')
    );
}

/** Which rows stand under one group's heading, by what their sentences say. */
async function rowsUnder(page: Page, label: string): Promise<string[]> {
  return page.evaluate((heading) => {
    const group = Array.from(
      document.querySelectorAll('[data-slot="change-group"]')
    ).find((candidate) => candidate.textContent?.trim() === heading);
    if (group === undefined) {
      throw new Error(`The list has no "${heading}" group`);
    }
    return Array.from(
      group.parentElement?.querySelectorAll('[data-slot="change-row"]') ?? []
    ).map((row) => row.textContent?.trim() ?? '');
  }, label);
}

/** The fill of one row's marker, as bytes a token compares to. */
async function markerFillOf(row: Locator): Promise<[number, number, number]> {
  return toBytes(
    parseColor(
      await row
        .locator('span[aria-hidden="true"]')
        .first()
        .evaluate((node) => getComputedStyle(node).backgroundColor)
    )
  );
}

/** Whether one row's marker is hollow, which is a border around the surface. */
async function markerIsHollow(row: Locator): Promise<boolean> {
  return row
    .locator('span[aria-hidden="true"]')
    .first()
    .evaluate((node) => getComputedStyle(node).borderTopWidth !== '0px');
}

/**
 * One of ci's colors, read from the brand package rather than copied here, so
 * the assertion follows the token.
 */
function brandColor(
  mode: 'light' | 'dark',
  token: 'border' | 'card' | 'muted' | 'muted-foreground' | 'brand'
): [number, number, number] {
  return toBytes(parseColor(colors[mode][token].oklch));
}

/**
 * A group of fields, which only Core writes today: Desktop's own editor shows
 * a group's members as fields with no settings of their own.
 */
function fieldGroup(
  id: string,
  members: FieldDefinition[],
  label = 'Address'
): FieldDefinitionGroup {
  return {
    isGroup: true,
    id,
    label: { en: label },
    description: null,
    fieldDefinitions: members,
  };
}

/** Waits for the chosen change to have drawn its fields before they are read. */
async function waitForFields(page: Page): Promise<void> {
  await expect(page.locator('[data-slot="read-field"]').first()).toBeVisible();
}

/**
 * Each field of the chosen change, as its label, its Value and its mark read.
 *
 * A Value's text is its runs run together, so a word that changed reads as the
 * old one and the new one side by side, which is how they stand on screen.
 * Which of them is struck through and which underlined is read by
 * `removedWords` and `addedWords`.
 */
async function fieldsOf(
  page: Page
): Promise<{ label: string; value: string; isChanged: boolean }[]> {
  return page.locator('[data-slot="read-field"]').evaluateAll((fields) =>
    fields.map((field) => {
      const label =
        field.querySelector('[data-slot="field-label"]')?.textContent?.trim() ??
        '';
      const tag =
        field
          .querySelector('[data-slot="field-changed"]')
          ?.textContent?.trim() ?? '';
      return {
        // The label without the "Changed" that stands right after it inside
        // it, which `isChanged` says instead.
        label:
          tag === '' ? label : label.slice(0, label.length - tag.length).trim(),
        value:
          field
            .querySelector('[data-slot="read-value"]')
            ?.textContent?.trim() ?? '',
        isChanged: field.getAttribute('data-changed') === 'true',
      };
    })
  );
}

/**
 * Each row of a Value that points at something, as its name and the line below
 * it read, in the order they stand.
 */
async function rowsOf(page: Page): Promise<{ name: string; line: string }[]> {
  return page.locator('[data-slot="read-row"]').evaluateAll((rows) =>
    rows.map((row) => ({
      name:
        row
          .querySelector(':scope > span:last-child > span:first-child')
          ?.textContent?.trim() ?? '',
      line:
        row
          .querySelector(':scope > span:last-child > span:nth-child(2)')
          ?.textContent?.trim() ?? '',
    }))
  );
}

/**
 * Each field the settings of a change show, as its label, the rules at its top
 * right and the word that says what happened to it read.
 *
 * A field a change touched carries that word inside its label, so the label is
 * read without it. Which part of either is struck through or underlined is read
 * by `markedPartsOf`.
 */
async function previewsOf(
  page: Page
): Promise<{ label: string; rules: string; mark: string }[]> {
  return page
    .locator('[data-slot="field-definition-preview"]')
    .evaluateAll((previews) =>
      previews.map((preview) => {
        const label = preview.querySelector('[data-slot="field-label"]');
        const whole = label?.textContent?.trim() ?? '';
        const mark =
          label
            ?.querySelector(
              '[data-slot="field-added"],[data-slot="field-removed"],[data-slot="field-changed"]'
            )
            ?.textContent?.trim() ?? '';
        return {
          label:
            mark === ''
              ? whole
              : whole.slice(0, whole.length - mark.length).trim(),
          rules:
            preview
              .querySelector('[data-slot="field-rules"]')
              ?.textContent?.trim() ?? '',
          mark,
        };
      })
    );
}

/** What one field of the settings says went and what came, by its label. */
async function markedPartsOf(
  page: Page,
  label: string
): Promise<{ removed: string[]; added: string[] }> {
  return page.evaluate((shownLabel) => {
    const preview = Array.from(
      document.querySelectorAll('[data-slot="field-definition-preview"]')
    ).find(
      (candidate) =>
        candidate
          .querySelector('[data-slot="field-label"]')
          ?.textContent?.includes(shownLabel) === true
    );
    if (preview === undefined) {
      throw new Error(`The settings draw no "${shownLabel}" field`);
    }
    const runs = (slot: string): string[] =>
      Array.from(preview.querySelectorAll(slot)).map(
        (run) => run.textContent ?? ''
      );

    return {
      removed: runs('[data-slot="value-removed"]'),
      added: runs('[data-slot="value-added"]'),
    };
  }, label);
}

/** The words this change took out of the Values on screen. */
async function removedWords(page: Page): Promise<string[]> {
  return page.locator('[data-slot="value-removed"]').allInnerTexts();
}

/** The words it added to them. */
async function addedWords(page: Page): Promise<string[]> {
  return page.locator('[data-slot="value-added"]').allInnerTexts();
}

/** The change the address names, opened fresh so every read runs. */
async function navigateToChange(
  page: Page,
  projectId: string,
  commitHash: string
): Promise<void> {
  await navigate(page, `#/projects/${projectId}/history/${commitHash}`);
}

/** The newest change of the Project, which is the one a test just made. */
async function newestChange(page: Page, projectId: string): Promise<string> {
  const { fullHistory } = await projectHistoryViaIpc(page, { id: projectId });
  const newest = fullHistory[0]?.hash;
  if (newest === undefined) {
    throw new Error('The Project has no change to open');
  }
  return newest;
}

test.describe('The History of a Project', () => {
  test('lists each change once in ruled rows, and marks the chosen one', async ({
    mainWindow,
  }) => {
    await setTheme(mainWindow, 'light');
    await setUserViaIpc(mainWindow, { name: 'Mara Klein' });
    const project = await createProjectViaIpc(mainWindow, {
      name: 'Autohaus Ebersfelde',
    });
    // The Collection names its Entries by its second field, so the row below
    // reads the field it chose rather than the first one holding text.
    const naming = textFieldDefinition({
      slug: 'name',
      label: { en: 'Name' },
    });
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      name: { singular: { en: 'Article' }, plural: { en: 'Articles' } },
      fieldDefinitions: [textFieldDefinition(), naming],
      entryTitleFieldDefinitionId: naming.id,
    });
    const entry = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({ en: 'The first field' }),
        name: stringValue({ en: 'Spring opening hours' }),
      },
    });

    await navigateToHistory(mainWindow, project.id);

    // Three changes, each listed once: the Project, the Collection and the
    // Entry, newest first as Core reads them.
    await expect(changeRows(mainWindow)).toHaveCount(3);

    // A row says who made the change, what they did, the title of the Entry or
    // the Collection, and when.
    const entryRow = changeRow(mainWindow, /added an Entry/i);
    await expect(entryRow).toContainText('You added an Entry');
    await expect(entryRow).toContainText('Spring opening hours');
    await expect(entryRow).not.toContainText('The first field');
    await expect(entryRow).toContainText('less than a minute ago');
    await expect(changeRow(mainWindow, /added a Collection/i)).toContainText(
      'Articles'
    );

    // Every row is ruled below, as ci rules every list.
    expect(
      await entryRow.evaluate((row) => getComputedStyle(row).borderBottomWidth)
    ).toBe('1px');

    // The chosen row takes the muted surface and the bar, which is how ci
    // marks where you are. The pointer is taken off the row first, since a row
    // under it takes the same surface at half the opacity, which is what a row
    // measured where it was clicked would be reading instead.
    await entryRow.click();
    await mainWindow.mouse.move(0, 0);
    const chosen = await entryRow.evaluate((row) => ({
      surface: getComputedStyle(row).backgroundColor,
      shadow: getComputedStyle(row).boxShadow,
    }));
    const surface = parseColor(chosen.surface);
    expect(surface.a).toBe(1);
    expect(toBytes(surface)).toEqual(brandColor('light', 'muted'));
    expect(chosen.shadow).toContain('inset');
    expect(chosen.shadow).toContain('2px');

    // A change somebody else made says their name, in the row and in the head
    // of the change, which is what a Project shared through a Git repository
    // carries after a sync brought a colleague's changes in.
    await setUserViaIpc(mainWindow, {
      name: 'Jonas Brandt',
      email: 'jonas@elek.io',
    });
    await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({ en: 'The first field' }),
        name: stringValue({ en: 'New showroom in Kassel' }),
      },
    });
    await setUserViaIpc(mainWindow, { name: 'Mara Klein' });
    await navigateToHistory(mainWindow, project.id);
    const byJonas = changeRow(mainWindow, /Jonas Brandt added an Entry/);
    await expect(byJonas).toContainText('New showroom in Kassel');
    await byJonas.click();
    await expect(mainWindow.locator('[data-slot="change-who"]')).toContainText(
      'Jonas Brandt added it'
    );

    // A change that deleted something names it too, read at the change before
    // it, since the delete took it out of the Project.
    await deleteEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      id: entry.id,
    });
    await navigateToHistory(mainWindow, project.id);
    await expect(changeRow(mainWindow, /You deleted an Entry/)).toContainText(
      'Spring opening hours'
    );

    // A deleted Collection the same way, by the name it was last known under.
    await deleteCollectionViaIpc(mainWindow, {
      projectId: project.id,
      id: collection.id,
    });
    await navigateToHistory(mainWindow, project.id);
    await expect(
      changeRow(mainWindow, /You deleted a Collection/)
    ).toContainText('Articles');
  });

  test('groups the rows into Not synced and Synced, and counts the same as the Project card', async ({
    mainWindow,
  }, testInfo) => {
    await setTheme(mainWindow, 'light');
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [textFieldDefinition()],
    });
    // The mirror holds the Project and its Collection, so the one change it
    // does not hold is the Entry below, which is what the check counts.
    const remote = setupRemote(testInfo, {
      mirror: join(testDataDirs(testInfo).dataDir, 'projects', project.id),
    });
    await setRemoteOriginUrlViaIpc(mainWindow, {
      id: project.id,
      url: remote.url,
    });
    await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: { title: stringValue({ en: 'Spring opening hours' }) },
    });

    await navigateToHistory(mainWindow, project.id);

    // The card above the pane counts what is not synced, and the groups follow
    // the same check, so the two cannot disagree.
    await expect(
      projectCard(mainWindow).getByText('1 change not synced')
    ).toBeVisible({ timeout: 15000 });
    expect(await groupLabelsOf(mainWindow)).toEqual(['Not synced', 'Synced']);
    expect(await rowsUnder(mainWindow, 'Not synced')).toHaveLength(1);

    // What is not synced carries the hollow marker, the pane's own surface
    // inside a border in the text color, and what is synced the filled one.
    const notSynced = changeRow(mainWindow, /added an Entry/i);
    const synced = changeRow(mainWindow, /created this Project/i);
    expect(await markerIsHollow(notSynced)).toBe(true);
    expect(await markerFillOf(notSynced)).toEqual(brandColor('light', 'card'));
    expect(await markerIsHollow(synced)).toBe(false);
    expect(await markerFillOf(synced)).toEqual(
      brandColor('light', 'muted-foreground')
    );

    // The head of the change says it in words as well, which is what the
    // marker beside it never carries alone.
    const head = mainWindow.locator('[data-slot="change-who"]');
    await notSynced.click();
    await expect(head).toContainText(/, not synced yet$/);

    // Chosen, the hollow marker still reads as hollow: it is filled with the
    // muted surface its row now stands on rather than with the card's.
    await mainWindow.mouse.move(0, 0);
    expect(await markerIsHollow(notSynced)).toBe(true);
    expect(await markerFillOf(notSynced)).toEqual(brandColor('light', 'muted'));
    await synced.click();
    await expect(head).toContainText(/, synced$/);
  });

  test('drops the groups where Desktop cannot check the Git repository, and never fails for it', async ({
    electronApp,
    mainWindow,
  }, testInfo) => {
    await setTheme(mainWindow, 'light');
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);

    // Without a Git repository there is nothing to sync with, so there are no
    // groups and every marker is filled.
    await navigateToHistory(mainWindow, project.id);
    await expect(changeRows(mainWindow).first()).toBeVisible();
    expect(await groupLabelsOf(mainWindow)).toEqual([]);
    expect(await markerFillOf(changeRows(mainWindow).first())).toEqual(
      brandColor('light', 'muted-foreground')
    );

    // The chosen row's marker too, which is where a hollow one on the muted
    // surface it then stands on would reach no contrast at all.
    await changeRows(mainWindow).first().click();
    await mainWindow.mouse.move(0, 0);
    expect(await markerIsHollow(changeRows(mainWindow).first())).toBe(false);
    expect(await markerFillOf(changeRows(mainWindow).first())).toEqual(
      brandColor('light', 'muted-foreground')
    );

    // The head of the chosen change says what it is and who changed it, and
    // nothing about syncing, since there is nothing to sync with.
    const head = mainWindow.locator('[data-slot="change-who"]');
    await expect(head).toContainText('You created it');
    await expect(head).not.toContainText('synced');

    // With a Git repository the check runs, and one that cannot be made leaves
    // the History listing its changes without the groups: they are on this
    // computer either way.
    const remote = setupRemote(testInfo, {
      mirror: join(testDataDirs(testInfo).dataDir, 'projects', project.id),
    });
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
    await navigateToHistory(mainWindow, project.id);

    await expect(
      projectCard(mainWindow).getByText("Can't reach the Git repository")
    ).toBeVisible({ timeout: 15000 });
    expect(await groupLabelsOf(mainWindow)).toEqual([]);
    expect(await markerFillOf(changeRows(mainWindow).first())).toEqual(
      brandColor('light', 'muted-foreground')
    );

    // The failed check never takes the screen: the rows are there and the
    // error screen is not.
    await expect(changeRows(mainWindow).first()).toBeVisible();
    await expect(errorScreenTitle(mainWindow)).toBeHidden();

    // A check that counts nothing leaves the head quiet about syncing as well,
    // rather than claiming the change is or is not synced.
    await changeRows(mainWindow).first().click();
    await expect(head).toContainText('You created it');
    await expect(head).not.toContainText('synced');

    // It is logged with its type and its stack, the way a pane's boundary
    // writes one, and nothing of Core's own answer reaches the screen.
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
    await expect(mainWindow.getByText(/E2E injected/)).toHaveCount(0);
  });

  test('marks a Release with the brand marker and shows what it changed', async ({
    mainWindow,
  }) => {
    await setTheme(mainWindow, 'light');
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [textFieldDefinition()],
    });
    await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: { title: stringValue({ en: 'Spring opening hours' }) },
    });
    const release = await createReleaseViaIpc(mainWindow, {
      projectId: project.id,
    });

    await navigateToHistory(mainWindow, project.id);

    // The Release is the list's one highlight, in the brand color, and its row
    // says in words what it is.
    const row = changeRow(
      mainWindow,
      new RegExp(`released ${release.version}`)
    );
    await expect(row).toBeVisible();
    expect(await markerFillOf(row)).toEqual(brandColor('light', 'brand'));

    // Chosen, it shows its version, its bump and what it changed, the way the
    // Releases screen shows a Release.
    await row.click();
    const main = mainWindow.getByRole('main');
    await expect(
      main.getByRole('heading', { name: `Release ${release.version}` })
    ).toBeVisible();
    await expect(main.getByText('Entries added')).toBeVisible();
    await expect(main.getByText('Minor', { exact: true })).toBeVisible();
    await expect(
      main.getByRole('link', { name: 'Open Release' })
    ).toBeVisible();
    // The head takes the brand marker as well, as the Releases screen's own
    // line does, rather than the marker of a sync state.
    expect(
      await markerFillOf(mainWindow.locator('[data-slot="change-who"]'))
    ).toEqual(brandColor('light', 'brand'));
  });

  test('shows a changed Entry once, with removed words struck through and added words underlined', async ({
    mainWindow,
  }) => {
    await setTheme(mainWindow, 'light');
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow, {
      name: 'Autohaus Ebersfelde',
    });
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      name: { singular: { en: 'Article' }, plural: { en: 'Articles' } },
      fieldDefinitions: [
        textFieldDefinition(),
        markdownFieldDefinition(),
        toggleFieldDefinition(),
      ],
    });
    const entry = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({ en: 'Spring opening hours' }),
        body: markdownValue({
          en: mdAstParagraph('Open until 6 pm on weekdays.'),
        }),
        featured: booleanValue({ en: false }),
      },
    });
    await updateEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      id: entry.id,
      values: {
        title: stringValue({ en: 'Spring opening hours' }),
        body: markdownValue({
          en: mdAstParagraph('Open until 7 pm on weekdays.'),
        }),
        featured: booleanValue({ en: true }),
      },
    });

    await navigateToChange(
      mainWindow,
      project.id,
      await newestChange(mainWindow, project.id)
    );

    // The Entry is shown once, laid out like its editor, and named by its
    // title. There is no second form beside it to compare against.
    await expect(
      mainWindow.getByRole('heading', { name: 'Spring opening hours' })
    ).toBeVisible();

    // The crumb above it names the Entry too, rather than what happened to it.
    await expect(
      mainWindow
        .getByRole('navigation', { name: 'breadcrumb' })
        .getByText('Spring opening hours')
    ).toBeVisible();
    await expect(
      mainWindow.getByText('An Entry in the Articles Collection', {
        exact: false,
      })
    ).toBeVisible();

    // The line below the title says how long ago the change was rather than
    // the moment it happened, which is how ci words it.
    await expect(mainWindow.locator('[data-slot="change-who"]')).toContainText(
      /You changed it (just now|\d+ [^,]+ ago)/
    );
    await expect(mainWindow.getByText('Before', { exact: true })).toHaveCount(
      0
    );
    await expect(mainWindow.getByText('After', { exact: true })).toHaveCount(0);

    // Read rather than edited: no control holds a Value, so the markdown
    // editor with its toolbar is not there at all.
    await expect(markdownEditorSurface(mainWindow)).toHaveCount(0);
    await expect(mainWindow.getByRole('textbox')).toHaveCount(0);

    // The field that changed carries "Changed" after its label, and the
    // unchanged one carries nothing.
    await waitForFields(mainWindow);
    const fields = await fieldsOf(mainWindow);
    expect(fields).toEqual([
      { label: 'Title', value: 'Spring opening hours', isChanged: false },
      {
        label: 'Body',
        value: 'Open until 67 pm on weekdays.',
        isChanged: true,
      },
      { label: 'Featured', value: 'OffOn', isChanged: true },
    ]);
    await expect(mainWindow.locator('[data-slot="field-changed"]')).toHaveCount(
      2
    );

    // Inside the text, the words that went are struck through and the words
    // that came are underlined. A toggle is not text, so the old Value stands
    // struck beside the new one underlined.
    expect(await removedWords(mainWindow)).toEqual(['6', 'Off']);
    expect(await addedWords(mainWindow)).toEqual(['7', 'On']);

    // Neither mark is told by its color: the one is struck through and the
    // other underlined.
    const marks = await mainWindow.evaluate(() => {
      const read = (slot: string): string => {
        const node = document.querySelector(`[data-slot="${slot}"]`);
        if (node === null) {
          throw new Error(`The change draws no ${slot}`);
        }
        return getComputedStyle(node).textDecorationLine;
      };
      return { removed: read('value-removed'), added: read('value-added') };
    });
    expect(marks.removed).toBe('line-through');
    expect(marks.added).toBe('underline');

    // The changed field carries the bar on its left, in ink, since the marks
    // inside the Value already carry the colors.
    const bar = await mainWindow
      .locator('[data-slot="read-field"][data-changed="true"]')
      .first()
      .evaluate((field) => {
        const drawn = getComputedStyle(field, '::before');
        return { width: drawn.width, color: drawn.backgroundColor };
      });
    expect(bar.width).toBe('2px');
    expect(toBytes(parseColor(bar.color))).toEqual(
      toBytes(parseColor(colors.light['foreground'].oklch))
    );

    // A label cannot be for text, so it points at no element here, while the
    // same shell's label names the control of every field that has one.
    expect(
      await mainWindow
        .locator('[data-slot="read-field"] [data-slot="field-label"]')
        .first()
        .evaluate((label) => label.getAttribute('for'))
    ).toBeNull();
  });

  test('reads every Value the way its own field type reads one', async ({
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const asset = await createAssetViaIpc(mainWindow, {
      projectId: project.id,
      name: 'showroom',
      filePath: makeTempFile(testInfo, 'showroom.png', pngBytes),
    });
    const other = await createAssetViaIpc(mainWindow, {
      projectId: project.id,
      name: 'showroom-evening',
      filePath: makeTempFile(testInfo, 'showroom-evening.png', pngBytes),
    });
    // A Collection to point at, so an Entry reference is read as well.
    const team = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      name: { singular: { en: 'Team member' }, plural: { en: 'Team' } },
      slug: { singular: 'team-member', plural: 'team' },
      fieldDefinitions: [textFieldDefinition()],
    });
    const mara = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: team.id,
      values: { title: stringValue({ en: 'Mara Klein' }) },
    });
    const jonas = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: team.id,
      values: { title: stringValue({ en: 'Jonas Brandt' }) },
    });
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        textFieldDefinition(),
        slugFieldDefinition({ label: { en: 'Slug' } }),
        dateFieldDefinition({ label: { en: 'Published on' } }),
        selectFieldDefinition({ label: { en: 'Style' } }),
        assetFieldDefinition({ label: { en: 'Cover' } }),
        referenceFieldDefinition({
          slug: 'authors',
          label: { en: 'Authors' },
          ofCollections: [team.id],
        }),
      ],
    });
    const entry = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({ en: 'Spring opening hours' }),
        handle: stringValue({ en: 'spring-opening-hours' }),
        published: temporalValue({ en: '2026-03-01' }),
        style: stringValue({ en: 'primary' }),
        logo: assetReferenceValue(asset.id),
        authors: referenceValue(mara.id, team.id),
      },
    });
    // The Cover points at another Asset of the same count, which reads the
    // same either way, the Authors at another Entry, and the choice moves to
    // its other option.
    await updateEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      id: entry.id,
      values: {
        title: stringValue({ en: 'Spring opening hours' }),
        handle: stringValue({ en: 'spring-opening-hours' }),
        published: temporalValue({ en: '2026-03-08' }),
        style: stringValue({ en: 'outline' }),
        logo: assetReferenceValue(other.id),
        authors: referenceValue(jonas.id, team.id),
      },
    });

    await navigateToChange(
      mainWindow,
      project.id,
      await newestChange(mainWindow, project.id)
    );
    await waitForFields(mainWindow);

    // Each Value is read by the field type it belongs to rather than printed
    // as it is stored: a day reads in the User's own locale, with its own
    // anchor so it cannot shift by one, and a reference reads as how many
    // Assets it points at.
    const before = format(new Date('2026-03-01T00:00:00'), 'P');
    const after = format(new Date('2026-03-08T00:00:00'), 'P');
    expect(await fieldsOf(mainWindow)).toEqual([
      { label: 'Title', value: 'Spring opening hours', isChanged: false },
      { label: 'Slug', value: 'spring-opening-hours', isChanged: false },
      {
        label: 'Published on',
        value: `${before}${after}`,
        isChanged: true,
      },
      { label: 'Style', value: 'primaryoutline', isChanged: true },
      // A reference points at something rather than reading as text, so it
      // draws the rows below instead of a text Value, and the field is marked
      // because what decides that is the stored Value either way.
      { label: 'Cover', value: '', isChanged: true },
      { label: 'Authors', value: '', isChanged: true },
    ]);

    // A reference names what it points at, as its own control does: the Asset
    // with what the file is, and the Entry with the Collection it is in. The
    // one that went stands struck through above the one that came. Each row
    // reads what it points at at its own commit, so the rows are waited for
    // rather than read with the fields around them.
    await expect
      .poll(async () => rowsOf(mainWindow))
      .toEqual([
        { name: 'showroom.png', line: 'PNG, 70 Bytes' },
        { name: 'showroom-evening.png', line: 'PNG, 70 Bytes' },
        { name: 'Mara Klein', line: 'Team' },
        { name: 'Jonas Brandt', line: 'Team' },
      ]);
    expect(await removedWords(mainWindow)).toEqual([
      before,
      'primary',
      'showroom.png',
      'Mara Klein',
    ]);
    expect(await addedWords(mainWindow)).toEqual([
      after,
      'outline',
      'showroom-evening.png',
      'Jonas Brandt',
    ]);
    // A day is one Value rather than words, so nothing inside it is compared.
    await expect(mainWindow.getByText('2026-03-08')).toHaveCount(0);

    // A slug is a key rather than prose, so it is read in the mono font its
    // own control writes it in, where the text beside it is read in the sans.
    const fonts = await mainWindow
      .locator('[data-slot="read-field"]')
      .evaluateAll((fields) =>
        fields.map((field) => ({
          label:
            field
              .querySelector('[data-slot="field-label"]')
              ?.textContent?.trim() ?? '',
          font: (() => {
            const value = field.querySelector('[data-slot="read-value"]');
            return value === null
              ? null
              : getComputedStyle(value).fontFamily.split(',')[0];
          })(),
        }))
      );
    expect(fonts.find((field) => field.label === 'Slug')?.font).toBe(
      '"Geist Mono Variable"'
    );
    expect(fonts.find((field) => field.label === 'Title')?.font).toBe(
      '"Geist Variable"'
    );
  });

  test('opens on the language that changed, says how many Values changed in it, and opens the Entry there', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow, {
      settings: { language: { default: 'en', supported: ['en', 'de'] } },
    });
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      name: {
        singular: { en: 'Article', de: 'Artikel' },
        plural: { en: 'Articles', de: 'Artikel' },
      },
      description: { en: 'Articles', de: 'Artikel' },
      fieldDefinitions: [
        textFieldDefinition({ label: { en: 'Title', de: 'Titel' } }),
      ],
    });
    const entry = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({ en: 'Spring opening hours', de: 'Frühling' }),
      },
    });
    // Only the German Value changes, so the change opens on German.
    await updateEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      id: entry.id,
      values: {
        title: stringValue({
          en: 'Spring opening hours',
          de: 'Frühjahr',
        }),
      },
    });

    await navigateToChange(
      mainWindow,
      project.id,
      await newestChange(mainWindow, project.id)
    );

    // The switch above the fields stands on German, and the line beside it
    // says how many Values changed in it.
    await expect(
      mainWindow.getByText('1 Value changed in German')
    ).toBeVisible();

    // That line stands in the row's own gap after the segments ci draws, so
    // the switch takes the room it needs and no more, rather than stretching
    // and leaving the line at the pane's right edge.
    const beside = await mainWindow.evaluate(() => {
      const of = (slot: string): { left: number; right: number } => {
        const node = document.querySelector(`[data-slot="${slot}"]`);
        if (node === null) {
          throw new Error(`The change draws no ${slot}`);
        }
        const rect = node.getBoundingClientRect();
        return { left: rect.left, right: rect.right };
      };
      return {
        segments: of('toggle-group'),
        sentence: of('changed-values'),
      };
    });
    expect(Math.round(beside.sentence.left - beside.segments.right)).toBe(12);
    await expect(
      mainWindow.getByRole('button', { name: /German/, pressed: true })
    ).toBeVisible();
    expect(await removedWords(mainWindow)).toEqual(['Frühling']);
    expect(await addedWords(mainWindow)).toEqual(['Frühjahr']);

    // Open Entry opens the Entry in the language the change is read in.
    await mainWindow.getByRole('link', { name: 'Open Entry' }).click();
    await expect(mainWindow).toHaveURL((url) =>
      url.hash.endsWith(`/${entry.id}/update?language=de`)
    );

    // Switching the change to English says what changed there instead.
    await navigateToChange(
      mainWindow,
      project.id,
      await newestChange(mainWindow, project.id)
    );
    await mainWindow.getByRole('button', { name: /English/ }).click();
    await expect(
      mainWindow.getByText('0 Values changed in English')
    ).toBeVisible();
    expect(await removedWords(mainWindow)).toEqual([]);
  });

  test('shows a created Entry without marks and a deleted one as it last stood', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [textFieldDefinition()],
    });
    const entry = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: { title: stringValue({ en: 'Spring opening hours' }) },
    });
    const created = await newestChange(mainWindow, project.id);

    // Everything in a created Entry is new, so nothing in it is marked.
    await navigateToChange(mainWindow, project.id, created);
    await waitForFields(mainWindow);
    expect(await fieldsOf(mainWindow)).toEqual([
      { label: 'Title', value: 'Spring opening hours', isChanged: false },
    ]);
    expect(await removedWords(mainWindow)).toEqual([]);
    expect(await addedWords(mainWindow)).toEqual([]);

    // A deleted Entry shows its last state, and the head says it was deleted
    // and offers no way into it.
    await deleteEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      id: entry.id,
    });
    await navigateToChange(
      mainWindow,
      project.id,
      await newestChange(mainWindow, project.id)
    );
    await expect(mainWindow.getByText(/You deleted it/)).toBeVisible();
    await waitForFields(mainWindow);
    expect(await fieldsOf(mainWindow)).toEqual([
      { label: 'Title', value: 'Spring opening hours', isChanged: false },
    ]);
    await expect(
      mainWindow.getByRole('link', { name: 'Open Entry' })
    ).toHaveCount(0);
  });

  test("shows an Asset's and the Project's change the same way", async ({
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow, {
      name: 'Autohaus Ebersfelde',
      description: 'The showroom in Kassel',
    });
    const asset = await createAssetViaIpc(mainWindow, {
      projectId: project.id,
      name: 'showroom',
      description: 'The showroom from the street',
      filePath: makeTempFile(testInfo, 'showroom.png', pngBytes),
    });
    const added = await newestChange(mainWindow, project.id);

    // An Asset that was added shows the file it is, its name and its
    // description, without marks.
    await navigateToChange(mainWindow, project.id, added);
    await expect(
      mainWindow.getByRole('heading', { name: 'showroom.png' })
    ).toBeVisible();
    await expect(mainWindow.getByText('An Asset.')).toBeVisible();
    await waitForFields(mainWindow);
    expect(await fieldsOf(mainWindow)).toEqual([
      { label: 'File', value: 'PNG, 70 Bytes', isChanged: false },
      // The name as it is stored, and the extension at the end of the slug,
      // which is where the Asset's own pane shows it.
      { label: 'Name', value: 'showroom', isChanged: false },
      { label: 'Slug', value: 'showroom.png', isChanged: false },
      {
        label: 'Description',
        value: 'The showroom from the street',
        isChanged: false,
      },
    ]);

    // An Asset somebody renamed and whose file was replaced marks all three:
    // the name and the slug word by word, and the file by the type and size
    // that say what it is, since there is nothing inside a file to compare.
    // Core keeps the name as it was typed, and the slug follows it where a
    // screen suggests one, which is where the dash comes from.
    await updateAssetViaIpc(mainWindow, {
      projectId: project.id,
      id: asset.id,
      name: 'showroom evening',
      description: 'The showroom from the street',
      newFilePath: makeTempFile(testInfo, 'evening.jpg', jpegBytes),
    });
    await navigateToChange(
      mainWindow,
      project.id,
      await newestChange(mainWindow, project.id)
    );
    await waitForFields(mainWindow);
    expect(await fieldsOf(mainWindow)).toEqual([
      // The file is one Value, so the old reading stands struck beside the
      // new one, while the name is words and only what changed in it is
      // marked.
      {
        label: 'File',
        value: 'PNG, 70 BytesJPG, 630 Bytes',
        isChanged: true,
      },
      { label: 'Name', value: 'showroom evening', isChanged: true },
      { label: 'Slug', value: 'showroom-evening.jpg', isChanged: true },
      {
        label: 'Description',
        value: 'The showroom from the street',
        isChanged: false,
      },
    ]);
    // The extension of the file this change left stands muted at the end of
    // the slug and carries no mark, so a replaced file is read in the File row
    // alone and neither the name nor the slug claims the extension changed.
    expect(await removedWords(mainWindow)).toEqual(['PNG, 70 Bytes']);
    expect(await addedWords(mainWindow)).toEqual([
      'JPG, 630 Bytes',
      'evening',
      '-evening',
    ]);

    // One that deleted the Asset shows the state it was last in, and offers no
    // way into it.
    await deleteAssetViaIpc(mainWindow, {
      projectId: project.id,
      id: asset.id,
      extension: 'jpg',
    });
    await navigateToChange(
      mainWindow,
      project.id,
      await newestChange(mainWindow, project.id)
    );
    await expect(mainWindow.getByText(/You deleted it/)).toBeVisible();
    await waitForFields(mainWindow);
    expect(await fieldsOf(mainWindow)).toEqual([
      { label: 'File', value: 'JPG, 630 Bytes', isChanged: false },
      { label: 'Name', value: 'showroom evening', isChanged: false },
      { label: 'Slug', value: 'showroom-evening.jpg', isChanged: false },
      {
        label: 'Description',
        value: 'The showroom from the street',
        isChanged: false,
      },
    ]);
    await expect(
      mainWindow.getByRole('link', { name: 'Open Asset' })
    ).toHaveCount(0);

    // The Project's own change shows its Settings in the same shape, with the
    // words that changed marked.
    await updateProjectViaIpc(mainWindow, {
      id: project.id,
      name: 'Autohaus Ebersfelde',
      description: 'The showroom in Göttingen',
      settings: project.settings,
    });
    await navigateToChange(
      mainWindow,
      project.id,
      await newestChange(mainWindow, project.id)
    );
    await expect(mainWindow.getByText('The whole Project.')).toBeVisible();
    await waitForFields(mainWindow);
    const fields = await fieldsOf(mainWindow);
    expect(fields.map((field) => [field.label, field.isChanged])).toEqual([
      ['Name', false],
      ['Description', true],
      ['Languages', false],
      ['Default language', false],
    ]);
    expect(await removedWords(mainWindow)).toEqual(['Kassel']);
    expect(await addedWords(mainWindow)).toEqual(['Göttingen']);
    await expect(
      mainWindow.getByRole('link', { name: 'Open settings' })
    ).toBeVisible();
  });

  test('names an Asset that is named after its own file once, wherever a change says it', async ({
    mainWindow,
  }, testInfo) => {
    // An editor who keeps the file's own name is what the rows that add
    // Assets offer, so the name already ends in the extension Core stored.
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow, {
      name: 'Autohaus Ebersfelde',
      description: 'The showroom in Kassel',
    });
    await createAssetViaIpc(mainWindow, {
      projectId: project.id,
      name: 'logo.png',
      description: 'The wordmark',
      filePath: makeTempFile(testInfo, 'logo.png', pngBytes),
    });

    // The History's row names it the way the Assets grid does.
    await navigate(mainWindow, `#/projects/${project.id}/history`);
    const inTheHistory = changeRows(mainWindow).first();
    await expect(inTheHistory).toContainText('logo.png');
    await expect(inTheHistory).not.toContainText('logo.png.png');

    // The Dashboard's latest changes say the same, since both draw one list.
    await navigate(mainWindow, `#/projects/${project.id}/dashboard`);
    const onTheDashboard = changeRows(mainWindow).first();
    await expect(onTheDashboard).toContainText('logo.png');
    await expect(onTheDashboard).not.toContainText('logo.png.png');

    // And so does the toast of a delete, which reads the Asset out of the
    // cache the moment it is gone.
    await navigate(mainWindow, `#/projects/${project.id}/assets`);
    await openAsset(mainWindow, 'logo.png');
    await deleteOpenAsset(mainWindow, 'logo.png');
    await expect(mainWindow.getByText('Asset logo.png deleted')).toBeVisible();
  });

  test('marks the File row alone where a replace changed nothing else', async ({
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const asset = await createAssetViaIpc(mainWindow, {
      projectId: project.id,
      name: 'showroom',
      description: 'The showroom from the street',
      filePath: makeTempFile(testInfo, 'showroom.png', pngBytes),
    });

    // The file is replaced by one of another type, and the name, the slug and
    // the description are saved as they were.
    await updateAssetViaIpc(mainWindow, {
      projectId: project.id,
      id: asset.id,
      name: 'showroom',
      description: 'The showroom from the street',
      newFilePath: makeTempFile(testInfo, 'evening.jpg', jpegBytes),
    });
    await navigateToChange(
      mainWindow,
      project.id,
      await newestChange(mainWindow, project.id)
    );
    await waitForFields(mainWindow);

    // Only the File row changed. The extension stands at the end of the slug
    // because that is what names the file where a site serves it, and nobody
    // typed it, so it carries no mark and makes no row read Changed.
    expect(await fieldsOf(mainWindow)).toEqual([
      {
        label: 'File',
        value: 'PNG, 70 BytesJPG, 630 Bytes',
        isChanged: true,
      },
      { label: 'Name', value: 'showroom', isChanged: false },
      { label: 'Slug', value: 'showroom.jpg', isChanged: false },
      {
        label: 'Description',
        value: 'The showroom from the street',
        isChanged: false,
      },
    ]);
    expect(await removedWords(mainWindow)).toEqual(['PNG, 70 Bytes']);
    expect(await addedWords(mainWindow)).toEqual(['JPG, 630 Bytes']);
  });

  test('names a change to a website and to what a website needs, and shows neither', async ({
    mainWindow,
  }, testInfo) => {
    const author = { name: 'Test User', email: 'test@elek.io' };
    await setUserViaIpc(mainWindow, author);
    const project = await createProjectViaIpc(mainWindow, {
      name: 'Autohaus Ebersfelde',
    });
    const projectPath = join(
      testDataDirs(testInfo).dataDir,
      'projects',
      project.id
    );

    // The two changes Core writes for a Project that was given a website
    // through Core's CLI: the Contract its theme states, kept in the Project,
    // and the website that follows it. No screen of the app writes either yet,
    // so both are arranged with Core's own trailers, which is what the History
    // reads a change from.
    const contractId = uuid();
    const destinationId = uuid();
    commitObjectChangeInProject(
      projectPath,
      {
        method: 'create',
        reference: { objectType: 'contract', id: contractId },
      },
      author
    );
    commitObjectChangeInProject(
      projectPath,
      {
        method: 'create',
        reference: { objectType: 'destination', id: destinationId },
      },
      author
    );

    await navigateToHistory(mainWindow, project.id);

    // Each is named as what it is rather than as "something", which is what a
    // kind without a variant of its own leaves.
    const website = changeRow(mainWindow, /added a website/);
    await expect(website).toHaveCount(1);
    const needs = changeRow(mainWindow, /added what a website needs/);
    await expect(needs).toHaveCount(1);
    await expect(
      changeRows(mainWindow).filter({ hasText: 'something' })
    ).toHaveCount(0);

    // Neither row reads anything of what the website or the Contract holds:
    // the second line is the time alone, and no id reaches it.
    await expect(website).toContainText('less than a minute ago');
    await expect(website).not.toContainText(destinationId);
    await expect(needs).not.toContainText(contractId);

    // The change itself says what it is in the same words, and shows nothing
    // of what the website holds.
    await website.click();
    await expect(
      mainWindow.getByRole('heading', { name: 'A website', exact: true })
    ).toBeVisible();
    await expect(mainWindow.locator('[data-slot="change-who"]')).toContainText(
      'A website of this Project'
    );
    await expect(
      mainWindow.getByText("Desktop can't show what this change holds.")
    ).toBeVisible();
    await expect(mainWindow.getByText(destinationId)).toHaveCount(0);

    // And the Contract the same way, by what it is for.
    await needs.click();
    await expect(
      mainWindow.getByRole('heading', {
        name: 'What a website needs',
        exact: true,
      })
    ).toBeVisible();
    await expect(mainWindow.locator('[data-slot="change-who"]')).toContainText(
      'What a website of this Project needs'
    );
    await expect(mainWindow.getByText(contractId)).toHaveCount(0);
  });

  test('shows a changed Collection as its settings, with each field it touched marked', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow, {
      name: 'Autohaus Ebersfelde',
    });
    const title = textFieldDefinition({ max: 80 });
    const subtitle = textFieldDefinition({
      slug: 'subtitle',
      label: { en: 'Subtitle' },
    });
    const teaser = textareaFieldDefinition({
      slug: 'teaser',
      label: { en: 'Teaser' },
      max: 200,
    });
    const body = textFieldDefinition({
      slug: 'body',
      label: { en: 'Body' },
      isRequired: false,
    });
    const published = dateFieldDefinition({
      slug: 'published',
      label: { en: 'Published on' },
    });
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      icon: 'newspaper',
      name: { singular: { en: 'Article' }, plural: { en: 'Articles' } },
      slug: { singular: 'article', plural: 'articles' },
      description: { en: 'News from the showroom' },
      fieldDefinitions: [title, subtitle, teaser, body, published],
    });

    // One change that does everything the settings of a Collection can
    // change: its icon, its description, a field's rule, a field's type, a
    // field's label, a field taken out and a field added.
    await updateCollectionViaIpc(
      mainWindow,
      collectionUpdateProps(collection, project.id, {
        icon: 'layers',
        description: { en: 'News from the showroom in Kassel' },
        fieldDefinitions: [
          title,
          { ...teaser, max: 400 },
          { ...body, fieldType: 'textarea' },
          { ...published, label: { en: 'Published' } },
          toggleFieldDefinition({
            slug: 'featured',
            label: { en: 'Featured' },
          }),
        ],
      })
    );

    await navigateToChange(
      mainWindow,
      project.id,
      await newestChange(mainWindow, project.id)
    );

    // The Collection once, named by what it is called, with what it is and the
    // way into its settings. Nothing here is a form.
    await expect(
      mainWindow.getByRole('heading', {
        name: 'Settings of the Articles Collection',
      })
    ).toBeVisible();
    await expect(mainWindow.getByText('A Collection.')).toBeVisible();
    await expect(
      mainWindow.getByRole('link', { name: 'Open settings' })
    ).toBeVisible();
    await expect(mainWindow.locator('form')).toHaveCount(0);

    // Its settings in the order its own screen shows them, with the icon read
    // as the word editors choose it by and the slugs as the keys they are.
    await waitForFields(mainWindow);
    expect(await fieldsOf(mainWindow)).toEqual([
      { label: 'Icon', value: 'NewspaperLayers', isChanged: true },
      { label: 'Collection name', value: 'Articles', isChanged: false },
      { label: 'Entry name', value: 'Article', isChanged: false },
      { label: 'Collection slug', value: 'articles', isChanged: false },
      { label: 'Entry slug', value: 'article', isChanged: false },
      {
        label: 'Description',
        value: 'News from the showroom in Kassel',
        isChanged: true,
      },
      // The field the Entries are named by, which this change left where it
      // was, read as that field's own label.
      { label: 'Entry title', value: 'Title', isChanged: false },
    ]);

    // A slug reads as the key it is, in the mono font its own control draws
    // it in, and the icon stands beside its word as decoration, so what is
    // read out is the word alone.
    const read = await mainWindow.evaluate(() => {
      const of = (label: string): { font: string; icons: number } => {
        const field = Array.from(
          document.querySelectorAll('[data-slot="read-field"]')
        ).find(
          (candidate) =>
            // The label of a field a change touched carries the word that
            // says so right after it, which `fieldsOf` reads apart.
            candidate
              .querySelector('[data-slot="field-label"]')
              ?.textContent?.trim()
              .startsWith(label) === true
        );
        if (field === undefined) {
          throw new Error(`The change draws no "${label}" field`);
        }
        const value = field.querySelector('[data-slot="read-value"]');
        if (value === null) {
          throw new Error(`The "${label}" field reads nothing`);
        }
        return {
          font: getComputedStyle(value).getPropertyValue('font-family'),
          // Only what stands beside the Value, so the icon of the word that
          // says the field changed is not counted with it.
          icons:
            value.parentElement?.querySelectorAll('svg[aria-hidden="true"]')
              .length ?? 0,
        };
      };
      return { slug: of('Collection slug'), icon: of('Icon') };
    });
    expect(read.slug.font).toContain('Geist Mono');
    expect(read.icon.font).not.toContain('Geist Mono');
    expect(read.icon.icons).toBe(1);

    // Then the fields it defines, as the settings head them and in the order
    // they stood in: the field that went is back in its old place, between
    // the two it stood between.
    await expect(
      mainWindow.getByRole('heading', {
        name: "Define this Collection's fields",
      })
    ).toBeVisible();
    await expect(
      mainWindow.getByText(
        'Editors fill in these fields for all Articles, in this order.'
      )
    ).toBeVisible();
    expect(await previewsOf(mainWindow)).toEqual([
      { label: 'Title', rules: 'Required, up to 80 characters', mark: '' },
      { label: 'Subtitle', rules: 'Required', mark: 'Removed' },
      {
        label: 'Teaser',
        rules: 'Required, up to 200 400 characters',
        mark: 'Changed',
      },
      { label: 'Body', rules: 'text textarea', mark: 'Changed' },
      { label: 'Published on', rules: 'Required', mark: 'Changed' },
      // A toggle always holds a Value, so Required would name a rule nobody
      // can break and it says nothing about itself.
      { label: 'Featured', rules: '', mark: 'Added' },
    ]);

    // An added field has its label underlined, a removed one its label struck
    // through, and each says in words what happened to it.
    expect(await markedPartsOf(mainWindow, 'Featured')).toEqual({
      removed: [],
      added: ['Featured'],
    });
    expect(await markedPartsOf(mainWindow, 'Subtitle')).toEqual({
      removed: ['Subtitle'],
      added: [],
    });

    // A changed rule is struck through and underlined among the rules at the
    // top right, and a changed type shows the old and the new type there.
    expect(await markedPartsOf(mainWindow, 'Teaser')).toEqual({
      removed: ['200'],
      added: ['400'],
    });
    expect(await markedPartsOf(mainWindow, 'Body')).toEqual({
      removed: ['text'],
      added: ['textarea'],
    });
    // A renamed field is marked in its label, word by word, as a Value is.
    expect(await markedPartsOf(mainWindow, 'Published')).toEqual({
      removed: [' on'],
      added: [],
    });

    // The line beside the language switch names every kind this change did
    // and no other, which is what tells a change of the fields from one of
    // the texts.
    await expect(mainWindow.locator('[data-slot="changed-fields"]')).toHaveText(
      '1 field added, 1 field removed, 3 fields changed'
    );
  });

  test('marks a changed Entry title like the settings beside it', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const title = textFieldDefinition();
    const name = textFieldDefinition({
      slug: 'name',
      label: { en: 'Name' },
      isRequired: false,
    });
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [title, name],
      entryTitleFieldDefinitionId: title.id,
    });

    // One change that moves the Entry title to the other field and touches
    // nothing else.
    await updateCollectionViaIpc(
      mainWindow,
      collectionUpdateProps(collection, project.id, {
        entryTitleFieldDefinitionId: name.id,
      })
    );

    await navigateToChange(
      mainWindow,
      project.id,
      await newestChange(mainWindow, project.id)
    );
    await waitForFields(mainWindow);
    // The one line this change touched, marked as every other changed setting
    // is: the word that says so beside its label, and the old choice struck
    // through beside the new one underlined, since it is one choice rather
    // than words.
    expect(
      (await fieldsOf(mainWindow)).filter((field) => field.isChanged)
    ).toEqual([{ label: 'Entry title', value: 'TitleName', isChanged: true }]);
    expect(await removedWords(mainWindow)).toEqual(['Title']);
    expect(await addedWords(mainWindow)).toEqual(['Name']);
    // The choice is no field of the Collection, so the fields it defines
    // carry no mark and the line beside the switch counts none.
    expect(await previewsOf(mainWindow)).toEqual([
      { label: 'Title', rules: 'Required', mark: '' },
      { label: 'Name', rules: '', mark: '' },
    ]);
    await expect(
      mainWindow.locator('[data-slot="changed-fields"]')
    ).toHaveCount(0);
  });

  test('leaves the Entry title unmarked when the field that stays chosen is renamed', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const title = textFieldDefinition();
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [title],
      entryTitleFieldDefinitionId: title.id,
    });

    // One change that renames the field the Collection is titled by and moves
    // the choice nowhere, which is what tells the two ids apart from the two
    // labels: the label the line reads changes on its own.
    await updateCollectionViaIpc(
      mainWindow,
      collectionUpdateProps(collection, project.id, {
        fieldDefinitions: [{ ...title, label: { en: 'Headline' } }],
      })
    );

    await navigateToChange(
      mainWindow,
      project.id,
      await newestChange(mainWindow, project.id)
    );
    await waitForFields(mainWindow);
    // The same choice, read as the field's new label and carrying no mark.
    // The rename is marked on the field's own preview instead.
    expect(await fieldsOf(mainWindow)).toContainEqual({
      label: 'Entry title',
      value: 'Headline',
      isChanged: false,
    });
    expect(await previewsOf(mainWindow)).toEqual([
      { label: 'TitleHeadline', rules: 'Required', mark: 'Changed' },
    ]);
  });

  test('shows a changed Component the same way', async ({ mainWindow }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const title = textFieldDefinition({ max: 80 });
    const featured = toggleFieldDefinition({
      slug: 'featured',
      label: { en: 'Featured' },
    });
    const component = await createComponentViaIpc(mainWindow, {
      projectId: project.id,
      name: { en: 'Teaser' },
      slug: 'teaser',
      description: { en: 'A teaser of a page' },
      fieldDefinitions: [title],
    });
    // One change that renames the Component and adds a field.
    const renamed = await updateComponentViaIpc(
      mainWindow,
      componentUpdateProps(component, project.id, {
        name: { en: 'Page teaser' },
        fieldDefinitions: [title, featured],
      })
    );

    await navigateToChange(
      mainWindow,
      project.id,
      await newestChange(mainWindow, project.id)
    );

    await expect(
      mainWindow.getByRole('heading', {
        name: 'Settings of the Page teaser Component',
      })
    ).toBeVisible();
    await expect(mainWindow.getByText('A Component.')).toBeVisible();
    await expect(
      mainWindow.getByRole('link', { name: 'Open settings' })
    ).toBeVisible();

    // One name and one slug, where a Collection has two of each, and the name
    // that changed marked as a Collection's is.
    await waitForFields(mainWindow);
    expect(await fieldsOf(mainWindow)).toEqual([
      { label: 'Component name', value: 'TeaserPage teaser', isChanged: true },
      { label: 'Component slug', value: 'teaser', isChanged: false },
      { label: 'Description', value: 'A teaser of a page', isChanged: false },
    ]);
    expect(await previewsOf(mainWindow)).toEqual([
      { label: 'Title', rules: 'Required, up to 80 characters', mark: '' },
      // A toggle always holds a Value, so Required would name a rule nobody
      // can break and it says nothing about itself.
      { label: 'Featured', rules: '', mark: 'Added' },
    ]);
    expect(await markedPartsOf(mainWindow, 'Featured')).toEqual({
      removed: [],
      added: ['Featured'],
    });
    // A change that only added says so, as ci words it.
    await expect(mainWindow.locator('[data-slot="changed-fields"]')).toHaveText(
      '1 field added'
    );

    // And one that only took a field out says that instead, with the field
    // back in the place it stood in.
    await updateComponentViaIpc(
      mainWindow,
      componentUpdateProps(renamed, project.id, { fieldDefinitions: [title] })
    );
    await navigateToChange(
      mainWindow,
      project.id,
      await newestChange(mainWindow, project.id)
    );
    await waitForFields(mainWindow);
    expect(await previewsOf(mainWindow)).toEqual([
      { label: 'Title', rules: 'Required, up to 80 characters', mark: '' },
      { label: 'Featured', rules: '', mark: 'Removed' },
    ]);
    expect(await markedPartsOf(mainWindow, 'Featured')).toEqual({
      removed: ['Featured'],
      added: [],
    });
    await expect(mainWindow.locator('[data-slot="changed-fields"]')).toHaveText(
      '1 field removed'
    );
  });

  test("marks the members of a group of fields inside the group's own frame", async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const title = textFieldDefinition();
    const street = textFieldDefinition({
      slug: 'street',
      label: { en: 'Street' },
      max: 80,
    });
    const city = textFieldDefinition({ slug: 'city', label: { en: 'City' } });
    const zip = textFieldDefinition({ slug: 'zip', label: { en: 'ZIP' } });
    // Core matches a group by its id, as it matches a field, so the group
    // itself stands in both states of the change below.
    const groupId = uuid();
    // A group with no fields in it, which a change leaves as it is.
    const emptyId = uuid();
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        title,
        fieldGroup(groupId, [street, city]),
        fieldGroup(emptyId, [], 'Contact'),
      ],
    });
    // Inside the group: one field's rule changed, one went and one came,
    // while the group itself and the field beside it are untouched.
    await updateCollectionViaIpc(
      mainWindow,
      collectionUpdateProps(collection, project.id, {
        fieldDefinitions: [
          title,
          fieldGroup(groupId, [{ ...street, max: 40 }, zip]),
          fieldGroup(emptyId, [], 'Contact'),
        ],
      })
    );

    await navigateToChange(
      mainWindow,
      project.id,
      await newestChange(mainWindow, project.id)
    );
    await waitForFields(mainWindow);

    // The group is drawn as the frame its label heads, which is what the
    // settings and an Entry draw around its fields.
    await expect(
      mainWindow.locator('[data-slot="field-definition-group"]')
    ).toHaveCount(2);
    const frame = mainWindow.getByRole('group', {
      name: 'Address',
      exact: true,
    });
    await expect(
      frame.locator('[data-slot="field-definition-group-head"]')
    ).toHaveText('Address');
    // A group with no fields says so here as it does wherever it is drawn.
    await expect(
      mainWindow
        .getByRole('group', { name: 'Contact', exact: true })
        .getByText('No fields in this group yet.')
    ).toBeVisible();

    // Its members stand inside that frame, in the order they stood in, each
    // marked like a field beside it, and the field outside it unmarked.
    expect(
      await frame
        .locator('[data-slot="field-definition-preview"]')
        .evaluateAll((previews) =>
          previews.map(
            (preview) =>
              preview
                .querySelector('[data-slot="field-label"]')
                ?.textContent?.trim() ?? ''
          )
        )
    ).toEqual(['StreetChanged', 'CityRemoved', 'ZIPAdded']);
    expect(await previewsOf(mainWindow)).toEqual([
      { label: 'Title', rules: 'Required', mark: '' },
      {
        label: 'Street',
        rules: 'Required, up to 80 40 characters',
        mark: 'Changed',
      },
      { label: 'City', rules: 'Required', mark: 'Removed' },
      { label: 'ZIP', rules: 'Required', mark: 'Added' },
    ]);
    expect(await markedPartsOf(mainWindow, 'City')).toEqual({
      removed: ['City'],
      added: [],
    });
    expect(await markedPartsOf(mainWindow, 'ZIP')).toEqual({
      removed: [],
      added: ['ZIP'],
    });

    // And the line beside the switch counts a group's members with the fields
    // beside them.
    await expect(mainWindow.locator('[data-slot="changed-fields"]')).toHaveText(
      '1 field added, 1 field removed, 1 field changed'
    );
  });

  test('shows a created Collection without marks and a deleted one as it last stood', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      icon: 'newspaper',
      name: { singular: { en: 'Article' }, plural: { en: 'Articles' } },
      slug: { singular: 'article', plural: 'articles' },
      description: { en: 'News from the showroom' },
      fieldDefinitions: [textFieldDefinition({ max: 80 })],
    });
    const created = await newestChange(mainWindow, project.id);

    // Everything a created Collection holds is new, so nothing in it is
    // marked, and the line that counts the fields says nothing either.
    await navigateToChange(mainWindow, project.id, created);
    await waitForFields(mainWindow);
    expect(await fieldsOf(mainWindow)).toEqual([
      { label: 'Icon', value: 'Newspaper', isChanged: false },
      { label: 'Collection name', value: 'Articles', isChanged: false },
      { label: 'Entry name', value: 'Article', isChanged: false },
      { label: 'Collection slug', value: 'articles', isChanged: false },
      { label: 'Entry slug', value: 'article', isChanged: false },
      {
        label: 'Description',
        value: 'News from the showroom',
        isChanged: false,
      },
      { label: 'Entry title', value: 'Title', isChanged: false },
    ]);
    expect(await previewsOf(mainWindow)).toEqual([
      { label: 'Title', rules: 'Required, up to 80 characters', mark: '' },
    ]);
    await expect(
      mainWindow.locator('[data-slot="changed-fields"]')
    ).toHaveCount(0);

    // A deleted Collection shows the settings it last stood in, and the head
    // says it was deleted and offers no way into it.
    await deleteCollectionViaIpc(mainWindow, {
      projectId: project.id,
      id: collection.id,
    });
    await navigateToChange(
      mainWindow,
      project.id,
      await newestChange(mainWindow, project.id)
    );
    await expect(mainWindow.getByText(/You deleted it/)).toBeVisible();
    await waitForFields(mainWindow);
    expect(await fieldsOf(mainWindow)).toEqual([
      { label: 'Icon', value: 'Newspaper', isChanged: false },
      { label: 'Collection name', value: 'Articles', isChanged: false },
      { label: 'Entry name', value: 'Article', isChanged: false },
      { label: 'Collection slug', value: 'articles', isChanged: false },
      { label: 'Entry slug', value: 'article', isChanged: false },
      {
        label: 'Description',
        value: 'News from the showroom',
        isChanged: false,
      },
      { label: 'Entry title', value: 'Title', isChanged: false },
    ]);
    expect(await previewsOf(mainWindow)).toEqual([
      { label: 'Title', rules: 'Required, up to 80 characters', mark: '' },
    ]);
    await expect(
      mainWindow.getByRole('link', { name: 'Open settings' })
    ).toHaveCount(0);
  });

  test('opens a changed Collection on the language that changed', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow, {
      settings: { language: { default: 'en', supported: ['en', 'de'] } },
    });
    const title = textFieldDefinition({
      label: { en: 'Title', de: 'Titel' },
    });
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      name: {
        singular: { en: 'Article', de: 'Artikel' },
        plural: { en: 'Articles', de: 'Artikel' },
      },
      description: { en: 'News', de: 'Neuigkeiten' },
      fieldDefinitions: [title],
    });
    // Only the German description changes, so the change opens on German, and
    // one field changes as well, which is marked in every language.
    await updateCollectionViaIpc(
      mainWindow,
      collectionUpdateProps(collection, project.id, {
        description: { en: 'News', de: 'Neuigkeiten aus Kassel' },
        fieldDefinitions: [{ ...title, max: 40 }],
      })
    );

    await navigateToChange(
      mainWindow,
      project.id,
      await newestChange(mainWindow, project.id)
    );
    await waitForFields(mainWindow);

    // The switch stands on German, which is where the change is.
    await expect(
      mainWindow.getByRole('button', { name: /German/, pressed: true })
    ).toBeVisible();
    await expect(mainWindow.getByText('Neuigkeiten aus Kassel')).toBeVisible();
    // The description is marked in German, where it changed, and the rules of
    // the one field that changed are marked whatever language is on screen,
    // since what a field says about itself is the same in every language.
    expect(
      (await fieldsOf(mainWindow)).find(
        (field) => field.label === 'Description'
      )
    ).toEqual({
      label: 'Description',
      value: 'Neuigkeiten aus Kassel',
      isChanged: true,
    });
    expect(await removedWords(mainWindow)).toEqual([]);
    expect(await addedWords(mainWindow)).toEqual([
      'aus Kassel',
      ', up to 40 characters',
    ]);

    // Switching the language says what changed there instead.
    await mainWindow.getByRole('button', { name: /English/ }).click();
    await expect(mainWindow.getByText('News', { exact: true })).toBeVisible();
    expect(
      (await fieldsOf(mainWindow)).find(
        (field) => field.label === 'Description'
      )
    ).toEqual({ label: 'Description', value: 'News', isChanged: false });
  });

  test('opens a changed Collection scrolled to the field that changed', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow, {
      settings: { language: { default: 'en', supported: ['en', 'de'] } },
    });
    // More fields than the pane shows at once, so it has somewhere to scroll
    // to, and nothing above them changes, so the field that changed is the
    // first thing this change touched.
    const fields = Array.from({ length: 16 }, (_field, index) =>
      textFieldDefinition({
        slug: `field-${index}`,
        label: { en: `Field ${index}`, de: `Feld ${index}` },
      })
    );
    const changed = fields[7];
    if (changed === undefined) {
      throw new Error('The Collection has no field to change');
    }
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      name: {
        singular: { en: 'Article', de: 'Artikel' },
        plural: { en: 'Articles', de: 'Artikel' },
      },
      description: { en: 'News', de: 'Neuigkeiten' },
      fieldDefinitions: fields,
    });
    // One field in the middle of the list, so the pane can put it at its top
    // rather than running out of content below it.
    await updateCollectionViaIpc(
      mainWindow,
      collectionUpdateProps(collection, project.id, {
        fieldDefinitions: fields.map((field) =>
          field.id === changed.id ? { ...field, max: 40 } : field
        ),
      })
    );

    await navigateToChange(
      mainWindow,
      project.id,
      await newestChange(mainWindow, project.id)
    );
    await waitForFields(mainWindow);

    /** Where the change stands in the pane it is drawn in. */
    const measure = async (): Promise<{
      top: number;
      field: number;
      scrollTop: number;
    }> =>
      mainWindow.evaluate(() => {
        const viewport = document.querySelector(
          'main [data-slot="scroll-area-viewport"]'
        );
        const marked = document.querySelector(
          '[data-slot="field-definition-preview"][data-changed="true"]'
        );
        if (viewport === null || marked === null) {
          throw new Error('The change draws no marked field in a scroll area');
        }
        return {
          top: viewport.getBoundingClientRect().top,
          field: marked.getBoundingClientRect().top,
          scrollTop: viewport.scrollTop,
        };
      });

    // The pane opens scrolled to the field that changed, which starts below
    // the top of what the pane shows rather than in the middle of it: the 12
    // px the field keeps above itself, after the 6 px of `scroll-padding`
    // every scroll area keeps for the focus ring, see
    // contributing/renderer/theming-and-styling.md and src/renderer/index.css.
    const scrolled = await measure();
    expect(scrolled.scrollTop).toBeGreaterThan(0);
    expect(Math.round(scrolled.field - scrolled.top)).toBe(18);

    // And the row with the switch and the count stays where it is, because it
    // stands below the head rather than inside what scrolls. So a change that
    // opens scrolled to a field still says in which language it is read and
    // what happened to its fields.
    await expect(
      mainWindow.locator(
        'main [data-slot="scroll-area-viewport"] [data-slot="language-switch"]'
      )
    ).toHaveCount(0);
    const row = await mainWindow.evaluate(() => {
      const bottomOf = (selector: string): number => {
        const node = document.querySelector(`main ${selector}`);
        if (node === null) {
          throw new Error(`The change draws no ${selector}`);
        }
        return node.getBoundingClientRect().bottom;
      };
      const viewport = document.querySelector(
        'main [data-slot="scroll-area-viewport"]'
      );
      if (viewport === null) {
        throw new Error('The change draws no scroll area');
      }
      return {
        languageSwitch: bottomOf('[data-slot="language-switch"]'),
        count: bottomOf('[data-slot="changed-fields"]'),
        viewportTop: viewport.getBoundingClientRect().top,
      };
    });
    expect(row.languageSwitch).toBeLessThanOrEqual(row.viewportTop);
    expect(row.count).toBeLessThanOrEqual(row.viewportTop);

    // Switching the language leaves the pane where it was scrolled to, rather
    // than pulling it back to the mark, since the change is the same one.
    await mainWindow.evaluate(() => {
      const viewport = document.querySelector(
        'main [data-slot="scroll-area-viewport"]'
      );
      if (viewport !== null) {
        viewport.scrollTop = 0;
      }
    });
    await mainWindow.getByRole('button', { name: /German/ }).click();
    await expect(
      mainWindow.getByRole('button', { name: /German/, pressed: true })
    ).toBeVisible();
    expect((await measure()).scrollTop).toBe(0);
  });

  for (const mode of ['light', 'dark'] as const) {
    test(`keeps the chosen change inside the smallest window in ${mode} mode, with its marks at contrast`, async ({
      electronApp,
      mainWindow,
    }, testInfo) => {
      await setTheme(mainWindow, mode);
      await setUserViaIpc(mainWindow);
      const project = await createProjectViaIpc(mainWindow, {
        name: 'Autohaus Ebersfelde',
        description: 'The showroom in Kassel',
      });
      const collection = await createCollectionViaIpc(mainWindow, {
        projectId: project.id,
        fieldDefinitions: [textFieldDefinition()],
      });
      const entry = await createEntryViaIpc(mainWindow, {
        projectId: project.id,
        collectionId: collection.id,
        values: {
          title: stringValue({
            en: 'From March 1, the showroom is open until 6 pm on weekdays',
          }),
        },
      });
      await updateEntryViaIpc(mainWindow, {
        projectId: project.id,
        collectionId: collection.id,
        id: entry.id,
        values: {
          title: stringValue({
            en: 'From March 1, the showroom is open until 7 pm on weekdays and until 4 pm on Saturdays',
          }),
        },
      });
      const entryChange = await newestChange(mainWindow, project.id);
      // An Asset whose name and file both changed, and the Project's own
      // change, so every kind of change the screen draws is measured at the
      // smallest window rather than an Entry's alone.
      const asset = await createAssetViaIpc(mainWindow, {
        projectId: project.id,
        name: 'showroom',
        description: 'The showroom from the street',
        filePath: makeTempFile(testInfo, 'showroom.png', pngBytes),
      });
      await updateAssetViaIpc(mainWindow, {
        projectId: project.id,
        id: asset.id,
        name: 'showroom evening',
        description: 'The showroom from the street at dusk',
        newFilePath: makeTempFile(testInfo, 'evening.jpg', jpegBytes),
      });
      const assetChange = await newestChange(mainWindow, project.id);
      await updateProjectViaIpc(mainWindow, {
        id: project.id,
        name: 'Autohaus Ebersfelde',
        description:
          'The showroom in Göttingen rather than in Kassel, written long enough to wrap',
        settings: project.settings,
      });
      const projectChange = await newestChange(mainWindow, project.id);
      // A changed Collection, whose settings and whose fields are the widest
      // thing the screen draws: the row of three at the top, the pair of
      // slugs, and a field marked with the type it was and the rules it had.
      const body = textFieldDefinition({
        slug: 'body',
        label: { en: 'Body' },
        // Nothing has to be filled in, so the Entry this Collection already
        // holds needs no Value for it and Core takes the change as it stands.
        isRequired: false,
        max: 200,
      });
      await updateCollectionViaIpc(
        mainWindow,
        collectionUpdateProps(collection, project.id, {
          description: {
            en: 'Everything the showroom announces, as it happens',
          },
          fieldDefinitions: [
            ...collection.fieldDefinitions,
            { ...body, fieldType: 'textarea' },
          ],
        })
      );
      const withBody = await readCollectionViaIpc(mainWindow, {
        projectId: project.id,
        id: collection.id,
      });
      await updateCollectionViaIpc(
        mainWindow,
        collectionUpdateProps(withBody, project.id, {
          fieldDefinitions: [
            ...collection.fieldDefinitions,
            { ...body, max: 400 },
          ],
        })
      );
      const collectionChange = await newestChange(mainWindow, project.id);

      /** Where the panel's panes stand at the smallest window. */
      const measure = async (): Promise<{
        panel: { left: number; right: number };
        panes: { left: number; right: number; width: number }[];
      }> =>
        mainWindow.evaluate(() => {
          const panel = document.querySelector('[data-slot="panel"]');
          const panes = Array.from(
            document.querySelectorAll('[data-slot="panel"] [data-slot="pane"]')
          );
          if (panel === null || panes.length === 0) {
            throw new Error('The panel draws no panes');
          }
          const box = panel.getBoundingClientRect();

          return {
            panel: { left: box.left, right: box.right },
            panes: panes.map((pane) => {
              const rect = pane.getBoundingClientRect();
              return { left: rect.left, right: rect.right, width: rect.width };
            }),
          };
        });

      // The Entry's change comes last, so the marks read below are its own.
      for (const [what, commitHash] of [
        ['an Asset', assetChange],
        ['the Project', projectChange],
        ['a Collection', collectionChange],
        ['an Entry', entryChange],
      ] as const) {
        await navigateToChange(mainWindow, project.id, commitHash);
        await resizeWindow(electronApp, mainWindow, MINIMUM_WINDOW_SIZE);
        await waitForLayout(mainWindow);
        await waitForFields(mainWindow);
        const where = `${mode}, ${what}`;
        const measured = await measure();

        // Every pane has room of its own and none of them reaches past the
        // panel it sits in, which is what a collision or a clip would show as,
        // and nothing inside them is laid out wider than the box it is drawn
        // in.
        for (const pane of measured.panes) {
          expect(pane.width, where).toBeGreaterThan(0);
          expect(pane.left, where).toBeGreaterThanOrEqual(measured.panel.left);
          expect(pane.right, where).toBeLessThanOrEqual(measured.panel.right);
        }
        // The list keeps ci's 296 px beside the chosen change.
        expect(
          measured.panes.map((pane) => Math.round(pane.width)),
          where
        ).toContain(296);
        // And nothing in the panel is cut off, stands over its neighbor or
        // would have to be scrolled sideways, which `layoutFaultsIn` reads the
        // same way the window spec reads every screen.
        expect(
          await layoutFaultsIn(mainWindow, mainPanel(mainWindow)),
          where
        ).toEqual([]);
      }

      await expect(
        mainWindow.locator('[data-slot="value-added"]').first()
      ).toBeVisible();

      // Each mark is read on the surface it carries, so the words that went
      // and the words that came both meet WCAG 2.2 AA for text.
      const read = await mainWindow.evaluate(() => {
        const of = (slot: string): { color: string; surface: string } => {
          const node = document.querySelector(`[data-slot="${slot}"]`);
          if (node === null) {
            throw new Error(`The change draws no ${slot}`);
          }
          const style = getComputedStyle(node);
          return { color: style.color, surface: style.backgroundColor };
        };
        return { removed: of('value-removed'), added: of('value-added') };
      });
      for (const mark of [read.removed, read.added]) {
        expect(
          contrastRatio(parseColor(mark.color), parseColor(mark.surface)),
          mode
        ).toBeGreaterThanOrEqual(4.5);
      }
    });
  }

  test('lets the Release marker arrive, and holds it still under reduced motion', async ({
    mainWindow,
  }) => {
    await mainWindow.emulateMedia({ reducedMotion: 'no-preference' });
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    await createCollectionViaIpc(mainWindow, { projectId: project.id });
    const release = await createReleaseViaIpc(mainWindow, {
      projectId: project.id,
    });

    await navigateToHistory(mainWindow, project.id);
    const row = changeRow(
      mainWindow,
      new RegExp(`released ${release.version}`)
    );
    await expect(row).toBeVisible();
    const marker = row.locator('span[aria-hidden="true"]').first();
    const motionOf = async (): Promise<{
      animation: string;
      duration: string;
      delay: string;
      easing: string;
      transition: string;
    }> =>
      marker.evaluate((node) => {
        const style = getComputedStyle(node);
        return {
          animation: style.animationName,
          duration: style.animationDuration,
          delay: style.animationDelay,
          easing: style.animationTimingFunction,
          transition: style.transitionDuration,
        };
      });

    // It arrives the way the mark's own period does: one movement, over the
    // 500 ms after the 200 ms delay that ci sets, in Tailwind's ease-out.
    expect(await motionOf()).toEqual({
      animation: 'marker-arrival',
      duration: '0.5s',
      delay: '0.2s',
      easing: 'cubic-bezier(0, 0, 0.2, 1)',
      transition: '0s',
    });

    // Under reduced motion it is simply in place, which is the end state the
    // movement arrives at, so nothing is lost by holding it there.
    await mainWindow.emulateMedia({ reducedMotion: 'reduce' });
    const held = await motionOf();
    expect({
      animation: held.animation,
      duration: held.duration,
      transition: held.transition,
    }).toEqual({ animation: 'none', duration: '0s', transition: '0s' });
  });
});
