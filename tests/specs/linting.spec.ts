import { expect, test } from '@playwright/test';
import { ESLint } from 'eslint';
import { rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { isList, isRecord } from '../../src/shared/narrow.js';
import { lint } from '../helpers/checks.js';

const root = path.resolve(import.meta.dirname, '../..');

/**
 * What the lint rules answer for, checked without the app.
 *
 * The rule set is Core's, so a type cast, an unhandled promise and an unsafe
 * `any` fail here as they fail in Core, and the React, accessibility and
 * fast-refresh rules beside it read the renderer while no console statement
 * and no `eval` reaches either process. None of that is anything a window can
 * show, so each is driven with a probe file, the way the field registry's
 * promise is, see contributing/testing.md and contributing/linting.md.
 */

/**
 * What oxlint reports for one probe, which is written and taken away again.
 *
 * The probe goes where the rule under test reads, so an override of
 * `.oxlintrc.json` is read as the place it was written to.
 *
 * @param file The probe's path inside the project.
 * @param source What the probe holds.
 */
async function reportsOf(file: string, source: string): Promise<string> {
  const probe = path.join(root, file);
  await writeFile(probe, source);

  try {
    const { output } = await lint([probe]);

    return output;
  } finally {
    await rm(probe);
  }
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

  test('the React, hooks, accessibility and fast-refresh rules each read the renderer', async () => {
    const reports = await Promise.all([
      reportsOf(
        'src/renderer/lib/hooksProbe.tsx',
        [
          "import { useState } from 'react';",
          '',
          'export function Probe({ on }: { on: boolean }): null {',
          '  if (on) {',
          '    const [value] = useState(0);',
          '',
          '    return value === 0 ? null : null;',
          '  }',
          '',
          '  return null;',
          '}',
          '',
        ].join('\n')
      ),
      reportsOf(
        'src/renderer/lib/reactProbe.tsx',
        [
          'export function Probe({ rows }: { rows: string[] }): React.JSX.Element {',
          '  return (',
          '    <ul>',
          '      {rows.map((row) => (',
          '        <li>{row}</li>',
          '      ))}',
          '    </ul>',
          '  );',
          '}',
          '',
        ].join('\n')
      ),
      reportsOf(
        'src/renderer/lib/a11yProbe.tsx',
        [
          'export function Probe(): React.JSX.Element {',
          '  return <img src="probe.png" />;',
          '}',
          '',
        ].join('\n')
      ),
      reportsOf(
        'src/renderer/lib/refreshProbe.tsx',
        [
          'export const probeThing = { a: 1 };',
          '',
          'export function Probe(): null {',
          '  return null;',
          '}',
          '',
        ].join('\n')
      ),
    ]);

    // One per family the renderer's override and the plugins it names bring:
    // a hook called conditionally, a list drawn without keys, an image with no
    // alternative text, and a module that exports something else beside its
    // component.
    expect(reports[0]).toContain('rules-of-hooks');
    expect(reports[1]).toContain('jsx-key');
    expect(reports[2]).toContain('alt-text');
    expect(reports[3]).toContain('only-export-components');
  });

  test('no console statement reaches either process and no eval the main one', async () => {
    const consoleStatement = [
      'export function probe(value: number): void {',
      '  console.log(value);',
      '}',
      '',
    ].join('\n');
    const [renderer, main, evalCall] = await Promise.all([
      reportsOf('src/renderer/lib/consoleProbe.ts', consoleStatement),
      reportsOf('src/main/consoleProbe.ts', consoleStatement),
      reportsOf(
        'src/main/evalProbe.ts',
        [
          'export function probe(source: string): unknown {',
          '  return eval(source);',
          '}',
          '',
        ].join('\n')
      ),
    ]);

    // Every record goes to Core's logger over IPC instead, see
    // contributing/error-handling.md, and the main process never reads a
    // string as code.
    expect(renderer).toContain('no-console');
    expect(main).toContain('no-console');
    expect(evalCall).toContain('no-eval');
  });

  test("an async handler in a JSX attribute and the router's thrown redirect are let through", async () => {
    const [handler, elsewhere, sendsOn, throwsSomethingElse] =
      await Promise.all([
        reportsOf(
          'src/renderer/lib/handlerProbe.tsx',
          [
            'export function Probe(): React.JSX.Element {',
            '  return (',
            '    <button',
            '      type="button"',
            '      onClick={async () => {',
            '        await Promise.resolve();',
            '      }}',
            '    >',
            '      Probe',
            '    </button>',
            '  );',
            '}',
            '',
          ].join('\n')
        ),
        reportsOf(
          'src/renderer/lib/voidProbe.ts',
          [
            'export function probe(run: (go: () => void) => void): void {',
            '  run(async () => {',
            '    await Promise.resolve();',
            '  });',
            '}',
            '',
          ].join('\n')
        ),
        reportsOf(
          'src/renderer/lib/redirectProbe.ts',
          [
            "import { redirect } from '@tanstack/react-router';",
            '',
            'export function probe(): never {',
            "  throw redirect({ to: '/projects' });",
            '}',
            '',
          ].join('\n')
        ),
        reportsOf(
          'src/renderer/lib/throwProbe.ts',
          [
            'export function probe(): never {',
            "  throw 'not an error';",
            '}',
            '',
          ].join('\n')
        ),
      ]);

    // The attribute is how a mutation is started from a control, and a route
    // sends a person on by throwing the router's own `Redirect`. Both are a
    // rule option rather than a disable, so each rule still reads every other
    // place, which the second probe of each pair is.
    expect(handler).not.toContain('no-misused-promises');
    expect(elsewhere).toContain('no-misused-promises');
    expect(sendsOn).not.toContain('only-throw-error');
    expect(throwsSomethingElse).toContain('only-throw-error');
  });

  test('eslint runs only the rules oxlint cannot run', async () => {
    const eslint = new ESLint({ cwd: root });

    /** Which rules eslint holds for one file, by what it answers for it. */
    const heldFor = async (file: string): Promise<string[]> => {
      // eslint types its own answer as `any`, so the rules are read off it the
      // way a value from a file is.
      const config: unknown = await eslint.calculateConfigForFile(
        path.join(root, file)
      );
      const rules =
        isRecord(config) && isRecord(config['rules']) ? config['rules'] : {};

      return Object.entries(rules)
        .filter(([, setting]) => {
          const severity: unknown = isList(setting) ? setting[0] : setting;

          return severity !== 'off' && severity !== 0;
        })
        .map(([rule]) => rule)
        .toSorted();
    };

    // The renderer reads every block, the catalog guard and the leaked render
    // among them. Every other place reads the enum ban alone, so a rule added
    // to a block of its own is caught here too.
    const rendererRules = [
      'lingui/no-expression-in-message',
      'lingui/no-single-tag-to-translate',
      'lingui/no-single-variables-to-translate',
      'lingui/no-trans-inside-trans',
      'lingui/no-unlocalized-strings',
      'lingui/t-call-in-function',
      'no-restricted-syntax',
      'react/jsx-no-leaked-render',
    ];

    // Every other rule is oxlint's, see contributing/linting.md. A rule added
    // to any of these blocks that oxlint has fails this, so the second linter
    // stays this short.
    for (const [file, expected] of [
      ['src/renderer/components/ui/app-form.tsx', rendererRules],
      ['src/renderer/components/fields/slug/control.tsx', rendererRules],
      ['src/renderer/hooks/useAppForm.ts', rendererRules],
      ['src/main/index.ts', ['no-restricted-syntax']],
      ['src/preload/index.ts', ['no-restricted-syntax']],
      ['src/shared/locale.ts', ['no-restricted-syntax']],
      ['tests/helpers/ipc.ts', ['no-restricted-syntax']],
    ] as const) {
      expect(await heldFor(file), file).toEqual(expected);
    }
  });
});
