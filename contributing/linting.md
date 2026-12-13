# Linting

What `pnpm lint` reads, which rules Desktop adds on top of Core's rule set, which of Core's it turns off and why, and what the linter cannot see. The configuration is [`.oxlintrc.json`](../.oxlintrc.json) and [`eslint.config.mjs`](../eslint.config.mjs).

## Two linters, in this order

`pnpm lint` runs `oxlint && eslint`.

- **oxlint** carries the whole rule set. It reads every file of both processes and the tests.
- **eslint** runs after it, and only for the rules oxlint has no answer for: `no-restricted-syntax`, lingui's own set and `react/jsx-no-leaked-render`. [`linting.spec.ts`](../tests/specs/linting.spec.ts) reads the configuration back and fails on a rule added there that oxlint has.

`pnpm lint` is `oxlint && eslint`, so **eslint reports nothing until oxlint is green**. A form guardrail, an i18n selector or a leaked render stands unreported while one error of oxlint's does, and the run that follows the oxlint fix is the one that names it. Run `pnpm exec eslint` on its own to read eslint's half beside an oxlint error.

## The rule set is Core's

`.oxlintrc.json` is the rule set of `@elek-io/core`, copied, so one repository decides what a defect is and the others do not drift from it. That is the rules written out there, the `correctness` and `perf` categories on top, and a few rules of the `suspicious` category that catch bug classes rather than style.

Type-aware rules are on through `options.typeAware`, which runs them through `oxlint-tsgolint`, so no flag is needed on the command line. Core's reasoning for each layer is in [its own linting doc](https://github.com/elek-io/core/blob/main/contributing/linting.md). Only what this repository adds or turns off is below.

## What this repository ignores

`ignorePatterns` leaves out what no person wrote:

| Pattern                         | Why                                                                          |
| ------------------------------- | ---------------------------------------------------------------------------- |
| `node_modules/`                 | Other people's packages                                                      |
| `dist/`, `out/`                 | The built and the packaged app                                               |
| `.changeset/`                   | The changesets, which are markdown                                           |
| `.vite/`, `.tanstack/`          | The caches of the bundler and the router plugin                              |
| `src/renderer/routeTree.gen.ts` | Written by TanStack Router's plugin, which puts a blanket disable at its top |
| `*.config.ts`                   | Carried over from Core's own configuration, which ignores the same           |

`eslint.config.mjs` ignores the same paths apart from `node_modules/` and `*.config.ts`, which it never reads: no block of it names a file outside `src/` and `tests/`.

## What this repository adds

### Rules of the whole app

Each of these is a rule Core's set does not carry. Most of them ran in Desktop before oxlint did, through `@electron-toolkit/eslint-config-ts` rather than written out, so moving to oxlint is what wrote them down. `typescript/explicit-function-return-type` is the one that did not run: that package leaves it off, while [`renderer/theming-and-styling.md`](./renderer/theming-and-styling.md) named it as what asks every component for a return type, so it is on now with the four `allow` options this repository is written in. Two others read more than they did: `no-new-func` reads both processes rather than the main one, and `typescript/strict-boolean-expressions` fails rather than warns, as `typescript/no-explicit-any` does through Core's own set.

| Rule                                                                     | Why                                                                                                                                                                                                                                    |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `eqeqeq` with `{ null: 'ignore' }`                                       | A loose comparison hides a type confusion, while `== null` is the one shape that reads both `null` and `undefined`                                                                                                                     |
| `no-case-declarations`                                                   | A name declared in one case of a switch is in scope in every case after it                                                                                                                                                             |
| `no-duplicate-imports`                                                   | Two imports of one module hide which one a reader has to follow                                                                                                                                                                        |
| `no-empty`                                                               | A block with nothing in it is either a branch nobody finished or a condition nothing needs                                                                                                                                             |
| `no-empty-function` with `arrowFunctions`                                | A function body with nothing in it says nothing about why. An arrow is allowed, because a default handler that does nothing is written that way                                                                                        |
| `no-new-func`                                                            | `new Function` is `eval` under another name, which a renderer must never reach                                                                                                                                                         |
| `no-prototype-builtins`                                                  | A method of `Object.prototype` read off a value is the value's own key where the value carries one                                                                                                                                     |
| `no-regex-spaces`                                                        | Two spaces in a pattern read as one, so the count belongs in a quantifier                                                                                                                                                              |
| `no-useless-assignment`                                                  | A value written and then overwritten before anything reads it is a step somebody forgot to take out                                                                                                                                    |
| `preserve-caught-error`                                                  | An error thrown in place of a caught one carries its `cause`, so the first failure is still in the record                                                                                                                              |
| `typescript/consistent-type-exports`                                     | A type exported as a value keeps the module in the bundle                                                                                                                                                                              |
| `typescript/explicit-function-return-type` with the four `allow` options | A function says what it answers, rather than leaving a reader to infer it. An expression, a typed function expression, a higher order function and an immediately invoked one are allowed, which is what this repository is written in |
| `typescript/no-unnecessary-condition`                                    | A check that cannot be false says the types and the code disagree                                                                                                                                                                      |
| `typescript/promise-function-async`                                      | A function that answers a promise says so in its signature, so a caller cannot forget to await it                                                                                                                                      |
| `typescript/strict-boolean-expressions`                                  | A value that may be `null` or `undefined` is compared, not tested for truth. A plain string and a plain number are left alone                                                                                                          |
| `typescript/switch-exhaustiveness-check`                                 | A new member of one of Core's unions is a failure rather than a case nothing answers                                                                                                                                                   |

