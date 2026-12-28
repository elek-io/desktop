import {
  expect,
  type Locator,
  type Page,
  type TestInfo,
} from '@playwright/test';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  componentValueSchema,
  supportedLanguageSchema,
  uuid,
  valueSchema,
  type Collection,
  type ComponentItem,
  type ComponentValue,
  type CreateEntryProps,
  type DynamicFieldDefinition,
  type FieldDefinition,
  type MdAstRoot,
  type SupportedLanguage,
} from '@elek-io/core';

import { closeApp, test, testDataDirs } from '../fixtures/electronApp.js';
import { relaunchApp } from '../helpers/app.js';
import {
  createAssetViaIpc,
  deleteAssetViaIpc,
  jpegBytes,
  makeTempFile,
  pngBytes,
} from '../helpers/asset.js';
import {
  assetFieldDefinition,
  createCollectionViaIpc,
  dateFieldDefinition,
  datetimeFieldDefinition,
  dynamicFieldDefinition,
  emailFieldDefinition,
  ipv4FieldDefinition,
  collectionUpdateProps,
  markdownFieldDefinition,
  navigateToCollection,
  numberFieldDefinition,
  rangeFieldDefinition,
  referenceFieldDefinition,
  selectFieldDefinition,
  slugFieldDefinition,
  telephoneFieldDefinition,
  textareaFieldDefinition,
  textFieldDefinition,
  timeFieldDefinition,
  toggleFieldDefinition,
  updateCollectionViaIpc,
  urlFieldDefinition,
} from '../helpers/collection.js';
import {
  componentUpdateProps,
  createComponentViaIpc,
  updateComponentViaIpc,
} from '../helpers/component.js';
import { dismissDialog } from '../helpers/dialog.js';
import {
  assetReferenceValue,
  assetReferencesValuePerLanguage,
  booleanValue,
  chooseLanguage,
  componentValue,
  createEntryViaIpc,
  deleteOpenEntry,
  entryReferencesValuePerLanguage,
  entryRow,
  fillEntryForm,
  keystrokeCosts,
  languageSwitch,
  listEntriesViaIpc,
  markdownEditorSurface,
  markdownValue,
  mdAstParagraph,
  median,
  numberValue,
  navigateToEntryCreate,
  navigateToEntryUpdate,
  readEntryViaIpc,
  referenceValue,
  stringValue,
  temporalValue,
  updateEntryViaIpc,
} from '../helpers/entry.js';
import { errorScreenTitle } from '../helpers/error.js';
import {
  recordCoreCallProps,
  recordedCoreCallProps,
  recordedCoreCalls,
  stubCoreReject,
  stubCoreRejectWithType,
  stubCoreRecord,
} from '../helpers/ipc.js';
import { recordLogsViaIpc, recordedLogs } from '../helpers/log.js';
import {
  bootOnHash,
  goBack,
  READ_GIVES_UP,
  mainPanel,
  projectSidebar,
  reloadWindow,
} from '../helpers/navigation.js';
import {
  addProjectLanguageViaIpc,
  addProjectLanguagesViaIpc,
  createProjectViaIpc,
  setRemoteOriginUrlViaIpc,
} from '../helpers/project.js';
import { createReleaseViaIpc } from '../helpers/release.js';
import { setTheme } from '../helpers/theme.js';
import { setUserViaIpc } from '../helpers/user.js';
import {
  MINIMUM_WINDOW_SIZE,
  recordUnsavedChangesClaims,
  resizeWindow,
  waitForLayout,
  waitForUnsavedChangesClaim,
  windowSize,
} from '../helpers/window.js';

/**
 * The message one field shows below itself, or `null` where it shows none.
 *
 * Read through the control the field's label points at, so what is asserted is
 * the message that field names rather than any text on the page.
 */
async function errorOf(page: Page, labelText: string): Promise<string | null> {
  return page.evaluate((text) => {
    const label = Array.from(
      document.querySelectorAll('label[data-slot="field-label"]')
    ).find((candidate) => (candidate.textContent ?? '').trim() === text);
    if (label === undefined) {
      throw new Error(`No field is labelled "${text}"`);
    }
    const control = document.getElementById(label.getAttribute('for') ?? '');
    const errors = (control?.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .map((id) => document.getElementById(id))
      .filter((part) => part?.getAttribute('data-slot') === 'field-error');
    return errors.length === 0 ? null : (errors[0]?.textContent ?? '').trim();
  }, labelText);
}

/**
 * The same message, asserted while the save is still in flight.
 *
 * `errorOf` is one read of the DOM, so asserting it straight after the click
 * races the round trip through Core. Every assertion of a message that is on
 * its way goes through this, which re-reads until it matches. A message that
 * should not be there is read once instead, after a sibling field's message
 * has settled the submit.
 */
function expectErrorOf(
  page: Page,
  labelText: string
): ReturnType<typeof expect.poll<string | null>> {
  return expect.poll(async () => errorOf(page, labelText));
}

/**
 * Where each pane of the screen stands inside the panel that holds them, and
 * anything inside one that is laid out wider than its own box.
 *
 * A pane reaching past the panel is a collision, a width of zero is a pane
 * with no room, and content wider than its box with nothing to scroll it is a
 * clip. Each is what the smallest window the app supports is measured for.
 */
async function panesOfThePanel(page: Page): Promise<{
  panel: { left: number; right: number };
  panes: { left: number; right: number; width: number }[];
  overflowing: { slot: string | null; over: number }[];
}> {
  return page.evaluate(() => {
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
      overflowing: Array.from(
        document.querySelectorAll('[data-slot="panel"] *')
      )
        .filter(
          (element) =>
            element.scrollWidth - element.clientWidth > 1 &&
            getComputedStyle(element).overflowX === 'visible'
        )
        .map((element) => ({
          slot: element.getAttribute('data-slot'),
          over: element.scrollWidth - element.clientWidth,
        })),
    };
  });
}

/**
 * Create a Collection whose translatable name, description and Title field carry
 * both 'en' and 'de'. Core requires every project-supported language to be
 * present at create time, so a Collection for a two-language Project cannot use
 * the en-only `createCollectionViaIpc` defaults. The 'en' values match those
 * defaults, so the "Create Article" action and the "Title" field label read the
 * same as in the single-language specs.
 */
async function createBilingualCollectionViaIpc(
  page: Page,
  projectId: string
): Promise<Collection> {
  return createCollectionViaIpc(page, {
    projectId,
    name: {
      singular: { en: 'Article', de: 'Artikel' },
      plural: { en: 'Articles', de: 'Artikel' },
    },
    description: {
      en: 'Articles created by the E2E tests',
      de: 'Von den E2E-Tests erstellte Artikel',
    },
    fieldDefinitions: [
      textFieldDefinition({ label: { en: 'Title', de: 'Titel' } }),
    ],
  });
}

