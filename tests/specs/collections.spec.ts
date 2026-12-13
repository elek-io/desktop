import { expect, type Locator, type Page } from '@playwright/test';
import { copyFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

import {
  flattenFieldDefinitions,
  uuid,
  type Collection,
  type Entry,
  type FieldDefinitionGroup,
  type FieldDefinitionOrGroup,
  type FieldType,
  type Project,
} from '@elek-io/core';

import { test, testDataDirs } from '../fixtures/electronApp.js';
import { createAssetViaIpc, makeTempFile, pngBytes } from '../helpers/asset.js';
import {
  addFieldDefinition,
  addFieldDefinitionGroup,
  assetFieldDefinition,
  chooseEntryTitleField,
  chooseFieldDefinition,
  chooseFieldDefinitionGroup,
  collectionIconPicker,
  collectionIconPopup,
  dynamicFieldDefinition,
  createCollection,
  createCollectionViaIpc,
  createSingleEntry,
  deleteCollectionViaIpc,
  fieldDefinitionGroup,
  expectFieldDefinitionRows,
  fieldDefinitionRows,
  fillCollectionForm,
  markdownFieldDefinition,
  navigateToCollection,
  navigateToCollectionCreate,
  navigateToCollectionSettings,
  navigateToSingleEntryCreate,
  openFieldTypes,
  readCollectionViaIpc,
  referenceFieldDefinition,
  slugFieldDefinition,
  textFieldDefinition,
  toggleFieldDefinition,
} from '../helpers/collection.js';
import { createComponentViaIpc } from '../helpers/component.js';
import { dismissDialog } from '../helpers/dialog.js';
import {
  chooseLanguage,
  componentValue,
  createEntryViaIpc,
  deleteOpenEntry,
  entryReferencesValue,
  entryRow,
  navigateToEntryUpdate,
  readEntryViaIpc,
  stringValue,
} from '../helpers/entry.js';
import { errorScreenTitle } from '../helpers/error.js';
import { stubCoreReject } from '../helpers/ipc.js';
import { recordLogsViaIpc, recordedLogs } from '../helpers/log.js';
import {
  bootOnHash,
  goBack,
  navigate,
  navigationRows,
  READ_GIVES_UP,
  mainPanel,
  projectCard,
  projectSidebar,
  reloadWindow,
  verifyCurrentRouteHash,
  waitForProjectCard,
} from '../helpers/navigation.js';
import {
  addProjectLanguageViaIpc,
  createProjectViaIpc,
  navigateToHistory,
} from '../helpers/project.js';
import { setTheme } from '../helpers/theme.js';
import { setUserViaIpc } from '../helpers/user.js';
import {
  MINIMUM_WINDOW_SIZE,
  resizeWindow,
  waitForLayout,
} from '../helpers/window.js';

/** The settings of a Collection, so a test reaches its page head and its form. */
const settingsOf = {
  namePlural: 'Articles',
  nameSingular: 'Article',
  description: 'The articles of this blog',
  slugPlural: 'articles',
  slugSingular: 'article',
};

test.describe('Collections', () => {
  test('creates a Collection on the same page, empty, and lists it in the sidebar', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);

    await navigateToCollectionCreate(mainWindow, project.id);
    // The same page, titled by what it is about and empty of fields.
    await expect(
      mainWindow.getByRole('heading', { name: 'Create Collection' })
    ).toBeVisible();
    await expect(
      mainWindow
        .getByRole('main')
        .getByLabel('Collection name', { exact: true })
    ).toHaveValue('');
    await expect(
      mainWindow.getByRole('button', { name: /^Settings of the/ })
    ).toHaveCount(0);
    // A Collection holds every Entry it is given, so this page says nothing
    // about holding one. Only the second group of the sidebar opens it with
    // that option, see "Collections that hold one Entry".
    await expect(
      mainWindow.getByText('Holds one Entry. This cannot change later.')
    ).toHaveCount(0);

    await createCollection(mainWindow, {
      ...settingsOf,
      field: { label: 'Title', description: 'The title of the article' },
    });

    // Reaching the Collection's own route means Core accepted the create.
    // Scoped to the sidebar, a complementary landmark, so the matching crumb on
    // the detail page does not make the link ambiguous. The row carries how
    // many Entries the Collection holds, so its name starts with the
    // Collection's own name rather than being it.
    await expect(
      mainWindow
        .getByRole('complementary')
        .getByRole('link', { name: /^Articles/ })
    ).toBeVisible();
  });

  test('offers the icons in groups, finds one by its word or its group, and saves it', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);

    await navigateToCollectionCreate(mainWindow, project.id);
    // A new Collection starts with the mark every Collection was drawn by,
    // named in words on the trigger and drawn beside them. The trigger is
    // named by the field's label alone, since a combobox takes no name from
    // its own text.
    const icon = collectionIconPicker(mainWindow);
    await expect(icon).toHaveText('Layers');
    await expect(icon.locator('svg.lucide-layers')).toBeVisible();
    // A Collection always holds an icon, so its field names no rule at all,
    // while the control still says it is required where its role takes that.
    await expect(icon).toHaveAttribute('aria-required', 'true');
    await expect(
      mainWindow
        .locator('[data-slot="field"]', { has: icon })
        .locator('[data-slot="field-rules"]')
    ).toHaveCount(0);

    // Opened from the keyboard, with the filter inside the popup.
    await icon.focus();
    await mainWindow.keyboard.press('Enter');
    const popup = collectionIconPopup(mainWindow);
    const filter = mainWindow.getByRole('combobox', { name: 'Filter icons' });
    await expect(filter).toBeVisible();

    // Every icon of the set, under its group's name, each in the app's own
    // language rather than in Lucide's spelling.
    await expect(popup.getByRole('option')).toHaveCount(63);
    // Counted by the groups of the list, since the filter's own field is a
    // group of inputs as well.
    await expect(popup.locator('[data-slot="combobox-group"]')).toHaveCount(9);
    await expect(
      popup.getByRole('group', { name: 'Pages and posts' })
    ).toBeVisible();
    await expect(
      popup.getByRole('group', { name: 'Vehicles and travel' })
    ).toBeVisible();
    // An option is read out as the icon's word alone, since the drawing beside
    // it is hidden from screen readers.
    await expect(
      popup.getByRole('option', { name: 'Graduation cap', exact: true })
    ).toHaveCount(1);
    expect(
      await popup
        .locator('[data-slot="combobox-item"] svg')
        .evaluateAll((icons) =>
          icons.map((drawing) => drawing.getAttribute('aria-hidden'))
        )
    ).not.toContain(null);

    // The filter matches a group's name too, so "vehicle" reaches the Car
    // without anybody knowing Lucide's own word for it. A group whose icons
    // all filter out drops its label with them.
    await filter.fill('vehicle');
    await expect(popup.getByRole('option')).toHaveCount(7);
    await expect(popup.locator('[data-slot="combobox-group"]')).toHaveCount(1);
    await expect(
      popup.getByRole('group', { name: 'Pages and posts' })
    ).toHaveCount(0);

    // And an icon's own word, which is the everyday one for what it shows.
    await filter.fill('graduation');
    await expect(popup.getByRole('option')).toHaveCount(1);
    await filter.fill('sprocket');
    await expect(popup.getByRole('option')).toHaveCount(0);
    await expect(popup.getByText('No icon matches the filter.')).toBeVisible();

    // Arrow and Enter choose the highlighted one, and the focus comes back to
    // the trigger with what was chosen on it.
    await filter.fill('car');
    await expect(popup.getByRole('option')).toHaveCount(1);
    await mainWindow.keyboard.press('ArrowDown');
    await mainWindow.keyboard.press('Enter');
    await expect(popup).toBeHidden();
    await expect(icon).toBeFocused();
    await expect(icon).toHaveText('Car');
    await expect(icon.locator('svg.lucide-car')).toBeVisible();

    // Opened again, the chosen one says so rather than only being highlighted,
    // and Escape leaves it as it was.
    await mainWindow.keyboard.press('Enter');
    const chosen = popup.getByRole('option', { name: 'Car', exact: true });
    await expect(chosen).toHaveAttribute('aria-selected', 'true');
    await expect(chosen.locator('svg.lucide-check')).toBeVisible();
    await mainWindow.keyboard.press('Escape');
    await expect(popup).toBeHidden();
    await expect(icon).toBeFocused();
    await expect(icon).toHaveText('Car');

    const collectionId = await createCollection(mainWindow, {
      ...settingsOf,
      field: { label: 'Title', description: 'The title of the article' },
    });

    // Read back from Core, so this is the name that was written rather than
    // what the form held.
    const saved = await readCollectionViaIpc(mainWindow, {
      projectId: project.id,
      id: collectionId,
    });
    expect(saved.icon).toBe('car');
  });

  test('keeps a stored icon name it does not offer, and draws what it knows of it', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    // `home` is one of the two names Core used to allow, so every Collection
    // written before the set carries one of them. The other name is one
    // nothing here can draw, as a developer writing through Core can set.
    const stored = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      icon: 'home',
    });
    const unknown = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      icon: 'constructor',
      name: { singular: { en: 'Guide' }, plural: { en: 'Guides' } },
      slug: { singular: 'guide', plural: 'guides' },
    });

    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: stored.id,
    });
    // The stored name is what the trigger says, since the set holds no word
    // for it, and its own drawing is what stands beside it.
    const icon = collectionIconPicker(mainWindow);
    await expect(icon).toHaveText('home');
    await expect(icon.locator('svg.lucide-home')).toBeVisible();

    // The settings save without the icon being touched, and the stored name
    // survives it rather than being swapped for the default.
    await mainWindow
      .getByRole('main')
      .getByLabel('Description', { exact: true })
      .fill('What the agency set up');
    await mainWindow.getByRole('button', { name: 'Save' }).click();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${stored.id}$`)
    );
    expect(
      (
        await readCollectionViaIpc(mainWindow, {
          projectId: project.id,
          id: stored.id,
        })
      ).icon
    ).toBe('home');

    // A name nothing here can draw falls back to the mark a Collection is
    // drawn by, and is still the name the trigger says and the name that is
    // saved again.
    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: unknown.id,
    });
    await expect(icon).toHaveText('constructor');
    await expect(icon.locator('svg.lucide-layers')).toBeVisible();
    await mainWindow
      .getByRole('main')
      .getByLabel('Description', { exact: true })
      .fill('What a developer set up');
    await mainWindow.getByRole('button', { name: 'Save' }).click();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${unknown.id}$`)
    );
    expect(
      (
        await readCollectionViaIpc(mainWindow, {
          projectId: project.id,
          id: unknown.id,
        })
      ).icon
    ).toBe('constructor');
  });

  test('draws a saved icon in the sidebar at once', async ({ mainWindow }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      icon: 'home',
    });

    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    const row = projectSidebar(mainWindow).getByRole('link', {
      name: /^Articles/,
    });
    await expect(row.locator('svg.lucide-home')).toBeVisible();

    const icon = collectionIconPicker(mainWindow);
    await icon.click();
    await mainWindow
      .getByRole('combobox', { name: 'Filter icons' })
      .fill('newspaper');
    await collectionIconPopup(mainWindow)
      .getByRole('option', { name: 'Newspaper', exact: true })
      .click();
    await mainWindow.getByRole('button', { name: 'Save' }).click();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}$`)
    );

    // The row the Collection is reached by draws the icon it was just given,
    // with nothing reloaded, and reads as its name and its count alone.
    await expect(row.locator('svg.lucide-newspaper')).toBeVisible();
    await expect(row.locator('svg.lucide-home')).toHaveCount(0);
    expect(
      await row
        .locator('svg')
        .evaluateAll((icons) =>
          icons.map((drawing) => drawing.getAttribute('aria-hidden'))
        )
    ).toEqual(['true']);
  });

  test("draws a referenced Entry's Collection by its icon, in its field and in the dialog that asks for a Value", async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const team = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      icon: 'users',
      name: { singular: { en: 'Member' }, plural: { en: 'Team' } },
      slug: { singular: 'member', plural: 'team' },
    });
    const mara = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: team.id,
      values: { title: stringValue({ en: 'Mara Klein' }) },
    });
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        textFieldDefinition(),
        referenceFieldDefinition({
          slug: 'authors',
          label: { en: 'Authors' },
          ofCollections: [team.id],
          max: 2,
        }),
      ],
    });
    const written = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({ en: 'Launch day' }),
        authors: entryReferencesValue(team.id, [mara.id]),
      },
    });
    await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({ en: 'Charging at the dealership' }),
        // Core wants a Value for every field the Collection declares, so the
        // Entry that holds no author holds the empty list.
        authors: entryReferencesValue(team.id, []),
      },
    });

    // The row of a chosen Entry carries the icon of the Collection that Entry
    // is in, which is what the line below its title names.
    await navigateToEntryUpdate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      entryId: written.id,
    });
    const chosenRow = mainWindow
      .locator('[data-slot="field-row"]')
      .filter({ hasText: 'Mara Klein' });
    await expect(chosenRow.locator('svg.lucide-users')).toBeVisible();

    // The icon follows the Collection: given another one, every row that
    // names it draws it.
    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: team.id,
    });
    await collectionIconPicker(mainWindow).click();
    await mainWindow
      .getByRole('combobox', { name: 'Filter icons' })
      .fill('briefcase');
    await collectionIconPopup(mainWindow)
      .getByRole('option', { name: 'Briefcase', exact: true })
      .click();
    await mainWindow.getByRole('button', { name: 'Save' }).click();
    // The toast that names the Collection is what says Core wrote the icon,
    // and the row below is read on the screen this leaves for. Without it the
    // read would hold the write's own time against its own budget.
    await expect(mainWindow.getByText('Collection Team saved')).toBeVisible();
    await navigateToEntryUpdate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      entryId: written.id,
    });
    await expect(chosenRow.locator('svg.lucide-briefcase')).toBeVisible();

    // Making the field required leaves the other Entry without a Value, which
    // Core refuses, so the dialog asks for one. Its row is the same field, so
    // it carries the Collection's icon too.
    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    const pane = await chooseFieldDefinition(mainWindow, 'Authors');
    await pane.getByRole('checkbox', { name: 'Required' }).click();
    await mainWindow.getByRole('button', { name: 'Save' }).click();

    const dialog = mainWindow.getByRole('dialog');
    await expect(
      dialog.getByText("Missing, so the changes can't be saved yet")
    ).toBeVisible();
    const askedFor = dialog
      .locator('[data-slot="field-row"]')
      .filter({ hasText: 'No Entry chosen' });
    await expect(askedFor.locator('svg.lucide-briefcase')).toBeVisible();
  });

  test('keeps the icon beside the two names at the smallest window, in both themes', async ({
    electronApp,
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      icon: 'graduation-cap',
    });

    for (const theme of ['light', 'dark'] as const) {
      // The theme reloads the renderer through the app's own provider, so it
      // goes on before the page is opened.
      await setTheme(mainWindow, theme);
      await resizeWindow(electronApp, mainWindow, MINIMUM_WINDOW_SIZE);
      await navigateToCollectionSettings(mainWindow, {
        projectId: project.id,
        collectionId: collection.id,
      });
      // The pane of a chosen field open, which is the narrowest the three
      // fields ever get.
      await chooseFieldDefinition(mainWindow, 'Title');
      await waitForLayout(mainWindow);

      const row = await mainWindow.evaluate(() => {
        const fields = Array.from(
          document
            .querySelector('main')
            ?.querySelectorAll('[data-slot="field"]') ?? []
        ).slice(0, 3);

        return fields.map((field) => {
          const box = field.getBoundingClientRect();
          const label = field.querySelector(
            '[data-slot="field-label"]'
          )?.textContent;

          return {
            label: label?.trim() ?? '',
            top: Math.round(box.top),
            width: Math.round(box.width),
          };
        });
      });

      // The icon leads the row, and all three stand side by side rather than
      // stacking, each above ci's floor of 160 px.
      expect(
        row.map((field) => field.label),
        theme
      ).toEqual(['Icon', 'Collection name', 'Entry name']);
      expect(new Set(row.map((field) => field.top)).size, theme).toBe(1);
      for (const field of row) {
        expect(
          field.width,
          `${field.label} in ${theme}`
        ).toBeGreaterThanOrEqual(160);
      }

      // The longest word of the set fits the trigger without being cut.
      const icon = collectionIconPicker(mainWindow);
      await expect(icon).toHaveText('Graduation cap');
      expect(
        await icon
          .locator('span.truncate')
          .evaluate((word) => word.scrollWidth <= word.clientWidth),
        theme
      ).toBe(true);

      // The popup opens below the trigger without covering it, and shrinks
      // into the window rather than being cut off by its edge.
      await icon.click();
      const popup = collectionIconPopup(mainWindow);
      await expect(popup).toBeVisible();
      await waitForLayout(mainWindow);
      const measured = await mainWindow.evaluate(() => {
        const trigger = document.querySelector(
          '[data-slot="combobox-trigger"]'
        );
        const content = document.querySelector(
          '[data-slot="combobox-content"]'
        );
        if (trigger === null || content === null) {
          throw new Error('The icon picker did not draw its popup');
        }

        return {
          window: window.innerHeight,
          triggerBottom: trigger.getBoundingClientRect().bottom,
          popupTop: content.getBoundingClientRect().top,
          popupBottom: content.getBoundingClientRect().bottom,
        };
      });
      // Both edges carry one pixel of slack. The popup's top was once read as
      // 196.25 where the bottom of the trigger it opens under was read as 197,
      // so the two edges that should meet come back up to a pixel apart
      // without the popup covering the trigger or leaving the window.
      const onThePixelGrid = 1;
      expect(measured.popupTop, theme).toBeGreaterThanOrEqual(
        measured.triggerBottom - onThePixelGrid
      );
      expect(measured.popupBottom, theme).toBeLessThanOrEqual(
        measured.window + onThePixelGrid
      );
      await mainWindow.keyboard.press('Escape');
    }
  });

  test('opens the settings from the head of the list of Entries', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
    });

    await navigateToCollection(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    await mainWindow
      .getByRole('link', { name: 'Settings of the Articles Collection' })
      .click();

    await expect(
      mainWindow.getByRole('heading', {
        name: 'Settings of the Articles Collection',
      })
    ).toBeVisible();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}/update`)
    );
  });

  test('saves the names, the slugs and the description from one page with one Save', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
    });

    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    const settings = mainWindow.getByRole('main');
    await expect(
      settings.getByLabel('Collection name', { exact: true })
    ).toHaveValue('Articles');

    // One Save, and nothing edited yet, so it is blocked.
    const save = mainWindow.getByRole('button', { name: 'Save' });
    await expect(save).toHaveCount(1);
    await expect(save).toHaveAttribute('aria-disabled', 'true');

    await settings
      .getByLabel('Collection name', { exact: true })
      .fill('Guides');
    await settings.getByLabel('Entry name', { exact: true }).fill('Guide');
    await settings
      .getByLabel('Description', { exact: true })
      .fill('Guides created by the E2E tests');
    await settings
      .getByLabel('Collection slug', { exact: true })
      .fill('guides');
    await settings.getByLabel('Entry slug', { exact: true }).fill('guide');

    await expect(save).not.toHaveAttribute('aria-disabled', 'true');
    await save.click();

    // Redirecting to the Collection is how Core's success surfaces.
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}$`)
    );
    // Read back from Core, so this is what was written rather than what the
    // cache held.
    const saved = await readCollectionViaIpc(mainWindow, {
      projectId: project.id,
      id: collection.id,
    });
    expect(saved.name.plural.en).toBe('Guides');
    expect(saved.name.singular.en).toBe('Guide');
    expect(saved.description.en).toBe('Guides created by the E2E tests');
    expect(saved.slug.plural).toBe('guides');
    expect(saved.slug.singular).toBe('guide');
  });

  test('keeps the title and Save in view while the page scrolls', async ({
    electronApp,
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    // Enough fields that the page has to scroll at the smallest window.
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: Array.from({ length: 12 }, (_, index) =>
        textFieldDefinition({
          slug: `field-${String(index)}`,
          label: { en: `Field ${String(index)}` },
        })
      ),
    });

    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    await resizeWindow(electronApp, mainWindow, MINIMUM_WINDOW_SIZE);
    await waitForLayout(mainWindow);

    const title = mainWindow.getByRole('heading', {
      name: 'Settings of the Articles Collection',
    });
    const save = mainWindow.getByRole('button', { name: 'Save' });
    const before = await title.boundingBox();

    // Scroll the fields, which is what the head has to survive.
    await mainWindow
      .getByLabel('Field 11', { exact: true })
      .scrollIntoViewIfNeeded();
    await waitForLayout(mainWindow);

    await expect(title).toBeInViewport();
    await expect(save).toBeInViewport();
    // In the same place, so the head is not what scrolled.
    expect(await title.boundingBox()).toEqual(before);
  });

  test('holds Delete Collection in the More menu, and asks before it deletes', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
    });

    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    // Nothing on the screen deletes until the More menu is opened, so Delete is
    // never a press away from Save.
    await expect(
      mainWindow.getByRole('button', { name: 'Delete Collection' })
    ).toHaveCount(0);

    await mainWindow.getByRole('button', { name: 'More for Articles' }).click();
    await mainWindow
      .getByRole('menuitem', { name: 'Delete Collection' })
      .click();

    // The dialog names what goes and who it reaches, and Cancel changes
    // nothing.
    const confirm = mainWindow.getByRole('alertdialog', {
      name: 'Delete Articles?',
    });
    await expect(confirm).toBeVisible();
    await expect(
      confirm.getByText(
        'Every Entry of this Collection goes with it, in every language, and for everyone on this Project once you sync.'
      )
    ).toBeVisible();
    await confirm.getByRole('button', { name: 'Cancel' }).click();
    await expect(confirm).toBeHidden();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}/update`)
    );

    // The red button names what goes, and only then is it gone.
    await mainWindow.getByRole('button', { name: 'More for Articles' }).click();
    await mainWindow
      .getByRole('menuitem', { name: 'Delete Collection' })
      .click();
    await mainWindow
      .getByRole('alertdialog')
      .getByRole('button', { name: 'Delete Collection' })
      .click();

    await expect(mainWindow).toHaveURL(/#\/projects\/[^/]+\/collections$/);
    await expect(
      mainWindow
        .getByRole('complementary')
        .getByRole('link', { name: /^Articles/ })
    ).toHaveCount(0);
  });

  test('says at a deleted Collection’s address that it no longer exists', async ({
    mainWindow,
    electronApp,
  }) => {
    // Slow on purpose: a read of something that is gone is retried before it
    // gives up, see `READ_GIVES_UP`.
    test.slow();
    // Back after a delete reaches the address of something that is gone, which
    // says so rather than showing the Collection as if it still existed.
    await recordLogsViaIpc(electronApp);
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
    });

    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    await mainWindow.getByRole('button', { name: 'More for Articles' }).click();
    await mainWindow
      .getByRole('menuitem', { name: 'Delete Collection' })
      .click();
    await mainWindow
      .getByRole('alertdialog')
      .getByRole('button', { name: 'Delete Collection' })
      .click();
    await expect(mainWindow).toHaveURL(/#\/projects\/[^/]+\/collections$/);

    await goBack(mainWindow);

    // A Collection has no list beside it, since every one of them is a row of
    // the Project's own sidebar, so the answer fills the panel.
    await expect(
      mainWindow.getByText('This Collection no longer exists.')
    ).toBeVisible({ timeout: READ_GIVES_UP });
    const back = mainWindow.getByRole('link', {
      name: 'Back to Collections',
    });
    await expect(back).toBeVisible();
    // The way out is not the page somebody is on, even though the list it
    // leads to is an ancestor of this address.
    await expect(back).not.toHaveAttribute('aria-current', 'page');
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
    await expect(mainWindow).toHaveURL(/#\/projects\/[^/]+\/collections$/);
  });

  test('says why a Collection other Entries point into cannot be deleted', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const target = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
    });
    const other = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      name: { singular: { en: 'Link' }, plural: { en: 'Links' } },
      slug: { singular: 'link', plural: 'links' },
      fieldDefinitions: [textFieldDefinition(), referenceFieldDefinition()],
    });
    const pointedAt = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: target.id,
      values: { title: stringValue({ en: 'Launch day' }) },
    });
    await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: other.id,
      values: {
        title: stringValue({ en: 'A link' }),
        related: {
          objectType: 'value',
          valueType: 'reference',
          content: {
            en: [
              {
                id: pointedAt.id,
                objectType: 'entry',
                collectionId: target.id,
              },
            ],
          },
        },
      },
    });

    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: target.id,
    });
    await mainWindow.getByRole('button', { name: 'More for Articles' }).click();
    await mainWindow
      .getByRole('menuitem', { name: 'Delete Collection' })
      .click();
    await mainWindow
      .getByRole('alertdialog')
      .getByRole('button', { name: 'Delete Collection' })
      .click();

    // Answered in place rather than on the error screen, and in words that say
    // what to do next.
    await expect(
      mainWindow.getByText('Could not delete this Collection')
    ).toBeVisible();
    await expect(
      mainWindow.getByText(
        "Entries in other Collections still point at Entries in this one, so it can't be deleted. Take those references out first, then try again."
      )
    ).toBeVisible();
    await dismissDialog(mainWindow);
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${target.id}/update`)
    );
  });

  test('offers every field type in its group, and adding one opens its settings', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    await navigateToCollectionCreate(mainWindow, project.id);

    const types = await openFieldTypes(mainWindow);
    // ci's six groups, with the 18 types Core defines between them.
    for (const group of [
      'Text',
      'Numbers',
      'Choices',
      'Dates and times',
      'Contact and web',
      'Links',
    ]) {
      await expect(
        types.getByRole('heading', { name: group, exact: true })
      ).toBeVisible();
    }
    await expect(types.getByText('18 types')).toBeVisible();
    // A field group is no field type, so it stands below them and the count
    // above says the 18 types Core defines.
    await expect(
      types.getByRole('button', { name: 'Field group', exact: true })
    ).toBeVisible();
    await expect(types.getByRole('button')).toHaveCount(
      // The 18 types, the field group, plus the pane's own close button.
      20
    );

    // Choosing a type adds the field and opens its settings at once, so there
    // is nothing to confirm and no sheet left.
    await types.getByRole('button', { name: 'textarea', exact: true }).click();
    const pane = mainWindow.getByRole('complementary', {
      name: /^The .*field$/,
    });
    await expect(pane).toBeVisible();
    await expect(
      pane
        .getByRole('combobox', { name: 'Type', exact: true })
        .locator('[data-slot="select-value"]')
    ).toHaveText('textarea');
    await expect(mainWindow.getByRole('dialog')).toHaveCount(0);

    await pane.getByLabel('Label', { exact: true }).fill('Teaser');
    // The field is already part of the page, so the preview carries its label
    // the moment it is written.
    await expect(
      mainWindow.getByRole('button', { name: 'Settings of the Teaser field' })
    ).toBeVisible();
  });

  test("fills a field's settings with what is stored", async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        textFieldDefinition({
          slug: 'teaser',
          label: { en: 'Teaser' },
          description: { en: 'Shown in lists and search results' },
          inputWidth: '6',
          defaultValue: 'Read on',
          min: 2,
          max: 200,
          isRequired: true,
          isUnique: false,
        }),
      ],
    });

    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    const pane = await chooseFieldDefinition(mainWindow, 'Teaser');

    await expect(pane.getByLabel('Label', { exact: true })).toHaveValue(
      'Teaser'
    );
    await expect(pane.getByLabel('Slug', { exact: true })).toHaveValue(
      'teaser'
    );
    await expect(pane.getByLabel('Description', { exact: true })).toHaveValue(
      'Shown in lists and search results'
    );
    await expect(pane.getByLabel('Minimum', { exact: true })).toHaveValue('2');
    await expect(pane.getByLabel('Maximum', { exact: true })).toHaveValue(
      '200'
    );
    await expect(pane.getByLabel('Default Value', { exact: true })).toHaveValue(
      'Read on'
    );
    // The type it holds, and the width it was saved at, as the one segment that
    // reads as pressed.
    await expect(
      pane
        .getByRole('combobox', { name: 'Type', exact: true })
        .locator('[data-slot="select-value"]')
    ).toHaveText('text');
    await expect(
      pane.getByRole('button', { name: '1/2', exact: true })
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(
      pane.getByRole('checkbox', { name: 'Required' })
    ).toHaveAttribute('aria-checked', 'true');
    await expect(
      pane.getByRole('checkbox', { name: 'Unique' })
    ).toHaveAttribute('aria-checked', 'false');
  });

  test('moves a field up, moves it down and removes it, without dragging', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        textFieldDefinition(),
        textFieldDefinition({ slug: 'teaser', label: { en: 'Teaser' } }),
        textFieldDefinition({ slug: 'body', label: { en: 'Body' } }),
      ],
    });

    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    // The settings draw nothing at all until the Project is read, which runs
    // Git one command at a time, so the rows are read once a field the read
    // brought stands. A one-shot read before then sees an empty page.
    await expect(
      mainWindow.getByRole('main').getByLabel('Collection name', {
        exact: true,
      })
    ).toHaveValue('Articles');
    const rows = async (): Promise<string[]> =>
      mainWindow
        .getByRole('button', { name: /^Settings of the/ })
        .evaluateAll((found) =>
          found.map((row) => row.getAttribute('aria-label') ?? '')
        );
    expect(await rows()).toEqual([
      'Settings of the Title field',
      'Settings of the Teaser field',
      'Settings of the Body field',
    ]);

    const body = await chooseFieldDefinition(mainWindow, 'Body');
    // The chosen field keeps the grip, for whoever would rather drag it, and
    // no other row carries one.
    await expect(
      mainWindow.getByRole('button', { name: 'Drag to reorder' })
    ).toHaveCount(1);
    await expect(body).toBeVisible();
    await mainWindow.getByRole('button', { name: 'More for Body' }).click();
    await mainWindow.getByRole('menuitem', { name: 'Move up' }).click();
    expect(await rows()).toEqual([
      'Settings of the Title field',
      'Settings of the Body field',
      'Settings of the Teaser field',
    ]);

    await mainWindow.getByRole('button', { name: 'More for Body' }).click();
    await mainWindow.getByRole('menuitem', { name: 'Move down' }).click();
    expect(await rows()).toEqual([
      'Settings of the Title field',
      'Settings of the Teaser field',
      'Settings of the Body field',
    ]);

    await mainWindow.getByRole('button', { name: 'More for Body' }).click();
    await mainWindow.getByRole('menuitem', { name: 'Remove field' }).click();
    expect(await rows()).toEqual([
      'Settings of the Title field',
      'Settings of the Teaser field',
    ]);
    // The field it was open on is gone, so the pane closes with it.
    await expect(
      mainWindow.getByRole('complementary', { name: /^The .*field$/ })
    ).toHaveCount(0);

    // The order reaches Core, which is what the save is for.
    await mainWindow.getByRole('button', { name: 'Save' }).click();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}$`)
    );
    const saved = await readCollectionViaIpc(mainWindow, {
      projectId: project.id,
      id: collection.id,
    });
    expect(
      flattenFieldDefinitions(saved.fieldDefinitions).map((found) => found.slug)
    ).toEqual(['title', 'teaser']);
  });

  test('offers the fields that can name an Entry and saves the chosen one', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    await navigateToCollectionCreate(mainWindow, project.id);
    const settings = mainWindow.getByRole('main');
    const create = settings.getByRole('button', { name: 'Create Collection' });
    // Found on the window rather than inside the main area, so it stands for
    // the choice itself wherever it is read from: the field that holds it is
    // matched by having it, which a locator rooted in another element cannot
    // be.
    const choice = mainWindow.getByRole('combobox', {
      name: 'Entry title',
      exact: true,
    });
    const reasonBesideTheChoice = mainWindow
      .locator('[data-slot="field"]', { has: choice })
      .locator('[data-slot="field-warning"]');
    const reasonBelowSave = mainWindow.locator(
      '[data-slot="form-blocked-reason"]'
    );

    // Nothing is filled in yet, so this Collection is missing every text as
    // well. The choice is what the page says anyway, because Core refuses a
    // Collection without it whatever else is still missing.
    await expect(reasonBelowSave).toHaveText(
      'Add a text field, then choose it for the Entry title.'
    );

    await fillCollectionForm(mainWindow, settingsOf);

    // A Collection with no field has nothing to name its Entries by, so the
    // page says what to add first, beside the choice and below Save, and
    // pressing Create does nothing at all.
    await expect(reasonBesideTheChoice).toHaveText(
      'Add a text field, then choose it for the Entry title.'
    );
    await expect(reasonBelowSave).toHaveText(
      'Add a text field, then choose it for the Entry title.'
    );
    await expect(create).toHaveAttribute('aria-disabled', 'true');
    // Create keeps its place in the tab order, so what holds the save is the
    // form rather than a control nobody can reach: Enter in a field raises a
    // submit of its own and saves nothing either.
    await settings
      .getByLabel('Collection name', { exact: true })
      .press('Enter');
    await expect(mainWindow).toHaveURL(
      /#\/projects\/[^/]+\/collections\/create/
    );

    // Three fields, of which one holds a single line. Core names which types
    // can title an Entry, so a textarea and a number are not offered.
    await addFieldDefinition(mainWindow, { label: 'Title' });
    await addFieldDefinition(mainWindow, {
      label: 'Teaser',
      fieldType: 'textarea',
    });
    await addFieldDefinition(mainWindow, {
      label: 'Rating',
      fieldType: 'number',
    });

    // A field that could name an Entry is there, so the reason changes to the
    // choice itself, which Core takes no Collection without.
    await expect(reasonBesideTheChoice).toHaveText(
      'Choose the field for the Entry title.'
    );
    await expect(reasonBelowSave).toHaveText(
      'Choose the field for the Entry title.'
    );
    await expect(create).toHaveAttribute('aria-disabled', 'true');

    await choice.click();
    await expectOptions(
      mainWindow,
      ['Title'],
      'the choice offers a field whose type cannot name an Entry'
    );
    await mainWindow
      .getByRole('option', { name: 'Title', exact: true })
      .click();
    await expect(reasonBesideTheChoice).toHaveCount(0);
    await expect(reasonBelowSave).toHaveCount(0);

    await create.click();
    await expect(mainWindow).toHaveURL(
      /#\/projects\/[^/]+\/collections\/[0-9a-f-]{36}$/
    );
    const collectionId = new URL(mainWindow.url()).hash.split('/')[4] ?? '';
    const saved = await readCollectionViaIpc(mainWindow, {
      projectId: project.id,
      id: collectionId,
    });
    const title = flattenFieldDefinitions(saved.fieldDefinitions).find(
      (found) => found.slug === 'title'
    );
    expect(saved.entryTitleFieldDefinitionId).toBe(title?.id);
  });

  test('waits for another choice once the chosen field is gone or retyped', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    // Two fields that could name an Entry, the first of which does.
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        textFieldDefinition(),
        textFieldDefinition({
          slug: 'name',
          label: { en: 'Name' },
          isRequired: false,
        }),
      ],
    });
    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    const settings = mainWindow.getByRole('main');
    const save = mainWindow.getByRole('button', { name: 'Save' });
    const choice = mainWindow.getByRole('combobox', {
      name: 'Entry title',
      exact: true,
    });
    const reasonBesideTheChoice = mainWindow
      .locator('[data-slot="field"]', { has: choice })
      .locator('[data-slot="field-warning"]');
    const reasonBelowSave = mainWindow.locator(
      '[data-slot="form-blocked-reason"]'
    );
    // The settings open on the field the Collection already names, so the
    // choice is read as well as made here.
    await expect(choice.locator('[data-slot="select-value"]')).toHaveText(
      'Title'
    );

    // Taking the chosen field to a type that holds no single line keeps Save
    // blocked, with the reason beside the choice.
    const pane = await chooseFieldDefinition(mainWindow, 'Title');
    await pane.getByRole('combobox', { name: 'Type', exact: true }).click();
    await mainWindow
      .getByRole('option', { name: 'textarea', exact: true })
      .click();
    await expect(reasonBesideTheChoice).toHaveText(
      "This field can't hold the Entry title. Choose another one."
    );
    await expect(reasonBelowSave).toHaveText(
      "This field can't hold the Entry title. Choose another one."
    );
    await expect(save).toHaveAttribute('aria-disabled', 'true');
    // Enter in a field raises a submit of its own, which the form ignores
    // while it is blocked, so nothing reaches Core and the page stays.
    await settings
      .getByLabel('Collection name', { exact: true })
      .press('Enter');
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}/update`)
    );

    // Taking it back and removing it instead says the other reason, in the
    // same two places.
    await pane.getByRole('combobox', { name: 'Type', exact: true }).click();
    await mainWindow.getByRole('option', { name: 'text', exact: true }).click();
    await expect(reasonBesideTheChoice).toHaveCount(0);
    await mainWindow.getByRole('button', { name: 'More for Title' }).click();
    await mainWindow.getByRole('menuitem', { name: 'Remove field' }).click();
    await expect(reasonBesideTheChoice).toHaveText(
      'The field for the Entry title is gone. Choose another one.'
    );
    // The form still holds the id of the field that went, which is nothing an
    // editor can read, so the control shows nothing rather than that id.
    await expect(choice.locator('[data-slot="select-value"]')).toHaveText('');
    await expect(
      mainWindow.getByText(collection.entryTitleFieldDefinitionId)
    ).toHaveCount(0);
    await expect(reasonBelowSave).toHaveText(
      'The field for the Entry title is gone. Choose another one.'
    );
    await expect(save).toHaveAttribute('aria-disabled', 'true');

    // The other field settles it, and the save reaches Core with it.
    await chooseEntryTitleField(mainWindow, 'Name');
    await expect(reasonBesideTheChoice).toHaveCount(0);
    await expect(reasonBelowSave).toHaveCount(0);
    await save.click();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}$`)
    );
    const saved = await readCollectionViaIpc(mainWindow, {
      projectId: project.id,
      id: collection.id,
    });
    const name = flattenFieldDefinitions(saved.fieldDefinitions).find(
      (found) => found.slug === 'name'
    );
    expect(saved.entryTitleFieldDefinitionId).toBe(name?.id);
  });

  test('keeps an Entry named by the chosen field when the fields are reordered', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    // The second field names the Entries, so the first one holding text is no
    // longer what names them.
    const naming = textFieldDefinition({
      slug: 'name',
      label: { en: 'Name' },
    });
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [textFieldDefinition(), naming],
      entryTitleFieldDefinitionId: naming.id,
    });
    await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({ en: 'The first field' }),
        name: stringValue({ en: 'Ada Lovelace' }),
      },
    });
    await navigateToCollection(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    await expect(entryRow(mainWindow, 'Ada Lovelace')).toBeVisible();
    await expect(entryRow(mainWindow, 'The first field')).toHaveCount(0);

    // Moving the chosen field to the front and the other one behind it is
    // exactly what used to rename every Entry of the Collection.
    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    await chooseFieldDefinition(mainWindow, 'Name');
    await mainWindow.getByRole('button', { name: 'More for Name' }).click();
    await mainWindow.getByRole('menuitem', { name: 'Move up' }).click();
    await mainWindow.getByRole('button', { name: 'Save' }).click();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}$`)
    );
    const saved = await readCollectionViaIpc(mainWindow, {
      projectId: project.id,
      id: collection.id,
    });
    expect(
      flattenFieldDefinitions(saved.fieldDefinitions).map((found) => found.slug)
    ).toEqual(['name', 'title']);
    expect(saved.entryTitleFieldDefinitionId).toBe(naming.id);
    await expect(entryRow(mainWindow, 'Ada Lovelace')).toBeVisible();
  });

  test('offers and reads the chosen field inside a field group', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    // A group of fields, which only Core writes today, holding the field the
    // Entries are named by. Core takes the id of a field inside a group, so
    // the control, the words that block Save and `entryTitle` all have to
    // walk into one.
    const street = textFieldDefinition({
      slug: 'street',
      label: { en: 'Street' },
      isRequired: false,
    });
    const group: FieldDefinitionGroup = {
      isGroup: true,
      id: uuid(),
      label: { en: 'Address' },
      description: null,
      fieldDefinitions: [street],
    };
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [textFieldDefinition({ isRequired: false }), group],
      entryTitleFieldDefinitionId: street.id,
    });
    await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({ en: 'The first field' }),
        street: stringValue({ en: 'Hauptstrasse 1' }),
      },
    });

    // Every place that names an Entry reads the field inside the group.
    await navigateToCollection(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    await expect(entryRow(mainWindow, 'Hauptstrasse 1')).toBeVisible();
    await expect(entryRow(mainWindow, 'The first field')).toHaveCount(0);

    // The settings read it as the field it is, by its own label, so nothing
    // blocks the save and the choice is not taken for a field that is gone.
    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    const choice = mainWindow
      .getByRole('main')
      .getByRole('combobox', { name: 'Entry title', exact: true });
    await expect(choice.locator('[data-slot="select-value"]')).toHaveText(
      'Street'
    );
    await expect(
      mainWindow
        .locator('[data-slot="field"]', { has: choice })
        .locator('[data-slot="field-warning"]')
    ).toHaveCount(0);
    await expect(
      mainWindow.locator('[data-slot="form-blocked-reason"]')
    ).toHaveCount(0);

    // And it is offered beside the field outside the group, so another field
    // inside one can be chosen.
    await choice.click();
    await expectOptions(
      mainWindow,
      ['Title', 'Street'],
      'the choice offers the field inside the group beside the one outside it'
    );
  });

  /**
   * The stored shape of a Collection's fields, which is what a move has to
   * reach: a field by its slug, and a group by its label with the slugs inside
   * it, in the order Core holds them.
   */
  function storedShape(fieldDefinitions: FieldDefinitionOrGroup[]): string[] {
    return fieldDefinitions.map((row) =>
      'isGroup' in row
        ? `${row.label.en ?? ''}: ${row.fieldDefinitions
            .map((member) => member.slug)
            .join(', ')}`
        : row.slug
    );
  }

  /**
   * Assert what an open choice offers, in the order it offers them.
   *
   * Polled, because `allInnerTexts` is one read of the DOM and the options
   * arrive with the popup the click opens, which on a slow runner is after the
   * click has returned.
   */
  async function expectOptions(
    page: Page,
    options: string[],
    message: string
  ): Promise<void> {
    await expect
      .poll(async () => page.getByRole('option').allInnerTexts(), { message })
      .toEqual(options);
  }

  /** What a screen reader was last told about the drag. */
  function dragAnnouncement(page: Page): Locator {
    return page.locator('[role="status"][aria-live="assertive"]');
  }

  /**
   * One arrow key of a keyboard drag, and what it then says.
   *
   * One key is one row, so one press is sent and the words that come back are
   * what the caller asserts. A press that steps the drag nowhere fails here,
   * which is what says a key is never spent on anything but a step.
   */
  async function stepDrag(
    page: Page,
    key: 'ArrowUp' | 'ArrowDown'
  ): Promise<string> {
    const said = dragAnnouncement(page);
    const before = await said.innerText();

    // dnd-kit measures the rows a drag can land on once the row is lifted, a
    // frame after the render that lifts it, and a key sent before that reaches
    // no row at all. A person pressing a key never outruns that, and this is
    // what keeps a test from doing so.
    await expect(page.locator('[data-dragging="true"]')).toHaveCount(1);
    await page.evaluate(
      async () =>
        new Promise<void>((resolve) => {
          window.requestAnimationFrame(() =>
            window.requestAnimationFrame(() => {
              resolve();
            })
          );
        })
    );
    await page.keyboard.press(key);
    await expect(said).not.toHaveText(before);

    return said.innerText();
  }

  /**
   * Pick a row up by its grip with the pointer and hold it over another box,
   * with the button still down so what the drag draws can be read.
   *
   * dnd-kit pairs the row up by its own middle, so the grip is moved by the
   * distance that puts that middle over the middle of the box it is held over,
   * wherever in the row the grip sits.
   */
  async function holdOver(
    page: Page,
    grip: Locator,
    held: Locator,
    onto: Locator
  ): Promise<void> {
    const from = await grip.boundingBox();
    const row = await held.boundingBox();
    const target = await onto.boundingBox();

    if (from === null || row === null || target === null) {
      throw new Error(
        'Expected the grip, the row it holds and the box it is held over'
      );
    }
    const start = { x: from.x + from.width / 2, y: from.y + from.height / 2 };
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(
      start.x + (target.x + target.width / 2 - (row.x + row.width / 2)),
      start.y + (target.y + target.height / 2 - (row.y + row.height / 2)),
      { steps: 12 }
    );
  }

  /**
   * Lets go of a held row, and waits out the click a drag swallows.
   *
   * dnd-kit's pointer sensor keeps a capturing `click` listener on the
   * document for 50 ms once a drag ended, so that the click the pointer's own
   * release produces activates nothing. A control pressed inside that window
   * takes no press either, which a person releasing a row and reaching for a
   * control never manages and a test does.
   */
  async function letGo(page: Page): Promise<void> {
    await page.mouse.up();
    await page.waitForTimeout(100);
  }

  test('fills in the texts of a stored field group and of the fields inside it in every language, and saves', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const title = textFieldDefinition();
    const street = textFieldDefinition({
      slug: 'street',
      label: { en: 'Street' },
      isRequired: false,
    });
    const group = fieldDefinitionGroup({ fieldDefinitions: [street] });
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [title, group],
      entryTitleFieldDefinitionId: title.id,
    });
    // Adding a language touches only the Project file, so the group's own label
    // and its field's are missing in German, which is the state an editor lands
    // in with a Collection that holds a group.
    await addProjectLanguageViaIpc(mainWindow, project, 'de');
    const entry = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({ en: 'Launch day', de: 'Starttag' }),
        street: stringValue({ en: 'Hauptstrasse 1', de: 'Hauptstrasse 1' }),
      },
    });

    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    const settings = mainWindow.getByRole('main');
    await expect(
      settings.getByLabel('Collection name', { exact: true })
    ).toHaveValue('Articles');
    // The group is a row of its own, which the fields inside it follow.
    await expectFieldDefinitionRows(mainWindow, [
      'Settings of the Title field',
      'Settings of the Address field group',
      'Settings of the Street field',
    ]);

    const save = mainWindow.getByRole('button', { name: 'Save' });
    await expect(save).toHaveAttribute('aria-disabled', 'true');
    await chooseLanguage(mainWindow, 'de');
    await settings
      .getByLabel('Collection name', { exact: true })
      .fill('Artikel');
    await settings.getByLabel('Entry name', { exact: true }).fill('Artikel');
    await settings
      .getByLabel('Description', { exact: true })
      .fill('Die Artikel');
    const titlePane = await chooseFieldDefinition(mainWindow, 'Title');
    await titlePane.getByLabel('Label', { exact: true }).fill('Titel');

    // The group's own texts, which no control on this screen reached at all,
    // and which Core refuses the Collection without.
    const groupPane = await chooseFieldDefinitionGroup(mainWindow, 'Address');
    await groupPane.getByLabel('Label', { exact: true }).fill('Adresse');
    await groupPane
      .getByLabel('Description', { exact: true })
      .fill('Wo das Haus steht');
    // A description holds a text in every language or in none, which is Core's
    // own rule, so the one just written is owed in English too.
    await expect(
      mainWindow.getByText('English is missing 1 translation')
    ).toBeVisible();
    await chooseLanguage(mainWindow, 'en');
    await groupPane
      .getByLabel('Description', { exact: true })
      .fill('Where the house stands');
    await chooseLanguage(mainWindow, 'de');
    // A field inside a group opens the same settings as any other field, with
    // its group named beside its type.
    const streetPane = await chooseFieldDefinition(mainWindow, 'Street');
    // The group it sits in stands beside its type, read in the language the
    // app itself is read in, as every other name of a group is.
    await expect(streetPane).toContainText('text in Address');
    await streetPane.getByLabel('Label', { exact: true }).fill('Strasse');

    await expect(save).not.toHaveAttribute('aria-disabled', 'true');
    await save.click();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}$`)
    );
    const saved = await readCollectionViaIpc(mainWindow, {
      projectId: project.id,
      id: collection.id,
    });
    const savedGroup = saved.fieldDefinitions[1];
    if (savedGroup === undefined || 'isGroup' in savedGroup === false) {
      throw new Error('Expected the second field definition to be a group');
    }
    expect(savedGroup.label['de']).toBe('Adresse');
    expect(savedGroup.description?.['de']).toBe('Wo das Haus steht');
    expect(savedGroup.fieldDefinitions[0]?.label['de']).toBe('Strasse');

    // The Entry shows the group by its label, read the way every label is: in
    // the language the app itself is read in.
    await navigateToEntryUpdate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      entryId: entry.id,
    });
    await expect(
      mainWindow.getByRole('group', { name: 'Address', exact: true })
    ).toBeVisible();
    await setUserViaIpc(mainWindow, { language: 'de' });
    await reloadWindow(mainWindow);
    await expect(
      mainWindow.getByRole('group', { name: 'Adresse', exact: true })
    ).toBeVisible();
  });

  test('creates a field group where a field is added, and moves fields into, out of and inside it', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const title = textFieldDefinition();
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        title,
        textFieldDefinition({
          slug: 'street',
          label: { en: 'Street' },
          isRequired: false,
        }),
        textFieldDefinition({
          slug: 'city',
          label: { en: 'City' },
          isRequired: false,
        }),
      ],
      entryTitleFieldDefinitionId: title.id,
    });
    const entry = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({ en: 'Launch day' }),
        street: stringValue({ en: 'Hauptstrasse 1' }),
        city: stringValue({ en: 'Aachen' }),
      },
    });

    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    await expect(
      mainWindow.getByRole('main').getByLabel('Collection name', {
        exact: true,
      })
    ).toHaveValue('Articles');

    // A group is added from where a field is added, and starts empty. Before
    // anybody has named it, its head is a row of its own that says what it is,
    // rather than a sliver with no name at all.
    const types = await openFieldTypes(mainWindow);
    await types
      .getByRole('button', { name: 'Field group', exact: true })
      .click();
    const unnamed = mainWindow.getByRole('button', {
      name: 'Settings of the A field group with no label field group',
    });
    await expect(unnamed).toBeVisible();
    expect((await unnamed.boundingBox())?.height ?? 0).toBeGreaterThan(30);
    await expect(
      mainWindow.getByRole('group', { name: 'A field group with no label' })
    ).toBeVisible();
    await mainWindow
      .getByRole('complementary', { name: /^The .*field group$/ })
      .getByLabel('Label', { exact: true })
      .fill('Address');
    await expectFieldDefinitionRows(mainWindow, [
      'Settings of the Title field',
      'Settings of the Street field',
      'Settings of the City field',
      'Settings of the Address field group',
    ]);
    await expect(
      mainWindow.getByText('No fields in this group yet.')
    ).toBeVisible();

    // Each field moves into it from its own settings, without dragging.
    for (const label of ['Street', 'City']) {
      await chooseFieldDefinition(mainWindow, label);
      await mainWindow
        .getByRole('button', { name: `More for ${label}` })
        .click();
      await mainWindow
        .getByRole('menuitem', { name: 'Move into Address' })
        .click();
    }
    await expectFieldDefinitionRows(mainWindow, [
      'Settings of the Title field',
      'Settings of the Address field group',
      'Settings of the Street field',
      'Settings of the City field',
    ]);
    await expect(
      mainWindow.getByText('No fields in this group yet.')
    ).toHaveCount(0);

    // A field inside a group moves up and down within its group, like any
    // other field in its list.
    await chooseFieldDefinition(mainWindow, 'City');
    await mainWindow.getByRole('button', { name: 'More for City' }).click();
    await mainWindow.getByRole('menuitem', { name: 'Move up' }).click();
    await expectFieldDefinitionRows(mainWindow, [
      'Settings of the Title field',
      'Settings of the Address field group',
      'Settings of the City field',
      'Settings of the Street field',
    ]);

    await mainWindow.getByRole('button', { name: 'More for City' }).click();
    // It cannot leave its group that way, so Move up stops at the first place,
    // and a field inside a group is offered no way into another one.
    await expect(
      mainWindow.getByRole('menuitem', { name: 'Move up' })
    ).toHaveAttribute('data-disabled', '');
    await expect(
      mainWindow.getByRole('menuitem', { name: /^Move into/ })
    ).toHaveCount(0);
    // Out of the group it lands right after it.
    await mainWindow
      .getByRole('menuitem', { name: 'Move out of the group' })
      .click();
    await expectFieldDefinitionRows(mainWindow, [
      'Settings of the Title field',
      'Settings of the Address field group',
      'Settings of the Street field',
      'Settings of the City field',
    ]);

    // A field of the Collection's own list is offered no way out of a group,
    // and the way back in puts it where it came from.
    await mainWindow.getByRole('button', { name: 'More for City' }).click();
    await expect(
      mainWindow.getByRole('menuitem', { name: 'Move out of the group' })
    ).toHaveCount(0);
    await mainWindow
      .getByRole('menuitem', { name: 'Move into Address' })
      .click();
    await expectFieldDefinitionRows(mainWindow, [
      'Settings of the Title field',
      'Settings of the Address field group',
      'Settings of the Street field',
      'Settings of the City field',
    ]);

    // Move down is the same move the other way within the group, and the
    // field standing last in a group is offered none.
    await chooseFieldDefinition(mainWindow, 'Street');
    await mainWindow.getByRole('button', { name: 'More for Street' }).click();
    await mainWindow.getByRole('menuitem', { name: 'Move down' }).click();
    await expectFieldDefinitionRows(mainWindow, [
      'Settings of the Title field',
      'Settings of the Address field group',
      'Settings of the City field',
      'Settings of the Street field',
    ]);
    await mainWindow.getByRole('button', { name: 'More for Street' }).click();
    await expect(
      mainWindow.getByRole('menuitem', { name: 'Move down' })
    ).toHaveAttribute('data-disabled', '');
    await mainWindow.getByRole('menuitem', { name: 'Move up' }).click();
    await expectFieldDefinitionRows(mainWindow, [
      'Settings of the Title field',
      'Settings of the Address field group',
      'Settings of the Street field',
      'Settings of the City field',
    ]);

    // A group is no field, so it is offered no way into another group.
    await addFieldDefinitionGroup(mainWindow, 'Contact');
    await mainWindow.getByRole('button', { name: 'More for Contact' }).click();
    await expect(
      mainWindow.getByRole('menuitem', { name: /^Move into/ })
    ).toHaveCount(0);
    // It moves up and down the Collection's own list as any row does, past
    // the group beside it with the fields inside that one.
    await mainWindow.getByRole('menuitem', { name: 'Move up' }).click();
    await expectFieldDefinitionRows(mainWindow, [
      'Settings of the Title field',
      'Settings of the Contact field group',
      'Settings of the Address field group',
      'Settings of the Street field',
      'Settings of the City field',
    ]);
    await mainWindow.getByRole('button', { name: 'More for Contact' }).click();
    await mainWindow.getByRole('menuitem', { name: 'Move down' }).click();
    await expectFieldDefinitionRows(mainWindow, [
      'Settings of the Title field',
      'Settings of the Address field group',
      'Settings of the Street field',
      'Settings of the City field',
      'Settings of the Contact field group',
    ]);
    // It goes the way it came, from its own More menu, with the fields in it.
    await mainWindow.getByRole('button', { name: 'More for Contact' }).click();
    await mainWindow
      .getByRole('menuitem', { name: 'Remove field group' })
      .click();
    await expectFieldDefinitionRows(mainWindow, [
      'Settings of the Title field',
      'Settings of the Address field group',
      'Settings of the Street field',
      'Settings of the City field',
    ]);

    await mainWindow.getByRole('button', { name: 'Save' }).click();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}$`)
    );
    const saved = await readCollectionViaIpc(mainWindow, {
      projectId: project.id,
      id: collection.id,
    });
    expect(storedShape(saved.fieldDefinitions)).toEqual([
      'title',
      'Address: street, city',
    ]);

    // The Entry shows each field, with the Value it held, where it was put: a
    // Value is keyed by its field's slug outside any group, so moving a field
    // keeps it.
    await navigateToEntryUpdate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      entryId: entry.id,
    });
    const address = mainWindow.getByRole('group', {
      name: 'Address',
      exact: true,
    });
    await expect(address.getByLabel('Street', { exact: true })).toHaveValue(
      'Hauptstrasse 1'
    );
    await expect(address.getByLabel('City', { exact: true })).toHaveValue(
      'Aachen'
    );
  });

  test('removes a field inside a group, and a group with the fields in it', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const title = textFieldDefinition();
    const group = fieldDefinitionGroup({
      fieldDefinitions: [
        textFieldDefinition({
          slug: 'street',
          label: { en: 'Street' },
          isRequired: false,
        }),
        textFieldDefinition({
          slug: 'city',
          label: { en: 'City' },
          isRequired: false,
        }),
      ],
    });
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [title, group],
      entryTitleFieldDefinitionId: title.id,
    });

    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    await expect(
      mainWindow.getByRole('main').getByLabel('Collection name', {
        exact: true,
      })
    ).toHaveValue('Articles');

    // A field inside a group is removed as any other field is, and the group
    // it was in stays, even once its last field is gone.
    for (const label of ['Street', 'City']) {
      await chooseFieldDefinition(mainWindow, label);
      await mainWindow
        .getByRole('button', { name: `More for ${label}` })
        .click();
      await mainWindow.getByRole('menuitem', { name: 'Remove field' }).click();
    }
    await expectFieldDefinitionRows(mainWindow, [
      'Settings of the Title field',
      'Settings of the Address field group',
    ]);
    await expect(
      mainWindow.getByText('No fields in this group yet.')
    ).toBeVisible();
    // The pane goes with the field it was open on.
    await expect(
      mainWindow.getByRole('complementary', { name: /^The .*field$/ })
    ).toHaveCount(0);

    // And the group itself is removed from its own pane.
    await chooseFieldDefinitionGroup(mainWindow, 'Address');
    await mainWindow.getByRole('button', { name: 'More for Address' }).click();
    await mainWindow
      .getByRole('menuitem', { name: 'Remove field group' })
      .click();
    await expectFieldDefinitionRows(mainWindow, [
      'Settings of the Title field',
    ]);
    await expect(
      mainWindow.getByRole('complementary', { name: /^The .*field group$/ })
    ).toHaveCount(0);

    await mainWindow.getByRole('button', { name: 'Save' }).click();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}$`)
    );
    const saved = await readCollectionViaIpc(mainWindow, {
      projectId: project.id,
      id: collection.id,
    });
    expect(storedShape(saved.fieldDefinitions)).toEqual(['title']);
  });

  test('makes the fields that stay forget a field a removed group held', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const street = textFieldDefinition({
      slug: 'street',
      label: { en: 'Street' },
      isRequired: false,
    });
    const group = fieldDefinitionGroup({ fieldDefinitions: [street] });
    // A slug written from the field inside the group, which Core refuses once
    // that field is gone, so the fields that stay have to forget it.
    const handle = slugFieldDefinition({ ofFieldDefinitions: [street.id] });
    const title = textFieldDefinition();
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [title, group, handle],
      entryTitleFieldDefinitionId: title.id,
    });

    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    await expect(
      mainWindow.getByRole('main').getByLabel('Collection name', {
        exact: true,
      })
    ).toHaveValue('Articles');
    const pane = await chooseFieldDefinition(mainWindow, 'Handle');
    await expect(pane.getByText('Street', { exact: true })).toBeVisible();

    await chooseFieldDefinitionGroup(mainWindow, 'Address');
    await mainWindow.getByRole('button', { name: 'More for Address' }).click();
    await mainWindow
      .getByRole('menuitem', { name: 'Remove field group' })
      .click();

    // The slug no longer says it is written from a field that is gone, and the
    // save goes through rather than being refused for it.
    const stillThere = await chooseFieldDefinition(mainWindow, 'Handle');
    await expect(stillThere.getByText('Street', { exact: true })).toHaveCount(
      0
    );
    await mainWindow.getByRole('button', { name: 'Save' }).click();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}$`)
    );
    const saved = await readCollectionViaIpc(mainWindow, {
      projectId: project.id,
      id: collection.id,
    });
    expect(storedShape(saved.fieldDefinitions)).toEqual(['title', 'handle']);
    const savedSlug = saved.fieldDefinitions[1];
    if (savedSlug === undefined || 'isGroup' in savedSlug) {
      throw new Error('Expected the slug field to stand on its own');
    }
    expect(
      savedSlug.fieldType === 'slug' ? savedSlug.ofFieldDefinitions : undefined
    ).toEqual([]);
  });

  test('names what removing a field group would delete, and changes nothing when it is cancelled', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const title = textFieldDefinition();
    const group = fieldDefinitionGroup({
      fieldDefinitions: [
        textFieldDefinition({
          slug: 'street',
          label: { en: 'Street' },
          isRequired: false,
        }),
      ],
    });
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [title, group],
      entryTitleFieldDefinitionId: title.id,
    });
    const entry = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({ en: 'Launch day' }),
        street: stringValue({ en: 'Hauptstrasse 1' }),
      },
    });

    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    await expect(
      mainWindow.getByRole('main').getByLabel('Collection name', {
        exact: true,
      })
    ).toHaveValue('Articles');
    await chooseFieldDefinitionGroup(mainWindow, 'Address');
    await mainWindow.getByRole('button', { name: 'More for Address' }).click();
    await mainWindow
      .getByRole('menuitem', { name: 'Remove field group' })
      .click();
    await mainWindow.getByRole('button', { name: 'Save' }).click();

    // Removing the group removes the field inside it, so Core refuses the save
    // and the dialog names the Entry whose Value would go.
    const dialog = mainWindow.getByRole('dialog');
    const lost = dialog.getByRole('listitem').filter({ hasText: 'Street' });
    await expect(lost.getByRole('link', { name: 'Launch day' })).toBeVisible();
    await expect(lost.locator('s')).toHaveText('Hauptstrasse 1');
    await dialog.getByRole('button', { name: 'Cancel' }).click();

    // Cancel changes nothing: the settings are still open and the Entry still
    // holds its Value.
    await expect(dialog).toHaveCount(0);
    const stillStored = await readEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      id: entry.id,
    });
    expect(stillStored.values['street']).toBeDefined();

    // Pressed again, the same dialog applies the removal.
    await mainWindow.getByRole('button', { name: 'Save' }).click();
    await dialog
      .getByRole('button', { name: 'Remove Street from 1 Entry' })
      .click();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}$`)
    );
    const saved = await readCollectionViaIpc(mainWindow, {
      projectId: project.id,
      id: collection.id,
    });
    expect(storedShape(saved.fieldDefinitions)).toEqual(['title']);
    const storedEntry = await readEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      id: entry.id,
    });
    expect(storedEntry.values['street']).toBeUndefined();
  });

  test('keeps Save blocked with its reason once the group holding the field that names Entries is removed', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const street = textFieldDefinition({
      slug: 'street',
      label: { en: 'Street' },
    });
    const group = fieldDefinitionGroup({ fieldDefinitions: [street] });
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [textFieldDefinition({ isRequired: false }), group],
      entryTitleFieldDefinitionId: street.id,
    });

    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    await expect(
      mainWindow.getByRole('main').getByLabel('Collection name', {
        exact: true,
      })
    ).toHaveValue('Articles');
    const save = mainWindow.getByRole('button', { name: 'Save' });
    // Nothing is wrong with the Collection as it stands, so the page says
    // nothing below Save.
    await expect(
      mainWindow.locator('[data-slot="form-blocked-reason"]')
    ).toHaveCount(0);

    // Removing the field inside the group takes away what names every Entry,
    // which Core refuses, so Save says so and waits.
    await chooseFieldDefinition(mainWindow, 'Street');
    await mainWindow.getByRole('button', { name: 'More for Street' }).click();
    await mainWindow.getByRole('menuitem', { name: 'Remove field' }).click();
    await expect(save).toHaveAttribute('aria-disabled', 'true');
    const reason = mainWindow.locator('[data-slot="form-blocked-reason"]');
    await expect(reason).toBeVisible();
    const said = await reason.innerText();

    // And the same holds when the group it sits in goes with it.
    await reloadWindow(mainWindow);
    await expect(
      mainWindow.getByRole('main').getByLabel('Collection name', {
        exact: true,
      })
    ).toHaveValue('Articles');
    await chooseFieldDefinitionGroup(mainWindow, 'Address');
    await mainWindow.getByRole('button', { name: 'More for Address' }).click();
    await mainWindow
      .getByRole('menuitem', { name: 'Remove field group' })
      .click();
    await expect(save).toHaveAttribute('aria-disabled', 'true');
    await expect(reason).toHaveText(said);
  });

  test('clears a description of a group and of a field inside one again', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const title = textFieldDefinition();
    const group = fieldDefinitionGroup({
      description: { en: 'Where the house stands' },
      fieldDefinitions: [
        textFieldDefinition({
          slug: 'street',
          label: { en: 'Street' },
          description: { en: 'The street and the number' },
          isRequired: false,
        }),
      ],
    });
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [title, group],
      entryTitleFieldDefinitionId: title.id,
    });

    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    await expect(
      mainWindow.getByRole('main').getByLabel('Collection name', {
        exact: true,
      })
    ).toHaveValue('Articles');

    const groupPane = await chooseFieldDefinitionGroup(mainWindow, 'Address');
    await groupPane.getByLabel('Description', { exact: true }).fill('');
    const streetPane = await chooseFieldDefinition(mainWindow, 'Street');
    await streetPane.getByLabel('Description', { exact: true }).fill('');

    await mainWindow.getByRole('button', { name: 'Save' }).click();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}$`)
    );
    const saved = await readCollectionViaIpc(mainWindow, {
      projectId: project.id,
      id: collection.id,
    });
    const savedGroup = saved.fieldDefinitions[1];
    if (savedGroup === undefined || 'isGroup' in savedGroup === false) {
      throw new Error('Expected the second field definition to be a group');
    }
    // Core's own canonical "no description", rather than a record of empty
    // strings, which it refuses.
    expect(savedGroup.description).toBeNull();
    expect(savedGroup.fieldDefinitions[0]?.description).toBeNull();
  });

  test('drags a field into a group, out of it and onto a group head with the keyboard', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const title = textFieldDefinition();
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        title,
        fieldDefinitionGroup({
          fieldDefinitions: [
            textFieldDefinition({
              slug: 'street',
              label: { en: 'Street' },
              isRequired: false,
            }),
          ],
        }),
        textFieldDefinition({
          slug: 'body',
          label: { en: 'Body' },
          isRequired: false,
        }),
      ],
      entryTitleFieldDefinitionId: title.id,
    });

    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    await expect(
      mainWindow.getByRole('main').getByLabel('Collection name', {
        exact: true,
      })
    ).toHaveValue('Articles');

    // A field inside a group is dragged as any other field is, out of its
    // group and into the Collection's own list, one row at a time.
    const street = await chooseFieldDefinition(mainWindow, 'Street');
    await expect(street).toBeVisible();
    const streetGrip = mainWindow.getByRole('button', {
      name: 'Drag to reorder',
    });
    await streetGrip.press('Space');
    await expect(dragAnnouncement(mainWindow)).toHaveText(
      'Picked up Street, in the field group Address, 1 of 1.'
    );
    expect(await stepDrag(mainWindow, 'ArrowDown')).toBe(
      'Street would go among the fields, 3 of 4.'
    );
    await mainWindow.keyboard.press('Escape');

    // The chosen row carries the grip, which is what a keyboard drag is
    // started from.
    await chooseFieldDefinition(mainWindow, 'Body');
    const grip = mainWindow.getByRole('button', { name: 'Drag to reorder' });
    await expect(grip).toHaveCount(1);
    await expect(grip).toHaveAttribute('aria-describedby', /.+/);
    // The instructions say how to move it, in the app's own words.
    const instructions = mainWindow.locator(
      `#${await grip.getAttribute('aria-describedby')}`
    );
    await expect(instructions).toContainText(
      'Press space or enter to pick this up.'
    );

    // Picked up, it says where it stands, by its label and in the app's words.
    await grip.press('Space');
    await expect(dragAnnouncement(mainWindow)).toHaveText(
      'Picked up Body, among the fields, 3 of 3.'
    );
    // One step is one row, which is the field inside the group, and the group
    // it would enter is marked.
    const body = mainWindow
      .locator('[data-slot="field-definition-preview"]')
      .filter({
        has: mainWindow.getByRole('button', {
          name: 'Settings of the Body field',
        }),
      });
    expect(await stepDrag(mainWindow, 'ArrowUp')).toBe(
      'Body would go in the field group Address, 1 of 2.'
    );
    await expect(
      mainWindow.locator('[data-slot="field-group-inside"]')
    ).toHaveAttribute('data-would-enter', 'true');
    // The row is drawn inside the group it would land in, which is the rows
    // there giving way to it, and what it carries is the move alone: a scale
    // would draw it at the size of what it is dragged over, not its own.
    await expect(
      mainWindow
        .locator('[data-slot="field-group-inside"]')
        .getByRole('button', { name: 'Settings of the Body field' })
    ).toBeVisible();
    expect(await body.getAttribute('style')).not.toContain('scale');
    // Escape changes nothing at all.
    await mainWindow.keyboard.press('Escape');
    await expect(dragAnnouncement(mainWindow)).toHaveText(
      'Moving Body was stopped. It stays where it was.'
    );
    await expectFieldDefinitionRows(mainWindow, [
      'Settings of the Title field',
      'Settings of the Address field group',
      'Settings of the Street field',
      'Settings of the Body field',
    ]);
    await expect(
      mainWindow.locator('[data-slot="field-group-inside"]')
    ).toHaveAttribute('data-would-enter', 'false');
    await expect(
      mainWindow
        .locator('[data-slot="field-group-inside"]')
        .getByRole('button', { name: 'Settings of the Body field' })
    ).toHaveCount(0);

    // The same drag, dropped, puts the field inside the group, and the focus
    // stays on the field that was moved.
    await grip.press('Space');
    expect(await stepDrag(mainWindow, 'ArrowUp')).toBe(
      'Body would go in the field group Address, 1 of 2.'
    );
    await mainWindow.keyboard.press('Space');
    await expectFieldDefinitionRows(mainWindow, [
      'Settings of the Title field',
      'Settings of the Address field group',
      'Settings of the Body field',
      'Settings of the Street field',
    ]);
    await expect(dragAnnouncement(mainWindow)).toHaveText(
      'Body is now in the field group Address, 1 of 2.'
    );
    await expect(grip).toBeFocused();

    // One step further is the group's head, which belongs to the Collection's
    // own list, so the field lands outside the group again.
    await grip.press('Space');
    expect(await stepDrag(mainWindow, 'ArrowUp')).toBe(
      'Body would go among the fields, 2 of 3.'
    );
    await mainWindow.keyboard.press('Space');
    await expectFieldDefinitionRows(mainWindow, [
      'Settings of the Title field',
      'Settings of the Body field',
      'Settings of the Address field group',
      'Settings of the Street field',
    ]);

    await mainWindow.getByRole('button', { name: 'Save' }).click();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}$`)
    );
    const saved = await readCollectionViaIpc(mainWindow, {
      projectId: project.id,
      id: collection.id,
    });
    expect(storedShape(saved.fieldDefinitions)).toEqual([
      'title',
      'body',
      'Address: street',
    ]);
  });

  test('drags a field into an empty group, and never a group into one', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const title = textFieldDefinition();
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        title,
        fieldDefinitionGroup({ label: { en: 'Address' } }),
        fieldDefinitionGroup({ label: { en: 'Contact' } }),
        textFieldDefinition({
          slug: 'body',
          label: { en: 'Body' },
          isRequired: false,
        }),
      ],
      entryTitleFieldDefinitionId: title.id,
    });

    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    await expect(
      mainWindow.getByRole('main').getByLabel('Collection name', {
        exact: true,
      })
    ).toHaveValue('Articles');

    // An empty group draws no row of its own, so the area its one sentence
    // stands in is what a field is dropped into.
    const address = mainWindow.getByRole('group', {
      name: 'Address',
      exact: true,
    });
    const contact = mainWindow.getByRole('group', {
      name: 'Contact',
      exact: true,
    });
    await chooseFieldDefinition(mainWindow, 'Body');
    const grip = mainWindow.getByRole('button', { name: 'Drag to reorder' });
    await grip.press('Space');
    expect(await stepDrag(mainWindow, 'ArrowUp')).toBe(
      'Body would go in the field group Contact, 1 of 1.'
    );
    // The group it would enter is marked, and it keeps its one sentence under
    // that ring, which is the whole of what an empty group shows: the row is
    // not drawn into it, since the layout that would follow and the one this
    // landing was read off disagree about what the pointer is over.
    await expect(
      contact.locator('[data-slot="field-group-inside"]')
    ).toHaveAttribute('data-would-enter', 'true');
    await expect(
      contact.getByRole('button', { name: 'Settings of the Body field' })
    ).toHaveCount(0);
    await expect(
      contact.getByText('No fields in this group yet.')
    ).toBeVisible();
    await expect(
      address.locator('[data-slot="field-group-inside"]')
    ).toHaveAttribute('data-would-enter', 'false');
    await mainWindow.keyboard.press('Space');
    await expectFieldDefinitionRows(mainWindow, [
      'Settings of the Title field',
      'Settings of the Address field group',
      'Settings of the Contact field group',
      'Settings of the Body field',
    ]);
    await expect(
      mainWindow
        .getByRole('group', { name: 'Contact', exact: true })
        .getByText('No fields in this group yet.')
    ).toHaveCount(0);

    // Stepping down into a group that holds no field steps out of it again, so
    // the place after that group is reached in the same drag. That is the step
    // the drag used to hold up on: the row drawn into the group took the area
    // it had landed on out from under the next key.
    await chooseFieldDefinition(mainWindow, 'Title');
    const titleGrip = mainWindow.getByRole('button', {
      name: 'Drag to reorder',
    });
    await titleGrip.press('Space');
    await expect(dragAnnouncement(mainWindow)).toHaveText(
      'Picked up Title, among the fields, 1 of 3.'
    );
    expect(await stepDrag(mainWindow, 'ArrowDown')).toBe(
      'Title would go in the field group Address, 1 of 1.'
    );
    expect(await stepDrag(mainWindow, 'ArrowDown')).toBe(
      'Title would go among the fields, 3 of 3.'
    );
    await mainWindow.keyboard.press('Escape');
    await expectFieldDefinitionRows(mainWindow, [
      'Settings of the Title field',
      'Settings of the Address field group',
      'Settings of the Contact field group',
      'Settings of the Body field',
    ]);

    // And from one group into another, which is one drag rather than a way out
    // and a way in.
    await chooseFieldDefinition(mainWindow, 'Body');
    await grip.press('Space');
    // Out of the group it was in first, since the head of that group is the
    // row above it and belongs to the Collection's own list.
    expect(await stepDrag(mainWindow, 'ArrowUp')).toBe(
      'Body would go among the fields, 3 of 4.'
    );
    expect(await stepDrag(mainWindow, 'ArrowUp')).toBe(
      'Body would go in the field group Address, 1 of 1.'
    );
    await mainWindow.keyboard.press('Space');
    await expectFieldDefinitionRows(mainWindow, [
      'Settings of the Title field',
      'Settings of the Address field group',
      'Settings of the Body field',
      'Settings of the Contact field group',
    ]);

    // A group is dragged among the fields and never into another group, which
    // Core would refuse.
    await chooseFieldDefinitionGroup(mainWindow, 'Contact');
    const groupGrip = mainWindow.getByRole('button', {
      name: 'Drag to reorder',
    });
    await expect(
      contact.locator('[data-slot="field-definition-group-head"]')
    ).toHaveAttribute('data-chosen', 'true');
    const groupStood = await contact.boundingBox();
    await groupGrip.press('Space');
    expect(await stepDrag(mainWindow, 'ArrowUp')).toBe(
      'Contact would go among the fields, 2 of 3.'
    );
    // A lifted group is drawn at the height it is built at, head and fields,
    // rather than squashed to whatever it is dragged over, and what it
    // carries is the move alone.
    const groupLifted = await contact.boundingBox();
    expect(Math.round(groupLifted?.height ?? 0)).toBe(
      Math.round(groupStood?.height ?? 0)
    );
    expect(await contact.getAttribute('style')).not.toContain('scale');
    await mainWindow.keyboard.press('Space');
    await expectFieldDefinitionRows(mainWindow, [
      'Settings of the Title field',
      'Settings of the Contact field group',
      'Settings of the Address field group',
      'Settings of the Body field',
    ]);

    // The pointer takes a field into an empty group the same way, and the
    // sentence under the ring is what the drop lands on. Holding a field of
    // the Collection's own list over that area used to write the drag's own
    // answers against each other until React gave up, which took the settings
    // and everything typed into them off the screen.
    await chooseFieldDefinition(mainWindow, 'Body');
    const body = mainWindow
      .locator('[data-slot="field-definition-preview"]')
      .filter({
        has: mainWindow.getByRole('button', {
          name: 'Settings of the Body field',
        }),
      });
    await holdOver(
      mainWindow,
      grip,
      body,
      contact.locator('[data-slot="field-group-inside"]')
    );
    await expect(
      contact.locator('[data-slot="field-group-inside"]')
    ).toHaveAttribute('data-would-enter', 'true');
    await expect(
      contact.getByRole('button', { name: 'Settings of the Body field' })
    ).toHaveCount(0);
    await expect(
      contact.getByText('No fields in this group yet.')
    ).toBeVisible();
    await expect(errorScreenTitle(mainWindow)).toHaveCount(0);
    await letGo(mainWindow);
    await expectFieldDefinitionRows(mainWindow, [
      'Settings of the Title field',
      'Settings of the Contact field group',
      'Settings of the Body field',
      'Settings of the Address field group',
    ]);

    // A group held over the inside of another group stays among the fields:
    // while a group is dragged nothing inside a group is a target at all, so
    // neither the pointer nor a key reaches one.
    await chooseFieldDefinitionGroup(mainWindow, 'Contact');
    const stood = await fieldDefinitionRows(mainWindow);
    await holdOver(
      mainWindow,
      groupGrip,
      contact.locator('[data-slot="field-definition-group-head"]'),
      address.locator('[data-slot="field-group-inside"]')
    );
    await expect(dragAnnouncement(mainWindow)).toContainText(
      'would go among the fields'
    );
    await expect(
      address.locator('[data-slot="field-group-inside"]')
    ).toHaveAttribute('data-would-enter', 'false');
    await expect(
      address.getByRole('button', {
        name: 'Settings of the Contact field group',
      })
    ).toHaveCount(0);
    await mainWindow.keyboard.press('Escape');
    await letGo(mainWindow);
    await expectFieldDefinitionRows(mainWindow, stood);

    await mainWindow.getByRole('button', { name: 'Save' }).click();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}$`)
    );
    const saved = await readCollectionViaIpc(mainWindow, {
      projectId: project.id,
      id: collection.id,
    });
    expect(storedShape(saved.fieldDefinitions)).toEqual([
      'title',
      'Contact: body',
      'Address: ',
    ]);
  });

  test('steps a keyboard drag out of one field group and into another at the smallest window', async ({
    electronApp,
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const title = textFieldDefinition();
    const body = textFieldDefinition({
      slug: 'body',
      label: { en: 'Body' },
      isRequired: false,
    });
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        title,
        fieldDefinitionGroup({ label: { en: 'Address' } }),
        fieldDefinitionGroup({
          label: { en: 'Contact' },
          fieldDefinitions: [body],
        }),
      ],
      entryTitleFieldDefinitionId: title.id,
    });

    // The window is pinned, because which keys of a drag scroll the pane
    // rather than move the row is the pane's own height, and the window the
    // app opens at is the runner's screen. At the smallest window the app
    // supports, the step into the group above has to scroll the pane, which is
    // the step a key used to be spent on without moving the drag anywhere.
    await resizeWindow(electronApp, mainWindow, MINIMUM_WINDOW_SIZE);
    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    await expect(
      mainWindow.getByRole('main').getByLabel('Collection name', {
        exact: true,
      })
    ).toHaveValue('Articles');

    await chooseFieldDefinition(mainWindow, 'Body');
    await mainWindow
      .getByRole('button', { name: 'Drag to reorder' })
      .press('Space');
    await expect(dragAnnouncement(mainWindow)).toHaveText(
      'Picked up Body, in the field group Contact, 1 of 1.'
    );
    // Out of the group it was in, onto the head of that group, which belongs
    // to the Collection's own list.
    expect(await stepDrag(mainWindow, 'ArrowUp')).toBe(
      'Body would go among the fields, 3 of 4.'
    );
    // And into the group above it, which the pane scrolls for.
    expect(await stepDrag(mainWindow, 'ArrowUp')).toBe(
      'Body would go in the field group Address, 1 of 1.'
    );
    await mainWindow.keyboard.press('Space');
    await expectFieldDefinitionRows(mainWindow, [
      'Settings of the Title field',
      'Settings of the Address field group',
      'Settings of the Body field',
      'Settings of the Contact field group',
    ]);

    await mainWindow.getByRole('button', { name: 'Save' }).click();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}$`)
    );
    const stored = await readCollectionViaIpc(mainWindow, {
      projectId: project.id,
      id: collection.id,
    });
    expect(storedShape(stored.fieldDefinitions)).toEqual([
      'title',
      'Address: body',
      'Contact: ',
    ]);
  });

  test('drags a field group with the fields inside it to another place', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const title = textFieldDefinition();
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        title,
        fieldDefinitionGroup({
          fieldDefinitions: [
            textFieldDefinition({
              slug: 'street',
              label: { en: 'Street' },
              isRequired: false,
            }),
            textFieldDefinition({
              slug: 'city',
              label: { en: 'City' },
              isRequired: false,
            }),
          ],
        }),
        textFieldDefinition({
          slug: 'body',
          label: { en: 'Body' },
          isRequired: false,
        }),
      ],
      entryTitleFieldDefinitionId: title.id,
    });

    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    await expect(
      mainWindow.getByRole('main').getByLabel('Collection name', {
        exact: true,
      })
    ).toHaveValue('Articles');

    // A group is one row of the Collection's own list, however many fields
    // stand inside it, so one key is one row and every place is reachable.
    await chooseFieldDefinitionGroup(mainWindow, 'Address');
    const grip = mainWindow.getByRole('button', { name: 'Drag to reorder' });
    await grip.press('Space');
    await expect(dragAnnouncement(mainWindow)).toHaveText(
      'Picked up Address, among the fields, 2 of 3.'
    );
    expect(await stepDrag(mainWindow, 'ArrowUp')).toBe(
      'Address would go among the fields, 1 of 3.'
    );
    await mainWindow.keyboard.press('Space');
    await expectFieldDefinitionRows(mainWindow, [
      'Settings of the Address field group',
      'Settings of the Street field',
      'Settings of the City field',
      'Settings of the Title field',
      'Settings of the Body field',
    ]);

    // And back down the list, one row per key, to its last place.
    await grip.press('Space');
    expect([
      await stepDrag(mainWindow, 'ArrowDown'),
      await stepDrag(mainWindow, 'ArrowDown'),
    ]).toEqual([
      'Address would go among the fields, 2 of 3.',
      'Address would go among the fields, 3 of 3.',
    ]);
    await mainWindow.keyboard.press('Space');
    await expectFieldDefinitionRows(mainWindow, [
      'Settings of the Title field',
      'Settings of the Body field',
      'Settings of the Address field group',
      'Settings of the Street field',
      'Settings of the City field',
    ]);

    // The pointer takes it the same way, above the row before it.
    const from = await grip.boundingBox();
    const onto = await mainWindow
      .getByRole('button', { name: 'Settings of the Title field' })
      .boundingBox();
    if (from === null || onto === null) {
      throw new Error('Expected the grip and the row it is dragged onto');
    }
    await mainWindow.mouse.move(
      from.x + from.width / 2,
      from.y + from.height / 2
    );
    await mainWindow.mouse.down();
    await mainWindow.mouse.move(
      onto.x + onto.width / 2,
      onto.y + onto.height / 2,
      { steps: 14 }
    );
    await letGo(mainWindow);
    await expectFieldDefinitionRows(mainWindow, [
      'Settings of the Address field group',
      'Settings of the Street field',
      'Settings of the City field',
      'Settings of the Title field',
      'Settings of the Body field',
    ]);

    await mainWindow.getByRole('button', { name: 'Save' }).click();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}$`)
    );
    const saved = await readCollectionViaIpc(mainWindow, {
      projectId: project.id,
      id: collection.id,
    });
    expect(storedShape(saved.fieldDefinitions)).toEqual([
      'Address: street, city',
      'title',
      'body',
    ]);
  });

  test('steps one row per arrow key of a keyboard drag', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const title = textFieldDefinition();
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        title,
        ...['Two', 'Three', 'Four'].map((label) =>
          textFieldDefinition({
            slug: label.toLowerCase(),
            label: { en: label },
            isRequired: false,
          })
        ),
      ],
      entryTitleFieldDefinitionId: title.id,
    });

    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    await expect(
      mainWindow.getByRole('main').getByLabel('Collection name', {
        exact: true,
      })
    ).toHaveValue('Articles');

    await chooseFieldDefinition(mainWindow, 'Four');
    const grip = mainWindow.getByRole('button', { name: 'Drag to reorder' });
    await grip.press('Space');
    await expect(dragAnnouncement(mainWindow)).toHaveText(
      'Picked up Four, among the fields, 4 of 4.'
    );
    // One key is one row of the list, which is what the sortable's own
    // coordinates answer. A step of so many pixels would say nothing about the
    // list the row is in, and the pane scrolling along costs no key either.
    expect([
      await stepDrag(mainWindow, 'ArrowUp'),
      await stepDrag(mainWindow, 'ArrowUp'),
      await stepDrag(mainWindow, 'ArrowUp'),
    ]).toEqual([
      'Four would go among the fields, 3 of 4.',
      'Four would go among the fields, 2 of 4.',
      'Four would go among the fields, 1 of 4.',
    ]);
    // And the same back down, one row per key.
    expect([
      await stepDrag(mainWindow, 'ArrowDown'),
      await stepDrag(mainWindow, 'ArrowDown'),
    ]).toEqual([
      'Four would go among the fields, 2 of 4.',
      'Four would go among the fields, 3 of 4.',
    ]);
    await mainWindow.keyboard.press('Space');
    await expectFieldDefinitionRows(mainWindow, [
      'Settings of the Title field',
      'Settings of the Two field',
      'Settings of the Four field',
      'Settings of the Three field',
    ]);
  });

  test('drags a field to another place with the pointer', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const title = textFieldDefinition();
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        title,
        fieldDefinitionGroup({
          fieldDefinitions: [
            textFieldDefinition({
              slug: 'street',
              label: { en: 'Street' },
              isRequired: false,
            }),
          ],
        }),
        textFieldDefinition({
          slug: 'body',
          label: { en: 'Body' },
          isRequired: false,
        }),
      ],
      entryTitleFieldDefinitionId: title.id,
    });

    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    await expect(
      mainWindow.getByRole('main').getByLabel('Collection name', {
        exact: true,
      })
    ).toHaveValue('Articles');

    await chooseFieldDefinition(mainWindow, 'Body');
    const grip = mainWindow.getByRole('button', { name: 'Drag to reorder' });
    const body = mainWindow
      .locator('[data-slot="field-definition-preview"]')
      .filter({
        has: mainWindow.getByRole('button', {
          name: 'Settings of the Body field',
        }),
      });
    const from = await grip.boundingBox();
    const onto = await mainWindow
      .getByRole('button', { name: 'Settings of the Street field' })
      .boundingBox();
    if (from === null || onto === null) {
      throw new Error('Expected the grip and the row it is dragged onto');
    }
    await mainWindow.mouse.move(
      from.x + from.width / 2,
      from.y + from.height / 2
    );
    await mainWindow.mouse.down();
    await mainWindow.mouse.move(
      onto.x + onto.width / 2,
      onto.y + onto.height / 2,
      { steps: 12 }
    );
    await expect(
      mainWindow.locator('[data-slot="field-group-inside"]')
    ).toHaveAttribute('data-would-enter', 'true');
    // Under the pointer the row carries the move alone too, so it is drawn at
    // the size it stands at rather than at the size of what it is over.
    expect(await body.getAttribute('style')).not.toContain('scale');
    await letGo(mainWindow);

    await expectFieldDefinitionRows(mainWindow, [
      'Settings of the Title field',
      'Settings of the Address field group',
      'Settings of the Body field',
      'Settings of the Street field',
    ]);

    await mainWindow.getByRole('button', { name: 'Save' }).click();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}$`)
    );
    const saved = await readCollectionViaIpc(mainWindow, {
      projectId: project.id,
      id: collection.id,
    });
    expect(storedShape(saved.fieldDefinitions)).toEqual([
      'title',
      'Address: body, street',
    ]);
  });

  test('moves a row that gives way in 200 ms, and stands it still where less motion was asked for', async ({
    mainWindow,
  }) => {
    await mainWindow.emulateMedia({ reducedMotion: 'no-preference' });
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const title = textFieldDefinition();
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        title,
        textFieldDefinition({
          slug: 'body',
          label: { en: 'Body' },
          isRequired: false,
        }),
      ],
      entryTitleFieldDefinitionId: title.id,
    });

    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    await expect(
      mainWindow.getByRole('main').getByLabel('Collection name', {
        exact: true,
      })
    ).toHaveValue('Articles');

    await chooseFieldDefinition(mainWindow, 'Body');
    const grip = mainWindow.getByRole('button', { name: 'Drag to reorder' });
    // The row the dragged field is stepped over, which is the one that gives
    // way to it.
    const givesWay = mainWindow
      .locator('[data-slot="field-definition-preview"]')
      .first();

    // It moves out of the way in the 200 ms ci rules, which dnd-kit writes on
    // the row itself.
    await grip.press('Space');
    expect(await stepDrag(mainWindow, 'ArrowUp')).toBe(
      'Body would go among the fields, 1 of 2.'
    );
    await expect(givesWay).not.toHaveCSS('transform', 'none');
    await expect(givesWay).toHaveCSS('transition-property', 'transform');
    await expect(givesWay).toHaveCSS('transition-duration', '0.2s');
    await mainWindow.keyboard.press('Escape');

    // Where less motion was asked for it stands where it ends up at once, so
    // the row is given way to with no transition on it at all.
    await mainWindow.emulateMedia({ reducedMotion: 'reduce' });
    await grip.press('Space');
    expect(await stepDrag(mainWindow, 'ArrowUp')).toBe(
      'Body would go among the fields, 1 of 2.'
    );
    await expect(givesWay).not.toHaveCSS('transform', 'none');
    await expect(givesWay).toHaveCSS('transition-property', 'all');
    await expect(givesWay).toHaveCSS('transition-duration', '0s');
    await mainWindow.keyboard.press('Escape');
  });

  test('follows each edit in the preview and keeps the field its id', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        textFieldDefinition({ min: null, max: 80, inputWidth: '12' }),
      ],
    });
    const stored = collection.fieldDefinitions[0];
    if (stored === undefined) {
      throw new Error('The Collection was created without a field');
    }

    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    const pane = await chooseFieldDefinition(mainWindow, 'Title');
    // What the field says about itself before the edit, read off its preview.
    await expect(
      mainWindow.getByRole('main').getByText('Required, up to 80 characters')
    ).toBeVisible();

    await pane.getByLabel('Label', { exact: true }).fill('Headline');
    await pane.getByLabel('Maximum', { exact: true }).fill('120');
    await pane.getByRole('checkbox', { name: 'Required' }).click();

    // The preview follows every one of them, without a save.
    await expect(
      mainWindow.getByRole('button', { name: 'Settings of the Headline field' })
    ).toBeVisible();
    await expect(
      mainWindow.getByRole('main').getByText('Up to 120 characters')
    ).toBeVisible();

    await mainWindow.getByRole('button', { name: 'Save' }).click();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}$`)
    );
    const saved = await readCollectionViaIpc(mainWindow, {
      projectId: project.id,
      id: collection.id,
    });
    const after = saved.fieldDefinitions[0];
    expect(after?.id).toBe(stored.id);
    expect(after?.label.en).toBe('Headline');
  });

  test('saves a renamed slug and a looser rule, and the Values reach every Entry', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [textFieldDefinition({ max: 80 })],
    });
    const entry = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: { title: stringValue({ en: 'Launch day' }) },
    });

    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    const pane = await chooseFieldDefinition(mainWindow, 'Title');
    await pane.getByLabel('Label', { exact: true }).fill('Headline');
    await pane.getByLabel('Slug', { exact: true }).fill('headline');
    await pane.getByLabel('Maximum', { exact: true }).fill('400');
    await mainWindow.getByRole('button', { name: 'Save' }).click();

    // Core carries all three out on its own, so the save goes through.
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}$`)
    );
    // The Value moved to the new slug rather than being dropped, which is what
    // keeping the field's id buys.
    await navigateToEntryUpdate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      entryId: entry.id,
    });
    await expect(mainWindow.getByLabel('Headline')).toHaveValue('Launch day');
  });

  test('changes a field to another type the stored Values pass', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    // A second one-line field titles the Entries, so the field this test
    // retypes is not the one the Collection is named by: a Collection whose
    // chosen field becomes a type that cannot title an Entry is not saved at
    // all.
    const naming = textFieldDefinition({
      slug: 'headline',
      label: { en: 'Headline' },
      isRequired: false,
    });
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [textFieldDefinition(), naming],
      entryTitleFieldDefinitionId: naming.id,
    });
    const stored = collection.fieldDefinitions[0];
    const entry = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({ en: 'Launch day' }),
        headline: stringValue({ en: 'Launch' }),
      },
    });

    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    const pane = await chooseFieldDefinition(mainWindow, 'Title');
    await pane.getByRole('combobox', { name: 'Type' }).click();
    await mainWindow
      .getByRole('option', { name: 'textarea', exact: true })
      .click();

    // The field keeps its label and its slug across the type change, so the
    // pane is still about the same field.
    await expect(pane.getByLabel('Label', { exact: true })).toHaveValue(
      'Title'
    );
    await expect(pane.getByLabel('Slug', { exact: true })).toHaveValue('title');

    await mainWindow.getByRole('button', { name: 'Save' }).click();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}$`)
    );
    const saved = await readCollectionViaIpc(mainWindow, {
      projectId: project.id,
      id: collection.id,
    });
    const changed = flattenFieldDefinitions(saved.fieldDefinitions)[0];
    expect(changed?.fieldType).toBe('textarea');
    // The same field, with the Value it held.
    expect(changed?.id).toBe(stored?.id);
    await navigateToEntryUpdate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      entryId: entry.id,
    });
    await expect(mainWindow.getByLabel('Title')).toHaveValue('Launch day');
  });

  /**
   * A Collection whose Entry holds a Value in a field that is about to go, with
   * the settings open and that field removed from the form, which is the state
   * Save is refused in.
   */
  async function removeSubtitleOf(mainWindow: Page): Promise<{
    project: Project;
    collection: Collection;
    entry: Entry;
  }> {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        textFieldDefinition(),
        textFieldDefinition({
          slug: 'subtitle',
          label: { en: 'Subtitle' },
          isRequired: false,
        }),
      ],
    });
    const entry = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({ en: 'Launch day' }),
        subtitle: stringValue({ en: 'What ships today' }),
      },
    });

    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    await chooseFieldDefinition(mainWindow, 'Subtitle');
    await mainWindow.getByRole('button', { name: 'More for Subtitle' }).click();
    await mainWindow.getByRole('menuitem', { name: 'Remove field' }).click();

    return { project, collection, entry };
  }

  test('names what removing a field would delete, by Entry title, and applies it once confirmed', async ({
    mainWindow,
  }) => {
    const { project, collection, entry } = await removeSubtitleOf(mainWindow);

    await mainWindow.getByRole('button', { name: 'Save' }).click();

    // One dialog, answered in place rather than on the error screen: the
    // question names the Collection, the sentence what the change does.
    const dialog = mainWindow.getByRole('dialog');
    await expect(
      dialog.getByRole('heading', {
        name: 'Save the changes to the Articles Collection?',
      })
    ).toBeVisible();
    await expect(dialog.locator('[data-slot="dialog-description"]')).toHaveText(
      'Removing Subtitle deletes its Value from 1 Entry.'
    );

    // What would be lost, by the Entry's own title with a link to it, never by
    // its id, with the Value struck through and said in words beside the line.
    const lost = dialog.getByRole('listitem').filter({ hasText: 'Subtitle' });
    await expect(lost.getByRole('link', { name: 'Launch day' })).toBeVisible();
    await expect(lost).not.toContainText(entry.id);
    // Read out with the Value, so what the line through it means is said in
    // words too. An `sr-only` element keeps a box of its own, which is what
    // tells it from one that is hidden from everybody.
    await expect(lost.getByText('Would be lost:')).toBeVisible();
    await expect(lost.locator('s')).toHaveText('What ships today');

    // Nothing is written until the red button that names the loss is pressed.
    const stillStored = await readEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      id: entry.id,
    });
    expect(stillStored.values['subtitle']).toBeDefined();

    await dialog
      .getByRole('button', { name: 'Remove Subtitle from 1 Entry' })
      .click();

    // The change went in, so the page leaves for the Collection, the stored
    // Collection no longer declares the field and the Entry no longer holds it.
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}$`)
    );
    const saved = await readCollectionViaIpc(mainWindow, {
      projectId: project.id,
      id: collection.id,
    });
    expect(
      flattenFieldDefinitions(saved.fieldDefinitions).map((found) => found.slug)
    ).toEqual(['title']);
    const storedEntry = await readEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      id: entry.id,
    });
    expect(storedEntry.values['subtitle']).toBeUndefined();
  });

  test('changes nothing when the dialog of a refused change is cancelled', async ({
    mainWindow,
  }) => {
    const { project, collection, entry } = await removeSubtitleOf(mainWindow);

    await mainWindow.getByRole('button', { name: 'Save' }).click();
    const dialog = mainWindow.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel' }).click();

    // The dialog is gone and the settings are still open, so nothing was
    // saved and nothing was lost of what was typed.
    await expect(dialog).toHaveCount(0);
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}/update$`)
    );
    await expect(
      mainWindow.getByRole('button', { name: 'Settings of the Subtitle field' })
    ).toHaveCount(0);

    // Leaving any other way asks first, since the change is still unsaved.
    await projectSidebar(mainWindow)
      .getByRole('link', { name: 'Dashboard' })
      .click();
    const discard = mainWindow.locator('[data-slot="discard-changes-dialog"]');
    await expect(
      discard.getByRole('heading', {
        name: 'Discard your changes to Settings of the Articles Collection?',
      })
    ).toBeVisible();
    await discard.getByRole('button', { name: 'Keep editing' }).click();

    // The Project got no commit for the refused update. Both are looked for in
    // the main panel, because the Project's sidebar carries a Create Collection
    // link of its own.
    await navigateToHistory(mainWindow, project.id);
    await expect(
      mainPanel(mainWindow).getByRole('link', { name: /added a Collection/i })
    ).toBeVisible();
    await expect(
      mainPanel(mainWindow).getByRole('link', { name: /changed a Collection/i })
    ).toHaveCount(0);

    // Routing there reloaded the renderer, so the Entry form re-reads from
    // Core: the field is still there and still holds its Value.
    await navigateToEntryUpdate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      entryId: entry.id,
    });
    await expect(mainWindow.getByLabel('Subtitle')).toHaveValue(
      'What ships today'
    );
  });

  test('keeps the unsaved settings while an Entry the dialog names is opened', async ({
    mainWindow,
  }) => {
    const { collection } = await removeSubtitleOf(mainWindow);

    await mainWindow.getByRole('button', { name: 'Save' }).click();
    const dialog = mainWindow.getByRole('dialog');
    await dialog.getByRole('link', { name: 'Launch day' }).click();

    // The link leads straight to the Entry, without asking about the changes:
    // they are kept rather than lost.
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}/[^/]+/update`)
    );
    await expect(mainWindow.getByRole('alertdialog')).toHaveCount(0);
    await expect(mainWindow.getByLabel('Subtitle')).toHaveValue(
      'What ships today'
    );

    // Coming back through the app, which is how the person gets back: the way
    // the suite arranges a route boots the window, and nothing of what was
    // typed survives a boot, which is what the question before closing the
    // window is for.
    await mainWindow
      .getByRole('link', { name: 'Settings of the Articles Collection' })
      .click();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}/update`)
    );

    // The settings stand as they were left, with the field still removed and
    // Save there to press.
    await expect(
      mainWindow.getByRole('button', { name: 'Settings of the Title field' })
    ).toBeVisible();
    await expect(
      mainWindow.getByRole('button', { name: 'Settings of the Subtitle field' })
    ).toHaveCount(0);
    await expect(
      mainWindow.getByRole('button', { name: 'Save' })
    ).toBeEnabled();

    // And pressing it asks again, since the same change is still refused.
    await mainWindow.getByRole('button', { name: 'Save' }).click();
    await expect(
      dialog.getByRole('button', { name: 'Remove Subtitle from 1 Entry' })
    ).toBeVisible();
  });

  test('leaves the unsaved settings in the Project they were left in, while another Project holds the same Collection', async ({
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    // A second Project, named so the switcher between them is unambiguous.
    const other = await createProjectViaIpc(mainWindow, {
      name: 'Other Project',
    });
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        textFieldDefinition(),
        textFieldDefinition({
          slug: 'subtitle',
          label: { en: 'Subtitle' },
          isRequired: false,
        }),
      ],
    });
    await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({ en: 'Launch day' }),
        subtitle: stringValue({ en: 'What ships today' }),
      },
    });
    // The same Collection in the other Project, id for id, which is what a
    // Project built from a Contract holds. Core gives every Collection it
    // creates an id of its own, so the file is copied where Core keeps it.
    const projects = join(testDataDirs(testInfo).dataDir, 'projects');
    const copiedInto = join(projects, other.id, 'collections', collection.id);
    mkdirSync(copiedInto, { recursive: true });
    copyFileSync(
      join(
        projects,
        project.id,
        'collections',
        collection.id,
        'collection.json'
      ),
      join(copiedInto, 'collection.json')
    );

    // The Articles settings of the first Project keep what nobody saved, which
    // is what following the dialog's link to an Entry does.
    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    await chooseFieldDefinition(mainWindow, 'Subtitle');
    await mainWindow.getByRole('button', { name: 'More for Subtitle' }).click();
    await mainWindow.getByRole('menuitem', { name: 'Remove field' }).click();
    await mainWindow.getByRole('button', { name: 'Save' }).click();
    await mainWindow
      .getByRole('dialog')
      .getByRole('link', { name: 'Launch day' })
      .click();
    await expect(mainWindow).toHaveURL(
      new RegExp(
        `#/projects/${project.id}/collections/${collection.id}/[^/]+/update`
      )
    );

    // Through the app into the other Project, which is the way somebody
    // reaches the same Collection while that draft is still kept.
    await openCollectionSettingsOf(mainWindow, {
      from: 'Test Project',
      to: 'Other Project',
    });
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/${other.id}/collections/${collection.id}/update$`)
    );

    // They open on the Collection as this Project holds it, with the field the
    // other Project's draft removed still there and nothing left unsaved.
    await expect(
      mainWindow.getByRole('button', { name: 'Settings of the Subtitle field' })
    ).toBeVisible();
    await expect(
      mainWindow.getByRole('button', { name: 'Save' })
    ).toHaveAttribute('aria-disabled', 'true');

    // And back in the Project the draft was left in, the same way, where it
    // comes back as it was left: the field removed and Save there to press.
    await openCollectionSettingsOf(mainWindow, {
      from: 'Other Project',
      to: 'Test Project',
    });
    await expect(mainWindow).toHaveURL(
      new RegExp(
        `#/projects/${project.id}/collections/${collection.id}/update$`
      )
    );
    await expect(
      mainWindow.getByRole('button', { name: 'Settings of the Title field' })
    ).toBeVisible();
    await expect(
      mainWindow.getByRole('button', { name: 'Settings of the Subtitle field' })
    ).toHaveCount(0);
    await expect(
      mainWindow.getByRole('button', { name: 'Save' })
    ).toBeEnabled();

    // Neither Project was written, so the draft is still a draft in both.
    const storedHere = await readCollectionViaIpc(mainWindow, {
      projectId: project.id,
      id: collection.id,
    });
    expect(
      flattenFieldDefinitions(storedHere.fieldDefinitions).map(
        (fieldDefinition) => fieldDefinition.slug
      )
    ).toEqual(['title', 'subtitle']);
    const storedThere = await readCollectionViaIpc(mainWindow, {
      projectId: other.id,
      id: collection.id,
    });
    expect(
      flattenFieldDefinitions(storedThere.fieldDefinitions).map(
        (fieldDefinition) => fieldDefinition.slug
      )
    ).toEqual(['title', 'subtitle']);
  });

  /**
   * Switch the window to another Project through the card's switcher and open
   * the Articles settings there, which is how somebody walks from one Project
   * to the Collection of the same id in the next.
   *
   * Through the app rather than by routing, because the way the suite arranges
   * a route boots the window, and a boot keeps nothing.
   */
  async function openCollectionSettingsOf(
    mainWindow: Page,
    projects: { from: string; to: string }
  ): Promise<void> {
    await projectCard(mainWindow)
      .getByRole('button', { name: projects.from })
      .click();
    await mainWindow.getByRole('menuitem', { name: projects.to }).click();
    await waitForProjectCard(mainWindow, projects.to);
    await projectSidebar(mainWindow)
      .getByRole('link', { name: /^Articles/ })
      .click();
    await mainWindow
      .getByRole('link', { name: 'Settings of the Articles Collection' })
      .click();
  }

  test('saves the Collection on screen while another one holds unsaved settings', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const articles = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        textFieldDefinition(),
        textFieldDefinition({
          slug: 'subtitle',
          label: { en: 'Subtitle' },
          isRequired: false,
        }),
      ],
    });
    await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: articles.id,
      values: {
        title: stringValue({ en: 'Launch day' }),
        subtitle: stringValue({ en: 'What ships today' }),
      },
    });
    // A second Collection of the same Project, with a name and a field of its
    // own, so what is on screen is told apart from what the other one holds.
    const authors = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      name: { singular: { en: 'Author' }, plural: { en: 'Authors' } },
      description: { en: 'Who writes here' },
      slug: { singular: 'author', plural: 'authors' },
      fieldDefinitions: [
        textFieldDefinition({ slug: 'biography', label: { en: 'Biography' } }),
      ],
    });

    // The Articles settings keep what nobody saved, which is what following the
    // dialog's link to an Entry does.
    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: articles.id,
    });
    await chooseFieldDefinition(mainWindow, 'Subtitle');
    await mainWindow.getByRole('button', { name: 'More for Subtitle' }).click();
    await mainWindow.getByRole('menuitem', { name: 'Remove field' }).click();
    await mainWindow.getByRole('button', { name: 'Save' }).click();
    await mainWindow
      .getByRole('dialog')
      .getByRole('link', { name: 'Launch day' })
      .click();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${articles.id}/[^/]+/update`)
    );

    // Through the app to the other Collection's settings, which is the way
    // somebody gets there while that draft is still kept.
    await projectSidebar(mainWindow)
      .getByRole('link', { name: /^Authors/ })
      .click();
    await mainWindow
      .getByRole('link', { name: 'Settings of the Authors Collection' })
      .click();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${authors.id}/update$`)
    );

    // They open on their own name and their own fields, never on what the
    // other Collection kept.
    const settings = mainWindow.getByRole('main');
    await expect(
      settings.getByLabel('Collection name', { exact: true })
    ).toHaveValue('Authors');
    await expect(
      mainWindow.getByRole('button', {
        name: 'Settings of the Biography field',
      })
    ).toBeVisible();
    await expect(
      mainWindow.getByRole('button', { name: 'Settings of the Title field' })
    ).toHaveCount(0);

    // And saving them changes this Collection alone: it keeps its own field,
    // while the one that kept a draft still holds both of its own, the field
    // that draft removed included.
    await settings
      .getByLabel('Description', { exact: true })
      .fill('Who writes here, by name');
    await mainWindow.getByRole('button', { name: 'Save' }).click();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${authors.id}$`)
    );
    const savedAuthors = await readCollectionViaIpc(mainWindow, {
      projectId: project.id,
      id: authors.id,
    });
    expect(savedAuthors.description.en).toBe('Who writes here, by name');
    expect(
      flattenFieldDefinitions(savedAuthors.fieldDefinitions).map(
        (fieldDefinition) => fieldDefinition.slug
      )
    ).toEqual(['biography']);
    const storedArticles = await readCollectionViaIpc(mainWindow, {
      projectId: project.id,
      id: articles.id,
    });
    expect(
      flattenFieldDefinitions(storedArticles.fieldDefinitions).map(
        (fieldDefinition) => fieldDefinition.slug
      )
    ).toEqual(['title', 'subtitle']);
  });

  test('keeps the buttons of a refused change in view at the smallest window, in light and in dark mode', async ({
    electronApp,
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        textFieldDefinition(),
        textFieldDefinition({
          slug: 'subtitle',
          label: { en: 'Subtitle' },
          isRequired: false,
        }),
      ],
    });
    // Enough Entries for the list of what would go to be longer than the
    // dialog at the smallest window, which is what the body has to scroll.
    for (let number = 1; number <= 20; number++) {
      await createEntryViaIpc(mainWindow, {
        projectId: project.id,
        collectionId: collection.id,
        values: {
          title: stringValue({ en: `Opening hours ${String(number)}` }),
          subtitle: stringValue({ en: 'What ships today' }),
        },
      });
    }

    for (const theme of ['light', 'dark'] as const) {
      // The theme is put on first, since it is applied through the app's own
      // provider and reloads the renderer, which closes the dialog again.
      await setTheme(mainWindow, theme);
      await resizeWindow(electronApp, mainWindow, MINIMUM_WINDOW_SIZE);
      await navigateToCollectionSettings(mainWindow, {
        projectId: project.id,
        collectionId: collection.id,
      });
      await chooseFieldDefinition(mainWindow, 'Subtitle');
      await mainWindow
        .getByRole('button', { name: 'More for Subtitle' })
        .click();
      await mainWindow.getByRole('menuitem', { name: 'Remove field' }).click();
      const save = mainWindow.getByRole('button', { name: 'Save' });
      await save.click();

      const dialog = mainWindow.getByRole('dialog');
      await expect(
        dialog.getByRole('button', { name: 'Remove Subtitle from 20 Entries' })
      ).toBeVisible();
      await waitForLayout(mainWindow);

      const measured = await mainWindow.evaluate(() => {
        const content = document.querySelector('[data-slot="dialog-content"]');
        const body = document.querySelector(
          '[data-slot="dialog-body"] [data-slot="scroll-area-viewport"]'
        );
        const footer = document.querySelector('[data-slot="dialog-footer"]');
        if (content === null || body === null || footer === null) {
          throw new Error('The dialog did not draw its body and its buttons');
        }

        return {
          window: window.innerHeight,
          dialog: content.getBoundingClientRect().bottom,
          footer: footer.getBoundingClientRect().bottom,
          scrolls: body.scrollHeight > body.clientHeight,
        };
      });

      // The body is what scrolls, so the buttons stand inside the window
      // rather than below its edge. Each edge is read as a fraction, which an
      // edge that lands on a whole pixel comes back as too, so each budget
      // carries the same half pixel the reads of a dialog's edges do.
      const subPixel = 0.5;
      expect(measured.scrolls, theme).toBe(true);
      expect(measured.footer, theme).toBeLessThanOrEqual(
        measured.window + subPixel
      );
      expect(measured.dialog, theme).toBeLessThanOrEqual(
        measured.window + subPixel
      );

      // Focus went into the dialog, and Cancel hands it back to the button it
      // was opened from.
      expect(
        await mainWindow.evaluate(
          () =>
            document.activeElement?.closest('[data-slot="dialog-content"]') !==
            null
        ),
        theme
      ).toBe(true);
      await dialog.getByRole('button', { name: 'Cancel' }).click();
      await expect(save).toBeFocused();
    }
  });

  test('names what narrowing a field would strip, and applies it once confirmed', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const teaser = await createComponentViaIpc(mainWindow, {
      projectId: project.id,
    });
    const quote = await createComponentViaIpc(mainWindow, {
      projectId: project.id,
      name: { en: 'Quote' },
      slug: 'quote',
      fieldDefinitions: [
        textFieldDefinition({ slug: 'line', label: { en: 'Line' } }),
      ],
    });
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        textFieldDefinition(),
        dynamicFieldDefinition({ ofComponents: [teaser.id, quote.id] }),
      ],
    });
    const entry = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({ en: 'Launch day' }),
        sections: componentValue([
          {
            componentId: quote.id,
            values: { line: stringValue({ en: 'Ship it' }) },
          },
        ]),
      },
    });

    // Taking the Quote out of what the field allows strips the section built
    // from it, which only Core knows about, so the row reads what it says.
    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    const sections = await chooseFieldDefinition(mainWindow, 'Sections');
    await sections
      .getByRole('button', { name: 'Remove Quote from Allowed Components' })
      .click();
    await mainWindow.getByRole('button', { name: 'Save' }).click();

    const dialog = mainWindow.getByRole('dialog');
    const lost = dialog.getByRole('listitem').filter({ hasText: 'Sections' });
    await expect(lost.getByRole('link', { name: 'Launch day' })).toBeVisible();
    await expect(lost.locator('s')).toHaveText('1 section');

    await dialog
      .getByRole('button', { name: 'Delete 1 Value from 1 Entry' })
      .click();

    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}$`)
    );
    const storedEntry = await readEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      id: entry.id,
    });
    expect(storedEntry.values['sections']?.content).toEqual([]);
  });

  test('fills in the Value an Entry needs in the dialog, and saves once it is filled', async ({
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
      values: { title: stringValue({ en: 'Launch day' }) },
    });

    // A field that is required and has no default cannot be filled in by Core,
    // so it asks for a Value per Entry.
    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    await addFieldDefinition(mainWindow, { label: 'Author' });
    await mainWindow.getByRole('button', { name: 'Save' }).click();

    const dialog = mainWindow.getByRole('dialog');
    await expect(dialog.locator('[data-slot="dialog-description"]')).toHaveText(
      'Author needs a Value in 1 Entry.'
    );
    // Nothing would be lost, so the button is the primary Save, and it waits
    // until the Value is there, with the field saying so.
    const save = dialog.getByRole('button', { name: 'Save' });
    await expect(save).toBeDisabled();
    await expect(
      dialog.getByText("Missing, so the changes can't be saved yet")
    ).toBeVisible();
    // Said in words with the warning icon beside them, so neither the color
    // nor the icon carries it alone.
    await expect(
      dialog.locator('[data-slot="field-warning"] svg').first()
    ).toBeVisible();
    await expect(dialog.getByText('English is missing 1 Value')).toBeVisible();

    // The field stands under the Entry it belongs to, named by its title with
    // a link to it, and is filled in right there.
    const field = dialog.getByLabel('Author in Launch day', { exact: true });
    await expect(
      dialog.getByRole('link', { name: 'Launch day' })
    ).toBeVisible();
    await field.fill('Mara Klein');
    await expect(save).toBeEnabled();
    await save.click();

    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}$`)
    );
    const storedEntry = await readEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      id: entry.id,
    });
    expect(storedEntry.values['author']?.content).toEqual({
      en: 'Mara Klein',
    });
  });

  test('waits for the Value a save that also deletes one needs, and applies both at once', async ({
    mainWindow,
  }) => {
    const { project, collection, entry } = await removeSubtitleOf(mainWindow);

    // One save with both halves at once: Subtitle goes, and an Author that is
    // required and has no default leaves the same Entry without a Value.
    await addFieldDefinition(mainWindow, { label: 'Author' });
    await mainWindow.getByRole('button', { name: 'Save' }).click();

    const dialog = mainWindow.getByRole('dialog');
    await expect(dialog.locator('[data-slot="dialog-description"]')).toHaveText(
      'Removing Subtitle deletes its Value from 1 Entry. Author needs a Value in 1 Entry.'
    );

    // The red button names the loss and, like Save, waits until the Value the
    // same change needs is filled in.
    const apply = dialog.getByRole('button', {
      name: 'Remove Subtitle from 1 Entry',
    });
    await expect(apply).toBeDisabled();
    await expect(dialog.getByText('English is missing 1 Value')).toBeVisible();

    // It still takes a click, since it is `aria-disabled` rather than
    // `disabled`, and the press writes nothing.
    await apply.click({ force: true });
    await expect(dialog).toBeVisible();
    const untouched = await readEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      id: entry.id,
    });
    expect(untouched.values['subtitle']).toBeDefined();

    // Once the Value is there, one press carries the loss and the Value.
    await dialog
      .getByLabel('Author in Launch day', { exact: true })
      .fill('Mara Klein');
    await expect(apply).toBeEnabled();
    await apply.click();

    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}$`)
    );
    const applied = await readEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      id: entry.id,
    });
    expect(applied.values['subtitle']).toBeUndefined();
    expect(applied.values['author']?.content).toEqual({ en: 'Mara Klein' });
  });

  test('asks for the Value a refused change needs in every language of the Project', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    await addProjectLanguageViaIpc(mainWindow, project, 'de');
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      name: {
        singular: { en: 'Article', de: 'Artikel' },
        plural: { en: 'Articles', de: 'Artikel' },
      },
      description: { en: 'The articles', de: 'Die Artikel' },
      fieldDefinitions: [
        textFieldDefinition({ label: { en: 'Title', de: 'Titel' } }),
      ],
    });
    const entry = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({ en: 'Launch day', de: 'Starttag' }),
      },
    });

    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    const pane = await addFieldDefinition(mainWindow, { label: 'Author' });
    // A label in every language of the Project, so what blocks the save is
    // the Value the change needs rather than a label it is missing.
    await chooseLanguage(mainWindow, 'de');
    await pane.getByLabel('Label', { exact: true }).fill('Autor');
    await chooseLanguage(mainWindow, 'en');
    await mainWindow.getByRole('button', { name: 'Save' }).click();

    // Core takes the change only once every language of the Project holds the
    // Value, so one language filled in is not enough and the switch above the
    // rows is what the other is filled in through.
    const dialog = mainWindow.getByRole('dialog');
    const save = dialog.getByRole('button', { name: 'Save' });
    // The row is named in the language the app is read in, as every label is,
    // and holds the Value of the language the switch below the head shows.
    const field = dialog.getByLabel('Author in Launch day', { exact: true });
    await field.fill('Mara Klein');
    await expect(dialog.getByText('German is missing 1 Value')).toBeVisible();
    await expect(save).toBeDisabled();

    // The page behind the dialog carries a switch of its own, so this one is
    // addressed inside the dialog.
    await dialog
      .locator('[data-slot="language-switch"]')
      .getByRole('button', { name: /^DE\b/ })
      .click();
    await expect(field).toHaveValue('');
    await field.fill('Mara Kleinowski');
    await expect(save).toBeEnabled();
    await save.click();

    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}$`)
    );
    const storedEntry = await readEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      id: entry.id,
    });
    expect(storedEntry.values['author']?.content).toEqual({
      en: 'Mara Klein',
      de: 'Mara Kleinowski',
    });
  });

  test('saves a field change Core does not refuse with no dialog', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        textFieldDefinition(),
        textFieldDefinition({
          slug: 'subtitle',
          label: { en: 'Subtitle' },
          isRequired: false,
        }),
      ],
    });
    await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({ en: 'Launch day' }),
        subtitle: stringValue({ en: 'What ships today' }),
      },
    });

    // A renamed label and a looser rule reach every Entry without deleting
    // anything, so Core carries them out itself.
    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    const pane = await chooseFieldDefinition(mainWindow, 'Subtitle');
    await pane.getByLabel('Label', { exact: true }).fill('Standfirst');
    await mainWindow.getByRole('button', { name: 'Save' }).click();

    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}$`)
    );
    await expect(mainWindow.getByRole('dialog')).toHaveCount(0);
    const saved = await readCollectionViaIpc(mainWindow, {
      projectId: project.id,
      id: collection.id,
    });
    expect(
      flattenFieldDefinitions(saved.fieldDefinitions).map(
        (found) => found.label.en
      )
    ).toEqual(['Title', 'Standfirst']);
  });

  test('saves removing a field from a Collection with no Entries', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        textFieldDefinition(),
        textFieldDefinition({
          slug: 'subtitle',
          label: { en: 'Subtitle' },
          isRequired: false,
        }),
      ],
    });

    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    await chooseFieldDefinition(mainWindow, 'Subtitle');
    await mainWindow.getByRole('button', { name: 'More for Subtitle' }).click();
    await mainWindow.getByRole('menuitem', { name: 'Remove field' }).click();
    await mainWindow.getByRole('button', { name: 'Save' }).click();

    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}$`)
    );
    // Nothing is deleted, so Core carries the change out itself and no dialog
    // asks about it.
    await expect(mainWindow.getByRole('dialog')).toHaveCount(0);
    const saved = await readCollectionViaIpc(mainWindow, {
      projectId: project.id,
      id: collection.id,
    });
    expect(
      flattenFieldDefinitions(saved.fieldDefinitions).map((found) => found.slug)
    ).toEqual(['title']);
  });

  test('saves removing a field whose Value is empty in every Entry', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        textFieldDefinition(),
        textFieldDefinition({
          slug: 'subtitle',
          label: { en: 'Subtitle' },
          isRequired: false,
        }),
      ],
    });
    // An Entry that holds nothing in the field, which is no loss to Core, so
    // the same removal that is refused for a filled field goes through.
    await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({ en: 'Launch day' }),
        subtitle: stringValue({ en: null }),
      },
    });

    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    await chooseFieldDefinition(mainWindow, 'Subtitle');
    await mainWindow.getByRole('button', { name: 'More for Subtitle' }).click();
    await mainWindow.getByRole('menuitem', { name: 'Remove field' }).click();
    await mainWindow.getByRole('button', { name: 'Save' }).click();

    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}$`)
    );
    // Nothing is deleted, so Core carries the change out itself and no dialog
    // asks about it.
    await expect(mainWindow.getByRole('dialog')).toHaveCount(0);
    const saved = await readCollectionViaIpc(mainWindow, {
      projectId: project.id,
      id: collection.id,
    });
    expect(
      flattenFieldDefinitions(saved.fieldDefinitions).map((found) => found.slug)
    ).toEqual(['title']);
  });

  test('switches every name, label and description with one switch', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    await addProjectLanguageViaIpc(mainWindow, project, 'de');
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      name: {
        singular: { en: 'Article', de: 'Artikel' },
        plural: { en: 'Articles', de: 'Artikel' },
      },
      description: { en: 'The articles', de: 'Die Artikel' },
      fieldDefinitions: [
        textFieldDefinition({
          label: { en: 'Title', de: 'Titel' },
          description: { en: 'Its title', de: 'Sein Titel' },
        }),
      ],
    });

    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    const settings = mainWindow.getByRole('main');
    await expect(
      settings.getByLabel('Collection name', { exact: true })
    ).toHaveValue('Articles');
    // The line below the switch says what it switches and what it does not.
    await expect(
      mainWindow.getByText(
        'Switches names, labels and descriptions. Slugs and fields are the same in every language.'
      )
    ).toBeVisible();

    const pane = await chooseFieldDefinition(mainWindow, 'Title');
    await chooseLanguage(mainWindow, 'de');

    // Every name, the description and the chosen field's own texts follow the
    // one switch.
    await expect(
      settings.getByLabel('Collection name', { exact: true })
    ).toHaveValue('Artikel');
    await expect(
      settings.getByLabel('Description', { exact: true })
    ).toHaveValue('Die Artikel');
    await expect(pane.getByLabel('Label', { exact: true })).toHaveValue(
      'Titel'
    );
    await expect(pane.getByLabel('Description', { exact: true })).toHaveValue(
      'Sein Titel'
    );
    // A slug is the same in every language, so it does not follow.
    await expect(
      settings.getByLabel('Collection slug', { exact: true })
    ).toHaveValue('articles');
  });

  test('blocks Save while a language misses a text and says which misses how many', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [textFieldDefinition({ label: { en: 'Title' } })],
    });
    // Adding a language touches only the Project file, so the Collection keeps
    // its English-only texts, which is exactly the state an editor lands in.
    await addProjectLanguageViaIpc(mainWindow, project, 'de');

    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    const settings = mainWindow.getByRole('main');
    await expect(
      settings.getByLabel('Collection name', { exact: true })
    ).toHaveValue('Articles');

    // Both names, the description and the field's label are missing in German.
    const save = mainWindow.getByRole('button', { name: 'Save' });
    await expect(save).toHaveAttribute('aria-disabled', 'true');
    await expect(
      mainWindow.getByText('German is missing 4 translations')
    ).toBeVisible();
    // It points at the reason, so a screen reader reads it with the button,
    // and it keeps its place in the tab order rather than being taken out of
    // it, which a native `disabled` would do.
    await expect(save).toHaveAttribute('aria-describedby', /.+/);
    await expect(save).not.toHaveAttribute('disabled', /.*/);
    await save.focus();
    await expect(save).toBeFocused();

    // The switch marks the language that is missing something.
    await expect(
      mainWindow.getByRole('button', { name: /DE.*missing 4 translations/ })
    ).toBeVisible();

    // Filling German settles each of them, one at a time.
    await chooseLanguage(mainWindow, 'de');
    await settings
      .getByLabel('Collection name', { exact: true })
      .fill('Artikel');
    await expect(
      mainWindow.getByText('German is missing 3 translations')
    ).toBeVisible();
    await settings.getByLabel('Entry name', { exact: true }).fill('Artikel');
    await settings
      .getByLabel('Description', { exact: true })
      .fill('Die Artikel');
    const pane = await chooseFieldDefinition(mainWindow, 'Title');
    await expect(
      mainWindow.getByText('German is missing 1 translation')
    ).toBeVisible();
    await pane.getByLabel('Label', { exact: true }).fill('Titel');

    await expect(save).not.toHaveAttribute('aria-disabled', 'true');
    await save.click();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}$`)
    );
  });

  test('asks before leaving the settings with changes', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
    });

    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    const settings = mainWindow.getByRole('main');
    await expect(
      settings.getByLabel('Collection name', { exact: true })
    ).toHaveValue('Articles');
    await settings
      .getByLabel('Collection name', { exact: true })
      .fill('Guides');

    // Leaving through the sidebar, which is one click away from the form.
    await mainWindow
      .getByRole('complementary')
      .getByRole('link', { name: /^Articles/ })
      .click();

    const asked = mainWindow.getByRole('alertdialog', {
      name: 'Discard your changes to Settings of the Articles Collection?',
    });
    await expect(asked).toBeVisible();
    await asked.getByRole('button', { name: 'Keep editing' }).click();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}/update`)
    );
    await expect(
      settings.getByLabel('Collection name', { exact: true })
    ).toHaveValue('Guides');

    await mainWindow
      .getByRole('complementary')
      .getByRole('link', { name: /^Articles/ })
      .click();
    await mainWindow
      .getByRole('alertdialog')
      .getByRole('button', { name: 'Discard' })
      .click();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}$`)
    );
  });

  test("says Core's refusals of a field definition in an editor's words", async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    await navigateToCollectionCreate(mainWindow, project.id);
    await fillCollectionForm(mainWindow, settingsOf);
    // A field to title the Entries by, which Core takes no Collection
    // without, so what the page refuses below is the field under test rather
    // than the missing choice.
    await addFieldDefinition(mainWindow, { label: 'Title' });
    await chooseEntryTitleField(mainWindow, 'Title');
    const create = mainWindow
      .getByRole('main')
      .getByRole('button', { name: 'Create Collection' });

    // A minimum above the maximum, which Core refines onto the minimum.
    const pane = await addFieldDefinition(mainWindow, {
      label: 'Teaser',
      fieldType: 'textarea',
      min: 10,
      max: 5,
    });
    await create.click();
    await expect(
      pane.getByText("The minimum can't be above the maximum.")
    ).toBeVisible();
    // None of Core's own English reaches the field.
    await expect(mainWindow.getByText('min must be less')).toHaveCount(0);
    await expect(mainWindow).toHaveURL(
      /#\/projects\/[^/]+\/collections\/create/
    );

    // A Default Value outside those bounds, on the same field.
    await pane.getByLabel('Minimum', { exact: true }).fill('2');
    await pane.getByLabel('Maximum', { exact: true }).fill('5');
    await pane
      .getByLabel('Default Value', { exact: true })
      .fill('Far too long');
    await create.click();
    await expect(
      pane.getByText(
        "The Default Value doesn't fit between the minimum and the maximum."
      )
    ).toBeVisible();
    await expect(mainWindow.getByText('within the min and max')).toHaveCount(0);

    // A slug Core keeps for itself.
    await pane.getByLabel('Default Value', { exact: true }).fill('');
    await pane.getByLabel('Slug', { exact: true }).fill('settings');
    await create.click();
    await expect(
      pane.getByText('This word is kept for elek.io. Choose another slug.')
    ).toBeVisible();
    await expect(mainWindow.getByText('is reserved and cannot')).toHaveCount(0);

    // A slug another field of the same Collection already holds.
    await pane.getByLabel('Slug', { exact: true }).fill('teaser');
    const second = await addFieldDefinition(mainWindow, {
      label: 'Lead',
      fieldType: 'textarea',
    });
    await second.getByLabel('Slug', { exact: true }).fill('teaser');
    await create.click();
    await expect(
      second.getByText(
        'Another field already uses this slug. Choose another one.'
      )
    ).toBeVisible();
    await expect(mainWindow.getByText('Slug already in use')).toHaveCount(0);

    // And with each of them settled, the same page saves.
    await second.getByLabel('Slug', { exact: true }).fill('lead');
    await create.click();
    await expect(mainWindow).toHaveURL(
      /#\/projects\/[^/]+\/collections\/[0-9a-f-]{36}$/
    );
  });

  test('refuses a unique field that carries a Default Value, in its own words', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    await navigateToCollectionCreate(mainWindow, project.id);
    await fillCollectionForm(mainWindow, settingsOf);

    const pane = await addFieldDefinition(mainWindow, {
      label: 'Title',
      isUnique: true,
      defaultValue: 'Untitled',
    });
    await chooseEntryTitleField(mainWindow, 'Title');
    await mainWindow
      .getByRole('main')
      .getByRole('button', { name: 'Create Collection' })
      .click();
    await expect(
      pane.getByText(
        'A unique field takes no Default Value, since every Entry would start with the same one.'
      )
    ).toBeVisible();

    // Clearing the Default Value leaves a valid unique field, so the same page
    // saves.
    await pane.getByLabel('Default Value', { exact: true }).fill('');
    await mainWindow
      .getByRole('main')
      .getByRole('button', { name: 'Create Collection' })
      .click();
    await expect(mainWindow).toHaveURL(
      /#\/projects\/[^/]+\/collections\/[0-9a-f-]{36}$/
    );
  });

  test('adds a field of every type Core defines', async ({ mainWindow }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    // A Component, so a dynamic field has one to allow.
    await mainWindow.evaluate(
      async (projectId) =>
        window.ipc.core.components.create({
          projectId,
          name: { en: 'Hero' },
          slug: 'hero',
          description: null,
          fieldDefinitions: [],
        }),
      project.id
    );
    await navigateToCollectionCreate(mainWindow, project.id);
    await fillCollectionForm(mainWindow, settingsOf);

    // Every type Core defines, each with the one setting it cannot save
    // without. Range carries its own bounds, so they are filled where it needs
    // them.
    const types: FieldType[] = [
      'text',
      'textarea',
      'markdown',
      'slug',
      'number',
      'range',
      'toggle',
      'select',
      'date',
      'time',
      'datetime',
      'email',
      'url',
      'telephone',
      'ipv4',
      'entry',
      'asset',
      'dynamic',
    ];
    for (const fieldType of types) {
      const pane = await addFieldDefinition(mainWindow, {
        label: `A ${fieldType} field`,
        fieldType,
      });
      await expect(
        pane
          .getByRole('combobox', { name: 'Type', exact: true })
          .locator('[data-slot="select-value"]'),
        `${fieldType} does not say what it is`
      ).toHaveText(fieldType);
      // A select starts with one option and Core takes none that holds
      // nothing, so the option it is saved with is written here.
      if (fieldType === 'select') {
        await pane.getByLabel('Option 1 label', { exact: true }).fill('High');
      }
    }

    // The one of the 18 that titles the Entries, which the choice offers by
    // its label among the one-line types alone.
    await chooseEntryTitleField(mainWindow, 'A text field');
    await mainWindow
      .getByRole('main')
      .getByRole('button', { name: 'Create Collection' })
      .click();
    // Reaching the Collection's own route means Core accepted all 18.
    await expect(mainWindow).toHaveURL(
      /#\/projects\/[^/]+\/collections\/[0-9a-f-]{36}$/
    );
    await reloadWindow(mainWindow);
    await expect(
      mainWindow
        .getByRole('complementary')
        .getByRole('link', { name: /^Articles/ })
    ).toBeVisible();
  });

  test("shows a select's options as rows with Add and Remove", async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    await navigateToCollectionCreate(mainWindow, project.id);
    await fillCollectionForm(mainWindow, settingsOf);

    const pane = await addFieldDefinition(mainWindow, {
      label: 'Style',
      fieldType: 'select',
    });
    await pane.getByLabel('Option 1 label', { exact: true }).fill('Primary');
    // The value follows the label while nobody has written one.
    await expect(
      pane.getByLabel('Option 1 value', { exact: true })
    ).toHaveValue('primary');

    await pane.getByRole('button', { name: 'Add option' }).click();
    await pane.getByLabel('Option 2 label', { exact: true }).fill('Outline');
    await expect(
      pane.getByLabel('Option 2 value', { exact: true })
    ).toHaveValue('outline');

    // Remove takes the row out again, so the list is what the field holds.
    await pane.getByRole('button', { name: 'Remove option 2' }).click();
    await expect(
      pane.getByLabel('Option 2 label', { exact: true })
    ).toHaveCount(0);

    // A select holds one line, so it is a field the Entries can be titled by,
    // and this Collection's only one.
    await chooseEntryTitleField(mainWindow, 'Style');
    await mainWindow
      .getByRole('main')
      .getByRole('button', { name: 'Create Collection' })
      .click();
    await expect(mainWindow).toHaveURL(
      /#\/projects\/[^/]+\/collections\/[0-9a-f-]{36}$/
    );
  });

  test('saves the file types an Asset field takes, as rows with Add and Remove', async ({
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    // Add offers the file types the Project holds Assets of, rather than every
    // type there is, so the Project needs one.
    await createAssetViaIpc(mainWindow, {
      projectId: project.id,
      filePath: makeTempFile(testInfo, 'showroom.png', pngBytes),
    });
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        textFieldDefinition(),
        assetFieldDefinition({ slug: 'cover', label: { en: 'Cover' } }),
      ],
    });

    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    const pane = await chooseFieldDefinition(mainWindow, 'Cover');
    // An empty list allows every type, which is what stands in place of rows.
    await expect(pane.getByText('Every file type is allowed.')).toBeVisible();

    await pane.getByRole('button', { name: 'Add file type' }).click();
    await mainWindow.getByRole('menuitem', { name: 'image/png' }).click();
    const remove = pane.getByRole('button', {
      name: 'Remove image/png from File types',
    });
    await expect(remove).toBeVisible();

    // Remove takes the row out again, so the rows are what the field holds.
    await remove.click();
    await expect(pane.getByText('Every file type is allowed.')).toBeVisible();
    await pane.getByRole('button', { name: 'Add file type' }).click();
    await mainWindow.getByRole('menuitem', { name: 'image/png' }).click();
    await expect(remove).toBeVisible();

    await mainWindow.getByRole('button', { name: 'Save' }).click();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}$`)
    );
    // The row reaches Core as the file type itself, which is what a field
    // restricted to it is saved with.
    const saved = await readCollectionViaIpc(mainWindow, {
      projectId: project.id,
      id: collection.id,
    });
    const cover = flattenFieldDefinitions(saved.fieldDefinitions).find(
      (found) => found.slug === 'cover'
    );
    expect(
      cover !== undefined && 'ofAssetMimeTypes' in cover
        ? cover.ofAssetMimeTypes
        : null
    ).toEqual(['image/png']);
  });

  test('writes a slug from a field beside it, and never from itself', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const title = textFieldDefinition();
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [title, slugFieldDefinition()],
    });

    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    const pane = await chooseFieldDefinition(mainWindow, 'Handle');
    await expect(
      pane.getByText('Editors write the slug themselves while this is empty.')
    ).toBeVisible();

    await pane.getByRole('button', { name: 'Add a field' }).click();
    // It offers the text field beside it. A slug written from itself is one
    // Core refuses, so it is never offered.
    await expect(
      mainWindow.getByRole('menuitem', { name: 'Handle' })
    ).toHaveCount(0);
    await mainWindow.getByRole('menuitem', { name: 'Title' }).click();
    await expect(
      pane.getByRole('button', { name: 'Remove Title from Made from' })
    ).toBeVisible();

    await mainWindow.getByRole('button', { name: 'Save' }).click();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}$`)
    );
    // The source reaches Core as the field's own id, which is what Core
    // matches a definition by.
    const saved = await readCollectionViaIpc(mainWindow, {
      projectId: project.id,
      id: collection.id,
    });
    const handle = flattenFieldDefinitions(saved.fieldDefinitions).find(
      (found) => found.slug === 'handle'
    );
    expect(
      handle !== undefined && 'ofFieldDefinitions' in handle
        ? handle.ofFieldDefinitions
        : null
    ).toEqual([title.id]);
  });

  test('says a slug another Collection already uses below the Collection slug', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    // The Collection that already holds the slug this one is given.
    await createCollectionViaIpc(mainWindow, { projectId: project.id });

    await navigateToCollectionCreate(mainWindow, project.id);
    await fillCollectionForm(mainWindow, settingsOf);
    await addFieldDefinition(mainWindow, { label: 'Title' });
    await chooseEntryTitleField(mainWindow, 'Title');
    const settings = mainWindow.getByRole('main');
    const create = settings.getByRole('button', { name: 'Create Collection' });
    await create.click();

    // Core answers a taken slug as a Conflict, which arrives after the submit
    // rather than from the resolver, and it belongs below the field it is
    // about rather than on the error screen.
    await expect(
      mainWindow.getByText(
        'Another Collection in this Project already uses this slug. Choose another one.'
      )
    ).toBeVisible();
    await expect(
      settings.getByLabel('Collection slug', { exact: true })
    ).toHaveAttribute('aria-invalid', 'true');
    await expect(errorScreenTitle(mainWindow)).toHaveCount(0);
    await expect(mainWindow).toHaveURL(
      /#\/projects\/[^/]+\/collections\/create/
    );

    // Another slug leaves nothing in the way, so the same page saves.
    await settings
      .getByLabel('Collection slug', { exact: true })
      .fill('guides');
    await settings.getByLabel('Entry slug', { exact: true }).fill('guide');
    await create.click();
    await expect(mainWindow).toHaveURL(
      /#\/projects\/[^/]+\/collections\/[0-9a-f-]{36}$/
    );
  });

  test('says a slug another Collection already uses when the settings are saved', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
    });
    await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      name: { singular: { en: 'Guide' }, plural: { en: 'Guides' } },
      slug: { singular: 'guide', plural: 'guides' },
    });

    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    const settings = mainWindow.getByRole('main');
    await expect(
      settings.getByLabel('Collection name', { exact: true })
    ).toHaveValue('Articles');
    await settings
      .getByLabel('Collection slug', { exact: true })
      .fill('guides');
    await mainWindow.getByRole('button', { name: 'Save' }).click();

    // Core answers this save and a field change it cannot carry out alone with
    // the same Conflict, and the cause it attaches is what tells them apart.
    // A taken slug stands below its own field, never in the dialog the other
    // arm opens.
    await expect(
      mainWindow.getByText(
        'Another Collection in this Project already uses this slug. Choose another one.'
      )
    ).toBeVisible();
    await expect(
      settings.getByLabel('Collection slug', { exact: true })
    ).toHaveAttribute('aria-invalid', 'true');
    await expect(mainWindow.getByRole('dialog')).toHaveCount(0);
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}/update`)
    );
  });

  test('routes an unexpected Collection save failure to the root error boundary', async ({
    mainWindow,
    electronApp,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
    });

    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    const settings = mainWindow.getByRole('main');
    await expect(
      settings.getByLabel('Collection name', { exact: true })
    ).toHaveValue('Articles');

    await settings
      .getByLabel('Collection name', { exact: true })
      .fill('Guides');
    await stubCoreReject(electronApp, 'core:collections:update');
    await mainWindow.getByRole('button', { name: 'Save' }).click();

    await expect(errorScreenTitle(mainWindow)).toBeVisible();
    // The failure was not swallowed by the dialog built for the one refusal
    // this form answers in place.
    await expect(
      mainWindow.getByText('Save the changes to the Articles Collection?')
    ).toBeHidden();
  });

  // Core pins Required or Unique for some field types, so the control shows a
  // fixed fact instead of offering a choice that would only fail on save, and
  // says why. Every type Core pins is listed, because a locked control with no
  // reason leaves an editor with something to press and no answer.
  const pinned: {
    fieldType: FieldType;
    control: 'Required' | 'Unique';
    reason: string;
  }[] = [
    { fieldType: 'slug', control: 'Unique', reason: 'A slug is always unique' },
    {
      fieldType: 'toggle',
      control: 'Unique',
      reason: "A toggle can't be unique",
    },
    {
      fieldType: 'toggle',
      control: 'Required',
      reason: 'A toggle is always required',
    },
    {
      fieldType: 'number',
      control: 'Unique',
      reason: "A number field can't be unique.",
    },
    {
      fieldType: 'range',
      control: 'Unique',
      reason: "A number field can't be unique.",
    },
    {
      fieldType: 'range',
      control: 'Required',
      reason: 'A range is always required',
    },
    {
      fieldType: 'asset',
      control: 'Unique',
      reason: "A reference field can't be unique.",
    },
    {
      fieldType: 'entry',
      control: 'Unique',
      reason: "A reference field can't be unique.",
    },
    {
      fieldType: 'markdown',
      control: 'Unique',
      reason: "A markdown field can't be unique.",
    },
    {
      fieldType: 'dynamic',
      control: 'Unique',
      reason: "A dynamic field can't be unique.",
    },
  ];

  test('locks Required and Unique where Core pins them, and says why', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    await navigateToCollectionCreate(mainWindow, project.id);

    for (const { fieldType, control, reason } of pinned) {
      const pane = await addFieldDefinition(mainWindow, {
        label: `A ${fieldType} field`,
        fieldType,
      });
      await expect(
        pane.getByRole('checkbox', { name: control }),
        `${fieldType} offers ${control} as a choice`
      ).toBeDisabled();
      await expect(
        pane.getByText(reason),
        `${fieldType} locks ${control} without saying why`
      ).toBeVisible();
    }

    // The lock is not blanket: a text field's uniqueness is a real choice,
    // offered with nothing to explain.
    const text = await addFieldDefinition(mainWindow, {
      label: 'A text field',
      fieldType: 'text',
    });
    await expect(text.getByRole('checkbox', { name: 'Unique' })).toBeEnabled();
    await expect(text.getByText("can't be unique")).toHaveCount(0);

    // A select's options are either text or numbers, and only the numeric
    // variant is pinned, so the one type carries both answers.
    const select = await addFieldDefinition(mainWindow, {
      label: 'A select field',
      fieldType: 'select',
    });
    await expect(
      select.getByRole('checkbox', { name: 'Unique' })
    ).toBeEnabled();
    await select.getByRole('combobox', { name: 'Type of options' }).click();
    await mainWindow.getByRole('option', { name: 'Number' }).click();
    await expect(
      select.getByRole('checkbox', { name: 'Unique' })
    ).toBeDisabled();
    await expect(
      select.getByText("A number field can't be unique.")
    ).toBeVisible();
  });

  test('draws the controls of a field as they were saved', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        textFieldDefinition({ isRequired: false, isUnique: true }),
        toggleFieldDefinition({
          slug: 'featured',
          label: { en: 'Featured' },
          defaultValue: true,
        }),
      ],
    });

    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });

    const title = await chooseFieldDefinition(mainWindow, 'Title');
    await expect(
      title.getByRole('checkbox', { name: 'Required' })
    ).toHaveAttribute('aria-checked', 'false');
    await expect(
      title.getByRole('checkbox', { name: 'Unique' })
    ).toHaveAttribute('aria-checked', 'true');

    const featured = await chooseFieldDefinition(mainWindow, 'Featured');
    // A toggle's Default Value is the switch the field itself draws, and it
    // opens on the state that was saved.
    await expect(
      featured.getByRole('switch', { name: 'Default Value' })
    ).toHaveAttribute('aria-checked', 'true');
  });

  test('fits the smallest window the app supports, in light and in dark mode', async ({
    electronApp,
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        textFieldDefinition(),
        textFieldDefinition({
          slug: 'teaser',
          label: { en: 'Teaser' },
          inputWidth: '6',
        }),
      ],
    });

    for (const theme of ['light', 'dark'] as const) {
      // The theme is put on first, since it is applied through the app's own
      // provider and reloads the renderer, which closes the pane again.
      await setTheme(mainWindow, theme);
      await navigateToCollectionSettings(mainWindow, {
        projectId: project.id,
        collectionId: collection.id,
      });
      // With the pane of a chosen field open, which is the widest the screen
      // gets.
      await chooseFieldDefinition(mainWindow, 'Teaser');
      await resizeWindow(electronApp, mainWindow, MINIMUM_WINDOW_SIZE);
      await waitForLayout(mainWindow);

      const measured = await mainWindow.evaluate(() => {
        const panel = document.querySelector('[data-slot="panel"]');
        // The panes of this screen, not the one the Project's layout draws
        // around whatever is open.
        const panes = Array.from(
          document.querySelectorAll('[data-slot="panes"] > [data-slot="pane"]')
        );
        if (panel === null || panes.length < 2) {
          throw new Error('The settings did not draw their panes');
        }
        const [form, side] = panes.map((pane) => pane.getBoundingClientRect());
        // ci puts the Collection slug beside the Entry slug and stacks a pair
        // only below the room its own measure names, which is the room the
        // editor has rather than the width of the window.
        const slugs = Array.from(
          panes[0]?.querySelectorAll('[data-slot="field"]') ?? []
        )
          .filter((field) =>
            ['Collection slug', 'Entry slug'].includes(
              field
                .querySelector('[data-slot="field-label"]')
                ?.textContent?.trim() ?? ''
            )
          )
          .map((field) => field.getBoundingClientRect());
        const [collectionSlug, entrySlug] = slugs;
        return {
          // Nothing reaches past the panel it sits in, in either direction.
          clipped: panes.some((pane) => pane.scrollWidth > pane.clientWidth),
          fitsTheWindow:
            panel.getBoundingClientRect().right <= window.innerWidth &&
            panel.getBoundingClientRect().bottom <= window.innerHeight,
          // The two panes stand beside each other rather than over each other.
          collides:
            form === undefined || side === undefined
              ? true
              : form.right > side.left + 1,
          sidePaneWidth:
            side === undefined ? 0 : Math.round(side.right - side.left),
          slugsSideBySide:
            collectionSlug !== undefined &&
            entrySlug !== undefined &&
            Math.round(collectionSlug.y) === Math.round(entrySlug.y) &&
            Math.round(collectionSlug.x) !== Math.round(entrySlug.x),
        };
      });

      expect(measured.clipped, `${theme} mode clips a pane`).toBe(false);
      expect(measured.fitsTheWindow, `${theme} mode overflows`).toBe(true);
      expect(measured.collides, `${theme} mode makes the panes overlap`).toBe(
        false
      );
      // ci's pane of 296 px, whatever the window does.
      expect(measured.sidePaneWidth).toBe(296);
      expect(
        measured.slugsSideBySide,
        `${theme} mode stacks the two slugs where ci puts them side by side`
      ).toBe(true);
    }
  });
});

