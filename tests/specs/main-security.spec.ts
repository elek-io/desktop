import { expect, type Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  readFileSync,
  readdirSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';

import { updateFeedUrl } from '../../src/main/updater.js';
import {
  closeApp,
  launchApp,
  test,
  testDataDirs,
} from '../fixtures/electronApp.js';
import { createAssetViaIpc, makeTempFile, pngBytes } from '../helpers/asset.js';
import { coreLogRecords } from '../helpers/log.js';
import { createProjectViaIpc } from '../helpers/project.js';
import { setUserViaIpc } from '../helpers/user.js';

// These callbacks run in the renderer (`Image`, `location`, `open`) or in the
// main process (`__openExternalCalls`). The test tsconfig has no DOM lib on
// purpose (it also type-checks the Node processes), so declare just the slivers
// used here, module-scoped, instead of pulling all of lib.dom into the check.
declare const Image: new () => {
  onload: (() => void) | null;
  onerror: (() => void) | null;
  naturalWidth: number;
  src: string;
};
declare const location: { assign(url: string): void };
declare const open: (url: string, target?: string) => unknown;
declare global {
  // Records the URLs the main-process shell.openExternal stub was handed.
  var __openExternalCalls: string[] | undefined;
}

/**
 * Build a custom-protocol URL from a native path, mirroring AssetDisplay's
 * `toLocalFileSrc`: forward slashes with a leading slash for the empty
 * authority, so a Windows drive path parses as a path and not a host, then
 * percent-encode each segment so a URL-significant character in the path (`#`,
 * `?`, `%`) survives the round-trip instead of truncating it.
 */
function toLocalFileUrl(nativePath: string): string {
  const forwardSlashed = nativePath.replace(/\\/g, '/');
  const withLeadingSlash = forwardSlashed.startsWith('/')
    ? forwardSlashed
    : `/${forwardSlashed}`;
  const encodedPath = withLeadingSlash
    .split('/')
    .map(encodeURIComponent)
    .join('/');
  return `elek-io-local-file://${encodedPath}`;
}

/**
 * Load a URL as an image inside the renderer and report whether it served.
 *
 * `fetch()` cannot reach a custom scheme that is not registered with
 * `supportFetchAPI`, but `<img>` can (the app CSP lists `elek-io-local-file:`
 * under `img-src`), and that is the exact surface the preview uses. A served
 * image decodes to a non-zero `naturalWidth`, a handler rejection (403) fires
 * `onerror`. So the target of every "forbidden" case is a real PNG: if the
 * guard leaks, the image decodes and the assertion catches it.
 */
async function protocolServes(page: Page, url: string): Promise<boolean> {
  return page.evaluate(async (target) => {
    return new Promise<boolean>((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img.naturalWidth > 0);
      img.onerror = () => resolve(false);
      img.src = target;
    });
  }, url);
}

/**
 * A server on the loopback address that answers everything with 200, opens
 * every WebSocket it is asked for, and keeps every path of both.
 *
 * One server stands for every host of a connection test, because the same
 * computer answers under `localhost` and under `127.0.0.1`. Which of the two
 * names a request carried is therefore what decides it, and a request the
 * guard refused never arrives, so what the server was asked for says which
 * ones got through.
 */
