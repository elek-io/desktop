// The configuration outside this folder that decides where an installed app
// looks for an update, what may run beside the upload key and which license
// every Linux package of a release names. All of it is plain configuration, so
// nothing else holds it: electron-builder.yml and package.json are read by a
// build and the workflows by GitHub, and a wrong line in any of them shows
// first on the runner that writes a release. See contributing/releasing.md.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { installerFiles } from './release-files.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const workflows = join(root, '.github', 'workflows');

/**
 * The entries of a top level list in electron-builder.yml, each as its own
 * lines and without the comments between them. Read as text rather than
 * parsed, because the release scripts and their tests install no dependency,
 * so there is no YAML parser here.
 */
function listEntries(key) {
  const lines = readFileSync(join(root, 'electron-builder.yml'), 'utf8').split(
    '\n'
  );
  const start = lines.indexOf(`${key}:`);
  assert.notEqual(start, -1, `electron-builder.yml holds a ${key} list`);
  const entries = [];
  for (const line of lines.slice(start + 1)) {
    if (!line.startsWith('  ')) break;
    if (line.trim().startsWith('#')) continue;
    if (line.startsWith('  - ')) entries.push([]);
    entries.at(-1)?.push(line.replace(/^ {2}(?:- )?/, '').trim());
  }
  return entries;
}

