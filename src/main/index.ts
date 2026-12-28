import { t } from '@lingui/core/macro';
import {
  app,
  BrowserWindow,
  type BrowserWindowConstructorOptions,
  dialog,
  ipcMain,
  nativeTheme,
  net,
  protocol,
  screen,
  shell,
} from 'electron';
import { realpath } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import Path from 'path';
import { type ZodType } from 'zod';

import { colors } from '@elek-io/branding';
import ElekIoCore, { CoreError } from '@elek-io/core';

import icon from '../../resources/icon.png?asset';
import { activateAppLocale } from '../shared/i18n.js';
import { serializeCoreError } from '../shared/ipcError.js';
import { errorLogAttributes } from '../shared/logError.js';
import { maskableTextSchema } from '../shared/maskText.js';
import { mailReportSchema } from '../shared/report.js';
import { type UpdateState } from '../shared/updateState.js';
import {
  unsavedChangesSchema,
  windowCloseAnswerSchema,
  type WindowCloseAnswer,
} from '../shared/windowClose.js';
import { windowThemeSchema, type WindowTheme } from '../shared/windowTheme.js';
import {
  allowedConnections,
  allowedLinkHosts,
  allowedNavigationOrigins,
  customFileProtocol,
  refuseUnallowedConnections,
} from './connections.js';
import { Report } from './report.js';
import { Updater, updateFeedUrl } from './updater.js';

/**
 * The smallest window elek.io Desktop supports, in CSS pixels at 100% zoom.
 * Below its width a screen starts to collide or clip. Its height is the
 * smallest the window opens at rather than a measured limit, since every pane
 * scrolls once the window is lower than what it holds.
 */
const minimumWindowSize = { width: 1168, height: 560 } as const;

/**
 * The height of the bar the window controls get to themselves, the first of the
 * header's two bars. The same on every system, so the header does not change
 * with it.
 */
const windowControlsBarHeight = 32;

/**
 * Where macOS puts the traffic lights. They are drawn by the system rather than
 * by the renderer, so their place is set here: 16 px from the left edge, and
 * 10 px down, which centers the 12 px buttons in the 32 px bar.
 */
const trafficLightPosition = { x: 16, y: 10 } as const;

/** Where somebody reports a start that failed, since the in-app report needs a running app. */
const issuesUrl = 'https://github.com/elek-io/desktop/issues';

class Main {
  public readonly customFileProtocol: string = customFileProtocol;
  /**
   * Where a build that is not packaged loads the renderer from, which is the
   * development server, or `undefined` for a packaged build.
   */
  private readonly rendererUrl = app.isPackaged
    ? undefined
    : process.env['ELECTRON_RENDERER_URL'];
  /**
   * The feed this build asks for an update, or `null` when it asks none.
   *
   * Read before the app is ready, because the guard of the connections needs
   * the host of it from the first request a session makes. See `updater.ts`.
   */
  private readonly feedUrl = updateFeedUrl({
    isRelease: import.meta.env.MAIN_VITE_IS_RELEASE === 'true',
    platform: process.platform,
    environment: process.env,
  });
  /** The origins the window may navigate to, see `connections.ts`. */
  private readonly navigationOrigins = allowedNavigationOrigins(
    this.rendererUrl
  );
  /** Every host this build may reach, see `connections.ts`. */
  private readonly connections = allowedConnections({
    feedUrl: this.feedUrl,
    rendererUrl: this.rendererUrl,
  });
  // Only a release build, which CD marks with MAIN_VITE_IS_RELEASE, talks to
  // the production elek.io Cloud. Every other build, dev and CI included, uses
  // the dev API. See contributing/build-and-packaging.md.
  private readonly cloudUrl =
    import.meta.env.MAIN_VITE_IS_RELEASE === 'true'
      ? 'https://api.elek.io'
      : 'https://api.dev.elek.io';
  private core: ElekIoCore | null = null;
  /**
   * The start, from the `ready` event to the first window being loaded, or
   * `null` until Electron is ready.
   *
   * An activation waits for it before it counts the windows, so a dock click
   * that lands while the start is still running never opens a window beside
   * the one the start is about to create, see `onAppActivate`.
   */
  private startup: Promise<void> | null = null;
  /**
   * Whether the window holds something nobody saved, as the renderer last said
   * over `electron:window:setUnsavedChanges`.
   *
   * One field for one window, which is all the app opens. A close is held only
   * while this is true, so the renderer that says it is the renderer that
   * answers the question, and a renderer with nothing unsaved holds nothing.
   */
  private hasUnsavedChanges = false;
  /**
   * Whether what is closing the window is a quit, so Discard ends the app
   * rather than leaving it running without a window on macOS.
   *
   * Electron aborts a quit when a window refuses to close and emits nothing to
   * say so, so this is cleared again when the question is answered with Keep
   * editing.
   */
  private isQuitting = false;
  /**
   * Hands the answer to the question an install asked back to that install,
   * or `null` while no install waits for one.
   *
   * An install asks the same question a close does, before anything else
   * happens, because electron-updater starts the installer before the app
   * quits. Once the installer runs, a question that keeps the window would
   * come too late.
   */
  private answerInstall: ((answer: WindowCloseAnswer) => void) | null = null;
  /**
   * Whether an install of an update started, so the close that its quit
   * brings is let through without the question, which the install asked
   * already.
   *
   * The renderer's claim in `hasUnsavedChanges` stays as it is meanwhile. An
   * install that did not start leaves the app running with what was typed, so
   * a later close has to ask again.
   */
  private isInstallingUpdate = false;

