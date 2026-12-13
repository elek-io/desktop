import { expect } from '@playwright/test';

import { supportedLanguageSchema } from '@elek-io/core';

import { languagesWithErrors } from '../../src/renderer/lib/formErrors.js';
import { test } from '../fixtures/electronApp.js';
import {
  assetPane,
  createAssetViaIpc,
  makeTempFile,
  openAsset,
  pngBytes,
} from '../helpers/asset.js';
import {
  addFieldDefinition,
  assetFieldDefinition,
  chooseEntryTitleField,
  createCollectionViaIpc,
  fillCollectionForm,
  navigateToCollectionCreate,
  navigateToCollectionSettings,
  textFieldDefinition,
} from '../helpers/collection.js';
import {
  createComponentViaIpc,
  fillComponentForm,
  navigateToComponent,
  navigateToComponentCreate,
} from '../helpers/component.js';
import { stubFileDialog } from '../helpers/dialog.js';
import {
  createEntryViaIpc,
  fillEntryForm,
  navigateToEntryCreate,
  navigateToEntryUpdate,
  stringValue,
} from '../helpers/entry.js';
import { errorScreenTitle } from '../helpers/error.js';
import {
  stubCoreRejectWithType,
  stubCoreRejectWithTypeOnce,
} from '../helpers/ipc.js';
import {
  createProjectViaIpc,
  navigateToAssets,
  navigateToProjectSettings,
} from '../helpers/project.js';
import { setUserViaIpc } from '../helpers/user.js';

/**
 * Which of a Project's languages hold a refused Value, which needs no window.
 *
 * It is what marks a language in the switch above an Entry's fields, so an
 * error in a language nobody is looking at is still visible. A refusal lands at
 * the path the Value is bound to, so the language is a segment of that path,
 * and the shapes it can arrive in are driven here. That a refused save marks
 * the language in the switch is what the Entry spec drives, in the app.
 */
test.describe('The languages a form holds a refusal in', () => {
  const languages = ['en', 'de'] as const;

  test('reads the language off the path a refusal landed at', () => {
    // One field of the Entry, refused in the language that is not on screen.
    expect([
      ...languagesWithErrors(
        { values: { title: { content: { de: { message: 'Too short' } } } } },
        languages
      ),
    ]).toEqual(['de']);

    // A field inside a section of a dynamic field, whose path runs through the
    // list and the Component's own slug before it ends at the language.
    expect([
      ...languagesWithErrors(
        {
          values: {
            sections: {
              content: {
                0: {
                  values: {
                    headline: { content: { de: { message: 'Too short' } } },
                  },
                },
              },
            },
          },
        },
        languages
      ),
    ]).toEqual(['de']);

    // Every language that holds one, rather than the first.
    expect([
      ...languagesWithErrors(
        {
          values: {
            title: {
              content: {
                en: { message: 'Too short' },
                de: { message: 'Too short' },
              },
            },
          },
        },
        languages
      ),
    ]).toEqual(['en', 'de']);
  });

  test('marks no language where a refusal belongs to none', () => {
    // A form with nothing wrong.
    expect([...languagesWithErrors({}, languages)]).toEqual([]);
    expect([...languagesWithErrors(undefined, languages)]).toEqual([]);

    // A refusal of the whole Value rather than of one language, which is what
    // a Value that is not a per-language record at all reports.
    expect([
      ...languagesWithErrors(
        { values: { title: { content: { message: 'Expected object' } } } },
        languages
      ),
    ]).toEqual([]);

    // A language the Project does not support, which the switch has no segment
    // for either.
    expect([
      ...languagesWithErrors(
        { values: { title: { content: { fr: { message: 'Too short' } } } } },
        languages
      ),
    ]).toEqual([]);
  });

  test('answers for every language Core supports', () => {
    // Each of them, one at a time, so a language Core adds is answered for
    // here rather than being left to the two the cases above drive.
    for (const language of supportedLanguageSchema.options) {
      expect([
        ...languagesWithErrors(
          {
            values: {
              title: { content: { [language]: { message: 'Too short' } } },
            },
          },
          supportedLanguageSchema.options
        ),
      ]).toEqual([language]);
    }
  });
});

