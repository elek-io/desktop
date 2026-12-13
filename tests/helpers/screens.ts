import { getCatalogs } from '@lingui/cli/api';
import { getConfig } from '@lingui/conf';
import {
  expect,
  type ElectronApplication,
  type Locator,
  type Page,
} from '@playwright/test';
import path from 'node:path';

import type {
  Asset,
  Collection,
  Component,
  Entry,
  Project,
  ReleaseListItem,
} from '@elek-io/core';

import { createAssetViaIpc } from './asset.js';
import {
  assetFieldDefinition,
  createCollectionViaIpc,
  markdownFieldDefinition,
  numberFieldDefinition,
  referenceFieldDefinition,
  selectFieldDefinition,
  slugFieldDefinition,
  textareaFieldDefinition,
  textFieldDefinition,
  toggleFieldDefinition,
} from './collection.js';
import { createComponentViaIpc } from './component.js';
import { stubFileDialog } from './dialog.js';
import {
  assetReferencesValuePerLanguage,
  booleanValue,
  chooseLanguage,
  createEntryViaIpc,
  entryReferencesValuePerLanguage,
  markdownValue,
  mdAstParagraph,
  numberValue,
  stringValue,
  updateEntryViaIpc,
} from './entry.js';
import { stubCoreRejectWithType } from './ipc.js';
import { navigate } from './navigation.js';
import {
  createProjectViaIpc,
  deleteProjectViaIpc,
  listProjectsViaIpc,
  projectHistoryViaIpc,
  setRemoteOriginUrlViaIpc,
} from './project.js';
import { createReleaseViaIpc, listReleasesViaIpc } from './release.js';
import { setUserViaIpc } from './user.js';

/**
 * Every screen of elek.io Desktop, every dialog it opens, and how each one is
 * reached in either language.
 *
 * One place for both, because the walk that holds them to the smallest window
 * the app supports and the probe that measures what that size is read the same
 * stops. Each stop carries the route it stands on, and `window.spec.ts`
 * compares those with the router's own tree, so a route added to the app fails
 * a test until a walk opens it.
 */

/** The two languages the app is read in. */
export type AppLanguage = 'en' | 'de';

/**
 * What a walk's addresses and the names it reaches by are built from.
 *
 * Less than the seed itself on purpose: the check that every route of the app
 * is walked builds the same list of stops without a Project on disk, and reads
 * the route of each of them.
 */
export interface WalkedThings {
  project: { id: string };
  collection: { id: string };
  entry: { id: string };
  /** The Collection that holds its one Entry, with that Entry. */
  singleEntry: { id: string; entry: { id: string } };
  /**
   * A second Collection that holds one Entry and holds none yet, because one
   * that holds its Entry leads on to the editor from every address it has.
   */
  emptySingleEntry: { id: string };
  component: { id: string };
  asset: { id: string; name: string; extension: string };
  release: { tagId: string };
  /** The newest change of the Project, which the History opens. */
  change: string;
  /** The file an Asset is seeded from, which a picked file is stubbed with. */
  pickedFile: string;
}

/** Everything on disk one walk needs, seeded over IPC before it starts. */
export interface Seed extends WalkedThings {
  project: Project;
  collection: Collection;
  entry: Entry;
  singleEntry: Collection & { entry: Entry };
  emptySingleEntry: Collection;
  component: Component;
  asset: Asset;
  release: ReleaseListItem;
}

/**
 * The words the app shows, in the language a walk reads it in, with the values
 * a message carries put into it: `say('Choose {label}', { label: 'Cover' })`.
 */
export type SayWords = (
  english: string,
  values?: Record<string, string>
) => string;

/** What a stop of a walk is handed to reach itself. */
export interface Walk {
  app: ElectronApplication;
  page: Page;
  seed: Seed;
  /** The language the app is read in, which a field's own label follows too. */
  language: AppLanguage;
  say: SayWords;
}

/** One stop of a walk: a screen of the app, or a dialog that opens on one. */
export interface Stop {
  /** What it is, in the words a fault is reported with. */
  name: string;
  /**
   * The router's own path for a screen, and for a dialog the path of the screen
   * it opens on. Only a screen's is matched against the route tree.
   */
  route: string;
  /** Opens it, and waits until it stands there in full. */
  reach: (walk: Walk) => Promise<void>;
}

/**
 * The name of the Project every walk seeds, long enough to be cut where a
 * screen leaves a name too little room. The same in both languages, since a
 * Project's name is content rather than a word of the app.
 */
export const WALKED_PROJECT = 'Autohaus Ebersfelde';

/** The Projects a walk makes itself, which it clears away before it makes them. */
const MADE_WHILE_WALKING = {
  created: 'Gebrauchtwagen',
  synced: 'Gebrauchtwagen am Netz',
};

/** The picked file every walk seeds its Asset from, which sets its type. */
export const WALKED_ASSET_FILE = 'halle.png';

/** The Collection every walk seeds, and the Entry of it that carries a title. */
const WALKED = {
  collection: { singular: 'Fahrzeug', plural: 'Fahrzeuge' },
  entry: 'Zwei Hallen, ein Dach und eine Werkstatt dazu',
  component: 'Teaser',
  // Long enough to be cut where a screen leaves a file name too little room.
  asset: 'Die Halle in Göttingen im Abendlicht',
  // The one-off details the Project keeps, one written and one not. Their
  // plural names are long for the same reason the Asset's is.
  singleEntry: {
    singular: 'Kontaktdatum',
    plural: 'Kontaktdaten des Autohauses',
  },
  singleEntryTitle: 'Holländische Straße 190 in Kassel',
  emptySingleEntry: {
    singular: 'Öffnungszeit',
    plural: 'Öffnungszeiten der Werkstatt',
  },
};

/**
 * The same words the app shows, in one language.
 *
 * A stop is written with the English words of the buttons and headings it
 * reaches, and this is what turns them into the German ones: the catalog's own
 * messages, read through Lingui rather than written out a second time here, so
 * a reworded button cannot leave the walk looking for words nothing says
 * anymore.
 *
 * The lookup from English words back to a message says so and stops where two
 * messages carry the same words. Lingui tells those two apart by the context
 * they were written with, which a stop naming them in English cannot, so the
 * walk would otherwise be handed the German of whichever of them was read
 * last.
 */
