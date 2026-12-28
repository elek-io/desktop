import { expect, type Locator, type Page } from '@playwright/test';

import { closeApp, launchApp, test } from '../fixtures/electronApp.js';
import { relaunchApp } from '../helpers/app.js';
import {
  createAssetViaIpc,
  deleteOpenAsset,
  makeTempFile,
  openAsset,
  pngBytes,
} from '../helpers/asset.js';
import {
  addFieldDefinition,
  createCollection,
  createCollectionViaIpc,
  navigateToCollection,
  navigateToCollectionCreate,
  navigateToCollectionSettings,
  numberFieldDefinition,
  textFieldDefinition,
} from '../helpers/collection.js';
import {
  componentRow,
  createComponentViaIpc,
  fillComponentForm,
  listComponentsViaIpc,
  navigateToComponent,
  navigateToComponentCreate,
  openDeleteComponent,
} from '../helpers/component.js';
import { confirmDialog } from '../helpers/dialog.js';
import {
  createEntryViaIpc,
  deleteOpenEntry,
  entryRow,
  fillEntryForm,
  listEntriesViaIpc,
  navigateToEntryCreate,
  navigateToEntryUpdate,
  stringValue,
} from '../helpers/entry.js';
import { stubCoreReject, stubCoreResolve } from '../helpers/ipc.js';
import {
  mainPanel,
  navigate,
  navigationRows,
  projectCard,
  reloadWindow,
  waitForProjectCard,
} from '../helpers/navigation.js';
import {
  breakProjectFile,
  createProjectViaIpc,
  listProjectsViaIpc,
  navigateToAssets,
  navigateToProjectSettings,
  projectCardOf,
  saveProjectWithCoreVersion,
  setRemoteOriginUrlViaIpc,
} from '../helpers/project.js';
import { createReleaseViaIpc, listReleasesViaIpc } from '../helpers/release.js';
import { setupRemote } from '../helpers/remote.js';
import { setTheme } from '../helpers/theme.js';
import {
  chooseAppLanguage,
  readUserViaIpc,
  setUserViaIpc,
  waitForUserLoaded,
} from '../helpers/user.js';
import {
  MINIMUM_WINDOW_SIZE,
  resizeWindow,
  waitForLayout,
} from '../helpers/window.js';

/**
 * How the words of the app behave once they come from the catalog: which
 * language the document declares, and what a toast says after a change went
 * through and after one did not.
 */

