#!/usr/bin/env node
// Serves one built version of elek.io Desktop the way elek.io's download
// server holds it once a release is published, on this machine alone. The
// update check of the build workflow runs it beside the app it updates, so an
// installed app finds this build as its update without a network and without
// anything of a release changing. See contributing/testing.md.
//
//   node scripts/serve-release-files.mjs <directory> -- <command> [argument...]
//
// It serves while the command runs, names the feed in the command's
// ELEK_IO_UPDATE_URL, and ends with the command's own exit code. It reads the
// directory and never writes, and it listens on the loopback address alone, so
// nothing it serves leaves the machine it runs on.
//
// Plain ESM with Node's built-ins, like the release scripts beside it.
import { spawn } from 'node:child_process';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  feedFiles,
  installerFiles,
  rewriteFeed,
  stableKey,
  versionKey,
  versionOfFeed,
} from './release-files.mjs';

/**
 * The folder the feeds sit in, which is the address an installed app is
 * pointed at. Every feed keeps the same stable address, so the first one names
 * the folder all of them share.
 */
const feedFolder = stableKey(feedFiles[0]).replace(/\/[^/]+$/, '');

/**
 * Every address the built files answer at, as the publish writes them: each
 * feed under its stable address, pointed at the version folder, and each
 * installer under that folder.
 *
 * A build packages the files of its own platform alone, so only the files the
 * directory holds take an address. It refuses a directory that holds no feed
 * at all, one that holds no installer at all, a feed it cannot read and two
 * feeds of different builds, rather than serving a version nothing stands
 * behind. One refusal names every one of those problems the directory has,
 * because whoever reads it fixes all of them at once.
 */
export function releaseFileRoutes(directory) {
  const refusals = [];

  // Every feed is read before the first refusal, so a feed that cannot be read
  // still leaves every other problem of the directory in the list. A build
  // writes the feed of its own platform alone, so one missing feed is no
  // problem and none at all is.
  const written = [];
  const missing = [];
  for (const file of feedFiles) {
    const path = join(directory, file);
    if (!existsSync(path)) {
      missing.push(file);
      continue;
    }
    try {
      written.push({ file, text: readFileSync(path, 'utf8') });
    } catch (error) {
      refusals.push(`${file} could not be read: ${error.message}`);
    }
  }
  if (missing.length === feedFiles.length) {
    refusals.push(
      `no ${feedFiles.join(' and no ')}, so nothing in it names an update`
    );
  }

  const versions = [];
  for (const { file, text } of written) {
    try {
      const held = versionOfFeed(text, file);
      if (!versions.includes(held)) versions.push(held);
    } catch (error) {
      refusals.push(error.message);
    }
  }
  if (versions.length > 1) {
    refusals.push(
      `${written.map(({ file }) => file).join(' and ')} were written for ${versions.join(' and ')}, so they are not one build`
    );
  }

  const installers = installerFiles.filter((file) =>
    existsSync(join(directory, file))
  );
  if (installers.length === 0) {
    refusals.push(
      `no ${installerFiles.join(' and no ')}, so no app could install an update from it`
    );
  }

  if (refusals.length > 0) {
    throw new Error(
      `${directory} holds no built version to serve: ${refusals.join('; ')}`
    );
  }
  const version = versions[0];

  const routes = new Map();
  for (const { file, text } of written) {
    routes.set(`/${stableKey(file)}`, { text: rewriteFeed(text, version) });
  }
  for (const file of installers) {
    routes.set(`/${versionKey(version, file)}`, {
      path: join(directory, file),
    });
  }

  return { version, routes };
}

/**
 * Answers each address the routes hold, and everything else with 404, the way
 * the server answers a file it does not hold. It listens on the loopback
 * address and on a port the system picks, so two checks on one machine cannot
 * collide and nothing outside it can ask.
 */
export async function serveReleaseFiles(routes) {
  const server = createServer((request, response) => {
    const asked = new URL(request.url ?? '/', 'http://127.0.0.1').pathname;
    const route = routes.get(asked);

    if (route === undefined) {
      response.writeHead(404).end();
      return;
    }
    if (route.text !== undefined) {
      response.writeHead(200, { 'Content-Type': 'text/yaml' }).end(route.text);
      return;
    }

    response.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'Content-Length': statSync(route.path).size,
    });
    createReadStream(route.path).pipe(response);
  });

  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('The feed is not listening on a TCP port');
  }

  return {
    url: `http://${address.address}:${address.port}/${feedFolder}`,
    close: async () =>
      new Promise((resolve, reject) => {
        server.closeAllConnections();
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}

async function main() {
  const given = process.argv.slice(2);
  const separator = given.indexOf('--');
  const directory = given[0];
  const command = separator === -1 ? [] : given.slice(separator + 1);
  if (!directory || separator !== 1 || command.length === 0) {
    console.error(
      'usage: serve-release-files.mjs <directory> -- <command> [argument...]'
    );
    process.exit(2);
  }

  const { version, routes } = releaseFileRoutes(directory);
  const served = await serveReleaseFiles(routes);
  console.log(
    `Serving version ${version} of elek.io Desktop from ${directory} at ${served.url}`
  );

  const child = spawn(command[0], command.slice(1), {
    stdio: 'inherit',
    env: { ...process.env, ELEK_IO_UPDATE_URL: served.url },
  });
  const code = await new Promise((resolve) => {
    child.on('error', (error) => {
      console.error(error);
      resolve(1);
    });
    child.on('exit', (code, signal) => resolve(code ?? (signal ? 1 : 0)));
  });

  await served.close();
  process.exit(code);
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
