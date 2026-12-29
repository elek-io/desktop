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

### The "duplicate dependency references" log line

During this collection electron-builder prints `duplicate dependency references` with a list of packages, `dugite` among them. It is an `info` note, not a warning. "Duplicate" means referenced by more than one parent in the production tree, not copied more than once. These are diamond dependencies that pnpm deduped, and electron-builder collapses each to a single node, so every listed package still ships once. You can confirm it with `pnpm why <pkg> --prod`, which reports one version each. A second version in the pnpm store belongs only to `devDependencies` and is pruned before packaging. The line that would matter is `unresolved duplicate dependency references`, which is `warn` level and means a reference electron-builder could not resolve.

## Readable stack traces in a shipped build

A user who hits a bug sends us a log file, and every stack in it points at the bundles above rather than at our source. Two settings decide whether that stack is readable, and both are currently right by inheritance rather than by decision. This section is the decision.

**The renderer ships unminified, on purpose.** electron-vite defaults `minify` to `false` for all three builds and nothing here overrides it, which is why a logged frame still names `useSendReport` and a real line number. Turning it on would roughly halve the renderer bundle, a saving of a few MB against an Electron runtime of a few hundred MB, and in exchange every frame becomes `chunk.js:1:<offset>` with every identifier renamed. That is a bad trade while a log file is the only thing we get from a user.

