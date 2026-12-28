import { expect } from '@playwright/test';

import { uuid } from '@elek-io/core';

import { test } from '../fixtures/electronApp.js';
import {
  createCollectionViaIpc,
  navigateToCollection,
  referenceFieldDefinition,
  textFieldDefinition,
} from '../helpers/collection.js';
import {
  createEntryViaIpc,
  deleteEntryViaIpc,
  referenceValue,
  stringValue,
} from '../helpers/entry.js';
import { expectRejects, maskViaIpc } from '../helpers/ipc.js';
import { navigate } from '../helpers/navigation.js';
import { createProjectViaIpc } from '../helpers/project.js';
import { reportMailViaIpc } from '../helpers/report.js';
import { setUserViaIpc } from '../helpers/user.js';

/**
 * These guards are observed as a bare IPC throw / no-throw, which the doctrine
 * sanctions for a guard with no UI path of its own (see testing.md). Each
 * `ViaIpc` helper awaits its `window.ipc` call inside `page.evaluate`, so a
 * rejected call rejects the helper's promise (observed with `expectRejects`)
 * without surfacing on the renderer console. Core owns the error's type, cause
 * and on-disk result, so only throw / no-throw is asserted here. What an editor
 * sees of the one guard a screen does reach, the Entry delete, is driven in
 * `entries.spec.ts`.
 */