test.describe('Entries', () => {
  test('creates an entry through the form and shows it in the list', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
    });

    await navigateToEntryCreate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });

    // One language is nothing to switch between, so the editor carries no
    // switch at all.
    await expect(languageSwitch(mainWindow)).toHaveCount(0);

    await fillEntryForm(mainWindow, { Title: 'Hello World' });
    await mainWindow.getByRole('button', { name: 'Create Article' }).click();

    // Redirecting to the Collection detail is how Core's success surfaces (the
    // create did not throw). Core owns file and commit correctness, so this spec
    // verifies only the desktop app's part: the form mapped to the right IPC
    // call, and the UI reflects the result by rendering the Entry's row with the
    // value that was entered.
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}$`)
    );
    await expect(entryRow(mainWindow, 'Hello World')).toBeVisible();
  });

  test('conveys required with aria-required, not native constraint attributes', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    // A required text field with a min/max character length, a required number
    // field with a min/max bound, an optional text field, and a range field. The
    // text and number definitions carry constraints the browser would enforce
    // natively (`minLength`/`maxLength` and `min`/`max`); the render registry must
    // emit none of them.
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        textFieldDefinition({ min: 2, max: 60 }),
        numberFieldDefinition(),
        textFieldDefinition({
          slug: 'subtitle',
          label: { en: 'Subtitle' },
          isRequired: false,
        }),
        rangeFieldDefinition(),
      ],
    });

    await navigateToEntryCreate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });

    // zod (through react-hook-form) is the single validator and the form is
    // noValidate, so the registry emits no native constraint attribute. A native
    // constraint would let the browser block submit before handleSubmit runs.
    // aria-invalid, not these, surfaces invalidity.
    // Required-ness is instead conveyed through aria-required, an ARIA state that
    // never blocks submit, so the signal survives for assistive tech.
    for (const label of ['Title', 'Rating']) {
      const input = mainWindow.getByLabel(label, { exact: true });
      await expect(input).toBeVisible();
      for (const attribute of [
        'required',
        'min',
        'max',
        'minlength',
        'maxlength',
      ]) {
        await expect(input).not.toHaveAttribute(attribute);
      }
      await expect(input).toHaveAttribute('aria-required', 'true');
    }

    // The optional field carries no required signal at all (the "mark optional"
    // convention): no native `required` and no `aria-required`.
    const optional = mainWindow.getByLabel(/^Subtitle/);
    await expect(optional).toBeVisible();
    await expect(optional).not.toHaveAttribute('required');
    await expect(optional).not.toHaveAttribute('aria-required');

    // The range field's Slider min/max are its functional value domain, carried
    // by the range input that owns the slider role. They clamp the value rather
    // than block a submit, so they are the one exception to the rule above.
    // aria-required is not a valid attribute on a slider, so the required range
    // field must not carry it.
    const slider = mainWindow.getByRole('slider');
    await expect(slider).toHaveAttribute('min', '0');
    await expect(slider).toHaveAttribute('max', '10');
    await expect(slider).not.toHaveAttribute('aria-required');
  });

  test('updates an entry through the form, gated on a dirty change', async ({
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
      values: { title: stringValue({ en: 'Original title' }) },
    });

    await navigateToEntryUpdate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      entryId: entry.id,
    });

    // Wait for the form to reset from the loaded Entry. Until it settles, the
    // dirty gate cannot be trusted, so key off the Title field showing its value.
    await expect(mainWindow.getByLabel('Title', { exact: true })).toHaveValue(
      'Original title'
    );

    // Nothing edited yet, so Save is gated
    await expect(
      mainWindow.getByRole('button', { name: 'Save', exact: true })
    ).toBeDisabled();

    // Editing the Title dirties the form, so Save enables
    await fillEntryForm(mainWindow, { Title: 'Edited title' });
    await expect(
      mainWindow.getByRole('button', { name: 'Save', exact: true })
    ).toBeEnabled();
    await mainWindow.getByRole('button', { name: 'Save', exact: true }).click();

    // The toast is how Core's success surfaces (the update did not throw). The
    // Entry stays open beside its list, which is what ci's three panes are
    // for, and the list reflects the result: the row now shows the edited
    // value and the original is gone.
    await expect(mainWindow.getByText('Entry saved')).toBeVisible();
    await expect(mainWindow).toHaveURL((url) =>
      url.hash.endsWith(`/${entry.id}/update`)
    );
    await expect(entryRow(mainWindow, 'Edited title')).toBeVisible();
    await expect(entryRow(mainWindow, 'Original title')).toBeHidden();
  });

  test('saves an entry reference selected through the picker', async ({
    mainWindow,
  }) => {
    // Core's valueContentReferenceToEntrySchema requires `collectionId`
    // alongside `id` and `objectType` (an asset reference does not), and
    // refines it against the definition's `ofCollections`. The picker builds
    // the reference, so a missing collectionId makes every entry-reference
    // field unsaveable. Every other reference spec seeds values over IPC with
    // the correct shape, which is why this has to drive the real picker.
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);

    // The Collection being referenced, holding one Entry to point at.
    const target = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      name: { singular: { en: 'Author' }, plural: { en: 'Authors' } },
      description: { en: 'Authors created by the E2E tests' },
      slug: { singular: 'author', plural: 'authors' },
    });
    await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: target.id,
      values: { title: stringValue({ en: 'Ada Lovelace' }) },
    });

    // The referring Collection: a Title plus an optional single entry reference.
    const referring = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [textFieldDefinition(), referenceFieldDefinition()],
    });

    await navigateToEntryCreate(mainWindow, {
      projectId: project.id,
      collectionId: referring.id,
    });
    await fillEntryForm(mainWindow, { Title: 'Referring article' });

    // Drive the real picker rather than seeding the value. Choose names the
    // field it fills, as every button of a reference field does, and the
    // dialog it opens is called the same.
    await mainWindow.getByRole('button', { name: 'Choose Related' }).click();
    const picker = mainWindow.getByRole('dialog', { name: 'Choose Related' });
    await expect(picker).toBeVisible();
    // One Entry, so each row carries a radio button, and the choice reaches
    // the field when Choose is pressed.
    await picker.getByRole('radio', { name: 'Ada Lovelace' }).click();
    await picker.getByRole('button', { name: 'Choose', exact: true }).click();
    await expect(picker).toBeHidden();

    await mainWindow.getByRole('button', { name: 'Create Article' }).click();

    // Redirecting to the Collection detail is how Core's success surfaces: the
    // reference validated and was written. A reference missing collectionId
    // fails the generated schema, so the form would never submit and the URL
    // would stay on the create route.
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${referring.id}$`)
    );
    await expect(entryRow(mainWindow, 'Referring article')).toBeVisible();
  });

  test('validates required and format fields, respecting the dirty gate', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    // A required Email field drives both the required and format paths; an
    // optional Note field exists only to dirty the form past the create gate
    // while leaving Email empty. Single language, so per-language validation
    // stays out of the way.
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        emailFieldDefinition(),
        textFieldDefinition({
          slug: 'note',
          label: { en: 'Note' },
          isRequired: false,
        }),
      ],
    });

    await navigateToEntryCreate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });

    // On open, the create is dirty-gated (disabled) and no field is flagged.
    await expect(
      mainWindow.getByRole('button', { name: 'Create Article' })
    ).toBeDisabled();
    await expect(
      mainWindow.getByLabel('Email', { exact: true })
    ).toHaveAttribute('aria-invalid', 'false');

    // Required path: filling the optional Note dirties the form while the
    // required Email stays empty, which blocks Save with its reason rather
    // than refusing the Value on submit, since Core would refuse the Entry
    // either way. Optional field labels carry an "- optional" suffix, so
    // match Note without exactness rather than through the exact-label
    // fillEntryForm helper.
    await mainWindow.getByLabel('Note').fill('Just a note');
    await expect(
      mainWindow.getByText('English is missing 1 Value')
    ).toBeVisible();
    await expect(
      mainWindow.getByRole('button', { name: 'Create Article' })
    ).toBeDisabled();

    // Format path: a syntactically invalid value is no missing Value, so Save
    // is pressable again and the submit refuses it at its field.
    await fillEntryForm(mainWindow, { Email: 'notanemail' });
    await mainWindow.getByRole('button', { name: 'Create Article' }).click();
    await expect(
      mainWindow.getByLabel('Email', { exact: true })
    ).toHaveAttribute('aria-invalid', 'true');
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}/create$`)
    );

    // Valid path: a well-formed email passes validation and the create goes
    // through, shown by the redirect to the Collection detail.
    await fillEntryForm(mainWindow, { Email: 'valid@example.com' });
    await mainWindow.getByRole('button', { name: 'Create Article' }).click();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}$`)
    );
  });

  test("says in an editor's words what each field needs", async ({
    mainWindow,
  }) => {
    // One field per refusal an Entry's fields can produce by typing: a length
    // from both ends, a number from both ends, each format a field type asks
    // for, a Value left out and a list left empty. Everything is refused in
    // one submit, so what every field says is read from one form.
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const component = await createComponentViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        textFieldDefinition({ slug: 'headline', label: { en: 'Headline' } }),
      ],
    });
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        textFieldDefinition({ min: 3, max: 200 }),
        textFieldDefinition({
          slug: 'subtitle',
          label: { en: 'Subtitle' },
          max: 10,
        }),
        numberFieldDefinition({ min: 2, max: 200 }),
        numberFieldDefinition({
          slug: 'score',
          label: { en: 'Score' },
          min: null,
          max: 8,
        }),
        emailFieldDefinition(),
        urlFieldDefinition(),
        ipv4FieldDefinition(),
        telephoneFieldDefinition(),
        assetFieldDefinition({ isRequired: false }),
        dynamicFieldDefinition({ ofComponents: [component.id], min: 2 }),
      ],
    });

    await navigateToEntryCreate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    await fillEntryForm(mainWindow, {
      Title: 'Ab',
      Subtitle: 'Far too long for ten',
      Rating: '1',
      Score: '99',
      Email: 'nobody',
      Homepage: 'nowhere',
      Server: 'nowhere',
      Hotline: 'nobody',
    });
    // One section where the field asks for two, which is the one count an
    // editor can be short of: a picker holds a field at its maximum, so no
    // field can hold more than it takes.
    await mainWindow.getByRole('button', { name: 'Add section' }).click();
    await mainWindow.getByRole('menuitem', { name: 'Teaser' }).click();
    await fillEntryForm(mainWindow, { Headline: 'One of two' });
    await mainWindow.getByRole('button', { name: 'Create Article' }).click();

    await expectErrorOf(mainWindow, 'Title').toBe('Use at least 3 characters.');
    expect(await errorOf(mainWindow, 'Subtitle')).toBe(
      'Use up to 10 characters.'
    );
    expect(await errorOf(mainWindow, 'Rating')).toBe('Use 2 or more.');
    expect(await errorOf(mainWindow, 'Score')).toBe('Use 8 or less.');
    expect(await errorOf(mainWindow, 'Email')).toBe(
      'Enter an email address, such as name@example.com.'
    );
    expect(await errorOf(mainWindow, 'Homepage')).toBe(
      'Enter a web address, such as https://elek.io.'
    );
    expect(await errorOf(mainWindow, 'Server')).toBe(
      'Enter an IPv4 address, such as 192.168.0.1.'
    );
    expect(await errorOf(mainWindow, 'Hotline')).toBe(
      'Enter a phone number with its country code, such as +4930123456.'
    );
    // A list that is short of the count it asks for, which is the one count an
    // editor can be short of. A Value nobody filled in is answered before the
    // submit instead, by Save's own block, see the specs of a missing Value.
    expect(await errorOf(mainWindow, 'Sections')).toBe(
      'This field needs at least 2.'
    );

    // And nothing zod wrote is anywhere on the screen, which is what every
    // one of these fields showed before.
    const shown = await mainWindow.locator('body').innerText();
    for (const word of ['expected', 'Too small', 'Too big', '>=', '<=']) {
      expect(shown).not.toContain(word);
    }
  });

  test('says what a slug field needs rather than what Core wrote', async ({
    mainWindow,
  }) => {
    // The two refusals Core words itself that land on a slug field. Submitted
    // with Enter rather than with Save, because the control puts a slug in
    // form when the field is left, so clicking Save would fix the Value on the
    // way out and nothing would be refused.
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [textFieldDefinition(), slugFieldDefinition()],
    });

    await navigateToEntryCreate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    const handle = mainWindow.getByLabel('Handle', { exact: true });
    await fillEntryForm(mainWindow, { Title: 'Spring service' });

    // Text that is a slug once it is in form says which form, worked out with
    // Core's own helper rather than read out of Core's message.
    await handle.fill('Not A Slug');
    await handle.press('Enter');
    await expectErrorOf(mainWindow, 'Handle').toBe(
      'This field needs "not-a-slug" instead.'
    );

    // And text that holds nothing a slug can be made of says what to use.
    await handle.fill('???');
    await handle.press('Enter');
    await expectErrorOf(mainWindow, 'Handle').toBe(
      'Use letters or numbers, so this can be part of a web address.'
    );

    // Neither of Core's two sentences reached the screen.
    const shown = await mainWindow.locator('body').innerText();
    expect(shown).not.toContain('URL-safe');
    expect(shown).not.toContain('canonical');
  });

  test('says how many blocks a markdown field is short of or over', async ({
    mainWindow,
  }) => {
    // Core counts a markdown field's blocks on the tree inside the Value, so
    // both of these refusals land below the path the field binds. They are the
    // two an editor reaches by writing, and one submit refuses both.
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        textFieldDefinition(),
        markdownFieldDefinition({ isRequired: true, min: 2 }),
        markdownFieldDefinition({
          slug: 'teaser',
          label: { en: 'Teaser' },
          isRequired: true,
          max: 1,
        }),
      ],
    });

    await navigateToEntryCreate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    await fillEntryForm(mainWindow, { Title: 'Spring service' });
    const editors = markdownEditorSurface(mainWindow);
    await editors.first().click();
    await mainWindow.keyboard.type('One block, where the field asks for two');
    await editors.last().click();
    await mainWindow.keyboard.type('First block');
    await mainWindow.keyboard.press('Enter');
    await mainWindow.keyboard.type('Second block, where the field takes one');
    await mainWindow.getByRole('button', { name: 'Create Article' }).click();

    // Both fields say what they need and mark their editor, rather than the
    // press doing nothing at all.
    await expectErrorOf(mainWindow, 'Body').toBe(
      'This field needs at least 2.'
    );
    expect(await errorOf(mainWindow, 'Teaser')).toBe(
      'This field takes up to 1.'
    );
    await expect(editors.first()).toHaveAttribute('aria-invalid', 'true');
    await expect(editors.last()).toHaveAttribute('aria-invalid', 'true');
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}/create$`)
    );
  });

  test("says what an Entry's fields need for a refusal Core worded itself", async ({
    electronApp,
    mainWindow,
  }, testInfo) => {
    // A reference to an Entry of a Collection the field does not allow, on an
    // Entry field and inside a markdown tree. Core refuses to write either, so
    // both are put into the Project's file and the app restarted, which is how
    // a Project a pull or another client changed arrives. The restart is also
    // what clears Core's file cache, which a write from outside cannot.
    //
    // Slow on purpose: two app launches, and the editor parses the tree it is
    // given before the form can be submitted.
    test.slow();
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    // The one Collection both fields allow, and the Entry below belongs to
    // another one, so its reference to itself is one they do not take.
    const allowed = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      name: { singular: { en: 'Note' }, plural: { en: 'Notes' } },
      slug: { singular: 'note', plural: 'notes' },
    });
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        textFieldDefinition(),
        referenceFieldDefinition({ ofCollections: [allowed.id] }),
        markdownFieldDefinition({
          ofCollections: [allowed.id],
          features: {
            ...markdownFieldDefinition().features,
            entryReferences: true,
          },
        }),
        markdownFieldDefinition({
          slug: 'notes',
          label: { en: 'Notes' },
          features: {
            ...markdownFieldDefinition().features,
            blockquotes: true,
          },
        }),
      ],
    });
    const entry = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({ en: 'Spring service' }),
        related: referenceValue(),
        body: markdownValue({ en: null }),
        notes: markdownValue({ en: null }),
      },
    });

    const file = join(
      testDataDirs(testInfo).dataDir,
      'projects',
      project.id,
      'collections',
      collection.id,
      `${entry.id}.json`
    );
    const stored = JSON.parse(readFileSync(file, 'utf8')) as {
      values: Record<string, Record<string, unknown>>;
    };
    const tree: MdAstRoot = {
      type: 'root',
      children: [
        {
          type: 'paragraph',
          children: [
            { type: 'text', value: 'See ' },
            {
              type: 'entryReference',
              collectionId: collection.id,
              entryId: entry.id,
              children: [{ type: 'text', value: 'this' }],
            },
          ],
        },
      ],
    };
    stored.values['related'] = {
      ...stored.values['related'],
      content: {
        en: [
          { objectType: 'entry', id: entry.id, collectionId: collection.id },
        ],
      },
    };
    stored.values['body'] = {
      ...stored.values['body'],
      content: { en: tree },
    };
    // And a tree nested deeper than Core walks, which is the other refusal Core
    // words itself on a markdown field.
    let deepest: MdAstRoot['children'][number] = {
      type: 'paragraph',
      children: [{ type: 'text', value: 'Deep' }],
    };
    for (let level = 0; level < 110; level += 1) {
      deepest = { type: 'blockquote', children: [deepest] };
    }
    stored.values['notes'] = {
      ...stored.values['notes'],
      content: { en: { type: 'root', children: [deepest] } },
    };
    writeFileSync(file, JSON.stringify(stored, null, 2));

    const { app, window } = await relaunchApp(testInfo, electronApp);
    try {
      await navigateToEntryUpdate(window, {
        projectId: project.id,
        collectionId: collection.id,
        entryId: entry.id,
      });
      await window
        .getByLabel('Title', { exact: true })
        .fill('Spring service, edited');
      await window.getByRole('button', { name: 'Save', exact: true }).click();

      // Each field says it in its own type's words, which is the one thing the
      // error map cannot do: Core's message arrives with the issue and outranks
      // every map.
      await expectErrorOf(window, 'Related').toBe(
        "One Entry here is from a Collection this field doesn't take. Choose another one."
      );
      await expectErrorOf(window, 'Body').toBe(
        "One Entry in this text is from a Collection this field doesn't take. Point it somewhere else."
      );
      await expectErrorOf(window, 'Notes').toBe(
        'This text has too many levels inside it. Take some out to save.'
      );

      // And Core's own English is nowhere on the page.
      const shown = await window.locator('body').innerText();
      expect(shown).not.toContain('must belong to one of the allowed');
      expect(shown).not.toContain('maximum nesting depth');
    } finally {
      // The relaunched app is not covered by the fixture teardown, so close it.
      await closeApp(app);
    }
  });

  test('lists every Entry beside the editor, with its two ways on', async ({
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
      values: { title: stringValue({ en: 'First' }) },
    });
    await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: { title: stringValue({ en: 'Second' }) },
    });

    await navigateToCollection(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });

    // Both Entries have a row of their own, by the title each is named by.
    await expect(entryRow(mainWindow, 'First')).toBeVisible();
    await expect(entryRow(mainWindow, 'Second')).toBeVisible();
    await expect(mainWindow.getByText('No results.')).toBeHidden();

    // The head says what the list holds and how many, and holds the two ways
    // on ci draws there: the Collection's settings and a new Entry, each named
    // after the Collection.
    await expect(
      mainWindow.getByRole('heading', { name: 'Articles 2' })
    ).toBeVisible();
    await expect(
      mainWindow.getByRole('link', {
        name: 'Settings of the Articles Collection',
      })
    ).toBeVisible();
    await expect(
      mainWindow.getByRole('link', { name: 'Create Article' })
    ).toBeVisible();

    // Nothing is open, so the pane beside the list says so rather than
    // repeating either way on.
    await expect(mainWindow.getByText('No Entry chosen')).toBeVisible();
  });

  test('renders a persisted entry after a renderer reload', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
    });
    // Land on the (empty) Entry list first, then seed over IPC, which does not
    // touch the renderer's query cache. The reload is what surfaces the Entry,
    // proving the renderer reads Core's persisted state on a fresh load rather
    // than an optimistic cache entry.
    await navigateToCollection(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: { title: stringValue({ en: 'Persisted entry' }) },
    });
    await reloadWindow(mainWindow);

    await expect(entryRow(mainWindow, 'Persisted entry')).toBeVisible();
  });

  test('creates and persists a multi-language translatable entry across both languages', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow, {
      settings: { language: { default: 'en', supported: ['en', 'de'] } },
    });
    const collection = await createBilingualCollectionViaIpc(
      mainWindow,
      project.id
    );

    await navigateToEntryCreate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });

    // A Project with more than one language gets one switch above the fields,
    // and no field of its own opens a dialog for its translations.
    await expect(languageSwitch(mainWindow)).toBeVisible();
    await expect(
      mainWindow.getByRole('button', { name: /Edit translations/ })
    ).toHaveCount(0);

    // Fill both languages through that one switch, then create.
    await fillEntryForm(mainWindow, { Title: { en: 'Hello', de: 'Hallo' } });
    await mainWindow.getByRole('button', { name: 'Create Article' }).click();

    // The create did not throw, shown by the redirect to the Collection.
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}$`)
    );

    // Persistence: open the new Entry (the list names it by its Value in the
    // Project's default language), reload to force a fresh read from Core,
    // then read each language through the switch.
    await entryRow(mainWindow, 'Hello').click();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}/[^/]+/update`)
    );
    await reloadWindow(mainWindow);

    const title = mainWindow.getByLabel('Title', { exact: true });
    await expect(title).toHaveValue('Hello');
    await chooseLanguage(mainWindow, 'de');
    await expect(title).toHaveValue('Hallo');
    // The language stays in the address, so coming back opens the one that was
    // left open rather than the Project's default.
    await expect(mainWindow).toHaveURL((url) =>
      url.hash.includes('language=de')
    );
    await reloadWindow(mainWindow);
    await expect(title).toHaveValue('Hallo');
    // Saving keeps the Values of the language that is not on screen.
    await title.fill('Hallo Welt');
    await mainWindow.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(mainWindow.getByText('Entry saved')).toBeVisible();
    await chooseLanguage(mainWindow, 'en');
    await expect(title).toHaveValue('Hello');

    // An address naming a language the Project does not hold, and one Core
    // does not know at all, each open the Project's default language rather
    // than failing the route.
    const [opened] = await listEntriesViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    const address = `#/projects/${project.id}/collections/${collection.id}/${opened?.id ?? ''}/update`;
    const openWith = async (named: string, settled: string): Promise<void> => {
      await bootOnHash(mainWindow, `${address}?language=${named}`, settled);
      await expect(title).toHaveValue('Hello');
    };
    // A language the Project does not hold, which stays in the address, and
    // one Core does not know at all, which is dropped from it.
    await openWith('fr', `${address}?language=fr`);
    await openWith('not-a-language', address);
  });

  test("starts a new Entry with each language's own default, and leaves a language without one empty", async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow, {
      settings: { language: { default: 'en', supported: ['en', 'de'] } },
    });
    const title = textFieldDefinition({
      label: { en: 'Title', de: 'Titel' },
      defaultValue: { en: 'Read on', de: 'Weiterlesen' },
    });
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      name: {
        singular: { en: 'Article', de: 'Artikel' },
        plural: { en: 'Articles', de: 'Artikel' },
      },
      description: { en: 'The articles', de: 'Die Artikel' },
      fieldDefinitions: [
        title,
        textareaFieldDefinition({
          label: { en: 'Teaser', de: 'Teaser' },
          // A default in one language of the two, which is what a theme that
          // was written in one language leaves.
          defaultValue: { en: 'What it is about' },
        }),
      ],
      entryTitleFieldDefinitionId: title.id,
    });

    await navigateToEntryCreate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });

    const titleField = mainWindow.getByLabel('Title', { exact: true });
    const teaserField = mainWindow.getByLabel('Teaser');
    await expect(titleField).toHaveValue('Read on');
    await expect(teaserField).toHaveValue('What it is about');

    // The other language holds its own words, and the field whose default
    // covers one language only starts empty in the other rather than with that
    // language's words.
    await chooseLanguage(mainWindow, 'de');
    await expect(titleField).toHaveValue('Weiterlesen');
    await expect(teaserField).toHaveValue('');

    // A required field a default leaves empty in one language waits for its
    // Value there, exactly as one an editor left empty does, so the create
    // says which language is missing it.
    const createButton = mainWindow.getByRole('button', {
      name: 'Create Article',
    });
    await expect(
      mainWindow.getByText('German is missing 1 Value')
    ).toBeVisible();
    await expect(createButton).toBeDisabled();
    await expect(mainWindow.getByText('Missing in German')).toBeVisible();

    await teaserField.fill('Worum es geht');
    await expect(createButton).toBeEnabled();
    await createButton.click();
    await expect(mainWindow.getByText('Entry created')).toBeVisible();

    const [created] = await listEntriesViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    // Each language kept its own default, and the language the other field's
    // default leaves out holds what was written there rather than the words of
    // the language it covers.
    expect(created?.values['title']?.content).toEqual({
      en: 'Read on',
      de: 'Weiterlesen',
    });
    expect(created?.values['teaser']?.content).toEqual({
      en: 'What it is about',
      de: 'Worum es geht',
    });
  });

  test('marks the language that misses a Value, in the switch and at the field', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow, {
      settings: { language: { default: 'en', supported: ['en', 'de'] } },
    });
    const collection = await createBilingualCollectionViaIpc(
      mainWindow,
      project.id
    );

    await navigateToEntryCreate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });

    // Fill 'en' only, leaving the required 'de' empty. Core refuses an Entry
    // until every language of the Project holds each required Value, so Save
    // says which language misses how many rather than offering a save that
    // fails.
    await fillEntryForm(mainWindow, { Title: { en: 'Only English' } });
    await chooseLanguage(mainWindow, 'en');
    const createButton = mainWindow.getByRole('button', {
      name: 'Create Article',
    });
    await expect(
      mainWindow.getByText('German is missing 1 Value')
    ).toBeVisible();
    await expect(createButton).toBeDisabled();

    // The switch marks that language, in words a screen reader hears as well
    // as by the warning mark beside its code.
    await expect(
      languageSwitch(mainWindow).getByRole('button', {
        name: 'DE German, missing 1 Value',
      })
    ).toBeVisible();

    // Choosing it marks the field that misses the Value, and the Value to
    // translate from stands below it.
    await chooseLanguage(mainWindow, 'de');
    const title = mainWindow.getByLabel('Title', { exact: true });
    await expect(title).toHaveValue('');
    await expect(mainWindow.getByText('Missing in German')).toBeVisible();
    await expect(
      mainWindow.getByText('In English: Only English')
    ).toBeVisible();

    // Filling it clears all three at once.
    await title.fill('Nur Deutsch');
    await expect(mainWindow.getByText('Missing in German')).toBeHidden();
    await expect(
      mainWindow.getByText('German is missing 1 Value')
    ).toBeHidden();
    await expect(createButton).toBeEnabled();
  });

  test('formats a Value and a date per the language the app is read in', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow, { language: 'de' });
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        textFieldDefinition(),
        dateFieldDefinition(),
        datetimeFieldDefinition(),
        timeFieldDefinition(),
      ],
    });
    await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({ en: 'Temporal entry' }),
        published: temporalValue({ en: '2026-01-15' }),
        'event-at': temporalValue({ en: '2026-01-15T09:30:00.000Z' }),
        'opens-at': temporalValue({ en: '14:30:00' }),
      },
    });

    await navigateToCollection(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });

    // The Entry's row says when it last changed, in the words of the language
    // the app is read in.
    const row = entryRow(mainWindow, 'Temporal entry');

    // Wait until the on-demand `date-fns/locale/de` import resolves and the
    // relative Created/Updated column re-renders in German ("vor" is the German
    // "ago" prefix; the en-US fallback would read "... ago"). The fixture's
    // console assertion independently proves the dynamic import did not fail.
    await expect(row).toContainText('vor');
    const deRow = await row.innerText();

    // Switch the User to English and reload, so the renderer re-reads the User
    // and reformats the same Entry for 'en'.
    await setUserViaIpc(mainWindow, { language: 'en' });
    await reloadWindow(mainWindow);

    const enRowLocator = entryRow(mainWindow, 'Temporal entry');
    await expect(enRowLocator).toContainText('ago');
    const enRow = await enRowLocator.innerText();

    // Language drives formatting: the same Entry reads differently in the two
    // languages, which is a stronger and less brittle assertion than pinning
    // an exact format string.
    expect(deRow).not.toEqual(enRow);
    expect(deRow).toContain('vor');
    expect(enRow).toContain('ago');
  });

  test('back-fills a newly added field default on entry update without losing existing values', async ({
    mainWindow,
  }) => {
    // Field A is the default required "title"; seed an Entry holding only
    // A, then add field B (an optional text field with a default) to the
    // Collection after the Entry exists.
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
    });
    const entry = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: { title: stringValue({ en: 'x' }) },
    });

    // The update takes the keys Core names, which `collectionUpdateProps`
    // reads off the Collection, with B appended to its fields.
    await updateCollectionViaIpc(
      mainWindow,
      collectionUpdateProps(collection, project.id, {
        fieldDefinitions: [
          ...collection.fieldDefinitions,
          textFieldDefinition({
            slug: 'subtitle',
            label: { en: 'Subtitle' },
            isRequired: false,
            defaultValue: { en: 'Default subtitle' },
          }),
        ],
      })
    );

    await navigateToEntryUpdate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      entryId: entry.id,
    });

    // The update form back-fills B's default while preserving A's stored value.
    // A is exact "Title"; B is optional, so its label carries an "- optional"
    // suffix and is matched without exactness.
    await expect(mainWindow.getByLabel('Title', { exact: true })).toHaveValue(
      'x'
    );
    await expect(mainWindow.getByLabel('Subtitle')).toHaveValue(
      'Default subtitle'
    );

    // Back-filling alone does not dirty the form (opening an Entry after a
    // schema change is not a user edit), so the update stays dirty-gated.
    const updateButton = mainWindow.getByRole('button', {
      name: 'Save',
      exact: true,
    });
    await expect(updateButton).toBeDisabled();

    // Editing the new field (B, leaving A untouched) dirties the form and
    // enables the save, so a successful save proves A was not lost.
    await mainWindow.getByLabel('Subtitle').fill('Custom subtitle');
    await expect(updateButton).toBeEnabled();
    await updateButton.click();

    // The update did not throw, shown by the toast it answers with.
    await expect(mainWindow.getByText('Entry saved')).toBeVisible();

    // A fresh read reflects both values: A preserved and B round-tripped.
    await reloadWindow(mainWindow);
    await expect(mainWindow.getByLabel('Title', { exact: true })).toHaveValue(
      'x'
    );
    await expect(mainWindow.getByLabel('Subtitle')).toHaveValue(
      'Custom subtitle'
    );
  });

  test('marks a Value another Entry already uses on the field that holds it', async ({
    mainWindow,
  }) => {
    // A unique Title field: a second Entry reusing a Value collides, and Core
    // rejects the create with a Conflict naming the field and the language
    // (see Core's fields docs). The form shows it below that field, which is
    // where ci's Messages table puts a field that is wrong.
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        textFieldDefinition({ isUnique: true }),
        textFieldDefinition({
          slug: 'note',
          label: { en: 'Note' },
          isRequired: false,
        }),
      ],
    });
    // Seed the first Entry over IPC holding the Value the form will collide
    // with. Core asks for a Value per field definition, so the optional one is
    // seeded empty.
    await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({ en: 'Taken title' }),
        note: stringValue({ en: null }),
      },
    });

    await navigateToEntryCreate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });

    // Re-entering the taken Value and submitting collides. The desktop app
    // owns only its part: putting the Conflict on its own field. Core's
    // uniqueness enforcement is Core's own test.
    await fillEntryForm(mainWindow, { Title: 'Taken title' });
    await mainWindow.getByRole('button', { name: 'Create Article' }).click();

    // The sentence stands below the Title field, that field is marked invalid,
    // and no dialog and no error screen takes over. The fixture's
    // console-clean assertion backs the no-boundary claim (a boundary would
    // log and fail the run).
    const title = mainWindow.getByLabel('Title', { exact: true });
    await expect(title).toHaveAttribute('aria-invalid', 'true');
    await expectErrorOf(mainWindow, 'Title').toBe(
      'Another Entry already uses this Value. Change it to save.'
    );
    expect(await errorOf(mainWindow, 'Note')).toBeNull();
    await expect(
      mainWindow.getByRole('dialog', { name: 'Could not save this Entry' })
    ).toBeHidden();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}/create$`)
    );
    await expect(errorScreenTitle(mainWindow)).toBeHidden();
  });

  test('sends a refusal that names no field of this form to the error screen', async ({
    electronApp,
    mainWindow,
  }) => {
    // The same `Conflict` type Core raises for a taken Value also stands for
    // refusals that name no field, and a `BadRequest` does too. One of those
    // has no field to land on, so it has to reach the root error boundary
    // rather than being swallowed by the map that places the others.
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
    });

    await navigateToEntryCreate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    await fillEntryForm(mainWindow, { Title: 'Anything' });

    await stubCoreRejectWithType(
      electronApp,
      'core:entries:create',
      'Conflict'
    );
    await mainWindow.getByRole('button', { name: 'Create Article' }).click();

    await expect(errorScreenTitle(mainWindow)).toBeVisible();
  });

  test('marks a reference whose Asset is gone on the field that holds it', async ({
    mainWindow,
  }, testInfo) => {
    // An Asset chosen in the form and deleted before the save, which is the
    // race between two windows. Core refuses the write with a BadRequest
    // naming the field and the language of each reference it could not
    // resolve.
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const asset = await createAssetViaIpc(mainWindow, {
      projectId: project.id,
      filePath: makeTempFile(testInfo, 'showroom.png', pngBytes),
      name: 'Showroom',
    });
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        textFieldDefinition(),
        assetFieldDefinition({
          slug: 'cover',
          label: { en: 'Cover' },
          isRequired: false,
          min: null,
        }),
      ],
    });

    await navigateToEntryCreate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    await fillEntryForm(mainWindow, { Title: 'Spring opening hours' });

    // Choose names the field it fills, and the Asset in the picker is named
    // after the file it was added from.
    await mainWindow.getByRole('button', { name: 'Choose Cover' }).click();
    const picker = mainWindow.getByRole('dialog');
    await expect(
      picker.getByRole('heading', { name: 'Choose Cover' })
    ).toBeVisible();
    await picker.getByRole('radio', { name: /Showroom/ }).click();
    await picker.getByRole('button', { name: 'Choose', exact: true }).click();
    await expect(picker).toBeHidden();

    // Somebody else removes the Asset while this Entry is still being written.
    await deleteAssetViaIpc(mainWindow, {
      projectId: project.id,
      id: asset.id,
      extension: asset.extension,
    });
    await mainWindow.getByRole('button', { name: 'Create Article' }).click();

    await expectErrorOf(mainWindow, 'Cover').toBe(
      'An Asset this field points at no longer exists. Choose another one.'
    );
    await expect(errorScreenTitle(mainWindow)).toBeHidden();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}/create$`)
    );
  });

  test('says that an Asset a field points at is gone and takes the reference out', async ({
    mainWindow,
  }, testInfo) => {
    // What a synchronize can leave behind: one side removed the Asset while
    // the other pointed an Entry at it. Core blocks a delete that would do
    // that, so the Asset's own files are what goes here, which is the state a
    // rebase integrates and Core then refuses to push.
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const showroom = await createAssetViaIpc(mainWindow, {
      projectId: project.id,
      filePath: makeTempFile(testInfo, 'showroom.png', pngBytes),
      name: 'Showroom',
    });
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        textFieldDefinition(),
        assetFieldDefinition({
          slug: 'cover',
          label: { en: 'Cover' },
          isRequired: false,
          min: null,
        }),
      ],
    });
    const entry = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({ en: 'Spring opening hours' }),
        cover: assetReferenceValue(showroom.id),
      },
    });
    const projectDir = join(
      testDataDirs(testInfo).dataDir,
      'projects',
      project.id
    );
    rmSync(join(projectDir, 'assets', `${showroom.id}.json`));
    rmSync(join(projectDir, 'lfs', `${showroom.id}.${showroom.extension}`));

    await navigateToEntryUpdate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      entryId: entry.id,
    });
    await expect(mainWindow.getByLabel('Title', { exact: true })).toHaveValue(
      'Spring opening hours'
    );

    // The field says what it holds rather than reading as empty, which is what
    // left this Value with nothing on screen to repair it.
    await expect(
      mainWindow.getByText('This Asset no longer exists')
    ).toBeVisible();
    await expect(mainWindow.getByText('No Asset chosen')).toBeHidden();
    // The row counts against the field's one place like any other, so Choose
    // comes back once the reference is out.
    const choose = mainWindow.getByRole('button', {
      name: 'Choose Cover',
      exact: true,
    });
    await expect(choose).toBeHidden();
    const remove = mainWindow.getByRole('button', {
      name: 'Remove the missing Asset from Cover',
      exact: true,
    });
    await remove.focus();
    await mainWindow.keyboard.press('Enter');
    await expect(mainWindow.getByText('No Asset chosen')).toBeVisible();
    await expect(choose).toBeVisible();

    // The Entry saves again, which is the repair the message after a refused
    // synchronize asks for.
    await mainWindow.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(mainWindow.getByText('Entry saved')).toBeVisible();
    const [saved] = await listEntriesViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    expect(saved?.values['cover']?.content).toEqual({ en: [] });
  });

  test('says that an Entry a field points at is gone and takes the reference out', async ({
    mainWindow,
  }, testInfo) => {
    // The same from the other side, and the same kind of state: the Entry is
    // gone while another Entry still points at it. Core blocks a delete that
    // would do that, and refuses the reference at the next save, so the row
    // has to be there to take out.
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const team = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      name: { singular: { en: 'Author' }, plural: { en: 'Team' } },
      description: { en: 'Authors created by the E2E tests' },
      slug: { singular: 'author', plural: 'team' },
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
    const entry = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({ en: 'Spring opening hours' }),
        authors: referenceValue(mara.id, team.id),
      },
    });
    rmSync(
      join(
        testDataDirs(testInfo).dataDir,
        'projects',
        project.id,
        'collections',
        team.id,
        `${mara.id}.json`
      )
    );

    await navigateToEntryUpdate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      entryId: entry.id,
    });
    await expect(mainWindow.getByLabel('Title', { exact: true })).toHaveValue(
      'Spring opening hours'
    );

    await expect(
      mainWindow.getByText('This Entry is no longer available')
    ).toBeVisible();
    await expect(mainWindow.getByText('No Entry chosen')).toBeHidden();
    // The field takes two, so the one row leaves a place and Choose stands
    // beside it, while the row itself is the one to take out.
    const choose = mainWindow.getByRole('button', {
      name: 'Choose Authors',
      exact: true,
    });
    await expect(choose).toBeVisible();

    // The dialog counts what it can hand back rather than the reference it
    // cannot show, so nothing reads as chosen in there.
    await choose.click();
    const picker = mainWindow.getByRole('dialog', { name: 'Choose Authors' });
    await expect(picker.locator('[data-slot="dialog-description"]')).toHaveText(
      'Up to 2 Entries.'
    );
    await picker.getByRole('button', { name: 'Cancel' }).click();
    await expect(picker).toBeHidden();

    const remove = mainWindow.getByRole('button', {
      name: 'Remove the missing Entry from Authors',
      exact: true,
    });
    await remove.focus();
    await mainWindow.keyboard.press('Enter');
    await expect(mainWindow.getByText('No Entry chosen')).toBeVisible();

    await mainWindow.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(mainWindow.getByText('Entry saved')).toBeVisible();
    const [saved] = await listEntriesViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    expect(saved?.values['authors']?.content).toEqual({ en: [] });
  });

  test('marks an Asset of a type a field no longer takes inside its own section', async ({
    mainWindow,
  }, testInfo) => {
    // A section's Asset field that is narrowed to images of one type after the
    // Entry was written. Core refuses the next save and names the section the
    // field sits in, so the message has to land on that field rather than on
    // the dynamic field around it.
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const asset = await createAssetViaIpc(mainWindow, {
      projectId: project.id,
      filePath: makeTempFile(testInfo, 'showroom.jpg', jpegBytes),
      name: 'Showroom',
    });
    // Both definitions are held here, so the update below keeps their ids,
    // which is what Core matches a definition by.
    const headlineDefinition = textFieldDefinition({
      slug: 'headline',
      label: { en: 'Headline' },
    });
    const coverDefinition = assetFieldDefinition({
      slug: 'cover',
      label: { en: 'Cover' },
      isRequired: false,
      min: null,
    });
    const hero = await createComponentViaIpc(mainWindow, {
      projectId: project.id,
      name: { en: 'Hero' },
      slug: 'hero',
      fieldDefinitions: [headlineDefinition, coverDefinition],
    });
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        textFieldDefinition(),
        dynamicFieldDefinition({ ofComponents: [hero.id] }),
      ],
    });
    const entry = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({ en: 'Service' }),
        sections: componentValue([
          {
            componentId: hero.id,
            values: {
              headline: stringValue({ en: 'Service you can book online' }),
              cover: assetReferenceValue(asset.id),
            },
          },
        ]),
      },
    });

    // The Component's Asset field is narrowed to PNG, which the JPEG the
    // section holds is not. Core keeps the restriction off its schemas, since
    // a reference carries no type, so nothing refuses it until the next save.
    await updateComponentViaIpc(
      mainWindow,
      componentUpdateProps(hero, project.id, {
        fieldDefinitions: [
          headlineDefinition,
          { ...coverDefinition, ofAssetMimeTypes: ['image/png'] },
        ],
      })
    );

    await navigateToEntryUpdate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      entryId: entry.id,
    });
    await expect(mainWindow.getByLabel('Title', { exact: true })).toHaveValue(
      'Service'
    );
    await fillEntryForm(mainWindow, { Title: 'Service and repairs' });
    await mainWindow.getByRole('button', { name: 'Save', exact: true }).click();

    // The section's own field carries the message, and the dynamic field it
    // sits in is not marked at all.
    await expectErrorOf(mainWindow, 'Cover').toBe(
      'This field does not take an Asset of that type. Choose another one.'
    );
    expect(await errorOf(mainWindow, 'Sections')).toBeNull();
    await expect(errorScreenTitle(mainWindow)).toBeHidden();
  });

  test('keeps the decimals of a number Value', async ({ mainWindow }) => {
    // A price of 19.99, which Core's number Value and its bounds take. Reading
    // the input with parseInt saved 19 instead, and silently, since 19 is a
    // number Core takes as well.
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        textFieldDefinition(),
        numberFieldDefinition({
          slug: 'price',
          label: { en: 'Price' },
          min: 0,
          max: 100,
        }),
      ],
    });

    await navigateToEntryCreate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    await fillEntryForm(mainWindow, {
      Title: 'Spring service',
      Price: '19.99',
    });
    await mainWindow.getByRole('button', { name: 'Create Article' }).click();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}$`)
    );

    // What was saved, read back from Core rather than off the form.
    const entries = await listEntriesViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    const price = entries[0]?.values['price'];
    expect(price?.valueType === 'number' ? price.content['en'] : null).toBe(
      19.99
    );
  });

  test('marks only the field a nested error belongs to', async ({
    mainWindow,
  }) => {
    // A required field inside a section, left empty. The message belongs to
    // that field, and the dynamic field around it must not claim it: an editor
    // would be pointed at the list of sections rather than at the field inside
    // it.
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const hero = await createComponentViaIpc(mainWindow, {
      projectId: project.id,
      name: { en: 'Hero' },
      slug: 'hero',
      fieldDefinitions: [
        textFieldDefinition({
          slug: 'headline',
          label: { en: 'Headline' },
          min: 3,
        }),
      ],
    });
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        textFieldDefinition(),
        dynamicFieldDefinition({ ofComponents: [hero.id] }),
      ],
    });
    const entry = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({ en: 'Service' }),
        sections: componentValue([
          {
            componentId: hero.id,
            values: { headline: stringValue({ en: 'Book online' }) },
          },
        ]),
      },
    });

    await navigateToEntryUpdate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      entryId: entry.id,
    });
    const headline = mainWindow.getByLabel('Headline', { exact: true });
    await expect(headline).toHaveValue('Book online');
    // Too short rather than empty, so the Value reaches the validator instead
    // of blocking Save as a Value that is missing.
    await headline.fill('Ab');
    await mainWindow.getByRole('button', { name: 'Save', exact: true }).click();

    // The inner field says what is wrong and is marked invalid, while the
    // field holding the sections says nothing and is not.
    await expect(headline).toHaveAttribute('aria-invalid', 'true');
    await expectErrorOf(mainWindow, 'Headline').toBe(
      'Use at least 3 characters.'
    );
    expect(await errorOf(mainWindow, 'Sections')).toBeNull();
    await expect(
      mainWindow.getByRole('button', { name: 'Add section' })
    ).toHaveAttribute('aria-invalid', 'false');
    // The form's own backstop stays quiet, since the field shows the message.
    await expect(
      mainWindow.getByText("This form can't be saved", { exact: false })
    ).toBeHidden();
  });

  test('routes an unexpected create failure to the root error boundary', async ({
    mainWindow,
    electronApp,
  }) => {
    // The create answers only the refusals that belong on a field in place;
    // every other failure must reach the root error boundary. This guards the useAppMutation
    // predicate against a regression back to a blanket throwOnError: false, which
    // would swallow an unexpected failure into the in-place dialog and drop it
    // from the logs entirely (see error-handling.md and the projects delete
    // spec for the full rationale).
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
    });

    await navigateToEntryCreate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });

    // Fill the required Title first, so the dirty-gated Create button enables.
    await fillEntryForm(mainWindow, { Title: 'Anything' });

    // Make the create reject with a non-Conflict error (a plain Error carries no
    // CoreError type), which the form does not handle in place.
    await stubCoreReject(electronApp, 'core:entries:create');
    await mainWindow.getByRole('button', { name: 'Create Article' }).click();

    // The failure propagates: the root error boundary replaces the view.
    await expect(errorScreenTitle(mainWindow)).toBeVisible();
  });

  test('lists every Entry of the Collection and narrows them with the filter', async ({
    mainWindow,
  }) => {
    // Eleven Entries, which is more than the list the table used to page at,
    // since ci's list of 296 px scrolls rather than paging. Titles are
    // zero-padded so each one is found exactly.
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
    });
    for (let i = 1; i <= 11; i++) {
      await createEntryViaIpc(mainWindow, {
        projectId: project.id,
        collectionId: collection.id,
        values: {
          title: stringValue({ en: `Entry ${String(i).padStart(2, '0')}` }),
        },
      });
    }

    await navigateToCollection(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });

    // The route reads the whole Collection, and every Entry has a row, so
    // nothing is paged out of reach.
    const rows = mainWindow.locator('[data-slot="entry-row"]');
    await expect(rows).toHaveCount(11);
    await expect(entryRow(mainWindow, 'Entry 11')).toBeVisible();
    await expect(
      mainWindow.getByRole('heading', { name: 'Articles 11' })
    ).toBeVisible();

    // The filter narrows the rows by the title each Entry is named by.
    const filter = mainWindow.getByRole('textbox', {
      name: 'Filter Articles',
    });
    await filter.fill('Entry 11');
    await expect(rows).toHaveCount(1);
    await expect(entryRow(mainWindow, 'Entry 11')).toBeVisible();

    // A substring matches every title that holds it, which 'Entry 10' and
    // 'Entry 11' both do.
    await filter.fill('Entry 1');
    await expect(rows).toHaveCount(2);

    // A filter without matches says so in plain text, since the Collection
    // itself is not empty.
    await filter.fill('zzzzz');
    await expect(rows).toHaveCount(0);
    await expect(mainWindow.getByText('No results.')).toBeVisible();

    // Clearing it brings every row back.
    await filter.fill('');
    await expect(rows).toHaveCount(11);
  });

  test('chooses one Asset from the keyboard and names every button after its field', async ({
    mainWindow,
  }, testInfo) => {
    // A required Asset field that takes one Asset, which is the shape ci draws
    // with Replace on its row.
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    // Core keeps an Asset's name as a slug, so the names the field and the
    // picker show are read back from what it wrote.
    const showroom = await createAssetViaIpc(mainWindow, {
      projectId: project.id,
      filePath: makeTempFile(testInfo, 'showroom.png', pngBytes),
      name: 'Showroom',
    });
    const serviceTeam = await createAssetViaIpc(mainWindow, {
      projectId: project.id,
      filePath: makeTempFile(testInfo, 'service-team.jpg', jpegBytes),
      name: 'Service team',
    });
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        textFieldDefinition(),
        assetFieldDefinition({ slug: 'cover', label: { en: 'Cover' } }),
      ],
    });

    await navigateToEntryCreate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    await fillEntryForm(mainWindow, { Title: 'Spring opening hours' });

    // Nothing chosen yet, so the field says so and offers Choose, whose name
    // carries its field's label and the word the role of a button cannot.
    await expect(mainWindow.getByText('No Asset chosen')).toBeVisible();
    const choose = mainWindow.getByRole('button', {
      name: 'Choose Cover, Required',
      exact: true,
    });
    await choose.focus();
    await mainWindow.keyboard.press('Enter');

    // One Asset, so each card carries a radio button, and the choice reaches
    // the field only once Choose is pressed.
    const picker = mainWindow.getByRole('dialog', { name: 'Choose Cover' });
    await expect(picker).toBeVisible();
    // shadcn's dialog and radio group on Base UI, not markup of our own.
    await expect(picker).toHaveAttribute('data-slot', 'dialog-content');
    await expect(
      picker.getByRole('radiogroup', { name: 'Choose Cover' })
    ).toHaveAttribute('data-slot', 'radio-group');
    // Named by the Asset's file and what it is, with its preview out of the
    // way. The card is the Assets grid's own, so it names the file the Asset
    // is stored as.
    const radio = picker.getByRole('radio', {
      name: `${showroom.name}.${showroom.extension} PNG, 70 Bytes`,
      exact: true,
    });
    await expect(radio).toHaveAttribute('data-slot', 'radio-group-item');
    await radio.focus();
    await mainWindow.keyboard.press('Space');
    await expect(radio).toHaveAttribute('aria-checked', 'true');
    const confirm = picker.getByRole('button', { name: 'Choose', exact: true });
    await confirm.focus();
    await mainWindow.keyboard.press('Enter');
    await expect(picker).toBeHidden();

    // The row ci draws: the Asset's name, its type and its size, with Replace
    // and Remove named after the field.
    await expect(
      mainWindow.getByText(showroom.name, { exact: true })
    ).toBeVisible();
    await expect(mainWindow.getByText('PNG, 70 Bytes')).toBeVisible();
    await expect(
      mainWindow.getByRole('button', {
        name: 'Replace Cover, Required',
        exact: true,
      })
    ).toBeVisible();
    const chosenRow = mainWindow
      .getByRole('button', {
        name: `Remove ${showroom.name} from Cover`,
        exact: true,
      })
      .locator('..');
    await expect(chosenRow).toBeVisible();
    // The preview ci draws first in the row, which is the Asset's own file
    // rather than a stand-in for it.
    await expect(chosenRow.locator('img')).toHaveAttribute(
      'src',
      new RegExp(showroom.id)
    );
    // The field holds one Asset and takes one, so Choose is gone.
    await expect(choose).toBeHidden();

    // Replace opens the picker on the Asset it would replace, and swaps it.
    const replace = mainWindow.getByRole('button', {
      name: 'Replace Cover, Required',
      exact: true,
    });
    await replace.focus();
    await mainWindow.keyboard.press('Enter');
    const replacePicker = mainWindow.getByRole('dialog', {
      name: 'Replace Cover',
    });
    await expect(
      replacePicker.getByText(`The one you choose replaces ${showroom.name}.`)
    ).toBeVisible();
    await expect(
      replacePicker.getByRole('radio', { name: showroom.name })
    ).toHaveAttribute('aria-checked', 'true');
    const other = replacePicker.getByRole('radio', {
      name: serviceTeam.name,
    });
    await other.focus();
    await mainWindow.keyboard.press('Space');
    await replacePicker
      .getByRole('button', { name: 'Choose', exact: true })
      .click();
    await expect(replacePicker).toBeHidden();
    await expect(
      mainWindow.getByRole('button', {
        name: `Remove ${serviceTeam.name} from Cover`,
        exact: true,
      })
    ).toBeVisible();

    // What the field holds is what Core stores: one reference to the Asset
    // that was chosen last.
    await mainWindow.getByRole('button', { name: 'Create Article' }).click();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}$`)
    );
    const [entry] = await listEntriesViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    expect(entry?.values['cover']?.content).toEqual({
      en: [{ id: expect.any(String), objectType: 'asset' }],
    });
  });

  test('chooses several Assets from the keyboard and holds the field at its maximum', async ({
    mainWindow,
  }, testInfo) => {
    // An Asset field that takes up to two images out of three, which is the
    // shape ci draws with a checkbox per card.
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const showroom = await createAssetViaIpc(mainWindow, {
      projectId: project.id,
      filePath: makeTempFile(testInfo, 'showroom.png', pngBytes),
      name: 'Showroom',
    });
    const serviceTeam = await createAssetViaIpc(mainWindow, {
      projectId: project.id,
      filePath: makeTempFile(testInfo, 'service-team.png', pngBytes),
      name: 'Service team',
    });
    const charging = await createAssetViaIpc(mainWindow, {
      projectId: project.id,
      filePath: makeTempFile(testInfo, 'charging-station.png', pngBytes),
      name: 'Charging station',
    });
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        textFieldDefinition(),
        assetFieldDefinition({
          slug: 'gallery',
          label: { en: 'Gallery' },
          isRequired: false,
          min: null,
          max: 2,
          ofAssetMimeTypes: ['image/png'],
        }),
      ],
    });

    await navigateToEntryCreate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    await fillEntryForm(mainWindow, { Title: 'Spring opening hours' });

    const choose = mainWindow.getByRole('button', {
      name: 'Choose Gallery',
      exact: true,
    });
    await choose.focus();
    await mainWindow.keyboard.press('Enter');

    // The dialog says which Assets the field takes in a word rather than in
    // MIME types, and how many of them, which is what explains a card that
    // cannot be ticked further down.
    const picker = mainWindow.getByRole('dialog', { name: 'Choose Gallery' });
    const says = picker.locator('[data-slot="dialog-description"]');
    await expect(says).toHaveText('Images only. Up to 2 Assets.');

    // Several Assets, so each card carries a checkbox rather than a radio
    // button, and the count follows what is ticked.
    const first = picker.getByRole('checkbox', {
      name: `${showroom.name}.${showroom.extension} PNG, 70 Bytes`,
      exact: true,
    });
    const second = picker.getByRole('checkbox', {
      name: `${serviceTeam.name}.${serviceTeam.extension} PNG, 70 Bytes`,
      exact: true,
    });
    const third = picker.getByRole('checkbox', {
      name: `${charging.name}.${charging.extension} PNG, 70 Bytes`,
      exact: true,
    });
    // shadcn's checkbox on Base UI, not markup of our own.
    await expect(first).toHaveAttribute('data-slot', 'checkbox');
    await first.focus();
    await mainWindow.keyboard.press('Space');
    await expect(says).toHaveText('Images only. Up to 2 Assets. 1 chosen.');
    await second.focus();
    await mainWindow.keyboard.press('Space');
    await expect(says).toHaveText('Images only. Up to 2 Assets. 2 chosen.');

    // The maximum holds in the picker: the third Asset cannot be ticked while
    // two are, so the field can never come back holding more than it takes.
    await expect(third).toBeDisabled();
    await third.focus();
    await mainWindow.keyboard.press('Space');
    await expect(third).toHaveAttribute('aria-checked', 'false');

    const confirm = picker.getByRole('button', { name: 'Choose', exact: true });
    await confirm.focus();
    await mainWindow.keyboard.press('Enter');
    await expect(picker).toBeHidden();

    // A row per chosen Asset, and ci names Replace and Remove after the Asset
    // where the field holds several, so no two rows of one field read alike.
    await expect(
      mainWindow.getByRole('button', {
        name: `Replace ${showroom.name} in Gallery`,
        exact: true,
      })
    ).toBeVisible();
    await expect(
      mainWindow.getByRole('button', {
        name: `Remove ${serviceTeam.name} from Gallery`,
        exact: true,
      })
    ).toBeVisible();
    // The field holds as many as it takes, so Choose is gone.
    await expect(choose).toBeHidden();

    // Replacing one Asset with one the field already holds leaves one row
    // rather than two of the same, and Choose comes back with the free place.
    await mainWindow
      .getByRole('button', { name: `Replace ${showroom.name} in Gallery` })
      .click();
    // The dialog is named after the field and its one line names the Asset
    // the choice replaces, which is how ci draws it.
    const replacePicker = mainWindow.getByRole('dialog', {
      name: 'Replace Gallery',
    });
    await expect(
      replacePicker.locator('[data-slot="dialog-description"]')
    ).toHaveText(`Images only. The one you choose replaces ${showroom.name}.`);
    await replacePicker
      .getByRole('radio', {
        name: `${serviceTeam.name}.${serviceTeam.extension} PNG, 70 Bytes`,
      })
      .click();
    await replacePicker
      .getByRole('button', { name: 'Choose', exact: true })
      .click();
    await expect(replacePicker).toBeHidden();
    await expect(
      mainWindow.getByRole('button', {
        name: `Remove ${serviceTeam.name} from Gallery`,
        exact: true,
      })
    ).toBeVisible();
    await expect(
      mainWindow.getByRole('button', {
        name: `Remove ${showroom.name} from Gallery`,
      })
    ).toBeHidden();
    await expect(choose).toBeVisible();

    // The picker opens on what the field holds, counted against the maximum,
    // so the free place is the only one left to fill.
    await choose.click();
    await expect(says).toHaveText('Images only. Up to 2 Assets. 1 chosen.');
    await picker
      .getByRole('checkbox', {
        name: `${charging.name}.${charging.extension} PNG, 70 Bytes`,
      })
      .click();
    await picker.getByRole('button', { name: 'Choose', exact: true }).click();
    await expect(picker).toBeHidden();
    // Two rows again, which is what the field takes, so Choose is gone.
    await expect(choose).toBeHidden();

    // What the field holds is what Core stores: a reference per row. Which
    // order they come back in is the order the picker listed them, which is
    // Core's own and not this field's, so the rows above are what pins how
    // many there are.
    await mainWindow.getByRole('button', { name: 'Create Article' }).click();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}$`)
    );
    const [entryWithTwo] = await listEntriesViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    expect(entryWithTwo?.values['gallery']?.content).toEqual({
      en: expect.arrayContaining([
        { id: charging.id, objectType: 'asset' },
        { id: serviceTeam.id, objectType: 'asset' },
      ]),
    });
  });

  test('chooses several Entries from the keyboard and holds the field at its maximum', async ({
    mainWindow,
  }) => {
    // An Entry field that takes up to two Entries out of three, which is the
    // shape ci draws with a checkbox per row.
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const team = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      name: { singular: { en: 'Author' }, plural: { en: 'Team' } },
      description: { en: 'Authors created by the E2E tests' },
      slug: { singular: 'author', plural: 'team' },
    });
    for (const name of ['Mara Klein', 'Jonas Brandt', 'Lena Vogt']) {
      await createEntryViaIpc(mainWindow, {
        projectId: project.id,
        collectionId: team.id,
        values: { title: stringValue({ en: name }) },
      });
    }
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        textFieldDefinition(),
        referenceFieldDefinition({
          slug: 'authors',
          label: { en: 'Authors' },
          ofCollections: [team.id],
          isRequired: true,
          max: 2,
        }),
      ],
    });

    await navigateToEntryCreate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    await fillEntryForm(mainWindow, { Title: 'Spring opening hours' });

    await expect(mainWindow.getByText('No Entry chosen')).toBeVisible();
    // The field is required and a button's role takes no `aria-required`, so
    // Choose says the word itself.
    const choose = mainWindow.getByRole('button', {
      name: 'Choose Authors, Required',
      exact: true,
    });
    await choose.focus();
    await mainWindow.keyboard.press('Enter');

    // Several Entries, so each row carries a checkbox, and its filter is named
    // after the one Collection the field allows. How many it takes stands
    // below the title, and the count follows what is ticked.
    const picker = mainWindow.getByRole('dialog', { name: 'Choose Authors' });
    await expect(
      picker.getByRole('textbox', { name: 'Filter Team' })
    ).toBeVisible();
    const says = picker.locator('[data-slot="dialog-description"]');
    await expect(says).toHaveText('Up to 2 Entries.');
    const mara = picker.getByRole('checkbox', { name: 'Mara Klein' });
    const jonas = picker.getByRole('checkbox', { name: 'Jonas Brandt' });
    const lena = picker.getByRole('checkbox', { name: 'Lena Vogt' });
    // shadcn's checkbox on Base UI, not markup of our own.
    await expect(mara).toHaveAttribute('data-slot', 'checkbox');
    await mara.focus();
    await mainWindow.keyboard.press('Space');
    await expect(says).toHaveText('Up to 2 Entries. 1 chosen.');
    await jonas.focus();
    await mainWindow.keyboard.press('Space');
    await expect(mara).toHaveAttribute('aria-checked', 'true');
    await expect(jonas).toHaveAttribute('aria-checked', 'true');
    await expect(says).toHaveText('Up to 2 Entries. 2 chosen.');

    // The maximum holds in the picker: the third Entry cannot be ticked while
    // two are, so the field can never come back holding more than it takes.
    await expect(lena).toBeDisabled();
    await lena.focus();
    await mainWindow.keyboard.press('Space');
    await expect(lena).toHaveAttribute('aria-checked', 'false');

    await picker.getByRole('button', { name: 'Choose', exact: true }).click();
    await expect(picker).toBeHidden();

    // A row per chosen Entry, each with its Collection's name and a Remove
    // named after the Entry and the field, and Choose is gone at the maximum.
    await expect(
      mainWindow.getByRole('button', {
        name: 'Remove Mara Klein from Authors',
        exact: true,
      })
    ).toBeVisible();
    await expect(
      mainWindow.getByRole('button', {
        name: 'Remove Jonas Brandt from Authors',
        exact: true,
      })
    ).toBeVisible();
    // Each row names the Collection its Entry belongs to, by that Collection's
    // own plural, which is how every list of the app names a Collection and
    // which is not the field's label beside it. Scoped to the panel, because
    // the sidebar lists the same Collection.
    await expect(
      mainPanel(mainWindow).getByText('Team', { exact: true })
    ).toHaveCount(2);
    await expect(choose).toBeHidden();

    // Removing one brings Choose back, since the field allows another again.
    await mainWindow
      .getByRole('button', { name: 'Remove Jonas Brandt from Authors' })
      .click();
    await expect(choose).toBeVisible();

    // Core wants a Collection beside each Entry reference, so a save that goes
    // through is what proves the picker built them.
    await mainWindow.getByRole('button', { name: 'Create Article' }).click();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}$`)
    );
    const [entry] = await listEntriesViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    expect(entry?.values['authors']?.content).toEqual({
      en: [
        {
          id: expect.any(String),
          objectType: 'entry',
          collectionId: team.id,
        },
      ],
    });
  });

  test('chooses one Entry from the keyboard and names it after its Collection', async ({
    mainWindow,
  }) => {
    // An Entry field that takes one Entry out of two, which is the shape ci
    // draws with a radio button per row.
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const team = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      name: { singular: { en: 'Author' }, plural: { en: 'Team' } },
      description: { en: 'Authors created by the E2E tests' },
      slug: { singular: 'author', plural: 'team' },
    });
    for (const name of ['Mara Klein', 'Jonas Brandt']) {
      await createEntryViaIpc(mainWindow, {
        projectId: project.id,
        collectionId: team.id,
        values: { title: stringValue({ en: name }) },
      });
    }
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        textFieldDefinition(),
        referenceFieldDefinition({
          slug: 'lead',
          label: { en: 'Lead author' },
          ofCollections: [team.id],
          max: 1,
        }),
      ],
    });

    await navigateToEntryCreate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    await fillEntryForm(mainWindow, { Title: 'Spring opening hours' });

    await expect(mainWindow.getByText('No Entry chosen')).toBeVisible();
    const choose = mainWindow.getByRole('button', {
      name: 'Choose Lead author',
      exact: true,
    });
    await choose.focus();
    await mainWindow.keyboard.press('Enter');

    // One Entry, so the rows carry radio buttons in one group named after the
    // field, and the dialog says nothing about a maximum, since the group
    // already says only one of them holds.
    const picker = mainWindow.getByRole('dialog', {
      name: 'Choose Lead author',
    });
    await expect(picker.locator('[data-slot="dialog-description"]')).toHaveText(
      'The Entries this field allows.'
    );
    await expect(
      picker.getByRole('radiogroup', { name: 'Choose Lead author' })
    ).toHaveAttribute('data-slot', 'radio-group');
    const mara = picker.getByRole('radio', { name: 'Mara Klein' });
    const jonas = picker.getByRole('radio', { name: 'Jonas Brandt' });
    // shadcn's radio group on Base UI, not markup of our own.
    await expect(mara).toHaveAttribute('data-slot', 'radio-group-item');
    await mara.focus();
    await mainWindow.keyboard.press('Space');
    await expect(mara).toHaveAttribute('aria-checked', 'true');
    await expect(jonas).toHaveAttribute('aria-checked', 'false');
    const confirm = picker.getByRole('button', { name: 'Choose', exact: true });
    await confirm.focus();
    await mainWindow.keyboard.press('Enter');
    await expect(picker).toBeHidden();

    // The row ci draws: the Entry's title, the Collection it belongs to by
    // that Collection's own plural, and Remove named after both. Scoped to the
    // panel, because the sidebar lists the same Collection.
    await expect(
      mainWindow.getByText('Mara Klein', { exact: true })
    ).toBeVisible();
    await expect(
      mainPanel(mainWindow).getByText('Team', { exact: true })
    ).toHaveCount(1);
    await expect(
      mainWindow.getByRole('button', {
        name: 'Remove Mara Klein from Lead author',
        exact: true,
      })
    ).toBeVisible();
    // The field holds one Entry and takes one, so Choose is gone.
    await expect(choose).toBeHidden();

    // Core wants the Collection beside the reference, so a save that goes
    // through is what proves the dialog's one choice built it.
    await mainWindow.getByRole('button', { name: 'Create Article' }).click();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}$`)
    );
    const [saved] = await listEntriesViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    expect(saved?.values['lead']?.content).toEqual({
      en: [
        {
          id: expect.any(String),
          objectType: 'entry',
          collectionId: team.id,
        },
      ],
    });
  });

  test('shows a select field as radio buttons led by None, and saves the option it stored before', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [textFieldDefinition(), selectFieldDefinition()],
    });

    await navigateToEntryCreate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    await fillEntryForm(mainWindow, { Title: 'Spring opening hours' });

    // The options stand on screen as radio buttons rather than behind a menu,
    // in one group named after the field, and None leads them because the
    // Value of an optional field may stay empty.
    const group = mainWindow.getByRole('radiogroup', { name: 'Style' });
    await expect(group).toBeVisible();
    // shadcn's radio group on Base UI, not markup of our own.
    await expect(group).toHaveAttribute('data-slot', 'radio-group');
    await expect(group.getByRole('radio').first()).toHaveAttribute(
      'data-slot',
      'radio-group-item'
    );
    await expect(group.getByRole('radio')).toHaveCount(3);
    // Each radio button is named by the label beside it, and None leads them.
    await expect(group.locator('label[data-slot="label"]')).toHaveText([
      'None',
      'Primary',
      'Outline',
    ]);
    await expect(group.getByRole('radio', { name: 'None' })).toHaveAttribute(
      'aria-checked',
      'true'
    );

    const primary = group.getByRole('radio', { name: 'Primary' });
    await primary.focus();
    await mainWindow.keyboard.press('Space');
    await expect(primary).toHaveAttribute('aria-checked', 'true');

    await mainWindow.getByRole('button', { name: 'Create Article' }).click();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}$`)
    );
    // The option's own value, which is what the menu stored before it became a
    // list of radio buttons.
    const [entry] = await listEntriesViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    expect(entry?.values['style']?.content).toEqual({ en: 'primary' });
  });

  test('shows a select field with more options than fit as a dropdown with a filter', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    // Seven options still read as a list, so eight is the first that does not.
    const many = Array.from({ length: 8 }, (_, index) => ({
      value: `option-${String(index + 1)}`,
      label: { en: `Option ${String(index + 1)}` },
    }));
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        textFieldDefinition(),
        selectFieldDefinition({ isRequired: true, options: many }),
      ],
    });

    await navigateToEntryCreate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    await fillEntryForm(mainWindow, { Title: 'Spring opening hours' });

    // No list of radio buttons at this length, but the one control whose role
    // carries both the field's name and that it has to be filled.
    await expect(
      mainWindow.getByRole('radiogroup', { name: 'Style' })
    ).toBeHidden();
    const trigger = mainWindow.getByRole('combobox', { name: 'Style' });
    // shadcn's combobox on Base UI, not markup of our own.
    await expect(trigger).toHaveAttribute('data-slot', 'combobox-trigger');
    await expect(trigger).toHaveAttribute('aria-required', 'true');
    await trigger.focus();
    await mainWindow.keyboard.press('Enter');

    // The filter inside the popup narrows the options, and a required field
    // offers no None at all.
    const filter = mainWindow.getByRole('combobox', { name: 'Filter options' });
    await expect(filter).toBeVisible();
    await expect(mainWindow.getByRole('option', { name: 'None' })).toBeHidden();
    await filter.fill('Option 7');
    await expect(mainWindow.getByRole('option')).toHaveCount(1);
    await mainWindow.getByRole('option', { name: 'Option 7' }).click();

    await mainWindow.getByRole('button', { name: 'Create Article' }).click();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}$`)
    );
    const [entry] = await listEntriesViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    expect(entry?.values['style']?.content).toEqual({ en: 'option-7' });
  });

  test("keeps a picker's body scrolling and its buttons in view at the smallest window", async ({
    electronApp,
    mainWindow,
  }, testInfo) => {
    // Enough Assets that the grid is taller than the window, which is what a
    // dialog with no scrolling body would push its buttons out of.
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    for (let index = 1; index <= 12; index++) {
      await createAssetViaIpc(mainWindow, {
        projectId: project.id,
        filePath: makeTempFile(
          testInfo,
          `asset-${String(index)}.png`,
          pngBytes
        ),
        name: `Asset ${String(index)}`,
      });
    }
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        textFieldDefinition(),
        assetFieldDefinition({
          slug: 'cover',
          label: { en: 'Cover' },
          isRequired: false,
          min: null,
          max: null,
        }),
      ],
    });

    await resizeWindow(electronApp, mainWindow, MINIMUM_WINDOW_SIZE);
    await navigateToEntryCreate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    await mainWindow.getByRole('button', { name: 'Choose Cover' }).click();
    const picker = mainWindow.getByRole('dialog', { name: 'Choose Cover' });
    await expect(picker).toBeVisible();

    // The body is what scrolls, so the dialog itself fits the window and both
    // buttons stay inside it.
    const measured = await mainWindow.evaluate(() => {
      const dialog = document.querySelector('[data-slot="dialog-content"]');
      // The body is a scroll area, so what scrolls is its viewport rather
      // than the element the dialog lays out.
      const body = document.querySelector(
        '[data-slot="dialog-body"] [data-slot="scroll-area-viewport"]'
      );
      const footer = document.querySelector('[data-slot="dialog-footer"]');
      if (dialog === null || body === null || footer === null) {
        throw new Error('The picker draws no dialog with a body and a footer');
      }
      return {
        viewport: window.innerHeight,
        dialogBottom: dialog.getBoundingClientRect().bottom,
        dialogTop: dialog.getBoundingClientRect().y,
        footerBottom: footer.getBoundingClientRect().bottom,
        bodyScrolls: body.scrollHeight > body.clientHeight,
      };
    });
    expect(measured.bodyScrolls).toBe(true);
    expect(measured.dialogTop).toBeGreaterThanOrEqual(0);
    expect(measured.dialogBottom).toBeLessThanOrEqual(measured.viewport);
    expect(measured.footerBottom).toBeLessThanOrEqual(measured.viewport);
    await expect(
      picker.getByRole('button', { name: 'Choose', exact: true })
    ).toBeInViewport();
    await expect(
      picker.getByRole('button', { name: 'Cancel' })
    ).toBeInViewport();
    expect(await windowSize(electronApp)).toEqual(MINIMUM_WINDOW_SIZE);
  });
});

/**
 * The Entry as ci draws it: its Collection's Entries beside the editor and the
 * Entry's own History, one switch above the fields for the whole Entry, and
 * what each of the three panes says about a Value that is missing.
 */
test.describe('An Entry in three panes', () => {
  /** A bilingual Project with one Collection whose only field is a Title. */
  async function bilingualEntry(page: Page): Promise<{
    projectId: string;
    collectionId: string;
    entryId: string;
  }> {
    await setUserViaIpc(page);
    const project = await createProjectViaIpc(page, {
      settings: { language: { default: 'en', supported: ['en', 'de'] } },
    });
    const collection = await createBilingualCollectionViaIpc(page, project.id);
    const entry = await createEntryViaIpc(page, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({ en: 'Spring opening hours', de: 'Frühling' }),
      },
    });

    return {
      projectId: project.id,
      collectionId: collection.id,
      entryId: entry.id,
    };
  }

  test('stands between its Collection and its History, which closes and opens again', async ({
    electronApp,
    mainWindow,
  }) => {
    const ids = await bilingualEntry(mainWindow);
    await navigateToEntryUpdate(mainWindow, ids);
    await resizeWindow(electronApp, mainWindow, MINIMUM_WINDOW_SIZE);
    await waitForLayout(mainWindow);

    // Three panes: the list of the Collection's Entries, the editor, and the
    // History of this Entry.
    await expect(entryRow(mainWindow, 'Spring opening hours')).toBeVisible();
    await expect(mainWindow.getByLabel('Title', { exact: true })).toHaveValue(
      'Spring opening hours'
    );
    // The panes of the screen sit inside the one pane the Project's layout
    // draws, so the innermost match is the pane meant here.
    const history = mainWindow
      .locator('[data-slot="pane"]', {
        has: mainWindow.getByRole('button', { name: 'Close the History' }),
      })
      .last();
    await expect(history).toBeVisible();

    // The editor takes the History's room once it is closed, and the button in
    // its head opens it again.
    const editorWidth = async (): Promise<number> => {
      const box = await mainWindow
        .locator('[data-slot="pane"]', {
          has: mainWindow.getByLabel('Title', { exact: true }),
        })
        .last()
        .boundingBox();
      return box?.width ?? 0;
    };
    const withHistory = await editorWidth();
    const open = mainWindow.getByRole('button', {
      name: 'Show the History of this Entry',
    });
    await expect(open).toBeHidden();

    await mainWindow.getByRole('button', { name: 'Close the History' }).click();
    await expect(history).toBeHidden();
    await expect(open).toBeVisible();
    await waitForLayout(mainWindow);
    expect(await editorWidth()).toBeGreaterThan(withHistory);

    await open.click();
    await expect(history).toBeVisible();
    await expect(open).toBeHidden();

    // Nothing of the three panes is cut off at the smallest window the app
    // supports, in either mode: every pane stands inside the panel and each
    // one has room.
    for (const theme of ['light', 'dark'] as const) {
      await setTheme(mainWindow, theme);
      await resizeWindow(electronApp, mainWindow, MINIMUM_WINDOW_SIZE);
      await waitForLayout(mainWindow);
      await expect(entryRow(mainWindow, 'Spring opening hours')).toBeVisible();

      const measured = await panesOfThePanel(mainWindow);
      for (const pane of measured.panes) {
        // Every pane has room of its own and none of them reaches past the
        // panel it sits in, which is what a collision or a clip would show as.
        expect(pane.width, theme).toBeGreaterThan(0);
        expect(pane.left, theme).toBeGreaterThanOrEqual(measured.panel.left);
        expect(pane.right, theme).toBeLessThanOrEqual(measured.panel.right);
      }
      // And nothing inside them is laid out wider than the box it is drawn
      // in, which is what a clip of a pane's own content shows as.
      expect(measured.overflowing, theme).toEqual([]);
    }
  });

  test('names the Release each change of the Entry first went out in', async ({
    mainWindow,
  }) => {
    const ids = await bilingualEntry(mainWindow);
    // One Release, so the change that created the Entry is published and the
    // change after it is not.
    await createReleaseViaIpc(mainWindow, { projectId: ids.projectId });
    await updateEntryViaIpc(mainWindow, {
      projectId: ids.projectId,
      collectionId: ids.collectionId,
      id: ids.entryId,
      values: {
        title: stringValue({ en: 'Spring opening hours', de: 'Frühjahr' }),
      },
    });

    await navigateToEntryUpdate(mainWindow, ids);

    // Every change of this Entry has a row of its own, newest first, and the
    // Release stands above the changes it included.
    const changes = mainWindow.locator('[data-slot="entry-change"]');
    await expect(changes).toHaveCount(3);
    await expect(changes.nth(0)).toContainText('You changed an Entry');
    await expect(changes.nth(1)).toContainText('In Release 0.1.0');
    await expect(changes.nth(2)).toContainText('You added an Entry');

    // The Release's row says when it went out and who published it, which the
    // Project's Releases hold rather than the change itself.
    await expect(changes.nth(1)).toContainText('by Test User');
  });

  test('marks an Entry that misses a required Value in its row', async ({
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
      values: { title: stringValue({ en: 'Only English' }) },
    });
    // Core refuses an Entry until every language of the Project holds each
    // required Value, so an Entry that misses one is an Entry whose Project
    // gained a language after it was written, which is the case the badge
    // exists for.
    await addProjectLanguageViaIpc(mainWindow, project, 'de');

    await navigateToCollection(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });

    // One badge rather than a badge per language, and what is missing is said
    // in words rather than by its color.
    const row = entryRow(mainWindow, 'Only English');
    await expect(row.getByText('Missing')).toBeVisible();
    await expect(row).toContainText('German is missing 1 Value');

    // An Entry that holds every Value carries no badge.
    await updateEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      id: entry.id,
      values: { title: stringValue({ en: 'Only English', de: 'Nur Deutsch' }) },
    });
    await reloadWindow(mainWindow);
    await expect(
      entryRow(mainWindow, 'Only English').getByText('Missing')
    ).toBeHidden();
  });

  test('offers every language of the Project as one dropdown where a row of them would not fit', async ({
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
      values: { title: stringValue({ en: 'Only English' }) },
    });
    // Every language Core supports, which is what the switch has to answer for
    // at the smallest window the app supports. They are added after the Entry
    // was written, since Core refuses one that misses a required Value, and in
    // one update, since Core commits the Project file once per update and this
    // setup would otherwise cost the test most of its budget.
    await addProjectLanguagesViaIpc(
      mainWindow,
      project,
      supportedLanguageSchema.options.filter(
        (language) => !project.settings.language.supported.includes(language)
      )
    );

    await resizeWindow(electronApp, mainWindow, MINIMUM_WINDOW_SIZE);
    await navigateToEntryUpdate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      entryId: entry.id,
    });
    await waitForLayout(mainWindow);

    // The languages do not fit side by side, so the switch is one dropdown
    // that keeps each language's mark.
    const switcher = languageSwitch(mainWindow);
    const picker = switcher.getByRole('combobox');
    await expect(picker).toBeVisible();
    await expect(switcher.getByRole('button', { name: /^EN/ })).toHaveCount(0);

    // The dropdown is as wide as the editor leaves it, and the three panes
    // stand as they do with two languages, in either mode.
    for (const theme of ['light', 'dark'] as const) {
      await setTheme(mainWindow, theme);
      await resizeWindow(electronApp, mainWindow, MINIMUM_WINDOW_SIZE);
      await waitForLayout(mainWindow);
      await expect(picker).toBeVisible();

      const measured = await panesOfThePanel(mainWindow);
      for (const pane of measured.panes) {
        expect(pane.width, theme).toBeGreaterThan(0);
        expect(pane.left, theme).toBeGreaterThanOrEqual(measured.panel.left);
        expect(pane.right, theme).toBeLessThanOrEqual(measured.panel.right);
      }
      expect(measured.overflowing, theme).toEqual([]);
    }

    // Each language keeps its mark on its own option, and the language that
    // holds every Value carries none. What is missing is in each option's
    // name, said once rather than beside the name it already shows.
    await picker.click();
    const german = mainWindow.getByRole('option', { name: /^German/ });
    await expect(german).toHaveAccessibleName('German, missing 1 Value');
    await expect(german.locator('svg.text-warning')).toHaveCount(1);
    const english = mainWindow.getByRole('option', { name: 'English' });
    await expect(english).toHaveAccessibleName('English');
    await expect(english.locator('svg.text-warning')).toHaveCount(0);

    // And the closed trigger carries the mark of the language it shows, so
    // what is missing is visible without opening it.
    await german.click();
    await expect(mainWindow.getByText('Missing in German')).toBeVisible();
    await expect(
      mainWindow.getByText('In English: Only English')
    ).toBeVisible();
    await expect(picker.locator('svg.text-warning')).toHaveCount(1);
  });

  test('keeps the focus in the list of sections after one is removed', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const hero = await createComponentViaIpc(mainWindow, {
      projectId: project.id,
      name: { en: 'Hero' },
      slug: 'hero',
      fieldDefinitions: [
        textFieldDefinition({ slug: 'headline', label: { en: 'Headline' } }),
      ],
    });
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        textFieldDefinition(),
        dynamicFieldDefinition({ ofComponents: [hero.id] }),
      ],
    });
    const entry = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({ en: 'Service' }),
        sections: componentValue([
          {
            componentId: hero.id,
            values: { headline: stringValue({ en: 'First' }) },
          },
          {
            componentId: hero.id,
            values: { headline: stringValue({ en: 'Second' }) },
          },
          {
            componentId: hero.id,
            values: { headline: stringValue({ en: 'Third' }) },
          },
          {
            componentId: hero.id,
            values: { headline: stringValue({ en: 'Fourth' }) },
          },
        ]),
      },
    });

    await navigateToEntryUpdate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      entryId: entry.id,
    });

    // Each section is a group of its own, headed by its Component and its
    // place in the list.
    const sections = mainWindow.locator('[data-slot="section"]');
    await expect(sections).toHaveCount(4);
    await expect(sections.first()).toContainText('Hero');
    await expect(sections.first()).toContainText('Section 1 of 4');

    // Driven from the keyboard, which is who loses their place when the focus
    // falls to the page.
    const remove = mainWindow.getByRole('button', {
      name: 'Remove the Hero section',
    });
    const removeFromTheKeyboard = async (at: number): Promise<void> => {
      await remove.nth(at).focus();
      await mainWindow.keyboard.press('Enter');
    };
    const headlineOf = (at: number): Locator =>
      sections.nth(at).getByLabel('Headline', { exact: true });

    // Removing the first one leaves the focus on the section that takes its
    // place rather than on the page.
    await removeFromTheKeyboard(0);
    await expect(sections).toHaveCount(3);
    await expect(sections.nth(0)).toBeFocused();
    await expect(headlineOf(0)).toHaveValue('Second');

    // One in the middle: the same again.
    await removeFromTheKeyboard(1);
    await expect(sections).toHaveCount(2);
    await expect(sections.nth(1)).toBeFocused();
    await expect(headlineOf(1)).toHaveValue('Fourth');

    // The last one: nothing takes its place, so the section before it has it.
    await removeFromTheKeyboard(1);
    await expect(sections).toHaveCount(1);
    await expect(sections.nth(0)).toBeFocused();
    await expect(headlineOf(0)).toHaveValue('Second');

    // And with no section left, Add section, the one thing left to press.
    await removeFromTheKeyboard(0);
    await expect(sections).toHaveCount(0);
    await expect(
      mainWindow.getByRole('button', { name: 'Add section' })
    ).toBeFocused();
    await expect(mainWindow.getByText('No sections yet.')).toBeVisible();
  });

  test('keeps the focus in the list where Add section cannot take it', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const hero = await createComponentViaIpc(mainWindow, {
      projectId: project.id,
      name: { en: 'Hero' },
      slug: 'hero',
      fieldDefinitions: [
        textFieldDefinition({ slug: 'headline', label: { en: 'Headline' } }),
      ],
    });
    // A field that holds one section at most, so Add section is disabled while
    // that section stands and the removal is what frees it again.
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        textFieldDefinition(),
        dynamicFieldDefinition({
          ofComponents: [hero.id],
          label: { en: 'Sections' },
          max: 1,
        }),
      ],
    });
    const entry = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({ en: 'Service' }),
        sections: componentValue([
          {
            componentId: hero.id,
            values: { headline: stringValue({ en: 'First' }) },
          },
        ]),
      },
    });

    await navigateToEntryUpdate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      entryId: entry.id,
    });
    const sections = mainWindow.locator('[data-slot="section"]');
    await expect(sections).toHaveCount(1);
    await expect(
      mainWindow.getByRole('button', { name: 'Add section' })
    ).toBeDisabled();

    // Removing it leaves the focus on the list of sections rather than on the
    // page, since the trigger that adds one is still disabled at that moment.
    await mainWindow
      .getByRole('button', { name: 'Remove the Hero section' })
      .click();
    await expect(sections).toHaveCount(0);
    await expect(
      mainWindow.getByRole('group', { name: 'Sections' })
    ).toBeFocused();
  });

  test('counts a required Value a section misses, in the language it misses it', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow, {
      settings: { language: { default: 'en', supported: ['en', 'de'] } },
    });
    const hero = await createComponentViaIpc(mainWindow, {
      projectId: project.id,
      name: { en: 'Hero', de: 'Hero' },
      slug: 'hero',
      fieldDefinitions: [
        textFieldDefinition({
          slug: 'headline',
          label: { en: 'Headline', de: 'Überschrift' },
        }),
      ],
    });
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      name: {
        singular: { en: 'Article', de: 'Artikel' },
        plural: { en: 'Articles', de: 'Artikel' },
      },
      description: { en: 'Pages', de: 'Seiten' },
      fieldDefinitions: [
        textFieldDefinition({ label: { en: 'Title', de: 'Titel' } }),
        dynamicFieldDefinition({
          ofComponents: [hero.id],
          label: { en: 'Sections', de: 'Abschnitte' },
        }),
      ],
    });
    const entry = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({ en: 'Service', de: 'Service' }),
        sections: componentValue([
          {
            componentId: hero.id,
            values: {
              headline: stringValue({ en: 'Book online', de: 'Jetzt buchen' }),
            },
          },
        ]),
      },
    });

    await navigateToEntryUpdate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      entryId: entry.id,
    });

    // Emptying a Value inside a section blocks Save the same way one of the
    // Entry's own fields does, because Core refuses the Entry for either.
    await chooseLanguage(mainWindow, 'de');
    await mainWindow.getByLabel('Headline', { exact: true }).fill('');
    await expect(
      mainWindow.getByText('German is missing 1 Value')
    ).toBeVisible();
    await expect(
      mainWindow.getByRole('button', { name: 'Save', exact: true })
    ).toBeDisabled();

    // And the field inside the section says so where it stands, as does the
    // switch above the fields, both from the keystroke that emptied it.
    await expect(mainWindow.getByText('Missing in German')).toBeVisible();
    await expect(mainWindow.getByText('In English: Book online')).toBeVisible();
    const german = languageSwitch(mainWindow).getByRole('button', {
      name: /^DE\b/,
    });
    await expect(german).toHaveAccessibleName('DE German, missing 1 Value');

    // Typing one back clears all three again.
    await mainWindow.getByLabel('Headline', { exact: true }).fill('Jetzt');
    await expect(mainWindow.getByText('Missing in German')).toBeHidden();
    await expect(
      mainWindow.getByText('German is missing 1 Value')
    ).toBeHidden();
    await expect(german).toHaveAccessibleName('DE German');
  });

  test('marks a Value that belongs to no language in the language it is counted under', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow, {
      settings: { language: { default: 'en', supported: ['en', 'de'] } },
    });
    const hero = await createComponentViaIpc(mainWindow, {
      projectId: project.id,
      name: { en: 'Hero', de: 'Hero' },
      slug: 'hero',
      fieldDefinitions: [
        textFieldDefinition({
          slug: 'headline',
          label: { en: 'Headline', de: 'Überschrift' },
        }),
      ],
    });
    // A required dynamic field, whose Value is one list for every language
    // rather than one per language.
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      name: {
        singular: { en: 'Article', de: 'Artikel' },
        plural: { en: 'Articles', de: 'Artikel' },
      },
      description: { en: 'Pages', de: 'Seiten' },
      fieldDefinitions: [
        textFieldDefinition({ label: { en: 'Title', de: 'Titel' } }),
        dynamicFieldDefinition({
          isRequired: true,
          ofComponents: [hero.id],
          label: { en: 'Sections', de: 'Abschnitte' },
        }),
      ],
    });
    const entry = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({ en: 'Service', de: 'Service' }),
        sections: componentValue([
          {
            componentId: hero.id,
            values: {
              headline: stringValue({ en: 'Book online', de: 'Jetzt buchen' }),
            },
          },
        ]),
      },
    });

    await navigateToEntryUpdate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      entryId: entry.id,
    });

    // Removing the only section leaves the field without its required Value,
    // on the German screen.
    await chooseLanguage(mainWindow, 'de');
    await mainWindow
      .getByRole('button', { name: 'Remove the Hero section' })
      .click();

    // The Value belongs to no language, so it counts under the Project's
    // default and the field is marked there rather than in the language that
    // happens to be on screen. What the field says and what the line under
    // Save says name the same language.
    await expect(
      mainWindow.getByText('English is missing 1 Value')
    ).toBeVisible();
    await expect(mainWindow.getByText('Missing in German')).toHaveCount(0);

    await chooseLanguage(mainWindow, 'en');
    await expect(mainWindow.getByText('Missing in English')).toBeVisible();
    await expect(
      mainWindow.getByText('English is missing 1 Value')
    ).toBeVisible();
  });

  test('marks a required toggle in a language the Project gained, and reads the default language below it', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    // A required toggle beside an optional Title, so the toggle is the one
    // Value a language can miss.
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        textFieldDefinition({ isRequired: false }),
        toggleFieldDefinition({ slug: 'featured', label: { en: 'Featured' } }),
      ],
    });
    const entry = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({ en: 'Only English' }),
        featured: booleanValue({ en: false }),
      },
    });
    // A toggle holds a Value as soon as it has one, and a language the Project
    // gains has none at all, which is the one case a toggle is missing in.
    await addProjectLanguageViaIpc(mainWindow, project, 'de');

    await navigateToEntryUpdate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      entryId: entry.id,
    });
    await chooseLanguage(mainWindow, 'de');

    // Core refuses the Entry for it, so it is counted, marked, and what the
    // default language is set to stands below it as the word the switch is in.
    // The line under Save is read where it stands, since the Entry's own row
    // in the list beside it says the same for a screen reader.
    await expect(
      mainWindow.locator('[data-slot="form-blocked-reason"]')
    ).toHaveText('German is missing 1 Value');
    await expect(mainWindow.getByText('Missing in German')).toBeVisible();
    await expect(mainWindow.getByText('In English: Off')).toBeVisible();
    await expect(
      mainWindow.getByRole('button', { name: 'Save', exact: true })
    ).toBeDisabled();
  });

  /**
   * What one keystroke may cost in a long Entry, out of what it costs in an
   * Entry of three fields: three times as much, or five milliseconds more,
   * whichever leaves more room.
   *
   * The only work per keystroke that grows with the Entry is reading how many
   * required Values each language is still missing, one pass over the field
   * definitions without a validator. Drawing every field again grows with it
   * too, and that is what this holds apart. Measured on this build: with the
   * Entry drawn again per keystroke a hundred fields cost 12.7 ms against
   * 1.1 ms for three, and with it drawn once 0.9 ms against 0.6 ms. Two bounds
   * rather than one, because a faster machine shrinks the difference while a
   * slower one shrinks the ratio.
   *
   * Five milliseconds rather than three, because a busy computer measures the
   * short Entry at its fastest and the long one at its slowest in the same
   * run: 4.9 ms against 1.1 ms once in a full suite here, where four runs of
   * this test on its own passed. The bound still stands far below the 12.7 ms
   * a redraw per keystroke costs, which is what it is here to catch.
   */
  function keystrokeBudget(inShortEntry: number): number {
    return Math.max(inShortEntry * 3, inShortEntry + 5);
  }

  test('shows each keystroke of a long Entry as quickly as one of a short Entry', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    // A Component for the long Entry's sections, so a field inside one is
    // measured beside one of the Entry's own.
    const hero = await createComponentViaIpc(mainWindow, {
      projectId: project.id,
      name: { en: 'Hero' },
      slug: 'hero',
      fieldDefinitions: [
        textFieldDefinition({
          slug: 'eyebrow',
          label: { en: 'Eyebrow' },
          isRequired: false,
        }),
        textFieldDefinition({
          slug: 'headline',
          label: { en: 'Headline' },
          isRequired: false,
        }),
        textFieldDefinition({
          slug: 'lead',
          label: { en: 'Lead' },
          isRequired: false,
        }),
        textFieldDefinition({
          slug: 'note',
          label: { en: 'Note' },
          isRequired: false,
        }),
      ],
    });
    // Sixty fields of its own and ten sections of four, which is the size of a
    // page a site is really built from. Only the Title is required, so neither
    // measurement waits on a Value.
    const ownFields = Array.from({ length: 60 }, (_unused, index) =>
      textFieldDefinition({
        slug: `field-${String(index + 1)}`,
        label: { en: `Field ${String(index + 1)}` },
        isRequired: false,
      })
    );
    const longCollection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      name: { singular: { en: 'Page' }, plural: { en: 'Pages' } },
      slug: { singular: 'page', plural: 'pages' },
      fieldDefinitions: [
        textFieldDefinition(),
        ...ownFields,
        dynamicFieldDefinition({ ofComponents: [hero.id] }),
      ],
    });
    const longEntry = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: longCollection.id,
      values: {
        title: stringValue({ en: 'Content management without a server' }),
        ...Object.fromEntries(
          ownFields.map((definition) => [
            definition.slug,
            stringValue({ en: 'Text' }),
          ])
        ),
        sections: componentValue(
          Array.from({ length: 10 }, () => ({
            componentId: hero.id,
            values: {
              eyebrow: stringValue({ en: 'Eyebrow' }),
              headline: stringValue({ en: 'Headline' }),
              lead: stringValue({ en: 'Lead' }),
              note: stringValue({ en: 'Note' }),
            },
          }))
        ),
      },
    });
    const shortCollection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [
        textFieldDefinition(),
        textFieldDefinition({
          slug: 'teaser',
          label: { en: 'Teaser' },
          isRequired: false,
        }),
        textFieldDefinition({
          slug: 'handle',
          label: { en: 'Handle' },
          isRequired: false,
        }),
      ],
    });
    const shortEntry = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: shortCollection.id,
      values: {
        title: stringValue({ en: 'Spring opening hours' }),
        teaser: stringValue({ en: 'Teaser' }),
        handle: stringValue({ en: 'Handle' }),
      },
    });

    // The Entry of three fields first, which is what the long one is held
    // against. Each editor is drawn out before a keystroke is measured, so no
    // measurement carries the first draw of a field.
    await navigateToEntryUpdate(mainWindow, {
      projectId: project.id,
      collectionId: shortCollection.id,
      entryId: shortEntry.id,
    });
    const shortTitle = mainWindow.getByLabel('Title', { exact: true });
    await expect(shortTitle).toHaveValue('Spring opening hours');
    await expect(mainWindow.getByLabel('Handle', { exact: true })).toHaveValue(
      'Handle'
    );
    const inShortEntry = median(
      await keystrokeCosts(mainWindow, shortTitle, 'abcdefghijkl')
    );

    await navigateToEntryUpdate(mainWindow, {
      projectId: project.id,
      collectionId: longCollection.id,
      entryId: longEntry.id,
    });
    const longTitle = mainWindow.getByLabel('Title', { exact: true });
    await expect(longTitle).toHaveValue('Content management without a server');
    // The Entry's last field of its own and the last section's first field, so
    // every field is on screen before anything is measured.
    await expect(
      mainWindow.getByLabel('Field 60', { exact: true })
    ).toHaveValue('Text');
    await expect(
      mainWindow.getByLabel('Eyebrow', { exact: true }).last()
    ).toHaveValue('Eyebrow');
    const inLongTitle = median(
      await keystrokeCosts(mainWindow, longTitle, 'abcdefghijkl')
    );
    // And a field inside a section, which is bound below the one Value that
    // holds every section of the Entry.
    const inLongSection = median(
      await keystrokeCosts(
        mainWindow,
        mainWindow.getByLabel('Eyebrow', { exact: true }).first(),
        'abcdefghijkl'
      )
    );

    // Both are read against the same short Entry, and softly, so one slow
    // field does not hide the other.
    expect
      .soft(
        inLongTitle,
        `the Title of a long Entry costs ${String(inLongTitle)} ms against ${String(inShortEntry)} ms in a short one`
      )
      .toBeLessThan(keystrokeBudget(inShortEntry));
    expect
      .soft(
        inLongSection,
        `a section's field costs ${String(inLongSection)} ms against ${String(inShortEntry)} ms in a short Entry`
      )
      .toBeLessThan(keystrokeBudget(inShortEntry));
  });

  /**
   * A Project of two languages holding one Entry whose toggles were saved in
   * four different states: on and off in each language, and one inside a
   * section. The cross between the languages is what makes a switch drawn from
   * the wrong language show up rather than passing for the right one.
   */
  async function anEntryOfSavedToggles(page: Page): Promise<{
    projectId: string;
    collectionId: string;
    entryId: string;
  }> {
    await setUserViaIpc(page);
    const project = await createProjectViaIpc(page, {
      settings: { language: { default: 'en', supported: ['en', 'de'] } },
    });
    const hero = await createComponentViaIpc(page, {
      projectId: project.id,
      name: { en: 'Hero', de: 'Hero' },
      slug: 'hero',
      fieldDefinitions: [
        toggleFieldDefinition({
          slug: 'highlighted',
          label: { en: 'Highlighted', de: 'Hervorgehoben' },
        }),
      ],
    });
    const collection = await createCollectionViaIpc(page, {
      projectId: project.id,
      name: {
        singular: { en: 'Article', de: 'Artikel' },
        plural: { en: 'Articles', de: 'Artikel' },
      },
      description: { en: 'Pages', de: 'Seiten' },
      fieldDefinitions: [
        textFieldDefinition({ label: { en: 'Title', de: 'Titel' } }),
        toggleFieldDefinition({
          slug: 'featured',
          label: { en: 'Featured', de: 'Hervorgehoben' },
        }),
        toggleFieldDefinition({
          slug: 'pinned',
          label: { en: 'Pinned', de: 'Angepinnt' },
        }),
        dynamicFieldDefinition({
          ofComponents: [hero.id],
          label: { en: 'Sections', de: 'Abschnitte' },
        }),
      ],
    });
    const entry = await createEntryViaIpc(page, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({ en: 'Show featured', de: 'Hervorgehobenes' }),
        featured: booleanValue({ en: true, de: false }),
        pinned: booleanValue({ en: false, de: true }),
        sections: componentValue([
          {
            componentId: hero.id,
            values: { highlighted: booleanValue({ en: true, de: true }) },
          },
        ]),
      },
    });

    return {
      projectId: project.id,
      collectionId: collection.id,
      entryId: entry.id,
    };
  }

  /**
   * Whether each switch of that Entry reads as it was saved, in the language on
   * screen: what a screen reader hears, and the state the track is drawn from.
   *
   * A field is named in the language the app is read in rather than in the one
   * the Entry is edited in, so the names are the same either way and only the
   * states move.
   */
  async function expectSavedToggles(
    page: Page,
    language: 'en' | 'de',
    opened: string
  ): Promise<void> {
    const saved = [
      { name: 'Featured', on: language === 'en' },
      { name: 'Pinned', on: language === 'de' },
      { name: 'Highlighted', on: true },
    ];

    for (const toggle of saved) {
      const found = page.getByRole('switch', { name: toggle.name });
      const where = `${toggle.name} in ${language}, ${opened}`;

      await expect(found, where).toHaveAttribute(
        'aria-checked',
        String(toggle.on)
      );
      // The same answer the track is drawn from, so what is announced and what
      // is on screen cannot disagree.
      await expect(found, where).toHaveAttribute(
        toggle.on ? 'data-checked' : 'data-unchecked',
        ''
      );
    }
  }

  test('draws every toggle of an Entry as it was saved, however it was opened', async ({
    mainWindow,
  }) => {
    const ids = await anEntryOfSavedToggles(mainWindow);

    // From the list of Entries, which is the way in that draws the editor
    // before the Entry's own read has landed.
    await navigateToCollection(mainWindow, ids);
    await entryRow(mainWindow, 'Show featured').click();
    await expect(mainWindow.getByLabel('Title', { exact: true })).toHaveValue(
      'Show featured'
    );
    await expectSavedToggles(mainWindow, 'en', 'opened from the list');
    await chooseLanguage(mainWindow, 'de');
    await expectSavedToggles(mainWindow, 'de', 'opened from the list');

    // By its own address.
    await navigateToEntryUpdate(mainWindow, ids);
    await expectSavedToggles(mainWindow, 'en', 'opened by its address');
    await chooseLanguage(mainWindow, 'de');
    await expectSavedToggles(mainWindow, 'de', 'opened by its address');

    // And after a reload of the window, which boots the app on the Entry in
    // the language its address carries.
    await reloadWindow(mainWindow);
    await expect(mainWindow.getByLabel('Title', { exact: true })).toHaveValue(
      'Hervorgehobenes'
    );
    await expectSavedToggles(mainWindow, 'de', 'after a reload');
    await chooseLanguage(mainWindow, 'en');
    await expectSavedToggles(mainWindow, 'en', 'after a reload');
  });

  test('turns a toggle with one click and saves the state it shows', async ({
    mainWindow,
  }) => {
    const ids = await anEntryOfSavedToggles(mainWindow);

    // Opened from the list again, so the click lands on a switch whose Value
    // arrived after the editor was drawn.
    await navigateToCollection(mainWindow, ids);
    await entryRow(mainWindow, 'Show featured').click();
    const featured = mainWindow.getByRole('switch', { name: 'Featured' });
    await expect(featured).toHaveAttribute('aria-checked', 'true');

    const save = mainWindow.getByRole('button', { name: 'Save', exact: true });
    await expect(save).toBeDisabled();
    await featured.click();
    await expect(featured).toHaveAttribute('aria-checked', 'false');
    await expect(save).toBeEnabled();

    await save.click();
    // The toast is how a save that went through says so, which is what the
    // read below needs: Save is blocked while the save is still on its way as
    // well as after it, so the button alone would let the read run first.
    await expect(mainWindow.getByText('Entry saved')).toBeVisible();
    await expect(save).toBeDisabled();

    // What is stored is the state the switch shows, in the language on screen
    // alone: the other language keeps what it held.
    const stored = await readEntryViaIpc(mainWindow, {
      projectId: ids.projectId,
      collectionId: ids.collectionId,
      id: ids.entryId,
    });
    expect(stored.values['featured']?.content).toEqual({
      en: false,
      de: false,
    });
    expect(stored.values['pinned']?.content).toEqual({ en: false, de: true });
  });

  test('marks the language of a Value that was refused, without reporting a bug', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow, {
      settings: { language: { default: 'en', supported: ['en', 'de'] } },
    });
    // A Title of at least three characters, so a Value that is there and too
    // short is refused rather than counted as missing.
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      name: {
        singular: { en: 'Article', de: 'Artikel' },
        plural: { en: 'Articles', de: 'Artikel' },
      },
      description: {
        en: 'Articles created by the E2E tests',
        de: 'Von den E2E-Tests erstellte Artikel',
      },
      fieldDefinitions: [
        textFieldDefinition({ label: { en: 'Title', de: 'Titel' }, min: 3 }),
      ],
    });
    const entry = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({ en: 'Spring opening hours', de: 'Frühling' }),
      },
    });

    await navigateToEntryUpdate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      entryId: entry.id,
    });
    const title = mainWindow.getByLabel('Title', { exact: true });

    // German too short, then back to English, where nothing is wrong, and
    // saved from there.
    await chooseLanguage(mainWindow, 'de');
    await title.fill('Ab');
    await chooseLanguage(mainWindow, 'en');
    await mainWindow.getByRole('button', { name: 'Save', exact: true }).click();

    // The refusal lands on the German field, which this screen is not drawing,
    // so the switch marks German and the form says nothing about a bug.
    const german = languageSwitch(mainWindow).getByRole('button', {
      name: /^DE\b/,
    });
    await expect(german).toHaveAccessibleName(
      /German, with a Value that was refused/
    );
    await expect(
      mainWindow.getByText('none of its fields says why')
    ).toHaveCount(0);
    await expect(mainWindow.getByRole('alert')).toHaveCount(0);

    // And the field itself says why, in the language it was refused in.
    await chooseLanguage(mainWindow, 'de');
    await expectErrorOf(mainWindow, 'Title').toBe('Use at least 3 characters.');
  });
});