/** Every glob of electron-builder.yml's top level `files` list, unquoted. */
function fileGlobs() {
  return listEntries('files')
    .flat()
    .map((glob) => glob.replace(/^['"]|['"]$/g, ''));
}

/** Every job of a workflow file, as the lines under its own name. */
function jobsOf(text) {
  const lines = text.split('\n');
  const start = lines.indexOf('jobs:');
  assert.notEqual(start, -1, 'a workflow holds jobs');
  const jobs = [];
  for (const line of lines.slice(start + 1)) {
    if (line !== '' && !line.startsWith(' ')) break;
    const named = /^ {2}([A-Za-z0-9_-]+):/.exec(line);
    if (named) jobs.push({ name: named[1], lines: [] });
    else jobs.at(-1)?.lines.push(line);
  }
  return jobs;
}

/**
 * The license id `LICENSE` names, which is the first line under its
 * Abbreviation heading. Read as text like the YAML above, and found by that
 * heading rather than by line number, so the license can be reformatted.
 */
function licenseIdOfFile() {
  const lines = readFileSync(join(root, 'LICENSE'), 'utf8').split('\n');
  const heading = lines.indexOf('## Abbreviation');
  assert.notEqual(heading, -1, 'LICENSE names the abbreviation of its license');
  const id = lines.slice(heading + 1).find((line) => line.trim() !== '');
  assert.ok(id, 'LICENSE holds an abbreviation under that heading');
  return id.trim();
}

// Nothing of these runs code a dependency wrote: the first two are GitHub's
// own and the third unpacks an artifact of this same run.
const allowedActions = new Set([
  'actions/checkout',
  'actions/setup-node',
  'actions/download-artifact',
]);

test('an installed app asks elek.io own server for an update, because the build bakes the first entry in', () => {
  const [server, gitHub] = listEntries('publish');
  assert.deepEqual(
    server,
    [
      'provider: generic',
      'url: https://download.elek.io/desktop',
      'useMultipleRangeRequest: false',
    ],
    'the generic provider is first, so app-update.yml names elek.io own server'
  );
  assert.deepEqual(
    gitHub,
    ['provider: github', 'releaseType: draft'],
    'the GitHub draft stays a second target for the notes and the files'
  );
});

test('a job that holds the upload key installs no dependency', () => {
  const holders = [];
  for (const file of readdirSync(workflows).sort()) {
    if (!file.endsWith('.yml')) continue;
    for (const job of jobsOf(readFileSync(join(workflows, file), 'utf8'))) {
      if (!job.lines.some((line) => /^\s*environment: download$/.test(line))) {
        continue;
      }
      holders.push(`${file} ${job.name}`);
      for (const line of job.lines) {
        const uses = /^\s*(?:- )?uses: ([^@\s]+)@/.exec(line);
        assert.ok(
          uses === null || allowedActions.has(uses[1]),
          `${file} ${job.name} uses ${uses?.[1]}, whose own code would run beside the upload key`
        );
        assert.doesNotMatch(
          line,
          /\b(?:pnpm|npm|yarn|bun) (?:install|ci|add|dlx|exec)\b|\bnpx\b/,
          `${file} ${job.name} installs a dependency beside the upload key: ${line.trim()}`
        );
      }
    }
  }
  assert.deepEqual(
    holders,
    ['cd.yml upload', 'publish-release.yml publish'],
    'both jobs that write to the download server are checked here'
  );
});

test('every Linux package of a release names the license the repository carries, because the build takes it from package.json', () => {
  assert.ok(
    existsSync(join(root, 'LICENSE')),
    'the repository carries LICENSE at its root, which GitHub reads and the packaged app ships'
  );
  assert.equal(
    JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).license,
    licenseIdOfFile(),
    'package.json names the id LICENSE names, which a build passes to fpm as --license for the .deb, the .rpm and the .pacman'
  );
});

/** The steps of a job, each as the lines from its `- name:` to the next. */
function stepsOf(job) {
  const steps = [];
  for (const line of job.lines) {
    if (/^ {6}- /.test(line)) steps.push([]);
    steps.at(-1)?.push(line.trim());
  }
  return steps;
}

/**
 * The lines of a job outside its steps, which are its own keys such as `env`
 * and the matrix. Every step inherits them, so a value set there reaches a
 * step that names nothing of it.
 */
function jobKeyLines(job) {
  const own = [];
  let inSteps = false;
  for (const line of job.lines) {
    if (/^ {4}[A-Za-z0-9_-]+:/.test(line)) {
      inSteps = line.startsWith('    steps:');
    }
    if (!inSteps) own.push(line);
  }
  return own.filter((line) => !line.trim().startsWith('#'));
}

/** One job of a workflow file, by its name. */
function jobOf(file, name) {
  const job = jobsOf(readFileSync(join(workflows, file), 'utf8')).find(
    (candidate) => candidate.name === name
  );
  assert.ok(job, `${file} holds the job ${name}`);
  return job;
}

test('a release build writes the notes of its draft into the update feed', () => {
  const steps = stepsOf(jobOf('build-and-check-installers.yml', 'build'));
  const notes = steps.findIndex((step) =>
    step.includes(
      'run: node scripts/release-notes.mjs CHANGELOG.md package.json build/release-notes.md'
    )
  );
  const packaging = steps.findIndex((step) => step.includes('id: build'));
  assert.notEqual(notes, -1, 'the build job writes build/release-notes.md');
  assert.ok(
    notes < packaging,
    'the notes are written before electron-builder packages, which is when it writes the feed'
  );
  assert.ok(
    steps[notes].includes('if: ${{ inputs.release-build }}'),
    'only a release build writes them, since any other build has no notes of its own version'
  );

  // electron-builder takes release-notes.md out of its build resources and
  // writes it into latest.yml and latest-linux.yml as releaseNotes.
  assert.match(
    readFileSync(join(root, 'electron-builder.yml'), 'utf8'),
    /^directories:\n {2}buildResources: build$/m,
    'build/ is the folder electron-builder reads its resources from'
  );

  // Each system checks that its manifest carries the notes in a release build.
  for (const manifest of ['dist/latest-linux.yml', "'dist\\latest.yml'"]) {
    assert.ok(
      steps.some(
        (step) =>
          step.includes('RELEASE_BUILD: ${{ inputs.release-build }}') &&
          step.some(
            (line) => line.includes('releaseNotes:') && line.includes(manifest)
          )
      ),
      `a release build fails when ${manifest} carries no releaseNotes`
    );
  }

  // The draft takes its body from the same script, so both say the same.
  const prepare = jobOf('cd.yml', 'prepare-release').lines.join('\n');
  assert.match(
    prepare,
    /NOTES=\$\(node scripts\/release-notes\.mjs CHANGELOG\.md package\.json\)/
  );
  assert.doesNotMatch(prepare, /\bawk\b/);
});

test('the update checks update from a build of this same commit that carries the lowest version there is, and no packaging command of the job publishes', () => {
  const job = jobOf('build-and-check-installers.yml', 'build');
  const steps = stepsOf(job);
  const previous = steps.find((step) => step.includes('id: previous-build'));
  const built = steps.find((step) => step.includes('id: build'));
  assert.ok(
    previous,
    'the build job packages the version the checks update from'
  );
  assert.ok(built, 'the build job packages the version a release offers');
  const packaged = previous.join(' ');

  // The lowest version there is, so the build of every commit is an update to
  // it, the one the first release carries too. Each flag is quoted, because
  // PowerShell reads an unquoted -c.a.b=c as the parameter -c and a second
  // argument, which electron-builder then opens as a config file.
  assert.match(packaged, /'-c\.extraMetadata\.version=0\.0\.0'/);
  assert.notEqual(
    JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version,
    '0.0.0',
    'the version this commit builds is above it, or there would be no update to offer'
  );

  // Its own output folder, because the file names carry no version, and it is
  // built before the build that cleans dist/.
  assert.match(packaged, /'-c\.directories\.output=dist-previous'/);
  assert.ok(
    steps.indexOf(previous) < steps.indexOf(built),
    'the version to update from is packaged before the build that cleans out/ and dist/'
  );

  // Neither packaging command may write a file to elek.io's server, whatever
  // electron-builder's publish list names.
  for (const step of [previous, built]) {
    assert.ok(
      step.some(
        (line) => line.startsWith('run:') && line.includes('--publish never')
      ),
      `a build of this job publishes what it packaged: ${step[0]}`
    );
  }

  // The same build on a pull request as on a release run, so each gives the
  // same answer. A release build would ask download.elek.io alone and ignore
  // the feed the checks serve. The job's own keys reach every step, so the
  // flag may stand in neither the step nor the job's env nor its matrix.
  for (const line of [...previous, ...jobKeyLines(job)]) {
    if (line.trim().startsWith('#')) continue;
    assert.ok(
      !line.includes('MAIN_VITE_IS_RELEASE') && !line.includes('release-build'),
      `the caller's release flag reaches the version the checks update from: ${line.trim()}`
    );
  }
});

test('the app each build packages holds no file of the output folder the other one writes', () => {
  const previous = stepsOf(
    jobOf('build-and-check-installers.yml', 'build')
  ).find((step) => step.includes('id: previous-build'));
  assert.ok(
    previous,
    'the build job packages the version the checks update from'
  );
  const output = /-c\.directories\.output=([^'"\s]+)/.exec(
    previous.join(' ')
  )?.[1];
  assert.ok(output, 'that build packages into an output folder of its own');

  // electron-builder leaves out the output folder of the build it is running
  // and no other folder of the project, so each of the two builds has to leave
  // the other one's out. Without the entry every installer of that folder goes
  // into the app.asar, which grew the archive from 48 MB to 782 MB in one
  // build of this source. dist is electron-builder's own default, which every
  // check and every upload of the job names.
  for (const folder of ['dist', output]) {
    assert.ok(
      fileGlobs().includes(`!${folder}/*`),
      `electron-builder packages every file of ${folder} into the app the other build makes, because the files list of electron-builder.yml does not leave that folder out`
    );
  }
});

test('every file a release offers that a person installs is updated to from that build', () => {
  const steps = stepsOf(jobOf('build-and-check-installers.yml', 'build'));
  const checks = steps.filter((step) =>
    step.some((line) => line.includes('scripts/serve-release-files.mjs dist'))
  );
  // The blockmap is read by a Windows update rather than installed, and both
  // feeds are what names the files, so neither is installed anywhere.
  const installed = installerFiles.filter(
    (file) => !file.endsWith('.blockmap')
  );

  for (const file of installed) {
    assert.ok(
      checks.some((step) =>
        step.some(
          (line) =>
            line.includes(`dist-previous/${file}`) ||
            line.includes(`dist-previous\\${file}`)
        )
      ),
      `no check installs the ${file} of the version before this one and updates it to this build's`
    );
  }
  assert.equal(
    checks.length,
    installed.length,
    'one update check per file a person installs, and no file without one'
  );

  // Each check runs the spec that takes the update. Another spec would
  // install the lower build and serve this one beside it without ever
  // pressing anything, and the run would still say the file was updated to.
  for (const check of checks) {
    assert.ok(
      check.some((line) => /\btest update-install\b/.test(line)),
      `an update check takes no update, because it runs another spec: ${check[0]}`
    );
  }
});

test('nothing of the version the checks update from can reach a release', () => {
  const steps = stepsOf(jobOf('build-and-check-installers.yml', 'build'));
  const uploads = steps.filter((step) =>
    step.some((line) => line.includes('uses: actions/upload-artifact'))
  );
  assert.ok(uploads.length > 0, 'the build job uploads what it checked');

  for (const upload of uploads) {
    assert.ok(
      !upload.some((line) => line.includes('dist-previous')),
      `an upload takes a file of the version the checks update from: ${upload.join(' ')}`
    );
  }
});

test('one run names every file it could not update to, and none of them reaches a release', () => {
  const steps = stepsOf(jobOf('build-and-check-installers.yml', 'build'));
  const checks = steps.filter((step) =>
    step.some((line) => line.includes('scripts/serve-release-files.mjs dist'))
  );

  for (const check of checks) {
    // Runs even after an earlier check failed, as long as there is a build to
    // check, so one run names every file rather than only the first.
    assert.ok(
      check.some(
        (line) =>
          line.startsWith('if:') &&
          line.includes('!cancelled()') &&
          line.includes("steps.build.outcome == 'success'") &&
          line.includes("steps.previous-build.outcome == 'success'")
      ),
      `an update check stops at the first failing file: ${check[0]}`
    );
    // Whatever the caller asked for, so a pull request and a release run of
    // the same commit give the same answer.
    assert.ok(
      !check.some((line) => line.includes('inputs.release-build')),
      `an update check runs on a release run alone: ${check[0]}`
    );
    // Its name says which file on which system, which is what a failing run
    // has to say.
    assert.match(
      check[0],
      /^- name: Update the .+ from the version before it/,
      'an update check does not name the file and the system it checks'
    );
  }

  // Nothing runs the uploads after a check that failed, which is what keeps
  // every file of that platform out of a release.
  const uploads = steps.filter((step) =>
    step.some((line) => /^name: installers-/.test(line))
  );
  assert.equal(uploads.length, 3, 'one upload per platform of the matrix');
  for (const upload of uploads) {
    assert.ok(
      !upload.some(
        (line) =>
          line.startsWith('if:') &&
          (line.includes('always()') || line.includes('!cancelled()'))
      ),
      `an upload runs after a check that failed: ${upload.join(' ')}`
    );
  }
});

test('an update check gets the installed app it updates in its own step, so no other step launches one', () => {
  const steps = stepsOf(jobOf('build-and-check-installers.yml', 'build'));
  const checks = steps.filter((step) =>
    step.some((line) => line.includes('scripts/serve-release-files.mjs dist'))
  );
  assert.ok(checks.length > 0, 'the build job holds the update checks');

  for (const check of checks) {
    // Set by the step itself, as each container check sets it, rather than
    // read out of an environment an earlier step wrote.
    assert.ok(
      check.some((line) => /ELEK_IO_INSTALLED_APP[=:]/.test(line)),
      `an update check does not name the installed app it updates: ${check[0]}`
    );
  }

  // A step that writes it into GITHUB_ENV hands it to every step after it,
  // which would launch the unpacked build as an installed app, with the
  // Chromium sandbox the fixture only turns on for one a package installed.
  for (const step of steps) {
    assert.ok(
      !step.some(
        (line) =>
          line.includes('ELEK_IO_INSTALLED_APP') && line.includes('GITHUB_ENV')
      ),
      `a step hands the installed app to every step after it: ${step[0]}`
    );
  }
});

test('every update runs the app as a user who is not root, the way an editor runs it', () => {
  const containers = stepsOf(
    jobOf('build-and-check-installers.yml', 'build')
  ).filter(
    (step) =>
      step.some((line) =>
        line.includes('scripts/serve-release-files.mjs dist')
      ) && step.some((line) => line.includes('docker run'))
  );
  assert.ok(containers.length > 0, 'the Linux files are updated in containers');

  for (const container of containers) {
    assert.ok(
      container.some((line) => line.includes('runuser -u checker')),
      `an update check runs the app as root: ${container[0]}`
    );
  }
});
