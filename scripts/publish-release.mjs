#!/usr/bin/env node
// Makes one version the release every installed app updates to and the website
// offers: it writes the update feed and the address each file keeps from one
// release to the next. It runs when a release is published as a full release,
// never for a draft and never for a pre-release. See contributing/releasing.md.
//
//   node scripts/publish-release.mjs <version>
//
// What the environment names:
//
//   ELEK_IO_DOWNLOAD_URL       where the server answers, such as
//                              https://download.elek.io/desktop
//   ELEK_IO_DOWNLOAD_BUCKET    the bucket's name
//   ELEK_IO_DOWNLOAD_ENDPOINT  where the bucket answers
//   ELEK_IO_DOWNLOAD_REGION    the bucket's location
//   AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY   the upload key
import { createWriteStream, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { pathToFileURL } from 'node:url';

import { bucketFromEnvironment } from './bucket.mjs';
import {
  assertReleaseVersion,
  feedFiles,
  installerFiles,
  releaseFiles,
  stableKey,
  versionOfFeed,
} from './release-files.mjs';

/**
 * Reads every file of the version from the download server itself, which is
 * what a person downloads and what an app updates from, and only then writes
 * the stable addresses and the feed.
 *
 * It throws without writing anything while one file does not answer whole, a
 * file it cannot read at all included, and names every one of them, so a
 * publish of a version the upload did not finish changes nothing an app or the
 * website reads.
 */
export async function publishRelease({
  version,
  baseUrl,
  directory,
  bucket,
  fetchTo,
}) {
  assertReleaseVersion(version);

  const refusals = [];
  for (const file of releaseFiles) {
    const url = `${baseUrl}/${version}/${file}`;
    let answer;
    try {
      answer = await fetchTo(url, join(directory, file));
    } catch (error) {
      // A read that throws rather than answers, which is a name that does not
      // resolve, a TLS failure and a redirect. It is collected like every
      // other refusal, so one file nobody can read still leaves every other
      // missing file in the list.
      refusals.push(`${url} could not be read: ${error.message}`);
      continue;
    }
    if (answer.status !== 200) {
      refusals.push(`${url} answered ${answer.status}`);
    } else if (answer.expected != null && answer.bytes !== answer.expected) {
      refusals.push(`${url} gave ${answer.bytes} of ${answer.expected} bytes`);
    }
  }
  if (refusals.length > 0) {
    throw new Error(
      `the download server does not hold every file of ${version}: ${refusals.join('; ')}`
    );
  }

  // A feed of another build would make every installed app update to a version
  // this release is not. Both feeds are read before the refusal, so it names
  // every one of them that is no feed of this release.
  const stale = [];
  for (const file of feedFiles) {
    try {
      const held = versionOfFeed(
        readFileSync(join(directory, file), 'utf8'),
        file
      );
      if (held !== version) stale.push(`${file} was written for ${held}`);
    } catch (error) {
      stale.push(error.message);
    }
  }
  if (stale.length > 0) {
    throw new Error(
      `the download server holds no feed of ${version}: ${stale.join('; ')}`
    );
  }

  // The files the website links go first, so a chooser never reads a feed for
  // a version whose download button still points at the one before it.
  for (const file of installerFiles) {
    await bucket.put(stableKey(file), join(directory, file));
  }
  for (const file of feedFiles) {
    await bucket.put(stableKey(file), join(directory, file));
  }

  return version;
}

/** One file from the server onto disk, with what it answered and how much. */
export async function fetchToFile(url, path) {
  const response = await fetch(url, { redirect: 'error' });
  if (response.status !== 200 || !response.body) {
    return { status: response.status, bytes: 0, expected: null };
  }
  const length = response.headers.get('content-length');
  let bytes = 0;
  await pipeline(
    Readable.fromWeb(response.body),
    async function* (parts) {
      for await (const part of parts) {
        bytes += part.length;
        yield part;
      }
    },
    createWriteStream(path)
  );
  return {
    status: response.status,
    bytes,
    expected: length == null ? null : Number(length),
  };
}

async function main() {
  const [version] = process.argv.slice(2);
  const baseUrl = process.env['ELEK_IO_DOWNLOAD_URL'];
  if (!version || !baseUrl) {
    console.error(
      'usage: ELEK_IO_DOWNLOAD_URL=https://download.elek.io/desktop publish-release.mjs <version>'
    );
    process.exit(2);
  }
  const directory = mkdtempSync(join(tmpdir(), 'elek-io-publish-'));
  try {
    await publishRelease({
      version,
      baseUrl: baseUrl.replace(/\/+$/, ''),
      directory,
      bucket: bucketFromEnvironment(),
      fetchTo: fetchToFile,
    });
    console.log(
      `Version ${version} of elek.io Desktop is now the release the download page offers and every installed app updates to.`
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

// Run as a command rather than imported by a test. The path is turned into a
// URL rather than pasted into one, because a checkout path holding a space
// reaches import.meta.url escaped and the comparison would never hold.
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  await main();
}
