import { parseElectronApp } from 'electron-playwright-helpers';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingHttpHeaders } from 'node:http';
import path from 'node:path';

import { test as base } from './cloudStub.js';
import { findUnpackedBuild, testDataDirs } from './electronApp.js';

/**
 * Every file the stub's feed names, one per kind of install, so each of
 * electron-updater's updaters finds its own.
 */
const UPDATE_FILES = [
  'elek-io-desktop-setup.exe',
  'elek-io-desktop.AppImage',
  'elek-io-desktop.deb',
  'elek-io-desktop.rpm',
  'elek-io-desktop.pacman',
];

/**
 * The version the app is offered unless a spec says otherwise, newer than any
 * version elek.io Desktop will carry for a long time.
 */
export const NEWER_VERSION = '99.0.0';

/**
 * The release notes the app is offered unless a spec says otherwise: a
 * version's section of the changelog as changesets writes it, with its
 * headings and a short hash in front of each change.
 */
export const RELEASE_NOTES = [
  '### Minor Changes',
  '',
  '- 1a2b3c4: Add a clock to every Entry.',
  '',
  '### Patch Changes',
  '',
  '- 5d6e7f8: Keep the sidebar open after a restart.',
].join('\n');

/** What the stub offers, as the feed electron-updater reads names it. */
export interface UpdateRelease {
  version: string;
  releaseNotes: string | null;
  /**
   * The sha512 the feed lists for the file, which is the file's own unless a
   * spec lists another one.
   */
  sha512?: string;
}

/** One request the app sent to the stub, as it arrived. */
export interface UpdateRequest {
  url: string;
  headers: IncomingHttpHeaders;
}

export interface UpdateStub {
  /** The feed the app is launched with, one level above the files. */
  url: string;
  /** Every request the stub answered or holds, in the order it arrived. */
  requests: UpdateRequest[];
  /** What the update installs, which on Linux is a script that starts. */
  file: Buffer;
  /** Answers the download of the file that `isDownloadHeld` holds back. */
  releaseDownload: () => void;
}

/** Where an update installs to and what it leaves behind, per test. */
export interface UpdatePaths {
  /**
   * The AppImage the app runs as, which is what electron-updater replaces on
   * Linux, in a folder of its own. The copy of the unpacked build a spec
   * launches is no `.deb`, `.rpm` or `.pacman` unless the spec marks it as
   * one, so electron-updater takes it for an AppImage, which it updates only
   * while `APPIMAGE` names the file.
   */
  appImage: string;
  /** What the installed update writes once it was started. */
  started: string;
  /** Where electron-updater keeps the update it downloaded. */
  cache: string;
}

/** What the app runs as before an update replaces it. */
export const INSTALLED_APP_IMAGE = 'the version before the update';

/** The sha512 electron-updater checks a file against, in base64. */
function sha512Of(bytes: Buffer): string {
  return createHash('sha512').update(bytes).digest('base64');
}

/**
 * The feed, in the shape electron-builder writes into `latest.yml` and
 * `latest-linux.yml`. Each value is written as JSON, which YAML reads as it
 * is, so the notes need no YAML of their own. It names a file for every kind
 * of install, and each updater takes the one of its own.
 */
function feedOf(release: UpdateRelease, file: Buffer): string {
  const sha512 = release.sha512 ?? sha512Of(file);
  const names = UPDATE_FILES;

  return [
    `version: ${JSON.stringify(release.version)}`,
    'files:',
    ...names.flatMap((name) => [
      `  - url: ${JSON.stringify(name)}`,
      `    sha512: ${JSON.stringify(sha512)}`,
      `    size: ${file.length}`,
    ]),
    `path: ${JSON.stringify(names[0])}`,
    `sha512: ${JSON.stringify(sha512)}`,
    `releaseDate: ${JSON.stringify('2026-12-14T00:00:00.000Z')}`,
    ...(release.releaseNotes === null
      ? []
      : [`releaseNotes: ${JSON.stringify(release.releaseNotes)}`]),
    '',
  ].join('\n');
}

/**
 * A local stand-in for the feed on elek.io's download server, as
 * `cloudStub.ts` stands in for elek.io Cloud.
 *
 * It answers the two feeds and the file they name, records every request with
 * its headers, and answers everything else, such as the blockmap of a Windows
 * update, with 404, as the server answers a file it does not hold.
 */
