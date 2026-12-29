import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

// The project's own checks, run from a spec. What they pin is a compile error
// rather than anything a window can show, so a spec writes a probe file into
// the project and asserts the check refuses it. The read below is for the
// specs on the other side of that: the ones that walk the app's own sources
// while a probe is written and taken away again.
//
// See contributing/testing.md.

const run = promisify(execFile);
const root = path.resolve(import.meta.dirname, '../..');

/**
 * A probe file one of the `source` specs writes under `src`.
 *
 * Every one of them is named after what it probes and ends in `Probe.ts` or
 * `Probe.tsx`, which is the convention a walk of the app's own sources leans
 * on, see contributing/testing.md.
 */
const PROBE_FILE = /Probe\.tsx?$/u;

/**
 * Reads one source file of the app for a walk over all of them.
 *
 * A probe file that is gone by the time it is read is one a spec beside the
 * walk wrote and took away again, so it is answered as empty. Every other
 * unreadable file is thrown: a walk answers with the files it found something
 * in, so a file it could not read would otherwise pass as one that holds
 * nothing.
 */
export async function readAppSource(file: string): Promise<string> {
  try {
    return await readFile(file, 'utf8');
  } catch (error) {
    if (
      (error as { code?: string }).code === 'ENOENT' &&
      PROBE_FILE.test(file)
    ) {
      return '';
    }
    throw error;
  }
}

/**
 * Lints the given files with oxlint and answers its exit code and output.
 *
 * oxlint reads `.oxlintrc.json` from the project, every override of it
 * included, so a probe is read with the rules of the place it was written to.
 *
 * Node runs the package's own entry, the way `typeCheck` below runs tsc's:
 * pnpm writes `node_modules/.bin/oxlint` as a `.CMD`, a `.ps1` and an
 * extensionless shell script on Windows, none of which `execFile` can start
 * without a shell.
 *
 * @param files The files to lint, each by its absolute path.
 */
export async function lint(
  files: string[]
): Promise<{ code: number; output: string }> {
  try {
    const { stdout, stderr } = await run(
      process.execPath,
      [path.join(root, 'node_modules/oxlint/bin/oxlint'), ...files],
      { cwd: root }
    );
    return { code: 0, output: `${stdout}${stderr}` };
  } catch (error) {
    const failure = error as {
      code?: unknown;
      stdout?: string;
      stderr?: string;
    };
    if (typeof failure.code !== 'number') {
      throw error;
    }
    return {
      code: failure.code,
      output: `${failure.stdout ?? ''}${failure.stderr ?? ''}`,
    };
  }
}

/** Type-checks the renderer and answers with its exit code and output. */
export async function typeCheck(): Promise<{ code: number; output: string }> {
  try {
    const { stdout, stderr } = await run(
      process.execPath,
      [
        path.join(root, 'node_modules/typescript/bin/tsc'),
        '--noEmit',
        '-p',
        'tsconfig.web.json',
        '--composite',
        'false',
      ],
      { cwd: root }
    );
    return { code: 0, output: `${stdout}${stderr}` };
  } catch (error) {
    const failure = error as {
      code?: unknown;
      stdout?: string;
      stderr?: string;
    };
    if (typeof failure.code !== 'number') {
      throw error;
    }
    return {
      code: failure.code,
      output: `${failure.stdout ?? ''}${failure.stderr ?? ''}`,
    };
  }
}
