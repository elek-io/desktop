import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  assertReleaseVersion,
  assertVersion,
  feedFiles,
  installerFiles,
  missingFiles,
  releaseFiles,
  rewriteFeed,
  stableKey,
  versionKey,
  versionOfFeed,
} from './release-files.mjs';

const windowsFeed = `version: 0.6.0
files:
  - url: elek-io-desktop-setup.exe
    sha512: Lk3K
    size: 103223296
path: elek-io-desktop-setup.exe
sha512: Lk3K
releaseDate: '2026-12-12T10:00:00.000Z'
`;

const linuxFeed = `version: 0.6.0
files:
  - url: elek-io-desktop.deb
    sha512: aaa
    size: 1
  - url: elek-io-desktop.rpm
    sha512: bbb
    size: 2
  - url: elek-io-desktop.pacman
    sha512: ccc
    size: 3
path: elek-io-desktop.deb
sha512: aaa
releaseDate: '2026-12-12T10:00:00.000Z'
`;

test('a release offers one file per system a chooser can install, the blockmap and both feeds', () => {
  assert.deepEqual(installerFiles, [
    'elek-io-desktop-setup.exe',
    'elek-io-desktop-setup.exe.blockmap',
    'elek-io-desktop.deb',
    'elek-io-desktop.rpm',
    'elek-io-desktop.pacman',
  ]);
  assert.deepEqual(feedFiles, ['latest.yml', 'latest-linux.yml']);
  assert.deepEqual(releaseFiles, [...installerFiles, ...feedFiles]);
});

test('a file of a version lives under its version', () => {
  assert.equal(
    versionKey('0.6.0', 'elek-io-desktop.deb'),
    'desktop/0.6.0/elek-io-desktop.deb'
  );
});

test('a feed keeps its place beside the version folders and a file goes under latest', () => {
  assert.equal(stableKey('latest.yml'), 'desktop/latest.yml');
  assert.equal(stableKey('latest-linux.yml'), 'desktop/latest-linux.yml');
  assert.equal(
    stableKey('elek-io-desktop-setup.exe'),
    'desktop/latest/elek-io-desktop-setup.exe'
  );
});

test('only a version gets a folder, a pre-release among them', () => {
  assert.equal(assertVersion('0.6.0'), '0.6.0');
  assert.equal(assertVersion('10.20.30'), '10.20.30');
  assert.equal(assertVersion('0.6.0-beta.1'), '0.6.0-beta.1');
  for (const refused of [
    'latest',
    '0.6',
    'v0.6.0',
    '0.6.0/../../etc',
    '0.6.0-',
    '0.6.0-..',
    '0.6.0-beta/1',
    '',
  ]) {
    assert.throws(() => assertVersion(refused), /no version/);
  }
});

test('only a full release takes a stable address', () => {
  assert.equal(assertReleaseVersion('0.6.0'), '0.6.0');
  assert.throws(() => assertReleaseVersion('0.6.0-beta.1'), /is a pre-release/);
  assert.throws(() => assertReleaseVersion('0.6.0-rc.1'), /is a pre-release/);
  assert.throws(() => assertReleaseVersion('latest'), /no version/);
});

test('a missing file of a release is named, and a full set is not', () => {
  assert.deepEqual(missingFiles(releaseFiles), []);
  assert.deepEqual(missingFiles([...releaseFiles, 'something.else']), []);
  assert.deepEqual(
    missingFiles(releaseFiles.filter((file) => file !== 'elek-io-desktop.rpm')),
    ['elek-io-desktop.rpm']
  );
  assert.deepEqual(missingFiles([]), releaseFiles);
});

test('a feed points every file it names at the version folder', () => {
  const pointed = rewriteFeed(windowsFeed, '0.6.0');
  assert.match(pointed, /^ {2}- url: 0\.6\.0\/elek-io-desktop-setup\.exe$/m);
  assert.match(pointed, /^path: 0\.6\.0\/elek-io-desktop-setup\.exe$/m);
  assert.match(pointed, /^version: 0\.6\.0$/m);
  assert.match(pointed, /^ {4}sha512: Lk3K$/m);
  assert.ok(pointed.endsWith('\n'));

  const linux = rewriteFeed(linuxFeed, '0.6.0');
  for (const file of ['deb', 'rpm', 'pacman']) {
    assert.match(
      linux,
      new RegExp(`^ {2}- url: 0\\.6\\.0/elek-io-desktop\\.${file}$`, 'm')
    );
  }
});

test('a feed keeps the release notes the build wrote into it, as they were', () => {
  // As electron-builder writes them: a block below releaseNotes, each line two
  // spaces in, where a change's words can read like a url of their own.
  const notes = [
    'releaseNotes: |',
    '  ### Patch Changes',
    '',
    '  - abc1234: url: the address in the settings now trims spaces',
    '',
    '    path: a second paragraph of the same change.',
    '',
    '  - url: elek-io-desktop-setup.exe',
    '',
  ].join('\n');
  const pointed = rewriteFeed(`${windowsFeed}${notes}`, '0.6.0');

  assert.ok(pointed.endsWith(notes));
  assert.match(pointed, /^path: 0\.6\.0\/elek-io-desktop-setup\.exe$/m);
});

test('a feed naming a file no release offers is refused', () => {
  assert.throws(
    () =>
      rewriteFeed('version: 0.6.0\npath: elek-io-desktop.AppImage\n', '0.6.0'),
    /no file a release offers/
  );
});

test('a feed naming two files no release offers names both of them', () => {
  assert.throws(
    () =>
      rewriteFeed(
        'version: 0.6.0\nfiles:\n  - url: elek-io-desktop.AppImage\n  - url: elek-io-desktop.snap\npath: elek-io-desktop.AppImage\n',
        '0.6.0'
      ),
    (error) => {
      assert.match(error.message, /elek-io-desktop\.AppImage/);
      assert.match(error.message, /elek-io-desktop\.snap/);
      assert.equal(
        error.message.match(/elek-io-desktop\.AppImage/g).length,
        1,
        'a name the feed holds twice is named once'
      );
      return true;
    }
  );
});

test('a feed naming no file at all is refused', () => {
  assert.throws(
    () => rewriteFeed('version: 0.6.0\nreleaseDate: now\n', '0.6.0'),
    /names no file/
  );
});

test('a feed is never pointed at a version that gets no folder', () => {
  assert.throws(() => rewriteFeed(windowsFeed, 'latest'), /no version/);
  assert.match(
    rewriteFeed(windowsFeed, '0.6.0-beta.1'),
    /url: 0\.6\.0-beta\.1\//
  );
});

test('the version a feed was written for is read from the feed', () => {
  assert.equal(versionOfFeed(windowsFeed, 'latest.yml'), '0.6.0');
  assert.equal(
    versionOfFeed(
      "version: '0.6.0'\npath: elek-io-desktop.deb\n",
      'latest.yml'
    ),
    '0.6.0'
  );
  assert.throws(
    () => versionOfFeed('files:\n', 'latest-linux.yml'),
    /latest-linux\.yml holds no version line/
  );
});