test.describe('The app in one language', () => {
  test('the document declares the language the words are in', async ({
    mainWindow,
  }) => {
    // Before a User exists the app is in the source locale, which index.html
    // already declares, and the renderer keeps it there. The first start is the
    // one screen then, since the gate on the root route settles every address
    // on it until a User exists.
    await navigate(mainWindow, '#/welcome');
    await expect(mainWindow.locator('html')).toHaveAttribute('lang', 'en');

    // A User whose language Desktop carries a catalog for.
    await setUserViaIpc(mainWindow, { language: 'en' });
    await navigate(mainWindow, '#/projects');
    await waitForUserLoaded(mainWindow);
    await expect(mainWindow.locator('html')).toHaveAttribute('lang', 'en');

    // The other language it carries, which it declares as that one.
    await setUserViaIpc(mainWindow, { language: 'de' });
    await reloadWindow(mainWindow);
    await navigate(mainWindow, '#/projects');
    await waitForUserLoaded(mainWindow);
    await expect(mainWindow.locator('html')).toHaveAttribute('lang', 'de');

    // A language Desktop has no catalog for. The user menu offers only the
    // catalogs it carries, so such a language can only come from a User
    // written outside it, which is what this seeds. Its words stay English, so
    // that is what the document has to declare rather than the language asked
    // for, and what the menu says the app is set to.
    await setUserViaIpc(mainWindow, { language: 'fr' });
    await reloadWindow(mainWindow);
    await navigate(mainWindow, '#/projects');
    await waitForUserLoaded(mainWindow);
    await expect(mainWindow.locator('html')).toHaveAttribute('lang', 'en');

    await mainWindow.getByRole('button', { name: /Test User/ }).click();
    const menu = mainWindow.getByRole('menu').first();
    await expect(
      menu.getByRole('menuitem', { name: 'Language' })
    ).toContainText('English');
  });

  test('a toast says what happened to what, and never reads as a method and an object', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow, {
      name: 'Autohaus Ebersfelde',
    });
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
    });

    // A change the Project's settings make, which ends in a toast with nothing
    // to answer.
    await navigateToProjectSettings(mainWindow, project.id);
    await expect(mainWindow.getByLabel('Name', { exact: true })).toHaveValue(
      'Autohaus Ebersfelde'
    );
    await mainWindow.getByLabel('Name', { exact: true }).fill('Autohaus Thamm');
    await mainWindow.getByRole('button', { name: 'Save' }).click();
    const projectToast = mainWindow.getByText('Project Autohaus Thamm saved', {
      exact: true,
    });
    await expect(projectToast).toBeVisible();
    const shown = [(await projectToast.innerText()).trim()];

    // And a change to a Collection, from the other end of the app.
    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    await expect(
      mainWindow
        .getByRole('main')
        .getByLabel('Collection name', { exact: true })
    ).toHaveValue('Articles');
    await mainWindow

      .getByRole('main')
      .getByLabel('Collection name', { exact: true })
      .fill('Blog posts');
    await mainWindow.getByRole('button', { name: 'Save' }).click();
    const collectionToast = mainWindow.getByText(
      'Collection Blog posts saved',
      {
        exact: true,
      }
    );
    await expect(collectionToast).toBeVisible();
    shown.push((await collectionToast.innerText()).trim());

    // And an Entry, which Core gives no name of its own, so its toast names the
    // kind of object rather than the Entry.
    await navigateToEntryCreate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    await fillEntryForm(mainWindow, { Title: 'Zwei Hallen, ein Dach' });
    await mainWindow.getByRole('button', { name: 'Create Article' }).click();
    const entryToast = mainWindow.getByText('Entry created', { exact: true });
    await expect(entryToast).toBeVisible();
    shown.push((await entryToast.innerText()).trim());

    // No toast reads as the call that produced it, which is what the sentences
    // above replaced. A fallback to `{method} {objectType}` would show one of
    // these pairs.
    const methods = [
      'create',
      'update',
      'delete',
      'clone',
      'set',
      'save',
      'synchronize',
      'release',
      'start',
      'stop',
    ];
    const objectTypes = [
      'project',
      'asset',
      'collection',
      'component',
      'entry',
      'value',
      'api',
      'user',
      'report',
    ];
    const asCall = new RegExp(
      `^(${methods.join('|')}) (${objectTypes.join('|')})$`
    );

    expect(shown).toHaveLength(3);
    for (const text of shown) {
      expect(text).not.toMatch(asCall);
    }
  });

  test('a toast after a create names what was created', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);

    // Both forms are driven rather than the call behind them, so the name in
    // each toast is the one the editor just typed.
    await navigateToCollectionCreate(mainWindow, project.id);
    await createCollection(mainWindow, {
      namePlural: 'Events',
      nameSingular: 'Event',
      description: 'What the dealership puts on',
      slugPlural: 'events',
      slugSingular: 'event',
      field: { label: 'Headline', description: 'The headline of the event' },
    });
    await expect(
      mainWindow.getByText('Collection Events created', { exact: true })
    ).toBeVisible();

    await navigateToComponentCreate(mainWindow, project.id);
    await fillComponentForm(mainWindow, { name: 'Teaser', slug: 'teaser' });
    await addFieldDefinition(mainWindow, {
      label: 'Headline',
      description: 'The headline of the teaser',
    });
    await mainWindow.getByRole('button', { name: 'Create Component' }).click();
    await expect(
      mainWindow.getByText('Component Teaser created', { exact: true })
    ).toBeVisible();
  });

  test('a toast names a Collection and a Component the way the screen does', async ({
    mainWindow,
  }) => {
    // A Collection's and a Component's name is content, stored per language, so
    // the toast has to read it through the chain a screen reads it through: the
    // User's language, then the Project's default, then English. Both records
    // below answer in both languages, with different words, so each language
    // that can stand first in the chain gives a different name. Only the
    // User's language gives the one every screen here shows.
    await setUserViaIpc(mainWindow, { language: 'de' });
    const project = await createProjectViaIpc(mainWindow, {
      settings: { language: { default: 'en', supported: ['en', 'de'] } },
    });
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      name: {
        singular: { en: 'Article', de: 'Nachricht' },
        plural: { en: 'Articles', de: 'Nachrichten' },
      },
      description: {
        en: 'What the dealership says',
        de: 'Was das Autohaus sagt',
      },
      fieldDefinitions: [
        textFieldDefinition({ label: { en: 'Title', de: 'Titel' } }),
      ],
    });
    const component = await createComponentViaIpc(mainWindow, {
      projectId: project.id,
      name: { en: 'Teaser', de: 'Anreisser' },
      fieldDefinitions: [
        textFieldDefinition({ label: { en: 'Title', de: 'Titel' } }),
      ],
    });

    // The Collection, on the screen it is changed on. Its heading is the name
    // the screen resolved, while the input beside it holds the Project's
    // default language, which is the other name in the record. Neither name is
    // edited here, so the toast after the save has to carry the heading's one.
    // The User reads the app in German, so every word of the app itself is
    // German here while the two names stay what somebody wrote.
    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    await expect(
      mainWindow.getByRole('heading', {
        name: 'Einstellungen der Sammlung Nachrichten',
      })
    ).toBeVisible();
    await expect(
      mainWindow.getByRole('main').getByLabel('Name der Sammlung', {
        exact: true,
      })
    ).toHaveValue('Articles');
    await mainWindow
      .getByRole('main')
      .getByLabel('Beschreibung', { exact: true })
      .fill('What the dealership announces');
    await mainWindow.getByRole('button', { name: 'Speichern' }).click();
    await expect(
      mainWindow.getByText('Sammlung Nachrichten gespeichert', { exact: true })
    ).toBeVisible();
    // The save lands on the Collection itself, whose list of Entries carries
    // the same name again, with how many it holds beside it, so the two cannot
    // disagree.
    await expect(
      mainWindow.getByRole('heading', { name: /^Nachrichten\b/ })
    ).toBeVisible();

    // And the Component, whose name is one record rather than two.
    await navigateToComponent(mainWindow, {
      projectId: project.id,
      componentId: component.id,
    });
    await expect(
      mainWindow.getByRole('heading', {
        name: 'Einstellungen der Komponente Anreisser',
      })
    ).toBeVisible();
    const settings = mainWindow.getByRole('main');
    await expect(
      settings.getByLabel('Name der Komponente', { exact: true })
    ).toHaveValue('Teaser');
    await settings
      .getByLabel('Slug der Komponente', { exact: true })
      .fill('anreisser');
    await mainWindow
      .getByRole('button', { name: 'Speichern', exact: true })
      .click();
    await expect(
      mainWindow.getByText('Komponente Anreisser gespeichert', { exact: true })
    ).toBeVisible();
    // The list beside it names each Component the same way.
    await expect(componentRow(mainWindow, 'Anreisser')).toBeVisible();
  });

  test('a toast after a delete names what went', async ({
    mainWindow,
  }, testInfo) => {
    // A delete answers with nothing, so each sentence below names the object
    // out of the cache entry the delete then clears. This is where the name
    // matters most: the object is gone, so nobody can open it afterwards to
    // see which one went.
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow, {
      name: 'Autohaus Ebersfelde',
    });
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
    });
    const component = await createComponentViaIpc(mainWindow, {
      projectId: project.id,
    });
    const entry = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: { title: stringValue({ en: 'Spring opening hours' }) },
    });
    const filePath = makeTempFile(testInfo, 'logo.png', pngBytes);
    await createAssetViaIpc(mainWindow, {
      projectId: project.id,
      filePath,
      // Core slugifies an Asset's name on write, so this is the name the grid
      // shows and the one the toast has to carry.
      name: 'company-logo',
    });

    // The Entry, by the one name Desktop gives it, which its Collection's
    // chosen field holds rather than the Entry itself. It goes before its
    // Collection, which would take it along.
    await navigateToEntryUpdate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      entryId: entry.id,
    });
    await deleteOpenEntry(mainWindow, {
      title: 'Spring opening hours',
      entryName: 'Article',
    });
    await expect(
      mainWindow.getByText('Entry Spring opening hours deleted', {
        exact: true,
      })
    ).toBeVisible();

    // The Collection, whose name is content stored per language and so goes
    // through the same chain a screen reads it through.
    await navigateToCollectionSettings(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    await mainWindow.getByRole('button', { name: /^More for / }).click();
    await mainWindow
      .getByRole('menuitem', { name: 'Delete Collection' })
      .click();
    await mainWindow
      .getByRole('alertdialog')
      .getByRole('button', { name: 'Delete Collection' })
      .click();
    await expect(
      mainWindow.getByText('Collection Articles deleted', { exact: true })
    ).toBeVisible();

    // The Component, the same.
    await navigateToComponent(mainWindow, {
      projectId: project.id,
      componentId: component.id,
    });
    const confirm = await openDeleteComponent(mainWindow, 'Teaser');
    await confirm
      .getByRole('button', { name: 'Delete Component', exact: true })
      .click();
    await expect(
      mainWindow.getByText('Component Teaser deleted', { exact: true })
    ).toBeVisible();

    // The Asset, named the way its card names it, by file name.
    await navigateToAssets(mainWindow, project.id);
    await openAsset(mainWindow, 'company-logo.png');
    await deleteOpenAsset(mainWindow, 'company-logo.png');
    await expect(
      mainWindow.getByText('Asset company-logo.png deleted', { exact: true })
    ).toBeVisible();

    // And the Project, last, because it takes the rest with it. A Project with
    // no Git repository is deleted rather than removed, from the one confirm
    // that says it cannot be brought back.
    await navigateToProjectSettings(mainWindow, project.id);
    await mainWindow
      .getByRole('button', { name: 'Delete Project', exact: true })
      .click();
    await confirmDialog(mainWindow, 'Delete Project');
    await expect(
      mainWindow.getByText('Autohaus Ebersfelde deleted', {
        exact: true,
      })
    ).toBeVisible();
  });

  test('a failure toast says what did not happen, and nothing of what failed', async ({
    mainWindow,
    electronApp,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow, {
      name: 'Autohaus Ebersfelde',
    });

    await navigateToProjectSettings(mainWindow, project.id);
    await expect(mainWindow.getByLabel('Name', { exact: true })).toHaveValue(
      'Autohaus Ebersfelde'
    );
    await mainWindow.getByLabel('Name', { exact: true }).fill('Autohaus Thamm');

    // A failure the save has no handling of its own for, which reaches the
    // error screen while the mutation's own toast still shows. What it throws
    // carries a message no editor could read, which is what the toast's own
    // sentence replaces.
    await stubCoreReject(electronApp, 'core:projects:update');
    await mainWindow.getByRole('button', { name: 'Save' }).click();

    const toast = mainWindow.getByText('Could not save the Project');
    await expect(toast).toBeVisible();

    // The whole sentence, so nothing of the call, the error's type, an id or
    // what was thrown rode along with it.
    expect((await toast.innerText()).trim()).toBe('Could not save the Project');
  });
});

