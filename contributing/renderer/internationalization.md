# Internationalization

## Overview

elek.io is multi-language in two ways. The application UI is shown in the current user's language, and user-defined content (Collection and Entry values, labels, descriptions) is stored per language as a `TranslatableString`. A Project has a default language and a list of supported languages, and each user picks their own preferred language.

The set of language codes (`SupportedLanguage`) comes from `@elek-io/core`. The client maps each code to formatting and rendering behavior.

## Locales for dates (`loadLocale`)

[`lib/utils.ts`](../../src/renderer/lib/utils.ts) holds `localeLoaders`, a `Record<SupportedLanguage, () => Promise<Locale>>` that maps every Core language code to a dynamic import of its [date-fns](https://date-fns.org/) `Locale`. Two codes are remapped to a regional variant: `en` -> `en-US` and `zh` -> `zh-CN`. `loadLocale(language)` awaits the matching loader and caches the result, so each locale is fetched once.

The loaders are dynamic imports on purpose. date-fns ships a locale for every language, and importing all of them statically pulled roughly 400 kB into the renderer startup chunk even though only the active language is ever used. Code splitting keeps them out of that chunk and loads just the active locale at runtime.

Because the type is `Record<SupportedLanguage, ...>`, this map is still the single place that must stay in sync with Core. If Core adds a `SupportedLanguage`, this file fails to type-check until you add a loader for it here.

## Formatting datetimes (`formatDatetime`)

`formatDatetime` is provided by the [`UserProvider`](../../src/renderer/providers/UserProvider.tsx) and read through the `useUser()` (or `useProject()`) hook. It formats an ISO datetime string in the current user's locale using date-fns:

- `relative` uses `formatDistanceToNow(..., { addSuffix: true })` (for example "3 days ago")
- `absolute` uses `format(..., 'Pp')` (localized date and time)

It returns `{ relative: '-', absolute: '-' }` while the user data is still loading or when the datetime is `null`, so callers do not need to guard for those cases.

The user's locale is loaded on demand through `loadLocale`, so the first render after the user data resolves briefly formats with date-fns's en-US default until the locale chunk arrives, then re-renders in the user's locale.

```tsx
const { formatDatetime } = useUser();
const { relative, absolute } = formatDatetime({ datetime: entry.updated });
```

## The shortest words for how long ago (`formatRelativeShort`)

`formatRelativeShort` comes from the same provider and answers how long ago a moment was in the fewest words the User's language has for it, such as "2 min. ago" in English and "vor 2 Min." in German. It takes `Intl.RelativeTimeFormat` with `style: 'short'` rather than date-fns, which writes "less than a minute ago" in full, and picks the largest unit the distance fills.

It answers `null` under a minute, because every language words that as something other than a count, so the caller says it in a sentence of its own from the catalog. The sentence it goes into is one message with a placeholder, the same way `formatDatetime`'s relative words are:

```tsx
const { formatRelativeShort } = useProject();
const ago = formatRelativeShort(checkedAt);

return <span>{ago === null ? t`Checked just now` : t`Checked ${ago}`}</span>;
```

The one caller today is the sidebar's Project card, whose line that says when it last checked the Git repository has 206 px. See [loading-and-updating-data.md](./loading-and-updating-data.md#what-a-project-card-reads).

## Formatting field values (`formatInUserLocale`)

`formatInUserLocale` is provided by the same `UserProvider` and read through `useUser()` or `useProject()`. It takes a `Date` and a date-fns pattern and answers with the formatted string in the current user's locale. Like `formatDatetime`, it falls back to date-fns's en-US default until the user's locale chunk loads. Unlike `formatDatetime` it shows no `-` placeholder, because a stored field value always exists and should be displayed rather than hidden while the user data loads.

Which pattern a Value takes, and how its stored string becomes a date at all, is the field type's own answer and lives in that type's folder, see [dynamic-form-field-generation.md](./dynamic-form-field-generation.md). A date Value is stored as `YYYY-MM-DD` with no time or zone, so the `date` folder anchors it to local midnight before formatting, otherwise the shown day could shift by one in a negative UTC offset. A time Value is anchored to an arbitrary day for the same reason, and a datetime carries its own zone. A field hands each type's `renderValue` this formatter, so a stored `2026-07-09` reads as a localized date rather than as the raw ISO string wherever a Value is shown rather than edited: below a field whose Value is missing in the language on screen, in the rows of a refused field change, and in the History, where the two readings of a Value are what the change inside it is marked from, see [forms.md](./forms.md#a-value-that-is-read-rather-than-edited).

```tsx
// In a field type's folder, where the pattern belongs
listCell: ({ content, language, formatInUserLocale }) =>
  temporalCell({
    content,
    language,
    pattern: 'P',
    anchor: (value) => `${value}T00:00:00`,
    formatInUserLocale,
  });
```

## Translating content (`translateContent`)

`translateContent` is provided by the [`ProjectProvider`](../../src/renderer/providers/ProjectProvider.tsx) and read through `useProject()`. It takes a `TranslatableString` (a record keyed by language) and a `key`, and resolves a single string through a fallback chain:

1. the current user's language
2. the Project's default language
3. `en`
4. the `key` argument itself

The final step is important: when no translation exists in any of the above, it returns the `key` string as a visible placeholder, which signals that a translation is missing rather than rendering an empty string. Do not add your own redundant fallback on top of this.

```tsx
const { translateContent } = useProject();

const title = translateContent({
  key: 'collection.name.plural',
  record: collection.name.plural, // a TranslatableString
});
```

The chain itself lives in [`lib/translateContent.ts`](../../src/renderer/lib/translateContent.ts), and the provider only binds the two languages to it. A language a query has not answered yet is skipped rather than ending the chain, so a name resolves as soon as the record can answer it.

Outside the React tree there is no `useProject()`, and that is where a mutation's toast is built. [`queries/translateContentFromCache.ts`](../../src/renderer/queries/translateContentFromCache.ts) takes the same two languages out of the query cache instead, under the keys the providers read them from, and runs the same chain. That is how a toast names a Collection or a Component: by the words every screen names it by, rather than through a second chain that could answer differently. A delete reads the object out of its own cache entry, because the answer to a delete carries nothing. The toast is built before the mutation's own `onSuccess`, so what that handler writes to the cache cannot take the name out of the sentence. An Entry has no name to read, since Core stores none on it, so its toast names the kind of object.

## Seeding multi-language form state (`translatableDefault`)

When a form needs a `TranslatableString` field initialized for every supported language, use `translatableDefault` from [`lib/utils.ts`](../../src/renderer/lib/utils.ts) instead of building the record by hand:

```ts
import { translatableDefault } from '@renderer/lib/utils';

// { en: null, de: null, fr: null, ... } for every supported language
label: translatableDefault({
  supportedLanguages: project.settings.language.supported,
  defaultValue: null,
});
```

This is how the field definition forms initialize their `label` and `description` defaults. See [Dynamic Form Field Generation](./dynamic-form-field-generation.md) for the matching field-name convention (`...content.<language>`) that the translatable inputs rely on.

## One language at a time

A form edits one language, and one switch above its fields sets it for the whole
form rather than each field opening a dialog of its own.

- **The language lives in the route's search params**, checked with
  `validateSearch` against [`lib/entryLanguage.ts`](../../src/renderer/lib/entryLanguage.ts).
  So coming back to an Entry opens the language that was left open, a reload
  keeps it, and a link can name one. A code the Project does not support falls
  back to its default language rather than failing the route, and the switch
  replaces the address rather than pushing it, so the way back leads out of the
  Entry rather than through every language that was looked at.
- **A change of an Entry in the History takes the same switch and the same
  address.** It falls back to the language that changed rather than to the
  Project's default, which is what opens a change where the work was done, and
  Open Entry carries the language on screen into the editor.
- **Every field reads it from one context**, `useFormLanguage()`
  ([`hooks/useFormLanguage.ts`](../../src/renderer/hooks/useFormLanguage.ts)),
  which `EntryForm` provides. A translatable field binds `<path>.<language>`,
  and `shouldUnregister` stays off, so the Values of the languages that are not
  on screen are still in the form and a save keeps them.
- **Rebinding is all the switch does to a control.** It hands each field the
  other language's path and writes no Value, so a switch and a switch back with
  nothing typed leave the form as it was: Save stays off, leaving asks nothing
  and the stored Entry is untouched. A slug that follows other fields is the one
  control that writes a Value of its own, outside an event of the editor's, and
  it writes it only while the editor is typing in a field it follows, which is
  why a switch fills no slug and an empty one stays empty
  ([`fields/slug/control.tsx`](../../src/renderer/components/fields/slug/control.tsx)).
  What is typed or chosen after a switch reaches the language on screen alone.
  Both are driven in
  [`tests/specs/entries.spec.ts`](../../tests/specs/entries.spec.ts), against an
  Entry of every field type its Collection and its Components can hold, at the
  top level, in a section and in a list within that section, with a different
  Value per language wherever a Value has a language at all, bar the slug, which
  is written in one language alone, as translating one language before the other
  leaves it.
- **The switch marks each language that misses a required Value or holds a
  refused one**, with the warning mark ci draws and in words a screen reader
  hears. Which languages hold a refusal comes from `languagesWithErrors`
  ([`lib/formErrors.ts`](../../src/renderer/lib/formErrors.ts)): a translatable
  Value is bound at `<path>.<language>`, so the language of a refused Value is a
  segment of its path, whichever field and whichever section it sits in.
- **It is a row of segments while they fit and one dropdown otherwise**, which
  Nils decided on 2026-11-01 because Core supports far more languages than the
  318 px the editor is wide at the smallest window the app supports. Which of
  the two is on screen comes from measuring the row against the room it has, in
  [`components/language-switch.tsx`](../../src/renderer/components/language-switch.tsx),
  rather than from a number of languages written out there.

## The app's own words (Lingui)

Every word elek.io Desktop shows comes from one message catalog per language, English and German, read through [Lingui](https://lingui.dev). That covers the renderer and the main process, which shows the native box that says Desktop could not start. What stays in the code reads the same in every language and says so at the line it sits on: elek.io's own names and a third party's, a version marker, a keyboard shortcut's symbols, a language code and a file size's unit symbol.

| Piece                                                                                      | Where                                                      |
| ------------------------------------------------------------------------------------------ | ---------------------------------------------------------- |
| The locales the app carries, and which one answers for a language                          | [`shared/locale.ts`](../../src/shared/locale.ts)           |
| The catalogs and what activates one                                                        | [`shared/i18n.ts`](../../src/shared/i18n.ts)               |
| The English catalog, which the messages are written in                                     | [`src/locales/en.po`](../../src/locales/en.po)             |
| The German catalog                                                                         | [`src/locales/de.po`](../../src/locales/de.po)             |
| Which locales exist and where their catalogs live                                          | [`lingui.config.ts`](../../lingui.config.ts)               |
| The plugin that compiles a catalog and turns the macros into runtime calls, in both builds | [`electron.vite.config.ts`](../../electron.vite.config.ts) |

A message is identified by its English text: Lingui hashes the text into the id, so rewording the English asks for a new translation rather than leaving a stale one behind.

Name a language inside a sentence with `languageName` in [`lib/utils.ts`](../../src/renderer/lib/utils.ts), rather than with its code. It asks `Intl.DisplayNames` for the word in the locale the app is read in, so "German is missing 1 Value" reads as German in a German app and no language needs a catalog entry of its own. A language that is labeled rather than spoken about keeps its code, which is what ci draws in the switch above an Entry's fields.

### Adding a string

Write the macro, then run `pnpm i18n:extract`. Nothing else: the catalog is generated from the code, never edited by hand.

```tsx
import { Trans, useLingui } from '@lingui/react/macro';

function SyncButton({ label }: { label: string }): ReactElement {
  const { t } = useLingui();

  return (
    <Button aria-label={t`Sync this Project`}>
      <Trans>Sync</Trans>
    </Button>
  );
}
```

- **Text a person reads in the markup** is `<Trans>`. Wrap the whole sentence, inline tags and placeholders included, so it is one entry of the catalog.
- **Text that goes into a prop**, such as an accessible name, a `title`, an `alt` or a `placeholder`, is `` t`...` `` from `useLingui()`. The hook is what re-renders the component when the language changes.
- **Outside a component**, in the query layer or in the main process, `` t`...` `` comes from `@lingui/core/macro` instead and reads the active catalog when it is called.
- **A map of sentences at module scope** holds `` msg`...` `` descriptors, not strings, and renders each one with `i18n._()` where it is shown. A string there would be read before a catalog is active. [`lib/coreErrorText.ts`](../../src/renderer/lib/coreErrorText.ts) and [`lib/release.ts`](../../src/renderer/lib/release.ts) are the examples.
- **A map of functions** is the other way around that: each entry calls `` t`...` `` when it is asked, which reads the catalog at that moment rather than at module scope. That is what a sentence built around a value needs, and [`lib/refusedValueText.ts`](../../src/renderer/lib/refusedValueText.ts) and [`lib/fieldRules.ts`](../../src/renderer/lib/fieldRules.ts) are the examples.

### The words a refused Value is explained in

A validator writes English of its own, and none of it reaches a field. zod's
goes through one error map, [`lib/refusedValueText.ts`](../../src/renderer/lib/refusedValueText.ts),
which [`app.tsx`](../../src/renderer/app.tsx) installs once when the renderer
starts and which words every issue code through the catalog. Core's own, which
zod lets outrank every map, is worded by the field type the refusal lands on
where that field holds a Value, and through
[`lib/settingsRefusals.ts`](../../src/renderer/lib/settingsRefusals.ts) for a
refusal of a Collection's, a Component's or a field definition's own settings.
Either table is read when an issue is raised, so a language somebody switches
to reaches the next refusal. The whole mechanism is in
[forms.md](./forms.md#the-words-a-refused-value-is-explained-in).

Two things follow for the catalog. A sentence that counts something, such as how
many characters a field takes, is one `plural` message rather than a sentence
with a number spliced in, so each language picks its own forms. And the map is
read when an issue is raised rather than when it is installed, so a language
somebody switches to reaches the next refusal without anything being rebuilt.

### Adding a placeholder

A title, a name or a count is a placeholder inside the sentence, never a piece the sentence is assembled from. A word dropped into a sentence cannot be translated on its own, because a language that inflects it needs the whole sentence to do so.

```tsx
const { name } = project;

// One entry: "Project {name} saved"
toast.success(t`Project ${name} saved`);
```

Only a plain identifier may stand in a placeholder, which `lingui/no-expression-in-message` enforces: assign `object.property` or a function's result to a `const` first, so the catalog gets a named placeholder rather than a numbered one.

### Adding a count

A count uses ICU plural rules, so each language picks its own forms.

```ts
import { plural } from '@lingui/core/macro';

// "1 Collection" / "3 Collections", as one entry of the catalog
const reach = t`Saving reaches ${plural(count, {
  one: '# Collection',
  other: '# Collections',
})}`;
```

Where a sentence changes with something that is not a count, such as whether a Collection or a Component owns a field, write one message per case rather than splicing a phrase in.

**A number that is not a plural's own `#` goes through `i18n.number`.** ICU formats `#` inside a `plural` in the language the message is read in, and nothing else: a number beside a title, and a number spliced into a message as a plain `{argument}`, are rendered as they stand and would carry the grouping of the machine's own default. A German screen writes a thousand as "1.234", so both go through `i18n.number` first. `i18n` comes from `useLingui()` in a component and from `@lingui/core` in a plain function.

```tsx
const { i18n } = useLingui();

// "1,234" in English and "1.234" in German
<span className="text-muted-foreground">{i18n.number(count)}</span>;
```

It matters most where the same number is said twice. A row of the Project's navigation draws the number and hands a screen reader the plural message instead of it, so the two would disagree over a thousand. The places that draw one are the Project's navigation rows, the head of a page and of each list pane, the sections of the Projects page, the rows of a Release's changes and the Dashboard's facts, and `formatBytes` for the size of a file. The places that splice one into a sentence are a field's rules and the words a refused Value is explained in, both of which carry a bound an editor set and so a number that passes a thousand:

```ts
// "100 to 20,000 characters" in English and "100 bis 20.000 Zeichen" in German
const min = i18n.number(lowest);
const max = i18n.number(highest);
return [t`${min} to ${max} characters`];
```

The placeholder keeps the name the message was extracted with, so formatting one changes no message id, while renaming the number a `plural` counts does.

A number that identifies rather than counts stays as it is: a Release's version, which is three numbers of its own, and a position such as "Section 2 of 3", where a grouped thousand would read as a second number.

### How the main process reads the catalog

`@lingui/vite-plugin` runs in the main build as well as the renderer's, so main imports the catalog like any other module and the macros compile there too. That is why `@lingui/core` is a `dependency` rather than a `devDependency`: the main bundle externalizes its imports. `@lingui/react` stays a `devDependency`, because only the renderer imports it and the renderer is bundled. See [build-and-packaging.md](../build-and-packaging.md#the-rule-for-dependencies-vs-devdependencies).

Main's one string is the box shown when the app could not start. It takes the **system's** language through `app.getLocale()`, because nothing read a User at that point and Core may be what failed.

### Which language a screen is read in

| While                                                    | The language comes from                            | Activated in                                                                          |
| -------------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------- |
| No User exists yet, which is Welcome and the first start | The computer, as Chromium's one application locale | [`app.tsx`](../../src/renderer/app.tsx), from `navigator.language`                    |
| A User exists                                            | That User                                          | [`UserProvider`](../../src/renderer/providers/UserProvider.tsx), from `user.language` |
| The app could not start at all                           | The computer                                       | [`main/index.ts`](../../src/main/index.ts), from `app.getLocale()`                    |

- `navigator.language` in the renderer and `app.getLocale()` in the main process are Chromium's same application locale, and `resolveAppLocale` is the one rule both go through, so the native box and the first screen cannot disagree. A spec sets it with Electron's `--lang`.
- The first start creates its User with the language the screen is already read in, so a computer set to German gets a German User without anything to switch, and one set to a language Desktop carries no words for gets `en`, which is what the user menu offers.
- The language a User carries wins over the computer's from then on, because `UserProvider` activates it and keeps it there. It only follows the computer again while there is no User to read.
- Both places set `lang` on the document to the locale that **answered** rather than the language asked for: a language Desktop carries no catalog for shows English, so that is what a screen reader has to be told. `UserProvider` leaves it alone until a User has answered, so the language the first screen set stands meanwhile.

### Adding a language, and keeping one complete

1. Add its code to `locales` in [`lingui.config.ts`](../../lingui.config.ts) and to `appLocales` in [`shared/locale.ts`](../../src/shared/locale.ts).
2. Run `pnpm i18n:extract`, which writes `src/locales/<code>.po`.
3. Translate that file and add it to `catalogs` in [`shared/i18n.ts`](../../src/shared/i18n.ts).

No component changes. The user menu offers every locale of `appLocales`, each named in its own language.

A message a catalog does not carry shows English, because `lingui compile` fills a locale's gaps from the source catalog, which is also why a message id can never reach a screen. That fallback is a safety net rather than a way to ship a language half translated: `pnpm i18n:check` fails on a message any locale is missing, so a string added without its German is a red check rather than an English word in a German screen. Run `pnpm i18n:extract` after adding one and fill in the new `msgstr` of every catalog.

German follows ci's rules for German: the informal "du", neutral wording with no gender symbols, the German domain words, and the German date format, which date-fns answers for from the User's locale. Its numbers follow [Adding a count](#adding-a-count): a count inside a sentence through ICU, and one drawn on its own through `i18n.number`.

Two things are worth knowing before a German message is reworded:

- **A sentence that is built around a counted phrase is worded in that phrase.** The switch above a form says what a language is missing as "German, missing 1 Value", with the count coming in as one `plural` message. German agrees its verb with the count, which the sentence around the phrase cannot do, so the German `plural` carries the verb ("1 Wert fehlt", "2 Werte fehlen") and the sentence around it only places it. The phrase is used in that one sentence, see [`components/language-switch.tsx`](../../src/renderer/components/language-switch.tsx).
- **A sentence that splices in a phrase of its own needs every case of it.** What a change of the History happened to is one `select` per kind of object inside the sentence rather than a phrase assembled before it, so each language writes its own article and case for a Collection, an Entry and the rest, see [`lib/changeSentence.ts`](../../src/renderer/lib/changeSentence.ts).

### The checks

| Command             | Fails when                                                                   |
| ------------------- | ---------------------------------------------------------------------------- |
| `pnpm lint`         | A string a person reads sits in the code rather than the catalog             |
| `pnpm i18n:check`   | A catalog is out of step with the code, or a locale is missing a translation |
| `pnpm i18n:extract` | Never. It writes the catalog from the code                                   |

`pnpm check` runs both of the first two. The lint rule is `lingui/no-unlocalized-strings`, configured in [`eslint.config.mjs`](../../eslint.config.mjs) with every exception it allows and the reason for each, plus `no-restricted-syntax` selectors for what it lets through:

| It lets through                                                 | Covered by                                                                |
| --------------------------------------------------------------- | ------------------------------------------------------------------------- |
| The attributes of a native element it does not blacklist        | A selector per attribute, `title` among them                              |
| A pane's name, which arrives under the prop name a field uses   | A selector on `Pane`'s `name`                                             |
| Everything inside a `<Select>`, which it reads as its own macro | A selector per Select part, for its words, its `items` map and its labels |
| The message `setError` puts below a field                       | A selector on that call's `message`                                       |
| A string under `key` or `name`, which is wiring                 | A selector that refuses sentence case there                               |
| The text of a native dialog nested in an options object         | A selector for a `dialog` call's descendants                              |

Each of those comes in two shapes where it can, the plain string and the braces around a string or a template, since a sentence built around a value is a string outside the catalog too. A single line that genuinely holds no text carries an `eslint-disable-next-line` with its own reason.

Two conventions follow from that table, because a selector cannot tell wiring from words on its own:

- Words an item in a list shows go in a `label` of their own. `key` and `name` are what React and react-hook-form key and address an item by, so the guard exempts them and the words would ride along.
- A select's options carry their words twice, once as the item's own markup and once in the `items` map the closed trigger reads. Both come from the catalog.
