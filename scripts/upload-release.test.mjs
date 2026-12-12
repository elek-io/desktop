import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';

import { installerFiles, releaseFiles } from './release-files.mjs';
import { uploadRelease } from './upload-release.mjs';

let directory;
let work;

/** A bucket that writes nowhere and remembers what it was handed. */
function recordingBucket() {
  const written = [];
  return {
    written,
    put(key, path) {
      written.push({ key, body: readFileSync(path, 'utf8') });
      return Promise.resolve();
    },
  };
}

function build(files = releaseFiles) {
  for (const file of files) {
    const body = file.endsWith('.yml')
      ? `version: 0.6.0\nfiles:\n  - url: ${
          file === 'latest.yml'
            ? 'elek-io-desktop-setup.exe'
            : 'elek-io-desktop.deb'
        }\n    sha512: aaa\npath: ${
          file === 'latest.yml'
            ? 'elek-io-desktop-setup.exe'
            : 'elek-io-desktop.deb'
        }\n`
      : `the ${file}\n`;
    writeFileSync(join(directory, file), body);
  }
}

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'elek-io-upload-test-'));
  work = mkdtempSync(join(tmpdir(), 'elek-io-upload-work-'));
});

afterEach(() => {
  rmSync(directory, { recursive: true, force: true });
  rmSync(work, { recursive: true, force: true });
});

test('every file of the build reaches the version folder, the feed last', async () => {
  build();
  const bucket = recordingBucket();
  await uploadRelease({ version: '0.6.0', directory, work, bucket });

  assert.deepEqual(
    bucket.written.map((write) => write.key),
    [
      ...installerFiles.map((file) => `desktop/0.6.0/${file}`),
      'desktop/0.6.0/latest.yml',
      'desktop/0.6.0/latest-linux.yml',
    ]
  );
  assert.equal(
    bucket.written[0].body,
    'the elek-io-desktop-setup.exe\n',
    'an installer is written as the build left it'
  );
});

test('the feed it writes points at the version folder, and the build is left alone', async () => {
  build();
  const bucket = recordingBucket();
  await uploadRelease({ version: '0.6.0', directory, work, bucket });

  const feed = bucket.written.find(
    (write) => write.key === 'desktop/0.6.0/latest.yml'
  );
  assert.match(feed.body, /url: 0\.6\.0\/elek-io-desktop-setup\.exe/);
  assert.match(feed.body, /path: 0\.6\.0\/elek-io-desktop-setup\.exe/);
  assert.equal(
    readFileSync(join(directory, 'latest.yml'), 'utf8').includes('0.6.0/'),
    false,
    'the feed in the build keeps the names a GitHub release needs'
  );
});

test('a build missing a file writes nothing and names every one that is missing', async () => {
  build(
    releaseFiles.filter(
      (file) => file !== 'elek-io-desktop.rpm' && file !== 'latest.yml'
    )
  );
  const bucket = recordingBucket();

  await assert.rejects(
    uploadRelease({ version: '0.6.0', directory, work, bucket }),
    (error) => {
      assert.match(error.message, /no elek-io-desktop\.rpm/);
      assert.match(error.message, /no latest\.yml/);
      return true;
    }
  );
  assert.deepEqual(bucket.written, []);
});

test('a version that gets no folder writes nothing', async () => {
  build();
  const bucket = recordingBucket();
  await assert.rejects(
    uploadRelease({ version: 'latest', directory, work, bucket }),
    /no version/
  );
  assert.deepEqual(bucket.written, []);
});

test('a pre-release reaches its own version folder', async () => {
  build();
  const bucket = recordingBucket();
  await uploadRelease({ version: '0.6.0-beta.1', directory, work, bucket });
  assert.ok(
    bucket.written.every((write) =>
      write.key.startsWith('desktop/0.6.0-beta.1/')
    ),
    'every file of a pre-release sits under its own version'
  );
});