/**
 * How many options a select draws as a list of radio buttons, which is what the
 * two selects of the fixture below sit one under and one over.
 *
 * Three rather than two, so a Value can be changed to an option neither
 * language held and still be told apart from the other language's.
 */
const FEW_SELECT_OPTIONS = [
  { value: 'primary', label: { en: 'Primary', de: 'Primary' } },
  { value: 'outline', label: { en: 'Outline', de: 'Outline' } },
  { value: 'ghost', label: { en: 'Ghost', de: 'Ghost' } },
];

/** Eight options, which is the first length drawn as a dropdown with a filter. */
const MANY_SELECT_OPTIONS = Array.from({ length: 8 }, (_unused, index) => {
  const place = String(index + 1);
  return {
    value: `tone-${place}`,
    label: { en: `Tone ${place}`, de: `Tone ${place}` },
  };
});

/**
 * Every field type as one list of field definitions, each labelled by the place
 * it sits in, so the same type can be addressed at each of the places an Entry
 * holds one.
 *
 * A label reads the same in both languages, so one name finds a field whichever
 * language the Entry is open in and only the Values differ between them. Core
 * wants every language of the Project present, which is why each is written
 * twice. The same holds for the options of the two selects, so a chosen option
 * says which Value a field holds rather than which language is on screen.
 *
 * The field that holds the sections is passed in, since which Components a
 * section may be built from differs per place. A Component carries no slug
 * field, because Core refuses one there, so that one type stands at the top
 * level alone. It follows the title, since a slug that follows another field is
 * the one control that writes a Value of its own.
 */