/**
 * What a save says when Core refuses it because the Project is set to another
 * version of its content, which is driven in the app.
 *
 * Core refuses every write of a Project whose working tree sits off the branch
 * it commits to, with the cause `not_on_draft` and without writing anything
 * (see its git-and-sync doc). Nothing in elek.io Desktop puts that back, so the
 * sentence says what stopped the save and whom to ask, and it stands on the
 * form rather than below a field, since no field is wrong. The rows of Add
 * Asset are the one exception, where it stands on the row whose file was not
 * added, because one press runs one create per row and the line above the
 * button counts them.
 *
 * The refusal is injected at the channel, since nothing in the app switches a
 * Project's branch and the sentence is the same whichever write Core refused.
 * The Release's own two refusals are driven in `releases.spec.ts` and the
 * sync's in `sync.spec.ts`.
 */
const NOTHING_WAS_SAVED =
  'Nothing was saved. Something outside elek.io Desktop set this Project to another version of its content, so ask whoever set up this Project.';

/**
 * What a row of Add Asset says instead, below the file's own name.
 *
 * Those rows are one create per picked file, so the line above the button says
 * how many of them were not added and each row says why, see
 * contributing/renderer/forms.md#adding-several-assets-at-once. The reason is
 * the same one, without the half that would claim nothing was saved while the
 * rows before it were added.
 */
const PROJECT_ON_ANOTHER_VERSION =
  'Something outside elek.io Desktop set this Project to another version of its content, so ask whoever set up this Project.';

