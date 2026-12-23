#!/usr/bin/env node
// Writes one built version into the download bucket, under desktop/<version>/.
// It runs after every file of the release installed and started on a clean
// system, and before the release is published, so nothing an app or the
// website reads changes yet. See contributing/releasing.md.
//
//   node scripts/upload-release.mjs <directory> <version>
//
// What the environment names:
//
//   ELEK_IO_DOWNLOAD_BUCKET    the bucket's name
//   ELEK_IO_DOWNLOAD_ENDPOINT  where the bucket answers
//   ELEK_IO_DOWNLOAD_REGION    the bucket's location
//   AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY   the upload key
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { bucketFromEnvironment } from './bucket.mjs';
import {
  assertVersion,
  feedFiles,
  installerFiles,
  missingFiles,
  rewriteFeed,
  versionKey,
} from './release-files.mjs';

/**
 * Checks that the directory holds every file a release offers, then writes
 * each one under the version. The installers go first and the feed last, so
 * the folder never holds a feed whose files are not beside it.
 *
 * It throws without writing anything when a file is missing, and names every
 * one that is.
 */
export async function uploadRelease({ version, directory, work, bucket }) {
  assertVersion(version);

  const missing = missingFiles(readdirSync(directory));
  if (missing.length > 0) {
    throw new Error(
      `${directory} holds no ${missing.join(', no ')}, so this version reaches the download server as nothing`
    );
  }

  for (const file of installerFiles) {
    await bucket.put(versionKey(version, file), join(directory, file));
  }

  // Every name in a feed gets its version folder in front of it, because the
  // feed is served one level above the files it names.
  for (const file of feedFiles) {
    const pointed = join(work, file);
    writeFileSync(
      pointed,
      rewriteFeed(readFileSync(join(directory, file), 'utf8'), version)
    );
    await bucket.put(versionKey(version, file), pointed);
  }

  return version;
}

async function main() {
  const [directory, version] = process.argv.slice(2);
  if (!directory || !version) {
    console.error('usage: upload-release.mjs <directory> <version>');
    process.exit(2);
  }
  const work = mkdtempSync(join(tmpdir(), 'elek-io-upload-'));
  try {
    await uploadRelease({
      version,
      directory,
      work,
      bucket: bucketFromEnvironment(),
    });
    console.log(
      `Wrote version ${version} of elek.io Desktop to the download server.`
    );
  } finally {
    rmSync(work, { recursive: true, force: true });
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