/**
 * The app in its second language: where it takes the language from before a
 * User exists, what choosing one in the user menu does, and whether the German
 * words fit where the English ones stand.
 */

test.describe('The app in German', () => {
  test('turns every screen German at once, and opens in German again after a restart', async ({
    electronApp,
    mainWindow,
  }, testInfo) => {
    // An English computer with an English User, which is where the switch in
    // the user menu is the only thing that can turn the app German.
    await setUserViaIpc(mainWindow, { name: 'Mara Klein', language: 'en' });
    await navigate(mainWindow, '#/projects');
    await waitForUserLoaded(mainWindow, 'Mara Klein');
    await expect(
      mainWindow.getByRole('button', { name: 'Create Project' })
    ).toBeVisible();

    await chooseAppLanguage(mainWindow, {
      user: 'Mara Klein',
      language: 'Deutsch',
    });

    // Every screen follows at once, without a reload: the page behind the
    // menu, the menu itself and the document's own language.
    await expect(
      mainWindow.getByRole('button', { name: 'Projekt anlegen' })
    ).toBeVisible();
    await expect(
      mainWindow.getByRole('button', { name: 'Create Project' })
    ).toBeHidden();
    await expect(mainWindow.locator('html')).toHaveAttribute('lang', 'de');
    // The menu the language was chosen in is still open, so it is read where
    // it stands. Pressing the avatar again would close it, and what is read
    // then is a menu already on its way out of the DOM.
    const menu = mainWindow.locator('[data-slot="dropdown-menu-content"]');
    await expect(menu.getByRole('menuitem', { name: 'Sprache' })).toContainText(
      'Deutsch'
    );
    await expect(
      menu.getByRole('menuitem', { name: 'Darstellung' })
    ).toBeVisible();
    await mainWindow.keyboard.press('Escape');

    // And the app comes back German on a computer that is still set to
    // English, so the language chosen in the menu outlives a restart and wins
    // over the computer's.
    const { app, window } = await relaunchApp(testInfo, electronApp, {
      lang: 'en',
    });
    try {
      await expect(window).toHaveURL(/#\/projects$/);
      await expect(
        window.getByRole('button', { name: 'Projekt anlegen' })
      ).toBeVisible();
      await expect(window.locator('html')).toHaveAttribute('lang', 'de');
    } finally {
      await closeApp(app);
    }
  });

  test('says in German what another version of elek.io saved, and what to do about it', async ({
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow, { name: 'Mara Klein', language: 'de' });
    const older = await createProjectViaIpc(mainWindow, { name: 'Website' });
    const newer = await createProjectViaIpc(mainWindow, { name: 'Autohaus' });
    const broken = await createProjectViaIpc(mainWindow, { name: 'Kaputt' });
    saveProjectWithCoreVersion(testInfo, older.id, '0.31.0');
    saveProjectWithCoreVersion(testInfo, newer.id, '0.33.0');
    breakProjectFile(testInfo, broken.id);
    await navigate(mainWindow, '#/projects');

    // One message per group, in the German ci asks for: the upgrade of a
    // Project is "aktualisieren" and the update of elek.io Desktop stays
    // "Update", so the two never read as one thing.
    await expect(
      mainWindow.locator('[data-slot="project-group-message"]')
    ).toContainText([
      'Eine ältere Version von elek.io hat 1 Projekt auf diesem Computer gespeichert. Aktualisiere es, um es in dieser Version zu öffnen.',
      'Eine neuere Version von elek.io hat 1 Projekt auf diesem Computer gespeichert. Starte elek.io Desktop neu, um nach einem Update zu suchen',
      'elek.io Desktop kann 1 Projekt auf diesem Computer nicht lesen. Frag die Person, die es eingerichtet hat.',
    ]);

    // A card whose Project's name could not be read says what it is, and its
    // More button says it too.
    const unnamed = projectCardOf(mainWindow, 'Nicht lesbares Projekt');
    await expect(
      unnamed.getByRole('button', {
        name: 'Mehr für ein nicht lesbares Projekt',
      })
    ).toBeVisible();

    // Core could not read where such a Project syncs, so its card says that
    // rather than that this computer holds its only copy.
    await expect(
      unnamed.getByText('Nicht lesbar, wo es synchronisiert wird')
    ).toBeVisible();

    // The card's menu holds what the Project's Settings hold, in the German
    // that keeps Löschen and Entfernen apart, and the dialog it opens says
    // what goes and what elek.io Desktop could not read.
    await unnamed.getByRole('button', { name: /Mehr für/ }).click();
    await mainWindow.getByRole('menuitem', { name: 'Projekt löschen' }).click();
    const confirm = mainWindow.getByRole('alertdialog');
    await expect(
      confirm.getByText('Sein Ordner hier wird mit allem darin gelöscht.')
    ).toBeVisible();
    await expect(
      confirm.getByText(
        'elek.io Desktop konnte nicht lesen, wo dieses Projekt synchronisiert wird. Sein Ordner hier ist vielleicht die einzige Kopie.'
      )
    ).toBeVisible();
    await confirm.getByRole('button', { name: 'Abbrechen' }).click();
    await expect(confirm).toBeHidden();

    // And the Upgrade dialog, named for its Project.
    await projectCardOf(mainWindow, 'Website')
      .getByRole('button', { name: 'Website aktualisieren' })
      .click();
    const dialog = mainWindow.getByRole('dialog', {
      name: 'Website aktualisieren?',
    });
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByText(
        'Alle, die an diesem Projekt arbeiten, brauchen dann diese Version von elek.io Desktop oder eine neuere, um es zu synchronisieren.'
      )
    ).toBeVisible();
    await expect(
      dialog.getByRole('button', { name: 'Projekt aktualisieren' })
    ).toBeVisible();

    // The upgrade itself, whose toast says the Project was upgraded rather
    // than updated.
    await dialog.getByRole('button', { name: 'Projekt aktualisieren' }).click();
    await expect(
      mainWindow.getByText('Website aktualisiert', { exact: true })
    ).toBeVisible();
  });

  test('is what a first start on a German computer is read and created in', async (// No window of the fixture's own, since this launches the app itself to
  // set the language of the computer it starts on.
  // eslint-disable-next-line no-empty-pattern
  {}, testInfo) => {
    // The computer's language, which is Chromium's one application locale and
    // what the renderer reads before any User exists.
    const app = await launchApp(testInfo, { lang: 'de' });
    try {
      const window = await app.firstWindow({ timeout: 20000 });

      // The first start is the one screen while there is no User, and it is
      // drawn in German, with the document saying so.
      await expect(
        window.getByRole('heading', { name: 'Willkommen bei elek.io Desktop' })
      ).toBeVisible();
      await expect(window.locator('html')).toHaveAttribute('lang', 'de');
      await expect(
        window.getByText('Beginne mit deinem Namen und deiner E-Mail-Adresse.')
      ).toBeVisible();

      // The User it creates reads the app in German, so the screen it lands on
      // is German too and nothing has to be switched by hand.
      await window.getByLabel('Name', { exact: true }).fill('Mara Klein');
      await window
        .getByLabel('E-Mail-Adresse', { exact: true })
        .fill('mara@autohaus-ebersfelde.de');
      await window.getByRole('button', { name: 'Weiter' }).click();
      await expect(window).toHaveURL(/#\/projects$/);
      await expect(
        window.getByText('Lege dein erstes Projekt an')
      ).toBeVisible();

      expect((await readUserViaIpc(window))?.language).toBe('de');
    } finally {
      await closeApp(app);
    }
  });

  test('is not what a first start on a computer Desktop has no words for is read in', async (// eslint-disable-next-line no-empty-pattern
  {}, testInfo) => {
    // French, which Core supports as a content language while Desktop carries
    // no catalog for it, so the app and the User it creates fall back to the
    // language its words are written in.
    const app = await launchApp(testInfo, { lang: 'fr' });
    try {
      const window = await app.firstWindow({ timeout: 20000 });

      await expect(
        window.getByRole('heading', { name: 'Welcome to elek.io Desktop' })
      ).toBeVisible();
      await expect(window.locator('html')).toHaveAttribute('lang', 'en');

      await window.getByLabel('Name', { exact: true }).fill('Chloé Martin');
      await window
        .getByLabel('Email address', { exact: true })
        .fill('chloe@elek.io');
      await window.getByRole('button', { name: 'Continue' }).click();
      await expect(window).toHaveURL(/#\/projects$/);

      expect((await readUserViaIpc(window))?.language).toBe('en');
    } finally {
      await closeApp(app);
    }
  });

  test('finds an Entry by the title its row shows, whichever language that is', async ({
    mainWindow,
  }) => {
    // A Project whose default language is English with a User who reads it in
    // German, which is the editor at a German client working on a Project a
    // developer set up in English. Each Entry carries a different title in
    // each language, so a filter that read the other one would find nothing.
    await setUserViaIpc(mainWindow, { language: 'de' });
    const project = await createProjectViaIpc(mainWindow, {
      settings: { language: { default: 'en', supported: ['en', 'de'] } },
    });
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      name: {
        singular: { en: 'Article', de: 'Nachricht' },
        plural: { en: 'Articles', de: 'Nachrichten' },
      },
      description: {
        en: 'What the dealership says',
        de: 'Was das Autohaus sagt',
      },
      fieldDefinitions: [
        textFieldDefinition({ label: { en: 'Title', de: 'Titel' } }),
      ],
    });
    await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({
          en: 'Spring opening hours',
          de: 'Öffnungszeiten im Frühling',
        }),
      },
    });
    await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({
          en: 'Two halls, one roof',
          de: 'Zwei Hallen, ein Dach',
        }),
      },
    });

    await navigateToCollection(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    const filter = mainWindow.getByLabel('Nachrichten filtern');
    await expect(
      entryRow(mainWindow, 'Öffnungszeiten im Frühling')
    ).toBeVisible();

    // The title the row shows is the German one, so typing it finds that row.
    await filter.fill('Öffnungszeiten');
    await expect(
      entryRow(mainWindow, 'Öffnungszeiten im Frühling')
    ).toBeVisible();
    await expect(entryRow(mainWindow, 'Zwei Hallen, ein Dach')).toBeHidden();

    // And the other row, so the filter narrows rather than showing everything.
    await filter.fill('Hallen');
    await expect(entryRow(mainWindow, 'Zwei Hallen, ein Dach')).toBeVisible();
    await expect(
      entryRow(mainWindow, 'Öffnungszeiten im Frühling')
    ).toBeHidden();

    // The English title of the same Entry is not what its row shows, so it
    // finds nothing.
    await filter.fill('Spring');
    await expect(mainWindow.getByText('Keine Ergebnisse.')).toBeVisible();

    // In English the rows read their English titles, and the filter follows
    // them there.
    await setUserViaIpc(mainWindow, { language: 'en' });
    await reloadWindow(mainWindow);
    await navigateToCollection(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    await mainWindow.getByLabel('Filter Articles').fill('Spring');
    await expect(entryRow(mainWindow, 'Spring opening hours')).toBeVisible();
    await expect(entryRow(mainWindow, 'Two halls, one roof')).toBeHidden();
  });
});

