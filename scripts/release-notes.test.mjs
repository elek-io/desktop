import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { releaseNotesOf } from './release-notes.mjs';

const script = fileURLToPath(new URL('./release-notes.mjs', import.meta.url));

const changelog = `# @elek-io/desktop

## 0.6.0

### Minor Changes

- 7159226: Offer a downloaded update in the header.

  A second paragraph of the same change.

### Patch Changes

- 5d6e7f8: Keep the sidebar open after a restart.

## 0.5.0

### Minor Changes

- 8538ad7: Allow another Component on a field that already holds sections.
`;

const notesOf060 = `### Minor Changes

- 7159226: Offer a downloaded update in the header.

  A second paragraph of the same change.

### Patch Changes

- 5d6e7f8: Keep the sidebar open after a restart.`;

/** A changelog and a package.json on disk, as a checkout holds them. */
function checkout(version, text = changelog) {
  const directory = mkdtempSync(join(tmpdir(), 'elek-io-notes-'));
  writeFileSync(join(directory, 'CHANGELOG.md'), text);
  writeFileSync(join(directory, 'package.json'), JSON.stringify({ version }));
  return directory;
}

test('the notes of a version are its section, up to the version before it', () => {
  assert.equal(releaseNotesOf(changelog, '0.6.0'), notesOf060);
  assert.equal(
    releaseNotesOf(changelog, '0.5.0'),
    '### Minor Changes\n\n- 8538ad7: Allow another Component on a field that already holds sections.'
  );
});

test('a changelog written on Windows gives the same notes', () => {
  assert.equal(
    releaseNotesOf(changelog.replaceAll('\n', '\r\n'), '0.6.0'),
    notesOf060
  );
});

test('a version the changelog holds no notes for is refused', () => {
  assert.throws(
    () => releaseNotesOf(changelog, '0.7.0'),
    /holds no section for 0\.7\.0/
  );
  assert.throws(
    () => releaseNotesOf('## 0.7.0\n\n## 0.6.0\n\n- a: b\n', '0.7.0'),
    /holds an empty section for 0\.7\.0/
  );
  // A version is a whole heading, so 0.6.0 is no section of 10.6.0.
  assert.throws(
    () => releaseNotesOf(changelog.replace('## 0.6.0', '## 10.6.0'), '0.6.0'),
    /holds no section for 0\.6\.0/
  );
});

test('the command writes the notes of the version package.json names into the file electron-builder reads', () => {
  const directory = checkout('0.6.0');
  try {
    const file = join(directory, 'release-notes.md');
    execFileSync(process.execPath, [
      script,
      join(directory, 'CHANGELOG.md'),
      join(directory, 'package.json'),
      file,
    ]);
    assert.equal(readFileSync(file, 'utf8'), `${notesOf060}\n`);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('the command prints the notes for the draft, and fails without writing when it has none', () => {
  const directory = checkout('0.7.0');
  try {
    const printed = spawnSync(
      process.execPath,
      [
        script,
        join(directory, 'CHANGELOG.md'),
        join(directory, 'package.json'),
      ],
      { encoding: 'utf8' }
    );
    assert.equal(printed.status, 1);
    assert.equal(printed.stdout, '');
    assert.match(printed.stderr, /holds no section for 0\.7\.0/);

    writeFileSync(join(directory, 'package.json'), '{"version":"0.6.0"}');
    assert.equal(
      execFileSync(
        process.execPath,
        [
          script,
          join(directory, 'CHANGELOG.md'),
          join(directory, 'package.json'),
        ],
        { encoding: 'utf8' }
      ),
      `${notesOf060}\n`
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
