# Overview

## Introduction

elek.io Desktop is built on [Electron](https://www.electronjs.org/) to create a cross-platform desktop application with web technologies (TypeScript, React).

> [!NOTE]
> By choosing Electron, we keep the languages (everything is mainly TypeScript) used throughout our repositories to a minimum and the knowledge barrier for potential contributors low. Although applications build e.g. with [Tauri](https://tauri.app/) do have a smaller bundle size and memory footprint, adding another language (Rust) would increase complexity for contributors by alot.

## Architecture

Electron applications consist of three main layers: the Main Process, the Preload Script, and the Renderer Process.

```
┌─────────────────────────────────────────────────────────┐
│                    Main Process                         │
│  - Application lifecycle and window management          │
│  - IPC handlers with @elek-io/core integration          │
│  - Security enforcement                                 │
└─────────────────┬───────────────────────────────────────┘
                  │
        ┌─────────┴───────────────────┐
        │                             │
┌───────▼───────────┐   ┌─────────────▼───────────┐
│   Preload Script  │   │    Renderer Process     │
│                   │   │                         │
│ - Context Bridge  │   │ - React UI (shadcn/ui)  │
│ - Type-safe       │   │ - TanStack Router       │
│   IPC API         │   └─────────────────────────┘
└───────────────────┘

```

While elek.io Desktop provides the user interface in a desktop application, all core functionalities related to file I/O, content handling, Git operations, local read-only API hosting and CLI usage are encapsulated in the separate [@elek-io/core](https://github.com/elek-io/core) library.

@elek-io/core is used by the Main Process, since only it has access to the filesystem and Node.js APIs - the Renderer Process is sandboxed for security reasons.

Therefore the Renderer Process communicates with the Main Process via IPC (Inter-Process Communication) to request operations via @elek-io/core.

### Application Lifecycle

The Main process is a single `Main` class (instantiated at the bottom of [`src/main/index.ts`](/src/main/index.ts)). Its constructor wires Electron app events, and the real work happens once Electron is ready.

On `app.on('ready')` the `onAppReady()` method:

1. Creates the `ElekIoCore` instance (log level `info` when packaged, `debug` otherwise, and the elek.io Cloud URL this build talks to, see [Which elek.io Cloud a build talks to](./build-and-packaging.md#which-elekio-cloud-a-build-talks-to)).
2. Reads the persisted user and, if `user.localApi.isEnabled` is true, **starts the local read-only API automatically** on `user.localApi.port`. The API can therefore already be serving before the renderer ever calls `core:api:start`. If it fails to start, for example because the port is in use, the failure is logged and the app launches with the API off.
3. Registers the custom file protocol.
4. Registers the IPC handlers (`registerIpcMain()`), starts the updater where this build asks a feed, then creates the first window (`createWindow()`) and loads the renderer into it (`loadWindow()`). See [Which feed a build asks for an update](./build-and-packaging.md#which-feed-a-build-asks-for-an-update).

The order in step 4 matters: the renderer issues IPC calls as soon as it mounts, so the handlers are registered **before** the renderer is loaded. Registering after the load would leave a startup gap where an early call arrives before its handler exists and rejects with "No handler registered", which `throwOnError` turns into the root error boundary on launch. This is why `createWindow()` only creates the window and `loadWindow()` loads it, kept as two steps.

The handlers are registered once for the process and hold no window of their own. A handler that drives a window asks `windowOf(event)` which window the call came from, because `activate` creates a window again after the last one was closed, and a window held from registration is destroyed by then.

If any of these steps throws, `onAppReadyFailed()` logs the error, shows it in a native error box and exits, instead of leaving a running app without a window. A rejected load is not always a failed start, and `loadWindow()` logs a warning and carries on where it is not:

- The window was closed while its load was still running, which rejects that load. Nothing is left to load into, and the box would ask somebody who is already closing the app to acknowledge it. It is a modal native box, so where nobody answers it, such as a test run, it holds the app open for good.
- Electron rejects a pending `loadFile`/`loadURL` with `ERR_ABORTED` as soon as another main-frame navigation starts, even one the navigation guard blocks. Only our own document can start one, so it is already showing.

See [Error Handling](./error-handling.md#the-main-process-cannot-always-use-cores-logger).

Other lifecycle events: `activate` (macOS dock click) waits for the start above to finish and then recreates and loads a window if none are open, and `window-all-closed` quits the app on Windows and Linux but not on macOS. The wait is what keeps the app at one window: an activation that lands while the start is still running would otherwise count the windows before the start created its own, and the second window it made would claim the same unsaved-changes state, so a clean window's answer could clear what the edited one claimed.

**Closing with unsaved changes.** A window that still holds something nobody saved is held open until the question in it is answered, so a close never loses what was typed:

1. The renderer tells the main process whenever that changes, over `electron:window:setUnsavedChanges`, which takes one boolean and is parsed with zod like the title bar theme.
2. The window's own `close` event is held with `event.preventDefault()` while that is true, and the main process sends `electron:window:askBeforeClose` instead. A quit goes through the same event, since it closes every window, and `before-quit` is what tells the two apart.
3. The renderer shows the app's own discard dialog, named by the page, and answers `discard` or `keep` over `electron:window:answerClose`. On `discard` the main process closes the window the answer came from, or quits where a quit is what was closing it.

Installing an update asks the same question first, because electron-updater starts the installer before the app quits, so a question that keeps the window would come too late. `electron:update:install` sends `electron:window:askBeforeClose` while the renderer claims something unsaved, and the answer over `electron:window:answerClose` goes back to that install: Keep editing installs nothing, and Discard installs the update, which quits the app itself. The renderer's claim stays meanwhile, and only the quit of an install that started closes the window without the question. An install that does not start, such as one whose password prompt was cancelled, leaves the app running with what was typed, so the next close asks again, and the update's state says that it was not installed. A reload while the question is open installs nothing.

The question is drawn in the window rather than in a native box, because a box could neither name the page nor draw the app's own buttons. A close is only ever held on the renderer's own claim, so a crashed renderer holds nothing and a fresh document starts with nothing unsaved. See [forms.md](./renderer/forms.md#leaving-unsaved-changes), which also covers why the document's `beforeunload` is left alone.

**Window management** (`createWindow()` / `loadWindow()`):

- The window is **frameless**: `frame: false`, `titleBarStyle: 'hidden'`. The header is drawn in the renderer, so the native frame is intentionally removed.
- `titleBarOverlay` gives the window controls a bar of their own, 32 px high on every system, which the renderer's header leaves empty. Its two colors come from the brand package, and the renderer tells the main process which theme it resolved to over `electron:window:setTheme`, which is parsed with zod and takes a theme name and nothing else. Only Windows and Linux draw an overlay this colors; on macOS `trafficLightPosition` places the traffic lights in the same bar instead. See [theming-and-styling.md](./renderer/theming-and-styling.md#theming-dark--light--system).
- **The window has a minimum**, `minWidth` and `minHeight`. Its width is the smallest size every screen holds at, and its height is the smallest size the window opens at rather than a measured limit, since every pane scrolls once the window is lower than what it holds. Electron enforces both, so no screen can be dragged into collapsing.
- On Linux the app icon is set explicitly from `resources/icon.png`.
- The initial size is computed in `getInitialWindowSize()` as 80% of the primary display's work area, constrained to a 16:9 ratio, then raised to the minimum and capped at the screen's work area.

### IPC Architecture

Type-safe communication between processes:

```typescript
// IPC ContextBridgeApi interface defines the shape of the IPC API (src/index.d.ts)
// AsyncifyMethods wraps every Core method's return value in a Promise (see below)
declare global {
  interface ContextBridgeApi {
    core: AsyncifyMethods<{
      projects: {
        create: ElekIoCore['projects']['create'];
      };
    }>;
  }
}

// Main process registers every handler from a single channel-to-handler map (src/main/index.ts)
const channelToHandlerMap = {
  'core:projects:create': core.projects.create.bind(core.projects),
  // ... one entry per channel
} as const;
(Object.keys(channelToHandlerMap) as Channel[]).forEach((channel) => {
  ipcMain.handle(channel, async (_event, ...args) =>
    channelToHandlerMap[channel](...args)
  );
});

// Preload exposes the typed IPC API to the renderer process (src/preload/index.ts)
const ipc: ContextBridgeApi = {
  core: {
    projects: {
      create: async (...args) =>
        ipcRenderer.invoke('core:projects:create', ...args),
    },
  },
};
contextBridge.exposeInMainWorld('ipc', ipc);

// Renderer process uses the IPC API (src/renderer/)
const project = await window.ipc.core.projects.create({
  name: 'My Project',
  description: 'A new Project',
});
```

The channels are organized by namespace: `core:projects:*`, `core:releases:*`, `core:collections:*`, `core:components:*`, `core:destinations:*`, `core:entries:*`, `core:assets:*`, `core:user:*`, `core:api:*`, `core:logger:*`, `electron:dialog:*`, `electron:window:*`, `electron:update:*` and `electron:report:*`.

All Core methods are asynchronous in the renderer even when they are synchronous in Core, since every call crosses the IPC boundary. The `AsyncifyMethods` utility type in [`src/index.d.ts`](/src/index.d.ts) reflects this by wrapping every Core method's return value in a `Promise`.

**Adding a new IPC channel:**

1. Add an entry to the `channelToHandlerMap` inside `registerIpcMain` in [`src/main/index.ts`](/src/main/index.ts) that maps the channel name to the bound Core method, for example `'core:projects:create': core.projects.create.bind(core.projects)`. A single loop registers `ipcMain.handle` for every entry, so do not add a standalone `ipcMain.handle` call for a `core:*` channel.
2. Expose it in [`src/preload/index.ts`](/src/preload/index.ts) via `ipcRenderer.invoke`
3. Add its type to the `ContextBridgeApi` interface in [`src/index.d.ts`](/src/index.d.ts)
4. Add a matching `queryOptions` / `mutationOptions` entry under [`src/renderer/queries/options/`](/src/renderer/queries/options/)

> [!NOTE]
> Every channel in the map is called with the renderer's arguments unchanged.

Other channels are registered on their own in the same method, below the map. Most of them drive Electron rather than Core, and the paragraphs below say what each one takes from the renderer and what parses it.

The three the renderer says about its window are `electron:window:setTheme`, `electron:window:setUnsavedChanges` and `electron:window:answerClose`. Each **parses what it is given**, through [`windowTheme.ts`](/src/shared/windowTheme.ts) and [`windowClose.ts`](/src/shared/windowClose.ts), so each takes one named value and no color and no `BrowserWindow` option can reach Electron from the renderer. Anything else rejects the call and is logged like the other refusals in the main process, by the one `fromRenderer` parse all three go through.

The two file dialogs are `electron:dialog:showOpenDialog` and `electron:dialog:showSaveDialog`. Each takes Electron's own options as its one argument and shows the dialog over the window the call came from, read off the call with `windowOf` rather than captured at registration, or on its own where that window is gone. The options are not parsed: a renderer that can open a dialog can already hand `core:assets:create` any path, which Core parses, so a parse here would protect nothing.

The two about an update of the app take nothing from the renderer. `electron:update:getState` answers where the update stands, and `electron:update:install` installs the downloaded one, after the question above where something is unsaved. The state is [`updateState.ts`](/src/shared/updateState.ts), which the main process parses from the feed before it crosses, see [releasing.md](./releasing.md#how-an-installed-app-updates).

The five of Report an issue are `electron:report:saveLog`, `electron:report:openMail`, `electron:report:getMail`, `electron:report:dragLog` and `electron:report:showLog`. `saveLog` takes nothing from the renderer either: it shows the save panel over the window that asked and lets Core write the log tail where the user picked it. `openMail` opens the mail in the user's own mail app and `getMail` answers the same mail for the dialog to show, and both **parse what they are given**, through `mailReportSchema` of [`report.ts`](/src/shared/report.ts). So the renderer hands over the kind of report, whether it added the log file and the error the screen failed with, and never an address, a subject or a word of the mail, which are the main process's own. `dragLog` and `showLog` are registered with `ipcMain.on` rather than `ipcMain.handle`, because they answer nothing, and each acts on the file the main process saved last, so the renderer names no path. See [Error Handling](./error-handling.md#user-initiated-reports).

`core:logger:mask` is the one `core:*` channel registered on its own. The renderer composes the text it masks, the details of the error screen, so the main process parses that text before Core sees it, which a call with the renderer's arguments unchanged cannot do. See [Error Handling](./error-handling.md#what-details-shows-and-why-it-is-masked).

The main process sends on two channels: `electron:window:askBeforeClose`, and `electron:update:stateChanged` with the update's state on every change. The preload writes each name itself and hands the renderer a listener registration, so the renderer can listen to these two things and to nothing else.

**Error serialization at the handler loop:** the same single `ipcMain.handle` wrapper also try/catches the handler call. A structured clone across the IPC boundary drops the `CoreError` subclass and its custom `type`/`statusCode` fields, reducing the error to the plain `Error` shape (message and stack). To preserve the reason a Core operation failed with, the wrapper catches a thrown `CoreError` and re-throws `new Error(serializeCoreError(error.type, error.message, error.stack, error.cause))`, which packs the `type`, Core's own origin stack and the forwardable part of the cause into the message behind a sentinel. Everything that is not a `CoreError` propagates unchanged. The renderer decodes it with `parseIpcError` from the shared module [`src/shared/ipcError.ts`](/src/shared/ipcError.ts), which is bundled into both processes. The full story, including which causes cross and how the renderer maps the decoded `type` to reason-specific copy, is in [Error Handling](./error-handling.md).

### Project Structure

```
desktop/
├── src/
│   ├── main/              # Electron main process
│   │   └── index.ts       # App initialization, IPC, security
│   ├── preload/           # Electron preload scripts
│   │   └── index.ts       # Context bridge API
│   ├── shared/            # Modules both processes are built from
│   ├── locales/           # The message catalogs
│   ├── index.d.ts         # The context bridge API's types
│   └── renderer/          # React frontend
│       ├── components/
│       │   ├── forms/     # Dynamic form components
│       │   └── ui/        # UI components
│       ├── hooks/         # React hooks
│       ├── lib/           # Utilities
│       ├── providers/     # Context providers (UserProvider, ProjectProvider)
│       ├── queries/       # Data fetching, mutations and caching
│       │   └── options/   # Query/mutation options organized by domain
│       ├── routes/        # File-based routing
│       │   ├── projects/
│       │   │   ├── $projectId/
│       │   │   │   ├── assets/
│       │   │   │   ├── collections/
│       │   │   │   │   └── $collectionId/
│       │   │   │   │       └── $entryId/
│       │   │   │   ├── dashboard.tsx
│       │   │   │   ├── history/
│       │   │   │   ├── releases/
│       │   │   │   └── settings/
│       │   │   └── create.tsx
│       │   ├── user/
│       │   │   └── profile.tsx
│       │   └── __root.tsx
│       ├── app.tsx        # App entry point
│       └── index.ts       # Error monitoring and router setup
├── build/                 # Build resources (icons, etc.)
├── contributing/          # Contributor docs
├── tests/                 # The Playwright suite, its fixtures and helpers
├── electron-builder.yml   # Build configuration
├── electron.vite.config.ts
├── package.json
└── tsconfig.json
```

### Provider Composition

React context providers are mounted at two levels:

- **Outside the router**, in [`app.tsx`](/src/renderer/app.tsx): `ThemeProvider` > `QueryClientProvider` > `RouterProvider`. These do not need router hooks.
- **Inside the router**: `UserProvider` > `BreadcrumbProvider` > `UnsavedChangesProvider` > `KeptFormsProvider` wrap the whole app in [`routes/__root.tsx`](/src/renderer/routes/__root.tsx), and `ProjectProvider` wraps each project route in [`routes/projects/$projectId.tsx`](/src/renderer/routes/projects/$projectId.tsx).

When adding a new global provider, decide which level it belongs to. Anything that needs router hooks (`useMatches`, `useRouter`) must live inside `RouterProvider`, so in `__root.tsx`. Otherwise it can sit above the router in `app.tsx` like `ThemeProvider`.

### Security

Handling user content that is distributed and could potentially be malicious within an app that has access to the file system, strict security is necessary. elek.io Desktop follows [Electron's security best practices](https://www.electronjs.org/docs/latest/tutorial/security) to create strong isolation boundaries.

The Renderer Process can only communicate with the Main Process via a controlled IPC API exposed through the Preload Script. This ensures that untrusted code running in the Renderer Process (e.g., third-party libraries or user content) cannot directly access Node.js APIs or the filesystem.

#### Renderer Process Isolation

See [`src/main/index.ts`](/src/main/index.ts) for the following settings:

```typescript
{
  nodeIntegration: false,        // No Node.js APIs in renderer
  contextIsolation: true,        // Separate contexts
  sandbox: true,                 // Sandboxed environment
}
```

#### CSP meta tag

A Content Security Policy is enforced via a `<meta>` tag in the `src/renderer/index.html` file to prevent XSS attacks.

#### What the app may reach

Three lists in [`src/main/connections.ts`](/src/main/connections.ts) say what elek.io Desktop may reach: the hosts a request may reach, the hosts a link may lead to, and the origins the window may navigate to. Two addresses of elek.io sit where the code that uses them is: the feed of an update in [`src/main/updater.ts`](/src/main/updater.ts), whose host the first list takes, and elek.io Cloud as `cloudUrl` in [`src/main/index.ts`](/src/main/index.ts), which Core reaches outside Chromium.

**Connections**: `allowedConnections` holds the hosts a request may reach, each with what it is reached for, and `refuseUnallowedConnections` cancels every request of a session to another host. It guards each session as it is created, through `session-created`, because electron-updater sends through a session of its own (`electron-updater`), which a guard on the default session alone would miss. A build reaches:

- the feed it asks for an update, where it asks one: `download.elek.io` in a release build, and whatever `ELEK_IO_UPDATE_URL` names in any other, which is the stub of an update spec, see [releasing.md](./releasing.md#how-an-installed-app-updates)
- the Vite dev server, in a build that is not packaged

A request whose scheme is not `http:`, `https:`, `ws:` or `wss:` reaches no other computer, so it is sent whatever host it names: the app's own documents over `file:`, an Asset over `elek-io-local-file:` and the developer tools over `devtools:`. So the guard decides by the host of every other request, and refuses one whose address it cannot read. The filter it listens with names each of those four schemes, because the wildcard a pattern allows in place of a scheme stands for `http` and `https` alone. A filter written with that wildcard never sees a WebSocket, so the spec sends one to a host nobody allowed and reads back that it was refused.

**The guard sees Chromium alone.** git runs as a child process through dugite, so it reaches no Electron session. It goes to the remote the editor set, and is held by what the app calls rather than by a guard of its own. A report reaches no session either: it is a mail the editor writes in their own mail app, see [Error Handling](./error-handling.md#user-initiated-reports).

**The spellchecker is off**, so no word is checked and nothing downloads a dictionary. Electron turns it on by default, and Chromium takes its dictionaries from a host of Google's that nobody chose. Two settings turn it off, and only one of them keeps the dictionary away:

- `createWindow`'s `webPreferences` sets `spellcheck: false`, which is the setting Electron documents for a window.
- `refuseUnallowedConnections` gives each session an empty list of languages as that session is created, which is what the download reads.

Electron builds the spellchecker of a session while it creates that session, before the first line of the `ready` handler runs, and the loader of a dictionary reads the list of languages rather than whether the spellchecker is on. So `session.spellCheckerEnabled = false` stops nothing, at either place this app can call it: a run of the unpacked build with `--log-net-log`, in a profile of its own, asks `redirector.gvt1.com` for `en-us-10-2.bdic` about 30 ms after the network service starts. With the empty list the same run asks for nothing and writes no file, which [`tests/specs/main-security.spec.ts`](/tests/specs/main-security.spec.ts) reads back from the record of its own run and from the whole profile of that run, where no `.bdic` file sits. An empty list also reads back as `spellCheckerEnabled === false`.

macOS is the exception to the list of languages. It spells with the system's own spellchecker, so `setSpellCheckerLanguages` is a no-op there and `getSpellCheckerLanguages` answers the languages the system is set to, which is `en-US` on a runner of the CI. So the spec reads that list back on every other platform, and what says that nothing asked for a dictionary on macOS is the record of the run, which the spec reads everywhere.

The request is the browser process's own rather than a session's, so no guard above would see it either way, and Core's log of a run that made it holds no refusal.

**One address in a record is no request.** A record of a start holds `2001:4860:4860::8888` on port 443, which is Google Public DNS. It is a route check rather than a request, so read it as one. `strace -f -e trace=socket,connect,sendto,close` shows `socket(AF_INET6, SOCK_DGRAM, IPPROTO_IP)`, then a `connect` to that address, then the `close` of the same descriptor, with nothing sent in between. A `connect` on a UDP socket sends no packet, so this only asks the computer whether it has a way out over IPv6, and nothing leaves the computer. No list of hosts covers it, because there is no request to refuse. DNS over HTTPS is not what it is either: the same record says `"secure_dns_mode":0` with an empty `doh_config`, and `app.configureHostResolver({ secureDnsMode: 'off' })` in the first line of the `ready` handler leaves the address in the record as it is.

**Links**: `allowedLinkHosts` holds the hosts a link may lead to. `setWindowOpenHandler` denies every new window and opens a link to one of those hosts in the system browser instead, so elek.io Desktop itself connects to nothing when a link is clicked.

**Navigation**: `allowedNavigationOrigins` holds the origins the window may navigate to, which a `will-navigate` handler holds every navigation to. It is empty in a packaged build and holds the Vite dev server in development, so navigating the window away from the app is disabled in production. It is matched against the `origin` of an address, while the link list is matched against its `hostname`.

**A refusal names the host and nothing else.** A link an Entry holds can carry a credential and a log file can go with a report, so each of the three refusals writes down the host of the address and drops the rest.

**Custom File Protocol**:

Loading of Assets in the UI is handled via a custom file protocol `elek-io-local-file://` since the standard `file://` protocol in Electron has more privileges than in a browser. The renderer builds these URLs in `AssetDisplay`'s `toLocalFileSrc`, percent-encoding each path segment so a URL-significant character in the path (`#`, `?`, `%`, a space, for example from a profile folder like `C:\Users\a#b`) survives instead of truncating the path into a fragment or query. The handler resolves each request to a normalized, absolute native path (decoding that percent-encoding and collapsing `.`/`..` segments) and then serves it only when it is inside the Projects or tmp directory, matched with a trailing separator so a sibling like `projects-evil` cannot pass as a prefix of `projects`. A request it cannot parse fails closed. Because `net.fetch` follows symlinks and a git-backed Project can arrive from an untrusted source carrying a symlinked asset (git stores symlinks), the handler then resolves symlinks on both the request and the base directories with `realpath` and re-checks containment, serving the resolved path so no link is followed afterwards. This blocks directory traversal (including percent-encoded `..`), sibling-prefix escapes, and symlink escapes.

See [`src/main/index.ts`](/src/main/index.ts) (`registerCustomFileProtocol`) for the implementation and the "Custom file protocol" block in [`tests/specs/main-security.spec.ts`](/tests/specs/main-security.spec.ts) for the E2E coverage of the boundary, alongside the other main-process security guards (renderer isolation, the navigation guard, and external-link handling).

### Path Aliases

Configured in `tsconfig.json` and `electron.vite.config.ts`:

- `@root/*` → `./*`
- `@renderer/*` → `./src/renderer/*`

```typescript
import { useProject } from '@renderer/hooks/useProject';
import { queryOptions } from '@renderer/queries';
```

### TypeScript Setup

The two processes are type-checked under separate configs, because they run in different environments (Node for main and preload, the browser-like renderer for the UI).

- [`tsconfig.json`](/tsconfig.json) is a solution file with no sources of its own. It only references the two project configs.
- [`tsconfig.node.json`](/tsconfig.node.json) covers `src/main`, `src/preload`, `src/shared`, the IPC types in `src/index.d.ts`, `electron.vite.config.ts`, `playwright.config.ts` and `tests`. It extends `@tsconfig/node24` plus `@tsconfig/strictest`.
- [`tsconfig.web.json`](/tsconfig.web.json) covers `src/renderer`, `src/shared` and `src/index.d.ts`. It extends `@tsconfig/vite-react` plus `@tsconfig/strictest`, with `jsx: react-jsx`.

Both projects are `composite`, so the `check-types:node` / `check-types:web` scripts pass `--composite false` (a composite project cannot be type-checked directly with `--noEmit`). `pnpm check-types` runs both. Because both extend `@tsconfig/strictest`, expect strict null checks and `noUncheckedIndexedAccess`. A type error may appear in only one process, so check which config owns the file when something type-checks locally but not in the other process.

### Build Configuration

The app is built with [electron-vite](https://electron-vite.org/), which uses three separate configs in `electron.vite.config.ts`:

- **Main process** - ESM output, source maps enabled
- **Preload script** - CommonJS output (required by Electron's sandbox) with no external dependencies
- **Renderer process** - the TanStack Router plugin (auto-generates `routeTree.gen.ts`), the Vite React plugin, Tailwind CSS via `@tailwindcss/vite`, and automatic code-splitting on routes

For how these three builds decide what ships in the packaged app, the resulting rule for `dependencies` vs `devDependencies`, and what drives app size, see [Build and Packaging](./build-and-packaging.md).

### Known Considerations

- DevTools are opened automatically in development via `window.webContents.openDevTools()` in the development branch of `loadWindow` (see [`src/main/index.ts`](/src/main/index.ts)). The packaged branch keeps a commented-out call to uncomment when debugging a production build.
- The app sends no telemetry. There is no remote error tracker, no tracing and no session replay, so an error only ever reaches Core's local log files unless the user reports it themselves. For the full logging picture see [Error Handling](./error-handling.md). Why Sentry was removed, and what is planned instead, lives in the Cloud repository's `contributing/observability.md`.
- The app updates itself on Windows and Linux with `electron-updater`, from elek.io's own server, see [releasing.md](./releasing.md#how-an-installed-app-updates). macOS asks no feed until the app is signed.
- All Core methods are async in the renderer even when synchronous in Core (the IPC boundary requires it)
- The preload script must be CommonJS due to Electron's sandboxing limitations
- Hash routing is required for compatibility with Electron's `file://` protocol
