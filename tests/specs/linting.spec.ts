import { expect, test } from '@playwright/test';
import { ESLint } from 'eslint';
import { rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { lint } from '../helpers/checks.js';

const root = path.resolve(import.meta.dirname, '../..');

/**
 * What the lint rules answer for, checked without the app.
 *
 * The rule set is Core's, so a type cast, an unhandled promise and an unsafe
 * `any` fail here as they fail in Core. None of that is anything a window can
 * show, so it is driven with a probe file, the way the field registry's
 * promise is, see contributing/testing.md and contributing/linting.md.
 */

/** A list whose entries nothing is known about, which `Array.isArray` widens. */
function isList(value: unknown): value is unknown[] {
  return Array.isArray(value);
}

/** An object of keys, which is what a value from another tool may be. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

test.describe('The lint rules', () => {
  test('a type cast, an unhandled promise and an unsafe any are each a lint error', async () => {
    const probe = path.join(root, 'src/renderer/lib/coreRulesProbe.ts');
    await writeFile(
      probe,
      [
        // No blanket disable at the top: oxlint reads eslint's own directives
        // too, so one would silence the very rules this probe breaks.
        'export function probe(value: unknown): string {',
        '  return value as string;',
        '}',
        '',
        'export async function waits(): Promise<void> {',
        '  await Promise.resolve();',
        '}',
        '',
        'export function forgets(): void {',
        '  waits();',
        '}',
        '',
        'export function reads(value: any): unknown {',
        '  return value.anything;',
        '}',
        '',
      ].join('\n')
    );

    try {
      const { code, output } = await lint([probe]);

      expect(code).toBe(1);
      // One per rule the probe breaks, each of them Core's and each of them
      // type-aware, which is what `options.typeAware` turns on.
      expect(output).toContain('no-unsafe-type-assertion');
      expect(output).toContain('no-floating-promises');
      expect(output).toContain('no-explicit-any');
    } finally {
      await rm(probe);
    }
  });

  test('eslint runs only the three rules oxlint cannot run', async () => {
    const eslint = new ESLint({ cwd: root });
    // eslint types its own answer as `any`, so the rules are read off it the
    // way a value from a file is.
    const config: unknown = await eslint.calculateConfigForFile(
      path.join(root, 'src/renderer/components/ui/app-form.tsx')
    );
    const rules =
      isRecord(config) && isRecord(config['rules']) ? config['rules'] : {};
    const held = Object.entries(rules)
      .filter(([, setting]) => {
        const severity: unknown = isList(setting) ? setting[0] : setting;

        return severity !== 'off' && severity !== 0;
      })
      .map(([rule]) => rule)
      .toSorted();

    // Every other rule is oxlint's, see contributing/linting.md. A rule added
    // here that oxlint has fails this, so the second linter stays this short.
    expect(held).toEqual([
      'lingui/no-expression-in-message',
      'lingui/no-single-tag-to-translate',
      'lingui/no-single-variables-to-translate',
      'lingui/no-trans-inside-trans',
      'lingui/no-unlocalized-strings',
      'lingui/t-call-in-function',
      'no-restricted-syntax',
      'react/jsx-no-leaked-render',
    ]);
  });
});
