# AGENTS.md

Guidance for AI agents and contributors working on `@elek-io/desktop`.

`@elek-io/core` handles file IO and git version control for elek.io Projects, a headless, git-backed CMS. It is published as a TypeScript library with Node, Browser, Astro and CLI entry points.

`@elek-io/desktop` uses `@elek-io/core` and provides a UI on top of that business logic, packaged with Electron as a cross-platform desktop application.

## Documentation

Documentation is split by what you are working on:

- [`contributing/`](./contributing/) - contributor and design docs for the desktop app: the Electron process architecture, the IPC security model, TanStack Query data loading, and the dynamic form system. Start at [`contributing/README.md`](./contributing/README.md). The desktop app ships packaged, not as an npm package, so these docs are never shipped and may link anywhere.
- **Core's behavior** is documented inside the `@elek-io/core` package itself. After `pnpm install`, read it under [`node_modules/@elek-io/core/docs/`](./node_modules/@elek-io/core/docs/index.md) (content export, the local API, API client generation, fields, storage layout, and more). This is the reference for anything the desktop app delegates to Core.
- To **contribute to Core** itself, use the [`@elek-io/core` repository](https://github.com/elek-io/core). Core's own contributor docs are not part of its published package, so they live only there.

Two rules follow:

- **Read before you change.** Before working on an area, read its doc first so you change behavior on purpose, not by guesswork. For desktop app behavior that is the matching doc in `contributing/`; for behavior that comes from Core, read Core's docs in the package.
- **Write after you change.** When you change desktop app behavior a user or contributor should know about, update the matching doc in `contributing/` in the same change. Changes to Core itself do not belong in this repo - make them in the separate [`@elek-io/core`](https://github.com/elek-io/core) repository and document them there.

## Commands

- `pnpm install` - install dependencies (use pnpm, not npm)
- `pnpm dev` - start the app in development with HMR (electron-vite)
- `pnpm start` - preview the built app (electron-vite preview)
- `pnpm build` - clean, build and package for the current platform (electron-vite then electron-builder)
- `pnpm build:unpack` - build without packaging, faster for local testing
- `pnpm build:win` / `pnpm build:mac` / `pnpm build:linux` - package for a specific platform
- `pnpm check-types` - type-check both processes with tsc, no emit (`check-types:node` and `check-types:web` cover one process each)
- `pnpm lint` - run eslint
- `pnpm i18n:extract` - write the message catalogs from the code, after adding or rewording a string
- `pnpm i18n:check` - fail when a catalog is out of step with the code, or a translation is missing
- `pnpm format` - format with prettier
- `pnpm check` - run lint, check-types, check-format and i18n:check together, the same set CI runs
- `pnpm test` - build the unpacked app, then run the Playwright E2E tests against it (`test:ui`, `test:debug` and `test:report` variants exist, `pnpm exec playwright test` skips the rebuild)
- `pnpm test:scripts` - run Node's own test runner over `scripts/`, the release scripts that take a version's notes out of the changelog, write a version and a published release to elek.io's download server, and serve a built version the way that server holds it. No build and no app, so it takes about a second

## Conventions

- Prefer a library's built-in feature over hand-rolled code.
- Avoid type casts. Shape the types so a cast is not needed.
- Keep comments short and put deeper detail in the docs. Avoid em-dashes and semicolons, use simple sentences for readability.
- Handle errors by type. When a handler catches some errors but not all, catch only the `CoreError` types you can act on in place and let the rest reach the root error boundary, which logs to Core. Never opt a whole mutation out with a blanket `throwOnError: false`. Two mutations handle every type, and each logs its failures explicitly to make up for the suppressed record: the report dialog's, because it can be mounted inside the error boundary's own fallback and so cannot rely on it, and the rows that add Assets, because one press runs one create per picked file off one mutation, whose error state is the last call's, so only the loop can answer a failure on the row it belongs to. See [`contributing/error-handling.md`](./contributing/error-handling.md).
- Where each failure is answered: a read that failed belongs to the pane it happened in, a failed write and a render error replace the whole view with the root error screen, and an expected `CoreError` type is answered in place. A read of the object an address names that Core answered with `NotFound` is the one exception: that address says the object no longer exists and links to its list, since no retry brings it back. A save Core refused because the Project sits off its `draft` branch is answered above the Save it was pressed on, in one sentence every save says the same way, since no field is wrong about it. The rows that add Assets answer it on the row whose file was not added, because one press there is one create per row, and the line above the button says how many of them were not added. A sync the editor started is answered in the sync dialog for the four types `lib/sync.ts` lists, in a toast with Retry once focus has moved on, and on the error screen for every other type. The reads a screen catches itself are a Project card's own, its check of the Git repository and its read of the Releases, each showing its failure as a state line and logged the way a pane's boundary does. Each card of the Projects page draws both, and the sidebar's card the check, because the sidebar reads the Releases above every pane as well. Others read the check alone: the Remove confirm of a Project's Settings, so it says that changes may be lost rather than that there are none, the change rows of a Project's Dashboard, so each row says whether it is synced, and the History, which groups its rows into Not synced and Synced while the check can tell and lists them without the groups where it cannot. Two more reads are caught that way: how many Entries use each Component, which the list of Components says in a row and whose failure the row says in the same place, since the Components themselves were read, and the objects a refused sync and a refused delete of an Entry named, whose failed read each row of those two dialogs says in its own place, so one object the Project no longer holds does not take the whole screen. See [`contributing/error-handling.md`](./contributing/error-handling.md) and [`contributing/renderer/loading-and-updating-data.md`](./contributing/renderer/loading-and-updating-data.md).
- Every word a person reads comes from the message catalog, in the renderer and in the main process. `pnpm lint` fails on one that does not, and `pnpm i18n:check` fails on a catalog out of step with the code. A string that reads the same in every language, such as a product name or a unit symbol, carries an `eslint-disable-next-line` with its reason. See [`contributing/renderer/internationalization.md`](./contributing/renderer/internationalization.md).
- Log an error with `errorLogAttributes` from [`shared/logError.ts`](./src/shared/logError.ts), never by hand, in either process. It writes the flat dotted `error.type`, `exception.*` names Core also uses, so one grep finds every stack in a log file. A log record must never carry mutation `variables` (an Entry's is the content the user wrote) or anything unclonable like the QueryClient, which would fail the structured clone and lose the record silently. An error whose own message carries content somebody wrote, as Milkdown's parser and serializer do, takes `errorLogAttributesWithoutMessage` from the same module instead, which leaves the message out and keeps the stack's frames only.

## Form invariants

Read these before touching any form. Each is enforced (a compile error, a lint error, or a test), so breaking one fails CI. Full detail, including the rationale, is in [`contributing/renderer/forms.md`](./contributing/renderer/forms.md). The registry and everything specific to user-defined fields are in [`contributing/renderer/dynamic-form-field-generation.md`](./contributing/renderer/dynamic-form-field-generation.md), and how a form is filled from its query is in [`contributing/renderer/loading-and-updating-data.md`](./contributing/renderer/loading-and-updating-data.md).

- Every form is an `AppForm` (the only place a `<form>` element is written; it owns `noValidate`, submit wiring, `stopPropagation`, the detached-button `id`, a blocked submit and the guard that asks before unsaved changes are lost).
- Every submit control is a `SubmitButton` (sets `type="submit"` and the form association structurally, and accepts none of `type`, `render`, `form`, `isLoading`, `disabled` and `onClick`).
- A failed submit is never silent. `AppForm` surfaces a validation error no mounted message covers and routes a post-await submit rejection to the root error boundary, and `FormActions` shows a refusal a `handled` map put on the form's root, above the button it was pressed on.
- A form that cannot be saved yet says why. While the page passes `blockedBy`, the reason stands below Save, Save is `aria-disabled` rather than `disabled` so it keeps its place in the tab order, and `AppForm` ignores the submit, so Enter in a field saves nothing either.
- A page form that edits something passes its own title as `unsavedChangesTitle` and asks before what was typed is lost. One dialog asks for leaving the page, closing the window, quitting and installing an update alike, the form's own Save never asks, and nor does a way out the page takes on purpose.
- Every list whose rows can be removed keeps the focus inside itself: the row that takes the removed one's place, else the one before it, else the control that adds one, else the list. One hook, `useListFocus`, answers that for every list in a form, so no form moves focus its own way.
- A form takes no edit while its own save runs. `AppForm` holds every field it draws read-only, rather than disabled, until the state the save brings back has arrived, so an edit typed in between cannot be dropped by the state that arrives.
- Every field is an `AppField`, the only thing that draws a label, a rule, a warning, the same Value in another language and an error, in shadcn's `Field`. A field with no form behind it uses the same shell through `FieldShell`, and one with no control at all, as the History's read Values are, takes `hasControl={false}` so its label points at no element. A field's `name` is typed against the form passed in, and no form views its form as something else.
- A Collection's and a Component's settings are one form with one Save, and the pane beside their fields is part of it. A field's settings are that type's own definition editor, bound into the page's form at the path the chosen definition sits at, so the preview follows each edit and the definition keeps the id Core matches it by.
- A form of generated fields edits one language at a time. One switch above the fields sets it, every field reads it from `useFormLanguage()`, and the language lives in the route's search params, see [`contributing/renderer/internationalization.md`](./contributing/renderer/internationalization.md#one-language-at-a-time).
- A field's rules come from Core: a generated field from its field definition, a hand-written one from the Core schema its `AppForm` is given. No form writes out a limit Core sets, and no input carries placeholder text, which a lint rule holds.
- Every form is built with `useAppForm` and filled from its query through `values` and `disabled`, never by calling `reset()` in an effect and never with a spread of the object it read. Each is a lint error otherwise.
- Everything the app knows about one field type lives in that type's folder under `components/fields/`. The registry is a mapped type over Core's `FieldType`, so a new Core type is a compile error until it has a folder, and nothing outside a folder branches on a field type or a value type.
- No control emits a native constraint attribute (`required`/`min`/`max`/`minLength`/`maxLength`); zod is the sole validator. The only exception is the range `Slider`'s value domain.
- No validator's own words reach a field. One zod error map, set once when the renderer starts, words every refusal zod raises through the catalog. A refusal Core worded itself is worded by the field type it lands on where that field holds a Value, and by the refusals of a Collection's, a Component's and a field definition's settings everywhere else. An issue code without words fails the type check, and one sentence stands for a refusal nothing knows, see [`contributing/renderer/forms.md`](./contributing/renderer/forms.md#the-words-a-refused-value-is-explained-in).
- By-type `CoreError` handling goes through `useAppMutation`, never a blanket `throwOnError: false`. Its suppression of the wrapper's toast and log is per handled type, not per mutation.

## Testing notes

- Playwright E2E tests live in `tests/` and run against the packaged app. See [`contributing/testing.md`](./contributing/testing.md) for how the fixtures, isolation and CI work. Run `pnpm test` to verify a change end to end, and make sure `pnpm check` passes before considering it done.
- Playwright is the app's only runner. Most specs drive the packaged app, and a few run in Node for what needs no window, see [`contributing/testing.md`](./contributing/testing.md). Verify behavior neither covers by running the app with `pnpm dev` and telling the user to exercise the affected flows.
- `scripts/` is the exception: the release scripts run under plain Node with no build and no dependency, so they are covered by `pnpm test:scripts` with Node's own runner. Each of them takes its bucket and its reads as arguments, so a test drives it without a network and without the AWS CLI. The same runner holds the configuration around those scripts: `electron-builder.yml`'s `publish` list, the step that writes a release build's notes into the update feed, the steps that update every file a person installs from a lower build of the same commit, the workflow jobs that hold the upload key, and the license id that `package.json` and `LICENSE` have to agree on. See [`contributing/releasing.md`](./contributing/releasing.md#where-a-release-is-served-from) and [`contributing/testing.md`](./contributing/testing.md#the-release-scripts).
- All Core file and git operations run in the main process and are reached from the renderer only through `window.ipc`. Exercise them through the running app, not in isolation.
