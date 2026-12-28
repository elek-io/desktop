import electronUpdater, {
  type AppUpdater,
  type Logger,
} from 'electron-updater';

import type ElekIoCore from '@elek-io/core';

import { updateStateSchema, type UpdateState } from '../shared/updateState.js';

/**
 * The feed every release build asks for an update, on elek.io's own server.
 *
 * It is written here rather than read from the `app-update.yml` the build puts
 * beside the app, so nothing on disk and no option at runtime moves a release
 * build to another address. It is the address the first `publish` entry of
 * electron-builder.yml names, which is where the feed is written, see
 * contributing/releasing.md.
 */
export const RELEASE_FEED_URL = 'https://download.elek.io/desktop';

/**
 * The variable that names a feed for a build that is not a release, such as
 * the stub the E2E tests serve. A release build never reads it.
 */
export const FEED_URL_VARIABLE = 'ELEK_IO_UPDATE_URL';

/**
 * What every install sends as `x-user-staging-id`.
 *
 * electron-updater sends a random id of the install in that header, for a
 * rollout to a share of the installs, and has no option that leaves it out. So
 * its value is replaced with one that is the same for every install, and the
 * header names nobody. elek.io rolls out to everybody at once, so nothing reads
 * it.
 */
export const STAGING_ID = '00000000-0000-0000-0000-000000000000';

/**
 * The feed this build asks for an update, or `null` when it asks none.
 *
 * Only Windows and Linux update. macOS updates come once the app is signed,
 * because macOS refuses an update of an app that is not. A release build asks
 * its fixed feed, and every other build asks only the feed the variable names,
 * so a build for development or for the tests asks nothing unless told to.
 */
export function updateFeedUrl({
  isRelease,
  platform,
  environment,
}: {
  isRelease: boolean;
  platform: NodeJS.Platform;
  environment: NodeJS.ProcessEnv;
}): string | null {
  if (platform !== 'win32' && platform !== 'linux') {
    return null;
  }

  if (isRelease) {
    return RELEASE_FEED_URL;
  }

  const url = environment[FEED_URL_VARIABLE];

  return url === undefined || url === '' ? null : url;
}

/**
 * Whether the system asks for a password to install an update.
 *
 * electron-updater installs a `.deb`, an `.rpm` and a `.pacman` through the
 * system's package manager, which it runs with `pkexec` or `sudo`. Windows
 * installs for the user alone, and an AppImage replaces its own file, so
 * neither asks.
 */
export function isPasswordAsked(updater: AppUpdater): boolean {
  return (
    updater instanceof electronUpdater.DebUpdater ||
    updater instanceof electronUpdater.RpmUpdater ||
    updater instanceof electronUpdater.PacmanUpdater
  );
}

/**
 * Whether a line electron-updater logs names the id of the install.
 *
 * electron-updater still makes up that id and logs it when it does, although
 * the header no longer sends it. A report can send the log, so those lines
 * stay out of it.
 */
export function namesTheInstall(message: string): boolean {
  return /user id/i.test(message);
}

/**
 * electron-updater's lines, written to Core's log the way every other line of
 * this process is, but for the lines that name the install.
 */
function updaterLogger(logger: ElekIoCore['logger']): Logger {
  const write =
    (level: 'debug' | 'info' | 'warn' | 'error') =>
    (message?: unknown): void => {
      const text = typeof message === 'string' ? message : String(message);

      if (namesTheInstall(text)) {
        return;
      }

      logger[level]({ source: 'desktop', message: text });
    };

  return {
    debug: write('debug'),
    info: write('info'),
    warn: write('warn'),
    error: write('error'),
  };
}

/**
 * Keeps elek.io Desktop up to date with electron-updater.
 *
 * It asks the feed once per start, downloads a newer version on its own and
 * installs it only when the editor clicks install, never when the app quits.
 * It never takes an older version, and electron-updater installs a file only
 * when its sha512 is the one the feed lists for it. What the window shows is
 * the state below, which it tells the window on every change.
 *
 * See contributing/releasing.md for where the feed comes from.
 */
export class Updater {
  private updater: AppUpdater | null = null;
  private current: UpdateState = { status: 'none' };