export async function appWordsIn(language: AppLanguage): Promise<SayWords> {
  /** A message with the values it carries put into it, as Lingui does. */
  const filled = (said: string, values: Record<string, string>): string =>
    Object.entries(values).reduce(
      (words, [name, value]) => words.split(`{${name}}`).join(value),
      said
    );

  if (language === 'en') {
    return (english, values = {}) => filled(english, values);
  }

  const config = getConfig({
    cwd: path.resolve(import.meta.dirname, '../..'),
  });
  const [catalog] = await getCatalogs(config);
  if (catalog === undefined) {
    throw new Error('The project configures no message catalog');
  }
  const read = async (
    locale: string
  ): Promise<Record<string, string | undefined>> =>
    (
      await catalog.getTranslations(locale, {
        fallbackLocales: config.fallbackLocales,
        sourceLocale: config.sourceLocale,
      })
    ).messages;
  const english = await read('en');
  const german = await read(language);
  const idOf = new Map<string, string>();
  for (const [id, words] of Object.entries(english)) {
    if (words === undefined) {
      continue;
    }
    const already = idOf.get(words);
    if (already !== undefined) {
      throw new Error(
        `Two messages of the catalog carry the words "${words}", "${already}" and "${id}", so a stop naming them in English cannot say which of the two it means. Reach that stop by something only it draws instead.`
      );
    }
    idOf.set(words, id);
  }

  return (words, values = {}) => {
    const id = idOf.get(words);
    const said = id === undefined ? undefined : german[id];
    if (said === undefined || said === '') {
      throw new Error(
        `The catalog says nothing in ${language} for "${words}", so a walk cannot reach what it names`
      );
    }
    return filled(said, values);
  };
}

/** Read the app in one of its languages, which is the User's own setting. */
export async function readTheAppIn(
  page: Page,
  language: AppLanguage
): Promise<void> {
  await setUserViaIpc(page, { name: 'Mara Klein', language });
}

/** The same text in both of the Project's languages, which Core wants for each. */
function both(english: string, german: string): Record<AppLanguage, string> {
  return { en: english, de: german };
}

/**
 * What each field of the walked Collection is called, in both languages.
 *
 * A label is content rather than a word of the app, so a stop that reaches a
 * field by its name takes it from here rather than from the catalog.
 */
const FIELD = {
  title: both('Title', 'Titel'),
  permalink: both('Permalink', 'Permalink'),
  teaser: both('Teaser', 'Anreißer'),
  rating: both('Rating', 'Bewertung'),
  state: both('State', 'Zustand'),
  featured: both('Featured', 'Hervorgehoben'),
  body: both('Body', 'Fließtext'),
  cover: both('Cover', 'Titelbild'),
  related: both('Related', 'Verwandte'),
};

/**
 * Seed a Project with one of everything a screen can show.
 *
 * One Project rather than one per stop, so a walk is one pass over the app
 * rather than a set-up per screen. It holds two languages, because an Entry in
 * another language is a screen of its own and because a German Value is what
 * the longest words a field has to hold come from. Its Collection holds a field
 * of every kind the walked screens draw: a title, a slug derived from it, a
 * text, a number, a choice, a toggle, a Markdown text, an Asset and an Entry of
 * its own Collection. Every text of it stands in both languages, since Core
 * takes a Collection only once each of them does.
 */
export async function seedTheApp(page: Page, filePath: string): Promise<Seed> {
  await readTheAppIn(page, 'en');
  const project = await createProjectViaIpc(page, {
    name: WALKED_PROJECT,
    settings: { language: { default: 'en', supported: ['en', 'de'] } },
  });
  const asset = await createAssetViaIpc(page, {
    projectId: project.id,
    filePath,
    name: WALKED.asset,
    description: 'The hall from the road, in the evening',
  });
  const title = textFieldDefinition({ slug: 'title', label: FIELD.title });
  const collection = await createCollectionViaIpc(page, {
    projectId: project.id,
    name: {
      singular: both(WALKED.collection.singular, WALKED.collection.singular),
      plural: both(WALKED.collection.plural, WALKED.collection.plural),
    },
    slug: { singular: 'fahrzeug', plural: 'fahrzeuge' },
    description: both(
      'Everything the showroom announces, as it happens',
      'Alles, was der Ausstellungsraum bekannt gibt'
    ),
    entryTitleFieldDefinitionId: title.id,
    fieldDefinitions: [
      title,
      slugFieldDefinition({
        slug: 'permalink',
        label: FIELD.permalink,
        ofFieldDefinitions: [title.id],
      }),
      textareaFieldDefinition({
        slug: 'teaser',
        label: FIELD.teaser,
      }),
      numberFieldDefinition({
        slug: 'rating',
        label: FIELD.rating,
      }),
      selectFieldDefinition({
        slug: 'state',
        label: FIELD.state,
        options: [
          { value: 'primary', label: both('Primary', 'Erste Wahl') },
          { value: 'outline', label: both('Outline', 'Umriss') },
        ],
      }),
      toggleFieldDefinition({
        slug: 'featured',
        label: FIELD.featured,
      }),
      markdownFieldDefinition({
        slug: 'body',
        label: FIELD.body,
        // What an editor writes a text with, so the toolbar the design draws
        // is on screen with its buttons and the dialog its link opens.
        features: {
          ...markdownFieldDefinition().features,
          headings: [2, 3],
          strong: true,
          emphasis: true,
          lists: true,
          externalLinks: true,
        },
      }),
      assetFieldDefinition({
        slug: 'cover',
        label: FIELD.cover,
        isRequired: false,
        min: null,
      }),
      referenceFieldDefinition({
        slug: 'related',
        label: FIELD.related,
      }),
    ],
  });
  const values = {
    title: stringValue(both(WALKED.entry, WALKED.entry)),
    // A German slug longer than the input it stands in, which is what the
    // design measured the input of a slug against.
    permalink: stringValue(
      both('two-halls-one-roof', 'zwei-hallen-ein-dach-und-eine-werkstatt-dazu')
    ),
    teaser: stringValue(
      both(
        'The showroom in Göttingen rather than in Kassel, written long enough to wrap',
        'Der Ausstellungsraum in Göttingen statt in Kassel, lang genug für einen Umbruch'
      )
    ),
    rating: numberValue({ en: 4, de: 4 }),
    featured: booleanValue({ en: true, de: true }),
    body: markdownValue({
      en: mdAstParagraph('Everything under one roof.'),
      de: mdAstParagraph('Alles unter einem Dach.'),
    }),
    cover: assetReferencesValuePerLanguage({
      en: [asset.id],
      de: [asset.id],
    }),
    // The one Value the Entry holds nothing for, so a missing Value is marked
    // where a screen marks one and asking for this field is a change Core
    // refuses until the Entry has one.
    state: stringValue({ en: null, de: null }),
    related: entryReferencesValuePerLanguage(collection.id, {
      en: [],
      de: [],
    }),
  };
  const entry = await createEntryViaIpc(page, {
    projectId: project.id,
    collectionId: collection.id,
    values,
  });
  const component = await createComponentViaIpc(page, {
    projectId: project.id,
    name: both(WALKED.component, WALKED.component),
    fieldDefinitions: [
      textFieldDefinition({
        slug: 'headline',
        label: both('Headline', 'Überschrift'),
      }),
    ],
  });
  // The two Collections that hold one Entry: the one that holds its Entry
  // opens that Entry's editor, and the one that holds none opens the form that
  // writes the first.
  const address = textFieldDefinition({
    slug: 'address',
    label: both('Address', 'Anschrift'),
  });
  const singleEntry = await createCollectionViaIpc(page, {
    projectId: project.id,
    name: {
      singular: both(WALKED.singleEntry.singular, WALKED.singleEntry.singular),
      plural: both(WALKED.singleEntry.plural, WALKED.singleEntry.plural),
    },
    slug: { singular: 'kontaktdatum', plural: 'kontaktdaten' },
    description: both(
      'How to reach the dealership',
      'So ist das Autohaus zu erreichen'
    ),
    isSingleEntry: true,
    entryTitleFieldDefinitionId: address.id,
    fieldDefinitions: [address],
  });
  const singleEntryEntry = await createEntryViaIpc(page, {
    projectId: project.id,
    collectionId: singleEntry.id,
    values: {
      address: stringValue(
        both(WALKED.singleEntryTitle, WALKED.singleEntryTitle)
      ),
    },
  });
  const openingHours = textFieldDefinition({
    slug: 'hours',
    label: both('Hours', 'Zeiten'),
  });
  const emptySingleEntry = await createCollectionViaIpc(page, {
    projectId: project.id,
    name: {
      singular: both(
        WALKED.emptySingleEntry.singular,
        WALKED.emptySingleEntry.singular
      ),
      plural: both(
        WALKED.emptySingleEntry.plural,
        WALKED.emptySingleEntry.plural
      ),
    },
    slug: { singular: 'oeffnungszeit', plural: 'oeffnungszeiten' },
    description: both(
      'When the workshop answers',
      'Wann die Werkstatt antwortet'
    ),
    isSingleEntry: true,
    entryTitleFieldDefinitionId: openingHours.id,
    fieldDefinitions: [openingHours],
  });
  await createReleaseViaIpc(page, { projectId: project.id });
  // One change after the Release, so the newest change of the Project is an
  // Entry's rather than the Release itself, which the History draws its own way.
  await updateEntryViaIpc(page, {
    projectId: project.id,
    collectionId: collection.id,
    id: entry.id,
    values: {
      ...values,
      teaser: stringValue(
        both(
          'The showroom in Kassel after all, written long enough to wrap',
          'Doch der Ausstellungsraum in Kassel, lang genug für einen Umbruch'
        )
      ),
    },
  });
  const [release] = (await listReleasesViaIpc(page, { projectId: project.id }))
    .list;
  if (release === undefined) {
    throw new Error('The seeded Project published no Release');
  }
  const { fullHistory } = await projectHistoryViaIpc(page, { id: project.id });
  const change = fullHistory[0]?.hash;
  if (change === undefined) {
    throw new Error('The seeded Project has no change to open');
  }

  return {
    project,
    collection,
    entry,
    singleEntry: { ...singleEntry, entry: singleEntryEntry },
    emptySingleEntry,
    component,
    asset,
    release,
    change,
    pickedFile: filePath,
  };
}