function everyFieldTypeAt(props: {
  place: string;
  sections: DynamicFieldDefinition;
  relatedCollectionId: string;
  /** Whether these fields belong to a Component rather than to a Collection. */
  inAComponent: boolean;
}): FieldDefinition[] {
  const { place, sections, relatedCollectionId, inAComponent } = props;
  const label = (words: string): { en: string; de: string } => ({
    en: `${place} ${words}`,
    de: `${place} ${words}`,
  });

  const title = textFieldDefinition({ slug: 'title', label: label('title') });

  return [
    title,
    textareaFieldDefinition({ slug: 'teaser', label: label('teaser') }),
    emailFieldDefinition({ slug: 'email', label: label('email') }),
    urlFieldDefinition({ slug: 'homepage', label: label('homepage') }),
    telephoneFieldDefinition({ slug: 'hotline', label: label('hotline') }),
    ipv4FieldDefinition({ slug: 'server', label: label('server') }),
    ...(inAComponent
      ? []
      : [
          // Optional, so the Entry can hold it in one language alone, which is
          // what a translation written after the first language leaves. A
          // required one empty would block the form instead.
          slugFieldDefinition({
            slug: 'handle',
            label: label('handle'),
            isRequired: false,
            ofFieldDefinitions: [title.id],
          }),
        ]),
    numberFieldDefinition({
      slug: 'rating',
      label: label('rating'),
      min: null,
      max: null,
    }),
    rangeFieldDefinition({ slug: 'level', label: label('level') }),
    toggleFieldDefinition({ slug: 'featured', label: label('featured') }),
    dateFieldDefinition({ slug: 'published', label: label('published') }),
    datetimeFieldDefinition({ slug: 'event-at', label: label('event at') }),
    timeFieldDefinition({ slug: 'opens-at', label: label('opens at') }),
    // Required, so neither select offers None and neither can be emptied
    // again once it holds an option.
    selectFieldDefinition({
      slug: 'style',
      label: label('style'),
      isRequired: true,
      options: FEW_SELECT_OPTIONS,
    }),
    selectFieldDefinition({
      slug: 'tone',
      label: label('tone'),
      isRequired: true,
      options: MANY_SELECT_OPTIONS,
    }),
    markdownFieldDefinition({ slug: 'body', label: label('body') }),
    assetFieldDefinition({ slug: 'logo', label: label('logo') }),
    referenceFieldDefinition({
      slug: 'related',
      label: label('related'),
      isRequired: true,
      ofCollections: [relatedCollectionId],
    }),
    sections,
  ];
}

