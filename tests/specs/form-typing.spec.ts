import { expect, test } from '@playwright/test';
import { readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { typeCheck } from '../helpers/checks.js';

const root = path.resolve(import.meta.dirname, '../..');

/**
 * What the typing of a Collection's and a Component's settings answers for,
 * checked without the app.
 *
 * Their promise is a compile error, which no window can show: a name a form
 * does not hold is refused where it is written, so a control can never be
 * bound to a path nobody saves. Each probe is the real form body copied beside
 * itself, with a misspelling planted in each name it is driven over, the way
 * the registry's probe is driven, see contributing/testing.md and
 * contributing/renderer/forms.md#form-typing.
 */

/**
 * The form body at this path, written beside itself with each of these names
 * misspelled.
 *
 * A copy of the file the app ships rather than a form written out here, so
 * what the check refuses is the real body with those names changed. Each name
 * it replaces is asserted first, so a renamed field leaves the probe failing
 * rather than passing for the wrong reason. They go into one copy, so each of
 * them is pinned by one run of the check rather than by a run of its own.
 */
async function probeOf({
  file,
  probeName,
  names,
}: {
  /** The form body to copy, from the root of the repository. */
  file: string;
  /** What the copy is called, beside it. */
  probeName: string;
  /** Each name as the body writes it, with the misspelling the copy binds. */
  names: { name: string; misspelled: string }[];
}): Promise<string> {
  let body = await readFile(path.join(root, file), 'utf8');

  for (const { name, misspelled } of names) {
    expect(body).toContain(name);
    body = body.replace(name, misspelled);
  }
  const probe = path.join(root, path.dirname(file), probeName);
  await writeFile(probe, body);

  return probe;
}

test.describe('A form of settings', () => {
  test("a misspelled name in a Collection's settings fails the type check", async () => {
    // A whole type check runs in here, which takes seconds rather than
    // milliseconds and has gone past a test's own budget on the slowest runner.
    test.slow();
    const probe = await probeOf({
      file: 'src/renderer/components/forms/collection-form.tsx',
      probeName: 'collectionFormProbe.tsx',
      names: [
        { name: 'name="icon"', misspelled: 'name="icnon"' },
        // A name per language, which the body writes as a template literal, so
        // what the check reads is the shape of the path rather than one string.
        {
          name: 'name={`name.plural.${language}`}',
          misspelled: 'name={`name.plurall.${language}`}',
        },
        // The same name read for the sentence above the list of fields, which
        // is a path the body hands to another body rather than binds itself.
        {
          name: 'ownerNamePath={`name.plural.${language}`}',
          misspelled: 'ownerNamePath={`name.pluaral.${language}`}',
        },
      ],
    });

    try {
      const failed = await typeCheck();
      expect(failed.code).not.toBe(0);
      // Only the probe is asserted on, because `pnpm check` is what proves the
      // project itself is green, and the message names the spelling the form
      // holds, so a misspelling says what it should have been.
      expect(failed.output).toContain('collectionFormProbe.tsx');
      expect(failed.output).toContain('\'"icnon"\' is not assignable');
      expect(failed.output).toContain('Did you mean \'"icon"\'?');
      expect(failed.output).toContain('name.plurall.');
      expect(failed.output).toContain('name.pluaral.');
    } finally {
      await rm(probe);
    }
  });

  test("a misspelled name in a Component's settings fails the type check", async () => {
    // A whole type check runs in here, which takes seconds rather than
    // milliseconds and has gone past a test's own budget on the slowest runner.
    test.slow();
    const probe = await probeOf({
      file: 'src/renderer/components/forms/component-form.tsx',
      probeName: 'componentFormProbe.tsx',
      names: [
        { name: 'name="slug"', misspelled: 'name="slugg"' },
        {
          name: 'name={`name.${language}`}',
          misspelled: 'name={`nmae.${language}`}',
        },
        {
          name: 'ownerNamePath={`name.${language}`}',
          misspelled: 'ownerNamePath={`naem.${language}`}',
        },
      ],
    });

    try {
      const failed = await typeCheck();
      expect(failed.code).not.toBe(0);
      expect(failed.output).toContain('componentFormProbe.tsx');
      expect(failed.output).toContain('\'"slugg"\' is not assignable');
      expect(failed.output).toContain('Did you mean \'"slug"\'?');
      expect(failed.output).toContain('nmae.');
      expect(failed.output).toContain('naem.');
    } finally {
      await rm(probe);
    }
  });

  test("a misspelled key in a field's settings fails the type check", async () => {
    // A whole type check runs in here, which takes seconds rather than
    // milliseconds and has gone past a test's own budget on the slowest runner.
    test.slow();
    const probe = await probeOf({
      file: 'src/renderer/components/forms/field-definition-editor.tsx',
      probeName: 'fieldDefinitionEditorProbe.tsx',
      names: [{ name: "path('inputWidth')", misspelled: "path('inputWdith')" }],
    });

    try {
      const failed = await typeCheck();
      expect(failed.code).not.toBe(0);
      expect(failed.output).toContain('fieldDefinitionEditorProbe.tsx');
      expect(failed.output).toContain('\'"inputWdith"\' is not assignable');
      // Named, so what refuses the key is the type of a field definition's own
      // keys rather than a path type that would take any string.
      expect(failed.output).toContain('DefinitionKey<');
    } finally {
      await rm(probe);
    }
  });
});
