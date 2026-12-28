#!/usr/bin/env node
// The release notes of one version, which are its section of CHANGELOG.md.
// The draft GitHub Release takes them as its body, and the release build
// writes them where electron-builder reads them, so the update feed carries the
// same notes the update dialog shows. See contributing/releasing.md.
//
//   node scripts/release-notes.mjs <changelog> <package.json> [<file>]
//
// It reads the version from package.json and prints the notes, or writes them
// into <file>. It fails without writing anything when the changelog holds no
// notes for that version.
//
// Plain ESM with Node's built-ins, because the job that creates the draft
// installs no dependency.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/**
 * The section of one version, without its own heading and without the blank
 * lines around it. It runs from the line `## <version>` to the next heading of
 * that level, which is the version before it. A changelog with no section for
 * the version, or an empty one, throws rather than leaving a release without
 * notes.
 */
export function releaseNotesOf(changelog, version) {
  const lines = changelog.split(/\r?\n/);
  const start = lines.indexOf(`## ${version}`);
  if (start === -1) {
    throw new Error(`CHANGELOG.md holds no section for ${version}`);
  }

  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith('## '));
  const notes = (end === -1 ? rest : rest.slice(0, end)).join('\n').trim();
  if (notes === '') {
    throw new Error(`CHANGELOG.md holds an empty section for ${version}`);
  }

  return notes;
}

function main() {
  const [changelog, manifest, file] = process.argv.slice(2);
  if (!changelog || !manifest) {
    console.error(
      'usage: release-notes.mjs <changelog> <package.json> [<file>]'
    );
    process.exit(2);
  }

  const { version } = JSON.parse(readFileSync(manifest, 'utf8'));
  let notes;
  try {
    notes = `${releaseNotesOf(readFileSync(changelog, 'utf8'), version)}\n`;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }

  if (file) {
    writeFileSync(file, notes);
  } else {
    process.stdout.write(notes);
  }
}

// Run as a command rather than imported by a test, see upload-release.mjs.
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main();
}