/**
 * One Value per field type, different in each of the Project's two languages,
 * which is what makes a switch that draws or writes the wrong language's Value
 * show up rather than pass for the right one.
 *
 * `place` names what the Values read as and `digit` tells them apart, so every
 * field of the Entry holds something of its own, section by section. `logo` and
 * `related` name the Asset and the Entry each language points at, and the
 * sections come in under their own slug, because the dynamic field is the one
 * type whose Value belongs to no language at all.
 *
 * The handle is the one Value written in English alone, and one the slug of
 * the title does not read as. So the field that follows another field stands
 * with a slug somebody typed in one language and nothing in the other, which
 * is where a switch that fills a slug of its own shows up.
 */
function everyValueAt(props: {
  place: string;
  digit: 1 | 2 | 3 | 4;
  logo: { en: string; de: string };
  related: { collectionId: string; en: string; de: string };
  sections: Record<string, ComponentValue>;
  inAComponent: boolean;
}): CreateEntryProps['values'] {
  const { place, digit, logo, related, sections, inAComponent } = props;
  // The same words, in the form a slug or an address takes.
  const mark = place.toLowerCase().replaceAll(' ', '-');
  const at = String(digit);

  return {
    title: stringValue({ en: `${place} title EN`, de: `${place} title DE` }),
    teaser: stringValue({ en: `${place} teaser EN`, de: `${place} teaser DE` }),
    email: stringValue({ en: `${mark}-en@elek.io`, de: `${mark}-de@elek.io` }),
    homepage: stringValue({
      en: `https://elek.io/${mark}-en`,
      de: `https://elek.io/${mark}-de`,
    }),
    // E.164, which takes a leading plus, a country code and no spaces.
    hotline: stringValue({ en: `+49301${at}0001`, de: `+49302${at}0002` }),
    server: stringValue({ en: `10.0.${at}.1`, de: `10.0.${at}.2` }),
    ...(inAComponent
      ? {}
      : { handle: stringValue({ en: `${mark}-en`, de: null }) }),
    rating: numberValue({ en: digit * 10 + 1, de: digit * 10 + 2 }),
    // Inside the range's own domain of 0 to 10.
    level: numberValue({ en: digit, de: digit + 5 }),
    featured: booleanValue({ en: true, de: false }),
    published: temporalValue({ en: `2026-0${at}-05`, de: `2026-0${at}-06` }),
    'event-at': temporalValue({
      en: `2026-0${at}-05T09:30:00.000Z`,
      de: `2026-0${at}-06T10:30:00.000Z`,
    }),
    'opens-at': temporalValue({ en: `0${at}:30:00`, de: `1${at}:30:00` }),
    style: stringValue({ en: 'primary', de: 'outline' }),
    tone: stringValue({ en: 'tone-1', de: 'tone-7' }),
    body: markdownValue({
      en: mdAstParagraph(`${place} body EN`),
      de: mdAstParagraph(`${place} body DE`),
    }),
    logo: assetReferencesValuePerLanguage({ en: [logo.en], de: [logo.de] }),
    related: entryReferencesValuePerLanguage(related.collectionId, {
      en: [related.en],
      de: [related.de],
    }),
    ...sections,
  };
}