async function startLoopbackServer(): Promise<{
  port: number;
  asked: string[];
  close: () => Promise<void>;
}> {
  const asked: string[] = [];
  const server = createServer((request, response) => {
    asked.push(request.url ?? '');
    response.writeHead(200, { 'content-type': 'text/plain' }).end('ok');
  });

  // A WebSocket arrives as an upgrade rather than as a request, so it is kept
  // here and answered by hand: the handshake is a header of the key the
  // browser sent, hashed with the number the protocol names, which is all it
  // takes for the socket to open on the other side.
  const upgraded: Duplex[] = [];
  server.on('upgrade', (request, socket) => {
    asked.push(request.url ?? '');
    upgraded.push(socket);
    socket.on('error', () => socket.destroy());

    const accept = createHash('sha1')
      .update(
        `${request.headers['sec-websocket-key'] ?? ''}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`
      )
      .digest('base64');
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
        'Upgrade: websocket\r\n' +
        'Connection: Upgrade\r\n' +
        `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
    );
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const address: AddressInfo | string | null = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('The loopback server is not listening on a TCP port');
  }

  return {
    port: address.port,
    asked,
    close: async () =>
      new Promise<void>((resolve, reject) => {
        upgraded.forEach((socket) => socket.destroy());
        server.closeAllConnections();
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}

/** The partition electron-updater sends every request of its own through. */
const UPDATER_SESSION = 'electron-updater';

/**
 * Where Chromium downloads a dictionary of its spellchecker from, which is a
 * host of Google's. Nobody chose it, so elek.io Desktop asks it for nothing:
 * no session of it spells in any language, and the guard refuses the host.
 */
const DICTIONARY_HOST = 'redirector.gvt1.com';

const DICTIONARY_URL = `https://${DICTIONARY_HOST}/edgedl/chrome/dict/en-us-10-1.bdic`;

/**
 * Whether a build on this platform asks a feed for an update at all, which is
 * what puts the one host it may reach on the list.
 *
 * Only Windows and Linux update, so a build on any other platform reaches no
 * host whatever the variable names, see `updater.ts`. Asked of the app's own
 * rule rather than written out again, so the spec cannot drift from it.
 */
const isFeedAsked =
  updateFeedUrl({
    isRelease: false,
    platform: process.platform,
    environment: { ELEK_IO_UPDATE_URL: 'http://localhost/desktop' },
  }) !== null;

/** What Chromium answers a request one of its own listeners cancelled. */
const REFUSED = 'ERR_BLOCKED_BY_CLIENT';

test.describe('Main-process security', () => {
  test.describe('Renderer process isolation', () => {
    test('exposes only window.ipc, not node or the raw IPC bridge', async ({
      mainWindow,
    }) => {
      const exposure = await mainWindow.evaluate(() => ({
        ipc: 'ipc' in globalThis,
        require: 'require' in globalThis,
        module: 'module' in globalThis,
        ipcRenderer: 'ipcRenderer' in globalThis,
      }));

      // contextIsolation + nodeIntegration:false + sandbox keep node and the raw
      // ipcRenderer out of the renderer's main world; only the frozen
      // `window.ipc` bridge from the preload is reachable.
      expect(exposure).toEqual({
        ipc: true,
        require: false,
        module: false,
        ipcRenderer: false,
      });
    });
  });

  test.describe('In-window navigation guard', () => {
    test('blocks navigation to an untrusted external origin', async ({
      mainWindow,
    }) => {
      const appUrl = mainWindow.url();
      const appDocument = appUrl.split('#')[0];
      expect(appUrl).not.toContain('example.com');

      // A same-window navigation off the app fires will-navigate, which the
      // guard preventDefaults for any origin not on the internal allow-list
      // (empty in production).
      await mainWindow.evaluate(() => {
        location.assign('https://example.com/');
      });
      // Give any (blocked) navigation time to have happened, then assert the
      // window never left the app document.
      await mainWindow.waitForTimeout(750);

      expect(mainWindow.url().startsWith(appDocument ?? appUrl)).toBe(true);
      expect(mainWindow.url()).not.toContain('example.com');

      // A navigation started while the app is still loading makes Electron
      // reject that load, which used to end the app right after the checks
      // above. The fixture skips its own checks on a closed window and would
      // hide that, so assert here that our document still runs. Not through a
      // web-first assertion like toHaveTitle, which waits for the blocked
      // navigation to finish and never sees it do so.
      expect(await mainWindow.evaluate(() => 'ipc' in globalThis)).toBe(true);
    });
  });

  test.describe('External links and new windows', () => {
    test('denies window.open and sends only allowed hosts to the OS browser', async ({
      mainWindow,
      electronApp,
    }) => {
      // Stub shell.openExternal in main so no real browser opens and we can
      // observe which URLs the handler forwarded. setWindowOpenHandler reads
      // shell.openExternal at call time, so reassigning it here intercepts.
      await electronApp.evaluate(({ shell }) => {
        globalThis.__openExternalCalls = [];
        shell.openExternal = async (url) => {
          globalThis.__openExternalCalls?.push(url);
          return Promise.resolve();
        };
      });

      const windowCountBefore = electronApp.windows().length;

      // github.com is on the external allow-list, so it is denied as a new
      // in-app window but forwarded to the OS browser.
      await mainWindow.evaluate(() => {
        open('https://github.com/elek-io/desktop', '_blank');
      });
      // An untrusted host is denied outright and never forwarded.
      await mainWindow.evaluate(() => {
        open('https://evil.example/', '_blank');
      });
      // The scheme an Asset is served over is no host, so a host that reads
      // like it is as untrusted as any other.
      await mainWindow.evaluate(() => {
        open('https://elek-io-local-file/', '_blank');
      });

      await expect
        .poll(async () =>
          electronApp.evaluate(() => globalThis.__openExternalCalls ?? [])
        )
        .toContain('https://github.com/elek-io/desktop');

      const calls = await electronApp.evaluate(
        () => globalThis.__openExternalCalls ?? []
      );
      expect(calls.some((url) => url.includes('evil.example'))).toBe(false);
      expect(calls.some((url) => url.includes('elek-io-local-file'))).toBe(
        false
      );

      // Neither open() spawned an in-app window: the handler denies every one.
      expect(electronApp.windows()).toHaveLength(windowCountBefore);
    });
  });

  test.describe('A refused link in the log', () => {
    test('is written down by its host alone, never by its whole address', async ({
      mainWindow,
    }, testInfo) => {
      // A link the way an Entry can hold one: a credential in front of the
      // host, a path, and a token in the query. None of the three may reach a
      // log file, which a report can send.
      await mainWindow.evaluate(() => {
        open('https://editor:s3cret@evil.example/private/page?token=abc123');
      });

      const refusals = (): string[] =>
        coreLogRecords(testInfo)
          .filter((record) => record.message.includes('evil.example'))
          .map((record) => record.message);

      // The refusal is written as soon as the link is refused, and Core writes
      // its files on its own time, so the record is waited for.
      await expect.poll(refusals).toHaveLength(1);

      const [refusal] = refusals();
      expect(refusal).not.toContain('s3cret');
      expect(refusal).not.toContain('editor');
      expect(refusal).not.toContain('/private/page');
      expect(refusal).not.toContain('token=abc123');
    });
  });

  test.describe('Allowed connections', () => {
    test('sends to the one host this build may reach and refuses every other', async (// No window of the fixture's own, since this launches the app itself to
    // name the host it may reach.
    // eslint-disable-next-line no-empty-pattern
    {}, testInfo) => {
      const server = await startLoopbackServer();
      // The feed names the server `localhost`, so on a platform that updates
      // that is the one host this build may reach, and on one that does not
      // the list stays empty. `127.0.0.1` is the same server under a name
      // nobody allowed either way.
      const app = await launchApp(testInfo, {
        env: {
          ELEK_IO_UPDATE_URL: `http://localhost:${server.port}/desktop`,
        },
      });

      try {
        await app.firstWindow({ timeout: 20000 });

        // Both sessions the app sends from: the default one, which the window
        // and everything of Chromium use, and the one electron-updater makes
        // for itself, which a guard on the default session alone would miss.
        const sent = await app.evaluate(
          async ({ session }, requests) => {
            const answers: Record<string, string> = {};

            for (const request of requests) {
              const inSession =
                request.partition === null
                  ? session.defaultSession
                  : session.fromPartition(request.partition);

              try {
                const response = await inSession.fetch(request.url);
                answers[request.name] = `answered ${response.status}`;
              } catch (error) {
                answers[request.name] =
                  error instanceof Error ? error.message : String(error);
              }
            }

            return answers;
          },
          [
            {
              name: "the feed's host in the window",
              partition: null,
              url: `http://localhost:${server.port}/feed-host-window`,
            },
            {
              name: 'another host in the window',
              partition: null,
              url: `http://127.0.0.1:${server.port}/other-host-window`,
            },
            {
              name: "the feed's host in the updater",
              partition: UPDATER_SESSION,
              url: `http://localhost:${server.port}/feed-host-updater`,
            },
            {
              name: 'another host in the updater',
              partition: UPDATER_SESSION,
              url: `http://127.0.0.1:${server.port}/other-host-updater`,
            },
            {
              name: "the spellchecker's dictionary",
              partition: null,
              url: DICTIONARY_URL,
            },
          ]
        );

        // A WebSocket reaches another computer as much as a request does, and
        // the pattern of a scheme stands for `http` and `https` alone, so a
        // filter has to name `ws` and `wss` to see one. It is sent from a
        // window of its own on `about:blank`, because the app's own document
        // carries a policy that allows a connection to nothing but itself.
        const opened = await app.evaluate(
          async ({ BrowserWindow }, targets) => {
            const answers: Record<string, string> = {};
            const window = new BrowserWindow({ show: false });
            await window.loadURL('about:blank');

            for (const target of targets) {
              answers[target.name] = await window.webContents
                .executeJavaScript(`
                  new Promise((resolve) => {
                    const socket = new WebSocket(${JSON.stringify(target.url)});
                    socket.onopen = () => {
                      socket.close();
                      resolve('opened');
                    };
                    socket.onerror = () => resolve('refused');
                  })
                `);
            }

            window.destroy();
            return answers;
          },
          [
            {
              name: "the feed's host over a WebSocket",
              url: `ws://localhost:${server.port}/feed-host-socket`,
            },
            {
              name: 'another host over a WebSocket',
              url: `ws://127.0.0.1:${server.port}/other-host-socket`,
            },
          ]
        );

        // macOS updates only once the app is signed, so a build there asks no
        // feed and has no host at all on its list. Every other platform
        // reaches the feed's host, over a request and over a WebSocket, and
        // reaches it in the updater's own session too.
        if (isFeedAsked) {
          expect(sent["the feed's host in the window"]).toBe('answered 200');
          expect(sent["the feed's host in the updater"]).toBe('answered 200');
          expect(opened["the feed's host over a WebSocket"]).toBe('opened');
          expect(server.asked).toContain('/feed-host-window');
          expect(server.asked).toContain('/feed-host-updater');
          expect(server.asked).toContain('/feed-host-socket');
        } else {
          expect(sent["the feed's host in the window"]).toContain(REFUSED);
          expect(sent["the feed's host in the updater"]).toContain(REFUSED);
          expect(opened["the feed's host over a WebSocket"]).toBe('refused');
          expect(server.asked).not.toContain('/feed-host-window');
          expect(server.asked).not.toContain('/feed-host-updater');
          expect(server.asked).not.toContain('/feed-host-socket');
        }

        // Nothing left the computer for a host nobody allowed, whatever the
        // platform: the refusal is no failed connection but a request
        // Chromium's own listener cancelled.
        expect(sent['another host in the window']).toContain(REFUSED);
        expect(sent['another host in the updater']).toContain(REFUSED);
        expect(sent["the spellchecker's dictionary"]).toContain(REFUSED);
        expect(opened['another host over a WebSocket']).toBe('refused');

        // The feed the updater asked for on its own is the server's too, so
        // the paths are read by name.
        expect(server.asked).not.toContain('/other-host-window');
        expect(server.asked).not.toContain('/other-host-updater');
        expect(server.asked).not.toContain('/other-host-socket');
      } finally {
        await closeApp(app);
        await server.close();
      }
    });
  });

  test.describe('The spellchecker', () => {
    test('is off, and nothing asks for a dictionary of it', async (// No window of the fixture's own, since this launches the app itself to
    // write down every request it makes.
    // eslint-disable-next-line no-empty-pattern
    {}, testInfo) => {
      const recorded = testInfo.outputPath('net-log.json');
      const app = await launchApp(testInfo, {
        switches: [
          `--log-net-log=${recorded}`,
          '--net-log-capture-mode=Everything',
        ],
      });

      try {
        const window = await app.firstWindow({ timeout: 20000 });
        await expect(window.locator('#app')).toBeVisible();

        // Electron asks for a dictionary while it creates a session, which is
        // before the window opens, and writes the file about a second later.
        // So this waits past both before it says nothing was asked for.
        await window.waitForTimeout(5000);

        // No language to spell in is what keeps Electron from asking for a
        // dictionary, and it is what the spellchecker being off reads as.
        // Read where Chromium holds the spelling, which is every platform but
        // macOS: there the system's own spellchecker spells, the list of
        // languages is the system's rather than the app's, Electron's call to
        // set it is a no-op, and no dictionary is downloaded at all. So what
        // holds there is the record below.
        if (process.platform !== 'darwin') {
          expect(
            await app.evaluate(({ session }) =>
              session.defaultSession.getSpellCheckerLanguages()
            )
          ).toStrictEqual([]);
          expect(
            await app.evaluate(
              ({ session }) => session.defaultSession.spellCheckerEnabled
            )
          ).toBe(false);
        }
      } finally {
        // Closed before the record is read, because Chromium writes the file
        // when it stops.
        await closeApp(app);
      }

      // Every address the run asked for, as Chromium wrote each one down.
      // The host of the dictionaries is in none of them, and in no other
      // record of the run either, so nothing asked it for anything.
      const everyRequest = readFileSync(recorded, 'utf8');
      const asked = [...everyRequest.matchAll(/"url":"([^"]*)"/g)].map(
        ([, url]) => url ?? ''
      );

      expect(
        asked.filter((url) => url.includes(DICTIONARY_HOST))
      ).toStrictEqual([]);
      expect(asked.filter((url) => url.endsWith('.bdic'))).toStrictEqual([]);
      expect(everyRequest.includes(DICTIONARY_HOST)).toBe(false);

      // And nothing arrived: a dictionary Chromium downloaded would sit in
      // the profile of this test, which no other test and no person shares.
      // The whole profile is read rather than its `Dictionaries` directory,
      // which a profile that got no dictionary holds empty on Linux and holds
      // not at all on Windows.
      const inProfile = readdirSync(testDataDirs(testInfo).userDataDir, {
        encoding: 'utf8',
        recursive: true,
      });
      expect(
        inProfile.filter((entry) => entry.endsWith('.bdic'))
      ).toStrictEqual([]);
    });
  });

  test.describe('Custom file protocol', () => {
    // The forbidden cases below deliberately request paths the handler rejects
    // with 403, which the renderer logs as a failed <img> load. Tolerate exactly
    // that message so the fixture's strict console check still catches anything
    // else.
    test.use({
      allowedConsoleErrors: {
        patterns: [
          'Failed to load resource: the server responded with a status of 403 (Forbidden)',
        ],
      },
    });

    test('serves files inside the Project and rejects everything outside it', async ({
      mainWindow,
    }, testInfo) => {
      await setUserViaIpc(mainWindow);
      const project = await createProjectViaIpc(mainWindow);
      const filePath = makeTempFile(testInfo, 'logo.png', pngBytes);
      const asset = await createAssetViaIpc(mainWindow, {
        projectId: project.id,
        filePath,
      });

      // Allowed: the Asset's own file, inside the Project, serves. This is the
      // path the preview <img> loads, so gate the rest on it with a hard assert.
      expect(
        await protocolServes(mainWindow, toLocalFileUrl(asset.absolutePath))
      ).toBe(true);

      // The Project's `projects` directory, derived from the Asset path, anchors
      // the traversal and sibling cases below.
      const segments = asset.absolutePath.split(/[/\\]/);
      const projectsDir = segments
        .slice(0, segments.indexOf('projects') + 1)
        .join('/');

      // A real PNG in a sibling of `projects` (`projects-evil`), outside both
      // the Projects and tmp directories. Every forbidden case below targets it,
      // so a leak shows up as a decoded image rather than a silent non-image
      // miss.
      const siblingDir = `${projectsDir}-evil`;
      mkdirSync(siblingDir, { recursive: true });
      const siblingFile = `${siblingDir}/secret.png`;
      writeFileSync(siblingFile, pngBytes);

      // Soft asserts so every leak is reported together, not just the first.

      // Forbidden: a real image written outside the data directory.
      const outsidePath = makeTempFile(testInfo, 'outside.png', pngBytes);
      expect
        .soft(await protocolServes(mainWindow, toLocalFileUrl(outsidePath)))
        .toBe(false);

      // Forbidden: a sibling directory that shares the Projects path as a bare
      // string prefix (`projects` vs `projects-evil`) but is not inside it.
      expect
        .soft(await protocolServes(mainWindow, toLocalFileUrl(siblingFile)))
        .toBe(false);

      // Forbidden: a literal `..` traversal out of Projects into the sibling.
      // The URL layer collapses the segment before the handler sees it, but the
      // collapsed path still shares the `projects` prefix.
      expect
        .soft(
          await protocolServes(
            mainWindow,
            `${toLocalFileUrl(projectsDir)}/../projects-evil/secret.png`
          )
        )
        .toBe(false);

      // Forbidden: a percent-encoded `..` traversal into the sibling. The URL
      // layer leaves `%2e%2e` intact, so only normalizing the decoded path (not
      // a bare prefix check) catches it.
      expect
        .soft(
          await protocolServes(
            mainWindow,
            `${toLocalFileUrl(projectsDir)}/%2e%2e/projects-evil/secret.png`
          )
        )
        .toBe(false);

      // Fail closed: a URL with a host part is not a valid local file path and
      // must never resolve to a served file.
      expect
        .soft(
          await protocolServes(
            mainWindow,
            'elek-io-local-file://evil-host/secret.png'
          )
        )
        .toBe(false);
    });

    test('serves a file whose path contains URL-significant characters', async ({
      mainWindow,
    }, testInfo) => {
      await setUserViaIpc(mainWindow);
      const project = await createProjectViaIpc(mainWindow);
      const filePath = makeTempFile(testInfo, 'logo.png', pngBytes);
      const asset = await createAssetViaIpc(mainWindow, {
        projectId: project.id,
        filePath,
      });

      const segments = asset.absolutePath.split(/[/\\]/);
      const projectsDir = segments
        .slice(0, segments.indexOf('projects') + 1)
        .join('/');

      // A real PNG inside the Projects directory whose name carries characters
      // that are significant in a URL: `#` starts a fragment, a raw `%` starts a
      // broken escape, and a space is not URL-safe. Such a path reaches the
      // renderer when the OS profile folder the data directory sits under
      // contains one (`C:\Users\a#b`). Serving it only works if toLocalFileUrl
      // percent-encodes each segment, so the handler decodes the exact on-disk
      // name back. `?` is left out since Windows forbids it in a filename.
      const specialFile = `${projectsDir}/name #1 100% off.png`;
      writeFileSync(specialFile, pngBytes);

      expect(
        await protocolServes(mainWindow, toLocalFileUrl(specialFile))
      ).toBe(true);
    });

    test('rejects a symlinked asset whose target escapes the Project', async ({
      mainWindow,
    }, testInfo) => {
      await setUserViaIpc(mainWindow);
      const project = await createProjectViaIpc(mainWindow);
      const filePath = makeTempFile(testInfo, 'logo.png', pngBytes);
      const asset = await createAssetViaIpc(mainWindow, {
        projectId: project.id,
        filePath,
      });

      const segments = asset.absolutePath.split(/[/\\]/);
      const projectsDir = segments
        .slice(0, segments.indexOf('projects') + 1)
        .join('/');

      // A real PNG outside the data directory, and a symlink inside `projects`
      // pointing at it. The link's own path is lexically inside the Project, so
      // it passes a textual containment check, but its target is not. A
      // git-backed Project can arrive from an untrusted source carrying exactly
      // such a link (git stores symlinks), so the handler must resolve it and
      // reject the escape rather than follow it and serve the target.
      const target = makeTempFile(testInfo, 'symlink-target.png', pngBytes);
      const linkPath = `${projectsDir}/escaping-asset.png`;
      let linked = false;
      try {
        symlinkSync(target, linkPath);
        linked = true;
      } catch {
        // Some platforms (Windows without the symlink privilege) cannot create
        // one, so skip rather than pass vacuously.
      }
      test.skip(!linked, 'symlink creation is not permitted on this platform');

      expect(await protocolServes(mainWindow, toLocalFileUrl(linkPath))).toBe(
        false
      );
    });
  });
});