/**
 * Everything on screen that is laid out wider than the box it is drawn in,
 * or everything inside one box of it where `inside` names one.
 *
 * Nothing scrolls such a box, since its own overflow is visible, so what is in
 * it is cut off at the edge or sits on top of its neighbor. It is how a word
 * that is longer in one language than in another shows up, which is what the
 * smallest window the app supports is measured for.
 */
async function overflowingParts(
  page: Page,
  inside?: Locator
): Promise<{ box: string; text: string; over: number }[]> {
  const root = inside ?? page.locator('body');

  return root.evaluate((node: ProbedElement) =>
    Array.from(node.querySelectorAll('*'))
      .filter(
        (element) =>
          element.scrollWidth - element.clientWidth > 1 &&
          getComputedStyle(element).overflowX === 'visible'
      )
      .map((element) => ({
        // The box it is, by what it is in the markup rather than by its words,
        // so the same box is one key in either language.
        box: `${element.tagName}[${element.getAttribute('data-slot') ?? ''}].${element.getAttribute('class') ?? ''}`,
        text: (element.textContent ?? '').trim().slice(0, 60),
        over: element.scrollWidth - element.clientWidth,
      }))
  );
}

/** Whether one word of the interface is cut off inside its own box. */
async function cutOff(locator: Locator): Promise<boolean> {
  return locator.evaluate((node) => node.scrollWidth - node.clientWidth > 1);
}