test.describe('IPC guards', () => {
  test('entry delete is blocked while another entry references it, then succeeds', async ({
    mainWindow,
  }) => {
    // The Entry's More menu reaches this guard too, and what it says about it
    // is driven in `entries.spec.ts`. Here it is the guard itself: that Core
    // refuses the delete at all, and resolves once the referrer is gone.
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [textFieldDefinition(), referenceFieldDefinition()],
    });
    // E1 holds no reference; E2 references E1 (E2 -> E1). An optional reference
    // field still needs its value wrapper present at create time, so E1 carries
    // an empty referenceValue().
    const e1 = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: { title: stringValue({ en: 'E1' }), related: referenceValue() },
    });
    const e2 = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({ en: 'E2' }),
        related: referenceValue(e1.id, collection.id),
      },
    });

    // Deleting E1 is blocked while E2 still references it.
    await expectRejects(
      deleteEntryViaIpc(mainWindow, {
        projectId: project.id,
        collectionId: collection.id,
        id: e1.id,
      })
    );

    // Removing the referrer, then E1, both resolve (no throw).
    await deleteEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      id: e2.id,
    });
    await deleteEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      id: e1.id,
    });
  });

  test('entry create rejects a reference to a non-existent target', async ({
    mainWindow,
  }) => {
    // P1-10: the entry form's reference picker only offers existing targets, so
    // a broken reference id cannot be submitted through the UI. Observed as a
    // bare IPC throw.
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [textFieldDefinition(), referenceFieldDefinition()],
    });

    await expectRejects(
      createEntryViaIpc(mainWindow, {
        projectId: project.id,
        collectionId: collection.id,
        values: {
          title: stringValue({ en: 'Broken' }),
          related: referenceValue(uuid(), collection.id),
        },
      })
    );

    // Nothing was created: the Entry table shows its empty state.
    await navigateToCollection(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
    });
    await expect(mainWindow.getByText('No results.')).toBeVisible();
  });

  test('masking takes a text and refuses everything else', async ({
    mainWindow,
  }) => {
    // The channel that masks what the error screen shows takes one string,
    // checked with zod in the main process, so the renderer hands Core nothing
    // it would have to walk. No UI path can send anything else, so the guard
    // is observed here rather than through a screen.
    const masked = await maskViaIpc(mainWindow, 'nothing to mask here');
    expect(masked).toEqual({ accepted: true, text: 'nothing to mask here' });

    // The neighbors of a text are in here on purpose: an empty one, which is
    // still a text, and each shape that wraps one.
    expect(await maskViaIpc(mainWindow, '')).toEqual({
      accepted: true,
      text: '',
    });

    for (const refused of [
      42,
      0,
      true,
      null,
      undefined,
      ['a text'],
      { text: 'a text' },
    ]) {
      const answer = await maskViaIpc(mainWindow, refused);
      const what = `${String(JSON.stringify(refused))} must be refused`;

      expect(answer.accepted, what).toBe(false);
      // Refused by the parse, which is the only thing between the renderer and
      // Core here. A channel that stopped parsing would still reject some of
      // these, by Core tripping over them further in.
      expect(answer.text, what).toContain('Refused to mask something');
    }
  });

  test('a report the schema refuses is named by its problems', async ({
    mainWindow,
  }) => {
    // The two channels that compose a mail take one report each, checked with
    // zod in the main process. What they refuse one with has to say what was
    // wrong with it, for the record written beside the rejection, and a value
    // that cannot be written out as JSON must not cost that record: the
    // renderer carries a BigInt and a value that points at itself over IPC.
    await setUserViaIpc(mainWindow);

    const both = await reportMailViaIpc(
      mainWindow,
      'openMail',
      'two problems at once'
    );
    expect(both.accepted).toBe(false);
    expect(both.text).toContain(
      'Refused to open a mail for something that is no report'
    );
    // Every problem, each at the path it sits at, rather than the value that
    // arrived.
    expect(both.text).toContain('hasLogFile:');
    expect(both.text).toContain('error.type:');
    expect(both.text).toContain('error.message:');

    for (const shape of [
      'a BigInt',
      'a value that points at itself',
    ] as const) {
      const answer = await reportMailViaIpc(mainWindow, 'openMail', shape);
      const what = `${shape} must be refused with its problem`;

      expect(answer.accepted, what).toBe(false);
      expect(answer.text, what).toContain(
        'Refused to open a mail for something that is no report'
      );
      expect(answer.text, what).toContain('hasLogFile');
      // Writing the value out is what threw before the problems were named.
      expect(answer.text, what).not.toContain('serialize a BigInt');
      expect(answer.text, what).not.toContain('circular structure');
    }

    // The channel the dialog reads the same mail through parses the same
    // report, and says so in a refusal of its own.
    const read = await reportMailViaIpc(
      mainWindow,
      'getMail',
      'two problems at once'
    );
    expect(read.accepted).toBe(false);
    expect(read.text).toContain(
      'Refused to read the mail of something that is no report'
    );
    expect(read.text).toContain('hasLogFile:');
    expect(read.text).toContain('error.type:');
    expect(read.text).toContain('error.message:');
  });

  test('the renderer cannot reach a Core call no screen makes', async ({
    electronApp,
  }) => {
    // Each of these channels was registered once and called by nothing, so the
    // renderer could reach a Core call no screen makes. Electron refuses a
    // second handler for a channel that has one, which is what tells the two
    // apart: registering one from here goes through only where the app
    // registered none.
    const gone = [
      'core:projects:count',
      'core:components:readBySlug',
      'core:components:history',
      'core:components:resolveComponentId',
      'core:logger:debug',
    ];
    // One channel beside them that is registered, so a probe that could never
    // find a handler at all would fail here.
    const registered = 'core:projects:list';

    const answers = await electronApp.evaluate(
      ({ ipcMain }, channels) =>
        channels.map((channel) => {
          try {
            ipcMain.handle(channel, () => undefined);
            ipcMain.removeHandler(channel);
            return { channel, hasAHandler: false };
          } catch {
            return { channel, hasAHandler: true };
          }
        }),
      [...gone, registered]
    );

    expect(answers).toEqual([
      ...gone.map((channel) => ({ channel, hasAHandler: false })),
      { channel: registered, hasAHandler: true },
    ]);
  });

  test('project create is rejected when no user is set', async ({
    mainWindow,
  }) => {
    // P2-03 (IPC-level): with no User, Core rejects the write. The UI-driven
    // form-submit version stays deferred to the error-UX track (it would reach
    // the root error boundary); this observes the guard over IPC instead.
    await expectRejects(createProjectViaIpc(mainWindow));

    // Nothing was created: once a User exists, the Projects page shows the
    // Welcome screen it has while there is no Project.
    await setUserViaIpc(mainWindow);
    await navigate(mainWindow, '#/projects');
    await expect(
      mainWindow.getByText('Create your first Project')
    ).toBeVisible();
  });
});