/** The addresses of a seeded Project's screens. */
function addressesOf(seed: WalkedThings): {
  projects: string;
  createProject: string;
  profile: string;
  dashboard: string;
  assets: string;
  asset: string;
  collections: string;
  createCollection: string;
  collection: string;
  collectionSettings: string;
  createEntry: string;
  entry: string;
  createSingleEntry: string;
  singleEntry: string;
  singleEntrySettings: string;
  firstEntry: string;
  components: string;
  createComponent: string;
  component: string;
  history: string;
  change: string;
  releases: string;
  release: string;
  general: string;
  sync: string;
} {
  const project = seed.project.id;
  const collection = seed.collection.id;
  const inside = `#/projects/${project}`;

  return {
    projects: '#/projects',
    createProject: '#/projects/create',
    profile: '#/user/profile',
    dashboard: `${inside}/dashboard`,
    assets: `${inside}/assets`,
    asset: `${inside}/assets/${seed.asset.id}`,
    collections: `${inside}/collections`,
    createCollection: `${inside}/collections/create`,
    collection: `${inside}/collections/${collection}`,
    collectionSettings: `${inside}/collections/${collection}/update`,
    createEntry: `${inside}/collections/${collection}/create`,
    entry: `${inside}/collections/${collection}/${seed.entry.id}/update`,
    createSingleEntry: `${inside}/collections/create?isSingleEntry=true`,
    singleEntry: `${inside}/collections/${seed.singleEntry.id}/${seed.singleEntry.entry.id}/update`,
    singleEntrySettings: `${inside}/collections/${seed.singleEntry.id}/update`,
    firstEntry: `${inside}/collections/${seed.emptySingleEntry.id}/create`,
    components: `${inside}/components`,
    createComponent: `${inside}/components/create`,
    component: `${inside}/components/${seed.component.id}`,
    history: `${inside}/history`,
    change: `${inside}/history/${seed.change}`,
    releases: `${inside}/releases`,
    release: `${inside}/releases/${seed.release.tagId}`,
    general: `${inside}/settings/general`,
    sync: `${inside}/settings/version-control`,
  };
}

/**
 * Wait until the Project's sidebar stands in full: the card names the Project,
 * and every line it draws has arrived.
 *
 * Measured only then, because the card stands on a skeleton until the Project
 * is read and keeps one where its own read of the Git repository and of the
 * Releases has not answered yet. A measurement taken before them reads a
 * sidebar of another height. The read runs Git, so it is given the slack of a
 * slow read on a slow machine.
 */
async function waitForTheSidebar({ page }: Walk): Promise<void> {
  const card = page.locator('[data-slot="project-card"]');
  await expect(card.getByRole('button', { name: WALKED_PROJECT })).toBeVisible({
    timeout: 20000,
  });
  await expect(card.locator('[data-slot="skeleton"]')).toHaveCount(0, {
    timeout: 20000,
  });
}

/** A screen's own heading, by the words it stands under. */
function heading(page: Page, name: string | RegExp): Locator {
  return page.getByRole('heading', { name, level: 1 });
}

/**
 * Every screen of the app that a Project's own content reaches, in the order a
 * walk visits them.
 *
 * Each one waits for something only it draws, so nothing is measured while the
 * screen before it still stands.
 */