### The renderer's own rules

The `react` and `jsx-a11y` plugins are turned on for `src/renderer/**` alone, in an override, because every rule of theirs is about a component. A fixture of the test suite takes a callback named `use`, which `react/rules-of-hooks` reads as React's own `use` hook wherever the plugin runs.

| Rule                                                                                     | Why                                                                                                                                                                                                                          |
| ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `react/jsx-boolean-value` with `never`                                                   | A boolean prop is written as its own name                                                                                                                                                                                    |
| `react/jsx-curly-brace-presence` with `never`                                            | A string prop carries no braces around it                                                                                                                                                                                    |
| `react/jsx-key` with `checkFragmentShorthand`                                            | A list without keys redraws rows that did not change, a fragment's included                                                                                                                                                  |
| `react/exhaustive-deps`                                                                  | A hook that reads something it does not depend on reads a stale one. It arrives with the `correctness` category, and it fails now where it warned before                                                                     |
| `react/only-export-components` with `allowConstantExport` and the router's two factories | A module in the renderer that exports anything but a component loses its fast refresh, which fails now where it warned before. `createFileRoute` and `createRootRoute` wrap the route component and answer for it themselves |
| `react/rules-of-hooks`                                                                   | A hook called out of order breaks every hook after it                                                                                                                                                                        |
| `react/self-closing-comp`                                                                | A component with no children closes itself                                                                                                                                                                                   |
| `no-console`                                                                             | Every record goes to Core's logger over IPC, see [`error-handling.md`](./error-handling.md). The end-to-end fixture asserts a console-clean run                                                                              |
| `typescript/no-misused-promises` with `checksVoidReturn.attributes: false`               | An async handler in a JSX attribute is how a mutation is started from a control, so the rule reads every other void position and not that one                                                                                |

### The main process's own rules

| Rule         | Why                                                                                                                                          |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `no-console` | The same as the renderer's, with the two exceptions [`error-handling.md`](./error-handling.md) names, each carrying its own one-line disable |

`no-eval` needs no entry: Core's `correctness` category carries it, and `typescript/no-implied-eval` is written out in Core's own rules, so both hold for every file of both processes.

### The router's thrown redirect

`typescript/only-throw-error` takes `Redirect` from `@tanstack/router-core` through its `allow` option, rather than a disable per route. A route's `beforeLoad` sends a person on by throwing one, which is TanStack Router's own interface.

## What this repository turns off, and why

### In the tests

`typescript/no-unsafe-type-assertion` is off for `tests/**` and `**/*.test.ts`, as it is in Core. A fixture is built to a partial shape on purpose, and a spec knows more about what it read back than the compiler does.

### The React Compiler's rules

oxlint's `react` plugin carries the rules [eslint-plugin-react-hooks](https://www.npmjs.com/package/eslint-plugin-react-hooks) ships for the React Compiler, and its `correctness` category turns them all on. Four of them report a pattern this app writes on purpose and explains where it stands, so they are off until a change adopts the set as a whole:

