import { AxeBuilder } from '@axe-core/playwright';
import {
  test as base,
  type ElectronApplication,
  type Page,
  type TestInfo,
  _electron as electron,
  expect,
} from '@playwright/test';
import { parseElectronApp } from 'electron-playwright-helpers';
import { type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import path from 'node:path';

/**
 * Returns the path to the unpacked build for the current platform
 *
 * Selected explicitly instead of using findLatestBuild,
 * since that picks whatever artifact was modified last and a full
 * "pnpm build" leaves installers in "dist" that are newer than
 * the unpacked directory
 */
function findUnpackedBuild(): string {
  const candidates = ['linux-unpacked', 'win-unpacked', 'mac-arm64', 'mac'];

  for (const candidate of candidates) {
    const path = `dist/${candidate}`;

    if (existsSync(path)) {
      return path;
    }
  }

  throw new Error(
    'No unpacked build found in "dist". Run "pnpm build" or the faster "pnpm build:unpack" first'
  );
}

/**
 * The per-test data directories, kept short on purpose.
 *
 * Core runs git inside `<dataDir>/projects/<uuid>`, and on Windows a
 * `git show <rev>:<path>` in the history diff resolves that arg against the
 * project dir and overflows the 260-char MAX_PATH once the path gets deep.
 * `testInfo.outputPath()` nests under the long test-title folder, which tips CI
 * over the limit, so hash the test into a short dir under `test-results`
 * instead. The hash is deterministic per test, retry and repeat, so
 * `relaunchApp` gets the same dirs back while two copies of one test under
 * `--repeat-each` get dirs of their own and cannot sweep each other's. Once a
 * future Core enables `core.longpaths`, git accepts any length and this can go
 * back to `testInfo.outputPath()`.
 */
export function testDataDirs(testInfo: TestInfo): {
  dataDir: string;
  userDataDir: string;
} {
  const key = `${testInfo.titlePath.join('|')}#${testInfo.retry}#${testInfo.repeatEachIndex}`;
  const hash = createHash('sha1').update(key).digest('hex').slice(0, 10);
  const root = path.join(testInfo.project.outputDir, 'd', hash);
  return {
    dataDir: path.join(root, 'core'),
    userDataDir: path.join(root, 'user'),
  };
}

/**
 * A closed loopback port, where a send is refused at once. Core maps that to
 * `PreconditionFailed`, which is the failure the report dialog is built around,
 * and it needs neither a stub server nor a network.
 */
const UNREACHABLE_CLOUD_URL = 'http://127.0.0.1:1';

/**
 * Launch the unpacked build for the current platform.
 *
 * Extracted from the `electronApp` fixture so a spec can relaunch against the
 * same data directory to test survival across a process restart (see
 * `relaunchApp`). The data stores are isolated per test: Core's project data via
 * ELEK_IO_DATA_DIR (read at startup, see testing.md) and Electron's own userData
 * (Chromium profile, localStorage, caches) via Chromium's --user-data-dir switch,
 * which Electron honors without any test-only code in the app. Both default to a
 * short per-test dir (see testDataDirs), overridable to reuse a dir across a
 * relaunch. ELEK_IO_CLOUD_URL points every launch at a closed port unless a
 * spec passes a local stub, so no test can send a report to a real Cloud.
 */
export async function launchApp(
  testInfo: TestInfo,
  overrides: {
    dataDir?: string;
    userDataDir?: string;
    cloudUrl?: string;
    /** Set on top of the inherited environment, such as a broken D-Bus */
    env?: Record<string, string>;
    /**
     * The language of the computer the app is started on, as Chromium's
     * `--lang` switch sets it. It is what `app.getLocale()` in the main
     * process and `navigator.language` in the renderer answer, which is where
     * the app takes its language from while no User exists.
     *
     * English unless a spec asks for another one, so every spec reads the app
     * in the language its words are written in whatever the machine running
     * the suite is set to. Without it the suite would be green on an English
     * computer and red on a German one, the same reason the device scale
     * factor is forced below.
     */
    lang?: string;
  } = {}
): Promise<ElectronApplication> {
  const appInfo = parseElectronApp(findUnpackedBuild());

  const defaults = testDataDirs(testInfo);
  const dataDir = overrides.dataDir ?? defaults.dataDir;
  const userDataDir = overrides.userDataDir ?? defaults.userDataDir;

  // Inherit the environment but skip undefined values,
  // since Playwright only accepts strings
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined) {
      env[key] = value;
    }
  }
  env['ELEK_IO_DATA_DIR'] = dataDir;
  // Never let a test reach a real elek.io Cloud, dev included, or every run
  // would file reports there. Sending a report is the one thing in the app that
  // talks to elek.io and the reporting specs press Send.
  env['ELEK_IO_CLOUD_URL'] = overrides.cloudUrl ?? UNREACHABLE_CLOUD_URL;
  // Electron based terminals like the one in VSCode set this variable,
  // which would turn the launched app into a plain Node process
  // and fail the launch with "Process failed to launch!"
  delete env['ELECTRON_RUN_AS_NODE'];
  Object.assign(env, overrides.env);

  // No main script argument on purpose, packaged builds load their bundled
  // app on their own. Playwright adds --no-sandbox on Linux itself, so
  // unpacked builds without the SUID sandbox helper run fine on CI.
  //
  // The window runs at one device pixel per CSS pixel whatever the display
  // says. Every size a spec reads is in CSS pixels at 100% zoom, from the
  // smallest window the app supports to a focus ring's 2 px offset, and on a
  // display that reports a fractional scale, as a HiDPI laptop does, Chromium
  // snaps each of them to whole device pixels: the window keeps 1169 by 562
  // where a spec asked for 1168 by 560, and an offset of 2 px computes to
  // 1.91. CI runs at 1x, so without this the suite is green there and red on
  // the machine it was written on.
  const app = await electron.launch({
    executablePath: appInfo.executable,
    args: [
      `--user-data-dir=${userDataDir}`,
      '--force-device-scale-factor=1',
      `--lang=${overrides.lang ?? 'en'}`,
    ],
    env,
  });

  // Mirror the app's process output into the test output,
  // so initialization failures in the main process are visible
  app
    .process()
    .stdout?.on('data', (data: Buffer) =>
      console.log(`[app] ${data.toString().trimEnd()}`)
    );
  app
    .process()
    .stderr?.on('data', (data: Buffer) =>
      console.error(`[app] ${data.toString().trimEnd()}`)
    );

  return app;
}