async function startUpdateStub(
  release: UpdateRelease,
  file: Buffer,
  isDownloadHeld: boolean
): Promise<UpdateStub & { close: () => Promise<void> }> {
  const requests: UpdateRequest[] = [];
  const held: (() => void)[] = [];
  let isHolding = isDownloadHeld;

  const server = createServer((request, response) => {
    const url = request.url ?? '';
    requests.push({ url, headers: request.headers });
    const name = new URL(url, 'http://stub').pathname.replace(
      /^\/desktop\//,
      ''
    );

    if (name === 'latest.yml' || name === 'latest-linux.yml') {
      response
        .writeHead(200, { 'Content-Type': 'text/yaml' })
        .end(feedOf(release, file));
      return;
    }

    if (UPDATE_FILES.includes(name)) {
      const answer = (): void => {
        response
          .writeHead(200, {
            'Content-Type': 'application/octet-stream',
            'Content-Length': file.length,
          })
          .end(file);
      };
      if (isHolding) {
        held.push(answer);
      } else {
        answer();
      }
      return;
    }

    response.writeHead(404).end();
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('The update stub is not listening on a TCP port');
  }

  return {
    url: `http://127.0.0.1:${address.port}/desktop`,
    requests,
    file,
    releaseDownload: () => {
      isHolding = false;
      held.splice(0).forEach((answer) => answer());
    },
    close: async () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}

/**
 * The app fixtures with a feed it updates from, for the specs about updates.
 *
 * Each test gets a stub of its own, and the app is launched with the variable
 * that names it, which only a build that is not a release reads. The cache
 * electron-updater downloads into and the AppImage it replaces sit in the
 * test's own short directory, so no test reaches a real install or another
 * test's update.
 */
export const test = base.extend<{
  /** What the stub offers. A newer version with notes by default. */
  release: UpdateRelease;
  /** Whether the stub holds the download until `releaseDownload`. */
  isDownloadHeld: boolean;
  /** Whether the app is told about the stub at all. */
  isFeedNamed: boolean;
  /**
   * The kind of Linux package the launched build says it was installed as,
   * which decides the updater electron-updater runs, or `null` for none, which
   * is an AppImage to it.
   */
  packageType: 'deb' | null;
  updatePaths: UpdatePaths;
  updateStub: UpdateStub;
}>({
  release: [
    { version: NEWER_VERSION, releaseNotes: RELEASE_NOTES },
    { option: true },
  ],
  isDownloadHeld: [false, { option: true }],
  isFeedNamed: [true, { option: true }],
  packageType: [null, { option: true }],

  // eslint-disable-next-line no-empty-pattern
  updatePaths: async ({}, use, testInfo) => {
    const root = path.dirname(testDataDirs(testInfo).dataDir);
    await use({
      appImage: path.join(root, 'appimage', 'elek-io-desktop.AppImage'),
      started: path.join(root, 'started'),
      cache: path.join(root, 'cache'),
    });
  },

  updateStub: async ({ release, isDownloadHeld, updatePaths }, use) => {
    // A script that says it was started, which is what the app starts once
    // the update installed. The path is quoted for the shell.
    const quoted = `'${updatePaths.started.replaceAll("'", `'\\''`)}'`;
    const file = Buffer.from(`#!/bin/sh\necho started > ${quoted}\n`);
    const stub = await startUpdateStub(release, file, isDownloadHeld);
    await use(stub);
    await stub.close();
  },

  launchEnvironment: async ({ updateStub, updatePaths, isFeedNamed }, use) => {
    mkdirSync(path.dirname(updatePaths.appImage), { recursive: true });
    writeFileSync(updatePaths.appImage, INSTALLED_APP_IMAGE);

    await use({
      // Empty rather than left out, so a variable the runner holds names no
      // feed either.
      ELEK_IO_UPDATE_URL: isFeedNamed ? updateStub.url : '',
      APPIMAGE: updatePaths.appImage,
      XDG_CACHE_HOME: updatePaths.cache,
      LOCALAPPDATA: updatePaths.cache,
    });
  },

  // On Linux, electron-updater picks its updater by the file `package-type`
  // beside the app, which electron-builder writes for each `.deb`, `.rpm` and
  // `.pacman` it packages, into the unpacked build too. So the unpacked build
  // of a full `pnpm build` says it is the last of them, and one of
  // `pnpm build:unpack` says nothing. Each test launches a copy of its own,
  // hard-linked so it costs no space, in which `package-type` says what the
  // spec asks for. The kernel names the app by the link it was started from,
  // so the copy reads its own `resources`.
  launchExecutable: async ({ packageType, updatePaths }, use) => {
    if (process.platform !== 'linux') {
      await use(undefined);
      return;
    }

    // Named as the build is, which is what tells parseElectronApp the system.
    const root = path.dirname(path.dirname(updatePaths.appImage));
    const copy = path.join(root, 'linux-unpacked');
    mkdirSync(root, { recursive: true });
    rmSync(copy, { recursive: true, force: true });
    execFileSync('cp', ['-al', findUnpackedBuild(), copy]);
    // Removed rather than written over, since it is a link to the build's own.
    const marker = path.join(copy, 'resources', 'package-type');
    rmSync(marker, { force: true });
    if (packageType !== null) {
      writeFileSync(marker, packageType);
    }

    await use(parseElectronApp(copy).executable);
  },
});