| Rule                                | What it reports here                                                                                                                                                                                                                                                                                                                          |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `react/refs`                        | A ref read while rendering, in six files: `useKeptForm.ts` fills a form in the frame it first draws, `refused-change-dialog.tsx` keeps its rows while it closes, `markdown-editor.tsx` reaches its own surface, and `useFocusAfterDelete.ts:90`, `app-form.tsx:671` and `project-sidebar.tsx:451` each read one to place the focus or to draw |
| `react/set-state-in-effect`         | State set from an effect that reads an external system, in four files: the reduced-motion media query of `usePrefersReducedMotion.ts`, the month `date-picker.tsx` shows, `report-dialog.tsx`, and the rows of `useAddAssets.ts`                                                                                                              |
| `react/purity`                      | `new Date()` while rendering, which is the month a date picker opens on                                                                                                                                                                                                                                                                       |
| `react/preserve-manual-memoization` | One memo of the field definition editor the compiler cannot keep                                                                                                                                                                                                                                                                              |

Every other rule of that set stays on, because the app passes all of them, so nothing new of that kind gets in. `react/static-components` is among them: the three pages that declared their buttons inside their own render draw them as an element now, and the two components that are built from what a render read carry a line of their own saying so.

### One accessibility rule

`jsx-a11y/prefer-tag-over-role` is off. It asks for `<fieldset>` over `role="group"`, `<output>` over `role="status"`, `<a>` over `role="link"` and `<section>` over `role="region"`. Neither the `recommended` nor the `strict` preset of eslint-plugin-jsx-a11y carries it. Some of what it reports is a shadcn part in `components/ui/` that draws its own box, `breadcrumb.tsx`, `button-group.tsx`, `field.tsx`, `input-group.tsx`, `skeleton.tsx` and `spinner.tsx`. Most of it is the app's own: four of the forms in `components/forms/`, the fields of `components/fields/` that group their rows, both pickers, and the state lines of `history/read-field.tsx:227`, `change-list.tsx:421`, `entry-history.tsx:139`, `release-summary.tsx:190` and `error-details.tsx:146`. Every other accessibility rule oxlint has is on through the `correctness` category, apart from `jsx-a11y/anchor-ambiguous-text`, which that category does not carry and which the plugin's own presets leave off too.

A single line that needs an exception carries an `oxlint-disable-next-line` with its own reason instead of widening one of these.

## What eslint still runs

oxlint has none of these, so eslint keeps them and nothing else:

| Rule                                                                              | Why oxlint cannot run it                                                                                                                                                                                                                                            |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `no-restricted-syntax`                                                            | oxlint has no rule that takes a selector. It carries every form guardrail, the i18n selectors and the ban on branching on a field type, see [`renderer/forms.md`](./renderer/forms.md) and [`renderer/internationalization.md`](./renderer/internationalization.md) |
| `lingui/no-unlocalized-strings` and the rules beside it that keep a message whole | oxlint has no lingui plugin. Its own JavaScript plugins are marked alpha and hand a plugin no type information, which this rule reads each prop's type from                                                                                                         |
| `react/jsx-no-leaked-render`                                                      | oxlint has no rule of that name                                                                                                                                                                                                                                     |

eslint's configuration brings no rule set with it. It names typescript-eslint's parser and `projectService`, which is the type information the catalog guard reads, and then the rules in the table above.

Two things follow:

- A line that needs both linters silenced puts each directive on its own line, because each reads only the line below itself. Name the value in a `const`, suppress one rule there and the other above the line that uses it.
- eslint reports a disable directive that silences nothing, so a stale one is a warning rather than a thing nobody sees.

## What the linter cannot see

- **The specs declare the DOM they read.** `tests/` type-checks under the Node configuration, which carries no DOM lib, so `tests/global.d.ts` declares the element shape the specs read and the names Playwright writes its callbacks in. Without those names oxlint reports every read inside a `page.evaluate` callback as unsafe rather than as the missing name it is, see [`testing.md`](./testing.md). That configuration holds `src/main`, `src/preload` and `src/shared` beside `tests`, so those names are global for them as well, and `src/shared` sits in both projects: one of them there would mean the element shape of a spec in the one project and the real DOM type in the other.

## How to re-check

```bash
pnpm lint          # oxlint, then eslint, both must exit 0
pnpm check-types   # tsc for both processes, which oxlint does not replace
pnpm check         # both, plus the format check and the catalog check
```

`oxlint --fix` applies the autofixable subset. Run `pnpm format` afterwards, because some fixes leave spacing prettier then normalizes.

## See also

- [`renderer/forms.md`](./renderer/forms.md) - the form invariants `no-restricted-syntax` holds
- [`renderer/internationalization.md`](./renderer/internationalization.md) - the catalog guard and every exception it allows
- [`testing.md`](./testing.md) - the suite, and what the specs declare for themselves