  constructor() {
    // Registered before the app is ready, so the default session is guarded
    // from the first request it makes, and so is every session created later,
    // such as the updater's own.
    refuseUnallowedConnections({
      allowed: this.connections,
      onRefused: (hostname) => this.onConnectionRefused(hostname),
    });

    // Handle creating/removing shortcuts on Windows when installing/uninstalling.
    // if (require('electron-squirrel-startup')) {
    //   app.quit();
    // }

    // Register app events
    app.on('ready', () => {
      // Held, because an activation has to wait for it rather than count the
      // windows while it runs, see `onAppActivate`.
      this.startup = this.onAppReady().catch(async (error: unknown) =>
        this.onAppReadyFailed(error)
      );
    });
    app.on('activate', () => {
      void this.onAppActivate();
    });
    app.on('before-quit', () => {
      this.isQuitting = true;
    });
    app.on('window-all-closed', () => this.onAppAllWindowsClosed());
    app.on('web-contents-created', (event, webContents) =>
      this.onAppWebContentsCreated(event, webContents)
    );
  }

  /**
   * Initializes Core, registers custom file protocol,
   * creates the first window and registers IPC handlers
   *
   * Needs to be called once Electron has finished initializing
   */
  private async onAppReady(): Promise<void> {
    this.core = new ElekIoCore({
      log: {
        level: app.isPackaged ? 'info' : 'debug',
        // Stamps `service.version` on every record we log, so a log file sent
        // without a report around it still says which build wrote it. Core
        // stamps its own version on its own records and cannot read ours.
        hostVersion: app.getVersion(),
      },
      cloud: {
        // Core ranks its option above ELEK_IO_CLOUD_URL, so check it here to
        // let one set at launch still win. The E2E fixture relies on that.
        url: process.env['ELEK_IO_CLOUD_URL'] ?? this.cloudUrl,
      },
    });
    this.logIdentity(this.core);
    const updater = new Updater(this.core.logger, (state) => {
      this.sendUpdateState(state);
    });
    const user = await this.core.user.get();

    if (user && user.localApi.isEnabled) {
      // Awaited, because start() settles once the port is bound or rejects, and
      // an unawaited rejection here would reach onAppReady's catch and exit the
      // app. A port already in use must not stop the app from launching, so the
      // failure is logged and the local API stays off. The User sees it off on
      // their profile page, which reads core.api.isRunning, and can start it
      // again there on a free port. Telling them why at launch needs a channel
      // from the main process to the renderer, which does not exist yet.
      try {
        await this.core.api.start(user.localApi.port);
      } catch (error) {
        this.core.logger.error({
          source: 'desktop',
          message:
            error instanceof CoreError && error.type === 'Conflict'
              ? `Could not start the local API because port ${user.localApi.port} is already in use`
              : 'Could not start the local API',
          meta: errorLogAttributes(error),
        });
      }
    }

    this.registerCustomFileProtocol();

    // Register the IPC handlers before loading the renderer. The renderer issues
    // IPC calls as soon as it mounts, so registering after the load would leave
    // a startup gap where a call arrives before its handler exists and rejects
    // with "No handler registered", which throwOnError turns into the root error
    // boundary on launch. They are registered once for the process and hold no
    // window of their own, so every window the app goes on to create is served
    // by them, see `windowOf`.
    this.registerIpcMain(this.core, updater, new Report(this.core));

    // The check starts before the window loads, so the window reads where it
    // stands rather than the moment before it began. See `updater.ts`.
    if (this.feedUrl !== null) {
      updater.start(this.feedUrl);
    }

    await this.loadWindow(this.createWindow());
  }

  /** Tells every window where the update stands, once it changed. */
  private sendUpdateState(state: UpdateState): void {
    for (const window of BrowserWindow.getAllWindows()) {
      if (window.isDestroyed() === false) {
        window.webContents.send('electron:update:stateChanged', state);
      }
    }
  }

  /**
   * Asks the question a close asks before an install, and answers what the
   * editor chose.
   *
   * The renderer that asked to install is the one that shows the question, and
   * its answer comes back over `electron:window:answerClose`, see
   * `answerInstall`.
   */
  private async askBeforeInstalling(
    sender: Electron.WebContents
  ): Promise<WindowCloseAnswer> {
    return new Promise((resolve) => {
      this.answerInstall = resolve;
      sender.send('electron:window:askBeforeClose');
    });
  }

