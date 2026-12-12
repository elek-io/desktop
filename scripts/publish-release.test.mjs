import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';

import { publishRelease } from './publish-release.mjs';
import { installerFiles, releaseFiles } from './release-files.mjs';

const baseUrl = 'https://download.elek.io/desktop';
let directory;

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

function bodyOf(file, version = '0.6.0') {
  if (!file.endsWith('.yml')) return `the ${file}\n`;
  const named =
    file === 'latest.yml' ? 'elek-io-desktop-setup.exe' : 'elek-io-desktop.deb';
  return `version: ${version}\nfiles:\n  - url: ${version}/${named}\n    sha512: aaa\npath: ${version}/${named}\n`;
}

/**
 * A server holding the version, unless a file is told to answer otherwise. An
 * answer that is an Error is a read that throws rather than answers.
 */
function server({ answers = {}, feedVersion = '0.6.0', feeds = {} } = {}) {
  const asked = [];
  return {
    asked,
    fetchTo(url, path) {
      asked.push(url);
      const file = url.slice(url.lastIndexOf('/') + 1);
      const answer = answers[file];
      if (answer instanceof Error) return Promise.reject(answer);
      if (answer) return Promise.resolve(answer);
      if (feeds[file] != null) {
        writeFileSync(path, feeds[file]);
        return Promise.resolve({
          status: 200,
          bytes: Buffer.byteLength(feeds[file]),
          expected: Buffer.byteLength(feeds[file]),
        });
      }
      const body = bodyOf(file, feedVersion);
      writeFileSync(path, body);
      return Promise.resolve({
        status: 200,
        bytes: Buffer.byteLength(body),
        expected: Buffer.byteLength(body),
      });
    },
  };
}

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'elek-io-publish-test-'));
});

afterEach(() => {
  rmSync(directory, { recursive: true, force: true });
});

test('every file of the version is read from the server and gets its stable address', async () => {
  const bucket = recordingBucket();
  const held = server();
  await publishRelease({
    version: '0.6.0',
    baseUrl,
    directory,
    bucket,
    fetchTo: held.fetchTo,
  });

  assert.deepEqual(
    held.asked,
    releaseFiles.map((file) => `${baseUrl}/0.6.0/${file}`)
  );
  assert.deepEqual(
    bucket.written.map((write) => write.key),
    [
      ...installerFiles.map((file) => `desktop/latest/${file}`),
      'desktop/latest.yml',
      'desktop/latest-linux.yml',
    ]
  );
});

test('the feed it writes is the version folder feed, pointing at that version', async () => {
  const bucket = recordingBucket();
  await publishRelease({
    version: '0.6.0',
    baseUrl,
    directory,
    bucket,
    fetchTo: server().fetchTo,
  });
  const feed = bucket.written.find(
    (write) => write.key === 'desktop/latest.yml'
  );
  assert.match(feed.body, /url: 0\.6\.0\/elek-io-desktop-setup\.exe/);
});

test('a version whose files are not all on the server changes nothing, and every missing file is named', async () => {
  const bucket = recordingBucket();
  const held = server({
    answers: {
      'elek-io-desktop.pacman': { status: 404, bytes: 0, expected: null },
      'elek-io-desktop-setup.exe.blockmap': {
        status: 403,
        bytes: 0,
        expected: null,
      },
    },
  });

  await assert.rejects(
    publishRelease({
      version: '0.6.0',
      baseUrl,
      directory,
      bucket,
      fetchTo: held.fetchTo,
    }),
    (error) => {
      assert.match(error.message, /elek-io-desktop\.pacman answered 404/);
      assert.match(
        error.message,
        /elek-io-desktop-setup\.exe\.blockmap answered 403/
      );
      return true;
    }
  );
  assert.deepEqual(bucket.written, []);
});

test('a file the server cannot be read from is named beside every missing one', async () => {
  const bucket = recordingBucket();
  const held = server({
    answers: {
      'elek-io-desktop.pacman': { status: 404, bytes: 0, expected: null },
      // What fetch answers when the name does not resolve, when TLS fails and
      // when the server redirects.
      'elek-io-desktop.deb': new Error('fetch failed'),
    },
  });

  await assert.rejects(
    publishRelease({
      version: '0.6.0',
      baseUrl,
      directory,
      bucket,
      fetchTo: held.fetchTo,
    }),
    (error) => {
      assert.match(
        error.message,
        /elek-io-desktop\.deb could not be read: fetch failed/
      );
      assert.match(error.message, /elek-io-desktop\.pacman answered 404/);
      return true;
    }
  );
  assert.deepEqual(
    held.asked,
    releaseFiles.map((file) => `${baseUrl}/0.6.0/${file}`),
    'every other file of the release is read anyway'
  );
  assert.deepEqual(bucket.written, []);
});

test('a file the server cut short changes nothing', async () => {
  const bucket = recordingBucket();
  const held = server({
    answers: {
      'elek-io-desktop.deb': { status: 200, bytes: 12, expected: 4096 },
    },
  });

  await assert.rejects(
    publishRelease({
      version: '0.6.0',
      baseUrl,
      directory,
      bucket,
      fetchTo: held.fetchTo,
    }),
    /elek-io-desktop\.deb gave 12 of 4096 bytes/
  );
  assert.deepEqual(bucket.written, []);
});

test('a feed written for another version changes nothing', async () => {
  const bucket = recordingBucket();
  await assert.rejects(
    publishRelease({
      version: '0.6.0',
      baseUrl,
      directory,
      bucket,
      fetchTo: server({ feedVersion: '0.5.0' }).fetchTo,
    }),
    (error) => {
      assert.match(error.message, /latest\.yml was written for 0\.5\.0/);
      assert.match(error.message, /latest-linux\.yml was written for 0\.5\.0/);
      return true;
    }
  );
  assert.deepEqual(bucket.written, []);
});

test('a feed with no version line is named, and so is the other feed', async () => {
  const bucket = recordingBucket();
  await assert.rejects(
    publishRelease({
      version: '0.6.0',
      baseUrl,
      directory,
      bucket,
      fetchTo: server({
        feedVersion: '0.5.0',
        feeds: { 'latest.yml': 'files: []\n' },
      }).fetchTo,
    }),
    (error) => {
      assert.match(error.message, /latest\.yml holds no version line/);
      assert.match(error.message, /latest-linux\.yml was written for 0\.5\.0/);
      return true;
    }
  );
  assert.deepEqual(bucket.written, []);
});

test('a pre-release is never published, and the server is not even asked', async () => {
  const bucket = recordingBucket();
  const held = server();
  await assert.rejects(
    publishRelease({
      version: '0.6.0-beta.1',
      baseUrl,
      directory,
      bucket,
      fetchTo: held.fetchTo,
    }),
    /is a pre-release/
  );
  assert.deepEqual(held.asked, []);
  assert.deepEqual(bucket.written, []);
});

test('a version that gets no folder is never published', async () => {
  const bucket = recordingBucket();
  const held = server();
  await assert.rejects(
    publishRelease({
      version: 'latest',
      baseUrl,
      directory,
      bucket,
      fetchTo: held.fetchTo,
    }),
    /no version/
  );
  assert.deepEqual(held.asked, []);
  assert.deepEqual(bucket.written, []);
});