export function screensOf(seed: WalkedThings): Stop[] {
  const at = addressesOf(seed);

  return [
    {
      name: 'the Projects page',
      route: '/projects/',
      reach: async ({ page, say }) => {
        await navigate(page, at.projects);
        await expect(heading(page, say('Projects'))).toBeVisible();
        await expect(page.getByText(WALKED_PROJECT).first()).toBeVisible();
        await expect(
          page.getByText(say('This computer only')).first()
        ).toBeVisible();
      },
    },
    {
      name: 'Create Project',
      route: '/projects/create',
      reach: async ({ page, say }) => {
        await navigate(page, at.createProject);
        await expect(heading(page, say('Create Project'))).toBeVisible();
      },
    },
    {
      name: 'the Profile',
      route: '/user/profile',
      reach: async ({ page, say }) => {
        await navigate(page, at.profile);
        await expect(heading(page, say('Profile'))).toBeVisible();
        await expect(
          page.getByRole('heading', { name: say('Local API') })
        ).toBeVisible();
      },
    },
    {
      name: 'the Dashboard',
      route: '/projects/$projectId/dashboard',
      reach: async (walk) => {
        await navigate(walk.page, at.dashboard);
        await expect(heading(walk.page, walk.say('Dashboard'))).toBeVisible();
        await waitForTheSidebar(walk);
      },
    },
    {
      name: 'the Assets grid',
      route: '/projects/$projectId/assets/',
      reach: async (walk) => {
        await navigate(walk.page, at.assets);
        await expect(walk.page.locator('[data-slot="asset-card"]')).toHaveCount(
          1
        );
        await waitForTheSidebar(walk);
      },
    },
    {
      name: 'an Asset open beside the grid',
      route: '/projects/$projectId/assets/$assetId',
      reach: async (walk) => {
        await navigate(walk.page, at.asset);
        await expect(
          walk.page
            .locator('[data-slot="asset-pane"]')
            .getByText(`${seed.asset.name}.${seed.asset.extension}`)
            .first()
        ).toBeVisible();
        await waitForTheSidebar(walk);
      },
    },
    {
      name: 'Collections with none chosen',
      route: '/projects/$projectId/collections/',
      reach: async (walk) => {
        await navigate(walk.page, at.collections);
        await expect(
          walk.page.getByText(
            walk.say('Choose a Collection in the sidebar to see its Entries.')
          )
        ).toBeVisible();
        await waitForTheSidebar(walk);
      },
    },
    {
      name: 'Create Collection',
      route: '/projects/$projectId/collections/create',
      reach: async (walk) => {
        await navigate(walk.page, at.createCollection);
        await expect(
          heading(walk.page, walk.say('Create Collection'))
        ).toBeVisible();
        await waitForTheSidebar(walk);
      },
    },
    {
      name: "a Collection's Entries with none open",
      route: '/projects/$projectId/collections/$collectionId/',
      reach: async (walk) => {
        await navigate(walk.page, at.collection);
        await expect(
          walk.page.getByText(walk.say('No Entry chosen'))
        ).toBeVisible();
        await waitForTheSidebar(walk);
      },
    },
    {
      name: "a Collection's settings",
      route: '/projects/$projectId/collections/$collectionId/update',
      reach: async (walk) => {
        await navigate(walk.page, at.collectionSettings);
        await expect(
          heading(walk.page, new RegExp(WALKED.collection.plural, 'u'))
        ).toBeVisible();
        await waitForTheSidebar(walk);
      },
    },
    {
      name: "a Collection's settings with a field's settings open",
      route: '/projects/$projectId/collections/$collectionId/update',
      reach: async (walk) => {
        await navigate(walk.page, at.collectionSettings);
        await waitForTheSidebar(walk);
        // The pane of a chosen field, which is the narrowest the settings ever
        // get and which no address reaches.
        await walk.page
          .getByRole('button', {
            name: walk.say('Settings of the {label} field', {
              label: FIELD.state[walk.language],
            }),
          })
          .click();
        await expect(
          walk.page.getByRole('complementary', {
            name: walk.say('The {label} field', {
              label: FIELD.state[walk.language],
            }),
          })
        ).toBeVisible();
      },
    },
    {
      name: 'a new Entry',
      route: '/projects/$projectId/collections/$collectionId/create',
      reach: async (walk) => {
        await navigate(walk.page, at.createEntry);
        await expect(
          heading(walk.page, new RegExp(WALKED.collection.singular, 'u'))
        ).toBeVisible();
        await waitForTheSidebar(walk);
      },
    },
    {
      name: "an Entry's editor with its History",
      route: '/projects/$projectId/collections/$collectionId/$entryId/update',
      reach: async (walk) => {
        await navigate(walk.page, at.entry);
        await expect(
          heading(walk.page, new RegExp(WALKED.entry, 'u'))
        ).toBeVisible();
        await waitForTheSidebar(walk);
      },
    },
    {
      name: "an Entry's editor in the other language",
      route: '/projects/$projectId/collections/$collectionId/$entryId/update',
      reach: async (walk) => {
        await navigate(walk.page, `${at.entry}?language=de`);
        await expect(
          heading(walk.page, new RegExp(WALKED.entry, 'u'))
        ).toBeVisible();
        await waitForTheSidebar(walk);
      },
    },
    {
      name: 'Create Collection with one Entry',
      route: '/projects/$projectId/collections/create',
      reach: async (walk) => {
        await navigate(walk.page, at.createSingleEntry);
        await expect(
          heading(walk.page, walk.say('Create Collection with one Entry'))
        ).toBeVisible();
        await waitForTheSidebar(walk);
      },
    },
    {
      name: 'the Entry of a Collection that holds one, with no list beside it',
      route: '/projects/$projectId/collections/$collectionId/$entryId/update',
      reach: async (walk) => {
        await navigate(walk.page, at.singleEntry);
        await expect(
          heading(walk.page, new RegExp(WALKED.singleEntryTitle, 'u'))
        ).toBeVisible();
        await waitForTheSidebar(walk);
      },
    },
    {
      name: 'the settings of a Collection that holds one Entry',
      route: '/projects/$projectId/collections/$collectionId/update',
      reach: async (walk) => {
        await navigate(walk.page, at.singleEntrySettings);
        await expect(
          heading(
            walk.page,
            walk.say('Settings of the {collectionName} Collection', {
              collectionName: WALKED.singleEntry.plural,
            })
          )
        ).toBeVisible();
        await waitForTheSidebar(walk);
      },
    },
    {
      name: 'the form for a Collection that holds no Entry yet',
      route: '/projects/$projectId/collections/$collectionId/create',
      reach: async (walk) => {
        await navigate(walk.page, at.firstEntry);
        await expect(
          heading(
            walk.page,
            walk.say('Create a new {entryName}', {
              entryName: WALKED.emptySingleEntry.singular,
            })
          )
        ).toBeVisible();
        await waitForTheSidebar(walk);
      },
    },
    {
      name: 'the Assets grid with an Asset being added',
      route: '/projects/$projectId/assets/new',
      reach: async (walk) => {
        await navigate(walk.page, at.assets);
        await waitForTheSidebar(walk);
        await stubFileDialog(walk.app, { open: [walk.seed.pickedFile] });
        await walk.page
          .getByRole('button', { name: walk.say('Add Asset') })
          .click();
        await expect(
          walk.page
            .locator('[data-slot="asset-pane"]')
            .getByText(walk.say('Add Asset'), { exact: true })
        ).toBeVisible();
      },
    },
    {
      name: 'Components with none chosen',
      route: '/projects/$projectId/components/',
      reach: async (walk) => {
        await navigate(walk.page, at.components);
        await expect(
          walk.page.getByText(walk.say('No Component chosen'))
        ).toBeVisible();
        await waitForTheSidebar(walk);
      },
    },
    {
      name: 'Create Component',
      route: '/projects/$projectId/components/create',
      reach: async (walk) => {
        await navigate(walk.page, at.createComponent);
        await expect(
          heading(walk.page, walk.say('Create Component'))
        ).toBeVisible();
        await waitForTheSidebar(walk);
      },
    },
    {
      name: "a Component's settings",
      route: '/projects/$projectId/components/$componentId',
      reach: async (walk) => {
        await navigate(walk.page, at.component);
        await expect(
          heading(walk.page, new RegExp(WALKED.component, 'u'))
        ).toBeVisible();
        await waitForTheSidebar(walk);
      },
    },
    {
      name: 'the History with no change chosen',
      route: '/projects/$projectId/history/',
      reach: async (walk) => {
        await navigate(walk.page, at.history);
        await expect(
          walk.page.getByText(walk.say('No change chosen'))
        ).toBeVisible();
        await waitForTheSidebar(walk);
      },
    },
    {
      name: 'one change of the History',
      route: '/projects/$projectId/history/$commitHash',
      reach: async (walk) => {
        await navigate(walk.page, at.change);
        await expect(
          heading(walk.page, new RegExp(WALKED.entry, 'u'))
        ).toBeVisible();
        await waitForTheSidebar(walk);
      },
    },
    {
      name: 'the Releases with none chosen',
      route: '/projects/$projectId/releases/',
      reach: async (walk) => {
        await navigate(walk.page, at.releases);
        await expect(
          walk.page.getByText(walk.say('No Release chosen'))
        ).toBeVisible();
        await waitForTheSidebar(walk);
      },
    },
    {
      name: 'one Release open beside the list',
      route: '/projects/$projectId/releases/$tagId',
      reach: async (walk) => {
        await navigate(walk.page, at.release);
        await expect(heading(walk.page, /0\.1\.0/u)).toBeVisible();
        await waitForTheSidebar(walk);
      },
    },
    {
      name: "the Project's General settings",
      route: '/projects/$projectId/settings/general',
      reach: async (walk) => {
        await navigate(walk.page, at.general);
        await expect(heading(walk.page, walk.say('General'))).toBeVisible();
        await waitForTheSidebar(walk);
      },
    },
    {
      name: "the Project's Sync settings",
      route: '/projects/$projectId/settings/version-control',
      reach: async (walk) => {
        await navigate(walk.page, at.sync);
        await expect(heading(walk.page, walk.say('Sync'))).toBeVisible();
        await waitForTheSidebar(walk);
      },
    },
    {
      // Last, because it is the one screen that stands in the place of
      // whatever was open, and because the read it needs stays refused for the
      // rest of the walk.
      name: 'the error screen',
      route: '/projects/$projectId/dashboard',
      reach: async (walk) => {
        // A read refused for something the app cannot answer, rather than an
        // address whose Project is not there: that one says so itself and
        // never reaches this screen.
        await stubCoreRejectWithType(
          walk.app,
          'core:projects:read',
          'Internal'
        );
        await navigate(walk.page, at.dashboard);
        // The read is tried again a few times before it reaches the boundary,
        // so the screen is given the slack of a slow read.
        await expect(
          walk.page.getByRole('heading', {
            name: walk.say('An unexpected error stopped this screen'),
          })
        ).toBeVisible({ timeout: 20000 });
      },
    },
  ];
}