  /**
   * Ends a start that failed, instead of leaving a running app without a window.
   *
   * A packaged app has no console anyone sees, so a native box says that the
   * app could not start. It says it in the words of whoever was opening the
   * app and carries nothing of the error itself: Core's message can hold the
   * address of a Git repository with its token, or the home folder, and a
   * native box has no Details to keep either behind, the way the error screen
   * does. Masking it here is no answer either, since Core is one of the things
   * that can fail and the call that masks is Core's.
   *
   * The error itself goes to the console, and to Core's log file when Core got
   * far enough to exist, where disposing Core flushes that record before the
   * process exits. Core may be what failed, so neither the console nor the box
   * depends on it.
   *
   * The box takes the system's language rather than the User's. Nothing read a
   * User at this point, and Core may be what failed, so the system is the only
   * language on hand. `app.getLocale()` answers once Electron is ready, which
   * it is here, since this only runs from the `ready` handler.
   */
  private async onAppReadyFailed(error: unknown): Promise<void> {
    // eslint-disable-next-line no-console
    console.error('Failed to initialize the app', error);

    activateAppLocale(app.getLocale());

    if (this.core !== null) {
      try {
        this.core.logger.error({
          source: 'desktop',
          message: 'Failed to initialize the app',
          meta: errorLogAttributes(error),
        });
        await this.core.dispose();
      } catch {
        // The console line above and the box below still report it
      }
    }

    // Composed outside the call, so the box's arguments stay a catalog message
    // and a value rather than a literal, which is what the lint rule asks for.
    const whatHappened = t`Something went wrong while starting, so no window could open. Starting it again is the first thing to try.`;
    const advice = t`If this keeps happening, please open an issue at ${issuesUrl}`;
    const detail = `${whatHappened}\n\n${advice}`;

    dialog.showErrorBox(t`elek.io Desktop could not start`, detail);
    app.exit(1);
  }

  /**
   * Writes which runtime is running, once per app start.
   *
   * Which build wrote a record is answered by `log.hostVersion` above, which
   * puts our version on the Resource of every record we log. What that cannot
   * carry is the runtime underneath, and a rendering bug is often specific to
   * one Chromium. Those three versions do not change while the app runs, so
   * once per start is enough and repeating them per record would be waste.
   *
   * A tail reaches back 24 hours, so an app left running for days drops this
   * record out of the window. That is survivable now: the version is on every
   * record either way, and only the runtime detail goes with it.
   */
  private logIdentity(core: ElekIoCore): void {
    const { electron, chrome, node } = process.versions;

    core.logger.info({
      source: 'desktop',
      message: `Desktop ${app.getVersion()} starting (electron ${electron}, chrome ${chrome}, node ${node})`,
      meta: {
        'elek.desktop.runtime.electron': electron,
        'elek.desktop.runtime.chrome': chrome,
        'elek.desktop.runtime.node': node,
      },
    });
  }