/**
 * A Project of two languages holding one Entry of every field type three times
 * over: at the top level, inside a section, and inside a list of two sections
 * within that section.
 *
 * The sections come from the dynamic field: the Collection's own holds one
 * section built from a Component whose own dynamic field holds two built from
 * another. Those two hold Values of their own, so a Value written into the
 * wrong one of them shows up. The innermost dynamic field holds no section,
 * which is what keeps the nesting from going on forever, and it is still drawn,
 * so every type a Component may hold stands at all three places.
 */
async function anEntryOfEveryFieldType(
  page: Page,
  testInfo: TestInfo
): Promise<{ projectId: string; collectionId: string; entryId: string }> {
  await setUserViaIpc(page);
  const project = await createProjectViaIpc(page, {
    settings: { language: { default: 'en', supported: ['en', 'de'] } },
  });
  // One Asset and one Entry per language, so even a Value that names another
  // object of the Project differs between the two.
  const englishLogo = await createAssetViaIpc(page, {
    projectId: project.id,
    filePath: makeTempFile(testInfo, 'english.png', pngBytes),
    name: 'English logo',
  });
  const germanLogo = await createAssetViaIpc(page, {
    projectId: project.id,
    filePath: makeTempFile(testInfo, 'german.png', pngBytes),
    name: 'German logo',
  });
  const team = await createCollectionViaIpc(page, {
    projectId: project.id,
    name: {
      singular: { en: 'Team member', de: 'Teammitglied' },
      plural: { en: 'Team', de: 'Team' },
    },
    slug: { singular: 'team-member', plural: 'team' },
    description: { en: 'The team', de: 'Das Team' },
    fieldDefinitions: [
      textFieldDefinition({ label: { en: 'Name', de: 'Name' } }),
    ],
  });
  const mara = await createEntryViaIpc(page, {
    projectId: project.id,
    collectionId: team.id,
    values: { title: stringValue({ en: 'Mara Klein', de: 'Mara Klein' }) },
  });
  const jonas = await createEntryViaIpc(page, {
    projectId: project.id,
    collectionId: team.id,
    values: { title: stringValue({ en: 'Jonas Brandt', de: 'Jonas Brandt' }) },
  });
  const node = await createComponentViaIpc(page, {
    projectId: project.id,
    name: { en: 'Node', de: 'Node' },
    slug: 'node',
    fieldDefinitions: everyFieldTypeAt({
      place: 'Node',
      sections: dynamicFieldDefinition({
        slug: 'deeper',
        label: { en: 'Node deeper', de: 'Node deeper' },
      }),
      relatedCollectionId: team.id,
      inAComponent: true,
    }),
  });
  const block = await createComponentViaIpc(page, {
    projectId: project.id,
    name: { en: 'Block', de: 'Block' },
    slug: 'block',
    fieldDefinitions: everyFieldTypeAt({
      place: 'Block',
      sections: dynamicFieldDefinition({
        slug: 'nodes',
        label: { en: 'Block nodes', de: 'Block nodes' },
        ofComponents: [node.id],
      }),
      relatedCollectionId: team.id,
      inAComponent: true,
    }),
  });
  const collection = await createCollectionViaIpc(page, {
    projectId: project.id,
    name: {
      singular: { en: 'Page', de: 'Seite' },
      plural: { en: 'Pages', de: 'Seiten' },
    },
    slug: { singular: 'page', plural: 'pages' },
    description: { en: 'Pages', de: 'Seiten' },
    fieldDefinitions: everyFieldTypeAt({
      place: 'Page',
      sections: dynamicFieldDefinition({
        slug: 'sections',
        label: { en: 'Page sections', de: 'Page sections' },
        ofComponents: [block.id],
      }),
      relatedCollectionId: team.id,
      inAComponent: false,
    }),
  });

  const logo = { en: englishLogo.id, de: germanLogo.id };
  const related = { collectionId: team.id, en: mara.id, de: jonas.id };
  const aNode = (place: string, digit: 3 | 4): ComponentItem => ({
    id: uuid(),
    componentId: node.id,
    values: everyValueAt({
      place,
      digit,
      logo,
      related,
      inAComponent: true,
      sections: { deeper: componentValue([]) },
    }),
  });
  const entry = await createEntryViaIpc(page, {
    projectId: project.id,
    collectionId: collection.id,
    values: everyValueAt({
      place: 'Page',
      digit: 1,
      logo,
      related,
      inAComponent: false,
      sections: {
        sections: componentValue([
          {
            componentId: block.id,
            values: everyValueAt({
              place: 'Block',
              digit: 2,
              logo,
              related,
              inAComponent: true,
              sections: {
                nodes: componentValue([aNode('Node', 3), aNode('Node two', 4)]),
              },
            }),
          },
        ]),
      },
    }),
  });

  return {
    projectId: project.id,
    collectionId: collection.id,
    entryId: entry.id,
  };
}