**Shipping the source maps would not buy it back.** V8 builds `error.stack` from the script it actually loaded. A map is applied by DevTools when it displays a stack, or by an explicit hook (`Error.prepareStackTrace`, `source-map-support`, Node's `--enable-source-maps`). Chromium has no equivalent for a page script and nothing here installs a hook, so the maps would sit in the asar unread. This is why [electron-builder.yml](../electron-builder.yml) excludes `out/renderer/**/*.map` and why that exclusion costs nothing.

The main process map is kept, at well under a tenth of a MB. It is the process we cannot open DevTools on, and while nothing consumes it automatically either, it resolves a frame by hand. In one build of this source `out/main/index.js:464:53` mapped to `src/main/index.ts:571:14`, the `serializeCoreError` call the IPC wrapper throws from. Both numbers move with the build, so read them out of that build's own map.

**If you ever turn `minify` on, archive the renderer maps first.** A chunk name is content hashed, so a frame is only resolvable against the exact build that emitted it, and a minified frame is only resolvable with that build's map. [cd.yml](../.github/workflows/cd.yml) archives nothing today, which is fine only because nothing is minified. One artifact of around 10 MB per version covers every platform, since the renderer build does not vary by runner. Key it to the version a report carries, and prefer a CI artifact over a public release asset unless this source is already public, because a map is the source.

## Which elek.io Cloud a build talks to

Core sends everything bound for elek.io Cloud, which today is a report, to its `cloud.url` option. Core defaults that to production. The main process passes the option itself in [src/main/index.ts](../src/main/index.ts), so the build decides where reports go, not Core:

| Build                                                                                            | Cloud API                 |
| ------------------------------------------------------------------------------------------------ | ------------------------- |
| The release build in [cd.yml](../.github/workflows/cd.yml)                                       | `https://api.elek.io`     |
| Every other build: `pnpm dev`, `pnpm start`, `pnpm build`, and CI with the installers it uploads | `https://api.dev.elek.io` |

A release is marked by `MAIN_VITE_IS_RELEASE=true`, which only the CD build step sets. electron-vite exposes every `MAIN_VITE_` variable of the build environment on `import.meta.env` in the main process and inlines its value, so the choice is fixed at build time and a shipped app carries no switch. It has to be an explicit flag. Neither `app.isPackaged` nor the Vite mode tells a release apart, because CI runs the same `pnpm run build` as CD and its installers are packaged too.

Dev is the default, so nothing but a release can send to production. The cost is that a release built without the flag would quietly send reports to dev, so keep that line in cd.yml. To try a release build locally, run `MAIN_VITE_IS_RELEASE=true pnpm build`.

`ELEK_IO_CLOUD_URL` set at launch wins over both, in every build. Core ranks its option above that variable, so the main process reads the variable first and only falls back to the build's URL. The E2E fixture relies on this to point every launch at a closed port (see [testing.md](./testing.md)), and it is how you point a build at a local stub.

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

`electron-updater` is the concrete example. Auto-update is not wired up yet (see [Known Considerations](./overview.md#known-considerations) in the overview), so nothing imports it today. It is kept in `dependencies` anyway, because the moment main starts importing it the externalized `require('electron-updater')` needs it in the packaged app, and we do not want that mistake to slip through build and type checks only to fail at runtime.

### Adding a dependency

- Used by the **main** process at runtime: `dependencies`.
- Used only by the **renderer** or **preload**: `devDependencies` (it gets bundled).
- Used only during the build (plugins, generators, types): `devDependencies`.
- A required peer of something main uses at runtime: `dependencies`.

When in doubt, ask whether the packaged app will `require()` it from disk. The renderer never does (it loads its bundle), so renderer libraries belong in `devDependencies` even though they are obviously part of the running app.

## pnpm side effects cache

[pnpm-workspace.yaml](../pnpm-workspace.yaml) sets `sideEffectsCache: false`. Since pnpm 8.7 the content addressable store keeps files produced by postinstall scripts as plain copies rather than symlinks. `dugite`'s postinstall lays down a git distribution whose `git-core` directory is well over a hundred symlinks to one binary, and the count grows with each git it embeds. Restoring that from a warm store (the CI pnpm cache) flattens every one of them into a full copy, which roughly doubled the packaged macOS app. With the setting off, `dugite` re-extracts git on each install and the symlinks survive. This is reported upstream as [pnpm/pnpm#12859](https://github.com/pnpm/pnpm/issues/12859) and the setting can be removed once that is fixed.

## The patched dmgbuild toolset

[pnpm-workspace.yaml](../pnpm-workspace.yaml) patches `dmg-builder` 26.18.0 through `patchedDependencies`. It is the only patched dependency in this repository, so this section says what it fixes and when it can go.

### What holds the disk image

electron-builder builds the macOS `.dmg` with [dmgbuild](https://github.com/dmgbuild/dmgbuild), a Python toolset it downloads by release name and sha256 checksum from `electron-builder-binaries`. dmgbuild creates a writable image, attaches it, copies the app in with `ditto`, unmounts the volume and then ejects the device. The unmount is not the problem: all 182 unmounts of the measurement below succeeded. The **eject** is the step that fails, with `hdiutil: couldn't eject "diskN" - Resource busy`, and that failure ends the whole build.

A measurement of 154 disk image builds on `macos-15-intel`, in December 2026, named the last process to hold the device: `diskimages-helper`, macOS's own disk image service. It takes a DiskArbitration claim on the device before the volume is unmounted, and keeps that claim across the whole retry window. Two of the 154 builds hit the race. In both, the eject was refused with errno 16 and then went through, after 12.6 and 7.6 seconds of tries. The helper's claim session was removed one millisecond after that success.

The claim's presence is not the refusal. The same claim stood through the successful try, and the longer of the two lasted 47.9 seconds, past its build's last refusal. So the records name the last holder of the device and no more than that.

The same measurement rules out two readings of the error. Spotlight is not the cause, because the worse of the two builds ran with Spotlight indexing off, and `mds` held the volume in all 154 builds, including the 152 that ejected at once. A process holding a file on the volume is not the cause either, because the volume was already gone. Every unmount succeeded, and the first refusal of each build came 21 and 22 milliseconds after its own unmount. `lsof` answers nothing here: the measurement sampled it only while a volume was mounted, so no sample falls inside a refusal. Other projects report the same error on GitHub's runners in [dmgbuild #26](https://github.com/dmgbuild/dmgbuild/issues/26), where nobody named the holder.

### What the patch does

dmgbuild retries the eject, and the pause before each try grows by half. Toolset 1.2.5, which electron-builder 26.18.0 pins, makes 5 tries, the last at about 12 seconds, and gives up at about 20. Toolset 1.2.7 carries [dmgbuild #294](https://github.com/dmgbuild/dmgbuild/pull/294), which raised the command line default to the 12 of its own Python API, so it makes 12 tries, the last at about 4.3 minutes, and gives up at about 6.4. The patch changes four lines of `dmg-builder/out/dmgUtil.js`: the release name, the bundle file name and the two sha256 checksums.

Nothing about the disk image changes. The two bundles differ in 206 files, and 169 of them belong to the interpreter, which moves from Python 3.14.2 to 3.14.10. Of the 23 files under `site-packages`, 16 are pyobjc extensions rebuilt against it, and `ds_store` moves from 1.3.2 to 1.3.3. Only `dmgbuild` and `ds_store` differ in their Python sources: the retry default, lint, and parts of `ds_store` that nothing runs, which are its command line and two dump helpers. Both bundles carry dmgbuild 1.6.7 and default `filesystem` to `HFS+` at `core.py:181`. So the image stays an HFS+ volume in a zlib compressed UDIF with a CRC32 checksum.

The patch hides no real failure. Every other failure of the build still fails at once, and an eject that never succeeds still fails, after about 6.4 minutes rather than 20 seconds. The cap in [cd.yml](../.github/workflows/cd.yml) leaves room for that wait.

One thing the measurement does not show is that this patch would have saved the two red builds that came before it. Those two exhausted the 5 tries of the stock toolset, while both measured holds ended inside 5 tries. What the patch buys is a window about 20 times wider for a holder that is now named.

### When the patch goes

The patch is keyed to the package name alone, not to a version. A release inside electron-builder 26 keeps it, and a release that changes the toolset pin makes `pnpm install` fail with `ERR_PNPM_PATCH_FAILED`. That failure is the signal to delete the patch, which is also the right move once this app runs an electron-builder that pins toolset 1.2.6 or later. Its 27 prereleases pin 1.2.7 from `27.0.0-alpha.15` on, while `26.18.1`, the newest of the 26 line, still pins 1.2.5.

## Where the size goes

An uncompressed app is roughly two halves:

- The **Electron runtime** (Chromium, V8, Node) is a fixed baseline of a few hundred MB that no app level change reduces.
- The **app payload** is what we control: the `out/` bundles plus the production `dependencies`.

The main lever on the payload is the dependency rule above. Because the renderer is already bundled and tree shaken into `out/`, its libraries must not also ship as raw `node_modules`. Keeping them in `devDependencies` is what stops that double shipping. `dugite` is the largest legitimate payload item, since it bundles a full git per platform.

Artifact size differs across platforms mostly because of how many installer formats each one ships, and each format is a full independent copy of the app. The targets are set in [electron-builder.yml](../electron-builder.yml): Windows builds one (`.exe`), macOS two (`.dmg` plus the `.zip` that Squirrel needs for auto-update), and Linux four (`.AppImage`, `.deb`, `.rpm`, `.pacman`, all of which electron-updater can auto-update). snap was dropped because electron-updater cannot update it, only the Snap Store can. Building the pacman target on the Ubuntu runner needs `bsdtar` from the `libarchive-tools` package, which the CI and CD workflows install before the build. Compression method then accounts for the smaller differences between formats.

## Linux window association

On Linux a desktop environment links a running window to its installed `.desktop` entry by matching the window's `app_id` (Wayland) or `WM_CLASS` (X11) to the `.desktop` file name. Electron sets that runtime id from the `desktopName` field in [package.json](../package.json), which we set to `io.elek.desktop.desktop` to match the `appId`. electron-builder writes the same value into the entry's `StartupWMClass` and, with `linux.syncDesktopName: true` in [electron-builder.yml](../electron-builder.yml), names the installed `.desktop` file to match. All three then agree, so the app shows its own icon and groups correctly in the dock. Leave either half out and electron-builder falls back to the executable name while Electron infers its own, the two drift apart, and the window falls back to a generic icon.

### The doubled `.desktop` is intentional

`io.elek.desktop.desktop` looks like a stray extension but is correct, so do not shorten it. The name is `<appId>.desktop`: `io.elek.desktop` is the `appId` (the product is elek.io Desktop, so its id already ends in `desktop`) and the trailing `.desktop` is the freedesktop file extension every entry carries, the same way `org.gnome.Nautilus` installs as `org.gnome.Nautilus.desktop`.

Removing the second `.desktop` breaks it in a way that is easy to miss. Both electron-builder and Electron strip one trailing `.desktop` from `desktopName`, so the value needs that suffix to survive the strip. Set it to `io.elek.desktop` and the strip eats the real end of the id instead: the `app_id` and `StartupWMClass` collapse to `io.elek`. The window still finds its entry, but the app now identifies as `io.elek` everywhere, including its userData directory, out of step with the `appId`.

Changing the `appId` is the only way to drop the doubling for real, but `io.elek.desktop` is the id we want. The product is elek.io Desktop, so `io.elek.desktop` names this specific app. A shorter `io.elek` would name only the vendor and could belong to any elek.io product. The doubling is just what a correct reverse-DNS id and the mandatory `.desktop` extension produce together, not a name to design away.