/**
 * Take away the Project a stop made the last time it ran.
 *
 * Two stops make one of their own, because what they are about only happens to
 * a Project being created or to one with a Git repository. A walk is run many
 * times over by the probe, so each of them clears its own away first rather
 * than leaving one behind on every pass.
 */
async function clearAway(page: Page, name: string): Promise<void> {
  const { list } = await listProjectsViaIpc(page);

  for (const made of list.filter((project) => project.name === name)) {
    await deleteProjectViaIpc(page, { id: made.id, force: true });
  }
}

/** Wait until a dialog stands open rather than still coming in. */
async function openedDialog(
  page: Page,
  role: 'dialog' | 'alertdialog' = 'dialog'
): Promise<Locator> {
  const dialog = page.getByRole(role);
  await expect(dialog).toBeVisible();
  await expect(dialog).not.toHaveAttribute('data-starting-style');

  return dialog;
}

/**
 * Every dialog of the app, in the order a walk opens them.
 *
 * Each one carries the route of the screen it opens on, since a dialog has no
 * address of its own. The three that only a Core call going wrong opens are
 * driven with a stub of that call, and the two that change what the Project is
 * come last, so nothing after them stands on another Project's state.
 */
export function dialogsOf(seed: WalkedThings): Stop[] {
  const at = addressesOf(seed);
  const assetFile = `${seed.asset.name}.${seed.asset.extension}`;

  return [
    {
      name: 'Download from another Git host',
      route: '/projects/',
      reach: async ({ page, say }) => {
        await navigate(page, at.projects);
        await page
          .getByRole('button', { name: say('Download from another Git host') })
          .click();
        await openedDialog(page);
      },
    },
    {
      name: 'Report an issue',
      route: '/projects/',
      reach: async ({ page, say }) => {
        await navigate(page, at.projects);
        await page.getByRole('button', { name: say('Help') }).click();
        await page
          .getByRole('menuitem', { name: say('Report an issue') })
          .click();
        await openedDialog(page);
      },
    },
    {
      name: 'the Asset picker of a field',
      route: '/projects/$projectId/collections/$collectionId/$entryId/update',
      reach: async (walk) => {
        await navigate(walk.page, at.entry);
        await waitForTheSidebar(walk);
        await walk.page
          .getByRole('button', {
            name: walk.say('Replace {label}', {
              label: FIELD.cover[walk.language],
            }),
          })
          .click();
        await openedDialog(walk.page);
      },
    },
    {
      name: 'Add Asset, inside the Asset picker',
      route: '/projects/$projectId/collections/$collectionId/$entryId/update',
      reach: async (walk) => {
        await navigate(walk.page, at.entry);
        await waitForTheSidebar(walk);
        await walk.page
          .getByRole('button', {
            name: walk.say('Replace {label}', {
              label: FIELD.cover[walk.language],
            }),
          })
          .click();
        const picker = await openedDialog(walk.page);
        await stubFileDialog(walk.app, { open: [walk.seed.pickedFile] });
        await picker
          .getByRole('button', { name: walk.say('Add Asset') })
          .click();
        await expect(
          walk.page.getByRole('dialog', { name: walk.say('Add Asset') })
        ).toBeVisible();
      },
    },
    {
      name: 'the Entries picker of a field',
      route: '/projects/$projectId/collections/$collectionId/$entryId/update',
      reach: async (walk) => {
        await navigate(walk.page, at.entry);
        await waitForTheSidebar(walk);
        await walk.page
          .getByRole('button', {
            name: walk.say('Choose {label}', {
              label: FIELD.related[walk.language],
            }),
          })
          .click();
        await openedDialog(walk.page);
      },
    },
    {
      name: 'the link dialog of a Markdown field',
      route: '/projects/$projectId/collections/$collectionId/$entryId/update',
      reach: async (walk) => {
        await navigate(walk.page, at.entry);
        await waitForTheSidebar(walk);
        // The toolbar links what is selected, so the editor's own text is
        // selected before the button is pressed.
        const editor = walk.page.locator('.markdown-editor .ProseMirror');
        await editor.click();
        await walk.page.keyboard.press('ControlOrMeta+a');
        await walk.page
          .getByRole('button', { name: walk.say('Link'), exact: true })
          .click();
        await openedDialog(walk.page);
      },
    },
    {
      name: 'the refused change of a field definition',
      route: '/projects/$projectId/collections/$collectionId/update',
      reach: async (walk) => {
        await navigate(walk.page, at.collectionSettings);
        await waitForTheSidebar(walk);
        // Nothing holds a Value for the choice yet, so asking for one is a
        // change Core refuses until every Entry has one.
        await walk.page
          .getByRole('button', {
            name: walk.say('Settings of the {label} field', {
              label: FIELD.state[walk.language],
            }),
          })
          .click();
        const pane = walk.page.getByRole('complementary', {
          name: walk.say('The {label} field', {
            label: FIELD.state[walk.language],
          }),
        });
        await expect(pane).toBeVisible();
        await pane
          .getByRole('checkbox', { name: walk.say('Required') })
          .click();
        await walk.page.getByRole('button', { name: walk.say('Save') }).click();
        await openedDialog(walk.page);
      },
    },
    {
      name: 'the question before changes nobody saved are lost',
      route: '/projects/$projectId/collections/$collectionId/update',
      reach: async (walk) => {
        await navigate(walk.page, at.collectionSettings);
        await waitForTheSidebar(walk);
        await walk.page
          .getByRole('textbox', {
            name: walk.say('Collection name'),
            exact: true,
          })
          .fill('Fahrzeuge und mehr');
        await walk.page
          .getByRole('link', { name: walk.say('Dashboard') })
          .click();
        await expect(
          walk.page.locator('[data-slot="discard-changes-dialog"]')
        ).toBeVisible();
      },
    },
    {
      name: 'Delete Collection',
      route: '/projects/$projectId/collections/$collectionId/update',
      reach: async (walk) => {
        await navigate(walk.page, at.collectionSettings);
        await waitForTheSidebar(walk);
        await walk.page
          .getByRole('button', {
            name: walk.say('More for {collectionName}', {
              collectionName: WALKED.collection.plural,
            }),
          })
          .click();
        await walk.page
          .getByRole('menuitem', { name: walk.say('Delete Collection') })
          .click();
        await openedDialog(walk.page, 'alertdialog');
      },
    },
    {
      name: 'a Collection that could not be deleted',
      route: '/projects/$projectId/collections/$collectionId/update',
      reach: async (walk) => {
        // Core refuses to delete a Collection whose Entries another one still
        // points at, which is the one refusal these settings answer in a
        // dialog of their own.
        await stubCoreRejectWithType(
          walk.app,
          'core:collections:delete',
          'Conflict'
        );
        await navigate(walk.page, at.collectionSettings);
        await waitForTheSidebar(walk);
        await walk.page
          .getByRole('button', {
            name: walk.say('More for {collectionName}', {
              collectionName: WALKED.collection.plural,
            }),
          })
          .click();
        await walk.page
          .getByRole('menuitem', { name: walk.say('Delete Collection') })
          .click();
        await walk.page
          .getByRole('alertdialog')
          .getByRole('button', { name: walk.say('Delete Collection') })
          .click();
        await openedDialog(walk.page);
      },
    },
    {
      name: 'Delete Component',
      route: '/projects/$projectId/components/$componentId',
      reach: async (walk) => {
        await navigate(walk.page, at.component);
        await waitForTheSidebar(walk);
        await walk.page
          .getByRole('button', {
            name: walk.say('More for {name}', { name: WALKED.component }),
          })
          .click();
        await walk.page
          .getByRole('menuitem', { name: walk.say('Delete Component') })
          .click();
        await openedDialog(walk.page, 'alertdialog');
      },
    },
    {
      name: 'a Component that could not be deleted',
      route: '/projects/$projectId/components/$componentId',
      reach: async (walk) => {
        // Core refuses to delete a Component a Collection or another Component
        // still uses, which these settings answer in a dialog of their own.
        await stubCoreRejectWithType(
          walk.app,
          'core:components:delete',
          'Conflict'
        );
        await navigate(walk.page, at.component);
        await waitForTheSidebar(walk);
        await walk.page
          .getByRole('button', {
            name: walk.say('More for {name}', { name: WALKED.component }),
          })
          .click();
        await walk.page
          .getByRole('menuitem', { name: walk.say('Delete Component') })
          .click();
        await walk.page
          .getByRole('alertdialog')
          .getByRole('button', {
            name: walk.say('Delete Component'),
            exact: true,
          })
          .click();
        await openedDialog(walk.page);
      },
    },
    {
      name: 'a Component that could not be saved',
      route: '/projects/$projectId/components/$componentId',
      reach: async (walk) => {
        // A Component whose dynamic field reaches back into itself is what
        // Core refuses a save for, and these settings answer it in a dialog.
        await stubCoreRejectWithType(
          walk.app,
          'core:components:update',
          'BadRequest'
        );
        await navigate(walk.page, at.component);
        await waitForTheSidebar(walk);
        // Save takes no press while nothing was changed, so the name is
        // written again before it is pressed.
        await walk.page
          .getByRole('textbox', {
            name: walk.say('Component name'),
            exact: true,
          })
          .fill(`${WALKED.component} 2`);
        await walk.page
          .getByRole('button', { name: walk.say('Save'), exact: true })
          .click();
        await openedDialog(walk.page);
      },
    },
    {
      name: 'a Component that could not be created',
      route: '/projects/$projectId/components/create',
      reach: async (walk) => {
        await stubCoreRejectWithType(
          walk.app,
          'core:components:create',
          'BadRequest'
        );
        await navigate(walk.page, at.createComponent);
        await waitForTheSidebar(walk);
        const name = walk.page.getByRole('textbox', {
          name: walk.say('Component name'),
          exact: true,
        });
        await name.fill('Hinweis');
        await walk.page
          .getByRole('textbox', {
            name: walk.say('Component slug'),
            exact: true,
          })
          .fill('hinweis');
        // A Component takes a name in every language of the Project, so until
        // the other one has one the form says why and takes no submit.
        await chooseLanguage(walk.page, 'de');
        await name.fill('Hinweis');
        await walk.page
          .getByRole('button', {
            name: walk.say('Create Component'),
            exact: true,
          })
          .click();
        await openedDialog(walk.page);
      },
    },
    {
      name: 'Delete Asset',
      route: '/projects/$projectId/assets/$assetId',
      reach: async (walk) => {
        await navigate(walk.page, at.asset);
        await waitForTheSidebar(walk);
        await walk.page
          .getByRole('button', {
            name: walk.say('More for {fileName}', { fileName: assetFile }),
          })
          .click();
        await walk.page
          .getByRole('menuitem', { name: walk.say('Delete Asset') })
          .click();
        await openedDialog(walk.page, 'alertdialog');
      },
    },
    {
      name: 'an Asset that could not be deleted',
      route: '/projects/$projectId/assets/$assetId',
      reach: async (walk) => {
        // Core refuses to delete an Asset an Entry still points at, which is
        // the one refusal this pane answers in a dialog of its own.
        await stubCoreRejectWithType(
          walk.app,
          'core:assets:delete',
          'Conflict'
        );
        await navigate(walk.page, at.asset);
        await waitForTheSidebar(walk);
        await walk.page
          .getByRole('button', {
            name: walk.say('More for {fileName}', { fileName: assetFile }),
          })
          .click();
        await walk.page
          .getByRole('menuitem', { name: walk.say('Delete Asset') })
          .click();
        await walk.page
          .getByRole('alertdialog')
          .getByRole('button', { name: walk.say('Delete Asset') })
          .click();
        await openedDialog(walk.page);
      },
    },
    {
      name: 'Delete Entry',
      route: '/projects/$projectId/collections/$collectionId/$entryId/update',
      reach: async (walk) => {
        await navigate(walk.page, at.entry);
        await waitForTheSidebar(walk);
        await walk.page
          .getByRole('button', {
            name: walk.say('More for {title}', { title: WALKED.entry }),
          })
          .click();
        await walk.page
          .getByRole('menuitem', {
            name: walk.say('Delete {entryName}', {
              entryName: WALKED.collection.singular,
            }),
          })
          .click();
        await openedDialog(walk.page, 'alertdialog');
      },
    },
    {
      name: 'an Entry that could not be deleted',
      route: '/projects/$projectId/collections/$collectionId/$entryId/update',
      reach: async (walk) => {
        // Core refuses to delete an Entry another Entry still points at, and
        // names each of those Entries, which the dialog lists.
        await stubCoreRejectWithType(
          walk.app,
          'core:entries:delete',
          'Conflict',
          {
            cause: [
              {
                collectionId: walk.seed.collection.id,
                entryId: walk.seed.entry.id,
                fieldSlug: 'fahrzeug',
                via: 'reference',
                componentPath: [],
              },
            ],
          }
        );
        await navigate(walk.page, at.entry);
        await waitForTheSidebar(walk);
        await walk.page
          .getByRole('button', {
            name: walk.say('More for {title}', { title: WALKED.entry }),
          })
          .click();
        const deleteEntry = walk.say('Delete {entryName}', {
          entryName: WALKED.collection.singular,
        });
        await walk.page.getByRole('menuitem', { name: deleteEntry }).click();
        await walk.page
          .getByRole('alertdialog')
          .getByRole('button', { name: deleteEntry })
          .click();
        await openedDialog(walk.page);
      },
    },
    {
      name: 'the Release dialog',
      route: '/projects/$projectId/releases/',
      reach: async (walk) => {
        await navigate(walk.page, at.releases);
        await waitForTheSidebar(walk);
        await walk.page
          .getByRole('button', {
            name: walk.say('Create Release'),
            exact: true,
          })
          .click();
        await openedDialog(walk.page);
      },
    },
    {
      name: 'Remove a language from the Project',
      route: '/projects/$projectId/settings/general',
      reach: async (walk) => {
        await navigate(walk.page, at.general);
        await waitForTheSidebar(walk);
        await walk.page
          .getByRole('button', {
            name: walk.say('Remove {language}', { language: 'de' }),
          })
          .click();
        await openedDialog(walk.page, 'alertdialog');
      },
    },
    {
      name: "the Project's default language, which cannot be removed",
      route: '/projects/$projectId/settings/general',
      reach: async (walk) => {
        await navigate(walk.page, at.general);
        await waitForTheSidebar(walk);
        await walk.page
          .getByRole('button', {
            name: walk.say('Remove {language}', { language: 'en' }),
          })
          .click();
        await openedDialog(walk.page);
      },
    },
    {
      name: 'Delete Project',
      route: '/projects/$projectId/settings/general',
      reach: async (walk) => {
        await navigate(walk.page, at.general);
        await waitForTheSidebar(walk);
        await walk.page
          .locator('[data-slot="panel"]')
          .getByRole('button', {
            name: walk.say('Delete Project'),
            exact: true,
          })
          .click();
        await openedDialog(walk.page, 'alertdialog');
      },
    },
    {
      name: 'a new Project that was created but not synced',
      route: '/projects/create',
      reach: async (walk) => {
        // The sync after the create is what fails, so the Project is made and
        // the page says so rather than leaving a form that would make another.
        await stubCoreRejectWithType(
          walk.app,
          'core:projects:synchronize',
          'PreconditionFailed'
        );
        await clearAway(walk.page, MADE_WHILE_WALKING.created);
        await navigate(walk.page, at.createProject);
        await walk.page
          .getByRole('textbox', { name: walk.say('Name'), exact: true })
          .fill(MADE_WHILE_WALKING.created);
        await walk.page
          .getByRole('textbox', { name: walk.say('Description'), exact: true })
          .fill('Die Wagen, die auf der Website stehen');
        await walk.page
          .getByRole('radio', { name: walk.say('Another Git host') })
          .click();
        await walk.page
          .getByRole('textbox', { name: walk.say('Address'), exact: true })
          .fill(`${walk.seed.pickedFile}.git`);
        await walk.page
          .getByRole('button', {
            name: walk.say('Create Project'),
            exact: true,
          })
          .click();
        await openedDialog(walk.page);
      },
    },
    {
      name: 'a sync that failed',
      route: '/projects/$projectId/dashboard',
      reach: async (walk) => {
        // A Project of its own, because only a Project with a Git repository
        // has a Sync at all and the walk's own Project is the one that says it
        // is on this computer alone. The sync it starts is refused, which is
        // what the dialog answers.
        await clearAway(walk.page, MADE_WHILE_WALKING.synced);
        const synced = await createProjectViaIpc(walk.page, {
          name: MADE_WHILE_WALKING.synced,
        });
        await setRemoteOriginUrlViaIpc(walk.page, {
          id: synced.id,
          url: `${walk.seed.pickedFile}.git`,
        });
        await stubCoreRejectWithType(
          walk.app,
          'core:projects:synchronize',
          'PreconditionFailed',
          { cause: 'remote_holds_something_else' }
        );
        await navigate(walk.page, `#/projects/${synced.id}/dashboard`);
        const sync = walk.page.getByRole('button', {
          name: walk.say('Sync'),
          exact: true,
        });
        await expect(sync).toBeEnabled({ timeout: 20000 });
        await sync.click();
        await openedDialog(walk.page, 'alertdialog');
      },
    },
  ];
}