/**
 * The Values of one section of the field `slug`, read through Core's own schema
 * rather than asserted to be a list of sections.
 *
 * The Values inside a section are typed as whatever the Component it is built
 * from defines, which is why a read of one goes through the schema. `at` is the
 * section's own place in the list, counted from zero.
 */
function sectionOf(
  values: Record<string, unknown>,
  slug: string,
  at = 0
): Record<string, unknown> {
  const section = componentValueSchema.parse(values[slug]).content[at];

  if (section === undefined) {
    throw new Error(`The field "${slug}" holds no section at ${String(at)}`);
  }
  return section.values;
}

/** What one Value of them holds, per language, through the same schema. */
function contentOf(values: Record<string, unknown>, slug: string): unknown {
  return valueSchema.parse(values[slug]).content;
}

/**
 * One change of one string Value: the field it is made in and what it then
 * holds, with the way in for a field inside a section.
 *
 * `sections` is a dynamic field's slug and the section's own place in that
 * field's list, counted from zero, outermost first.
 */
interface ValueChange {
  sections?: { slug: string; at: number }[];
  slug: string;
  content: string;
}

/**
 * A copy of an Entry's Values with one language's Value changed, so what a
 * save stored can be read against every Value the Entry held rather than
 * against the few a test names.
 *
 * Each step goes through Core's own schema, as `sectionOf` does, because the
 * Values inside a section are typed as whatever its Component defines.
 */
function withValue(
  values: Record<string, unknown>,
  change: ValueChange & { language: SupportedLanguage }
): Record<string, unknown> {
  const [step, ...deeper] = change.sections ?? [];

  if (step === undefined) {
    const value = valueSchema.parse(values[change.slug]);

    if (value.valueType !== 'string') {
      throw new Error(`The field "${change.slug}" holds no string Value`);
    }
    return {
      ...values,
      [change.slug]: {
        ...value,
        content: { ...value.content, [change.language]: change.content },
      },
    };
  }
  const field = componentValueSchema.parse(values[step.slug]);

  if (field.content[step.at] === undefined) {
    throw new Error(
      `The field "${step.slug}" holds no section at ${String(step.at)}`
    );
  }
  return {
    ...values,
    [step.slug]: {
      ...field,
      content: field.content.map((section, at) =>
        at === step.at
          ? {
              ...section,
              values: withValue(section.values, {
                ...change,
                sections: deeper,
              }),
            }
          : section
      ),
    },
  };
}

test.describe('A language switch of an Entry', () => {
  test('leaves every stored Value as it is while nothing is typed', async ({
    electronApp,
    mainWindow,
  }, testInfo) => {
    // Slow on purpose: the Entry below is the largest the suite seeds, and the
    // editor is opened three ways with a switch and a switch back in each.
    test.slow();
    const ids = await anEntryOfEveryFieldType(mainWindow, testInfo);
    const read = {
      projectId: ids.projectId,
      collectionId: ids.collectionId,
      id: ids.entryId,
    };
    const stored = await readEntryViaIpc(mainWindow, read);
    // Watched before the editor opens, so every claim the window makes about
    // what is unsaved is on the record.
    await recordUnsavedChangesClaims(electronApp);

    // The innermost field, so waiting for it waits for the whole Entry: every
    // field type at the top level, in its section and in the list inside it.
    const innermost = mainWindow.getByLabel('Node title', { exact: true });
    // The field that follows another one, written in English alone, so a
    // switch that fills a slug from the title shows up as a Value on screen
    // rather than as Save alone.
    const handle = mainWindow.getByLabel('Page handle', { exact: true });
    const save = mainWindow.getByRole('button', { name: 'Save', exact: true });
    const blocked = mainWindow.locator('[data-slot="form-blocked-reason"]');
    // Save is off because nothing changed rather than because a Value is
    // missing, which the row below it says nothing of.
    const nothingToSave = async (where: string): Promise<void> => {
      await expect(blocked, where).toBeHidden();
      await expect(save, where).toBeDisabled();
    };
    // German and back, with nothing typed, reading Save at every step. The
    // first field of the innermost section says which language is drawn.
    const switchAndBack = async (opened: string): Promise<void> => {
      await expect(innermost.first(), opened).toHaveValue('Node title EN');
      await expect(handle, opened).toHaveValue('page-en');
      await nothingToSave(`before the switch, ${opened}`);
      await chooseLanguage(mainWindow, 'de');
      await expect(innermost.first(), opened).toHaveValue('Node title DE');
      await expect(handle, opened).toHaveValue('');
      await nothingToSave(`in German, ${opened}`);
      await chooseLanguage(mainWindow, 'en');
      await expect(innermost.first(), opened).toHaveValue('Node title EN');
      await expect(handle, opened).toHaveValue('page-en');
      await nothingToSave(`back in English, ${opened}`);
    };

    // From the list of Entries, which is the way in that draws the editor
    // before the Entry's own read has landed.
    await navigateToCollection(mainWindow, ids);
    await entryRow(mainWindow, 'Page title EN').click();
    await switchAndBack('opened from the list');

    // By its own address.
    await navigateToEntryUpdate(mainWindow, ids);
    await switchAndBack('opened by its address');

    // And after a reload of the window, which boots the app on the Entry.
    await reloadWindow(mainWindow);
    await switchAndBack('after a reload');

    // Nothing reaches Core however the submit is raised, since Save is off:
    // Enter in a field and a press on Save alike. The channel in front of Core
    // is the seam that records it.
    await stubCoreRecord(electronApp, 'core:entries:update');
    await mainWindow.getByLabel('Page title', { exact: true }).press('Enter');
    // Forced, since the control is `aria-disabled` rather than `disabled` and
    // so still takes a click, which is the press this has to raise.
    await save.click({ force: true });

    // The window is told there is nothing unsaved, so closing it and quitting
    // ask nothing either, which the main process decides on that claim.
    await waitForUnsavedChangesClaim(electronApp, false);

    // And leaving the page asks nothing, because there is nothing to lose. The
    // question would hold the navigation, so the Projects page standing is
    // half of it.
    await mainWindow
      .getByRole('banner')
      .getByRole('link', { name: 'elek.io Desktop, Projects' })
      .click();
    await expect(mainWindow).toHaveURL((url) => url.hash === '#/projects');
    await expect(
      mainWindow.locator('[data-slot="discard-changes-dialog"]')
    ).toHaveCount(0);

    // Read after that, so a submit on its way to Core had the whole navigation
    // to arrive in.
    expect(await recordedCoreCalls(electronApp)).toEqual([]);
    const after = await readEntryViaIpc(mainWindow, read);
    expect(after.values).toEqual(stored.values);
  });

  test('stores what is typed and chosen after a switch in the language on screen only', async ({
    mainWindow,
  }, testInfo) => {
    // Slow on purpose: the same Entry, whose seeding runs Git for three
    // Collections, two Components, two Assets and three Entries.
    test.slow();
    const ids = await anEntryOfEveryFieldType(mainWindow, testInfo);
    const read = {
      projectId: ids.projectId,
      collectionId: ids.collectionId,
      id: ids.entryId,
    };
    // Read before anything is typed, so the save can be held against every
    // Value the Entry came with.
    const stored = await readEntryViaIpc(mainWindow, read);

    await navigateToEntryUpdate(mainWindow, ids);
    const pageTitle = mainWindow.getByLabel('Page title', { exact: true });
    const pageHandle = mainWindow.getByLabel('Page handle', { exact: true });
    const blockTeaser = mainWindow.getByLabel('Block teaser', { exact: true });
    // The first of the two sections of the innermost list, which is the one
    // the choice below is made in.
    const nodeStyle = mainWindow
      .getByRole('radiogroup', { name: 'Node style' })
      .first();
    const pageTone = mainWindow.getByRole('combobox', { name: 'Page tone' });
    await expect(
      mainWindow.getByLabel('Node title', { exact: true }).first()
    ).toHaveValue('Node title EN');
    await chooseLanguage(mainWindow, 'de');
    await expect(pageTitle).toHaveValue('Page title DE');

    // Typed at the top level and in the section, chosen in the list inside
    // that section and at the top level, which drives both shapes of a select.
    await pageTitle.fill('Page title DE, typed again');
    await blockTeaser.fill('Block teaser DE, typed again');
    await nodeStyle.getByRole('radio', { name: 'Ghost' }).click();
    await pageTone.click();
    await mainWindow
      .getByRole('combobox', { name: 'Filter options' })
      .fill('Tone 3');
    await mainWindow.getByRole('option', { name: 'Tone 3' }).click();
    // The German handle, which was empty, follows the title it was typed in,
    // since that is the one thing that fills a slug.
    await expect(pageHandle).toHaveValue('page-title-de-typed-again');

    const save = mainWindow.getByRole('button', { name: 'Save', exact: true });
    await expect(save).toBeEnabled();
    await save.click();
    await expect(mainWindow.getByText('Entry saved')).toBeVisible();

    // Each of the four is stored in German alone, with the English Value it
    // was translated from left as it was.
    const after = await readEntryViaIpc(mainWindow, read);
    const section = sectionOf(after.values, 'sections');
    const node = sectionOf(section, 'nodes');
    expect(contentOf(after.values, 'title')).toEqual({
      en: 'Page title EN',
      de: 'Page title DE, typed again',
    });
    expect(contentOf(section, 'teaser')).toEqual({
      en: 'Block teaser EN',
      de: 'Block teaser DE, typed again',
    });
    expect(contentOf(node, 'style')).toEqual({ en: 'primary', de: 'ghost' });
    expect(contentOf(after.values, 'tone')).toEqual({
      en: 'tone-1',
      de: 'tone-3',
    });

    // The same field type at every other place keeps what it held, so a change
    // made at one of them reaches no other: not the places above it, and not
    // the section beside it in the same list.
    const other = sectionOf(section, 'nodes', 1);
    expect(contentOf(after.values, 'style')).toEqual({
      en: 'primary',
      de: 'outline',
    });
    expect(contentOf(section, 'style')).toEqual({
      en: 'primary',
      de: 'outline',
    });
    expect(contentOf(other, 'style')).toEqual({
      en: 'primary',
      de: 'outline',
    });
    expect(contentOf(section, 'tone')).toEqual({ en: 'tone-1', de: 'tone-7' });
    expect(contentOf(node, 'title')).toEqual({
      en: 'Node title EN',
      de: 'Node title DE',
    });
    expect(contentOf(other, 'title')).toEqual({
      en: 'Node two title EN',
      de: 'Node two title DE',
    });

    // And every one of the Entry's Values is read, not the ten named above, so
    // a save that also wrote a language or a place the editor never had on
    // screen shows up. The changes are what was typed and chosen, each in
    // German, and the handle that followed the title.
    const changes: ValueChange[] = [
      { slug: 'title', content: 'Page title DE, typed again' },
      { slug: 'handle', content: 'page-title-de-typed-again' },
      { slug: 'tone', content: 'tone-3' },
      {
        sections: [{ slug: 'sections', at: 0 }],
        slug: 'teaser',
        content: 'Block teaser DE, typed again',
      },
      {
        sections: [
          { slug: 'sections', at: 0 },
          { slug: 'nodes', at: 0 },
        ],
        slug: 'style',
        content: 'ghost',
      },
    ];
    expect(after.values).toEqual(
      changes.reduce<Record<string, unknown>>(
        (values, change) => withValue(values, { ...change, language: 'de' }),
        stored.values
      )
    );

    // And the screen says the same: back in English every one of the four
    // reads as it was stored.
    await chooseLanguage(mainWindow, 'en');
    await expect(pageTitle).toHaveValue('Page title EN');
    await expect(pageHandle).toHaveValue('page-en');
    await expect(blockTeaser).toHaveValue('Block teaser EN');
    await expect(
      nodeStyle.getByRole('radio', { name: 'Primary' })
    ).toHaveAttribute('aria-checked', 'true');
    await expect(pageTone).toHaveText('Tone 1');
  });
});

