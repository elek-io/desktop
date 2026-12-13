import { createCompiledCatalog, getCatalogs } from '@lingui/cli/api';
import { getConfig } from '@lingui/conf';
import { setupI18n } from '@lingui/core';
import { expect, test } from '@playwright/test';
import { ESLint } from 'eslint';
import { execFile } from 'node:child_process';
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import type { ObjectType } from '@elek-io/core';

import { resolveAppLocale } from '../../src/shared/locale.js';

const run = promisify(execFile);
const root = path.resolve(import.meta.dirname, '../..');
const catalogPath = path.join(root, 'src/locales/en.po');
const germanCatalogPath = path.join(root, 'src/locales/de.po');

/**
 * The Lingui CLI's own entry, which `pnpm i18n:check` runs.
 *
 * Run through the same Node this test runs in rather than through `pnpm exec`,
 * because pnpm is a `.cmd` shim on Windows and Node refuses to spawn a batch
 * file without a shell. Resolved rather than written out, so it follows the
 * package instead of a path inside `node_modules`.
 */
const linguiCli = fileURLToPath(
  new URL('lingui.js', import.meta.resolve('@lingui/cli'))
);

/** The two rules that keep a string a person reads out of the code. */
const guards = ['lingui/no-unlocalized-strings', 'no-restricted-syntax'];

/**
 * What the catalog layer answers for, checked without the app.
 *
 * These run in Node rather than against the packaged build, because what they
 * pin is the seam between the code and the catalog: the lint rule that keeps a
 * literal out, the check that keeps the catalog in step with the code, and what
 * a second language does to the messages the components already carry. None of
 * it needs a window, and the suite's own runner is the one place to put them.
 */

/**
 * Runs the catalog check and answers with its exit code and output.
 *
 * A process that ran and failed carries its exit code as a number. Anything
 * else is the spawn itself failing, such as ENOENT or EINVAL, whose `code` is a
 * string: that is rethrown rather than reported as a non-zero exit, because an
 * assertion of "not zero" against a string passes while the check never ran.
 */
async function runCatalogCheck(
  args: string[]
): Promise<{ code: number; output: string }> {
  try {
    const { stdout, stderr } = await run(
      process.execPath,
      [linguiCli, ...args],
      {
        cwd: root,
      }
    );
    return { code: 0, output: `${stdout}${stderr}` };
  } catch (error) {
    const failure = error as {
      code?: unknown;
      stdout?: string;
      stderr?: string;
    };
    if (typeof failure.code !== 'number') {
      throw error;
    }
    return {
      code: failure.code,
      output: `${failure.stdout ?? ''}${failure.stderr ?? ''}`,
    };
  }
}

/**
 * The German catalog as one pair per message: the English the code is written
 * in, and the German it is read in.
 *
 * Both stand on one line each, which is how the `po` formatter writes them,
 * so a pair is read off the two lines rather than through a parser. The
 * catalog's own header is the one entry without an English message, and it is
 * left out.
 */
async function germanMessages(): Promise<{ id: string; german: string }[]> {
  const catalog = await readFile(germanCatalogPath, 'utf8');
  return [
    ...catalog.matchAll(
      /^msgid "((?:[^"\\]|\\.)*)"\nmsgstr "((?:[^"\\]|\\.)*)"$/gm
    ),
  ]
    .map((match) => ({ id: match[1] ?? '', german: match[2] ?? '' }))
    .filter((message) => message.id !== '');
}

/**
 * Every kind of object Core writes a change for.
 *
 * A `Record` of Core's own type, so a kind Core adds is a type error here until
 * the sentences of the History carry a variant for it.
 */
const OBJECT_TYPES: Record<ObjectType, true> = {
  project: true,
  collection: true,
  component: true,
  entry: true,
  asset: true,
  value: true,
  destination: true,
  contract: true,
};

/**
 * The first word of a sentence after `bumpReason` lowered its first letter,
 * which is the word the lowering can misspell.
 */