test.describe('A save refused while the Project is on another version', () => {
  test('says nothing was saved wherever a save happens, and keeps what was typed', async ({
    mainWindow,
    electronApp,
  }, testInfo) => {
    // Five screens and their saves in one app, which is what shows that each of
    // them says it the same way.
    test.slow();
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
    const component = await createComponentViaIpc(mainWindow, {
      projectId: project.id,
    });
    await createAssetViaIpc(mainWindow, {
      projectId: project.id,
      filePath: makeTempFile(testInfo, 'halle.png', pngBytes),
      name: 'Halle',
    });

    // Every write Core refuses this way, each on its own channel, so one
    // arrangement covers all five saves.
    for (const channel of [
      'core:entries:update',
      'core:collections:update',
      'core:components:update',
      'core:assets:update',
      'core:projects:update',
    ]) {
      await stubCoreRejectWithType(electronApp, channel, 'PreconditionFailed', {
        reason: 'not_on_draft',
      });
    }

    const refusal = mainWindow.getByText(NOTHING_WAS_SAVED);
    const save = mainWindow.getByRole('button', { name: 'Save', exact: true });
    const main = mainWindow.getByRole('main');

    // An Entry.
    await navigateToEntryUpdate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      entryId: entry.id,
    });
    const title = mainWindow.getByLabel('Title', { exact: true });
    await title.fill('Summer opening hours');
    await save.click();
    await expect(refusal).toBeVisible();
    // What was typed is still there to save again once the Project is back.
    await expect(title).toHaveValue('Summer opening hours');
    // The form answers it, so nothing takes over the screen and no toast says
    // it in a corner away from Save.
    await expect(errorScreenTitle(mainWindow)).toBeHidden();
    await expect(mainWindow.getByText('Could not save the Entry')).toBeHidden();
    // Core's own message names the branch it refused on, and its type names
    // itself to nobody.
    await expect(mainWindow.getByText('draft')).toBeHidden();
    await expect(
      mainWindow.getByText('PreconditionFailed', { exact: true })
    ).toBeHidden();

    // A Collection's settings.
    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    const collectionName = main.getByLabel('Collection name', { exact: true });
    await collectionName.fill('Opening hours');
    await save.click();
    await expect(refusal).toBeVisible();
    await expect(collectionName).toHaveValue('Opening hours');
    await expect(errorScreenTitle(mainWindow)).toBeHidden();

    // A Component's settings.
    await navigateToComponent(mainWindow, {
      projectId: project.id,
      componentId: component.id,
    });
    const componentName = main.getByLabel('Component name', { exact: true });
    await componentName.fill('Teaser box');
    await save.click();
    await expect(refusal).toBeVisible();
    await expect(componentName).toHaveValue('Teaser box');
    await expect(errorScreenTitle(mainWindow)).toBeHidden();

    // An Asset.
    await navigateToAssets(mainWindow, project.id);
    await openAsset(mainWindow, 'Halle.png');
    const assetName = mainWindow
      .locator('[data-slot="asset-pane"]')
      .getByLabel('Name', { exact: true });
    await assetName.fill('Halle von vorn');
    // The pane's Save names the file it saves, so a screen reader hears which
    // of the screen's two Saves it is.
    await mainWindow.getByRole('button', { name: 'Save Halle.png' }).click();
    await expect(refusal).toBeVisible();
    await expect(assetName).toHaveValue('Halle von vorn');
    await expect(errorScreenTitle(mainWindow)).toBeHidden();

    // A Project's settings.
    await navigateToProjectSettings(mainWindow, project.id);
    const projectName = main.getByLabel('Name', { exact: true });
    await projectName.fill('Autohaus Ebersfelde');
    await save.click();
    await expect(refusal).toBeVisible();
    await expect(projectName).toHaveValue('Autohaus Ebersfelde');
    await expect(errorScreenTitle(mainWindow)).toBeHidden();
  });

  test('drops the refusal on the next save, and never reports it as an error no field covers', async ({
    mainWindow,
    electronApp,
  }) => {
    // A Title of at least three characters, so the second submit below is
    // refused by the form itself rather than by Core.
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [textFieldDefinition({ min: 3 })],
    });
    const entry = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: { title: stringValue({ en: 'Spring opening hours' }) },
    });

    // Refused once, so the save after it reaches Core as usual.
    await stubCoreRejectWithTypeOnce(
      electronApp,
      'core:entries:update',
      'PreconditionFailed',
      { reason: 'not_on_draft' }
    );

    await navigateToEntryUpdate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      entryId: entry.id,
    });
    const title = mainWindow.getByLabel('Title', { exact: true });
    const save = mainWindow.getByRole('button', { name: 'Save', exact: true });
    const refusal = mainWindow.getByText(NOTHING_WAS_SAVED);

    await title.fill('Summer opening hours');
    await save.click();
    await expect(refusal).toBeVisible();

    // A Value the form itself refuses: the field says so, and the refusal of
    // the whole save is gone, since the next submit starts from what the form
    // reports now. It is no error without a field either, so the sentence for
    // one does not appear.
    await title.fill('Ab');
    await save.click();
    await expect(
      mainWindow.getByText('Use at least 3 characters.')
    ).toBeVisible();
    await expect(refusal).toBeHidden();
    await expect(
      mainWindow.getByText('none of its fields says why')
    ).toBeHidden();

    // And a save the Project takes goes through from the same form.
    await title.fill('Summer opening hours');
    await save.click();
    await expect(mainWindow.getByText('Entry saved')).toBeVisible();
    await expect(refusal).toBeHidden();
  });

  test('sends a save refused for anything else to the error screen', async ({
    mainWindow,
    electronApp,
  }) => {
    // The type stands for more than this one cause, and the rest are no
    // editor's to act on in the form, so each has to reach the root error
    // boundary rather than being worded as the one cause this map answers.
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
    await mainWindow.getByLabel('Title', { exact: true }).fill('Summer');

    await stubCoreRejectWithType(
      electronApp,
      'core:entries:update',
      'PreconditionFailed',
      { reason: 'read_only_mode' }
    );
    await mainWindow.getByRole('button', { name: 'Save', exact: true }).click();

    await expect(errorScreenTitle(mainWindow)).toBeVisible();
    await expect(mainWindow.getByText(NOTHING_WAS_SAVED)).toBeHidden();
  });

  test('stands where the editor pressed Save on a form taller than its pane', async ({
    mainWindow,
    electronApp,
  }) => {
    // The line stands beside the Save that was pressed, which is what says the
    // editor was told: `toBeVisible` passes for a line scrolled out of the
    // pane, `toBeInViewport` does not.
    test.slow();
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const slugs = Array.from(
      { length: 20 },
      (_value, index) => `field-${index + 1}`
    );
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        textFieldDefinition(),
        ...slugs.map((slug, index) =>
          textFieldDefinition({
            slug,
            label: { en: `Field ${index + 1}` },
            isRequired: false,
          })
        ),
      ],
    });
    const entry = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({ en: 'Spring opening hours' }),
        ...Object.fromEntries(
          slugs.map((slug) => [slug, stringValue({ en: 'Something' })])
        ),
      },
    });
    await stubCoreRejectWithType(
      electronApp,
      'core:entries:update',
      'PreconditionFailed',
      { reason: 'not_on_draft' }
    );

    await navigateToEntryUpdate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      entryId: entry.id,
    });

    // The editor works at the end of a long Entry and presses the Save that
    // stands in the pane's head, which is where it is on every screen.
    const last = mainWindow.getByLabel(`Field ${slugs.length}`, {
      exact: true,
    });
    await last.scrollIntoViewIfNeeded();
    await last.fill('Something else');
    const save = mainWindow.getByRole('button', { name: 'Save', exact: true });
    await expect(save).toBeInViewport();
    await save.click();

    const refusal = mainWindow.getByText(NOTHING_WAS_SAVED);
    await expect(refusal).toBeVisible();
    await expect(refusal).toBeInViewport();
  });

  test('says it on an Entry create, and keeps what was typed', async ({
    mainWindow,
    electronApp,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
    });
    await stubCoreRejectWithType(
      electronApp,
      'core:entries:create',
      'PreconditionFailed',
      { reason: 'not_on_draft' }
    );

    await navigateToEntryCreate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    await fillEntryForm(mainWindow, { Title: 'Spring opening hours' });
    await mainWindow.getByRole('button', { name: 'Create Article' }).click();

    await expect(mainWindow.getByText(NOTHING_WAS_SAVED)).toBeVisible();
    await expect(mainWindow.getByLabel('Title', { exact: true })).toHaveValue(
      'Spring opening hours'
    );
    await expect(errorScreenTitle(mainWindow)).toBeHidden();
  });

  test("says it on a Collection's create, and keeps what was typed", async ({
    mainWindow,
    electronApp,
  }) => {
    test.slow();
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    await stubCoreRejectWithType(
      electronApp,
      'core:collections:create',
      'PreconditionFailed',
      { reason: 'not_on_draft' }
    );

    await navigateToCollectionCreate(mainWindow, project.id);
    await fillCollectionForm(mainWindow, {
      namePlural: 'Opening hours',
      nameSingular: 'Opening hour',
      description: 'When the halls are open',
      slugPlural: 'opening-hours',
      slugSingular: 'opening-hour',
    });
    await addFieldDefinition(mainWindow, {
      label: 'Title',
      description: 'The title of the Entry',
    });
    await chooseEntryTitleField(mainWindow, 'Title');
    const main = mainWindow.getByRole('main');
    await main.getByRole('button', { name: 'Create Collection' }).click();

    await expect(mainWindow.getByText(NOTHING_WAS_SAVED)).toBeVisible();
    await expect(
      main.getByLabel('Collection name', { exact: true })
    ).toHaveValue('Opening hours');
    await expect(errorScreenTitle(mainWindow)).toBeHidden();
  });

  test("says it on a Component's create, and keeps what was typed", async ({
    mainWindow,
    electronApp,
  }) => {
    test.slow();
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    await stubCoreRejectWithType(
      electronApp,
      'core:components:create',
      'PreconditionFailed',
      { reason: 'not_on_draft' }
    );

    await navigateToComponentCreate(mainWindow, project.id);
    await fillComponentForm(mainWindow, { name: 'Teaser', slug: 'teaser' });
    await addFieldDefinition(mainWindow, {
      label: 'Headline',
      description: 'The headline of the teaser',
    });
    const main = mainWindow.getByRole('main');
    await main.getByRole('button', { name: 'Create Component' }).click();

    await expect(mainWindow.getByText(NOTHING_WAS_SAVED)).toBeVisible();
    await expect(
      main.getByLabel('Component name', { exact: true })
    ).toHaveValue('Teaser');
    await expect(errorScreenTitle(mainWindow)).toBeHidden();
  });

  test('says it in the pane that adds Assets, which stays open', async ({
    mainWindow,
    electronApp,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    await stubFileDialog(electronApp, {
      open: [makeTempFile(testInfo, 'halle.png', pngBytes)],
    });
    await stubCoreRejectWithType(
      electronApp,
      'core:assets:create',
      'PreconditionFailed',
      { reason: 'not_on_draft' }
    );

    await navigateToAssets(mainWindow, project.id);
    await mainWindow.getByRole('button', { name: 'Add Asset' }).click();
    const pane = assetPane(mainWindow);
    await expect(pane.getByText('Add Asset', { exact: true })).toBeVisible();
    await pane
      .getByLabel('Description', { exact: true })
      .fill('The hall from the front');
    await pane.getByRole('button', { name: 'Add 1 Asset' }).click();

    // The row says why below its own name, the count stands above the button
    // it was pressed on, the row stays with what was typed, and nothing of it
    // reached the error screen.
    const row = pane.getByRole('group', { name: 'halle.png' });
    await expect(row.getByText(PROJECT_ON_ANOTHER_VERSION)).toBeVisible();
    await expect(
      pane.getByText('1 file was not added. It says why below its name.')
    ).toBeVisible();
    await expect(pane.locator('[data-slot="asset-row"]')).toHaveCount(1);
    await expect(pane.getByLabel('Name', { exact: true })).toHaveValue('halle');
    await expect(pane.getByLabel('Description', { exact: true })).toHaveValue(
      'The hall from the front'
    );
    await expect(errorScreenTitle(mainWindow)).toBeHidden();
  });

  test('says it in the dialog that adds Assets, which stays open', async ({
    mainWindow,
    electronApp,
  }, testInfo) => {
    test.slow();
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        textFieldDefinition(),
        assetFieldDefinition({
          slug: 'cover',
          label: { en: 'Cover' },
          max: 1,
        }),
      ],
    });
    await stubFileDialog(electronApp, {
      open: [makeTempFile(testInfo, 'halle.png', pngBytes)],
    });
    await stubCoreRejectWithType(
      electronApp,
      'core:assets:create',
      'PreconditionFailed',
      { reason: 'not_on_draft' }
    );

    await navigateToEntryCreate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    await mainWindow.getByRole('button', { name: /^Choose Cover/ }).click();
    const picker = mainWindow.getByRole('dialog', { name: 'Choose Cover' });
    await expect(picker).toBeVisible();
    await picker.getByRole('button', { name: 'Add Asset' }).click();
    const addDialog = mainWindow.getByRole('dialog', { name: 'Add Asset' });
    await expect(addDialog).toBeVisible();
    await addDialog
      .getByLabel('Description', { exact: true })
      .fill('The hall from the front');
    await addDialog.getByRole('button', { name: 'Add 1 Asset' }).click();

    // The row says why and the count stands in the dialog the add was pressed
    // in, and the dialog keeps what was typed, so the same button works once
    // the Project is back.
    await expect(
      addDialog
        .getByRole('group', { name: 'halle.png' })
        .getByText(PROJECT_ON_ANOTHER_VERSION)
    ).toBeVisible();
    await expect(
      addDialog.getByText('1 file was not added. It says why below its name.')
    ).toBeVisible();
    await expect(addDialog.getByLabel('Name', { exact: true })).toHaveValue(
      'halle'
    );
    await expect(errorScreenTitle(mainWindow)).toBeHidden();
  });
});
