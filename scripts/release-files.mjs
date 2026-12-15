// Every file a release of elek.io Desktop offers, and the keys each one takes
// in the download bucket. One list, so the upload of a version and the publish
// of a release cannot disagree about what a release holds. See
// contributing/releasing.md.
//
// Plain ESM with Node's built-ins, because the jobs that run these scripts
// install no dependency: nothing a dependency ships can then reach the key
// that writes to the download server.

/** The update feed electron-updater reads, one file per platform. */
export const feedFiles = ['latest.yml', 'latest-linux.yml'];

/** The installers of a release, and the blockmap a Windows update reads. */
export const installerFiles = [
  'elek-io-desktop-setup.exe',
  'elek-io-desktop-setup.exe.blockmap',
  'elek-io-desktop.deb',
  'elek-io-desktop.rpm',
  'elek-io-desktop.pacman',
];

/** Every file a release offers. */
export const releaseFiles = [...installerFiles, ...feedFiles];

/** Where every file of a version lives, under the base address of the server. */
export function versionPrefix(version) {
  return `desktop/${version}`;
}

/** The key one file of a version takes. */
export function versionKey(version, file) {
  return `${versionPrefix(version)}/${file}`;
}

/**
 * The key a file keeps from one release to the next, which the website links.
 * A feed sits beside the version folders, where electron-updater looks for it,
 * and every other file under latest/.
 */
export function stableKey(file) {
  return feedFiles.includes(file)
    ? `desktop/${file}`
    : `desktop/latest/${file}`;
}

/**
 * Refuses a version that is no semver version, so `latest` can never be a
 * version folder and nothing but a version becomes a path on the server. A
 * pre-release is a version: its files sit in their folder, and nothing points
 * at them.
 */
export function assertVersion(version) {
  if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z][0-9A-Za-z.-]*)?$/.test(version)) {
    throw new Error(
      `${version} is no version such as 1.2.3 or 1.2.3-beta.1, so it gets no folder on the download server`
    );
  }
  return version;
}

/**
 * Refuses a version that may not become the release every installed app
 * updates to and the download page offers. A pre-release reaches one tester
 * through its own addresses and never the stable ones.
 */
export function assertReleaseVersion(version) {
  assertVersion(version);
  if (version.includes('-')) {
    throw new Error(
      `${version} is a pre-release, so it takes no stable address and reaches no installed app`
    );
  }
  return version;
}

/** Which files a release offers that the given names do not hold. */
export function missingFiles(names) {
  const held = new Set(names);
  return releaseFiles.filter((file) => !held.has(file));
}

/**
 * Points a feed at the version folder its files live in. electron-updater
 * resolves each url against the feed's own base address, and the feed is served
 * one level above the version, so every name a feed holds gets its version in
 * front of it. A name the list does not know throws, rather than reaching an
 * app as an address nothing answers, and the refusal names every such name
 * rather than the first one.
 *
 * A name is read only where electron-builder writes one: the `url` of each
 * entry under the top-level `files`, two spaces in, and the top-level `path`.
 * Every line that is indented or empty belongs to the top-level key above it,
 * so a line of the release notes below `releaseNotes` stays as it was written,
 * even one that reads like an entry of `files`.
 */
export function rewriteFeed(text, version) {
  assertVersion(version);
  const lines = text.split('\n');
  const unknown = [];
  let rewritten = 0;
  let key = null;
  const result = lines.map((line) => {
    const topLevel = /^([A-Za-z][\w-]*):/.exec(line);
    if (topLevel) key = topLevel[1];
    const match =
      key === 'files'
        ? /^( {2}- url:[ \t]+)(.+?)(\s*)$/.exec(line)
        : topLevel && key === 'path'
          ? /^(path:[ \t]+)(.+?)(\s*)$/.exec(line)
          : null;
    if (!match) return line;
    const name = match[2].replace(/^['"]|['"]$/g, '');
    if (!releaseFiles.includes(name)) {
      if (!unknown.includes(name)) unknown.push(name);
      return line;
    }
    rewritten += 1;
    return `${match[1]}${version}/${name}${match[3]}`;
  });
  if (unknown.length > 0) {
    throw new Error(
      `no file a release offers is named ${unknown.join(', ')}, so the address of each on the download server is unknown`
    );
  }
  if (rewritten === 0) {
    throw new Error(
      'the feed names no file in a url or a path, so no app would find an installer'
    );
  }
  return result.join('\n');
}

/**
 * The version a feed was written for, from its own `version:` line. The
 * publish holds it against the release's version, so a feed of another build
 * cannot become the one every installed app reads. The file's name goes into
 * the refusal, because a release has two feeds and the operator has to know
 * which one it is about.
 */
export function versionOfFeed(text, file) {
  const match = /^version:\s+(.+?)\s*$/m.exec(text);
  if (!match) throw new Error(`${file} holds no version line`);
  return match[1].replace(/^['"]|['"]$/g, '');
}