test.describe('Deleting an Entry', () => {
  /**
   * The titles of the rows the list draws, in the order they stand in.
   *
   * Core answers a Collection's Entries in directory read order rather than any
   * sort, so where a row stands is read rather than assumed.
   */
  async function entryListOrder(page: Page, rows: number): Promise<string[]> {
    const read = async (): Promise<string[]> =>
      page
        .locator('[data-slot="entry-row"]')
        .evaluateAll((rows) =>
          rows.map(
            (row) =>
              row.querySelector('.truncate.font-medium')?.textContent?.trim() ??
              ''
          )
        );

    // Polled on how many rows the list is arranged to hold, because the rows
    // are drawn once the Collection and its Entries have been read. A list
    // still waiting for them draws no row at all, which a poll for a title
    // nothing is missing would answer as read, and a row without its title is
    // one that is still being drawn.
    await expect
      .poll(async () => (await read()).filter((title) => title !== '').length, {
        message: `All ${String(rows)} rows of the list show their title`,
      })
      .toBe(rows);

    return read();
  }

  test('deletes an Entry from its More menu and leaves the focus in the list', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
    });
    const created: Record<string, string> = {};
    for (const title of ['First', 'Second', 'Third']) {
      const entry = await createEntryViaIpc(mainWindow, {
        projectId: project.id,
        collectionId: collection.id,
        values: { title: stringValue({ en: title }) },
      });
      created[title] = entry.id;
    }

    await navigateToCollection(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    const [, middle = '', after = ''] = await entryListOrder(mainWindow, 3);
    await entryRow(mainWindow, middle).click();

    // The menu is named after the Entry it belongs to, and holds Delete named
    // after what one Entry of this Collection is called.
    await mainWindow
      .getByRole('button', { name: `More for ${middle}` })
      .click();
    await expect(
      mainWindow.getByRole('menuitem', { name: 'Delete Article' })
    ).toBeVisible();
    await mainWindow.keyboard.press('Escape');

    // Typed into and not saved, so what follows also says that the delete asks
    // nothing about the changes it leaves behind.
    await fillEntryForm(mainWindow, { Title: `${middle}, edited` });
    await deleteOpenEntry(mainWindow, {
      title: middle,
      entryName: 'Article',
    });

    // The editor is gone without a question about what was typed, which a
    // question would have held the navigation back from.
    await expect(mainWindow).toHaveURL(
      (url) =>
        url.hash === `#/projects/${project.id}/collections/${collection.id}`
    );
    await expect(
      mainWindow.locator('[data-slot="discard-changes-dialog"]')
    ).toHaveCount(0);
    await expect(mainWindow.getByText('No Entry chosen')).toBeVisible();

    // The Entry is gone from the list, from the number beside its name and
    // from the Collection's own count in the sidebar.
    await expect(entryRow(mainWindow, middle)).toBeHidden();
    await expect(mainWindow.locator('[data-slot="entry-row"]')).toHaveCount(2);
    await expect(
      mainWindow.getByRole('heading', { name: 'Articles 2' })
    ).toBeVisible();
    await expect(
      projectSidebar(mainWindow).getByRole('link', {
        name: /^Articles\s*2 Entries$/,
      })
    ).toBeVisible();
    await expect(
      mainWindow.getByText(`${String(created[middle])}`)
    ).toHaveCount(0);

    // The list keeps the focus: the row that took the deleted one's place has
    // it. Asserted on that row rather than on whatever has the focus, since
    // the document body answers for a focus that landed nowhere.
    await expect(entryRow(mainWindow, after)).toBeFocused();

    // The last row of the list has no row after it, so the one before it takes
    // the focus.
    const [first = '', last = ''] = await entryListOrder(mainWindow, 2);
    await entryRow(mainWindow, last).click();
    await deleteOpenEntry(mainWindow, { title: last, entryName: 'Article' });
    await expect(mainWindow.locator('[data-slot="entry-row"]')).toHaveCount(1);
    await expect(entryRow(mainWindow, first)).toBeFocused();

    // With the last Entry gone there is no row left, so the way to a new Entry
    // takes the focus, which is the last thing inside the list.
    await entryRow(mainWindow, first).click();
    await deleteOpenEntry(mainWindow, { title: first, entryName: 'Article' });
    await expect(mainWindow.locator('[data-slot="entry-row"]')).toHaveCount(0);
    await expect(
      mainWindow.getByRole('link', { name: 'Create Article' })
    ).toBeFocused();
  });

  test('reads the deleted Entry no more, and leaves no failed read behind', async ({
    mainWindow,
    electronApp,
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
    await expect(
      mainWindow.getByRole('heading', { name: 'Spring opening hours' })
    ).toBeVisible();

    // Every read Core takes from here on, so what the delete leaves in the
    // cache is read off what the app asked for rather than guessed at.
    await recordCoreCallProps(electronApp, 'core:entries:read');
    await deleteOpenEntry(mainWindow, {
      title: 'Spring opening hours',
      entryName: 'Article',
    });
    await expect(mainWindow.getByText('No Entry chosen')).toBeVisible();

    // The Entry that is gone is never read again: a read of it would answer
    // that its file is not there, which is a failed read of a screen the editor
    // has already left.
    const reads = await recordedCoreCallProps(electronApp);
    expect(
      reads.filter((props) => (props as { id?: string }).id === entry.id)
    ).toEqual([]);
    await expect(
      mainWindow.getByText("Desktop can't read this Entry.")
    ).toHaveCount(0);
    await expect(errorScreenTitle(mainWindow)).toBeHidden();
  });

  test('says at a deleted Entry’s address that it no longer exists', async ({
    mainWindow,
    electronApp,
  }) => {
    // Slow on purpose: a read of something that is gone is retried before it
    // gives up, see `READ_GIVES_UP`.
    test.slow();
    // Back after a delete reaches the address of something that is gone, which
    // says so rather than showing the Entry as if it still existed.
    await recordLogsViaIpc(electronApp);
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      name: { singular: { en: 'Blog post' }, plural: { en: 'Blog posts' } },
      slug: { singular: 'blog-post', plural: 'blog-posts' },
    });
    const entry = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: { title: stringValue({ en: 'Spring opening hours' }) },
    });
    // A second Entry, so the list beside the pane still holds a row.
    await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: { title: stringValue({ en: 'Winter opening hours' }) },
    });

    await navigateToEntryUpdate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      entryId: entry.id,
    });
    await deleteOpenEntry(mainWindow, {
      title: 'Spring opening hours',
      entryName: 'Blog post',
    });
    await expect(mainWindow.getByText('No Entry chosen')).toBeVisible();

    await goBack(mainWindow);

    // The address says the Entry is gone, and the way on is its Collection,
    // named by what somebody called it, which is where the delete already
    // landed.
    await expect(
      mainWindow.getByText('This Entry no longer exists.')
    ).toBeVisible({ timeout: READ_GIVES_UP });
    const back = mainWindow.getByRole('link', { name: 'Back to Blog posts' });
    await expect(back).toBeVisible();
    // The way out is not the page somebody is on, even though the list it
    // leads to is an ancestor of this address.
    await expect(back).not.toHaveAttribute('aria-current', 'page');

    // The list of Entries beside it stays, so the Entry that is left is one
    // click away, and nothing offers a retry that cannot work.
    await expect(entryRow(mainWindow, 'Winter opening hours')).toBeVisible();
    await expect(entryRow(mainWindow, 'Spring opening hours')).toHaveCount(0);
    await expect(
      mainWindow.getByRole('button', { name: 'Try again' })
    ).toHaveCount(0);
    await expect(
      mainWindow.getByText("Desktop can't read this Entry.")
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

    // And the way back leads where deleting it already landed.
    await back.click();
    await expect(mainWindow).toHaveURL(
      new RegExp(`#/projects/[^/]+/collections/${collection.id}$`)
    );
  });

  test('asks before it deletes, and Cancel reaches Core with nothing', async ({
    mainWindow,
    electronApp,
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
    // A second language, added after the Entry was written, and a Git
    // repository, so the dialog names both languages and the sync.
    await addProjectLanguageViaIpc(mainWindow, project, 'de');
    await setRemoteOriginUrlViaIpc(mainWindow, {
      id: project.id,
      url: 'https://example.invalid/autohaus.git',
    });

    await navigateToEntryUpdate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      entryId: entry.id,
    });
    await mainWindow
      .getByRole('button', { name: 'More for Spring opening hours' })
      .click();
    await mainWindow.getByRole('menuitem', { name: 'Delete Article' }).click();

    // The question names the Entry, and its one sentence the languages it goes
    // in and who it reaches.
    const confirm = mainWindow.getByRole('alertdialog');
    await expect(
      confirm.getByText('Delete Spring opening hours?')
    ).toBeVisible();
    await expect(
      confirm.getByText(
        'It goes in English and German, and for everyone on this Project once you sync.'
      )
    ).toBeVisible();

    // Cancel changes nothing, and reaches neither Core nor the channel in
    // front of it.
    await stubCoreRecord(electronApp, 'core:entries:delete');
    await confirm.getByRole('button', { name: 'Cancel' }).click();
    await expect(confirm).toBeHidden();
    expect(await recordedCoreCalls(electronApp)).toEqual([]);
    await expect(entryRow(mainWindow, 'Spring opening hours')).toBeVisible();
    await expect(mainWindow).toHaveURL(
      (url) =>
        url.hash ===
        `#/projects/${project.id}/collections/${collection.id}/${entry.id}/update`
    );
  });

  test('says the delete reaches this computer alone without a Git repository', async ({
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
    await addProjectLanguageViaIpc(mainWindow, project, 'de');

    await navigateToEntryUpdate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      entryId: entry.id,
    });
    await mainWindow
      .getByRole('button', { name: 'More for Spring opening hours' })
      .click();
    await mainWindow.getByRole('menuitem', { name: 'Delete Article' }).click();

    // Nobody else has this Project, so the sentence says where the Entry goes
    // from rather than naming a sync that cannot happen.
    const confirm = mainWindow.getByRole('alertdialog');
    await expect(
      confirm.getByText(
        'It goes in English and German, and from this Project on this computer.'
      )
    ).toBeVisible();
    await expect(confirm.getByText('once you sync')).toHaveCount(0);
  });

  test('keeps an Entry another Entry points at, and names each of them', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [textFieldDefinition(), referenceFieldDefinition()],
    });
    const target = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({ en: 'Spring opening hours' }),
        related: referenceValue(),
      },
    });
    const referrer = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({ en: 'Opening hours, in short' }),
        related: referenceValue(target.id, collection.id),
      },
    });

    await navigateToEntryUpdate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      entryId: target.id,
    });
    await deleteOpenEntry(mainWindow, {
      title: 'Spring opening hours',
      entryName: 'Article',
    });

    // The refusal takes the confirm's place rather than standing behind it,
    // and names each Entry that still points at this one by its own title.
    const refusal = mainWindow.getByRole('dialog');
    await expect(
      refusal.getByText('Could not delete this Entry')
    ).toBeVisible();
    await expect(
      refusal.getByText('Other Entries still point at this Entry')
    ).toBeVisible();
    await expect(refusal.getByRole('listitem')).toHaveCount(1);
    await expect(
      refusal.getByRole('link', { name: 'Opening hours, in short' })
    ).toBeVisible();
    // The row names the Entry alone, and no id of anything.
    await expect(refusal.getByText('Related')).toHaveCount(0);
    await expect(refusal.getByText(referrer.id)).toHaveCount(0);
    await expect(refusal.getByText(target.id)).toHaveCount(0);

    // Nothing was deleted, and the Entry is still in its Collection's list.
    await expect(entryRow(mainWindow, 'Spring opening hours')).toBeVisible();
    expect(
      await readEntryViaIpc(mainWindow, {
        projectId: project.id,
        collectionId: collection.id,
        id: target.id,
      })
    ).toMatchObject({ id: target.id });

    // The row's link opens the Entry to take the reference out of, and the
    // refusal is gone once it does, rather than standing over the Entry the
    // editor went to fix.
    await refusal
      .getByRole('link', { name: 'Opening hours, in short' })
      .click();
    await expect(mainWindow).toHaveURL(
      (url) =>
        url.hash ===
        `#/projects/${project.id}/collections/${collection.id}/${referrer.id}/update`
    );
    await expect(refusal).toBeHidden();
    await expect(
      mainWindow.getByRole('heading', { name: 'Opening hours, in short' })
    ).toBeVisible();

    // And it is gone for good rather than waiting behind the Entry it was
    // about: opening that Entry again from the list draws no dialog, because
    // nobody pressed its Delete a second time.
    await entryRow(mainWindow, 'Spring opening hours').click();
    await expect(
      mainWindow.getByRole('heading', { name: 'Spring opening hours' })
    ).toBeVisible();
    await expect(refusal).toBeHidden();
    await expect(
      mainWindow.getByText('Could not delete this Entry')
    ).toHaveCount(0);
  });

  test('says which Entry of a refused delete cannot be read, and names the rest', async ({
    mainWindow,
    electronApp,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [textFieldDefinition(), referenceFieldDefinition()],
    });
    const target = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({ en: 'Spring opening hours' }),
        related: referenceValue(),
      },
    });
    const referrer = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({ en: 'Opening hours, in short' }),
        related: referenceValue(target.id, collection.id),
      },
    });
    await recordLogsViaIpc(electronApp);
    // One Entry the Project holds and one it does not, which is what a refusal
    // naming an Entry deleted on another computer leaves.
    const referencing = (entryId: string): Record<string, unknown> => ({
      collectionId: collection.id,
      entryId,
      fieldSlug: 'related',
      via: 'reference',
      componentPath: [],
    });
    await stubCoreRejectWithType(
      electronApp,
      'core:entries:delete',
      'Conflict',
      { cause: [referencing(referrer.id), referencing(uuid())] }
    );

    await navigateToEntryUpdate(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      entryId: target.id,
    });
    await deleteOpenEntry(mainWindow, {
      title: 'Spring opening hours',
      entryName: 'Article',
    });

    // The row that cannot be read says so in its own place, the row beside it
    // still names its Entry, and neither takes the whole screen.
    const refusal = mainWindow.getByRole('dialog');
    const rows = refusal.getByRole('listitem');
    await expect(
      rows.filter({ hasText: "An Entry that can't be read" })
    ).toHaveCount(1);
    await expect(
      rows.filter({ hasText: 'Opening hours, in short' })
    ).toHaveCount(1);
    await expect(rows).toHaveCount(2);
    await expect(rows.filter({ hasText: /^Reading this/ })).toHaveCount(0);
    await expect(errorScreenTitle(mainWindow)).toBeHidden();
    // Nothing to open for what cannot be read.
    await expect(
      rows.filter({ hasText: "An Entry that can't be read" }).getByRole('link')
    ).toHaveCount(0);

    // And the read it could not make is in the log file, named after the dialog
    // it was made for, the way a pane's boundary writes one.
    const logged = (await recordedLogs(electronApp)).filter(
      (record) =>
        record.level === 'error' &&
        record.message.startsWith('Delete dialog read error')
    );
    expect(logged.length).toBeGreaterThan(0);
    expect(logged[0]?.source).toBe('desktop');
    expect(logged[0]?.meta['error.type']).toBe('NotFound');

    // A cause of another shape is read as no Entry at all, rather than as the
    // ones that happen to fit: a refused sync names the same fields plus the
    // target that is gone, and a kind a later Core adds names others again.
    await dismissDialog(mainWindow);
    for (const cause of [
      [{ ...referencing(referrer.id), targetKind: 'entry', targetId: uuid() }],
      [{ aShapeFromANewerCore: true }],
    ]) {
      await stubCoreRejectWithType(
        electronApp,
        'core:entries:delete',
        'Conflict',
        { cause }
      );
      await deleteOpenEntry(mainWindow, {
        title: 'Spring opening hours',
        entryName: 'Article',
      });

      // The sentence of the refusal stands, with no row below it.
      await expect(
        refusal.getByText('Other Entries still point at this Entry')
      ).toBeVisible();
      await expect(rows).toHaveCount(0);
      await expect(errorScreenTitle(mainWindow)).toBeHidden();
      await dismissDialog(mainWindow);
    }
  });
});