/**
 * Every place the app draws a dialog, by the file it is written in and which
 * of that file's dialogs it is, with the stop that opens it.
 *
 * A dialog has no address of its own, so the check that none of them goes
 * unwalked cannot read the router's tree the way the routes are read. It reads
 * the places `DialogContent` and `AlertDialogContent` are written instead, and
 * a dialog added to the app fails a test until it stands here with a stop.
 *
 * `delete-dialog.tsx` is the two dialogs of every delete, so it stands here
 * once for the confirm and once for the refusal, with the Entry's stops. The
 * Asset's, the Collection's and the Component's stops open the same two
 * dialogs and are walked beside them.
 */
export const DIALOGS_THE_APP_DRAWS: Record<string, string> = {
  'src/renderer/components/add-asset-button.tsx#1':
    'Add Asset, inside the Asset picker',
  'src/renderer/components/delete-dialog.tsx#1': 'Delete Entry',
  'src/renderer/components/delete-dialog.tsx#2':
    'an Entry that could not be deleted',
  'src/renderer/components/discard-changes-dialog.tsx#1':
    'the question before changes nobody saved are lost',
  'src/renderer/components/forms/project-form.tsx#1':
    'Remove a language from the Project',
  'src/renderer/components/forms/project-form.tsx#2':
    "the Project's default language, which cannot be removed",
  'src/renderer/components/markdown/link-dialog.tsx#1':
    'the link dialog of a Markdown field',
  'src/renderer/components/pickers/asset-picker-dialog.tsx#1':
    'the Asset picker of a field',
  'src/renderer/components/pickers/entry-picker-dialog.tsx#1':
    'the Entries picker of a field',
  'src/renderer/components/refused-change-dialog.tsx#1':
    'the refused change of a field definition',
  'src/renderer/components/release-dialog.tsx#1': 'the Release dialog',
  'src/renderer/components/report-dialog.tsx#1': 'Report an issue',
  'src/renderer/components/sync-dialog.tsx#1': 'a sync that failed',
  'src/renderer/routes/projects/$projectId/components/$componentId.tsx#1':
    'a Component that could not be saved',
  'src/renderer/routes/projects/$projectId/components/create.tsx#1':
    'a Component that could not be created',
  'src/renderer/routes/projects/$projectId/settings/general.tsx#1':
    'Delete Project',
  'src/renderer/routes/projects/create.tsx#1':
    'a new Project that was created but not synced',
  'src/renderer/routes/projects/index.tsx#1': 'Download from another Git host',
};

