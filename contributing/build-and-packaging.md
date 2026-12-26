# Build and Packaging

How the source becomes the installers users download, and the rule for `dependencies` versus `devDependencies` that follows from it. Getting that rule wrong is easy and fails late, so this doc is worth reading before you add a dependency.

## How the app is built

The app is built with [electron-vite](https://electron-vite.org/), configured in [electron.vite.config.ts](../electron.vite.config.ts) with three separate builds. What matters for packaging is whether each build **bundles** its dependencies (inlines them into the output) or **externalizes** them (leaves `require()` calls that resolve from `node_modules` at runtime):

- **Main** externalizes its dependencies. This is the electron-vite 6 default (`build.externalizeDeps`). Because [package.json](../package.json) sets `"type": "module"`, the built `out/main` keeps `import 'some-dep'` statements rather than inlining the package, so those packages must exist in `node_modules` when the app runs.
- **Preload** bundles its dependencies (`externalizeDeps: false`). A sandboxed preload cannot resolve `node_modules` at runtime, so everything it uses is inlined into `out/preload`.
- **Renderer** is bundled by Vite, like any web app. Its dependencies are tree shaken into `out/renderer`.

## What ships in the packaged app

[electron-builder](https://www.electron.build/) packages the output, configured in [electron-builder.yml](../electron-builder.yml). Into the app's `app.asar` (with binaries split out into `app.asar.unpacked`) it puts two things:

1. The build output in `out/`.
2. The full `node_modules` of the **production `dependencies`** tree.

It prunes `devDependencies`. So the shipped app is the Electron runtime, plus the `out/` bundles, plus the raw `node_modules` of every production dependency and its transitive production dependencies.

electron-builder leaves out the output folder of the build it is running, which is `dist`, but not another folder of the project. The update checks package a lower version of the same commit into `dist-previous` (see [testing.md](./testing.md#the-update-checks)), so `files` names both folders. Each build then leaves the output folder of the other one out. Without the `dist-previous` entry every installer in it goes into the next build's `app.asar`: in one build of this source the archive grew from 48 MB to 782 MB. Without the `dist` entry whatever `dist` still holds goes into the lower build's app the same way.

### The "duplicate dependency references" log line

During this collection electron-builder prints `duplicate dependency references` with a list of packages, `dugite` among them. It is an `info` note, not a warning. "Duplicate" means referenced by more than one parent in the production tree, not copied more than once. These are diamond dependencies that pnpm deduped, and electron-builder collapses each to a single node, so every listed package still ships once. You can confirm it with `pnpm why <pkg> --prod`, which reports one version each. A second version in the pnpm store belongs only to `devDependencies` and is pruned before packaging. The line that would matter is `unresolved duplicate dependency references`, which is `warn` level and means a reference electron-builder could not resolve.

## Readable stack traces in a shipped build

A user who hits a bug sends us a log file, and every stack in it points at the bundles above rather than at our source. Two settings decide whether that stack is readable, and both are currently right by inheritance rather than by decision. This section is the decision.

**The renderer ships unminified, on purpose.** electron-vite defaults `minify` to `false` for all three builds and nothing here overrides it, which is why a logged frame still names `useSendReport` and a real line number. Turning it on would roughly halve the renderer bundle, a saving of a few MB against an Electron runtime of a few hundred MB, and in exchange every frame becomes `chunk.js:1:<offset>` with every identifier renamed. That is a bad trade while a log file is the only thing we get from a user.

**Shipping the source maps would not buy it back.** V8 builds `error.stack` from the script it actually loaded. A map is applied by DevTools when it displays a stack, or by an explicit hook (`Error.prepareStackTrace`, `source-map-support`, Node's `--enable-source-maps`). Chromium has no equivalent for a page script and nothing here installs a hook, so the maps would sit in the asar unread. This is why [electron-builder.yml](../electron-builder.yml) excludes `out/renderer/**/*.map` and why that exclusion costs nothing.

The main process map is kept, at well under a tenth of a MB. It is the process we cannot open DevTools on, and while nothing consumes it automatically either, it resolves a frame by hand. In one build of this source `out/main/index.js:464:53` mapped to `src/main/index.ts:571:14`, the `serializeCoreError` call the IPC wrapper throws from. Both numbers move with the build, so read them out of that build's own map.

**If you ever turn `minify` on, archive the renderer maps first.** A chunk name is content hashed, so a frame is only resolvable against the exact build that emitted it, and a minified frame is only resolvable with that build's map. [cd.yml](../.github/workflows/cd.yml) archives nothing today, which is fine only because nothing is minified. One artifact of around 10 MB per version covers every platform, since the renderer build does not vary by runner. Key it to the version a report carries, and prefer a CI artifact over a public release asset unless this source is already public, because a map is the source.

## Which elek.io Cloud a build talks to

Core reaches elek.io Cloud at its `cloud.url` option, which it defaults to production. Nothing in this build calls a Cloud service of Core's at all: a report is a mail the editor writes in their own mail app (see [Error Handling](./error-handling.md#user-initiated-reports)), and signing in to an elek.io Cloud account is not built yet. The option stays because Core reads it for every Cloud call it offers, and because the E2E fixture points it at a closed port so no run can reach one. The main process passes it in [src/main/index.ts](../src/main/index.ts), so the build decides which Cloud it would be, not Core:

| Build                                                                                            | Cloud API                 |
| ------------------------------------------------------------------------------------------------ | ------------------------- |
| The release build CD asks for in [cd.yml](../.github/workflows/cd.yml)                           | `https://api.elek.io`     |
| Every other build: `pnpm dev`, `pnpm start`, `pnpm build`, and CI with the installers it uploads | `https://api.dev.elek.io` |

A release is marked by `MAIN_VITE_IS_RELEASE=true`, which only CD sets, with the `release-build` input of the shared build workflow. electron-vite exposes every `MAIN_VITE_` variable of the build environment on `import.meta.env` in the main process and inlines its value, so the choice is fixed at build time and a shipped app carries no switch. It has to be an explicit flag. Neither `app.isPackaged` nor the Vite mode tells a release apart, because CI runs the same `pnpm run build` as CD and its installers are packaged too.

Dev is the default, so nothing but a release can reach production. To try a release build locally, run `MAIN_VITE_IS_RELEASE=true pnpm build`.

`ELEK_IO_CLOUD_URL` set at launch wins over both, in every build. Core ranks its option above that variable, so the main process reads the variable first and only falls back to the build's URL. The E2E fixture relies on this to point every launch at a closed port (see [testing.md](./testing.md)).

## Which feed a build asks for an update

The same flag decides whether the app asks for an update, in [src/main/updater.ts](../src/main/updater.ts):

| Build                                   | Feed                                                     |
| --------------------------------------- | -------------------------------------------------------- |
| The release build, on Windows and Linux | `https://download.elek.io/desktop`, fixed in the code    |
| Every other build, on Windows and Linux | The address `ELEK_IO_UPDATE_URL` names, and none without |
| Every build on macOS                    | None, until the app is signed                            |

Unlike the Cloud URL, the variable never wins over a release build, which does not read it. So nothing set at runtime moves an installed app to another feed, and a build for development or for the tests asks nothing unless told to. The E2E specs about updates point it at a local stub, see [testing.md](./testing.md#how-the-fixtures-work).

It is also what lets CI prove an update of an app a person installed. The build the update checks update from is packaged from a bundle built without the flag, so it reads the variable and asks the feed the check serves beside it, see [the update checks](./testing.md#the-update-checks). A release build of the same commit cannot be used there, because it reads no variable at all and would ask `https://download.elek.io/desktop` instead.

## The rule for dependencies vs devDependencies

> A package belongs in `dependencies` if and only if the packaged app `require()`s it from `node_modules` at runtime.

That only happens for code that was **externalized**, not bundled. Combined with the build model above:

| Process  | Deps are     | Loaded at runtime from     | So its imports go in |
| -------- | ------------ | -------------------------- | -------------------- |
| Main     | externalized | `node_modules` in the asar | `dependencies`       |
| Preload  | bundled      | `out/preload`              | `devDependencies`    |
| Renderer | bundled      | `out/renderer`             | `devDependencies`    |

Two more cases follow the same "is it required at runtime" test:

- **Peer dependencies of a shipped package.** [`@elek-io/core`](../package.json) declares `dugite` and `zod` as required peers and `require()`s them at runtime in the main process. The client provides them, so they must be `dependencies`. Demote them and the app crashes on launch.
- **A package the main process imports for its own text.** `@lingui/core` is a `dependency`, because main reads the message catalog for the box it shows when the app could not start and the main build externalizes its imports, see [internationalization.md](./renderer/internationalization.md). `@lingui/react` is a `devDependency`: only the renderer imports it, and the renderer is bundled. Lingui's CLI and its Vite plugin run only during the build, so those stay `devDependencies` too.
- **Build only tools.** A Vite plugin like `@tailwindcss/vite` or `@tanstack/router-plugin` runs only during the build, so it is a `devDependency` even though it is very much part of shipping the app. Left in `dependencies` it drags itself, its platform binaries and its whole transitive tree into every packaged copy for no runtime benefit.

### Why this fails late

A main process runtime dependency placed in `devDependencies` still installs on every dev machine and in CI, so the build and `check-types` both pass. It only breaks when the **packaged** app runs and `require()` cannot find it, which surfaces in the E2E suite or, worse, for a user.

`electron-updater` is the concrete example. The main process imports it to update the app (see [releasing.md](./releasing.md#how-an-installed-app-updates)), and the externalized `require('electron-updater')` loads it from the packaged app's `node_modules`. In `devDependencies` it would pass the build and the type check and only fail once the packaged app starts.

### Adding a dependency

- Used by the **main** process at runtime: `dependencies`.
- Used only by the **renderer** or **preload**: `devDependencies` (it gets bundled).
- Used only during the build (plugins, generators, types): `devDependencies`.
- A required peer of something main uses at runtime: `dependencies`.

When in doubt, ask whether the packaged app will `require()` it from disk. The renderer never does (it loads its bundle), so renderer libraries belong in `devDependencies` even though they are obviously part of the running app.

## pnpm side effects cache

[pnpm-workspace.yaml](../pnpm-workspace.yaml) sets `sideEffectsCache: false`. Since pnpm 8.7 the content addressable store keeps files produced by postinstall scripts as plain copies rather than symlinks. `dugite`'s postinstall lays down a git distribution whose `git-core` directory is well over a hundred symlinks to one binary, and the count grows with each git it embeds. Restoring that from a warm store (the CI pnpm cache) flattens every one of them into a full copy, which roughly doubled the packaged macOS app. With the setting off, `dugite` re-extracts git on each install and the symlinks survive. This is reported upstream as [pnpm/pnpm#12859](https://github.com/pnpm/pnpm/issues/12859) and the setting can be removed once that is fixed.

## Where the size goes

An uncompressed app is roughly two halves:

- The **Electron runtime** (Chromium, V8, Node) is a fixed baseline of a few hundred MB that no app level change reduces.
- The **app payload** is what we control: the `out/` bundles plus the production `dependencies`.

The main lever on the payload is the dependency rule above. Because the renderer is already bundled and tree shaken into `out/`, its libraries must not also ship as raw `node_modules`. Keeping them in `devDependencies` is what stops that double shipping. `dugite` is the largest legitimate payload item, since it bundles a full git per platform.

Artifact size differs across platforms mostly because of how many installer formats each one ships, and each format is a full independent copy of the app. The targets are set in [electron-builder.yml](../electron-builder.yml): Windows builds one (`.exe`), macOS two (`.dmg` plus the `.zip` that Squirrel needs for auto-update), and Linux three (`.deb`, `.rpm`, `.pacman`, all of which electron-updater can auto-update). snap was dropped because electron-updater cannot update it, only the Snap Store can, and AppImage because it cannot keep Chromium's sandbox on Ubuntu 24.04 (see [releasing.md](./releasing.md#what-a-release-offers)). Building the pacman target on the Ubuntu runner needs `bsdtar` from the `libarchive-tools` package, which the [shared build and check workflow](../.github/workflows/build-and-check-installers.yml) installs before the build. Compression method then accounts for the smaller differences between formats.

## Linux window association

On Linux a desktop environment links a running window to its installed `.desktop` entry by matching the window's `app_id` (Wayland) or `WM_CLASS` (X11) to the `.desktop` file name. Electron sets that runtime id from the `desktopName` field in [package.json](../package.json), which we set to `io.elek.desktop.desktop` to match the `appId`. electron-builder writes the same value into the entry's `StartupWMClass` and, with `linux.syncDesktopName: true` in [electron-builder.yml](../electron-builder.yml), names the installed `.desktop` file to match. All three then agree, so the app shows its own icon and groups correctly in the dock. Leave either half out and electron-builder falls back to the executable name while Electron infers its own, the two drift apart, and the window falls back to a generic icon.

### The doubled `.desktop` is intentional

`io.elek.desktop.desktop` looks like a stray extension but is correct, so do not shorten it. The name is `<appId>.desktop`: `io.elek.desktop` is the `appId` (the product is elek.io Desktop, so its id already ends in `desktop`) and the trailing `.desktop` is the freedesktop file extension every entry carries, the same way `org.gnome.Nautilus` installs as `org.gnome.Nautilus.desktop`.

Removing the second `.desktop` breaks it in a way that is easy to miss. Both electron-builder and Electron strip one trailing `.desktop` from `desktopName`, so the value needs that suffix to survive the strip. Set it to `io.elek.desktop` and the strip eats the real end of the id instead: the `app_id` and `StartupWMClass` collapse to `io.elek`. The window still finds its entry, but the app now identifies as `io.elek` everywhere, including its userData directory, out of step with the `appId`.

Changing the `appId` is the only way to drop the doubling for real, but `io.elek.desktop` is the id we want. The product is elek.io Desktop, so `io.elek.desktop` names this specific app. A shorter `io.elek` would name only the vendor and could belong to any elek.io product. The doubling is just what a correct reverse-DNS id and the mandatory `.desktop` extension produce together, not a name to design away.