test.describe('A dialog in German', () => {
  test('opens in German, like the screen it opens on', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow, { name: 'Mara Klein', language: 'de' });
    const project = await createProjectViaIpc(mainWindow);
    await createCollectionViaIpc(mainWindow, { projectId: project.id });

    // The Release dialog, which is the one that reads the Project before it
    // can say anything, so its words arrive after it is open.
    await navigate(mainWindow, `#/projects/${project.id}/releases`);
    await mainWindow
      .getByRole('button', { name: 'Release anlegen', exact: true })
      .click();
    const dialog = mainWindow.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByRole('button', { name: 'Release anlegen' })
    ).toBeVisible();
    await expect(
      dialog.getByRole('button', { name: 'Abbrechen' })
    ).toBeVisible();
    await expect(dialog).toContainText('Version');

    // Nothing of the dialog is left in English.
    await expect(
      dialog.getByRole('button', { name: 'Create Release' })
    ).toBeHidden();
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeHidden();
  });
});

test.describe('A count in German', () => {
  test('is written the way the language on screen writes a thousand, on screen and for a screen reader', async ({
    electronApp,
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow, { name: 'Mara Klein', language: 'de' });
    const project = await createProjectViaIpc(mainWindow);
    await createCollectionViaIpc(mainWindow, { projectId: project.id });

    // How many Entries a Collection holds is Core's own count, and four
    // digits of them is what tells the two formats apart. Stubbed rather than
    // written, since a thousand Entries is a thousand commits.
    await stubCoreResolve(electronApp, 'core:entries:count', 1234);
    await navigate(mainWindow, `#/projects/${project.id}/dashboard`);
    await waitForProjectCard(mainWindow, 'Test Project');

    const row = mainWindow
      .locator(
        '[data-slot="sidebar-content"] [data-slot="sidebar-menu-button"]'
      )
      .filter({ hasText: 'Articles' });
    // The number the row draws, read on its own rather than as part of the
    // row, so the words below cannot stand in for it.
    await expect(row.getByText('1.234', { exact: true })).toBeVisible();
    // And the words a screen reader hears instead of it, which carry the same
    // number in the same format.
    await expect(
      row.getByText('1.234 Einträge', { exact: true })
    ).toBeAttached();

    // The same count stands in the Dashboard's own facts beside that row, so
    // the two cannot write a thousand differently on one screen.
    await expect(
      mainPanel(mainWindow).getByText('1.234', { exact: true })
    ).toBeVisible();

    // And in English, where both read the other way around.
    await setUserViaIpc(mainWindow, { language: 'en' });
    await reloadWindow(mainWindow);
    await stubCoreResolve(electronApp, 'core:entries:count', 1234);
    await navigate(mainWindow, `#/projects/${project.id}/dashboard`);
    await waitForProjectCard(mainWindow, 'Test Project');

    const englishRow = mainWindow
      .locator(
        '[data-slot="sidebar-content"] [data-slot="sidebar-menu-button"]'
      )
      .filter({ hasText: 'Articles' });
    await expect(englishRow.getByText('1,234', { exact: true })).toBeVisible();
    await expect(
      englishRow.getByText('1,234 Entries', { exact: true })
    ).toBeAttached();
    await expect(
      mainPanel(mainWindow).getByText('1,234', { exact: true })
    ).toBeVisible();
  });

  test('stands in the head of a screen and in the size of a file the same way', async ({
    electronApp,
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow, { name: 'Mara Klein', language: 'de' });
    const project = await createProjectViaIpc(mainWindow);
    // A file of a megabyte and a half, which is where a size takes a decimal
    // separator rather than a group separator.
    const filePath = makeTempFile(
      testInfo,
      'prospekt.png',
      Buffer.concat([pngBytes, Buffer.alloc(1536000 - pngBytes.length)])
    );
    const asset = await createAssetViaIpc(mainWindow, {
      projectId: project.id,
      filePath,
      name: 'prospekt',
    });

    // How many Assets the Project holds is Core's own number, which the head
    // of the screen draws beside its title. Stubbed with the one Asset that
    // is really there, so the grid draws a card to read the size off.
    // The shape Core's own list answers with, which the screen reads whole:
    // how many there are, the page it read, and what it could not read.
    const listed = { total: 1234, list: [asset], unreadable: [] };
    await stubCoreResolve(electronApp, 'core:assets:list', listed);
    await navigate(mainWindow, `#/projects/${project.id}/assets`);

    const head = mainPanel(mainWindow).getByRole('heading', { level: 1 });
    await expect(head).toContainText('Assets');
    await expect(head.getByText('1.234', { exact: true })).toBeVisible();
    await expect(
      mainPanel(mainWindow).getByText('PNG, 1,46 MB', { exact: true })
    ).toBeVisible();

    // And in English, where both read the other way around.
    await setUserViaIpc(mainWindow, { language: 'en' });
    await reloadWindow(mainWindow);
    await stubCoreResolve(electronApp, 'core:assets:list', listed);
    await navigate(mainWindow, `#/projects/${project.id}/assets`);

    const englishHead = mainPanel(mainWindow).getByRole('heading', {
      level: 1,
    });
    await expect(englishHead.getByText('1,234', { exact: true })).toBeVisible();
    await expect(
      mainPanel(mainWindow).getByText('PNG, 1.46 MB', { exact: true })
    ).toBeVisible();
  });
});