/**
 * The route every stop of a walk stands on.
 *
 * Built from nothing, because what a route is does not depend on the Project a
 * walk seeds, and the check that no route of the app goes unwalked runs without
 * a window.
 */
export function routesOfEveryStop(): string[] {
  const nothing = { id: '' };
  const things: WalkedThings = {
    project: nothing,
    collection: nothing,
    entry: nothing,
    singleEntry: { id: '', entry: nothing },
    emptySingleEntry: nothing,
    component: nothing,
    asset: { id: '', name: '', extension: '' },
    release: { tagId: '' },
    change: '',
    pickedFile: '',
  };

  return [...screensOf(things), ...dialogsOf(things)].map((stop) => stop.route);
}

/** What every dialog stop of a walk is called, for the check above. */
export function namesOfEveryDialogStop(): string[] {
  const nothing = { id: '' };

  return dialogsOf({
    project: nothing,
    collection: nothing,
    entry: nothing,
    singleEntry: { id: '', entry: nothing },
    emptySingleEntry: nothing,
    component: nothing,
    asset: { id: '', name: '', extension: '' },
    release: { tagId: '' },
    change: '',
    pickedFile: '',
  }).map((stop) => stop.name);
}

/**
 * Every route of the app that no walk of a seeded Project opens, with what it
 * is instead.
 *
 * A layout route draws the frame its children stand in and opens no page of its
 * own, and an index route that redirects settles on one of the screens above.
 * The two screens that stand before a Project does have walks of their own,
 * since neither can be reached while one exists. Listed here rather than left
 * out, so a route added to the app has to be classed before a walk passes.
 */