/**
 * How long each step of a close is given before the app is killed instead, and
 * how long the process is then given to go.
 *
 * An app whose first window never opened answers neither step, and a teardown
 * that waits on them runs past the test timeout. Playwright reports that as an
 * error outside every test, which exits the run 1 even where the test itself
 * passed on its retry. A step that gave up skips the step after it, so one step
 * and the process are all a close ever waits out, which keeps it under the 30s
 * test timeout. A healthy close takes well under a second.
 */
const CLOSE_STEP_TIMEOUT = 10000;

/**
 * Whether `work` settled inside the close budget. A rejection counts as
 * settled, since an app that is already gone rejects both steps of a close.
 */
async function settles(work: Promise<unknown>): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      work.then(
        () => true,
        () => true
      ),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), CLOSE_STEP_TIMEOUT);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The app's own process, or none where Playwright has already answered a close
 * for it and dropped the handle, which is what a second close of one app finds.
 */
function processOf(app: ElectronApplication): ChildProcess | undefined {
  try {
    return app.process();
  } catch {
    return undefined;
  }
}

/**
 * Whether `child` is gone, waited out for `CLOSE_STEP_TIMEOUT`.
 *
 * A process that has already exited answers at once, which is what a close the
 * app itself answered leaves behind, so that close waits for nothing here.
 */
async function exits(child: ChildProcess): Promise<boolean> {
  if (child.exitCode !== null || child.signalCode !== null) {
    return true;
  }

  return once(child, 'exit', {
    signal: AbortSignal.timeout(CLOSE_STEP_TIMEOUT),
  }).then(
    () => true,
    () => false
  );
}

/** How a close ended, which is what `closeApp` answers. */
export type CloseOutcome =
  /** The app answered the close itself and its process is gone. */
  | 'closed'
  /** A step of the close gave up, and the kill took the process away. */
  | 'killed'
  /** The process is still there, the kill included. */
  | 'alive';

/**
 * Close a running app, whatever its windows hold, and say how that ended.
 *
 * A window that holds changes nobody saved refuses to close until the question
 * in it is answered, and nothing that closes an app from the outside can answer
 * one. So every window is destroyed first, which skips the close the app holds,
 * and a spec may leave a form changed. Every close of an app goes through this,
 * see contributing/renderer/forms.md#leaving-unsaved-changes.
 *
 * Both steps tolerate an app that is already gone, so a spec that closed it
 * itself does not fail here, and a step that does not answer inside
 * `CLOSE_STEP_TIMEOUT` leaves the process to be killed, so this always returns.
 * It returns once the process is gone, because the teardown deletes the test's
 * data directories next and a relaunch starts a second app against the same
 * ones, which the single instance lock of a process still running turns away,
 * see src/main/index.ts.
 */
export async function closeApp(
  app: ElectronApplication
): Promise<CloseOutcome> {
  // Read before the close, which takes the handle with it.
  const child = processOf(app);
  const destroyed = await settles(
    app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows().forEach((window) => window.destroy());
    })
  );
  // Only where the app still answers, since a close waits on the same channel
  // the step above gave up on.
  const closed = destroyed && (await settles(app.close()));

  if (child === undefined) {
    // A close of this app was answered before, so its process is gone and
    // there is nothing here to wait for or to kill.
    return 'closed';
  }

  if (closed === false) {
    // SIGKILL, because a process that did not answer may be stopped or stuck,
    // and both leave a SIGTERM pending rather than acting on it, which leaves
    // Playwright waiting for the process to exit.
    child.kill('SIGKILL');
  }

  if ((await exits(child)) === false) {
    return 'alive';
  }

  return closed ? 'closed' : 'killed';
}

