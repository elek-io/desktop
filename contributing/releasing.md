# Releasing

How a new version of the client is built and published.

## Versioning with changesets

Changes that should end up in a release need a changeset. Run `pnpm changeset` and describe the change. The CD workflow collects pending changesets on every push to `main` and creates or updates a release pull request named `WIP: Release x.x.x`. Merging that pull request bumps the version and removes the consumed changesets.

## Where a release is served from

Every file a release offers comes from elek.io's own server in Germany, `https://download.elek.io/desktop`, and so does the update feed. No outage at GitHub stops a download or an update of a file a release offers, and no address of a person reaches a provider outside the EU.

| Address                                            | Holds                                                                             | Written by                                                               |
| -------------------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `/desktop/<version>/<file>`                        | Every file of one built version                                                   | The `upload` job of CD, before the release is published                  |
| `/desktop/latest.yml`, `/desktop/latest-linux.yml` | The update feed electron-updater reads                                            | The publish workflow, when the repository owner publishes a full release |
| `/desktop/latest/<file>`                           | The address each file keeps from one release to the next, which the website links | The same                                                                 |

- **The update address is fixed in the app.** A release build asks `https://download.elek.io/desktop` and nobody else, which [src/main/updater.ts](../src/main/updater.ts) names itself rather than reading it from the `app-update.yml` beside the app, see [how an installed app updates](#how-an-installed-app-updates). `publish` in [electron-builder.yml](../electron-builder.yml) names the same server first, so electron-builder writes the feed for it. The GitHub draft stays a second target for the notes and the files.
- **The feed names each file as `<version>/<file>`.** It is served one level above the version folders, so the upload points every name in it at the folder its files are in.
- **That is also what makes a Windows differential update possible** without a version in the file name: electron-updater derives the previous version's blockmap by replacing the new version with the old one in the whole path, so it asks for `/desktop/<previous version>/elek-io-desktop-setup.exe.blockmap`, which that release's upload wrote. With a bare file name in the feed both addresses come out the same, which is why the trade-off this comment once named is gone. It still needs the installer of the version a person has in the updater's cache, so the first update after a fresh install downloads the whole file.
- **macOS still names GitHub**, because `mac.publish` keeps its own per-architecture channel until the app is signed, see [macOS update metadata](#macos-update-metadata).

## How an installed app updates

An installed elek.io Desktop on Windows and Linux updates itself with `electron-updater`, in [src/main/updater.ts](../src/main/updater.ts):

1. Once per start, a release build asks the feed of its system, `latest.yml` or `latest-linux.yml`. A build that is not a release asks only the feed `ELEK_IO_UPDATE_URL` names, see [build-and-packaging.md](./build-and-packaging.md#which-feed-a-build-asks-for-an-update).
2. A newer version downloads on its own. electron-updater keeps it only when its sha512 is the one the feed lists for the file. An older version is never taken, because `allowDowngrade` stays off and no `channel` is set, which would turn it on.
3. The header shows the update while it downloads and once it is ready. Its dialog shows the version, the alpha's warning and the release notes of the feed as text, and says that the system asks for a password where it will, which a `.deb`, an `.rpm` and a `.pacman` do.
4. It installs only once the editor presses Restart and install, never when the app quits, and the app starts again. The click first asks about changes nobody saved, as closing the window does. An install that does not start, such as one whose password prompt was cancelled, leaves the app running, and the dialog says that it could not install the update and offers it again.

**Every release is updated to in CI before it can be published.** Each file is installed and started on a clean system of its kind, and then a lower build of the same commit is installed on another clean system of that kind and taken to this build through the window, with the same Install update and Restart and install an editor presses, see [the update checks](./testing.md#the-update-checks). What that proves per file: the installed app finds this build on the feed, downloads it on its own, installs it through the system's own installer, on Linux as a user who is not root, and comes back as the new version. An update that does not install, or an app that does not come back as the new version, fails the check, so the file reaches no draft and there is nothing to publish.

The release notes are the version's section of [CHANGELOG.md](../CHANGELOG.md), the same text the draft carries. Before the release build packages, [scripts/release-notes.mjs](../scripts/release-notes.mjs) writes them into `build/release-notes.md`, and electron-builder writes that file into `latest.yml` and `latest-linux.yml` as `releaseNotes`. Every other build writes none, since it has no notes of its own version. A release build whose feed carries no notes fails its check of the update manifest. The dialog leaves out the section's headings and the short hash in front of each change.

What the check and the download send names no install. electron-updater sends a random id of the install in the `x-user-staging-id` header, for a rollout to a share of the installs, and has no option that leaves it out. The app replaces its value with one that is the same for every install. electron-updater still makes up that id, keeps it in the app's user data as `.updaterId` and logs it, so the app keeps those lines out of the log, which a report can carry.

An update is trusted for where it comes from and for its checksum alone, because no build is signed yet: the HTTPS address fixed in the build and the sha512 the feed lists. What reaches the feed is what the publish below writes, so the repository owner's publish is the one way an installed app gets a new version.

## What CD does

The [CD workflow](../.github/workflows/cd.yml) runs on every push to `main` in four jobs:

1. `changesets` runs the same checks as CI on a single Linux runner. It then creates or updates the release pull request. Only one runner does this to avoid conflicting pushes.
2. `prepare-release` runs when there are no pending changesets left. That is the push from merging the release pull request, but also any other changeset-free push to main. On a single runner it reads the version from package.json and, if that version is not already published, creates one draft GitHub Release named `vx.x.x` with its body set to that version's section from [CHANGELOG.md](../CHANGELOG.md), which [scripts/release-notes.mjs](../scripts/release-notes.mjs) takes out. If the version is already published it skips the build, so an ordinary push to main does not re-release. It runs before the builds so there is exactly one draft to upload into.
3. `build-and-check` runs only when `prepare-release` produced a fresh draft. It calls the [shared build and check workflow](../.github/workflows/build-and-check-installers.yml), the same definition every pull request runs, so a release is built and checked the way the pull request already proved. It builds on every supported platform, installs and starts each file the release offers on a clean system of its kind, updates to each one from a lower build of the same commit, and collects the checked files into one `release-files` artifact. Its release build also writes the version's notes into the update feed, see [how an installed app updates](#how-an-installed-app-updates). See [CI](./testing.md#ci) for what runs where.
4. `upload` puts that artifact into the draft with `gh release upload`, and then writes the same files under their version onto the download server with [scripts/upload-release.mjs](../scripts/upload-release.mjs). It installs no dependency and runs nothing but `gh`, Node and the AWS CLI the runner carries, so no dependency's code can reach a release or the upload key.

A file that does not install, does not start or cannot be updated to fails its check, and then `upload` never runs: the draft keeps its notes, gets no file at all, and there is nothing to publish. The failing step names the file and the system it failed on.

The draft release is not public, and nothing an installed app or the website reads has changed yet. Review the attached files and publish it manually on GitHub to complete the release. Publishing creates the `vx.x.x` git tag.

### What publishing the draft does

The [publish workflow](../.github/workflows/publish-release.yml) runs on the `released` event, which GitHub fires when a release is published as a full release. It runs [scripts/publish-release.mjs](../scripts/publish-release.mjs), which:

1. Refuses a version that is not a plain `x.y.z`, so a pre-release takes no stable address.
2. Reads every file of that version from the download server itself, the way a person downloads it.
3. Writes nothing and names every file that does not answer whole, so a publish of a version the upload did not finish changes nothing an app or the website reads.
4. Writes each file to its stable address, and the two feeds last, so the feed never names a version before the download page offers it.

A pre-release fires `prereleased` rather than `released` ([release events](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#release)), so it reaches no installed app and no download button. Its files sit in their version folder, which nothing links, and one tester gets them from the pre-release itself.

Both scripts read the server, the bucket and the key from the environment, so the repository owner can run either by hand with the key when a workflow run has to be repeated.

### What the repository owner sets for a release

Both jobs that write to the download server take their key from one GitHub environment, `download`, and nothing else of this repository holds it:

| Where                                            | What                                                                                                         |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| The `download` environment's deployment branches | `main` and the release tags, and nothing else, so no branch and no fork reaches the key                      |
| Its secrets                                      | `ELEK_IO_DOWNLOAD_ACCESS_KEY` and `ELEK_IO_DOWNLOAD_SECRET_KEY`, the upload key of the bucket                |
| Its variables                                    | `ELEK_IO_DOWNLOAD_URL`, `ELEK_IO_DOWNLOAD_BUCKET`, `ELEK_IO_DOWNLOAD_ENDPOINT` and `ELEK_IO_DOWNLOAD_REGION` |
| Who may create a `v*` tag                        | The repository owner alone, because the workflow of a tag runs with that environment                         |

Pre-creating one draft up front solves an earlier problem. The platform runners used to create the release themselves, and running concurrently each one raced to create a draft, so a single version produced several, all of them empty, because electron-builder does not write release notes and changesets only creates releases when publishing to npm, which this app never does.

Unlike Core, which publishes its library to npm from a single runner, the client needs one build per platform. That is why the shared workflow's `build` job runs on a matrix while `changesets`, `prepare-release` and `upload` do not.

### What a release offers

| File                                 | System            | Where it is installed and started                      |
| ------------------------------------ | ----------------- | ------------------------------------------------------ |
| `elek-io-desktop-setup.exe`          | Windows           | The `windows-2025` runner                              |
| `elek-io-desktop.deb`                | Debian and Ubuntu | A clean `ubuntu:24.04` container and the Ubuntu runner |
| `elek-io-desktop.rpm`                | Fedora            | A clean Fedora container                               |
| `elek-io-desktop.pacman`             | Arch              | A clean Arch container                                 |
| `elek-io-desktop-setup.exe.blockmap` | -                 | Written by the build beside the installer              |
| `latest.yml`, `latest-linux.yml`     | -                 | Written by the build, for electron-updater             |

Each of the four files a person installs is also updated to from a lower build of the same commit, on a clean system of its kind, see [the update checks](./testing.md#the-update-checks).

Two kinds of file a release does not offer yet:

- **No macOS file.** macOS has no install check, because no runner can show what Gatekeeper does with an unsigned app, and the app is not signed yet. The macOS build stays in the matrix and keeps building on every pull request, so it does not break unseen, and its `.dmg` and `.zip` are kept as artifacts for inspection only. A macOS build that fails turns the run red without holding a release, because it gives a release no file to hold back.
- **No AppImage.** Nothing builds one at all: `linux.target` in [electron-builder.yml](../electron-builder.yml) names `deb`, `rpm` and `pacman` alone. An AppImage mounts itself, so it can carry neither the SUID sandbox helper nor the AppArmor profile that allows unprivileged user namespaces. Ubuntu 24.04 and later deny those namespaces, and the `AppRun` that electron-builder generates reacts by adding `--no-sandbox` itself, so the app would start without the renderer's isolation and nobody would see it. The `.deb` installs that profile and keeps the sandbox, so a Debian or Ubuntu user is served by it. An AppImage comes back when it can run sandboxed on those systems.

## When a file gets a real-machine check

CI installs and starts every file on a clean system, but neither a container nor a runner shows what only a person in front of a machine sees: the browser's download warning, SmartScreen and Smart App Control on Windows, the system's software app opening a `.deb` or an `.rpm`, SELinux on Fedora, and whether the app starts on a desktop with its own security rules.

So each file gets one check on a real machine of its system **before it is offered for the first time**, and **again when the steps a person goes through change**: a new target, a changed install script, another install location, a signature where there was none, or a system version the download page names. A release that carries only new app code does not need it again.

Per file, on a real machine:

1. Start from a clean snapshot of the system, with its own default browser and nothing else installed.
2. Download the file in that browser, from its own address on the download server, so the browser's own warning is the one a person meets. Not through the download page's link, which resolves to the newest published release and so would hand you the version before this one.
3. Install it and start it. Write down every warning, dialog and click on the way, with its words and a picture, because the download page tells a person what comes next.
4. On Windows, install and start it as a standard user without admin rights.
5. Create a Project with content in it, and write down where it is. Without one the next step checks nothing.
6. Uninstall it, and check that the Project folder under `~/elek.io` is still there.

## Toolchain versions

CI and CD read the Node.js version from [.node-version](../.node-version) and the pnpm version from the `packageManager` field in [package.json](../package.json). Both are kept in sync with Core. Update those two files to change the toolchain, not the workflows.

`@types/node` follows that Node version rather than its own newest major, so it stays on the major `.node-version` names. Dependabot is told to leave its major alone for the same reason.

## Dependencies that stay behind their newest release

A dependency round takes every package to its newest release that has cleared the release-age cutoff described under [Supply-chain policies](#supply-chain-policies). These do not come along, and each will when its reason goes away:

- `typescript` stays on 6, because typescript-eslint declares `typescript >=4.8.4 <6.1.0` and refuses to load against 7 with `typescript-eslint does not support TS 7.0`. With it refused, `pnpm lint` cannot run at all, so none of the form guardrails are enforced. Tracked upstream as [typescript-eslint#10940](https://github.com/typescript-eslint/typescript-eslint/issues/10940).

## Supply-chain policies

pnpm 12 ships two protections that are kept at their defaults, matching Core:

- `minimumReleaseAge` refuses packages published less than a day ago, and every install verifies the whole lockfile against it. If CI fails with `ERR_PNPM_MINIMUM_RELEASE_AGE_VIOLATION`, the lockfile references releases that are too fresh, usually because it was resolved right after an upstream release. Either wait until the entries are a day old and rerun CI, or delete `pnpm-lock.yaml` and run `pnpm install` so resolution picks the newest allowed versions. When a single dependency is trusted and has to land before it ages out, a scoped `minimumReleaseAgeExclude` entry in [pnpm-workspace.yaml](../pnpm-workspace.yaml) exempts just that version. Keep it temporary and remove it once the version clears the cutoff, so the policy applies to it again.
- `blockExoticSubdeps` refuses transitive dependencies that resolve to git repositories or tarball URLs instead of the registry. If a dependency pulls one in, prefer updating it to a version that resolves from the registry over disabling the policy.

Dependency build script approval lives in [pnpm-workspace.yaml](../pnpm-workspace.yaml) as an `allowBuilds` map, with a comment per entry explaining why it is allowed or denied.

pnpm 12 added a second approval of the same kind for agent skills a dependency ships, which lives in the `permissions` map of the same file. An undecided package makes every install print `awaiting approval`, so each one that asks is answered there. Nothing in this repository reads a dependency's skills, so every answer is `skills: false`. `pnpm permissions list` prints both maps and what still awaits an answer.

## Why Core is not bumped on its own

Dependabot is told to propose no `@elek-io/core` update in [dependabot.yml](../.github/dependabot.yml), and a dependency round leaves Core on the version `main` installs. A Core release brings new screens and new specs with it, so it moves with the feature that needs it rather than on its own. `zod` and `dugite` still move inside the peer ranges the installed Core declares, because the packaged app loads them from `node_modules` on Core's behalf (see [build-and-packaging.md](./build-and-packaging.md#the-rule-for-dependencies-vs-devdependencies)).

## macOS update metadata

No release carries a macOS file yet, see [What a release offers](#what-a-release-offers), so nothing in this section is uploaded anywhere today. It stays because the macOS build stays, and because the two files below have to be separate per architecture the moment a release does carry them.

`mac.publish` is also the one place a build still names GitHub as its update source. It replaces the top level `publish` list rather than adding to it, so a macOS build bakes GitHub into its `app-update.yml` while Windows and Linux bake elek.io's own server, see [where a release is served from](#where-a-release-is-served-from). It moves to that server with the signature.

macOS builds on two runners, Intel and Apple Silicon. Both the artifact names and the update metadata must stay separate per architecture, otherwise the second upload overwrites the first. The artifact names already include the architecture. For the metadata, electron-builder only adds an architecture suffix to `latest-*.yml` on Linux, so on macOS both runners would otherwise write the same `latest-mac.yml` and break auto-updates for one architecture.

The fix is a per-architecture publish channel in [electron-builder.yml](../electron-builder.yml): `mac.publish.channel` is set to `latest-${arch}`. electron-builder expands the macro per build, so the Intel runner writes `latest-x64-mac.yml`, the Apple Silicon runner writes `latest-arm64-mac.yml`, and each build bakes its own channel into `app-update.yml`. Both architectures keep building and testing natively on their own runner, and no client code is needed to pick the right channel.

A single universal binary (`--universal`) was considered instead. It avoids the metadata problem but roughly doubles the download size and requires every bundled executable, including git from dugite, to be universal. Building both architectures natively and separating their channels avoids both the size cost and any cross building.

A macOS build asks for no update at all yet, see [how an installed app updates](#how-an-installed-app-updates). macOS updates need the app to be code signed, since `mac.notarize` is currently `false` and Squirrel.Mac refuses unsigned updates.

GitHub's Intel macOS runners are planned to last until around fall 2027, and they are what builds the Intel artifact natively. After that date, shipping Intel builds would require cross building from the Apple Silicon runner, which is when the universal or single-run cross build trade-offs would need revisiting.