/** The one-off detail every test below keeps, filled in through the form. */
const singleEntrySettingsOf = {
  namePlural: 'Contact details',
  nameSingular: 'Contact details',
  description: 'How to reach the dealership',
  slugPlural: 'contact-details',
  slugSingular: 'contact-detail',
};

/**
 * The Collection that holds one Entry which the tests below arrange over IPC.
 */
const contactDetails = {
  name: {
    singular: { en: 'Contact details' },
    plural: { en: 'Contact details' },
  },
  description: { en: 'How to reach the dealership' },
  slug: { singular: 'contact-detail', plural: 'contact-details' },
  isSingleEntry: true,
};

test.describe('Collections that hold one Entry', () => {
  test('stands in a group of its own after the Collections, by its own name', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    await createCollectionViaIpc(mainWindow, { projectId: project.id });
    const singleEntry = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      ...contactDetails,
    });

    await navigate(mainWindow, `#/projects/${project.id}/dashboard`);
    await waitForProjectCard(mainWindow, project.name);
    const sidebar = projectSidebar(mainWindow);
    await expect(
      sidebar.getByRole('link', { name: 'Contact details', exact: true })
    ).toBeVisible();

    // It stands between the Collections and the three rows that end the
    // navigation, by its own name and with no count beside it, which is what
    // the name being exact says.
    const rows = await navigationRows(mainWindow);
    expect(rows.slice(0, 3)).toEqual(['Dashboard', 'Assets', 'Components']);
    expect(rows.slice(3, -4)).toEqual(['Articles']);
    expect(rows.at(-4)).toBe('Contact details');
    expect(rows.slice(-3)).toEqual(['History', 'Releases', 'Settings']);

    // Each group under its own label, in that order.
    expect(
      await mainWindow
        .locator(
          '[data-slot="sidebar-content"] [data-slot="sidebar-group-label"]'
        )
        .evaluateAll((labels) =>
          labels.map((label) => label.textContent?.trim() ?? '')
        )
    ).toEqual(['Collections', 'With one Entry']);

    // The row of each kind sits in the group of that kind, so the Collections
    // group never lists one that holds one Entry and the other way around.
    const groupOf = (label: string): Locator =>
      mainWindow
        .locator('[data-slot="sidebar-group"]')
        .filter({ hasText: label });
    await expect(
      groupOf('Collections').getByRole('link', { name: /^Articles/ })
    ).toBeVisible();
    await expect(
      groupOf('Collections').getByRole('link', {
        name: 'Contact details',
        exact: true,
      })
    ).toHaveCount(0);
    await expect(
      groupOf('With one Entry').getByRole('link', {
        name: 'Contact details',
        exact: true,
      })
    ).toBeVisible();
    await expect(
      groupOf('With one Entry').getByRole('link', { name: /^Articles/ })
    ).toHaveCount(0);

    // And the row leads to the Collection itself.
    await sidebar
      .getByRole('link', { name: 'Contact details', exact: true })
      .click();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${singleEntry.id}`)
    );
  });

  test('counts as a Collection on the Collections screen', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);

    // A Project with no Collection at all offers the first one.
    await navigate(mainWindow, `#/projects/${project.id}/collections`);
    await expect(mainWindow.getByText('No Collections yet')).toBeVisible();
    await expect(
      mainPanel(mainWindow).getByRole('link', { name: 'Create Collection' })
    ).toBeVisible();

    // One that holds one Entry is a Collection, so a Project that holds only
    // such a Collection has one to pick rather than none.
    await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      ...contactDetails,
    });
    await navigate(mainWindow, `#/projects/${project.id}/collections`);
    await expect(
      mainWindow.getByText(
        'Choose a Collection in the sidebar to see its Entries.'
      )
    ).toBeVisible();
    await expect(mainWindow.getByText('No Collections yet')).toHaveCount(0);
  });

  test('opens the Entry it holds, without a list beside it', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const singleEntry = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      ...contactDetails,
      fieldDefinitions: [textFieldDefinition({ slug: 'title' })],
    });
    const entry = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: singleEntry.id,
      values: { title: stringValue({ en: 'Spring opening hours' }) },
    });

    await navigate(mainWindow, `#/projects/${project.id}/dashboard`);
    await waitForProjectCard(mainWindow, project.name);
    await projectSidebar(mainWindow)
      .getByRole('link', { name: 'Contact details', exact: true })
      .click();

    // The editor of its one Entry, at that Entry's own address, which is the
    // one address the editor has.
    await verifyCurrentRouteHash(
      mainWindow,
      `#/projects/${project.id}/collections/${singleEntry.id}/${entry.id}/update`
    );
    await expect(
      mainWindow.getByRole('heading', {
        name: 'Spring opening hours',
        level: 1,
      })
    ).toBeVisible();
    await expect(mainWindow.getByLabel('Title', { exact: true })).toHaveValue(
      'Spring opening hours'
    );

    // No list of Entries: the editor and the History of the Entry are the two
    // panes this screen splits the panel into, where a Collection's Entry
    // splits it into three. The panel's own pane, which holds whatever screen
    // is open, is the one above them.
    await expect(
      mainWindow.getByRole('navigation', { name: 'Contact details' })
    ).toHaveCount(0);
    await expect(mainWindow.locator('[data-slot="entry-row"]')).toHaveCount(0);
    await expect(
      mainPanel(mainWindow).locator('[data-slot="pane"] [data-slot="pane"]')
    ).toHaveCount(2);

    // The way to its settings stands in that head, since there is no list head
    // to carry it.
    await mainWindow
      .getByRole('link', {
        name: 'Settings of the Contact details Collection',
      })
      .click();
    await expect(
      mainWindow.getByRole('heading', {
        name: 'Settings of the Contact details Collection',
      })
    ).toBeVisible();
  });

  test('opens an empty one ready to fill in', async ({ mainWindow }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const singleEntry = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      ...contactDetails,
      fieldDefinitions: [textFieldDefinition({ slug: 'title' })],
    });

    // Its own address, which leads on to the form that writes its first Entry.
    await bootOnHash(
      mainWindow,
      `#/projects/${project.id}/collections/${singleEntry.id}`,
      `#/projects/${project.id}/collections/${singleEntry.id}/create`
    );

    // That form, empty and with nothing to choose first.
    await verifyCurrentRouteHash(
      mainWindow,
      `#/projects/${project.id}/collections/${singleEntry.id}/create`
    );
    await expect(
      mainWindow.getByRole('heading', {
        name: 'Create a new Contact details',
        level: 1,
      })
    ).toBeVisible();
    await expect(mainWindow.getByLabel('Title', { exact: true })).toHaveValue(
      ''
    );
    await expect(mainWindow.getByText('No Entry chosen')).toHaveCount(0);
    await expect(
      mainPanel(mainWindow).locator('[data-slot="pane"] [data-slot="pane"]')
    ).toHaveCount(1);

    // Its settings are reachable from here too, which is the only way to them
    // while it holds no Entry.
    await expect(
      mainWindow.getByRole('link', {
        name: 'Settings of the Contact details Collection',
      })
    ).toBeVisible();

    // Writing the first Entry lands on that Entry's editor, so the Collection
    // opens on what was written from then on.
    await mainWindow
      .getByLabel('Title', { exact: true })
      .fill('08:00 to 18:00');
    await mainWindow
      .getByRole('button', { name: 'Create Contact details' })
      .click();
    await expect(mainWindow).toHaveURL(
      new RegExp(
        `#/projects/[^/]+/collections/${singleEntry.id}/[0-9a-f-]{36}/update`
      )
    );
    await expect(
      mainWindow.getByRole('heading', { name: '08:00 to 18:00', level: 1 })
    ).toBeVisible();
  });

  test('leads to the Entry it holds where the form for the first one was', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const singleEntry = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      ...contactDetails,
      fieldDefinitions: [textFieldDefinition({ slug: 'title' })],
    });

    // The form for the first Entry, at its own address, written.
    await bootOnHash(
      mainWindow,
      `#/projects/${project.id}/collections/${singleEntry.id}/create`
    );
    await mainWindow
      .getByLabel('Title', { exact: true })
      .fill('08:00 to 18:00');
    await mainWindow
      .getByRole('button', { name: 'Create Contact details' })
      .click();
    await expect(
      mainWindow.getByRole('heading', { name: '08:00 to 18:00', level: 1 })
    ).toBeVisible();

    // Go back lands where that form stood, which now holds the Entry it
    // wrote, so the editor opens there rather than a form for a second Entry
    // that Core refuses.
    await goBack(mainWindow);
    await expect(mainWindow).toHaveURL(
      new RegExp(
        `#/projects/[^/]+/collections/${singleEntry.id}/[0-9a-f-]{36}/update$`
      )
    );
    await expect(
      mainWindow.getByRole('heading', { name: '08:00 to 18:00', level: 1 })
    ).toBeVisible();
    await expect(
      mainWindow.getByRole('button', { name: 'Create Contact details' })
    ).toHaveCount(0);
    await expect(errorScreenTitle(mainWindow)).toHaveCount(0);
  });

  test('takes the focus into the form for the first Entry once the one it held is deleted', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const singleEntry = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      ...contactDetails,
      fieldDefinitions: [textFieldDefinition({ slug: 'title' })],
    });
    const entry = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: singleEntry.id,
      values: { title: stringValue({ en: '08:00 to 18:00' }) },
    });

    await bootOnHash(
      mainWindow,
      `#/projects/${project.id}/collections/${singleEntry.id}/${entry.id}/update`
    );
    await deleteOpenEntry(mainWindow, {
      title: '08:00 to 18:00',
      entryName: 'Contact details',
    });

    // The Collection holds nothing again, so its address leads to the form
    // for the first Entry. A Collection's list takes the focus back to a row
    // after a delete, and this screen has no list, so its own heading takes
    // it rather than leaving a keyboard user on the body.
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${singleEntry.id}/create$`)
    );
    const heading = mainWindow.getByRole('heading', {
      name: 'Create a new Contact details',
      level: 1,
    });
    await expect(heading).toBeVisible();
    await expect(heading).toBeFocused();
  });

  test('asks before what was typed into the first Entry is lost', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const singleEntry = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      ...contactDetails,
      fieldDefinitions: [textFieldDefinition({ slug: 'title' })],
    });
    const settingsLink = mainWindow.getByRole('link', {
      name: 'Settings of the Contact details Collection',
    });
    const dialog = mainWindow.locator('[data-slot="discard-changes-dialog"]');

    await bootOnHash(
      mainWindow,
      `#/projects/${project.id}/collections/${singleEntry.id}/create`
    );

    // Nothing was typed, so the way to the settings asks nothing.
    await settingsLink.click();
    await expect(
      mainWindow.getByRole('heading', {
        name: 'Settings of the Contact details Collection',
      })
    ).toBeVisible();
    await expect(dialog).toBeHidden();

    await bootOnHash(
      mainWindow,
      `#/projects/${project.id}/collections/${singleEntry.id}/create`
    );
    const title = mainWindow.getByLabel('Title', { exact: true });
    await title.fill('08:00 to 18:00');

    // The settings are the one way out this form's own head carries, so it
    // asks by the name of the page before what was typed is lost.
    await settingsLink.click();
    await expect(
      dialog.getByRole('heading', {
        name: 'Discard your changes to Create a new Contact details?',
      })
    ).toBeVisible();
    await dialog.getByRole('button', { name: 'Keep editing' }).click();
    await expect(dialog).toBeHidden();
    await verifyCurrentRouteHash(
      mainWindow,
      `#/projects/${project.id}/collections/${singleEntry.id}/create`
    );
    await expect(title).toHaveValue('08:00 to 18:00');

    // And Discard lets go of it and carries on to the settings.
    await settingsLink.click();
    await dialog.getByRole('button', { name: 'Discard' }).click();
    await expect(
      mainWindow.getByRole('heading', {
        name: 'Settings of the Contact details Collection',
      })
    ).toBeVisible();
  });

  test('creates one from the sidebar and sets its fields on its settings page', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);

    await navigate(mainWindow, `#/projects/${project.id}/dashboard`);
    await waitForProjectCard(mainWindow, project.name);
    await projectSidebar(mainWindow)
      .getByRole('link', { name: 'Create Collection with one Entry' })
      .click();

    // The settings every Collection has, empty, titled by what it creates.
    // Nothing is filled in: both names and both slugs are the editor's to
    // write.
    await expect(
      mainWindow.getByRole('heading', {
        name: 'Create Collection with one Entry',
        exact: true,
      })
    ).toBeVisible();
    const empty = mainWindow.getByRole('main');
    for (const field of [
      'Collection name',
      'Entry name',
      'Collection slug',
      'Entry slug',
    ]) {
      await expect(empty.getByLabel(field, { exact: true })).toHaveValue('');
    }

    // The one option this Collection is created with, and that it is the
    // editor's last chance to choose it.
    await expect(
      empty.getByText('Holds one Entry. This cannot change later.')
    ).toBeVisible();

    const singleEntryId = await createSingleEntry(mainWindow, {
      ...singleEntrySettingsOf,
      field: { label: 'Phone', description: 'Where the workshop answers' },
    });

    // Core stored it as a Collection that holds one Entry, with the names and
    // slugs that were typed and nothing filled in for them.
    const stored = await readCollectionViaIpc(mainWindow, {
      projectId: project.id,
      id: singleEntryId,
    });
    expect(stored.isSingleEntry).toBe(true);
    expect(stored.name.plural['en']).toBe('Contact details');
    expect(stored.slug.plural).toBe('contact-details');
    await expect(
      mainWindow.getByText('Collection Contact details created')
    ).toBeVisible();
    await expect(
      projectSidebar(mainWindow).getByRole('link', {
        name: 'Contact details',
        exact: true,
      })
    ).toBeVisible();

    // Its fields are set on the same page, reached from the form it opens on.
    await mainWindow
      .getByRole('link', {
        name: 'Settings of the Contact details Collection',
      })
      .click();
    await addFieldDefinition(mainWindow, {
      label: 'Email',
      description: 'Where the workshop reads',
    });
    await mainWindow.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(
      mainWindow.getByText('Collection Contact details saved')
    ).toBeVisible();

    // And the Entry's form asks for both of them.
    await verifyCurrentRouteHash(
      mainWindow,
      `#/projects/${project.id}/collections/${singleEntryId}/create`
    );
    await expect(mainWindow.getByLabel('Phone', { exact: true })).toBeVisible();
    await expect(mainWindow.getByLabel('Email', { exact: true })).toBeVisible();
  });

  test('says in its title and its crumb that it holds one Entry', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const lastCrumb = mainWindow
      .getByRole('navigation', { name: 'breadcrumb' })
      .getByRole('listitem')
      .last();

    // Both groups create a Collection on the same page, so the page says which
    // of the two it creates. The option it carries cannot change once the
    // Collection exists, which is why the quietest line of the form is not the
    // only place that says it.
    await navigateToSingleEntryCreate(mainWindow, project.id);
    await expect(
      mainWindow.getByRole('heading', {
        name: 'Create Collection with one Entry',
        exact: true,
      })
    ).toBeVisible();
    await expect(lastCrumb).toHaveText('Create Collection with one Entry');

    // The button says what it does, which is the same for both: it creates a
    // Collection.
    await expect(
      mainWindow
        .getByRole('main')
        .getByRole('button', { name: 'Create Collection', exact: true })
    ).toBeVisible();

    // And the page of the Collections group says what it creates as before.
    await navigateToCollectionCreate(mainWindow, project.id);
    await expect(
      mainWindow.getByRole('heading', {
        name: 'Create Collection',
        exact: true,
      })
    ).toBeVisible();
    await expect(lastCrumb).toHaveText('Create Collection');
    await expect(
      mainWindow
        .getByRole('main')
        .getByRole('button', { name: 'Create Collection', exact: true })
    ).toBeVisible();
  });

  test('is the one current page in the sidebar while it is created', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const sidebar = projectSidebar(mainWindow);
    const createCollection = sidebar.getByRole('link', {
      name: 'Create Collection',
      exact: true,
    });
    const createWithOneEntry = sidebar.getByRole('link', {
      name: 'Create Collection with one Entry',
      exact: true,
    });

    // Both buttons open the same page, and only the one whose option the
    // address carries is the page an editor is on, so a screen reader hears
    // one current page rather than two.
    await navigateToSingleEntryCreate(mainWindow, project.id);
    await expect(createWithOneEntry).toHaveAttribute('aria-current', 'page');
    await expect(createCollection).not.toHaveAttribute('aria-current', 'page');
    await expect(sidebar.locator('[aria-current="page"]')).toHaveCount(1);

    // The other way around on the page the Collections group opens.
    await navigateToCollectionCreate(mainWindow, project.id);
    await expect(createCollection).toHaveAttribute('aria-current', 'page');
    await expect(createWithOneEntry).not.toHaveAttribute(
      'aria-current',
      'page'
    );
    await expect(sidebar.locator('[aria-current="page"]')).toHaveCount(1);

    // The language the names are written in belongs to the form rather than to
    // either group, so neither button reads it as another page.
    await navigate(
      mainWindow,
      `#/projects/${project.id}/collections/create?isSingleEntry=true&language=de`
    );
    await expect(createWithOneEntry).toHaveAttribute('aria-current', 'page');
    await expect(createCollection).not.toHaveAttribute('aria-current', 'page');

    await navigate(
      mainWindow,
      `#/projects/${project.id}/collections/create?language=de`
    );
    await expect(createCollection).toHaveAttribute('aria-current', 'page');
    await expect(createWithOneEntry).not.toHaveAttribute(
      'aria-current',
      'page'
    );
  });

  test('names what it is a Collection, from its settings to its delete', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const singleEntry = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      ...contactDetails,
    });

    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: singleEntry.id,
    });

    // The page, and the two fields that name the thing itself.
    await expect(
      mainWindow.getByRole('heading', {
        name: 'Settings of the Contact details Collection',
      })
    ).toBeVisible();
    const settings = mainWindow.getByRole('main');
    await expect(
      settings.getByLabel('Collection name', { exact: true })
    ).toHaveValue('Contact details');
    await expect(
      settings.getByLabel('Collection slug', { exact: true })
    ).toHaveValue('contact-details');
    await expect(
      settings.getByText('Shown wherever this Collection appears.')
    ).toBeVisible();

    // The one option that tells it from every other Collection, which these
    // settings say rather than offer, since it cannot change.
    await expect(
      settings.getByText('Holds one Entry. This cannot change later.')
    ).toBeVisible();

    // The fields below the rule are headed by what they belong to, which is
    // the heading the page's own fields stand under.
    await expect(
      settings.getByRole('heading', { name: "Define this Collection's fields" })
    ).toBeVisible();

    // Delete names it as a Collection, in the menu, in the question and on the
    // button that carries it out.
    await mainWindow
      .getByRole('button', { name: 'More for Contact details' })
      .click();
    await mainWindow
      .getByRole('menuitem', { name: 'Delete Collection' })
      .click();
    const dialog = mainWindow.getByRole('alertdialog');
    await expect(dialog.getByText('Delete Contact details?')).toBeVisible();
    await expect(
      dialog.getByText(
        'Every Entry of this Collection goes with it, in every language, and for everyone on this Project once you sync.'
      )
    ).toBeVisible();
    await dialog.getByRole('button', { name: 'Delete Collection' }).click();

    await expect(
      mainWindow.getByText('Collection Contact details deleted')
    ).toBeVisible();
    await expect(
      projectSidebar(mainWindow).getByRole('link', {
        name: 'Contact details',
        exact: true,
      })
    ).toHaveCount(0);
  });

  test('says Sammlung in German, wherever it says what it is', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow, { language: 'de' });
    const project = await createProjectViaIpc(mainWindow);
    const singleEntry = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      ...contactDetails,
    });

    await navigate(mainWindow, `#/projects/${project.id}/dashboard`);
    await waitForProjectCard(mainWindow, project.name);
    const sidebar = projectSidebar(mainWindow);
    await expect(sidebar.getByText('Mit einem Eintrag')).toBeVisible();
    await expect(
      sidebar.getByRole('link', {
        name: 'Sammlung mit einem Eintrag anlegen',
      })
    ).toBeVisible();

    await navigateToSingleEntryCreate(mainWindow, project.id);
    await expect(
      mainWindow.getByRole('heading', {
        name: 'Sammlung mit einem Eintrag anlegen',
        exact: true,
      })
    ).toBeVisible();
    const empty = mainWindow.getByRole('main');
    await expect(
      empty.getByLabel('Name der Sammlung', { exact: true })
    ).toBeVisible();
    await expect(
      empty.getByText(
        'Enthält einen Eintrag. Das lässt sich später nicht ändern.'
      )
    ).toBeVisible();

    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: singleEntry.id,
    });
    await expect(
      mainWindow.getByRole('heading', {
        name: 'Einstellungen der Sammlung Contact details',
      })
    ).toBeVisible();
    await expect(
      mainWindow.getByRole('heading', {
        name: 'Lege die Felder dieser Sammlung fest',
      })
    ).toBeVisible();
    await mainWindow
      .getByRole('button', { name: 'Mehr für Contact details' })
      .click();
    await expect(
      mainWindow.getByRole('menuitem', { name: 'Sammlung löschen' })
    ).toBeVisible();

    // And no screen of it carries the word for a kind of its own.
    await expect(mainWindow.getByText(/Einzel-Eintr/u)).toHaveCount(0);
  });

  test('says a slug another Collection already uses below the slug that was typed', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    // The Collection that already holds the slug the next one is given.
    await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      ...contactDetails,
    });

    await navigateToSingleEntryCreate(mainWindow, project.id);
    await fillCollectionForm(mainWindow, singleEntrySettingsOf);
    await addFieldDefinition(mainWindow, { label: 'Phone' });
    await chooseEntryTitleField(mainWindow, 'Phone');
    await mainWindow
      .getByRole('main')
      .getByRole('button', { name: 'Create Collection' })
      .click();

    // Core refuses the slug whichever Collection holds it, and both groups of
    // the sidebar hold Collections, so one sentence says it for both.
    await expect(
      mainWindow.getByText(
        'Another Collection in this Project already uses this slug. Choose another one.'
      )
    ).toBeVisible();
    await expect(
      mainWindow
        .getByRole('main')
        .getByLabel('Collection slug', { exact: true })
    ).toHaveAttribute('aria-invalid', 'true');
  });

  test('is offered as a Collection where a field points at Entries', async ({
    mainWindow,
  }) => {
    // It drives two fields' settings, a save, a delete and a fresh boot after
    // it, which is more than one test's own budget.
    test.slow();
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const singleEntry = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      ...contactDetails,
      fieldDefinitions: [textFieldDefinition({ slug: 'title' })],
    });
    // The two fields that let an Entry point at another one, which is where
    // it is offered beside every other Collection.
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        textFieldDefinition({ slug: 'title' }),
        referenceFieldDefinition(),
        markdownFieldDefinition({
          features: {
            ...markdownFieldDefinition().features,
            entryReferences: true,
          },
        }),
      ],
    });

    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });

    // The entry field's own settings: the list, the way to add to it and the
    // note that stands while it is empty name Collections, since a Collection
    // that holds one Entry is offered in the same menu as every other.
    const related = await chooseFieldDefinition(mainWindow, 'Related');
    const addToRelated = related.getByRole('button', {
      name: 'Add Collection',
      exact: true,
    });
    await expect(
      related.getByRole('group', { name: 'From Collections', exact: true })
    ).toBeVisible();
    await expect(addToRelated).toBeVisible();
    await expect(
      related.getByText('Every Collection is allowed.')
    ).toBeVisible();

    // It stands in that menu by its own name, and the row it becomes says what
    // it was added to.
    await addToRelated.click();
    await mainWindow.getByRole('menuitem', { name: 'Contact details' }).click();
    await expect(
      related.getByRole('button', {
        name: 'Remove Contact details from From Collections',
        exact: true,
      })
    ).toBeVisible();

    // The markdown field draws the same list for the Entries its text may
    // link, and names it the same way.
    const body = await chooseFieldDefinition(mainWindow, 'Body');
    await expect(
      body.getByRole('group', { name: 'Entries from Collections', exact: true })
    ).toBeVisible();
    await expect(
      body.getByText(
        'Editors can only link an Entry of these Collections. Every Collection is allowed while this is empty.'
      )
    ).toBeVisible();
    await expect(
      body.getByRole('button', { name: 'Add Collection', exact: true })
    ).toBeVisible();

    // What the field points at once the Collection itself is gone: the read of
    // it failed, so the row says a Collection is gone.
    await mainWindow.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(
      mainWindow.getByText('Collection Articles saved')
    ).toBeVisible();
    await deleteCollectionViaIpc(mainWindow, {
      projectId: project.id,
      id: singleEntry.id,
    });
    // A fresh boot on the same address, so nothing of the deleted Collection
    // is left in what the screen reads.
    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    const gone = await chooseFieldDefinition(mainWindow, 'Related');
    await expect(
      gone.getByText('A Collection that is gone', { exact: true })
    ).toBeVisible();
  });

  test('keeps a Collection that lists its Entries beside it', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      ...contactDetails,
    });
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [textFieldDefinition({ slug: 'title' })],
    });
    await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: { title: stringValue({ en: 'Spring opening hours' }) },
    });
    await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: { title: stringValue({ en: 'A new workshop' }) },
    });

    await navigateToCollection(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });

    // The Collection keeps its own address, its list of Entries and the line
    // that says none of them is open.
    await verifyCurrentRouteHash(
      mainWindow,
      `#/projects/${project.id}/collections/${collection.id}`
    );
    await expect(
      mainWindow.getByRole('navigation', { name: 'Articles' })
    ).toBeVisible();
    await expect(mainWindow.locator('[data-slot="entry-row"]')).toHaveCount(2);
    await expect(mainWindow.getByText('No Entry chosen')).toBeVisible();

    // And its Entry opens beside that list, which stays as it is.
    await entryRow(mainWindow, 'Spring opening hours').click();
    await expect(
      mainWindow.getByRole('heading', {
        name: 'Spring opening hours',
        level: 1,
      })
    ).toBeVisible();
    await expect(mainWindow.locator('[data-slot="entry-row"]')).toHaveCount(2);
    await expect(
      mainPanel(mainWindow).locator('[data-slot="pane"] [data-slot="pane"]')
    ).toHaveCount(3);
  });
});