/**
 * Custom fixtures for Electron E2E testing
 *
 * Tests run against the packaged build in "dist",
 * so run "pnpm build" or the faster "pnpm build:unpack" before testing
 */
export const test = base.extend<{
  /**
   * Where the app sends a report. A closed port by default, overridden with a
   * local stub by the specs that need Cloud to answer (see cloudStub.ts).
   */
  cloudUrl: string;

  /**
   * The Electron application instance
   */
  electronApp: ElectronApplication;

  /**
   * The main window of the Electron app
   */
  mainWindow: Page;

  /**
   * Console messages a spec expects and tolerates, matched against the errors
   * and warnings the `mainWindow` teardown asserts on. A collected message is
   * allowed when it includes one of the string `patterns` or matches one of the
   * RegExp `patterns`; only the remainder must be empty.
   *
   * `patterns` defaults to `[]`, so every existing spec stays strict (no message
   * is tolerated). A spec opts in with
   * `test.use({ allowedConsoleErrors: { patterns: [...] } })`, keeping the list
   * tight so unrelated regressions still fail.
   *
   * The patterns are wrapped in an object rather than passed as a bare array on
   * purpose: Playwright reads an array-valued option override as its own
   * `[value, options]` fixture tuple when the second element is an object, so a
   * bare `[/a/, /b/]` (or any array with a RegExp at index 1) would silently
   * collapse to its first element. An object override is never mistaken for
   * that tuple. See tests/fixtures/electronApp.ts history for the experiment.
   */
  allowedConsoleErrors: { patterns: (string | RegExp)[] };
}>({
  allowedConsoleErrors: [{ patterns: [] }, { option: true }],

  // eslint-disable-next-line no-empty-pattern
  cloudUrl: async ({}, use) => {
    await use(UNREACHABLE_CLOUD_URL);
  },

  electronApp: async ({ cloudUrl }, use, testInfo) => {
    const app = await launchApp(testInfo, { cloudUrl });

    // Use the app in tests
    await use(app);

    // Clean up - close the app after tests. A spec that relaunches (see
    // relaunchApp) closes this app itself first, and `closeApp` tolerates an
    // already-closed app rather than failing teardown on a double close
    await closeApp(app);

    // The data dirs sit outside testInfo.outputPath (kept short for Windows
    // MAX_PATH, see testDataDirs), so Playwright's preserveOutput does not sweep
    // them. Mirror failures-only here: drop a passed test's dirs, keep a failed
    // test's for the uploaded artifact. Best-effort, since the next run wipes
    // test-results anyway.
    if (testInfo.status === testInfo.expectedStatus) {
      const { dataDir } = testDataDirs(testInfo);
      await rm(path.dirname(dataDir), { recursive: true, force: true }).catch(
        () => {}
      );
    }
  },

  mainWindow: async ({ electronApp, allowedConsoleErrors }, use, testInfo) => {
    // Wait for the first window to open. The timeout is below the test
    // timeout, so a window that never opens reports as a firstWindow
    // timeout instead of a less specific test timeout
    const window = await electronApp.firstWindow({ timeout: 20000 });

    const errors: string[] = [];
    const warnings: string[] = [];

    // Listen for console errors and warnings
    window.on('console', (msg) => {
      if (msg.type() === 'error') {
        errors.push(msg.text());
      } else if (msg.type() === 'warning') {
        warnings.push(msg.text());
      }
    });

    // Use the window in tests
    await use(window);

    // Only run teardown checks when the test body passed. On a failure the
    // window may be gone, so the axe scan would throw an unrelated error and
    // the console assertions would just pile onto the real failure
    if (testInfo.status !== testInfo.expectedStatus) {
      return;
    }

    // A relaunch spec closes the first app (and this window) during the body to
    // restart against the same data dir. The relaunched window is out of scope
    // for these checks, so skip them rather than scanning a closed page
    if (window.isClosed()) {
      return;
    }

    // Run the accessibility scan so breakage of the axe integration
    // surfaces early, but do not assert on the violations yet.
    // Legacy mode is required, since otherwise axe opens a blank aggregation
    // page via context.newPage(), which Electron does not support
    // @todo Expect no violations once existing issues are resolved
    await new AxeBuilder({
      page: window,
    })
      .setLegacyMode()
      .analyze();

    // Fail on any console error or warning, minus the messages a spec opted to
    // tolerate via `allowedConsoleErrors`. A message is allowed when it includes
    // an allowed substring or matches an allowed RegExp. A single assertion, so
    // both remaining lists are visible when either is non-empty
    const isAllowed = (message: string): boolean =>
      allowedConsoleErrors.patterns.some((pattern) =>
        typeof pattern === 'string'
          ? message.includes(pattern)
          : pattern.test(message)
      );
    const remainingErrors = errors.filter((message) => !isAllowed(message));
    const remainingWarnings = warnings.filter((message) => !isAllowed(message));

    expect({
      errors: remainingErrors,
      warnings: remainingWarnings,
    }).toEqual({ errors: [], warnings: [] });
  },
});