/**
 * As many of a thing as it takes to tell the two formats apart, each a copy
 * of the one that is really there, so every row draws what a real row draws.
 * `apart` gives each copy what the list keys its rows by, since two rows under
 * one key would be a React warning rather than a row.
 */
function manyOf<T>(
  one: T,
  howMany: number,
  apart: (index: number) => Partial<T>
): T[] {
  return Array.from({ length: howMany }, (_, index) => ({
    ...one,
    ...apart(index),
  }));
}

/** An id of the shape Core writes, with the index in front of it. */
function idAt(index: number, like: string): string {
  return `${index}`.padStart(8, '0') + like.slice(8);
}

/** The list a head of a list says how many of, which is the one it counts. */
type ListOfAHead = 'entries' | 'components' | 'releases' | 'projects';

test.describe('A count in German', () => {
  test('stands in the head of every list the same way', async ({
    electronApp,
    mainWindow,
  }) => {
    test.slow();
    await setUserViaIpc(mainWindow, { name: 'Mara Klein', language: 'de' });
    const project = await createProjectViaIpc(mainWindow, {
      name: 'Autohaus Ebersfelde',
    });
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [textFieldDefinition()],
    });
    await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: { title: stringValue({ en: 'Zwei Hallen, ein Dach' }) },
    });
    await createComponentViaIpc(mainWindow, { projectId: project.id });
    await createReleaseViaIpc(mainWindow, { projectId: project.id });

    // What Core really answers for each list, which is what the copies below
    // are made of: a shape built by hand would be a stub of this suite's own
    // making rather than what a screen draws.
    const entries = await listEntriesViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    const components = await listComponentsViaIpc(mainWindow, project.id);
    const releases = await listReleasesViaIpc(mainWindow, {
      projectId: project.id,
    });
    const projects = await listProjectsViaIpc(mainWindow);
    const entry = entries[0]!;
    const component = components.list[0]!;
    const release = releases.list[0]!;
    const theProject = projects.list[0]!;

    // Four heads, each drawing how many its own list holds. Stubbed rather
    // than written, since a thousand of anything is a thousand commits.
    //
    // Only the list the head is about holds a thousand, and the other three
    // answer what Core really answers, because every screen reads more than
    // the list in its head: a card of the Projects page reads the Project's
    // own state, which is the Releases above and, only for a Project with a
    // Git repository, a check this one never makes, and the switcher in the
    // sidebar reads the Projects. A thousand cards reading a thousand
    // Releases each hand the renderer a million of them, and it draws nothing
    // while it takes them in. A count stands or falls on the list of its own
    // head either way.
    const stubLists = async (thousandsOf: ListOfAHead): Promise<void> => {
      await stubCoreResolve(
        electronApp,
        'core:entries:list',
        thousandsOf === 'entries'
          ? {
              total: 1234,
              list: manyOf(entry, 1234, (index) => ({
                id: idAt(index, entry.id),
              })),
            }
          : { total: entries.length, list: entries }
      );
      await stubCoreResolve(
        electronApp,
        'core:components:list',
        thousandsOf === 'components'
          ? {
              total: 1234,
              list: manyOf(component, 1234, (index) => ({
                id: idAt(index, component.id),
              })),
            }
          : components
      );
      await stubCoreResolve(
        electronApp,
        'core:releases:list',
        thousandsOf === 'releases'
          ? {
              total: 1234,
              list: manyOf(release, 1234, (index) => ({
                version: `0.1.${index}`,
              })),
            }
          : releases
      );
      await stubCoreResolve(
        electronApp,
        'core:projects:list',
        thousandsOf === 'projects'
          ? {
              total: 1234,
              list: manyOf(theProject, 1234, (index) => ({
                id: idAt(index, theProject.id),
              })),
              // Core answers what it could not read beside what it read, and
              // the page counts both, so a stub of the list carries it too.
              unreadable: [],
            }
          : projects
      );
    };

    const heads = (
      language: 'de' | 'en'
    ): { hash: string; name: RegExp; list: ListOfAHead }[] => [
      {
        hash: `#/projects/${project.id}/collections/${collection.id}`,
        name: /^Articles/,
        list: 'entries',
      },
      {
        hash: `#/projects/${project.id}/components`,
        name: language === 'de' ? /^Komponenten/ : /^Components/,
        list: 'components',
      },
      {
        hash: `#/projects/${project.id}/releases`,
        name: /^Releases/,
        list: 'releases',
      },
      {
        hash: '#/projects',
        name: language === 'de' ? /^Auf diesem Computer/ : /^On this computer/,
        list: 'projects',
      },
    ];

    for (const [language, grouped] of [
      ['de', '1.234'],
      ['en', '1,234'],
    ] as const) {
      if (language === 'en') {
        await setUserViaIpc(mainWindow, { language: 'en' });
        await reloadWindow(mainWindow);
      }

      for (const head of heads(language)) {
        await stubLists(head.list);
        await navigate(mainWindow, head.hash);

        // The number the head draws beside its title, read on its own so the
        // rows below it cannot stand in for it. It is the title's own last
        // word in a pane's head and the span beside it on the Projects page,
        // so the head around the title is what holds both.
        const title = mainPanel(mainWindow)
          .getByRole('heading', { name: head.name })
          .first();
        await expect(title, `${head.hash} in ${language}`).toBeVisible();
        await expect(
          title.locator('..').getByText(grouped, { exact: true }),
          `${head.hash} in ${language}`
        ).toBeVisible();
      }
    }
  });

  test('stands in a row of what a Release would publish', async ({
    electronApp,
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow, { name: 'Mara Klein', language: 'de' });
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [textFieldDefinition()],
    });
    await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: { title: stringValue({ en: 'Zwei Hallen, ein Dach' }) },
    });

    // What Core would publish, read for real and then stubbed with as many
    // Entry changes as it takes to tell the two formats apart, so the row
    // keeps the shape Core answers with.
    const diff = await mainWindow.evaluate(
      async (projectId) => window.ipc.core.releases.prepare({ projectId }),
      project.id
    );
    const added = diff.entryChanges.filter(
      (change) => change.changeType === 'added'
    );
    expect(added.length).toBeGreaterThan(0);
    await stubCoreResolve(electronApp, 'core:releases:prepare', {
      ...diff,
      entryChanges: Array.from(
        { length: 1234 },
        (_, index) => added[index % added.length]
      ),
    });

    await navigate(mainWindow, `#/projects/${project.id}/releases`);
    await mainWindow
      .getByRole('button', { name: 'Release anlegen', exact: true })
      .click();
    const dialog = mainWindow.getByRole('dialog');
    await expect(dialog).toBeVisible();

    const row = dialog
      .locator('[data-slot="release-changes"] li')
      .filter({ hasText: 'Einträge hinzugefügt' });
    await expect(row.locator('[data-slot="release-change-count"]')).toHaveText(
      '1.234'
    );
  });
});

