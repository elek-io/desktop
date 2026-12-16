import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';

import {
  releaseFileRoutes,
  serveReleaseFiles,
} from './serve-release-files.mjs';

let directory;

const linuxFeed = `version: 0.6.0
files:
  - url: elek-io-desktop.deb
    sha512: aaa
    size: 1
path: elek-io-desktop.deb
sha512: aaa
releaseDate: '2026-12-12T10:00:00.000Z'
`;

const windowsFeed = `version: 0.6.0
files:
  - url: elek-io-desktop-setup.exe
    sha512: bbb
    size: 2
path: elek-io-desktop-setup.exe
sha512: bbb
releaseDate: '2026-12-12T10:00:00.000Z'
`;

/** A built directory, holding the files the named platform packages. */
function build({ feed = linuxFeed, files = ['elek-io-desktop.deb'] } = {}) {
  if (feed !== null) {
    writeFileSync(
      join(directory, feed === windowsFeed ? 'latest.yml' : 'latest-linux.yml'),
      feed
    );
  }
  for (const file of files) {
    writeFileSync(join(directory, file), `the ${file}\n`);
  }
}

/** What the directory is refused with, which no run may be served instead. */
function refusalOf() {
  try {
    releaseFileRoutes(directory);
  } catch (error) {
    return error.message;
  }
  return assert.fail('the directory was served rather than refused');
}

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'elek-io-serve-'));
});

afterEach(() => {
  rmSync(directory, { recursive: true, force: true });
});

test('the feed keeps its stable address and every file sits under its version', () => {
  build({ files: ['elek-io-desktop.deb', 'elek-io-desktop.rpm'] });

  const { version, routes } = releaseFileRoutes(directory);

  assert.equal(version, '0.6.0');
  assert.deepEqual(
    [...routes.keys()],
    [
      '/desktop/latest-linux.yml',
      '/desktop/0.6.0/elek-io-desktop.deb',
      '/desktop/0.6.0/elek-io-desktop.rpm',
    ],
    'the same keys the upload and the publish write'
  );
  assert.match(
    routes.get('/desktop/latest-linux.yml').text,
    /^ {2}- url: 0\.6\.0\/elek-io-desktop\.deb$/m,
    'the feed names each file under the version folder it is served above'
  );
});

test('a build of the other platform takes the addresses of its own files', () => {
  build({ feed: windowsFeed, files: ['elek-io-desktop-setup.exe'] });

  assert.deepEqual(
    [...releaseFileRoutes(directory).routes.keys()],
    ['/desktop/latest.yml', '/desktop/0.6.0/elek-io-desktop-setup.exe']
  );
});

test('a directory with nothing to update from is refused, and one refusal names every problem of it', () => {
  // Neither a feed nor an installer, so the refusal names both rather than
  // the one it reads first.
  build({ feed: null, files: [] });
  const nothing = refusalOf();
  assert.match(nothing, /no latest\.yml and no latest-linux\.yml/);
  assert.match(nothing, /no elek-io-desktop-setup\.exe and no/);

  // A feed with no installer under it, and an installer no feed names.
  build({ files: [] });
  assert.match(refusalOf(), /no elek-io-desktop-setup\.exe and no/);

  rmSync(join(directory, 'latest-linux.yml'), { force: true });
  build({ feed: null });
  assert.match(refusalOf(), /no latest\.yml and no latest-linux\.yml/);
});

test('a feed that cannot be read is named in the refusal, beside every other problem', () => {
  // A directory where the feed belongs, which no platform reads as a file.
  mkdirSync(join(directory, 'latest-linux.yml'));
  build({ feed: windowsFeed, files: [] });

  const message = refusalOf();
  assert.match(message, /latest-linux\.yml could not be read: /);
  assert.match(
    message,
    /no elek-io-desktop-setup\.exe and no/,
    'the feed it cannot read leaves the missing installers out of the refusal'
  );
});

test('a feed without a version line is named in the refusal, beside every other problem', () => {
  build({ feed: windowsFeed, files: [] });
  writeFileSync(
    join(directory, 'latest-linux.yml'),
    'files:\n  - url: elek-io-desktop.deb\n'
  );

  const message = refusalOf();
  assert.match(message, /latest-linux\.yml holds no version line/);
  assert.match(
    message,
    /no elek-io-desktop-setup\.exe and no/,
    'the feed with no version line leaves the missing installers out of the refusal'
  );
});

test('two feeds of different builds are refused, so no app is offered a version nothing stands behind', () => {
  build();
  writeFileSync(
    join(directory, 'latest.yml'),
    windowsFeed.replace('0.6.0', '0.7.0')
  );
  writeFileSync(join(directory, 'elek-io-desktop-setup.exe'), 'the exe\n');

  assert.throws(
    () => releaseFileRoutes(directory),
    /latest\.yml and latest-linux\.yml were written for 0\.7\.0 and 0\.6\.0/
  );
});

test('it answers its own addresses on loopback and everything else with 404', async () => {
  build();
  const { routes } = releaseFileRoutes(directory);
  const served = await serveReleaseFiles(routes);

  try {
    assert.match(served.url, /^http:\/\/127\.0\.0\.1:\d+\/desktop$/);

    const feed = await fetch(`${served.url}/latest-linux.yml`);
    assert.equal(feed.status, 200);
    assert.match(await feed.text(), /^version: 0\.6\.0$/m);

    const file = await fetch(`${served.url}/0.6.0/elek-io-desktop.deb`);
    assert.equal(file.status, 200);
    assert.equal(await file.text(), 'the elek-io-desktop.deb\n');

    // The blockmap of a Windows update, which this build wrote no file for.
    const missing = await fetch(
      `${served.url}/0.6.0/elek-io-desktop-setup.exe.blockmap`
    );
    assert.equal(missing.status, 404);

    // The address the feed would have without its version folder.
    const bare = await fetch(`${served.url}/elek-io-desktop.deb`);
    assert.equal(bare.status, 404);
  } finally {
    await served.close();
  }
});
