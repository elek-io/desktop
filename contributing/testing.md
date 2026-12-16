# E2E Testing

The client is tested end to end with [Playwright](https://playwright.dev/docs/api/class-electron) driving the packaged Electron app. Playwright labels its Electron support experimental, but it is the best fit for this project. It runs over the Chrome DevTools Protocol, Microsoft tests VS Code through the same path, and breakages with new Electron versions have historically been fixed within days. The main alternative, [WebdriverIO's electron service](https://webdriver.io/docs/desktop-testing/electron), is listed first in [Electron's testing docs](https://www.electronjs.org/docs/latest/tutorial/automated-testing) and would be the fallback if Playwright's Electron support ever goes away. Only the small launch surface in the fixture is Playwright-Electron specific, so the specs themselves would port.

Almost everything below is about E2E tests, and [the release scripts](#the-release-scripts) have a runner of their own. Some specs run in Node rather than against a window, because what they pin is a seam no window can show: the one between the code and the message catalog ([`i18n-catalog.spec.ts`](../tests/specs/i18n-catalog.spec.ts)), the compile and lint errors the field registry promises ([`field-registry.spec.ts`](../tests/specs/field-registry.spec.ts)), the compile error a misspelled field name in a Collection's or a Component's settings is ([`form-typing.spec.ts`](../tests/specs/form-typing.spec.ts)), what a form reads off a Core schema ([`field-rules.spec.ts`](../tests/specs/field-rules.spec.ts)), which keys a form that edits something starts from ([`form-values.spec.ts`](../tests/specs/form-values.spec.ts)), which refusals an Entry's fields can produce ([`refusal-words.spec.ts`](../tests/specs/refusal-words.spec.ts)), whether a Value the app reads as holding nothing is one Core refuses ([`missing-values.spec.ts`](../tests/specs/missing-values.spec.ts)), which of a Project's languages a refusal marks in the switch above an Entry's fields ([`form-errors.spec.ts`](../tests/specs/form-errors.spec.ts)), the compile error a cause Core refuses a sync for is until it has a sentence ([`sync-causes.spec.ts`](../tests/specs/sync-causes.spec.ts)), which navigations the leave guard counts, including the search-only change a language switch makes ([`leave-guard.spec.ts`](../tests/specs/leave-guard.spec.ts)), which feed a release build and every other build ask for an update and which updater asks for a password ([`update-feed.spec.ts`](../tests/specs/update-feed.spec.ts)), and what one write leaves in a cached list ([`list-merge.spec.ts`](../tests/specs/list-merge.spec.ts)). None of that needs the app, and Playwright is the only runner the app has, so they live in the same suite. Such a spec imports a module that pulls in no React: `@tanstack/react-query` and `sonner` bring the DOM library into the Node configuration, where Playwright's own element types then fail, so the module under test keeps its run-time imports to none, as [`lib/assetFile.ts`](../src/renderer/lib/assetFile.ts) and [`queries/listMerge.ts`](../src/renderer/queries/listMerge.ts) do. A test that runs the project's own type check takes `test.slow()`, because one run of it takes seconds of a test's 30 second budget and a CI runner is slower than a development machine. A spec that drives the app still takes the `electronApp` fixtures.

The suite covers each object type end to end (Projects, Collections, Components, Entries, Assets, User) plus the cross-cutting surfaces: navigation and breadcrumbs, empty states, history and diffs, git sync, Releases, persistence across a reload, the window and its panes, the root error boundary and not-found route, the main process security policy, the IPC guards, the local API, the message catalog and accessibility. `tests/specs` is the map, and each spec's name says what it pins.

New tests are written where a change lands rather than from a standing list. What earns one is the desktop app's own responsibility (see [What a desktop test verifies](#what-a-desktop-test-verifies)): a flow that drives Core, a failure the UI has to surface, or a form invariant that would otherwise regress silently. Build the shared helper in `tests/helpers` before its first consumer, and extend an existing helper rather than inlining a second copy of a UI drive.

## Running tests

Tests run against the unpacked build in `dist`. The test scripts build it first, so they always test the current code:

```sh
pnpm test           # build unpacked, then run all tests
pnpm test:ui        # build unpacked, then open Playwright's UI mode
pnpm test:debug     # build unpacked, then run with the Playwright inspector
pnpm test:report    # open the HTML report of the last run
```

When iterating on test code only, skip the rebuild by invoking the runner directly:

```sh
pnpm exec playwright test
```

The release scripts have a runner of their own, which needs neither a build nor the app:

```sh
pnpm test:scripts     # Node's own test runner over scripts/
```

CI does the same, since its build step already produced the packaged app. Note that reruns inside UI or debug mode also do not rebuild, only the initial invocation does.

## How many tests run at once

Several, each in a worker process of its own. A local run takes Playwright's default of half the machine's cores, and `--workers=<n>` sets another number. CI passes each runner its own count, see [CI](#ci):

```sh
pnpm exec playwright test --workers=2
```

Nothing has to be held apart for that. Each test launches its own app against data directories of its own, keyed by the test, its retry and its copy under `--repeat-each`, writes its temporary files under its own output path, and is pointed at a closed port for Cloud, or at a stub on a port the OS picked (see [How the fixtures work](#how-the-fixtures-work)).

Two kinds of spec do share something, so the config holds each kind apart:

- The specs that read or write the app's own source run in the `source` project, which has one worker. Each of them writes a probe file under `src` and then runs the project's own type check, lint or catalog check over all of it, so two of them at once would read each other's probe. The project carries no `dependencies`, so a failed app spec does not skip them, and it stands first in the list, so its chain runs beside the app's specs rather than after the last of them. **A probe file under `src` is named after what it probes and ends in `Probe.ts` or `Probe.tsx`.** The specs of the `app` project run beside this chain, and two of them walk the app's own sources, so one of those walks reads a file that is gone as empty by that name alone and throws on every other file it cannot read, see `readAppSource` in [`tests/helpers/checks.ts`](../tests/helpers/checks.ts).
- `error-boundary.spec.ts` and `local-api.spec.ts` run their own tests in order, through `test.describe.configure({ mode: 'default' })` at the top of the file. The first clears the computer's clipboard and reads back what the app copied there, and the second holds a port by its number.

A new spec that takes something the whole computer holds, such as the clipboard, a port by its number or a file under `src`, goes into the file of the spec that already takes it, or into a project of its own with one worker as the `src` specs have, rather than being given a wait. `mode: 'default'` reaches no further than its own file, so two files that each carry it still run beside each other and still take the same clipboard or port.

A test that fails only while others run is read by its own log, and `--repeat-each` tells a collision apart from a wait the test itself is missing. Every copy of a test gets data directories and a Chromium profile of its own, so a copy that fails beside its own copies shares nothing with them, and what it needs is a wait, in that spec or in its helper. Fewer cores than the machine has make it show sooner, which `taskset -c 0,1` gives on Linux.

```sh
pnpm exec playwright test --project=app tests/specs/i18n.spec.ts --repeat-each=10 --workers=5 --retries=0
```

## Why the packaged build

Playwright's own Electron examples launch the source entry with the bundled dev binary, `electron.launch({ args: ['main.js'] })`. This project launches the packaged build instead. That is a deliberate choice. It runs what users actually run, so the tests cover the Content Security Policy, the custom `elek-io-local-file:` protocol and the electron-builder output layout, none of which a source launch exercises.

The cost is that tests only see a change after a rebuild, which is why the `pnpm test` scripts build first and CI builds before the suite. Iterating on test code alone with `pnpm exec playwright test` reuses the existing build (see [Running tests](#running-tests)).

Launching a packaged build shapes the fixture in two ways that differ from the Playwright examples:

- It finds the built executable with `parseElectronApp` from `electron-playwright-helpers` and passes it as `executablePath`, instead of relying on the dev binary in `node_modules`. This is the only reason that dependency is here.
- It passes no main script argument. A packaged build bundles and loads its own entry, so the argument is unnecessary. It was also a suspect in a Windows launch hang, so it is left off on purpose.

## How the fixtures work

Specs live in `tests/specs` and import `test` from [`tests/fixtures/electronApp.ts`](../tests/fixtures/electronApp.ts) instead of `@playwright/test`. The fixtures provide:

- `electronApp` launches the unpacked build for the current platform from `dist`.
- `mainWindow` is the app's first window as a Playwright `Page`.

The launch does a few important things:

- **Isolation**: each test gets its own empty data directories under `test-results`, so tests never touch real user data and always start clean. Two stores are redirected: Core's project data via the `ELEK_IO_DATA_DIR` environment variable, which Core reads at startup (see Core's usage docs), and Electron's own userData (the Chromium profile, localStorage and caches) via Chromium's `--user-data-dir` launch switch, which Electron honors without any test-only code in the app. An earlier version redirected the OS home directory instead, but on Windows a redirected `USERPROFILE` stalls Electron's boot before Chromium starts, so these two targeted redirects are both cleaner and avoid that hang.
- **No test reaches elek.io Cloud**: a sent report lands in whichever Cloud it reaches, dev included, so a test that reached one would file a report there on every run. Every launch sets `ELEK_IO_CLOUD_URL` from the `cloudUrl` fixture, which is a closed loopback port by default. A send is refused at once and Core maps it to `PreconditionFailed`, the failure the report dialog is built to survive, so `reports.spec.ts` asserts it without a server or a network. A spec that needs Cloud to answer imports `test` from [`fixtures/cloudStub.ts`](../tests/fixtures/cloudStub.ts) instead, which points `cloudUrl` at a local stub. The stub validates each report against Core's own `reportRequestSchema`, records it, answers `201 { id }` like Cloud, and can be told to refuse with a status (`report-delivery.spec.ts`). The variable wins over the dev API that every build outside CD would otherwise talk to (see [Which elek.io Cloud a build talks to](./build-and-packaging.md#which-elekio-cloud-a-build-talks-to)).
- **No E2E spec asks elek.io's download server for an update**: a build that is not a release asks no feed unless `ELEK_IO_UPDATE_URL` names one, see [build-and-packaging.md](./build-and-packaging.md#which-feed-a-build-asks-for-an-update). The install checks of a release run start a release build, which asks `https://download.elek.io/desktop` once and installs nothing. A spec about updates imports `test` from [`fixtures/updateStub.ts`](../tests/fixtures/updateStub.ts), which sets the variable to a local stub of the feed through the `launchEnvironment` fixture, and to nothing where a spec names no feed. The stub serves a feed that names a file for every kind of install, and that file, records every request with its headers, and can hold the download back.
- **Which updater an update spec runs on Linux**: electron-updater picks it by the file `package-type` in the build's `resources`, which electron-builder writes into the unpacked build too, for each `.deb`, `.rpm` and `.pacman` it packages. So each test launches a hard-linked copy of the unpacked build through the `launchExecutable` fixture, in which that file says what the spec's `packageType` asks for: nothing by default, which electron-updater takes for an AppImage, or `deb`. The fixture points `APPIMAGE` at a file of the test's own, because electron-updater updates an AppImage only while that variable names it, so a spec there sees the file replaced and the update started. It also puts the cache electron-updater downloads into under the test's own directory, through `XDG_CACHE_HOME` and `LOCALAPPDATA`, so no test touches a real install's update. Windows downloads the same way but cannot start the stub's file, so the install itself is checked on Linux only.
- **Short data paths**: `testDataDirs` in the fixture puts those two directories under a short hashed path (`test-results/d/<hash>`) instead of the test's own long-named output folder. The hash is taken over the test's title, its retry and its copy under `--repeat-each`, so a relaunch finds the same directories and two copies of one test never share any. Core runs git inside `<dataDir>/projects/<uuid>`, and on Windows a `git show <rev>:<path>` in the history diff resolves that arg against the project dir and overflows the 260-char MAX_PATH once the path gets deep. The long test-title folder tips CI over the limit, so the short hash keeps every test's project path well under it. Because these dirs sit outside `testInfo.outputPath()`, Playwright's `preserveOutput` does not sweep them, so the fixture removes a passed test's dirs itself and leaves a failed test's in place for the artifact. The same teardown destroys every window before it closes the app, because a window holding changes nobody saved refuses to close until the question in it is answered and nothing that closes an app from the outside can answer one, see [forms.md](./renderer/forms.md#leaving-unsaved-changes). `relaunchApp` goes through the same `closeApp` for that reason. A future Core that enables `core.longpaths` lifts the 260-char limit, and this can move back under `testInfo.outputPath()`.
- **`ELECTRON_RUN_AS_NODE` is removed**: Electron based terminals like the one in VSCode set it, which would turn the launched app into a plain Node process and fail the launch with `Process failed to launch!`.
- **An installed app instead of the unpacked build**: `ELEK_IO_INSTALLED_APP` holds the path of an installed executable, and the launch uses it instead of the unpacked build in `dist`. The install checks and the update checks set it after they installed one of the files a release offers (see [CI](#ci)), so the same launch and the same specs drive what a person downloaded. Each of them sets it for its own step alone, so every other step and every run outside CI stays on `dist`.
- **One device pixel per CSS pixel**: the launch passes `--force-device-scale-factor=1`, because every size a spec reads is a CSS pixel at 100% zoom, from the smallest window the app supports to a focus ring's 2 px offset. On a display that reports a fractional scale, as a HiDPI laptop does, Chromium snaps each of them to whole device pixels, so the window keeps 1169 by 562 where `resizeWindow` asked for 1168 by 560 and an outline offset of 2 px computes to 1.91. CI runs at 1x, so without the switch the suite is green there and red on the machine it was written on. A spec that wants to measure a scaled window has to set the factor itself.

Playwright disables the Chromium sandbox on Linux itself (it adds `--no-sandbox` unless `chromiumSandbox: true`), so unpacked builds without the SUID sandbox helper run fine on GitHub's Ubuntu runners without the fixture passing anything. An installed app is the one case where the fixture does pass `chromiumSandbox: true`, because its package brought what the sandbox needs, and because an app that starts unsandboxed is exactly what an install check has to catch. `app-initialization.spec.ts` therefore asserts, for an installed app only, that the main process runs without the `no-sandbox` switch. A launcher can add that switch on its own, which is why the assertion reads the running process instead of trusting the launch.

A `ViaIpc` seed can run immediately after the window opens because the main process registers its IPC handlers before it loads the renderer (see the Application Lifecycle section in [`overview.md`](./overview.md)). An earlier ordering registered them after the load, so a seed racing that gap flaked with "No handler registered"; fixing the order in the app removed the race for the suite and for real launches, so no test-side readiness wait is needed.

When a test passes, the `mainWindow` fixture asserts that no console errors or warnings occurred and runs an axe accessibility scan, which does not assert on violations yet until the existing ones are resolved. The scan uses axe legacy mode, since otherwise axe opens a blank aggregation page via `context.newPage()`, which Electron does not support. Both checks are skipped when the test already failed, so they do not bury the real failure.

That console assertion is strict by default, so a spec that legitimately provokes console output can opt out per message with the `allowedConsoleErrors` fixture option. It holds a list of `patterns` (strings or RegExps); before asserting, the teardown drops every collected error or warning that includes one of the string patterns or matches one of the RegExp patterns, and asserts only the remainder is empty. A spec opts in with `test.use({ allowedConsoleErrors: { patterns: [/expected copy/, 'other expected'] } })`, scoped to that spec (or `describe`). The default is `{ patterns: [] }`, so every existing spec stays strict and unchanged, and an opt-in list should stay tight so unrelated regressions still fail. The patterns live behind a `patterns` object key rather than as a bare array on purpose: Playwright reads an array-valued option override as its own `[value, options]` fixture tuple when the second element is an object, so a bare `[/a/, /b/]` would silently collapse to its first element, while an object override never can.

The hatch was added for the root error-boundary spec (P2-09b), but that spec turned out not to need it: in the packaged (production React) build the boundary is console-clean. [`app.tsx`](../src/renderer/app.tsx) installs its own `onCaughtError`, which replaces React's default caught-error `console.error`, and the app routes its own error logging over IPC to the main process (`core:logger:error`), not the renderer console. **That is why all three React root handlers (`onUncaughtError`, `onCaughtError`, `onRecoverableError`) are defined even where the body is thin: dropping one hands that surface back to React's `console.error` and breaks this assertion.** So a boundary takeover, whether from a failed route read or a failed UI mutation, emits nothing to the renderer console. The hatch therefore stands ready for a spec that provokes non-React console output (a third-party widget warning, a CSP notice), not for the error boundary. Do not opt a not-found or error-boundary spec into it just because it renders an error surface, since that would mask a real regression.

Per-route assertions now opt in ahead of that fixture-wide check via `expectNoAxeViolations(page)`, in `accessibility.spec.ts`. Each entry carries an `arrange` that seeds what the route needs and returns the hash, with the name of the Project a route is inside, so a route inside a Project can be enforced. Such a route is scanned once the Project is read and its card has settled. Until the Project is read, a screen that needs it draws nothing, which a scan reads as a page with no heading and no main landmark. Once it is read, the card checks the Project's Git repository, and Sync and Check now fade in when the check answers, which a scan caught mid-fade reads as too little contrast. Every enforced route enforces every rule, `color-contrast` included, so a nameless button, a missing label or a pair of colors that misses WCAG 2.2 AA there fails a test. The same helper also scans an open dialog, which is how the Release dialog's controls are held to having accessible names. More routes join as they are cleaned, and once every route is clean the `@todo` fixture-wide assertion replaces the opt-in list.

## The release scripts

[`scripts/`](../scripts/) takes the release notes of a version out of the changelog, writes a built version and a published release to elek.io's own download server, and serves a built version the way that server holds it, see [releasing.md](./releasing.md#where-a-release-is-served-from). Those scripts run in the jobs that hold the upload key and in the containers of the update checks, none of which install a dependency, so they are plain ESM JavaScript on Node's built-ins and the AWS CLI, and they are tested with Node's own runner rather than Playwright.

Each one takes what it reaches as an argument: a `bucket` with a `put`, and for the publish a `fetchTo` that reads one file from the server onto disk. So a test drives the whole decision without a network, without the AWS CLI and without a bucket, and `main()` is the only place the real ones are built.

What the tests pin is what a release must never get wrong: the key each file takes, that a feed points at the version folder its files are in, that a build missing a file writes nothing and names every missing one, that a pre-release reaches no stable address, that a version which is no version reaches no folder at all, that the notes of a version are its section of the changelog and nothing else, that a feed keeps the notes the build wrote into it as they were, and that the feed an update check serves holds the addresses a publish writes and nothing else.

A refusal names every problem of the kind it is about rather than the first one, because an operator reads it once and then fixes everything it lists: every file the build does not hold, every file the server does not hold whole or cannot be read at all, every feed written for another version, and every name in a feed that no file of a release has.

The same runner also holds the configuration around those scripts, in [`scripts/release-configuration.test.mjs`](../scripts/release-configuration.test.mjs): that `publish` in [electron-builder.yml](../electron-builder.yml) names elek.io's own server first, which is the address a build bakes into `app-update.yml`, that no job naming the `download` environment installs a dependency or runs an action beside GitHub's own, that `package.json`'s `license` names the id [LICENSE](../LICENSE) names, which a build passes to fpm for the `.deb`, the `.rpm` and the `.pacman`, that a release build writes its notes where electron-builder reads them before it packages and checks that its feeds carry them, and that every file a person installs is updated to from a build of the same commit which no upload can reach, whose output folder and the one of this version `files` in [electron-builder.yml](../electron-builder.yml) both leave out of the app the other build packages, see [the update checks](#the-update-checks). Nothing else in the suite holds them. A build takes the first `publish` entry and the license field as given, and the workflow files are read by GitHub alone.

The shared workflow runs `pnpm test:scripts` on every platform it builds on, next to `pnpm run check`, because a path behaves differently on Windows.

## What a desktop test verifies

All business logic, validation, file IO and git live in `@elek-io/core`, a separate library with its own test suite. Core validates tightly, so a corrupt file should never be written. The desktop suite does not re-verify Core's output, and the same assertion should not be written on both sides of the Core and desktop seam.

A desktop test covers only the desktop app's own responsibilities:

- It drives Core correctly, so the right form maps to the right IPC call with the data the user entered.
- Whether Core threw or not is observed. Success shows through the UI as a redirect, the rendered result or a success toast. Failure shows through the UI as an error surface, or for a guard with no UI path through the IPC call rejecting.
- The UI reflects Core's result, so created, updated and deleted state renders and Core's errors are surfaced.

A desktop test does not assert Core's on disk file contents or location, exact commit trailers or message format, or Core's validation and error codes. Those belong to Core's own tests. In practice: prefer UI assertions for UI driven flows (create a Project, then see its card in the list), observe a bare throw or no-throw for guard paths, and do not read `project.json` or inspect commit trailers.

When a mutation handles some `CoreError` types in place and lets the rest propagate (the default, see [`error-handling.md`](./error-handling.md)), assert both sides of that split. Drive the handled `type` and assert its in place surface, the reason specific dialog, and where practical drive an unhandled failure and assert it reaches the root boundary instead of that dialog. Asserting only the handled path lets a regression back to a blanket `throwOnError: false` pass unnoticed, since the in place assertion still holds.

Follow the arrange, act, assert split. Arrange preconditions over IPC (the `ViaIpc` helpers, see the naming convention below) since that is fast and does not depend on unrelated UI. Act through the UI for the flow under test. Assert on the surface that proves the desktop app's responsibility, usually the UI.

## Writing tests

A spec that has to observe the main process rather than the window takes the `electronApp` fixture and replaces something there, which is what the `stubCore*` helpers do. One of them replaces a channel to record that it was called, `stubCoreRecord`, which is how a spec says something never reached Core at all. Three more read instead of replace: `tests/helpers/window.ts` asks for a window size and reads back what the window manager gave, `tests/helpers/log.ts` records what the app writes to Core's logger, which is the only way to observe logging since a log file is Core's, and `tests/helpers/external.ts` records what the app asks the system to open, so a link that leaves the app is asserted without a browser. The last two keep their records in the main process, declared in `tests/global.d.ts`.

Two channels are wrapped rather than replaced, because the app still has to answer them. `stubCoreRejectWithTypeOnce` in [`tests/helpers/ipc.ts`](../tests/helpers/ipc.ts) refuses one call and leaves every call after it to Core, which is how a flow that has to fail and then go through is driven, such as a sync the Project card holds as a failure until a later one succeeds. `recordUnsavedChangesClaims` in [`tests/helpers/window.ts`](../tests/helpers/window.ts) records every claim the window makes over `electron:window:setUnsavedChanges` and hands the app's own answer back, and `waitForUnsavedChangesClaim` waits until one of them arrived. The main process decides whether to hold a close on that claim, which is on its way while a spec goes on, so a close or a quit driven right behind the typing can be taken before the claim is. Then it is correctly not held and the window goes with what was typed in it, which is a spec failing on its own arrangement rather than on the app. Wrapping needs the handler the app registered, which no public API hands back and `removeHandler` drops for good, so the one Electron internal that holds it is declared in [`tests/electron-internals.d.ts`](../tests/electron-internals.d.ts).

A spec that waits on a clock of the app's own takes the window's clock instead of real time, with Playwright's `page.clock`. The Project card's check, which runs again every three minutes, is driven that way: the clock is installed before the Project is opened, so time keeps flowing while the app loads and nothing in it gets stuck, and `fastForward` then passes those three minutes in one step. Nothing in the app is changed for it, so what the spec drives is the app's own timer.

`waitForProjectCard` from [`tests/helpers/navigation.ts`](../tests/helpers/navigation.ts) waits until the card names the Project. A spec waits for it, or for something else that stands only once the Project is read, such as Sync, before it scrolls or focuses anything of the sidebar, before it reads the sidebar in more than one step, and before it scans a route inside a Project, since axe reads the page one rule at a time. Until the Project is read, the sidebar stands on a skeleton card with the search and the whole navigation below it, so a row a spec looks for can already be there. React replaces the whole sidebar once the read lands. A scroll or a focus made before then is lost with the skeleton, and the new navigation starts at the top. A box Playwright was asked for comes back `null` when the element it found is replaced before it is measured, and two measures taken on either side of that moment compare two sidebars whose cards differ in height. An assertion that retries, such as `toBeVisible`, does not flake on it, since it reads again until it holds. Nor does a single `evaluate` of what both sidebars draw the same, such as the rows and the search, since it reads the document in one task, which React cannot replace the sidebar in the middle of. The number on a row comes from a read of its own, such as a Collection's Entries counted, so a spec that measures a row with its number waits for the number too. Core runs Git for the Project's read, one command at a time, so on a slow machine such as the Windows runner the read can land in the middle of a spec.

A spec that saves through the UI and then boots fresh, with `navigate` or `reloadWindow`, waits for the save to come back first, such as for its toast. The click returns before Core has written anything, and the boot throws away the renderer the save would have answered, so a boot that reads before the write lands shows what was there before. A Project's update runs Git before it writes, one command at a time, so on a slow machine such as the Windows runner its write can land after the boot has read.

Reusable page interactions belong in `tests/helpers` as plain functions that take the `Page` first. Prefer role and label based locators over CSS selectors, and auto-retrying assertions like `toHaveURL` over one-shot reads, since route redirects happen client side. `getByLabel(text, { exact: true })` addresses form fields, including the translatable ones, since their inputs carry the label association. Scope it to an open dialog (`dialog.getByLabel(...)`) to disambiguate a label that also appears on the page behind it.

Because the suite is end to end, a helper drives the UI by default and its name carries no marker (`createProject`, `fillProjectForm`). A helper that reaches Core directly over IPC instead is suffixed `ViaIpc` (`setUserViaIpc`, `createProjectViaIpc`), so the faster path, which bypasses the renderer and its query cache, stands out at a glance. Only mark the data verbs that could go either way (create, update, delete, set). A verb that already implies the UI (`fill`, `reload`, `navigate`) or an assertion helper stays unmarked.

The `ViaIpc` helpers reach Core by wrapping `window.ipc` in a `page.evaluate` call. `window.ipc` is globally typed through `src/index.d.ts`, but specs type-check under the Node config which has no DOM lib, so `window` is declared once in `tests/global.d.ts`. There is no generic `ipc(page, path)` helper, since a string path cannot be typed without a cast. Write a small typed wrapper per operation instead.

The `tests` folder is type-checked by `pnpm check-types:node` under the strictest settings. That config resolves modules with `nodenext`, so relative imports need explicit `.js` extensions, which Playwright resolves to the `.ts` files. `pnpm lint` also applies the type-aware ESLint rules to `tests`, so `no-floating-promises` flags an unawaited assertion, which type-checking alone does not catch.

### Every screen and dialog at the smallest window

[`tests/helpers/screens.ts`](../tests/helpers/screens.ts) lists every screen of the app and every dialog it opens, each with the route it stands on and how to reach it. [`window.spec.ts`](../tests/specs/window.spec.ts) walks that list at the smallest window the app supports, in English and in German, and reads each stop with `layoutFaultsIn` from [`tests/helpers/window.ts`](../tests/helpers/window.ts). What it holds the app to is what the design asks of every screen: nothing collides or runs out of the box that would hide it, and a cut title ends in an ellipsis. Its doc comment says what is read and what is not, such as an invisible pointer target that reaches past its control on purpose. A walk takes `test.slow()`, because one pass over the whole app is more than a test's own budget.

A stop names its buttons and headings in English, and `appWordsIn` turns them into the German ones through the message catalog, so a reworded button cannot leave the walk looking for words nothing says anymore. A field's own label is content rather than a word of the app, so the list carries both of those itself. Two tests keep the list whole. One compares its routes with the router's own tree in `routeTree.gen.ts`, which means a route added to the app fails the suite until a walk opens it or the list puts it down as one no walk of a Project opens, such as a layout route or an index route that redirects. A dialog has no address of its own, so the other reads the places `DialogContent` and `AlertDialogContent` are written under `src/renderer` and holds them against `DIALOGS_THE_APP_DRAWS`, which names the stop that opens each one.

What the smallest window is was measured with [`minimum-window-probe.spec.ts`](../tests/specs/minimum-window-probe.spec.ts), which walks the same list at one size after another, in both languages and both themes, and steps the window down in 8 px. It writes each size as it reaches it, so a run cut short by the clock has still said every size it got to, and each side ends in one of three ways, which its last line names: a screen that stops holding, a size the window itself will not take, or the floor that the smallest laptop screen the design names leaves. It is no guard, so it stays out of the suite behind `MINIMUM_WINDOW_PROBE`, and it is run on its own when the design asks for the number again:

```sh
MINIMUM_WINDOW_PROBE=1 pnpm exec playwright test minimum-window-probe
```

### Accessibility as a testing contract

An element a test drives must expose a proper accessible role and name, so a role and name locator finds it. When an interactable has no accessible name (a bare icon button, an icon-only toggle), fix the source rather than reaching for a brittle structural locator. Give it an `sr-only` label or an `aria-label`, mirroring the icon buttons of an Asset's pane in [`asset-pane.tsx`](../src/renderer/components/asset-pane.tsx) (`aria-label={t`More for ${fileName}`}`, which names each of them with the Asset it is about). One fix serves screen-reader users and stable tests at once, and it chips away at the axe violations blocking the fixture's deferred assertion. This is how the language-chip remove button became `getByRole('button', { name: 'Remove en' })`.

The switch above an Entry's fields is the same kind of fix. Each of its segments shows a language's code and says the language's word, and what it is missing, for a screen reader, so `getByRole('button', { name: /^DE\b/ })` finds one and `name: 'DE German, missing 1 Value'` reads what it says. `chooseLanguage` in [`tests/helpers/entry.ts`](../tests/helpers/entry.ts) drives it either way it is drawn, the row of segments and the dropdown a Project with more languages than the row holds gets, and waits for whichever one the form drew. `fillEntryForm` fills a per-language record through it, which is what replaced the per-field translations dialog. A row of the list of Entries is found by the title it shows, with `entryRow`, since a row's own name runs its title, when it last changed and whatever badge it carries.

## What has to be checked by hand

A native dialog is drawn by the system, so no test can type in one or read what
it shows. A spec asserts what the app asked the dialog for, through
`stubFileDialog`'s record (`lastSaveDialogOptions`, `lastOpenDialogOptions` in
[`tests/helpers/dialog.ts`](../tests/helpers/dialog.ts)), and the panel itself
is checked by hand once per platform after a change to what the app asks for.

**Save a copy of an Asset**, from the pane beside the Assets grid. Add an Asset
whose name is not the file's own, so the offered name and the picked file's name
differ, then press Save a copy and read the panel before saving:

| Platform | What to check                                                                                                                                                                                                                                         |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| macOS    | That the name field holds the Asset's name with its extension, once and whole, whether the panel draws the extension in the field or hides it behind its own setting, and that no format chooser stands below it, since the dialog carries one filter |
| Windows  | That the name field holds the same name, and that the type dropdown offers that one type                                                                                                                                                              |
| Linux    | That the name field holds the same name, and that the filter above the file list is the Asset's own type                                                                                                                                              |

On every platform, check that the file is saved where it was picked, under
the name the panel showed, and that the toast says the Asset was saved to
the computer.

## CI

[One shared workflow](../.github/workflows/build-and-check-installers.yml) builds and checks. [CI](../.github/workflows/ci.yml) calls it on every pull request with the E2E suite on, and [CD](../.github/workflows/cd.yml) calls it before it uploads anything into a release draft, with the E2E suite off and `MAIN_VITE_IS_RELEASE` on. Nothing is built twice inside one run, and a release is checked by the definition the pull request already proved.

Each job runs `pnpm run check` and `pnpm test:scripts` before it builds, so a release script that is wrong fails on the pull request rather than on the runner that writes a release.

It builds and then runs the tests on the same four platforms as Core (Linux, Windows, macOS on Intel and ARM). Linux has no display server on the runners, so the tests run under `xvfb-run`. The Playwright HTML report is uploaded as an artifact for every run that ran the suite. When a test fails the raw `test-results` folder is uploaded too, which holds each failed test's Core data directory plus a runner-level trace on the retry (the step timeline, stdio and attachments). Playwright does not record screenshots or videos for Electron windows, nor DOM or network in the trace, since those come from its built-in browser fixtures, which these tests do not use.

### How many tests at once each runner takes

Each platform runs as many tests at once as its own runner takes before the suite stops getting faster. The count stands beside the runner's name in [the shared workflow](../.github/workflows/build-and-check-installers.yml)'s matrix, since it belongs to the runner rather than to the suite, and both test steps pass it to Playwright as `--workers`. The comment above the counts names the run they were measured on.

macos-15 runs one test at a time, so it gives no evidence that tests do not collide. macos-15-intel is what covers that on macOS.

Measure a runner again once it changes, with two commits on the branch at hand:

1. Turn the test step into one step per count, `--workers=1` up to one above the runner's core count, each with `--retries=0 --reporter=line`, an `--output` folder of its own, `continue-on-error: true` and a `timeout-minutes` of its own, so a count that hangs leaves the ones behind it their time. Raise the job's cap to hold all of them, inside GitHub's limit of six hours for a job. Every count belongs in one job on one runner, which keeps the swing between runners out of the comparison. Nothing else is pushed to the branch while the run is going: the workflow's `concurrency` cancels the superseded run of the same pull request, which throws away every count it had measured, hours of steps on the slowest runner.
2. Read each count's time and its red tests from its own step's log. `continue-on-error` makes every step report as a success, so the log is the only source, and the summary line Playwright prints at the end of a step is that count's time.
3. A count's time stands while its step ran to its end, because its own red tests only make it slower, each by at most its own timeout. A step that was cancelled or hit its cap has no time, and how many tests it had finished when it was cut is read instead: a count that got less far than the whole suite is one the runner cannot take, and nor is any higher count.
4. A count is out when a test there named something the whole computer holds, such as a port, the clipboard or a file under `src`, which is a collision to hold apart rather than a count to avoid. It is out as well when a launch got no window, which puts every higher count out too. A count whose red tests were each missing a wait of their own stays a candidate, and the run of the next commit is what shows them green at it.
5. Each platform takes the lowest count within a tenth of its fastest, which leans toward fewer apps wherever the difference sits inside the runner's own swing. One whose fastest count is within a tenth of one test at a time takes one test at a time, since a second app there costs as much as it saves.
6. Put the counts in the shared workflow's matrix, take the measurement steps back out, and let that run prove them on another runner.

### The install checks

After the build, every file a release offers is installed and started on a clean system of its kind, and each check launches the installed app through the same fixture and runs `app-initialization.spec.ts` against it. So a window that never opens and a sandbox that was turned off both fail the check, and a failing file holds the whole release (see [releasing.md](./releasing.md#what-cd-does)).

| What         | Where                            | What it shows                                                          |
| ------------ | -------------------------------- | ---------------------------------------------------------------------- |
| `.exe`       | The `windows-2025` runner        | A silent per-user install, and the app starts from where it put itself |
| `.deb`       | A clean `ubuntu:24.04` container | The dependencies resolve, the install scripts run, the app starts      |
| `.rpm`       | A clean Fedora container         | The same, for a system that reads the libraries out of the binaries    |
| `.pacman`    | A clean Arch container           | The same, against a rolling release's current packages                 |
| `.deb` again | The Ubuntu runner                | Ubuntu 24.04's AppArmor rule for unprivileged user namespaces          |

A container is the only place a missing library shows. A runner has browsers installed, so it carries libraries the app needs without the package asking for them, and a package that forgets one still starts there. A container gets only what every desktop has, and each one is named in the workflow: a font set and a session bus. Two things the check itself needs come on top: a display server (`Xvfb`), and the runner's own Node.js, mounted read-only, so every check runs the version [.node-version](../.node-version) names. The container is loosened with the engine's own `seccomp=unconfined`, because Docker's default profile refuses the `clone` flag the sandbox the package installed needs, and the app starts as a user that is not root, the way a person runs it. Every check so far runs with the sandbox on, so none of them needs `--no-sandbox`.

What a container cannot show is SELinux, a desktop's own sandbox rules and the system's software app. Those belong to the real-machine check, see [releasing.md](./releasing.md#when-a-file-gets-a-real-machine-check).

The last check is the one a desktop's own rules decide. Ubuntu 24.04 and later deny unprivileged user namespaces, which is the sandbox Chromium prefers, unless an AppArmor profile allows them for that app. The `.deb` installs such a profile, and no container can show whether it works, because a container has no AppArmor. So that check runs on the runner itself: it turns the restriction on, fails loudly if the setting is not there, and only then installs the `.deb`, because the package's install script picks the app's sandbox from what it finds at install time. The container checks run before it and set the restriction off, so each half of the job states what it needs instead of depending on what the runner image brought.

### The update checks

After the install checks, every file a release offers is updated to from the version before it, so an editor who has elek.io Desktop gets the next release without downloading anything by hand. Each check installs a lower version of the same commit, serves this build's own files beside it, and runs [`update-install.spec.ts`](../tests/specs/update-install.spec.ts), which presses Install update and Restart and install and then reads the version the app on disk reports.

| What      | Where                            | What it shows                                                     |
| --------- | -------------------------------- | ----------------------------------------------------------------- |
| `.exe`    | The `windows-2025` runner        | The installer replaces the install the check before it made       |
| `.deb`    | A clean `ubuntu:24.04` container | `dpkg` installs the update, and the app comes back as the new one |
| `.rpm`    | A clean Fedora container         | The same, through `dnf`                                           |
| `.pacman` | A clean Arch container           | The same, through `pacman`                                        |

**What the check updates from is a build of the same commit, not the previous release.** The build job packages the app a second time with the version `0.0.0`, the lowest version there is, into `dist-previous`. So every commit has a version below its own to update from, and the first release is checked the same way as every one after it. Its bundle is built without `MAIN_VITE_IS_RELEASE`, whatever the caller asked for, because a release build asks `https://download.elek.io/desktop` alone and would ignore the feed the check serves, see [build-and-packaging.md](./build-and-packaging.md#which-feed-a-build-asks-for-an-update). A pull request and a release run therefore update from the same build and give the same answer. What this pair cannot show is a change of the `appId`, the `productName` or an installer's file name between two releases, since both carry the same ones.

**The feed is this machine's own.** [`scripts/serve-release-files.mjs`](../scripts/serve-release-files.mjs) serves the built directory the way the download server holds it once a release is published: each feed under its stable address, pointed at the version folder, and each installer under that folder. It reuses [`release-files.mjs`](../scripts/release-files.mjs), so an address the check asks is an address the publish writes. It listens on the loopback address and on a port the system picks, reads the directory and never writes, and it serves while the command it is given runs, which is how the spec is told the feed through `ELEK_IO_UPDATE_URL`. So no step of a check can put a file into a release or onto elek.io's server, and the job keeps `contents: read` like the rest.

**Each update runs as a user who is not root**, the way an editor's update runs. electron-updater installs a `.deb`, an `.rpm` and a `.pacman` through the system's package manager and runs it with `pkexec` or `sudo`, so each container installs `sudo` and answers it without a prompt, which is what the password a person types does. The app itself keeps Chromium's sandbox, as in the install checks.

**The spec reads two things after the click.** That a process of the installed app runs, which is the restart the button promises, and that the app on disk reports this build's version, which it starts once more to read. It reads no release notes, because only a release build writes them into its feed.