  constructor(
    private readonly logger: ElekIoCore['logger'],
    private readonly onChange: (state: UpdateState) => void
  ) {}

  /** Where the update stands, which the window reads when it opens. */
  get state(): UpdateState {
    return this.current;
  }

  /** Asks the feed for a newer version, and downloads one it finds. */
  start(feedUrl: string): void {
    const updater = electronUpdater.autoUpdater;
    this.updater = updater;

    updater.logger = updaterLogger(this.logger);
    updater.autoDownload = true;
    // The editor decides when an update installs, so a quit installs nothing.
    updater.autoInstallOnAppQuit = false;
    // Set although it is the default, so nothing here turns it on. Setting a
    // channel would, which is why none is set.
    updater.allowDowngrade = false;
    // The installer is a whole one, which keeps electron-updater from warning
    // on every download that it is not told so.
    updater.disableWebInstaller = true;
    updater.requestHeaders = { 'x-user-staging-id': STAGING_ID };
    // The bucket behind the server answers one range per request, see
    // electron-builder.yml.
    updater.setFeedURL({
      provider: 'generic',
      url: feedUrl,
      useMultipleRangeRequest: false,
    });

    updater.on('checking-for-update', () => {
      this.change({ status: 'checking' });
    });
    updater.on('update-not-available', () => {
      this.change({ status: 'none' });
    });
    updater.on('update-available', () => {
      this.change({ status: 'downloading' });
    });
    updater.on('update-downloaded', (event) => {
      this.onDownloaded(updater, event);
    });
    // electron-updater writes the error to the log itself, through the logger
    // above. An install that failed keeps the update it downloaded, which
    // `install` answers, so the editor can click install again.
    updater.on('error', () => {
      if (
        this.current.status !== 'ready' &&
        this.current.status !== 'installFailed'
      ) {
        this.change({ status: 'failed' });
      }
    });

    this.change({ status: 'checking' });
    void updater
      .checkForUpdates()
      .then((result) => {
        // `null` is an updater that does not run here, such as the AppImage
        // updater outside an AppImage.
        if (result === null) {
          this.change({ status: 'none' });
          return;
        }
        // The error event above answers a download that failed.
        result.downloadPromise?.catch(() => {});
      })
      .catch(() => {
        // The error event above answers a check that failed.
      });
  }

  /**
   * Installs the downloaded update and starts the app again, which is what
   * "Restart and install" promises. Silent, because the dialog already asked.
   *
   * Answers whether the install started, after which the app quits. One that
   * did not start, such as a `.deb` whose password prompt was cancelled,
   * leaves the app running, and electron-updater reports it with an `error`
   * while it is still inside this call. The state then says so, and the
   * update stays to be installed again.
   */
  install(): boolean {
    const current = this.current;
    if (
      this.updater === null ||
      (current.status !== 'ready' && current.status !== 'installFailed')
    ) {
      return false;
    }

    const failures: Error[] = [];
    const onFailure = (error: Error): void => {
      failures.push(error);
    };
    this.updater.on('error', onFailure);
    try {
      this.updater.quitAndInstall(true, true);
    } finally {
      this.updater.off('error', onFailure);
    }

    if (failures.length > 0) {
      this.change({ ...current, status: 'installFailed' });
      return false;
    }

    return true;
  }

  /**
   * The update downloaded, so the window may offer it.
   *
   * The version and the notes come from the feed, which is another system, so
   * they are parsed before they cross to the window. A feed this version cannot
   * read is not offered.
   */
  private onDownloaded(
    updater: AppUpdater,
    event: { version: string; releaseNotes?: unknown }
  ): void {
    const parsed = updateStateSchema.safeParse({
      status: 'ready',
      version: event.version,
      releaseNotes: event.releaseNotes ?? null,
      isPasswordAsked: isPasswordAsked(updater),
    });

    if (parsed.success === false) {
      this.logger.error({
        source: 'desktop',
        message: `Refused the update to ${event.version}, because the feed holds release notes that are no text`,
      });
      this.change({ status: 'failed' });
      return;
    }

    this.change(parsed.data);
  }

  private change(state: UpdateState): void {
    this.current = state;
    this.onChange(state);
  }
}