function openingWord(sentence: string): string {
  const lowered = `${sentence.charAt(0).toLowerCase()}${sentence.slice(1)}`;
  return lowered.split(/[\s,]/)[0] ?? '';
}

test.describe('The message catalog', () => {
  test('the lint rule refuses a user-facing literal outside the catalog', async () => {
    // Written to disk rather than linted from a string, because the renderer's
    // rules are type aware and the project service only knows a real file.
    const probe = path.join(root, 'src/renderer/components/linguiProbe.tsx');
    await writeFile(
      probe,
      [
        'export function LinguiProbe({ name }: { name: string }): React.JSX.Element {',
        '  return (',
        '    <div title="A tooltip nobody translated">',
        '      Some text nobody translated',
        '      <img src="/a.png" alt="An alt nobody translated" />',
        '      <button aria-label="A name nobody translated" />',
        '      <input placeholder="A placeholder nobody translated" />',
        "      {name === '' ? 'A sentence nobody translated' : null}",
        '      <span title={`A tooltip built around ${name}`} />',
        '    </div>',
        '  );',
        '}',
        '',
      ].join('\n')
    );

    try {
      const eslint = new ESLint({ cwd: root });
      const [result] = await eslint.lintFiles([probe]);
      const flagged = (result?.messages ?? []).filter((message) =>
        guards.includes(message.ruleId ?? '')
      );

      // One per surface the criterion names, by the line it sits on: `title`
      // and the JSX text on line 3, `alt` on 5, the accessible name on 6, the
      // placeholder on 7, a string in an expression on 8 and a `title` built
      // around a value on 9. Three are caught twice: `title` and `alt` by
      // Lingui's rule and by the selector that covers the attributes it lets
      // through on a native element, and the placeholder by the rule against
      // placeholder text as well, see
      // contributing/renderer/forms.md#placeholder-text.
      expect(flagged.map((message) => message.line).sort()).toEqual([
        3, 3, 5, 5, 6, 7, 7, 8, 9,
      ]);
    } finally {
      await rm(probe);
    }
  });

  test('a message the code uses and the catalog lacks fails the check', async () => {
    const probe = path.join(root, 'src/renderer/lib/catalogProbe.ts');
    await writeFile(
      probe,
      [
        "import { t } from '@lingui/core/macro';",
        '',
        'export function probe(): string {',
        '  return t`A message no catalog carries yet`;',
        '}',
        '',
      ].join('\n')
    );

    try {
      const failed = await runCatalogCheck(['check', 'sync', '--clean']);
      expect(failed.code).not.toBe(0);
      expect(failed.output).toContain('out-of-sync');
    } finally {
      await rm(probe);
    }

    // And the same check passes again once the probe is gone, so the failure
    // above was the probe rather than a catalog that was already stale.
    const passed = await runCatalogCheck(['check', 'sync', '--clean']);
    expect(passed.code).toBe(0);
  });

  test('a missing translation falls back to English, never to a message id', async () => {
    const config = getConfig({ cwd: root });
    const catalogs = await getCatalogs(config);
    const [catalog] = catalogs;
    expect(catalog).toBeDefined();

    const { messages: english } = await catalog!.getTranslations('en', {
      fallbackLocales: config.fallbackLocales,
      sourceLocale: config.sourceLocale,
    });

    // The test-only second locale, which carries no catalog of its own. That
    // is what every message of a language nobody has translated yet looks
    // like, and what the compiler has to fill. Read through the compiler's own
    // fallback chain rather than by copying the English messages in, which
    // would prove nothing about a gap. Adding a language is this file and
    // nothing else, which is why no component takes part in it.
    const { messages: fallenBack } = await catalog!.getTranslations('xx', {
      fallbackLocales: config.fallbackLocales,
      sourceLocale: config.sourceLocale,
    });

    // One sentence translated by hand on top, so the second language is not
    // only a copy of the first.
    const translatedSource = 'Could not create the Project';
    const translated = 'Das Projekt konnte nicht angelegt werden';
    const ids = Object.keys(english);
    const translatedId = ids.find((id) => english[id] === translatedSource);
    expect(translatedId).toBeDefined();

    // Every id the code uses is in the compiled catalog, filled from English,
    // rather than left out for the runtime to answer with the id.
    expect(Object.keys(fallenBack).sort()).toEqual(ids.sort());

    const { source: compiled } = createCompiledCatalog(
      'xx',
      { ...fallenBack, [translatedId!]: translated },
      { namespace: 'json' }
    );
    const { messages } = JSON.parse(compiled) as {
      messages: Record<string, string>;
    };

    const i18n = setupI18n();
    i18n.loadAndActivate({ locale: 'xx', messages });

    // The one translated sentence comes back in the second language.
    expect(i18n._(translatedId!)).toBe(translated);

    // Every other message comes back in English, and never as its id, which is
    // what the compiler's fallback to the source locale guarantees.
    const untranslated = ids.filter((id) => id !== translatedId);
    const asId = untranslated.filter(
      (id) => i18n._(id) === id && english[id] !== undefined
    );
    expect(asId).toEqual([]);

    // Compared on the messages that take no value, since one with a
    // placeholder or a plural renders rather than reading back as its source.
    const plain = untranslated.filter(
      (id) => english[id]?.includes('{') === false
    );
    expect(plain.length).toBeGreaterThan(100);
    for (const id of plain) {
      expect(i18n._(id)).toBe(english[id]);
    }
  });

  test('a language with no catalog of its own resolves to English', () => {
    // What the renderer does with the User's language and with the system's,
    // and what the main process does with the system's.
    expect(resolveAppLocale('en')).toBe('en');
    expect(resolveAppLocale('en-US')).toBe('en');
    expect(resolveAppLocale('de')).toBe('de');
    expect(resolveAppLocale('de-AT')).toBe('de');
    expect(resolveAppLocale('DE')).toBe('de');
    expect(resolveAppLocale('fr')).toBe('en');
    expect(resolveAppLocale('ZH')).toBe('en');
    expect(resolveAppLocale(null)).toBe('en');
    expect(resolveAppLocale(undefined)).toBe('en');
  });

  test('a message without its German fails the check', async (// No fixture of its own, since this runs the check rather than the app.
  // eslint-disable-next-line no-empty-pattern
  {}, testInfo) => {
    // What a message added without a translation looks like in the catalog:
    // extraction writes it with an empty one. The first German message stands
    // in for such a message, so this drives the check itself rather than a
    // copy of its rule.
    //
    // The copy with the gap in it, and the config that points the check at
    // it, are written into this run's own output folder rather than over the
    // catalog the app ships: a run killed in the middle of the check leaves
    // nothing behind in the working tree, where a commit could pick it up.
    const probe = testInfo.outputPath('catalog-probe');
    const german = await readFile(germanCatalogPath, 'utf8');
    const blanked = german.replace(/^msgstr "(?!")[^\n]*"$/m, 'msgstr ""');
    expect(blanked).not.toBe(german);

    await mkdir(probe, { recursive: true });
    await copyFile(catalogPath, path.join(probe, 'en.po'));
    await writeFile(path.join(probe, 'de.po'), blanked);
    const config = path.join(probe, 'lingui.config.mjs');
    await writeFile(
      config,
      [
        "import { formatter } from '@lingui/format-po';",
        '',
        'export default {',
        "  sourceLocale: 'en',",
        "  locales: ['en', 'de'],",
        '  catalogs: [',
        `    { path: '<rootDir>/{locale}', include: ['${root}/src'] },`,
        '  ],',
        '  format: formatter({ lineNumbers: false }),',
        '};',
        '',
      ].join('\n')
    );

    const failed = await runCatalogCheck([
      'check',
      'missing',
      '--config',
      config,
    ]);
    expect(failed.code).not.toBe(0);
    expect(failed.output).toContain('missing');

    // And the catalogs the app ships pass the same check, so the failure above
    // was the blanked message rather than a catalog that was already short of
    // one.
    const passed = await runCatalogCheck(['check', 'missing']);
    expect(passed.code).toBe(0);
  });

  test('every kind of object Core writes a change for carries its own German', async () => {
    // The sentences of the History name what was changed in one variant per
    // kind of object, so each language writes its own article and case for
    // each of them.
    const german = await readFile(germanCatalogPath, 'utf8');
    const sentences = [...german.matchAll(/^msgstr "([^"]*)"$/gm)]
      .map((match) => match[1] ?? '')
      .filter((sentence) => sentence.includes('objectType, select,'));

    // Six sentences: added, changed and deleted, each by you and by somebody
    // else.
    expect(sentences).toHaveLength(6);
    const kinds = Object.keys(OBJECT_TYPES).filter(
      (kind) => kind !== 'project'
    );
    for (const sentence of sentences) {
      for (const kind of kinds) {
        expect(sentence, sentence).toContain(`${kind} {`);
      }
      // ICU asks every select for one, and Core's kinds are the cases above
      // it, so nothing reaches it.
      expect(sentence, sentence).toContain('other {');
    }

    // A Project is named by the four sentences that can happen to one: nobody
    // adds a Project to itself, so its own first change says it was created.
    expect(
      sentences.filter((sentence) => sentence.includes('project {'))
    ).toHaveLength(4);
  });

  test('a reference chip without a label takes its word from the catalog', async () => {
    // A Milkdown node renders outside React, so each of the two reference
    // plugins reads the kind it points at through `i18n._` rather than through
    // a macro in a component. The catalog is what says it does: the message
    // carries the plugin as one of its sources. The German of one of them is
    // the same word, so nothing in the app can read that one wrong.
    const english = await readFile(catalogPath, 'utf8');
    const blocks = english.split('\n\n');

    for (const [word, plugin] of [
      ['Entry', 'entry-reference.ts'],
      ['Asset', 'asset-reference.ts'],
    ]) {
      const block = blocks.find((candidate) =>
        candidate.includes(`msgid "${word}"\n`)
      );

      expect(block, word).toBeDefined();
      expect(block, word).toContain(`markdown/plugins/${plugin}`);
    }
  });

  test('the German closes a relative clause one of those variants opens', async () => {
    // The German for a Contract is "das, was eine Website braucht", which
    // opens a relative clause, and German closes one with a comma before the
    // verb that follows it. Each of those sentences puts its verb after the
    // variant, so the comma belongs inside the variant. Rendered rather than
    // read, because the ICU source carries the comma the reader of the
    // sentence needs nowhere a check of the source alone would look.
    const messages = await germanMessages();
    const i18n = setupI18n();
    i18n.load(
      'de',
      Object.fromEntries(messages.map(({ id, german }) => [id, german]))
    );
    i18n.activate('de');

    const sentences = messages.filter((message) =>
      message.id.includes('objectType, select,')
    );
    expect(sentences).toHaveLength(6);

    for (const { id } of sentences) {
      for (const objectType of Object.keys(OBJECT_TYPES)) {
        const rendered = i18n._(id, { author: 'Mara Klein', objectType });

        expect(rendered, rendered).not.toMatch(
          /, was [^,]*? (braucht|brauchen) (?!,)\S/
        );
      }
    }
  });

  test('the German says Anzeigename where the English says a label', async () => {
    const messages = await germanMessages();

    // The word of a field's, a field group's and a select option's settings,
    // and of the line below the language switch. "Bezeichnung" reads too close
    // to "Beschreibung", the Description beside it in the same settings, so
    // the German is "Anzeigename" wherever it stands for a label. A
    // placeholder's name is wiring rather than a word, so a message that only
    // splices one in does not count, the way the English above reads them.
    const aboutLabels = messages.filter((message) =>
      /(?<!\{)\blabels?\b/i.test(message.id)
    );
    expect(aboutLabels.length).toBeGreaterThan(3);

    const named = aboutLabels.filter((message) =>
      /Anzeigename/.test(message.german)
    );
    expect(named.length).toBe(aboutLabels.length);

    const mistaken = messages
      .filter((message) => /Bezeichnung/.test(message.german))
      .map((message) => message.german);
    expect(mistaken).toEqual([]);
  });

  test('the German names no editorial team where the English says editors', async () => {
    const messages = await germanMessages();

    // The English says what editors do with a field, which German cannot
    // follow word for word: "Redakteure" is the gendered plural ci's rules
    // keep out, and "die Redaktion" is the team of a newsroom rather than
    // whoever is editing. So the German says what the field does instead, as
    // ci's neutral wording asks.
    const aboutEditors = messages.filter((message) =>
      /\beditors?\b/i.test(message.id)
    );
    expect(aboutEditors.length).toBeGreaterThan(10);

    const naming = messages
      .filter((message) => /Redaktion|Redakteur/.test(message.german))
      .map((message) => message.german);
    expect(naming).toEqual([]);
  });

  test('a deleted Entry, Collection, Component or Asset is said to be deleted, in both languages', async () => {
    const messages = await germanMessages();

    // One sentence per kind of object a Release can carry the deletion of.
    // Deleted is what is gone, and removed stays for what is taken out of
    // something that keeps it, such as a field of a Collection or a language a
    // Project no longer supports, so neither word stands in for the other.
    for (const object of [
      'A Collection',
      'A Component',
      'An Asset',
      'An Entry',
    ]) {
      const sentence = messages.find(
        (message) => message.id === `${object} was deleted`
      );
      expect(sentence, `${object} was deleted`).toBeDefined();
      expect(sentence?.german, sentence?.german).toContain('gelöscht');
    }

    // And nothing says of one of them that it was removed.
    const removed = messages
      .map((message) => message.id)
      .filter((id) =>
        /^(A Collection|A Component|An Asset|An Entry) was removed$/.test(id)
      );
    expect(removed).toEqual([]);
  });

  test('a Collection that holds one Entry is called a Collection, in both languages', async () => {
    const messages = await germanMessages();

    // Such a Collection holds one Entry and is a Collection like every other,
    // so no message gives it a kind of its own. Both groups of the sidebar say
    // what their Collections are, and nothing else needs another word.
    const otherName = messages
      .filter((message) =>
        /Single Entr|Einzel.Eintr/.test(`${message.id} ${message.german}`)
      )
      .map((message) => message.id);
    expect(otherName).toEqual([]);

    // The two words that say which group a Collection stands in, in both
    // languages, so this fails where one of them is dropped rather than only
    // where another word comes back.
    const group = messages.find((message) => message.id === 'With one Entry');
    expect(group?.german).toBe('Mit einem Eintrag');
  });

  test("a sentence a Release's reason splices opens with an article, in both languages", async () => {
    // `bumpReason` lowercases the first letter of the change that drove the
    // bump before splicing it into "This is a major Release, because
    // {change}.", so a sentence opening with a word its language capitalizes
    // on its own is misspelled there. German capitalizes every noun, which the
    // English the message is keyed by does not, so the German of each of these
    // sentences opens with an article as its English does.
    const source = await readFile(
      path.join(root, 'src/renderer/lib/release.ts'),
      'utf8'
    );
    // The tables that describe a change, and nothing else of the file, so no
    // other message is taken for a sentence the reason splices. A field's
    // sentence splices its slug in, which the catalog keys as {slug}.
    const tables = source.slice(
      source.indexOf('const PROJECT_CHANGES'),
      source.indexOf('export function describeReleaseChanges')
    );
    const ids = [...tables.matchAll(/(?:msg|t)`([^`]+)`/g)].map((match) =>
      (match[1] ?? '').replace(/\$\{slug\}/g, '{slug}')
    );
    // One per change Core reports, so a table this stops finding fails here
    // rather than passing on an empty list.
    expect(ids.length).toBeGreaterThan(30);

    // The words each language writes lowercase inside a sentence, which is
    // what lowering the first letter may leave. A sentence that needs another
    // one adds it here.
    const english = ['a', 'an', 'the'];
    const german = [
      'das',
      'der',
      'die',
      'den',
      'dem',
      'des',
      'ein',
      'eine',
      'einen',
      'einem',
      'eines',
      'einer',
    ];

    const messages = await germanMessages();
    for (const id of ids) {
      const message = messages.find((message) => message.id === id);
      expect(message, id).toBeDefined();
      expect(english, id).toContain(openingWord(id));
      expect(german, message?.german).toContain(
        openingWord(message?.german ?? '')
      );
    }
  });

  test('the English names a Collection and a Component as the domain words they are', async () => {
    const catalog = await readFile(catalogPath, 'utf8');
    const ids = [...catalog.matchAll(/^msgid "((?:[^"\\]|\\.)*)"/gm)]
      .map((match) => match[1] ?? '')
      .filter((id) => id !== '');

    // Both are concepts of elek.io wherever the app means one, so both are
    // capitalized, see ci's naming rules. A placeholder's name and a case of
    // an ICU select are wiring rather than words, so neither counts: a name
    // follows an opening brace, and a case is followed by one.
    const lowercased = ids.filter((id) =>
      /(?<![\w{])(collections?|components?)(?![\w}])(?! \{)/.test(id)
    );
    expect(lowercased).toEqual([]);
  });

  test('a counted sentence carries ICU plural rules, and no message is a bare placeholder', async () => {
    const catalog = await readFile(catalogPath, 'utf8');
    const ids = [...catalog.matchAll(/^msgid "((?:[^"\\]|\\.)*)"/gm)]
      .map((match) => match[1] ?? '')
      .filter((id) => id !== '');

    const plurals = ids.filter((id) => id.includes(', plural,'));
    expect(plurals.length).toBeGreaterThan(0);
    for (const id of plurals) {
      expect(id).toContain('one {');
      expect(id).toContain('other {');
    }

    // A message that is only a placeholder would be a sentence assembled in
    // the markup rather than held whole in the catalog.
    const bare = ids.filter((id) => /^\{[^{}]+\}$/.test(id.trim()));
    expect(bare).toEqual([]);
  });

  test('the words per Core error type come from the catalog', async () => {
    const catalog = await readFile(catalogPath, 'utf8');
    const source = await readFile(
      path.join(root, 'src/renderer/lib/coreErrorText.ts'),
      'utf8'
    );

    // Every type Core declares has a sentence, each held as a catalog message
    // rather than a plain string.
    const sentences = [...source.matchAll(/msg`([^`]+)`/g)].map(
      (match) => match[1] ?? ''
    );
    expect(sentences.length).toBeGreaterThanOrEqual(9);
    for (const sentence of sentences) {
      expect(catalog).toContain(sentence);
    }
    expect(source).not.toMatch(/Record<CoreErrorType, string>/);
  });

  test('a mutation carries its own two sentences, so one without them does not compile', async () => {
    const util = await readFile(
      path.join(root, 'src/renderer/queries/util.ts'),
      'utf8'
    );

    // Required rather than optional, which is what makes a mutation without
    // sentences of its own a type error.
    expect(util).toContain('  toasts: {');
    expect(util).not.toContain('toasts?:');

    // And nothing builds a toast from the call's method and object type any
    // more, which is what the sentences replaced.
    expect(util).not.toMatch(/toast\.(success|error)\([^)]*method/s);

    // Every mutation of the query layer supplies them.
    const options = path.join(root, 'src/renderer/queries/options');
    const files = [
      'apiOptions.ts',
      'assetOptions.ts',
      'cloudOptions.ts',
      'collectionOptions.ts',
      'componentOptions.ts',
      'entryOptions.ts',
      'projectOptions.ts',
      'releaseOptions.ts',
      'userOptions.ts',
    ];
    let mutations = 0;
    for (const file of files) {
      const source = await readFile(path.join(options, file), 'utf8');
      const declared = source.split('customMutationOptions({').length - 1;
      const withToasts = source.split('toasts: {').length - 1;
      expect(withToasts).toBe(declared);
      mutations += declared;
    }
    expect(mutations).toBeGreaterThanOrEqual(24);
  });
});