test.describe('A number inside a German sentence', () => {
  test('is grouped where the language groups it, in a field rule and in a refusal', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow, { name: 'Mara Klein', language: 'de' });
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        // Bounds an editor set, which is where a number in a sentence passes
        // a thousand: how long a text may be, and how large a number may be.
        textFieldDefinition({ min: 100, max: 20000 }),
        numberFieldDefinition({ min: 1000, max: 500000 }),
      ],
    });

    await navigate(
      mainWindow,
      `#/projects/${project.id}/collections/${collection.id}/create`
    );

    // The rules a field states before anybody saves, which splice both bounds
    // into one sentence.
    await expect(
      mainPanel(mainWindow).getByText('Erforderlich, 100 bis 20.000 Zeichen')
    ).toBeVisible();
    await expect(
      mainPanel(mainWindow).getByText('Erforderlich, 1.000 bis 500.000')
    ).toBeVisible();

    // And the words a refused Value is explained in, which carry the bound
    // the Value broke. The Title is refused as well, since it asks for 100
    // characters, which is what makes this one submit rather than two.
    await mainWindow.getByLabel('Rating', { exact: true }).fill('900000');
    await mainWindow.getByLabel('Title', { exact: true }).fill('Zwei Hallen');
    await mainWindow
      .getByRole('button', { name: 'Article anlegen', exact: true })
      .click();
    await expect(
      mainPanel(mainWindow).getByText('Nutze 500.000 oder weniger.')
    ).toBeVisible();
    await expect(
      mainPanel(mainWindow).getByText('Nutze mindestens 100 Zeichen.')
    ).toBeVisible();
  });
});