  /**
   * Creates a new window when the app is activated
   *
   * Triggered when launching the application for the first time,
   * attempting to re-launch the application when it's already running,
   * or clicking on the application's dock or taskbar icon.
   */
  private async onAppActivate(): Promise<void> {
    // The start is asynchronous and this arrives whenever the icon is clicked,
    // so it can land before the start created its window. Counting windows
    // then would make a second one, which the app has no state for: both
    // renderers would claim the one `hasUnsavedChanges` field, and a clean
    // window's answer would clear what the edited one claimed. So the start is
    // waited for first, and the count below is taken once there is something
    // to count.
    await app.whenReady();
    await this.startup;

    // On OS X it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (BrowserWindow.getAllWindows().length === 0) {
      await this.loadWindow(this.createWindow());
    }
  }

  private onAppAllWindowsClosed(): void {
    // Quit when all windows are closed, except on macOS. There, it's common
    // for applications and their menu bar to stay active until the user quits
    // explicitly with Cmd + Q.
    if (process.platform !== 'darwin') {
      app.quit();
    }
  }

  private onAppWebContentsCreated(
    _event: {
      preventDefault: () => void;
      readonly defaultPrevented: boolean;
    },
    webContents: Electron.WebContents
  ): void {
    // Disable the creation of new windows e.g. by using target="_blank"
    // Instead, let the operating system handle this event's url if it's in the whitelist
    // and open external links inside the default browser
    // @see https://www.electronjs.org/docs/latest/tutorial/security#14-disable-or-limit-creation-of-new-windows
    // @todo in the future we can also allow mailto: URL's etc.
    webContents.setWindowOpenHandler(({ url }) => {
      const parsedUrl = new URL(url);

      if (allowedLinkHosts.includes(parsedUrl.hostname) === false) {
        // Only the host of the link, never the whole address: a link an Entry
        // holds can carry a credential, and this record reaches a log file a
        // report can send.
        this.core?.logger.error({
          source: 'desktop',
          message: `Prevented opening a link to the untrusted host "${parsedUrl.hostname}"`,
        });

        return { action: 'deny' };
      }

      setImmediate(() => {
        void shell.openExternal(url);
      });
      return { action: 'deny' };
    });
  }

  /**
   * Creates a new window with security in mind and loads the frontend
   */
  private createWindow(): BrowserWindow {
    const initialWindowSize = this.getInitialWindowSize();

    const options: BrowserWindowConstructorOptions = {
      width: initialWindowSize.width,
      height: initialWindowSize.height,
      // Electron enforces the smallest window the app supports, so no screen
      // can be dragged into collapsing. The zoom levels the app offers have to
      // stay above it too, since the minimum is in CSS pixels.
      minWidth: minimumWindowSize.width,
      minHeight: minimumWindowSize.height,
    };

    // Overwrite webPreferences to always load the correct preload script
    // and explicitly enable security features - although Electron > v28 should set these by default
    options.webPreferences = {
      preload: Path.join(__dirname, '../preload/index.cjs'),
      disableBlinkFeatures: 'Auxclick', // @see https://github.com/doyensec/electronegativity/wiki/AUXCLICK_JS_CHECK
      nodeIntegration: false,
      contextIsolation: true, // @see https://github.com/doyensec/electronegativity/wiki/CONTEXT_ISOLATION_JS_CHECK
      sandbox: true, // @see https://github.com/doyensec/electronegativity/wiki/SANDBOX_JS_CHECK
      // Off in the renderer, which is where Chromium would check a word. The
      // session it runs in carries no language to check one in either, see
      // `connections.ts`.
      spellcheck: false,
    };
    if (process.platform === 'linux') {
      options.icon = icon;
    }
    options.frame = false;
    options.titleBarStyle = 'hidden';
    // The window controls keep the header's first bar to themselves, as high as
    // that bar on every system. Which theme the renderer resolved to is only
    // known once it mounts and calls `electron:window:setTheme`, so the overlay
    // starts on the system's preference.
    options.titleBarOverlay = this.titleBarOverlayFor(
      nativeTheme.shouldUseDarkColors ? 'dark' : 'light'
    );
    if (process.platform === 'darwin') {
      options.trafficLightPosition = trafficLightPosition;
    }

    const window = new BrowserWindow(options);

    window.webContents.on('will-navigate', (event, urlToLoad) =>
      this.onWindowWebContentsWillNavigate(event, urlToLoad)
    );
    window.on('close', (event) => this.onWindowClose(window, event));
    // A fresh document has saved nothing yet and has not said anything about
    // itself, so a reload leaves no claim of the document before it behind.
    window.webContents.on('did-finish-load', () => {
      this.hasUnsavedChanges = false;
      // A question an install asked went with the document before, so that
      // install installs nothing, and no answer of the new document reaches it.
      this.answerInstall?.('keep');
      this.answerInstall = null;
    });

    return window;
  }

  /**
   * Holds the window open while the renderer still has something nobody saved,
   * and asks the renderer to put the question on screen.
   *
   * The question is ci's own discard dialog in the window, named by the page,
   * rather than a native box, which could draw neither a red Discard nor a
   * ghost Keep editing and would not know what page is open. So this process
   * only stops the close and hands the question over, and closes once the
   * renderer answers with Discard over `electron:window:answerClose`.
   *
   * A close is held only while the renderer said there is something unsaved,
   * which is a claim only a living renderer makes. A crashed one can show no
   * question, so nothing of it is held either and the window closes.
   *
   * `close` is emitted before the document's own unload events, which is why
   * the leave guard in the renderer keeps TanStack Router's `beforeunload` off:
   * a `beforeunload` that cancels would stop the close again after this handler
   * let it through, and without a `will-prevent-unload` handler nobody would be
   * told.
   */
  private onWindowClose(window: BrowserWindow, event: Electron.Event): void {
    if (
      this.hasUnsavedChanges === false ||
      this.isInstallingUpdate ||
      window.webContents.isCrashed()
    ) {
      return;
    }

    event.preventDefault();
    window.webContents.send('electron:window:askBeforeClose');
  }

  /**
   * Loads the renderer into an already created window.
   *
   * Kept separate from createWindow so the caller can register the IPC handlers
   * on the window before the renderer starts running. That ordering closes the
   * startup race where a renderer IPC call could arrive before its handler is
   * registered.
   */
  private async loadWindow(window: BrowserWindow): Promise<void> {
    try {
      if (app.isPackaged) {
        // Desktop is in production
        // Load the static index.html directly
        await window.loadFile(Path.join(__dirname, `../renderer/index.html`));
        // Uncomment to debug a production build
        // window.webContents.openDevTools();
      } else {
        // Desktop is in development
        if (this.rendererUrl === undefined) {
          throw new Error(`"process.env['ELECTRON_RENDERER_URL']" is empty`);
        }
        this.core?.logger.info({
          source: 'desktop',
          message: `Loading frontend in development by URL: ${this.rendererUrl}`,
        });
        await window.loadURL(this.rendererUrl);
        window.webContents.openDevTools();
      }
    } catch (error) {
      // A window closed while its load still runs rejects that load too, and
      // that is no failed start: nothing is left to load into, and the box a
      // failed start shows would ask somebody who is already closing the app
      // to acknowledge it. A close takes the window's web contents down first
      // and the window itself a tick later, so the rejection can arrive while
      // only the contents are gone, which is why both are asked.
      if (window.isDestroyed() || window.webContents.isDestroyed()) {
        this.core?.logger.warn({
          source: 'desktop',
          message: 'Loading the window stopped, because it was closed',
          meta: errorLogAttributes(error),
        });
        return;
      }

      // Electron rejects a pending load with ERR_ABORTED as soon as another
      // main frame navigation starts, even one the navigation guard blocks. Our
      // document is already showing by then, since only it can start one, so
      // the window keeps working. Any other failure means it could not load.
      if (
        error instanceof Error &&
        'code' in error &&
        error.code === 'ERR_ABORTED'
      ) {
        this.core?.logger.warn({
          source: 'desktop',
          message: 'Loading the window was interrupted by another navigation',
          meta: errorLogAttributes(error),
        });
        return;
      }
      throw error;
    }
  }

  /**
   * The style of the window controls overlay for one theme.
   *
   * Both colors come from the brand package, the ground the header sits on and
   * the text color on it, so the overlay carries no color of its own. Electron
   * ignores them on macOS, where the traffic lights are drawn in the system's
   * colors, and takes the height everywhere.
   */
  private titleBarOverlayFor(theme: WindowTheme): {
    color: string;
    symbolColor: string;
    height: number;
  } {
    return {
      color: colors[theme].sidebar.hex,
      symbolColor: colors[theme].foreground.hex,
      height: windowControlsBarHeight,
    };
  }

  /**
   * Returns the initial window size based on the primary display
   */
  private getInitialWindowSize(): {
    width: number;
    height: number;
  } {
    const display = screen.getPrimaryDisplay();
    const displaySize = display.workAreaSize;
    const aspectRatioFactor = 16 / 9;

    const windowProps = {
      width: 0,
      height: 0,
    };

    if (displaySize.width >= displaySize.height) {
      // Use 80% of possible height and set width to match 16/9
      windowProps.height = Math.round(displaySize.height * 0.8);
      windowProps.width = Math.round(windowProps.height * aspectRatioFactor);
    } else {
      // Use 80% of possible width and set height to match 16/9
      windowProps.width = Math.round(displaySize.width * 0.8);
      windowProps.height = Math.round(windowProps.width * aspectRatioFactor);
    }

    // The window opens at least at the smallest size the app supports and at
    // most at the size of the screen, so a small display gets its whole work
    // area instead of a window hanging off it.
    return {
      width: Math.min(
        Math.max(windowProps.width, minimumWindowSize.width),
        displaySize.width
      ),
      height: Math.min(
        Math.max(windowProps.height, minimumWindowSize.height),
        displaySize.height
      ),
    };
  }

  /**
   * Prevents loading untrusted origins internally / inside elek.io Desktop
   *
   * @see https://github.com/doyensec/electronegativity/wiki/AUXCLICK_JS_CHECK
   */
  private onWindowWebContentsWillNavigate(
    event: Electron.Event<Electron.WebContentsWillNavigateEventParams>,
    urlToLoad: string
  ): void {
    const parsedUrl = new URL(urlToLoad);

    if (this.navigationOrigins.includes(parsedUrl.origin) === false) {
      event.preventDefault();
      // Only the host of the address, for the reason the refused link above
      // keeps only its own.
      this.core?.logger.error({
        source: 'desktop',
        message: `Prevented navigating the window to the untrusted host "${parsedUrl.hostname}"`,
      });
    }
  }

  /**
   * Writes down a request elek.io Desktop was not allowed to send, by the host
   * it would have reached, see `connections.ts`.
   *
   * A refusal before Core exists writes nothing, since Core holds the log.
   */
  private onConnectionRefused(hostname: string): void {
    this.core?.logger.error({
      source: 'desktop',
      message: `Refused a request to the host "${hostname}", which elek.io Desktop is not allowed to reach`,
    });
  }

  /**
   * Registers a custom file protocol to load files from the local file system
   */
  private registerCustomFileProtocol(): void {
    protocol.handle(this.customFileProtocol, async (request) => {
      if (!this.core) {
        // Not using Core's logger here, since Core is what is missing
        // eslint-disable-next-line no-console
        console.error(
          'Trying to handle custom file protocol but Core is not initialized.'
        );
        return new Response('Internal Server Error', { status: 500 });
      }

      const forbidden = new Response(
        'Forbidden: Tried to load a file from outside of elek.io Projects directory',
        { status: 403 }
      );

      // Resolve the request to a normalized, absolute native path before the
      // containment check. The renderer builds a file-style URL (empty
      // authority, forward slashes), so swap the custom scheme for `file:` and
      // let Node turn it back into a native path. fileURLToPath decodes
      // percent-encoding (so a "%2e%2e" cannot smuggle a "..") and rebuilds a
      // Windows drive path (`/D:/dir` becomes `D:\dir`), then Path.resolve
      // collapses any "."/".." segments. So the path we check is the path we
      // would actually read. A URL we cannot parse fails closed.
      let absoluteFilePath: string;
      try {
        absoluteFilePath = Path.resolve(
          fileURLToPath(
            request.url.replace(`${this.customFileProtocol}://`, 'file://')
          )
        );
      } catch (error) {
        this.core.logger.error({
          source: 'desktop',
          message: `Could not resolve requested file URL "${request.url}".`,
          meta: errorLogAttributes(error),
        });
        return forbidden;
      }

      // Only serve files inside the Projects or tmp directories. Match "<dir>"
      // and "<dir><sep>" so a sibling like "projects-evil" cannot slip through
      // as a bare string prefix of "projects".
      const isWithin = (candidate: string, directory: string): boolean =>
        candidate === directory || candidate.startsWith(directory + Path.sep);

      if (
        isWithin(absoluteFilePath, this.core.util.pathTo.projects) === false &&
        isWithin(absoluteFilePath, this.core.util.pathTo.tmp) === false
      ) {
        this.core.logger.error({
          source: 'desktop',
          message: `Tried to load file "${absoluteFilePath}" outside of the Projects or tmp directory.`,
        });
        return forbidden;
      }

      // Lexical containment is not enough: `net.fetch` follows symlinks. Core is
      // git-backed and Projects move between machines, so a Project imported
      // from an untrusted source can carry an asset that is a symlink whose own
      // path sits inside `projects` but points outside it (lfs/x.png ->
      // /etc/passwd). Resolve symlinks on both the request and the base
      // directories, then re-check, so only bytes that physically live inside
      // the Projects or tmp directory are served, and fetch the resolved path so
      // no further link is followed. A missing file or broken link fails closed.
      let resolvedFilePath: string;
      let resolvedProjects: string;
      let resolvedTmp: string;
      try {
        [resolvedFilePath, resolvedProjects, resolvedTmp] = await Promise.all([
          realpath(absoluteFilePath),
          realpath(this.core.util.pathTo.projects),
          realpath(this.core.util.pathTo.tmp),
        ]);
      } catch (error) {
        this.core.logger.error({
          source: 'desktop',
          message: `Could not resolve the real path of "${absoluteFilePath}".`,
          meta: errorLogAttributes(error),
        });
        return forbidden;
      }

      if (
        isWithin(resolvedFilePath, resolvedProjects) === false &&
        isWithin(resolvedFilePath, resolvedTmp) === false
      ) {
        this.core.logger.error({
          source: 'desktop',
          message: `Tried to load file "${absoluteFilePath}" resolving through a link to "${resolvedFilePath}" outside of the Projects or tmp directory.`,
        });
        return forbidden;
      }

      return await net.fetch(pathToFileURL(resolvedFilePath).href);
    });
  }

  /**
   * What the renderer sent on one of the channels that drive the window, or a
   * rejected call.
   *
   * The renderer is the process that runs content somebody else wrote, so
   * nothing it sends over one of those channels is taken as it arrives. A value
   * the schema does not accept rejects the call and is logged like the other
   * refusals in this process, and the rejection's message names every problem
   * the schema found and where it sits, which is what the caller sees.
   *
   * The message is built from those problems rather than from the value
   * itself: `ipcRenderer.invoke` carries a BigInt and a value that points at
   * itself, and `JSON.stringify` throws on both, which would leave the refusal
   * without a record at all.
   */
  private fromRenderer<T>(
    core: ElekIoCore,
    schema: ZodType<T>,
    value: unknown,
    refusal: string
  ): T {
    const parsed = schema.safeParse(value);

    if (parsed.success === false) {
      const problems = parsed.error.issues
        .map((issue) => {
          const at = issue.path.map((part) => String(part)).join('.');

          return at === '' ? issue.message : `${at}: ${issue.message}`;
        })
        .join('; ');
      const errorMessage = `${refusal}: ${problems}`;
      core.logger.error({
        source: 'desktop',
        message: errorMessage,
      });
      throw new Error(errorMessage);
    }

    return parsed.data;
  }

  /**
   * A failure of Core as the renderer can read it again.
   *
   * Electron serializes a thrown error to the plain Error shape, which drops
   * the CoreError subclass, its `type`, its stack, its cause and what it
   * refused for (the renderer receives a frameless error). All five are
   * encoded into the message so the renderer can recover them with
   * `parseIpcError`, which is what lets a dialog answer a type in place rather
   * than letting it take the whole screen. `serializeCoreError` decides which
   * causes may cross. Everything else is handed on unchanged.
   *
   * Every channel that can raise a `CoreError` goes through this, the ones
   * bound to Core and the ones of this process that call Core themselves, such
   * as the log file of a report.
   */
  private asRendererError(error: unknown): unknown {
    if (error instanceof CoreError) {
      return new Error(
        serializeCoreError(
          error.type,
          error.message,
          error.stack,
          error.cause,
          error.reason
        ),
        // The encoded message is what the renderer reads. The cause is
        // attached so the original stays reachable in this process.
        { cause: error }
      );
    }

    return error;
  }

  /**
   * The window the renderer that called is drawn in, or `null` when the call
   * came from something that is no window.
   *
   * Asked per call rather than captured once. The handlers are registered a
   * single time, while a window is created again whenever the app is activated
   * without one, which macOS does from the dock. A window held from
   * registration is destroyed by then and everything done to it throws, so
   * every handler that drives a window reads it off the call instead.
   */
  private windowOf(
    event: Electron.IpcMainInvokeEvent
  ): Electron.BrowserWindow | null {
    return BrowserWindow.fromWebContents(event.sender);
  }

  /**
   * Registers IPC handlers for the main process
   */
  private registerIpcMain(
    core: ElekIoCore,
    updater: Updater,
    report: Report
  ): void {
    // The channels outside the map below: the three things the renderer may say
    // about its window, the two file dialogs it opens, the two calls about an
    // update and the five of Report an issue, which drive Electron rather than
    // Core, and the one Core call the renderer hands a text of its own. Each of
    // the three window channels takes one named value, which is parsed here, so
    // neither a color nor any other window option crosses from the renderer.
    // The two update channels take nothing from the renderer at all, and of the
    // report's five only the two that compose a mail do, parsed here as well.

    // A file dialog belongs to the window that asked for it, which the call
    // says rather than the registration, see `windowOf`. Without a window it
    // is shown on its own instead of over one that is gone. The options are
    // Electron's own and are not parsed: a renderer that can open a dialog can
    // already hand `core:assets:create` any path, which Core parses.
    ipcMain.handle(
      'electron:dialog:showOpenDialog',
      async (event, options: Electron.OpenDialogOptions) => {
        const senderWindow = this.windowOf(event);

        return senderWindow === null
          ? await dialog.showOpenDialog(options)
          : await dialog.showOpenDialog(senderWindow, options);
      }
    );
    ipcMain.handle(
      'electron:dialog:showSaveDialog',
      async (event, options: Electron.SaveDialogOptions) => {
        const senderWindow = this.windowOf(event);

        return senderWindow === null
          ? await dialog.showSaveDialog(options)
          : await dialog.showSaveDialog(senderWindow, options);
      }
    );

    // What a text must not say once somebody reads or copies it, masked where
    // Core runs, because the rules read this process's home directory. The
    // renderer composes the error screen's details and shows what comes back,
    // see `shared/maskText.ts`.
    ipcMain.handle('core:logger:mask', (_event, text: unknown) =>
      core.logger.mask(
        this.fromRenderer(
          core,
          maskableTextSchema,
          text,
          'Refused to mask something that is not a text'
        )
      )
    );
    ipcMain.handle('electron:window:setTheme', (event, theme: unknown) => {
      const parsed = this.fromRenderer(
        core,
        windowThemeSchema,
        theme,
        'Refused to set a title bar theme that is neither "light" nor "dark"'
      );

      // Only Windows and Linux draw a Window Controls Overlay this can restyle.
      // macOS draws its traffic lights in the system's own colors and has no
      // `setTitleBarOverlay`.
      if (process.platform === 'darwin') {
        return;
      }

      this.windowOf(event)?.setTitleBarOverlay(this.titleBarOverlayFor(parsed));
    });

    // Whether the window holds something nobody saved, which decides whether a
    // close is held for the question. See `onWindowClose`.
    ipcMain.handle(
      'electron:window:setUnsavedChanges',
      (_event, hasUnsavedChanges: unknown) => {
        this.hasUnsavedChanges = this.fromRenderer(
          core,
          unsavedChangesSchema,
          hasUnsavedChanges,
          'Refused to set whether the window holds unsaved changes to something that is neither true nor false'
        );
      }
    );

    // The answer to the question the renderer put on screen for a close this
    // process held.
    ipcMain.handle('electron:window:answerClose', (event, answer: unknown) => {
      const parsed = this.fromRenderer(
        core,
        windowCloseAnswerSchema,
        answer,
        'Refused an answer to the question before closing that is neither "discard" nor "keep"'
      );

      // An install that asked waits for this answer, see `answerInstall`.
      const answerInstall = this.answerInstall;
      this.answerInstall = null;

      if (parsed === 'keep') {
        // The window stays and so does what was typed. A quit this close
        // belonged to was aborted with it, so the next close is just a close,
        // and an install that asked installs nothing.
        this.isQuitting = false;
        answerInstall?.('keep');
        return;
      }

      // An install quits the app itself, once its installer runs. The claim
      // stays, because an install that does not start leaves the app running
      // with what was typed, see `isInstallingUpdate`.
      if (answerInstall !== null) {
        answerInstall('discard');
        return;
      }

      // What was typed is let go of, so the close this process held goes
      // through. The window that asked is the one that is closed, and it is
      // closed from here rather than from the renderer, which cannot close its
      // own window.
      this.hasUnsavedChanges = false;

      if (this.isQuitting) {
        app.quit();
        return;
      }

      this.windowOf(event)?.close();
    });

    // Where the update stands, and the click that installs it. Install asks
    // the question a close asks first, while the window holds something nobody
    // saved, because the installer starts before the app quits. A crashed
    // renderer can show no question, so it holds nothing, as a close does.
    ipcMain.handle('electron:update:getState', () => updater.state);
    ipcMain.handle('electron:update:install', async (event) => {
      if (this.hasUnsavedChanges && event.sender.isCrashed() === false) {
        const answer = await this.askBeforeInstalling(event.sender);

        if (answer === 'keep') {
          return;
        }
      }

      // The quit an install brings closes the window without asking again.
      // An install that did not start says so in the update's state, and the
      // window keeps what it holds, so its next close asks.
      this.isInstallingUpdate = true;
      this.isInstallingUpdate = updater.install();
    });

    // Report an issue, which writes a mail the editor sends from their own mail
    // app. The log file is saved first, over the window that asked, and the
    // mail names it. The renderer hands over the kind of report, whether it
    // added the log file and the error the screen failed with, and nothing
    // else: the address, the subject and every word of the mail are this
    // process's own, see `report.ts`.
    ipcMain.handle('electron:report:saveLog', async (event) => {
      try {
        return await report.saveLog(this.windowOf(event));
      } catch (error) {
        // Core writes the file, so its refusal reaches the dialog with its
        // type, which is what lets the dialog say why rather than take the
        // screen, see `asRendererError`.
        throw this.asRendererError(error);
      }
    });
    ipcMain.handle('electron:report:openMail', async (_event, value: unknown) =>
      report.openMail(
        this.fromRenderer(
          core,
          mailReportSchema,
          value,
          'Refused to open a mail for something that is no report'
        )
      )
    );
    // The same mail, read rather than opened, which the dialog shows to copy.
    // Nothing here asks the system whether it has a mail app, so the three
    // parts stand whatever the mail app did, see `report.ts`.
    ipcMain.handle('electron:report:getMail', async (_event, value: unknown) =>
      report.getMail(
        this.fromRenderer(
          core,
          mailReportSchema,
          value,
          'Refused to read the mail of something that is no report'
        )
      )
    );
    // The two the dialog answers nothing about. A drag has to start while the
    // renderer's own drag does, which is what Electron's drag and drop asks
    // for, and showing a folder answers nothing either way.
    ipcMain.on('electron:report:dragLog', (event) => {
      report.dragLog(event.sender);
    });
    ipcMain.on('electron:report:showLog', () => {
      report.showLog();
    });

    const channelToHandlerMap = {
      'core:api:start': core.api.start.bind(core.api),
      'core:api:isRunning': core.api.isRunning.bind(core.api),
      'core:api:stop': core.api.stop.bind(core.api),
      'core:logger:info': core.logger.info.bind(core.logger),
      'core:logger:warn': core.logger.warn.bind(core.logger),
      'core:logger:error': core.logger.error.bind(core.logger),
      'core:logger:fileErrors': core.logger.fileErrors.bind(core.logger),
      'core:user:get': core.user.get.bind(core.user),
      'core:user:set': core.user.set.bind(core.user),
      'core:projects:create': core.projects.create.bind(core.projects),
      'core:projects:list': core.projects.list.bind(core.projects),
      'core:projects:read': core.projects.read.bind(core.projects),
      'core:projects:history': core.projects.history.bind(core.projects),
      'core:projects:update': core.projects.update.bind(core.projects),
      'core:projects:upgrade': core.projects.upgrade.bind(core.projects),
      'core:projects:getChanges': core.projects.getChanges.bind(core.projects),
      'core:projects:clone': core.projects.clone.bind(core.projects),
      'core:projects:synchronize': core.projects.synchronize.bind(
        core.projects
      ),
      'core:projects:setRemoteOriginUrl': core.projects.setRemoteOriginUrl.bind(
        core.projects
      ),
      'core:projects:delete': core.projects.delete.bind(core.projects),
      'core:releases:list': core.releases.list.bind(core.releases),
      'core:releases:changes': core.releases.changes.bind(core.releases),
      'core:releases:prepare': core.releases.prepare.bind(core.releases),
      'core:releases:create': core.releases.create.bind(core.releases),
      'core:assets:count': core.assets.count.bind(core.assets),
      'core:assets:list': core.assets.list.bind(core.assets),
      'core:assets:create': core.assets.create.bind(core.assets),
      'core:assets:read': core.assets.read.bind(core.assets),
      'core:assets:update': core.assets.update.bind(core.assets),
      'core:assets:delete': core.assets.delete.bind(core.assets),
      'core:assets:save': core.assets.save.bind(core.assets),
      'core:collections:list': core.collections.list.bind(core.collections),
      'core:collections:create': core.collections.create.bind(core.collections),
      'core:collections:read': core.collections.read.bind(core.collections),
      'core:collections:update': core.collections.update.bind(core.collections),
      'core:collections:delete': core.collections.delete.bind(core.collections),
      'core:components:list': core.components.list.bind(core.components),
      'core:components:count': core.components.count.bind(core.components),
      'core:components:create': core.components.create.bind(core.components),
      'core:components:read': core.components.read.bind(core.components),
      'core:components:update': core.components.update.bind(core.components),
      'core:components:delete': core.components.delete.bind(core.components),
      'core:destinations:list': core.destinations.list.bind(core.destinations),
      'core:entries:count': core.entries.count.bind(core.entries),
      'core:entries:list': core.entries.list.bind(core.entries),
      'core:entries:create': core.entries.create.bind(core.entries),
      'core:entries:read': core.entries.read.bind(core.entries),
      'core:entries:history': core.entries.history.bind(core.entries),
      'core:entries:update': core.entries.update.bind(core.entries),
      'core:entries:delete': core.entries.delete.bind(core.entries),
    } as const;

    type Channel = keyof typeof channelToHandlerMap;

    (Object.keys(channelToHandlerMap) as Channel[]).forEach((channel) => {
      const handler = channelToHandlerMap[channel] as (
        ...args: unknown[]
      ) => unknown;

      ipcMain.handle(channel, async (_event, ...args: unknown[]) => {
        try {
          return await handler(...args);
        } catch (error) {
          throw this.asRendererError(error);
        }
      });
    });
  }
}

export default new Main();

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and import them here.