export const ROUTES_NO_WALK_OF_A_PROJECT_OPENS: Record<string, string> = {
  __root__: 'the frame every screen stands in',
  '/': 'redirects to the Projects page',
  '/projects': 'the layout that names the Projects crumb',
  '/user': 'the layout the Profile stands in',
  '/user/': 'redirects to the Profile',
  '/welcome': 'the first start, walked while there is no User',
  '/projects/$projectId': "the layout that draws the Project's sidebar",
  '/projects/$projectId/': 'redirects to the Dashboard',
  '/projects/$projectId/assets': 'the layout that draws the Assets grid',
  '/projects/$projectId/collections': 'the layout Collections stand in',
  '/projects/$projectId/collections/$collectionId':
    "the layout that draws the Collection's Entries",
  '/projects/$projectId/collections/$collectionId/$entryId':
    "the layout an Entry's editor stands in",
  '/projects/$projectId/collections/$collectionId/$entryId/':
    "redirects to the Entry's editor",
  '/projects/$projectId/components': 'the layout Components stand in',
  '/projects/$projectId/history': 'the layout that draws the list of changes',
  '/projects/$projectId/releases': 'the layout that draws the list of Releases',
  '/projects/$projectId/settings': 'the layout that draws the settings pane',
  '/projects/$projectId/settings/': 'redirects to the General settings',
};