test.describe('German at the smallest window', () => {
  for (const theme of ['light', 'dark'] as const) {
    test(`fits every word where its English one stands, in ${theme} mode`, async ({
      electronApp,
      mainWindow,
    }) => {
      // Two walks over every screen, so what is measured is the German
      // against the English rather than against nothing: a box the English
      // words already overflow is not something this language did.
      test.slow();
      await setUserViaIpc(mainWindow, { name: 'Mara Klein', language: 'en' });
      const project = await createProjectViaIpc(mainWindow, {
        name: 'Autohaus Ebersfelde',
      });
      const collection = await createCollectionViaIpc(mainWindow, {
        projectId: project.id,
        fieldDefinitions: [textFieldDefinition()],
      });
      await createEntryViaIpc(mainWindow, {
        projectId: project.id,
        collectionId: collection.id,
        values: { title: stringValue({ en: 'Zwei Hallen, ein Dach' }) },
      });
      await createComponentViaIpc(mainWindow, { projectId: project.id });

      // Every screen of a Project, and the two outside one, each named by a
      // word that is only on it once the screen has arrived.
      const screens: { hash: string; shows: { en: string; de: string } }[] = [
        {
          hash: '#/projects',
          shows: { en: 'Create Project', de: 'Projekt anlegen' },
        },
        {
          hash: `#/projects/${project.id}/dashboard`,
          shows: { en: 'Last Release', de: 'Letztes Release' },
        },
        {
          hash: `#/projects/${project.id}/assets`,
          shows: { en: 'No Assets yet', de: 'Noch keine Assets' },
        },
        {
          hash: `#/projects/${project.id}/components`,
          shows: { en: 'Teaser', de: 'Teaser' },
        },
        {
          hash: `#/projects/${project.id}/history`,
          shows: { en: 'History', de: 'Verlauf' },
        },
        {
          hash: `#/projects/${project.id}/releases`,
          shows: { en: 'No Releases yet', de: 'Noch keine Releases' },
        },
        {
          hash: `#/projects/${project.id}/settings/general`,
          shows: { en: 'General', de: 'Allgemein' },
        },
        {
          hash: `#/projects/${project.id}/collections/${collection.id}`,
          shows: { en: 'Zwei Hallen, ein Dach', de: 'Zwei Hallen, ein Dach' },
        },
        {
          hash: `#/projects/${project.id}/collections/${collection.id}/update`,
          shows: { en: 'Required', de: 'Erforderlich' },
        },
        {
          hash: '#/user/profile',
          shows: { en: 'Local API', de: 'Lokale API' },
        },
      ];

      await setTheme(mainWindow, theme);

      // What a Project's card says once it has read the Project: where it
      // lives, and below that the way to set sync up in the sidebar's card or
      // the last Release on the Projects page's own. Each line arrives after
      // the screen itself, so a measurement taken before them reads one card
      // in one language and another in the other, and the walk would report
      // that difference as German's. Every screen here but the Profile
      // carries a card.
      const settled = {
        where: { en: 'This computer only', de: 'Nur dieser Computer' },
        onTheProjectsPage: { en: 'No Release yet', de: 'Noch kein Release' },
        inTheSidebar: { en: 'Set up sync in Settings', de: 'Sync einrichten' },
      };

      const walk = async (
        language: 'en' | 'de'
      ): Promise<Map<string, { text: string; over: number }>> => {
        const found = new Map<string, { text: string; over: number }>();

        for (const screen of screens) {
          await navigate(mainWindow, screen.hash);
          await resizeWindow(electronApp, mainWindow, MINIMUM_WINDOW_SIZE);
          await expect(
            mainWindow.getByText(screen.shows[language]).first()
          ).toBeVisible();
          if (screen.hash !== '#/user/profile') {
            const below =
              screen.hash === '#/projects'
                ? settled.onTheProjectsPage
                : settled.inTheSidebar;
            await expect(
              mainWindow.getByText(settled.where[language]).first()
            ).toBeVisible();
            await expect(
              mainWindow.getByText(below[language]).first()
            ).toBeVisible();
          }
          await waitForLayout(mainWindow);

          for (const part of await overflowingParts(mainWindow)) {
            found.set(`${screen.hash} ${part.box}`, {
              text: part.text,
              over: part.over,
            });
          }
        }

        return found;
      };

      const english = await walk('en');
      await setUserViaIpc(mainWindow, { language: 'de' });
      const german = await walk('de');

      // Nothing is cut off or sits on top of its neighbor in German that is
      // not in English, in this mode and at this window.
      const worse = [...german.entries()]
        .filter(([box]) => english.has(box) === false)
        .map(([box, part]) => ({ box, ...part }));
      expect(worse).toEqual([]);
    });
  }

  test("fits the words of a field's own settings, which open on a click", async ({
    electronApp,
    mainWindow,
  }) => {
    // The pane of a chosen field, which the walk above cannot reach: it opens
    // on a click rather than from the address. It words every setting a field
    // has in 296 px, "Anzeigename" for the Label among them.
    await setUserViaIpc(mainWindow, { name: 'Mara Klein', language: 'en' });
    const project = await createProjectViaIpc(mainWindow, {
      name: 'Autohaus Ebersfelde',
    });
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [textFieldDefinition()],
    });

    // The row of the field is what opens its settings, named in the language
    // on screen like everything else.
    const openSettings = async (row: string): Promise<Locator> => {
      await navigateToCollectionSettings(mainWindow, {
        projectId: project.id,
        collectionId: collection.id,
      });
      await resizeWindow(electronApp, mainWindow, MINIMUM_WINDOW_SIZE);
      await mainWindow.getByRole('button', { name: row }).click();
      const pane = mainWindow.getByRole('complementary', { name: /Title/ });
      await expect(pane).toBeVisible();
      await waitForLayout(mainWindow);

      return pane;
    };

    // Where the English Label stands, read as the one word of its own box so
    // the pane's other words cannot stand in for it.
    const english = await openSettings('Settings of the Title field');
    const englishLabel = english.getByText('Label', { exact: true });
    await expect(englishLabel).toBeVisible();
    expect(await cutOff(englishLabel), 'Label is cut off').toBe(false);
    const boxes = new Set(
      (await overflowingParts(mainWindow, english)).map((part) => part.box)
    );

    await setUserViaIpc(mainWindow, { language: 'de' });
    const german = await openSettings('Einstellungen des Feldes Title');
    const label = german.getByText('Anzeigename', { exact: true });
    await expect(label).toBeVisible();
    expect(await cutOff(label), 'Anzeigename is cut off').toBe(false);

    // And the sentences below its controls, which say what the field does
    // rather than naming anybody who edits with it.
    await expect(
      german.getByText('Ohne dieses Feld lässt sich kein Eintrag speichern.')
    ).toBeVisible();
    await expect(
      german.getByText('Der Wert lässt sich lesen, aber nicht ändern.')
    ).toBeVisible();

    // And no box of the pane is laid out wider in German than it is in
    // English, the way the walk above reads a whole screen.
    const worse = (await overflowingParts(mainWindow, german)).filter(
      (part) => boxes.has(part.box) === false
    );
    expect(worse).toEqual([]);
  });

  test('fits the words with the least room of all: Sync, the navigation and the user menu', async ({
    electronApp,
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow, { name: 'Mara Klein', language: 'de' });
    const project = await createProjectViaIpc(mainWindow, {
      name: 'Autohaus Ebersfelde',
    });
    await createCollectionViaIpc(mainWindow, { projectId: project.id });

    await navigate(mainWindow, `#/projects/${project.id}/dashboard`);
    await resizeWindow(electronApp, mainWindow, MINIMUM_WINDOW_SIZE);
    await waitForProjectCard(mainWindow, 'Autohaus Ebersfelde');
    await waitForLayout(mainWindow);

    // The line that leads to where sync is set up, which a Project without a
    // Git repository shows in place of Sync.
    const setUp = projectCard(mainWindow).getByRole('link', {
      name: 'Sync einrichten',
    });
    await expect(setUp).toBeVisible();
    expect(await cutOff(setUp), 'Sync einrichten is cut off').toBe(false);

    // And Sync itself, which German writes as one word of 15 letters in a
    // card of 232 px, once the Project has a Git repository to sync with.
    const remote = setupRemote(testInfo);
    await setRemoteOriginUrlViaIpc(mainWindow, {
      id: project.id,
      url: remote.url,
    });
    await navigate(mainWindow, `#/projects/${project.id}/dashboard`);
    await resizeWindow(electronApp, mainWindow, MINIMUM_WINDOW_SIZE);
    await waitForProjectCard(mainWindow, 'Autohaus Ebersfelde');
    await waitForLayout(mainWindow);

    const sync = projectCard(mainWindow).getByRole('button', {
      name: 'Synchronisieren',
    });
    await expect(sync).toBeVisible();
    expect(await cutOff(sync), 'Synchronisieren is cut off').toBe(false);

    // Every row of the navigation beside it, by the word it shows.
    expect(await navigationRows(mainWindow)).toEqual([
      'Dashboard',
      'Assets',
      'Komponenten',
      'Articles',
      'Verlauf',
      'Releases',
      'Einstellungen',
    ]);
    // The first span of a row is the word it shows. The count beside it, and
    // the words a screen reader hears instead of that count, are not it: the
    // second is drawn in a box of its own that is meant to be clipped.
    const rows = mainWindow.locator(
      '[data-slot="sidebar-content"] [data-slot="sidebar-menu-button"] > span:nth-of-type(1)'
    );
    for (const row of await rows.all()) {
      const word = await row.innerText();
      expect(await cutOff(row), `${word} is cut off`).toBe(false);
    }

    // And the rows of the user menu, which ci draws at 280 px.
    await mainWindow.getByRole('button', { name: /Mara Klein/ }).click();
    const menu = mainWindow.getByRole('menu').first();
    await expect(menu).toBeVisible();
    for (const name of ['Profil', 'Lokale API', 'Darstellung', 'Sprache']) {
      const row = menu.getByText(name, { exact: true });
      await expect(row).toBeVisible();
      expect(await cutOff(row), `${name} is cut off`).toBe(false);
    }
  });
});
