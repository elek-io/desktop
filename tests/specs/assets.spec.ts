import { expect } from '@playwright/test';
import {
  existsSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

import { closeApp, test, testDataDirs } from '../fixtures/electronApp.js';
import { expectNoAxeViolations } from '../helpers/accessibility.js';
import { relaunchApp } from '../helpers/app.js';
import {
  assetCard,
  assetGrid,
  assetGridOrder,
  assetPane,
  createAssetViaIpc,
  deleteOpenAsset,
  jpegBytes,
  listAssetsViaIpc,
  makeTempFile,
  openAsset,
  pngBytes,
  readAssetViaIpc,
} from '../helpers/asset.js';
import {
  assetFieldDefinition,
  createCollectionViaIpc,
  textFieldDefinition,
} from '../helpers/collection.js';
import {
  dismissDialog,
  lastOpenDialogOptions,
  lastSaveDialogOptions,
  stubFileDialog,
} from '../helpers/dialog.js';
import {
  assetReferenceValue,
  createEntryViaIpc,
  navigateToEntryCreate,
  stringValue,
} from '../helpers/entry.js';
import { errorScreenTitle } from '../helpers/error.js';
import {
  recordCoreCallProps,
  recordedCoreCallProps,
  recordedCoreCalls,
  stubCoreHang,
  stubCoreRecord,
  stubCoreReject,
} from '../helpers/ipc.js';
import { recordLogsViaIpc, recordedLogs } from '../helpers/log.js';
import { goBack, READ_GIVES_UP } from '../helpers/navigation.js';
import { createProjectViaIpc, navigateToAssets } from '../helpers/project.js';
import { setTheme } from '../helpers/theme.js';
import { setUserViaIpc } from '../helpers/user.js';
import { MINIMUM_WINDOW_SIZE, resizeWindow } from '../helpers/window.js';

test.describe('Assets', () => {
  test('shows each Asset as a card of ci’s grid, and the filter narrows it', async ({
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    await createAssetViaIpc(mainWindow, {
      projectId: project.id,
      filePath: makeTempFile(testInfo, 'showroom.png', pngBytes),
      name: 'showroom',
    });
    await createAssetViaIpc(mainWindow, {
      projectId: project.id,
      filePath: makeTempFile(testInfo, 'price-list.jpg', jpegBytes),
      name: 'price-list',
    });

    await navigateToAssets(mainWindow, project.id);

    // The page head says how many there are, and holds the filter and the one
    // primary button, as ci draws it.
    await expect(
      mainWindow.getByRole('heading', { name: 'Assets 2' })
    ).toBeVisible();
    await expect(mainWindow.getByLabel('Filter Assets')).toBeVisible();
    await expect(
      mainWindow.getByRole('button', { name: 'Add Asset' })
    ).toBeVisible();

    // A card per Asset, each with the file name it is stored under and what
    // kind of file it is.
    await expect(assetGrid(mainWindow)).toHaveCount(2);
    await expect(
      assetCard(mainWindow, 'showroom.png PNG, 70 Bytes')
    ).toBeVisible();
    await expect(assetCard(mainWindow, 'price-list.jpg JPG, ')).toBeVisible();

    // The filter narrows the grid by what the cards show, as it is typed.
    await mainWindow.getByLabel('Filter Assets').fill('showroom');
    await expect(assetGrid(mainWindow)).toHaveCount(1);
    await expect(assetCard(mainWindow, 'showroom.png')).toBeVisible();

    // The extension is part of that name, so a type narrows the grid too.
    await mainWindow.getByLabel('Filter Assets').fill('.jpg');
    await expect(assetGrid(mainWindow)).toHaveCount(1);
    await expect(assetCard(mainWindow, 'price-list.jpg')).toBeVisible();

    // And nothing matching says so rather than showing an empty grid.
    await mainWindow.getByLabel('Filter Assets').fill('nothing of the sort');
    await expect(assetGrid(mainWindow)).toHaveCount(0);
    await expect(
      mainWindow.getByText('No Asset matches the filter.')
    ).toBeVisible();
  });

  test('opens an Asset’s pane from its card, which marks the card as the current one', async ({
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const asset = await createAssetViaIpc(mainWindow, {
      projectId: project.id,
      filePath: makeTempFile(testInfo, 'showroom.png', pngBytes),
      name: 'showroom',
      description: 'The showroom from the street',
    });

    await navigateToAssets(mainWindow, project.id);
    await openAsset(mainWindow, 'showroom.png');

    // The open Asset is in the address, which is what lets the question before
    // losing changes catch a click on the next card.
    await expect(mainWindow).toHaveURL(
      (url) => url.hash === `#/projects/${project.id}/assets/${asset.id}`
    );

    // The pane shows what the Asset is and what a person may change about it.
    const pane = assetPane(mainWindow);
    await expect(pane.getByText('showroom.png', { exact: true })).toBeVisible();
    await expect(pane.getByText('PNG, 70 Bytes')).toBeVisible();
    await expect(pane.getByLabel('Name', { exact: true })).toHaveValue(
      'showroom'
    );
    await expect(pane.getByText('.png', { exact: true })).toBeVisible();
    await expect(pane.getByLabel('Description', { exact: true })).toHaveValue(
      'The showroom from the street'
    );
    await expect(
      pane.getByRole('button', { name: 'Replace file of showroom.png' })
    ).toBeVisible();
    await expect(
      pane.getByRole('button', { name: 'Save a copy of showroom.png' })
    ).toBeVisible();

    // The chosen card is marked as the one the pane is about, by its surface
    // and the bar, and says so to a screen reader.
    const card = assetCard(mainWindow, 'showroom.png');
    await expect(card).toHaveAttribute('aria-current', 'page');
    await expect(card).toHaveAttribute('data-active', 'true');

    // Closing the pane leaves the grid with no card marked.
    await pane.getByRole('link', { name: 'Close showroom.png' }).click();
    await expect(assetPane(mainWindow)).toBeHidden();
    await expect(card).not.toHaveAttribute('aria-current', 'page');
  });

  test('saves a new name, slug and description without replacing the file', async ({
    mainWindow,
    electronApp,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const asset = await createAssetViaIpc(mainWindow, {
      projectId: project.id,
      filePath: makeTempFile(testInfo, 'showroom.png', pngBytes),
      name: 'showroom',
    });

    await navigateToAssets(mainWindow, project.id);
    await openAsset(mainWindow, 'showroom.png');

    // What the save carries is what says it left the file alone, so the
    // channel in front of Core is watched while it answers as usual.
    await recordCoreCallProps(electronApp, 'core:assets:update');

    const pane = assetPane(mainWindow);
    const name = pane.getByLabel('Name', { exact: true });
    const slug = pane.getByLabel('Slug', { exact: true });

    // The slug stands below the name, marked unique as every slug is, with the
    // file's extension muted at its end, and says what it is for.
    await expect(slug).toHaveValue('showroom');
    await expect(
      pane.getByText('Required, up to 128 characters, unique')
    ).toBeVisible();
    await expect(pane.getByText('.png', { exact: true })).toBeVisible();
    await expect(
      pane.getByText("The file's address on your site follows it.")
    ).toBeVisible();
    const stacked = await mainWindow.evaluate(() => {
      const labels = Array.from(
        document.querySelectorAll(
          '[data-slot="asset-pane"] label[data-slot="field-label"]'
        )
      );
      const nameLabel = labels.find(
        (candidate) => (candidate.textContent ?? '').trim() === 'Name'
      );
      const slugLabel = labels.find(
        (candidate) => (candidate.textContent ?? '').trim() === 'Slug'
      );
      const slugControl =
        slugLabel === undefined
          ? null
          : document.getElementById(slugLabel.getAttribute('for') ?? '');
      if (
        nameLabel === undefined ||
        slugLabel === undefined ||
        slugControl === null
      ) {
        throw new Error('The pane draws no Name or no Slug');
      }

      return {
        name: nameLabel.getBoundingClientRect().bottom,
        slug: slugLabel.getBoundingClientRect().top,
        font: getComputedStyle(slugControl).fontFamily,
      };
    });
    // The pane is 296 px wide, which leaves no room for two fields of 160 px,
    // so they stack rather than share a line.
    expect(stacked.slug).toBeGreaterThan(stacked.name);
    // A slug is a value that is code, so it is set in Geist Mono wherever it
    // is typed.
    expect(stacked.font).toContain('Geist Mono');

    // A name as somebody types it, with a capital and a space in it, which
    // Core keeps as it was typed. The slug of a stored Asset does not follow
    // it: its file's address only moves where the editor says so.
    await name.fill('Showroom Evening');
    await expect(slug).toHaveValue('showroom');
    await slug.fill('showroom-evening');
    await pane
      .getByLabel('Description', { exact: true })
      .fill('The showroom in the evening');
    await pane.getByRole('button', { name: 'Save showroom.png' }).click();

    // The grid shows the new name at once, the pane's head is about the same
    // Asset under it, and both fields hold what Core stored.
    await expect(assetCard(mainWindow, 'Showroom Evening.png')).toBeVisible();
    await expect(
      assetPane(mainWindow).getByText('Showroom Evening.png', { exact: true })
    ).toBeVisible();
    await expect(
      assetPane(mainWindow).getByRole('button', {
        name: 'More for Showroom Evening.png',
      })
    ).toBeVisible();
    await expect(
      assetPane(mainWindow).getByLabel('Name', { exact: true })
    ).toHaveValue('Showroom Evening');
    await expect(
      assetPane(mainWindow).getByLabel('Slug', { exact: true })
    ).toHaveValue('showroom-evening');

    // The save asked Core to change the three fields and nothing else: no file
    // went with it, which is what keeps the stored one.
    expect(await recordedCoreCallProps(electronApp)).toEqual([
      {
        id: asset.id,
        projectId: project.id,
        name: 'Showroom Evening',
        slug: 'showroom-evening',
        description: 'The showroom in the evening',
        newFilePath: undefined,
      },
    ]);

    // And what Core derives from a file is what it was, so the Asset is still
    // the one that was opened.
    const saved = await readAssetViaIpc(mainWindow, {
      projectId: project.id,
      id: asset.id,
    });
    expect(saved.name).toBe('Showroom Evening');
    expect(saved.slug).toBe('showroom-evening');
    expect(saved.description).toBe('The showroom in the evening');
    expect(saved.extension).toBe(asset.extension);
    expect(saved.mimeType).toBe(asset.mimeType);
    expect(saved.size).toBe(asset.size);
    expect(saved.absolutePath).toBe(asset.absolutePath);
  });

  test('refuses a slug another Asset holds, below that Asset’s own Slug', async ({
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    await createAssetViaIpc(mainWindow, {
      projectId: project.id,
      filePath: makeTempFile(testInfo, 'price-list.png', pngBytes),
      name: 'price-list',
    });
    const asset = await createAssetViaIpc(mainWindow, {
      projectId: project.id,
      filePath: makeTempFile(testInfo, 'showroom.png', pngBytes),
      name: 'showroom',
    });

    await navigateToAssets(mainWindow, project.id);
    await openAsset(mainWindow, 'showroom.png');

    const pane = assetPane(mainWindow);
    await pane.getByLabel('Slug', { exact: true }).fill('price-list');
    await pane.getByRole('button', { name: 'Save showroom.png' }).click();

    // Said below the Slug it is about, in the editor's own words, and nothing
    // was stored.
    await expect(
      pane.getByText(
        'Another Asset in this Project already uses this slug. Choose another one.'
      )
    ).toBeVisible();
    expect(
      (
        await readAssetViaIpc(mainWindow, {
          projectId: project.id,
          id: asset.id,
        })
      ).slug
    ).toBe('showroom');
  });

  test('replaces the file only once the pane is saved', async ({
    mainWindow,
    electronApp,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const asset = await createAssetViaIpc(mainWindow, {
      projectId: project.id,
      filePath: makeTempFile(testInfo, 'showroom.png', pngBytes),
      name: 'showroom',
    });
    // The replacement is a JPEG, a different type than the seed, so what Core
    // derives from the file says whether it went through.
    await stubFileDialog(electronApp, {
      open: [makeTempFile(testInfo, 'showroom.jpg', jpegBytes)],
    });

    await navigateToAssets(mainWindow, project.id);
    await openAsset(mainWindow, 'showroom.png');

    const pane = assetPane(mainWindow);
    await pane
      .getByRole('button', { name: 'Replace file of showroom.png' })
      .click();
    await expect(pane.getByText('New file: showroom.jpg')).toBeVisible();

    // Nothing reached Core yet: the pending file waits for Save.
    const pending = await readAssetViaIpc(mainWindow, {
      projectId: project.id,
      id: asset.id,
    });
    expect(pending.mimeType).toBe('image/png');

    await pane.getByRole('button', { name: 'Save showroom.png' }).click();
    await expect(assetCard(mainWindow, 'showroom.jpg')).toBeVisible();

    const replaced = await readAssetViaIpc(mainWindow, {
      projectId: project.id,
      id: asset.id,
    });
    expect(replaced.mimeType).toBe('image/jpeg');
    // And the pending file is gone with the save, so the pane does not offer
    // to replace it twice.
    await expect(
      assetPane(mainWindow).getByText('New file: showroom.jpg')
    ).toBeHidden();
  });

  test('adds every picked file through a row of its own in the pane', async ({
    mainWindow,
    electronApp,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    await stubFileDialog(electronApp, {
      open: [
        makeTempFile(testInfo, 'company-logo.png', pngBytes),
        makeTempFile(testInfo, 'IMG_4031.jpg', jpegBytes),
      ],
    });

    await navigateToAssets(mainWindow, project.id);
    await expect(mainWindow.getByText('No Assets yet')).toBeVisible();

    // Add Asset opens the system's file dialog, which takes several files, and
    // then the pane with one row per file.
    await mainWindow.getByRole('button', { name: 'Add Asset' }).click();
    const pane = assetPane(mainWindow);
    await expect(pane.getByText('Add Asset', { exact: true })).toBeVisible();

    // The dialog was asked for several files, which is what no test can drive
    // itself, see contributing/testing.md.
    expect((await lastOpenDialogOptions(electronApp))?.properties).toEqual([
      'openFile',
      'multiSelections',
    ]);

    // One row per file, each headed and named by its own file's name, with the
    // file's name without its extension offered as the Name and a slug
    // suggested from it.
    const rows = pane.locator('[data-slot="asset-row"]');
    await expect(rows).toHaveCount(2);
    const logo = pane.getByRole('group', { name: 'company-logo.png' });
    const photo = pane.getByRole('group', { name: 'IMG_4031.jpg' });
    await expect(logo.getByLabel('Name', { exact: true })).toHaveValue(
      'company-logo'
    );
    await expect(logo.getByLabel('Slug', { exact: true })).toHaveValue(
      'company-logo'
    );
    await expect(photo.getByLabel('Name', { exact: true })).toHaveValue(
      'IMG_4031'
    );
    await expect(photo.getByLabel('Slug', { exact: true })).toHaveValue(
      'img-4031'
    );

    // Core requires a description of each, so the button says what is still
    // missing and nothing can be added yet.
    const add = pane.getByRole('button', { name: 'Add 2 Assets' });
    await expect(add).toHaveAttribute('aria-disabled', 'true');
    await expect(pane.getByText('2 fields are still empty')).toBeVisible();

    // The slug follows the name while nobody has written one of their own, and
    // stops for good once somebody does.
    await photo.getByLabel('Name', { exact: true }).fill('Showroom at night');
    await expect(photo.getByLabel('Slug', { exact: true })).toHaveValue(
      'showroom-at-night'
    );
    await photo.getByLabel('Slug', { exact: true }).fill('showroom-night');
    await photo.getByLabel('Name', { exact: true }).fill('Showroom at dusk');
    await expect(photo.getByLabel('Slug', { exact: true })).toHaveValue(
      'showroom-night'
    );

    await logo
      .getByLabel('Description', { exact: true })
      .fill('The company logo');
    await photo
      .getByLabel('Description', { exact: true })
      .fill('The showroom at night');
    await expect(add).not.toHaveAttribute('aria-disabled', 'true');
    await add.click();

    // Both are in the grid, under the names and slugs that were typed, one
    // toast says how many were added, and the pane of the first one opened.
    await expect(mainWindow.getByText('2 Assets added')).toBeVisible();
    await expect(assetCard(mainWindow, 'company-logo.png')).toBeVisible();
    await expect(assetCard(mainWindow, 'Showroom at dusk.jpg')).toBeVisible();
    await expect(
      assetPane(mainWindow).getByRole('button', {
        name: 'More for company-logo.png',
      })
    ).toBeVisible();
    await expect(
      assetPane(mainWindow).getByLabel('Slug', { exact: true })
    ).toHaveValue('company-logo');

    const added = await listAssetsViaIpc(mainWindow, {
      projectId: project.id,
    });
    expect(
      added.list.map((asset) => `${asset.name}/${asset.slug}`).toSorted()
    ).toEqual(['Showroom at dusk/showroom-night', 'company-logo/company-logo']);
  });

  test('keeps a row whose slug another Asset holds and adds the rest', async ({
    mainWindow,
    electronApp,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    // The slug the second row will suggest is already taken, so that row is
    // the one Core refuses.
    await createAssetViaIpc(mainWindow, {
      projectId: project.id,
      filePath: makeTempFile(testInfo, 'taken.png', pngBytes),
      name: 'showroom',
    });
    await stubFileDialog(electronApp, {
      open: [
        makeTempFile(testInfo, 'company-logo.png', pngBytes),
        makeTempFile(testInfo, 'showroom.png', pngBytes),
        makeTempFile(testInfo, 'price-list.png', pngBytes),
      ],
    });

    await navigateToAssets(mainWindow, project.id);
    await mainWindow.getByRole('button', { name: 'Add Asset' }).click();

    const pane = assetPane(mainWindow);
    const descriptions = ['The company logo', 'The showroom', 'The price list'];
    for (const [at, fileName] of [
      'company-logo.png',
      'showroom.png',
      'price-list.png',
    ].entries()) {
      await pane
        .getByRole('group', { name: fileName })
        .getByLabel('Description', { exact: true })
        .fill(descriptions[at] ?? '');
    }

    await pane.getByRole('button', { name: 'Add 3 Assets' }).click();

    // The two rows Core took are Assets now and have left the list, and the
    // toast says how many were added rather than how many were tried.
    await expect(mainWindow.getByText('2 Assets added')).toBeVisible();
    await expect(assetCard(mainWindow, 'company-logo.png')).toBeVisible();
    await expect(assetCard(mainWindow, 'price-list.png')).toBeVisible();

    // The refused row stays, with what was typed into it and the refusal below
    // its own Slug, and that Slug has the focus.
    const left = assetPane(mainWindow).locator('[data-slot="asset-row"]');
    await expect(left).toHaveCount(1);
    const refused = assetPane(mainWindow).getByRole('group', {
      name: 'showroom.png',
    });
    await expect(
      refused.getByLabel('Description', { exact: true })
    ).toHaveValue('The showroom');
    await expect(
      refused.getByText(
        'Another Asset in this Project already uses this slug. Choose another one.'
      )
    ).toBeVisible();
    await expect(refused.getByLabel('Slug', { exact: true })).toBeFocused();

    // Nothing was stored for it, and the button now reads for the one row that
    // is left.
    const stored = await listAssetsViaIpc(mainWindow, {
      projectId: project.id,
    });
    expect(stored.total).toBe(3);
    const add = assetPane(mainWindow).getByRole('button', {
      name: 'Add 1 Asset',
    });
    await expect(add).toBeVisible();

    // Another slug gets it added, and the pane of the new Asset opens. The
    // toast of the first add is waited out first, since it sits in the corner
    // the pane's own button stands in and would take the click. The pointer is
    // moved off it, because Sonner holds a toast as long as it is hovered and
    // the pointer is left where the button was pressed.
    await refused.getByLabel('Slug', { exact: true }).fill('showroom-two');
    await mainWindow.mouse.move(0, 0);
    await expect(mainWindow.getByText('2 Assets added')).toBeHidden({
      timeout: 15000,
    });
    await add.click();
    await expect(mainWindow.getByText('1 Asset added')).toBeVisible();
    await expect(
      assetPane(mainWindow).getByRole('button', {
        name: 'More for showroom.png',
      })
    ).toBeVisible();
  });

  test('adds several Assets inside the Asset picker, where they can be chosen', async ({
    mainWindow,
    electronApp,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        textFieldDefinition(),
        assetFieldDefinition({ slug: 'cover', label: { en: 'Cover' }, max: 1 }),
      ],
    });
    await stubFileDialog(electronApp, {
      open: [
        makeTempFile(testInfo, 'company-logo.png', pngBytes),
        makeTempFile(testInfo, 'price-list.png', pngBytes),
      ],
    });

    await navigateToEntryCreate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    await mainWindow.getByRole('button', { name: /^Choose Cover/ }).click();
    const picker = mainWindow.getByRole('dialog', { name: 'Choose Cover' });
    await expect(picker).toBeVisible();
    await expect(
      picker.getByText('No Assets yet. Add one on the Assets screen first.')
    ).toBeVisible();

    // The picker has no pane of its own, so Add Asset asks for the same rows
    // in a dialog instead.
    await picker.getByRole('button', { name: 'Add Asset' }).click();
    const addDialog = mainWindow.getByRole('dialog', { name: 'Add Asset' });
    await expect(addDialog).toBeVisible();
    const logo = addDialog.getByRole('group', { name: 'company-logo.png' });
    const list = addDialog.getByRole('group', { name: 'price-list.png' });
    await expect(logo.getByLabel('Name', { exact: true })).toHaveValue(
      'company-logo'
    );
    await expect(list.getByLabel('Slug', { exact: true })).toHaveValue(
      'price-list'
    );
    // The dialog has the room ci asks for, so Name and Slug share a line
    // there, each with at least the 160 px that rule names, and the two
    // controls sit on one line however many lines the rules above them take.
    const line = await mainWindow.evaluate(() => {
      const fieldOf = (
        label: string
      ): {
        top: number;
        width: number;
        rules: string;
        rulesLines: number;
        control: number;
      } => {
        const found = Array.from(
          document.querySelectorAll(
            '[role="dialog"] label[data-slot="field-label"]'
          )
        ).find((candidate) => (candidate.textContent ?? '').trim() === label);
        const field = found?.closest('[data-slot="field"]') ?? null;
        const control = field?.querySelector('input') ?? null;
        const rules = field?.querySelector('[data-slot="field-rules"]') ?? null;
        if (field === null || control === null || rules === null) {
          throw new Error(`No field with rules and a control is "${label}"`);
        }
        const box = field.getBoundingClientRect();
        return {
          top: box.top,
          width: box.width,
          rules: (rules.textContent ?? '').trim(),
          // How many lines the rules take, by the boxes their own text draws.
          // The span itself is stretched by the row it stands in, so its box
          // says nothing about the text inside it.
          rulesLines: (() => {
            const text = document.createRange();
            text.selectNodeContents(rules);
            return text.getClientRects().length;
          })(),
          control: control.getBoundingClientRect().top,
        };
      };

      return { name: fieldOf('Name'), slug: fieldOf('Slug') };
    });
    expect(Math.round(line.slug.top)).toBe(Math.round(line.name.top));
    expect(line.name.width).toBeGreaterThanOrEqual(160);
    expect(line.slug.width).toBeGreaterThanOrEqual(160);
    // The Slug's rules are the longer pair, and they do wrap at this width,
    // which is what the controls would step down by without the shared rows.
    expect(line.slug.rulesLines).toBeGreaterThan(line.name.rulesLines);
    expect(Math.round(line.slug.control)).toBe(Math.round(line.name.control));
    // And the slug says what Core asks of it, which no form writes out itself.
    expect(line.slug.rules).toBe('Required, up to 128 characters, unique');

    await logo.getByLabel('Description', { exact: true }).fill('The logo');
    await list.getByLabel('Description', { exact: true }).fill('The prices');
    await addDialog.getByRole('button', { name: 'Add 2 Assets' }).click();

    // The dialog closes with none of them chosen, and both stand in the
    // picker's grid, drawn as the same card the Assets screen draws.
    await expect(addDialog).toBeHidden();
    await expect(mainWindow.getByText('2 Assets added')).toBeVisible();
    await expect(assetGrid(mainWindow)).toHaveCount(2);
    await expect(
      picker.getByRole('radio', { name: /^company-logo\.png PNG, / })
    ).toBeVisible();
    await expect(picker.getByRole('radio', { checked: true })).toHaveCount(0);

    // And one of them is chosen from there.
    await picker.getByRole('radio', { name: /^company-logo\.png/ }).check();
    await picker.getByRole('button', { name: 'Choose' }).click();
    await expect(picker).toBeHidden();
    await expect(
      mainWindow.getByText('company-logo', { exact: true })
    ).toBeVisible();
  });

  test('keeps a refused row in the picker’s dialog, with the focus on its Slug', async ({
    mainWindow,
    electronApp,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        textFieldDefinition(),
        assetFieldDefinition({ slug: 'cover', label: { en: 'Cover' }, max: 1 }),
      ],
    });
    // Both slugs the rows will ask for are taken, so nothing is added at all,
    // which is the press that leaves no row to take the place of a row that
    // went. In the dialog rather than in the pane.
    for (const name of ['company-logo', 'price-list']) {
      await createAssetViaIpc(mainWindow, {
        projectId: project.id,
        filePath: makeTempFile(testInfo, `${name}-taken.png`, pngBytes),
        name: name,
      });
    }
    await stubFileDialog(electronApp, {
      open: [
        makeTempFile(testInfo, 'company-logo.png', pngBytes),
        makeTempFile(testInfo, 'price-list.png', pngBytes),
      ],
    });

    await navigateToEntryCreate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    await mainWindow.getByRole('button', { name: /^Choose Cover/ }).click();
    const picker = mainWindow.getByRole('dialog', { name: 'Choose Cover' });
    await picker.getByRole('button', { name: 'Add Asset' }).click();
    const addDialog = mainWindow.getByRole('dialog', { name: 'Add Asset' });
    const logo = addDialog.getByRole('group', { name: 'company-logo.png' });
    const list = addDialog.getByRole('group', { name: 'price-list.png' });
    await logo.getByLabel('Description', { exact: true }).fill('The logo');
    await list.getByLabel('Description', { exact: true }).fill('The prices');
    await addDialog.getByRole('button', { name: 'Add 2 Assets' }).click();

    // The dialog stays open with both rows Core refused, each keeping what was
    // typed and saying it below its own Slug, how many were not added stands
    // once above the button, and the first of those Slugs has the focus, as it
    // does in the pane. Nothing was added, so no message says anything was.
    await expect(addDialog).toBeVisible();
    await expect(addDialog.locator('[data-slot="asset-row"]')).toHaveCount(2);
    for (const row of [logo, list]) {
      await expect(
        row.getByText(
          'Another Asset in this Project already uses this slug. Choose another one.'
        )
      ).toBeVisible();
    }
    await expect(
      addDialog.getByText(
        '2 files were not added. Each says why below its name.'
      )
    ).toBeVisible();
    await expect(mainWindow.getByText('Assets added')).toBeHidden();
    await expect(list.getByLabel('Description', { exact: true })).toHaveValue(
      'The prices'
    );
    await expect(logo.getByLabel('Slug', { exact: true })).toBeFocused();

    // Another slug each adds them too, and the dialog closes with none of them
    // chosen.
    await logo.getByLabel('Slug', { exact: true }).fill('company-logo-two');
    await list.getByLabel('Slug', { exact: true }).fill('price-list-two');
    await addDialog.getByRole('button', { name: 'Add 2 Assets' }).click();
    await expect(addDialog).toBeHidden();
    await expect(mainWindow.getByText('2 Assets added')).toBeVisible();
    await expect(assetGrid(mainWindow)).toHaveCount(4);
    await expect(picker.getByRole('radio', { checked: true })).toHaveCount(0);
  });

  test('blocks Save with its reason, and asks before a change is lost', async ({
    mainWindow,
    electronApp,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    await createAssetViaIpc(mainWindow, {
      projectId: project.id,
      filePath: makeTempFile(testInfo, 'showroom.png', pngBytes),
      name: 'showroom',
    });
    await createAssetViaIpc(mainWindow, {
      projectId: project.id,
      filePath: makeTempFile(testInfo, 'price-list.png', pngBytes),
      name: 'price-list',
    });

    await navigateToAssets(mainWindow, project.id);
    await openAsset(mainWindow, 'showroom.png');

    const pane = assetPane(mainWindow);
    const save = pane.getByRole('button', { name: 'Save showroom.png' });
    const name = pane.getByLabel('Name', { exact: true });
    const slug = pane.getByLabel('Slug', { exact: true });
    const description = pane.getByLabel('Description', { exact: true });

    // Nothing may reach Core, however the submit is raised. The channel in
    // front of it is the seam this records.
    await stubCoreRecord(electronApp, 'core:assets:update');

    // Core requires all three, so any one of them empty is a reason, and each
    // blocks Save the same way. One step per field, so a field that stops
    // blocking says which one it was.
    for (const [label, field] of [
      ['Description', description],
      ['Slug', slug],
      ['Name', name],
    ] as const) {
      await test.step(`an empty ${label} blocks Save`, async () => {
        const filled = await field.inputValue();
        await field.fill('');
        await expect(save).toHaveAttribute('aria-disabled', 'true');
        await expect(pane.getByText('1 field is still empty')).toBeVisible();

        // A click, which the control still takes, since it is not
        // `disabled`, and Enter in a field, which raises a submit of the form
        // itself.
        await save.click({ force: true });
        await field.press('Enter');
        expect(await recordedCoreCalls(electronApp)).toEqual([]);

        // Put back for the next one, so exactly one field is empty each time.
        await field.fill(filled);
        await expect(pane.getByText('1 field is still empty')).toBeHidden();
      });
    }

    // The question before changes are lost is about what is still typed, so
    // the Description is left empty for it.
    await description.fill('');
    await expect(save).toHaveAttribute('aria-disabled', 'true');

    // Choosing another card with the change still unsaved asks first, and Keep
    // editing leaves the pane as it was.
    await assetCard(mainWindow, 'price-list.png').click();
    await expect(
      mainWindow.getByText('Discard your changes to showroom.png?')
    ).toBeVisible();
    await mainWindow.getByRole('button', { name: 'Keep editing' }).click();
    await expect(description).toHaveValue('');

    // Closing the pane asks the same question, and Discard lets it go.
    await pane.getByRole('link', { name: 'Close showroom.png' }).click();
    await expect(
      mainWindow.getByText('Discard your changes to showroom.png?')
    ).toBeVisible();
    await mainWindow.getByRole('button', { name: 'Discard' }).click();
    await expect(assetPane(mainWindow)).toBeHidden();

    // And so does leaving the page altogether.
    await openAsset(mainWindow, 'showroom.png');
    await assetPane(mainWindow)
      .getByLabel('Name', { exact: true })
      .fill('showroom-evening');
    await mainWindow
      .locator('[data-slot="sidebar"]')
      .getByRole('link', { name: /^Dashboard/ })
      .click();
    await expect(
      mainWindow.getByText('Discard your changes to showroom.png?')
    ).toBeVisible();
    await mainWindow.getByRole('button', { name: 'Discard' }).click();
    await expect(mainWindow).toHaveURL(
      (url) => url.hash === `#/projects/${project.id}/dashboard`
    );
  });

  test('deletes an Asset from its More menu and leaves the focus in the grid', async ({
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    for (const name of ['a-first', 'b-second', 'c-third']) {
      await createAssetViaIpc(mainWindow, {
        projectId: project.id,
        filePath: makeTempFile(testInfo, `${name}.png`, pngBytes),
        name: name,
      });
    }

    await navigateToAssets(mainWindow, project.id);
    // Core answers the Assets in no particular order, so where a card stands
    // is read rather than assumed.
    const [, middle = '', after = ''] = await assetGridOrder(mainWindow, 3);
    await openAsset(mainWindow, middle);
    await deleteOpenAsset(mainWindow, middle);

    // The Asset is gone with its pane, and the grid keeps the focus: the card
    // that took the deleted one's place has it. Asserted on that card rather
    // than on whatever has the focus, since the document body answers for a
    // focus that landed nowhere and carries every card's name.
    await expect(assetCard(mainWindow, middle)).toBeHidden();
    await expect(assetPane(mainWindow)).toBeHidden();
    await expect(assetGrid(mainWindow)).toHaveCount(2);
    await expect(assetCard(mainWindow, after)).toBeFocused();

    // Deleting the last one leaves no grid, so Add Asset takes the focus.
    for (const fileName of await assetGridOrder(mainWindow, 2)) {
      await openAsset(mainWindow, fileName);
      await deleteOpenAsset(mainWindow, fileName);
    }
    await expect(mainWindow.getByText('No Assets yet')).toBeVisible();
    await expect(
      mainWindow.getByRole('button', { name: 'Add Asset' })
    ).toBeFocused();
  });

  test('says at a deleted Asset’s address that it no longer exists', async ({
    mainWindow,
    electronApp,
  }, testInfo) => {
    // Slow on purpose: a read of something that is gone is retried before it
    // gives up, see `READ_GIVES_UP`.
    test.slow();
    // Back after a delete reaches the address of something that is gone, which
    // says so rather than showing the Asset as if it still existed.
    await recordLogsViaIpc(electronApp);
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    await createAssetViaIpc(mainWindow, {
      projectId: project.id,
      name: 'showroom',
      filePath: makeTempFile(testInfo, 'showroom.png', pngBytes),
    });
    // A second Asset, so the grid beside the pane still holds a card.
    await createAssetViaIpc(mainWindow, {
      projectId: project.id,
      name: 'evening',
      filePath: makeTempFile(testInfo, 'evening.jpg', jpegBytes),
    });

    await navigateToAssets(mainWindow, project.id);
    await openAsset(mainWindow, 'showroom.png');
    await deleteOpenAsset(mainWindow, 'showroom.png');
    await expect(assetCard(mainWindow, 'showroom.png')).toHaveCount(0);

    await goBack(mainWindow);

    await expect(
      mainWindow.getByText('This Asset no longer exists.')
    ).toBeVisible({ timeout: READ_GIVES_UP });
    const back = mainWindow.getByRole('link', { name: 'Back to Assets' });
    await expect(back).toBeVisible();
    // The way out is not the page somebody is on, even though the list it
    // leads to is an ancestor of this address.
    await expect(back).not.toHaveAttribute('aria-current', 'page');

    // The grid beside it stays, and nothing offers a retry that cannot work.
    await expect(assetCard(mainWindow, 'evening.jpg')).toBeVisible();
    await expect(
      mainWindow.getByRole('button', { name: 'Try again' })
    ).toHaveCount(0);
    await expect(errorScreenTitle(mainWindow)).toBeHidden();

    // An address that is gone is no failure of the app, so nothing is written
    // down for it.
    const records = await recordedLogs(electronApp);
    expect(
      records.filter((record) => record.message.includes('Uncaught pane error'))
    ).toEqual([]);
    expect(
      records.filter((record) =>
        record.message.includes('Uncaught route error')
      )
    ).toEqual([]);

    await back.click();
    await expect(mainWindow).toHaveURL(/#\/projects\/[^/]+\/assets$/);
  });

  test('keeps an Asset an Entry still uses, and says why it cannot go', async ({
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);

    // Core blocks the delete with a Conflict listing the referring Entry.
    const asset = await createAssetViaIpc(mainWindow, {
      projectId: project.id,
      filePath: makeTempFile(testInfo, 'showroom.png', pngBytes),
      name: 'showroom',
    });
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [textFieldDefinition(), assetFieldDefinition()],
    });
    await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({ en: 'Uses the showroom' }),
        logo: assetReferenceValue(asset.id),
      },
    });

    await navigateToAssets(mainWindow, project.id);
    await openAsset(mainWindow, 'showroom.png');
    await deleteOpenAsset(mainWindow, 'showroom.png');

    // The refusal is answered in place, in the dialog that takes the confirm's
    // place rather than on the error screen.
    await expect(
      mainWindow.getByText('Could not delete this Asset')
    ).toBeVisible();
    await expect(
      mainWindow.getByText('used by one or more Entries')
    ).toBeVisible();
    await dismissDialog(mainWindow);

    // Nothing was deleted, so the Asset and its pane are still there.
    await expect(assetCard(mainWindow, 'showroom.png')).toBeVisible();
    await expect(
      assetPane(mainWindow).getByRole('button', {
        name: 'More for showroom.png',
      })
    ).toBeVisible();
  });

  test('routes an unexpected delete failure to the root error boundary', async ({
    mainWindow,
    electronApp,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    await createAssetViaIpc(mainWindow, {
      projectId: project.id,
      filePath: makeTempFile(testInfo, 'showroom.png', pngBytes),
      name: 'showroom',
    });

    await navigateToAssets(mainWindow, project.id);
    await openAsset(mainWindow, 'showroom.png');

    // The delete handles only a referenced-Asset Conflict in place, so every
    // other failure must reach the root error boundary. Guards the
    // throwOnError predicate against a regression to a blanket
    // throwOnError: false.
    await stubCoreReject(electronApp, 'core:assets:delete');
    await deleteOpenAsset(mainWindow, 'showroom.png');

    await expect(errorScreenTitle(mainWindow)).toBeVisible();
    await expect(
      mainWindow.getByText('Could not delete this Asset')
    ).toBeHidden();
  });

  test('offers the Asset’s own name and type to the save dialog, and writes the copy', async ({
    mainWindow,
    electronApp,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    await createAssetViaIpc(mainWindow, {
      projectId: project.id,
      filePath: makeTempFile(testInfo, 'showroom.png', pngBytes),
      name: 'showroom',
    });
    const target = testInfo.outputPath('a-copy.png');
    await stubFileDialog(electronApp, { save: target });

    await navigateToAssets(mainWindow, project.id);
    await openAsset(mainWindow, 'showroom.png');
    await assetPane(mainWindow)
      .getByRole('button', { name: 'Save a copy of showroom.png' })
      .click();

    // The file went to the path the person picked, through Core's own save.
    await expect
      .poll(() => (existsSync(target) ? statSync(target).size : 0))
      .toBeGreaterThan(0);

    // No test can drive a native panel, so what the app asked it for is what
    // is asserted here. The panel itself is the hand check in
    // contributing/testing.md.
    const options = await lastSaveDialogOptions(electronApp);
    expect(options).not.toBeNull();
    expect(options?.title).toBe('Save a copy of showroom.png');
    expect(options?.buttonLabel).toBe('Save a copy');
    // The name whole and once, so no platform offers `showroom` or
    // `showroom.png.png`.
    expect(options?.defaultPath).toBe('showroom.png');
    // One filter, on the Asset's own type, which keeps a PNG from being saved
    // as something else and leaves macOS without its format chooser.
    expect(options?.filters).toEqual([
      { name: 'PNG file', extensions: ['png'] },
    ]);
    // None of Electron's properties touches the name field, so the dialog sets
    // none.
    expect(options?.properties).toBeUndefined();
  });

  test('holds the pane while its own save runs', async ({
    mainWindow,
    electronApp,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    await createAssetViaIpc(mainWindow, {
      projectId: project.id,
      filePath: makeTempFile(testInfo, 'showroom.png', pngBytes),
      name: 'showroom',
    });

    await navigateToAssets(mainWindow, project.id);
    await openAsset(mainWindow, 'showroom.png');

    const pane = assetPane(mainWindow);
    await pane
      .getByLabel('Description', { exact: true })
      .fill('An edited description');
    const save = pane.getByRole('button', { name: 'Save showroom.png' });
    await expect(save).not.toHaveAttribute('aria-disabled', 'true');

    // Make the save never resolve, so what the pane does while it runs is
    // stable to assert.
    await stubCoreHang(electronApp, 'core:assets:update');
    await save.click();

    // Save says it is busy, and the fields take no edit that the state the
    // save brings back would drop.
    await expect(save).toHaveAttribute('aria-disabled', 'true');
    await expect(
      pane.getByLabel('Description', { exact: true })
    ).toHaveAttribute('readonly', '');
  });

  test('renders an Asset’s preview over the custom file protocol', async ({
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    await createAssetViaIpc(mainWindow, {
      projectId: project.id,
      filePath: makeTempFile(testInfo, 'showroom.png', pngBytes),
      name: 'showroom',
    });

    await navigateToAssets(mainWindow, project.id);

    // The card's preview actually loaded its bytes over the
    // elek-io-local-file:// protocol under the packaged CSP: a failed
    // protocol or CSP load leaves naturalWidth at 0.
    const cardPreview = mainWindow.locator('[data-slot="asset-card"] img');
    await expect
      .poll(async () => cardPreview.evaluate((image) => image.naturalWidth))
      .toBeGreaterThan(0);

    // And so does the bigger one the pane draws.
    await openAsset(mainWindow, 'showroom.png');
    const panePreview = assetPane(mainWindow).locator('img');
    await expect
      .poll(async () => panePreview.evaluate((image) => image.naturalWidth))
      .toBeGreaterThan(0);
  });

  test('fits the smallest window the app supports, with a pane open', async ({
    mainWindow,
    electronApp,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    for (const name of ['a-first', 'b-second', 'c-third', 'd-fourth']) {
      await createAssetViaIpc(mainWindow, {
        projectId: project.id,
        filePath: makeTempFile(testInfo, `${name}.png`, pngBytes),
        name: name,
      });
    }
    // The longest name ci measured this screen with, which is the one that has
    // to be cut rather than widen a column.
    await createAssetViaIpc(mainWindow, {
      projectId: project.id,
      filePath: makeTempFile(testInfo, 'test-drive-weekend.png', pngBytes),
      name: 'test-drive-weekend-at-the-showroom',
    });

    await navigateToAssets(mainWindow, project.id);
    await resizeWindow(electronApp, mainWindow, MINIMUM_WINDOW_SIZE);
    await openAsset(mainWindow, 'test-drive-weekend-at-the-showroom.png');

    for (const theme of ['light', 'dark'] as const) {
      // Setting the theme reloads the renderer, so the screen is waited for
      // again before anything on it is measured.
      await setTheme(mainWindow, theme);
      await expect(assetPane(mainWindow)).toBeVisible();
      await expect(assetGrid(mainWindow).first()).toBeVisible();

      // The pane is taller than the window at this height, so its body
      // scrolls, which is how ci keeps a pane's contents reachable. Save is
      // scrolled to rather than expected on screen, and what is asserted is
      // that it stands inside the pane once it is.
      const save = assetPane(mainWindow).locator('[type="submit"]');
      await save.scrollIntoViewIfNeeded();

      const measured = await mainWindow.evaluate(() => {
        const panel = document.querySelector('[data-slot="panel"]');
        const pane = document.querySelector('[data-slot="asset-pane"]');
        const cards = Array.from(
          document.querySelectorAll('[data-slot="asset-card"]')
        );
        const names = cards.map((card) => card.querySelector('.truncate'));
        const saveButton = document.querySelector(
          '[data-slot="asset-pane"] [type="submit"]'
        );
        const paneBody = document.querySelector(
          '[data-slot="asset-pane"] [data-slot="scroll-area-viewport"]'
        );
        if (panel === null || pane === null || saveButton === null) {
          throw new Error('The screen draws no panel, pane or Save');
        }

        const longest =
          names.find(
            (name) => name !== null && name.scrollWidth > name.clientWidth
          ) ?? null;

        return {
          panel: panel.getBoundingClientRect(),
          pane: pane.getBoundingClientRect(),
          paneScrolls:
            paneBody !== null && paneBody.scrollHeight > paneBody.clientHeight,
          columns: cards
            .slice(0, 4)
            .map((card) => Math.round(card.getBoundingClientRect().width)),
          save: saveButton.getBoundingClientRect(),
          cutName:
            longest === null
              ? null
              : getComputedStyle(longest).getPropertyValue('text-overflow'),
        };
      });

      // The pane keeps ci's 296 px and the grid takes what is left, so neither
      // runs past the panel.
      expect(Math.round(measured.pane.width)).toBe(296);
      expect(Math.round(measured.pane.right)).toBeLessThanOrEqual(
        Math.round(measured.panel.right)
      );
      expect(new Set(measured.columns).size).toBe(1);

      // Save stands inside the pane rather than past one of its edges.
      expect(Math.round(measured.save.right)).toBeLessThanOrEqual(
        Math.round(measured.pane.right)
      );
      expect(Math.round(measured.save.left)).toBeGreaterThanOrEqual(
        Math.round(measured.pane.left)
      );
      expect(Math.round(measured.save.bottom)).toBeLessThanOrEqual(
        Math.round(measured.pane.bottom)
      );
      expect(Math.round(measured.save.top)).toBeGreaterThanOrEqual(
        Math.round(measured.pane.top)
      );

      // A name too long for its column is cut with an ellipsis rather than
      // widening the card.
      expect(measured.cutName).toBe('ellipsis');

      // And the pane's own body is what scrolls, rather than the pane growing
      // past the panel.
      expect(measured.paneScrolls).toBe(true);
    }
  });

  test('answers the row whose file left the disk, wherever it stands among the rows', async ({
    mainWindow,
    electronApp,
  }, testInfo) => {
    // Two passes over three rows each, which does not fit one default timeout.
    test.slow();
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    // The slug the third row asks for is taken, so a refusal the row words
    // stands beside one it has no words for.
    await createAssetViaIpc(mainWindow, {
      projectId: project.id,
      filePath: makeTempFile(testInfo, 'taken.png', pngBytes),
      name: 'price-list',
    });

    for (const at of ['middle', 'last'] as const) {
      const logo = makeTempFile(testInfo, `logo-${at}.png`, pngBytes);
      const gone = makeTempFile(testInfo, `gone-${at}.png`, pngBytes);
      const list = makeTempFile(testInfo, `price-list-${at}.png`, pngBytes);
      // Where the file that is gone stands is what used to decide whether its
      // failure was swallowed or took the whole pane, since one mutation runs
      // every row and its error state is the last call's. So it is driven in
      // the middle of the rows and as the last of them.
      const picked = at === 'middle' ? [logo, gone, list] : [logo, list, gone];
      await stubFileDialog(electronApp, { open: picked });

      await navigateToAssets(mainWindow, project.id);
      await mainWindow.getByRole('button', { name: 'Add Asset' }).click();
      const pane = assetPane(mainWindow);
      await expect(pane.locator('[data-slot="asset-row"]')).toHaveCount(3);

      for (const path of picked) {
        const fileName = path.split(/[/\\]/).pop() ?? '';
        const row = pane.getByRole('group', { name: fileName });
        await row
          .getByLabel('Description', { exact: true })
          .fill(`The picture ${fileName}`);
        if (fileName.startsWith('price-list')) {
          await row.getByLabel('Slug', { exact: true }).fill('price-list');
        }
      }

      // The file leaves the disk between the pick and the add, which is what a
      // download folder emptied in another window leaves behind.
      rmSync(gone);
      await pane.getByRole('button', { name: 'Add 3 Assets' }).click();

      // The one row Core took is an Asset and has left the list.
      await expect(mainWindow.getByText('1 Asset added')).toBeVisible();
      await expect(assetCard(mainWindow, `logo-${at}.png`)).toBeVisible();
      const left = assetPane(mainWindow);
      await expect(left.locator('[data-slot="asset-row"]')).toHaveCount(2);

      // Each row that was not added says why below itself: the slug another
      // Asset holds below that row's own Slug, and the file that is gone below
      // its own name.
      const refusedSlug = left.getByRole('group', {
        name: `price-list-${at}.png`,
      });
      await expect(
        refusedSlug.getByText(
          'Another Asset in this Project already uses this slug. Choose another one.'
        )
      ).toBeVisible();
      const goneRow = left.getByRole('group', { name: `gone-${at}.png` });
      await expect(goneRow.locator('[data-slot="field-error"]')).toBeVisible();
      await expect(
        goneRow.getByText(
          'This file was not added. Try it again, and ask whoever set up this Project if it keeps failing.'
        )
      ).toBeVisible();

      // How many were not added stands once above the button, wherever the
      // row Desktop has no words for stood, and nothing of it took the window.
      await expect(
        left.getByText('2 files were not added. Each says why below its name.')
      ).toBeVisible();
      await expect(errorScreenTitle(mainWindow)).toBeHidden();

      // Both rows keep what was typed, so another slug and another file are
      // all it takes to add them too.
      await expect(
        goneRow.getByLabel('Description', { exact: true })
      ).toHaveValue(`The picture gone-${at}.png`);
      await expect(
        refusedSlug.getByLabel('Description', { exact: true })
      ).toHaveValue(`The picture price-list-${at}.png`);
    }
  });

  test('says how many Assets of the Project it cannot read', async ({
    mainWindow,
    electronApp,
  }, testInfo) => {
    // A second boot of the app, which does not fit one default timeout.
    test.slow();
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const older = await createAssetViaIpc(mainWindow, {
      projectId: project.id,
      filePath: makeTempFile(testInfo, 'price-list.png', pngBytes),
      name: 'price-list',
    });
    await createAssetViaIpc(mainWindow, {
      projectId: project.id,
      filePath: makeTempFile(testInfo, 'showroom.png', pngBytes),
      name: 'showroom',
    });

    // The file as an older elek.io Desktop wrote it, with the name and no slug
    // of its own, which this release's Core cannot read and does not migrate.
    const assetFile = join(
      testDataDirs(testInfo).dataDir,
      'projects',
      project.id,
      'assets',
      `${older.id}.json`
    );
    const stored = JSON.parse(readFileSync(assetFile, 'utf8')) as Record<
      string,
      unknown
    >;
    delete stored['slug'];
    writeFileSync(assetFile, JSON.stringify(stored, null, 2));

    // Core answers every Asset it has already read out of what it holds, so
    // only a new process reads that file again.
    const { app, window } = await relaunchApp(testInfo, electronApp);
    try {
      await navigateToAssets(window, project.id);

      // Core counts the file it could not read, so the head says two while the
      // grid draws one, and the screen says how many are missing from it
      // rather than leaving the two to disagree.
      await expect(
        window.getByRole('heading', { name: 'Assets 2' })
      ).toBeVisible();
      expect(await assetGridOrder(window, 1)).toEqual(['showroom.png']);
      await expect(
        window.getByText(
          "1 Asset of this Project can't be read, so it is not shown here. Ask whoever set up this Project."
        )
      ).toBeVisible();
      await expect(errorScreenTitle(window)).toBeHidden();

      // The line about the filter stays about the filter: a grid that is short
      // because a file could not be read is not a filter that matches nothing.
      await expect(
        window.getByText('No Asset matches the filter.')
      ).toBeHidden();
      await window.getByLabel('Filter Assets').fill('nothing of the sort');
      await expect(
        window.getByText('No Asset matches the filter.')
      ).toBeVisible();
    } finally {
      // The relaunched app is not covered by the fixture teardown.
      await closeApp(app);
    }
  });

  test('keeps the rows and the button in the pane at the smallest window, with nothing axe finds', async ({
    mainWindow,
    electronApp,
  }, testInfo) => {
    // Two passes over a reloaded renderer, which does not fit one default
    // timeout.
    test.slow();
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    await stubFileDialog(electronApp, {
      open: [
        makeTempFile(testInfo, 'company-logo.png', pngBytes),
        makeTempFile(testInfo, 'IMG_4031.png', pngBytes),
        makeTempFile(testInfo, 'price-list.png', pngBytes),
      ],
    });

    for (const theme of ['light', 'dark'] as const) {
      // The picked files live in the screen's own state rather than in the
      // address, and setting the theme reloads the renderer, so the grid is
      // opened first and the files are picked again in each theme.
      await navigateToAssets(mainWindow, project.id);
      await setTheme(mainWindow, theme);
      await resizeWindow(electronApp, mainWindow, MINIMUM_WINDOW_SIZE);
      await mainWindow.getByRole('button', { name: 'Add Asset' }).click();

      const pane = assetPane(mainWindow);
      await expect(pane.locator('[data-slot="asset-row"]')).toHaveCount(3);
      await expect(
        pane.getByRole('button', { name: 'Add 3 Assets' })
      ).toBeVisible();

      const measured = await mainWindow.evaluate(() => {
        const panel = document.querySelector('[data-slot="panel"]');
        const paneBox = document.querySelector('[data-slot="asset-pane"]');
        const add = document.querySelector(
          '[data-slot="asset-pane"] [type="submit"]'
        );
        const rows = document.querySelector(
          '[data-slot="asset-pane"] [data-slot="scroll-area-viewport"]'
        );
        if (
          panel === null ||
          paneBox === null ||
          add === null ||
          rows === null
        ) {
          throw new Error('The pane draws no panel, pane, button or rows');
        }

        return {
          panel: panel.getBoundingClientRect(),
          pane: paneBox.getBoundingClientRect(),
          add: add.getBoundingClientRect(),
          rowsScroll: rows.scrollHeight > rows.clientHeight,
        };
      });

      // The pane keeps ci's 296 px and stays inside the panel.
      expect(Math.round(measured.pane.width)).toBe(296);
      expect(Math.round(measured.pane.right)).toBeLessThanOrEqual(
        Math.round(measured.panel.right)
      );
      // Three rows are taller than the pane at this height, so the rows scroll
      // and the button stands inside the pane without being scrolled to.
      expect(measured.rowsScroll).toBe(true);
      expect(Math.round(measured.add.bottom)).toBeLessThanOrEqual(
        Math.round(measured.pane.bottom)
      );
      expect(Math.round(measured.add.top)).toBeGreaterThanOrEqual(
        Math.round(measured.pane.top)
      );
      await expectNoAxeViolations(mainWindow);

      // And with a refusal standing below one row's Slug, which is the state
      // a slug Core takes from nobody leaves the pane in. Every description is
      // filled first, since an empty field blocks the button on its own.
      for (const fileName of [
        'company-logo.png',
        'IMG_4031.png',
        'price-list.png',
      ]) {
        const row = pane.getByRole('group', { name: fileName });
        await row
          .getByLabel('Description', { exact: true })
          .fill(`The picture ${fileName}`);
      }
      await pane
        .getByRole('group', { name: 'company-logo.png' })
        .getByLabel('Slug', { exact: true })
        .fill('Not A Slug');
      await pane.getByRole('button', { name: 'Add 3 Assets' }).click();
      await expect(
        pane
          .getByRole('group', { name: 'company-logo.png' })
          .locator('[data-slot="field-error"]')
      ).toBeVisible();
      await expectNoAxeViolations(mainWindow);
    }
  });

  test('keeps the rows of the picker’s dialog at the smallest window, with nothing axe finds', async ({
    mainWindow,
    electronApp,
  }, testInfo) => {
    // Two passes over a reloaded renderer, which does not fit one default
    // timeout.
    test.slow();
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        textFieldDefinition(),
        assetFieldDefinition({ slug: 'cover', label: { en: 'Cover' }, max: 1 }),
      ],
    });
    await stubFileDialog(electronApp, {
      open: [
        makeTempFile(testInfo, 'company-logo.png', pngBytes),
        makeTempFile(testInfo, 'price-list.png', pngBytes),
      ],
    });

    for (const theme of ['light', 'dark'] as const) {
      await navigateToEntryCreate(mainWindow, {
        projectId: project.id,
        collectionId: collection.id,
      });
      await setTheme(mainWindow, theme);
      await resizeWindow(electronApp, mainWindow, MINIMUM_WINDOW_SIZE);
      await mainWindow.getByRole('button', { name: /^Choose Cover/ }).click();
      const picker = mainWindow.getByRole('dialog', { name: 'Choose Cover' });
      await expect(picker).toBeVisible();
      await picker.getByRole('button', { name: 'Add Asset' }).click();
      const addDialog = mainWindow.getByRole('dialog', { name: 'Add Asset' });
      await expect(addDialog.locator('[data-slot="asset-row"]')).toHaveCount(2);

      // The dialog and its button stay inside the window. Measured through
      // the dialog's own locator, since the picker it was opened from is a
      // dialog of its own and stands behind it.
      const dialogBox = await addDialog.boundingBox();
      const addBox = await addDialog
        .getByRole('button', { name: 'Add 2 Assets' })
        .boundingBox();
      const windowSize = await mainWindow.evaluate(() => ({
        width: window.innerWidth,
        height: window.innerHeight,
      }));
      if (dialogBox === null || addBox === null) {
        throw new Error('The dialog or its button is not on screen');
      }
      expect(Math.round(dialogBox.y + dialogBox.height)).toBeLessThanOrEqual(
        windowSize.height
      );
      expect(Math.round(addBox.y + addBox.height)).toBeLessThanOrEqual(
        Math.round(dialogBox.y + dialogBox.height)
      );
      await expectNoAxeViolations(mainWindow);
    }
  });
});
