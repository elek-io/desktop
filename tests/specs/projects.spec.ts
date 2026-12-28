import {
  expect,
  type Locator,
  type Page,
  type TestInfo,
} from '@playwright/test';
import { join } from 'node:path';

import { colors } from '@elek-io/branding';
import { type Project } from '@elek-io/core';

import { test, testDataDirs } from '../fixtures/electronApp.js';
import {
  createCollectionViaIpc,
  referenceFieldDefinition,
  textFieldDefinition,
} from '../helpers/collection.js';
import { parseColor, toBytes } from '../helpers/color.js';
import { confirmDialog, dismissDialog } from '../helpers/dialog.js';
import {
  createEntryViaIpc,
  referenceValue,
  stringValue,
} from '../helpers/entry.js';
import { errorScreenTitle } from '../helpers/error.js';
import {
  recordedCoreCalls,
  stubCoreHang,
  stubCoreRecord,
  stubCoreReject,
  stubCoreRejectWithType,
  stubCoreRejectWithTypeWhere,
} from '../helpers/ipc.js';
import { recordLogsViaIpc, recordedLogs } from '../helpers/log.js';
import {
  goBack,
  READ_GIVES_UP,
  navigate,
  projectSidebar,
  reloadWindow,
  verifyCurrentRouteHash,
} from '../helpers/navigation.js';
import {
  breakProjectFile,
  createProject,
  createProjectViaIpc,
  deleteFileInProject,
  deleteProjectViaIpc,
  downloadProject,
  fillProjectForm,
  listProjectsViaIpc,
  navigateToProjectCreate,
  navigateToProjectDashboard,
  navigateToProjectSettings,
  navigateToSync,
  openDownloadDialog,
  openProjectCardMenu,
  projectCardOf,
  projectPathOf,
  readProjectFile,
  saveProjectWithCoreVersion,
  setRemoteOriginUrlViaIpc,
  UPGRADE_RUNS,
} from '../helpers/project.js';
import { createReleaseViaIpc } from '../helpers/release.js';
import {
  refusePushOnRemote,
  renameBranchesOnRemote,
  setupRemote,
} from '../helpers/remote.js';
import { setTheme } from '../helpers/theme.js';
import { sendUpdateState } from '../helpers/update.js';
import { setUserViaIpc } from '../helpers/user.js';
import { MINIMUM_WINDOW_SIZE, resizeWindow } from '../helpers/window.js';

/** What keeps a form from saving, as it stands below Save. */
function blockedReason(scope: Page | Locator): Locator {
  return scope.locator('[data-slot="form-blocked-reason"]');
}

/** The state lines of one Project's card, in the words they say. */
async function stateLinesOf(page: Page, name: string): Promise<string[]> {
  return projectCardOf(page, name)
    .locator('[data-slot="project-state-line"]')
    .allInnerTexts();
}

/**
 * Assert the state lines of one Project's card.
 *
 * Polled, because `allInnerTexts` is one read of the DOM and every line arrives
 * with the read that fills it: the cards are not there at all until
 * `projects.list` has answered, which on a slow machine is after the page head
 * and the section are.
 */
async function expectStateLines(
  page: Page,
  name: string,
  lines: string[]
): Promise<void> {
  await expect
    .poll(async () => stateLinesOf(page, name), {
      message: `the state lines of ${name}`,
      // Room for the list, the check and the Releases to answer, each of which
      // is a Core call on a cold Git repository.
      timeout: 15000,
    })
    .toEqual(lines);
}

/** The color a line's words are drawn in, as bytes a token compares to. */
async function textColorOf(line: Locator): Promise<[number, number, number]> {
  return toBytes(
    parseColor(await line.evaluate((node) => getComputedStyle(node).color))
  );
}

/**
 * ci's warning color, which is what marks something that cannot be brought
 * back.
 *
 * Read from the brand package rather than copied here, so the assertion
 * follows the token. Light mode, which the callers set.
 */
function warningColor(): [number, number, number] {
  return toBytes(parseColor(colors.light['warning'].oklch));
}

/**
 * The color of the marker a state line leads with.
 *
 * The marker says nothing on its own, so it carries `aria-hidden` and is read
 * from the DOM rather than through a role.
 */
async function markerColorOf(line: Locator): Promise<string> {
  return line
    .locator('span[aria-hidden="true"]')
    .evaluate((marker) => getComputedStyle(marker).backgroundColor);
}

test.describe('Projects', () => {
  test('creates a project through the form and shows it in the list', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);

    const name = 'My first Project';
    await createProject(mainWindow, {
      name,
      description: 'Created through the create form',
    });

    // Reaching the dashboard (asserted inside createProject) means Core
    // accepted the create without throwing. Core owns and separately tests
    // file and commit correctness, so this spec verifies only the desktop
    // app's part: the create reached Core, and the UI reflects the result.

    // Back on the Projects list, the new Project is shown
    await mainWindow
      .getByRole('link', { name: 'Projects', exact: true })
      .click();
    await expect(mainWindow).toHaveURL(/#\/projects$/);
    // Scoped to the page, since the toast that confirmed the create names the
    // Project too and would make a bare text locator ambiguous.
    await expect(mainWindow.getByRole('main').getByText(name)).toBeVisible();
  });

  test('lists what is on this computer as a ruled grid, with its count', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    for (const name of ['Used cars', 'Service app']) {
      await createProjectViaIpc(mainWindow, {
        name,
        description: `The content of ${name}`,
        settings: { language: { default: 'en', supported: ['en', 'de'] } },
      });
    }
    await navigate(mainWindow, '#/projects');

    // The page head: the title, the filter, then the two ways in, the outline
    // one before the primary one.
    await expect(
      mainWindow.getByRole('heading', { name: 'Projects', level: 1 })
    ).toBeVisible();
    await expect(mainWindow.getByLabel('Filter Projects')).toBeVisible();
    await expect(
      mainWindow.getByRole('button', {
        name: 'Download from another Git host',
      })
    ).toBeVisible();
    await expect(
      mainWindow.getByRole('button', { name: 'Create Project' })
    ).toBeVisible();

    // The one section, named and counted, with the cards in a ruled grid of
    // three columns that spans the pane.
    await expect(
      mainWindow.getByRole('heading', { name: 'On this computer', level: 2 })
    ).toBeVisible();
    // The count is of the cards, so it is read once they are there. Everything
    // above is true of the page while the Projects are still being read, which
    // is what used to make this a one-shot read of a '0' on a slow machine.
    await expect(projectCardOf(mainWindow, 'Used cars')).toBeVisible();
    await expect(projectCardOf(mainWindow, 'Service app')).toBeVisible();
    const grid = await mainWindow.evaluate(() => {
      const head = Array.from(document.querySelectorAll('h2')).find(
        (candidate) => candidate.textContent === 'On this computer'
      );
      const section = head?.parentElement?.nextElementSibling;
      const pane = document.querySelector('[data-slot="pane"]');

      if (section === null || section === undefined || pane === null) {
        throw new Error('The Projects page draws no grid under its section');
      }
      const style = getComputedStyle(section);

      return {
        count: head?.nextElementSibling?.textContent ?? '',
        columns: style.gridTemplateColumns.split(' ').length,
        ruled: style.borderTopWidth,
        spansThePane:
          Math.round(section.getBoundingClientRect().width) ===
          Math.round(pane.getBoundingClientRect().width),
      };
    });
    expect(grid).toEqual({
      count: '2',
      columns: 3,
      ruled: '1px',
      spansThePane: true,
    });

    // Each card carries the Project's name, its description and its languages
    // by their codes, and opens the Project.
    const card = projectCardOf(mainWindow, 'Used cars');
    await expect(card.getByRole('link')).toHaveAttribute(
      'href',
      /\/projects\/[^/]+\/dashboard/
    );
    await expect(card.getByText('The content of Used cars')).toBeVisible();
    await expect(card.getByText('EN', { exact: true })).toBeVisible();
    await expect(card.getByText('DE', { exact: true })).toBeVisible();

    // Nothing offers elek.io Cloud, which the alpha does not have.
    await expect(mainWindow.getByText(/elek\.io Cloud/)).toBeHidden();
  });

  test('says on each card where it syncs, and names every logo it draws', async ({
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const local = await createProjectViaIpc(mainWindow, {
      name: 'Only here',
    });
    const synced = await createProjectViaIpc(mainWindow, {
      name: 'On a host',
    });
    const remote = setupRemote(testInfo, {
      mirror: join(testDataDirs(testInfo).dataDir, 'projects', synced.id),
    });
    await setRemoteOriginUrlViaIpc(mainWindow, {
      id: synced.id,
      url: remote.url,
    });
    await navigate(mainWindow, '#/projects');

    // A Project with no Git repository says so and has no state line, since
    // Core counts what is not synced against a remote only. It still says
    // whether it has a Release.
    await expectStateLines(mainWindow, 'Only here', [
      'This computer only',
      'No Release yet',
    ]);
    expect(local.remoteOriginUrl).toBeNull();

    // One that does names its host and what the check found. The address is a
    // plain path here, which has no hostname, so the name is the words for a
    // host Desktop cannot name rather than the address itself.
    await expect(
      projectCardOf(mainWindow, 'On a host').getByText('Another Git host')
    ).toBeVisible();
    await expect(
      projectCardOf(mainWindow, 'On a host').getByText('Everything synced')
    ).toBeVisible();
  });

  test('names the host from every shape an address comes in, and nothing else of it', async ({
    electronApp,
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);

    // Every shape a Project's origin reaches Desktop in. Only the hostname is
    // read, so neither a token nor a home folder in an address can be shown,
    // and a host Simple Icons has no logo for reads as its hostname.
    const addresses: { name: string; url: string; reads: string }[] = [
      {
        name: 'Https',
        url: 'https://github.com/example/https.git',
        reads: 'GitHub',
      },
      {
        name: 'Ssh',
        url: 'git@github.com:example/ssh.git',
        reads: 'GitHub',
      },
      {
        name: 'Ssh scheme',
        url: 'ssh://git@codeberg.org/example/ssh-scheme.git',
        reads: 'Codeberg',
      },
      {
        name: 'Upper case',
        url: 'https://GitLab.com/example/upper.git',
        reads: 'GitLab',
      },
      {
        name: 'With www',
        url: 'https://www.bitbucket.org/example/www.git',
        reads: 'Bitbucket',
      },
      {
        name: 'With a token',
        url: 'https://someone:ghp_notarealtoken@github.com/example/token.git',
        reads: 'GitHub',
      },
      {
        name: 'Self hosted',
        url: 'https://git.example.com/example/self-hosted.git',
        reads: 'git.example.com',
      },
      {
        name: 'A path',
        url: '/home/someone/repositories/a-path.git',
        reads: 'Another Git host',
      },
    ];

    for (const address of addresses) {
      const project = await createProjectViaIpc(mainWindow, {
        name: address.name,
      });
      await setRemoteOriginUrlViaIpc(mainWindow, {
        id: project.id,
        url: address.url,
      });
    }

    // The check never runs, so nothing here reaches a network and each card
    // draws what its address alone says.
    await stubCoreHang(electronApp, 'core:projects:getChanges');
    await navigate(mainWindow, '#/projects');

    for (const address of addresses) {
      await expect(
        projectCardOf(mainWindow, address.name).getByText(address.reads, {
          exact: true,
        }),
        `${address.name} reads ${address.reads}`
      ).toBeVisible();
    }

    // Nothing of an address itself is on the page: not a token, not a path and
    // not a repository's name.
    const shown = await mainWindow.getByRole('main').innerText();
    for (const part of [
      'ghp_notarealtoken',
      'someone',
      '/home/',
      'https://',
      '.git',
    ]) {
      expect(shown, `${part} is not shown`).not.toContain(part);
    }
  });

  test('fills each card on its own, so one Git repository holds up no other', async ({
    electronApp,
    mainWindow,
  }, testInfo) => {
    await recordLogsViaIpc(electronApp);
    await setUserViaIpc(mainWindow);
    const reachable = await createProjectViaIpc(mainWindow, {
      name: 'Reachable',
    });
    const unreachable = await createProjectViaIpc(mainWindow, {
      name: 'Unreachable',
    });
    const remote = setupRemote(testInfo, {
      mirror: join(testDataDirs(testInfo).dataDir, 'projects', reachable.id),
    });
    await setRemoteOriginUrlViaIpc(mainWindow, {
      id: reachable.id,
      url: remote.url,
    });
    // A path no repository is at, which is a Git repository nothing can reach.
    await setRemoteOriginUrlViaIpc(mainWindow, {
      id: unreachable.id,
      url: join(testInfo.outputPath('nowhere'), 'gone.git'),
    });
    await navigate(mainWindow, '#/projects');

    // The one that answers says so, and the one that does not says that in its
    // own line, in the warning color. Neither holds up the other, and nothing
    // reaches the error screen.
    await expect(
      projectCardOf(mainWindow, 'Reachable').getByText('Everything synced')
    ).toBeVisible();
    await expect(
      projectCardOf(mainWindow, 'Unreachable').getByText(
        "Can't reach the Git repository"
      )
    ).toBeVisible();
    await expect(errorScreenTitle(mainWindow)).toBeHidden();
    await expect(
      mainWindow.getByText("Desktop can't read your Projects.")
    ).toBeHidden();

    // The failure is in the log file with its type and its stack, the way a
    // pane's boundary writes one, so a repository that stopped answering is
    // never only on screen.
    const logged = (await recordedLogs(electronApp)).filter((record) =>
      record.message.startsWith('Project card check error:')
    );
    expect(logged.length).toBeGreaterThan(0);
    expect(logged[0]?.level).toBe('error');
    expect(logged[0]?.meta['error.type']).toBeDefined();
  });

  test("fills each card on its own when one Project's Releases cannot be read", async ({
    electronApp,
    mainWindow,
  }) => {
    await recordLogsViaIpc(electronApp);
    await setUserViaIpc(mainWindow);
    const readable = await createProjectViaIpc(mainWindow, {
      name: 'Readable',
    });
    const unreadable = await createProjectViaIpc(mainWindow, {
      name: 'Unreadable',
    });

    // One Project whose Releases Core refuses, every other call untouched. The
    // page reads them once per card, so this is the read that would take the
    // whole page with it.
    await stubCoreRejectWithTypeWhere(
      electronApp,
      'core:releases:list',
      'PreconditionFailed',
      { projectId: unreadable.id }
    );
    await navigate(mainWindow, '#/projects');

    // Every card is still on the page, and the one whose read failed says so
    // where its Release would stand rather than claiming it has none. It takes
    // the retries of its own query to get there, which is why it waits.
    await expect(projectCardOf(mainWindow, 'Readable')).toBeVisible();
    await expect(
      projectCardOf(mainWindow, 'Readable').getByText('No Release yet')
    ).toBeVisible();
    await expect(
      projectCardOf(mainWindow, 'Unreadable').getByText(
        "Can't read the Releases"
      )
    ).toBeVisible({ timeout: 20000 });
    await expect(errorScreenTitle(mainWindow)).toBeHidden();
    await expect(
      mainWindow.getByText("Desktop can't read your Projects.")
    ).toBeHidden();
    expect(readable.id).not.toBe(unreadable.id);

    // The failure is in the log file with its type, the way a pane's boundary
    // writes one, so a read the card answered itself is never only on screen.
    const logged = (await recordedLogs(electronApp)).filter((record) =>
      record.message.startsWith('Project card Releases error:')
    );
    expect(logged.length).toBeGreaterThan(0);
    expect(logged[0]?.level).toBe('error');
    expect(logged[0]?.meta['error.type']).toBe('PreconditionFailed');
  });

  test('names the Release a Project is at, with the gray marker a list gives it', async ({
    mainWindow,
  }) => {
    await setTheme(mainWindow, 'light');
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow, {
      name: 'Used cars',
    });
    // One Collection added since the Project was created, which is what Core
    // works the version out from.
    await createCollectionViaIpc(mainWindow, { projectId: project.id });
    const release = await createReleaseViaIpc(mainWindow, {
      projectId: project.id,
    });
    expect(release.version).toBe('0.1.0');

    await navigate(mainWindow, '#/projects');
    const line = projectCardOf(mainWindow, 'Used cars').locator(
      '[data-slot="project-state-line"]',
      { hasText: 'Release 0.1.0' }
    );
    // The version Core wrote and the day it went out.
    await expect(line).toHaveText(/^Release 0\.1\.0.*\d{4}$/);

    const onTheCard = await markerColorOf(line);
    // Gray on the card, because a list has one highlight at most.
    expect(toBytes(parseColor(onTheCard))).toEqual(
      toBytes(parseColor(colors.light['muted-foreground'].oklch))
    );

    // The open Project's own card marks the same Release in the brand color,
    // which is that one highlight.
    await navigateToProjectDashboard(mainWindow, project.id);
    const sidebarLine = projectSidebar(mainWindow).locator(
      '[data-slot="project-state-line"]',
      { hasText: 'Release 0.1.0' }
    );
    await expect(sidebarLine).toBeVisible();
    expect(toBytes(parseColor(await markerColorOf(sidebarLine)))).toEqual(
      toBytes(parseColor(colors.light['brand'].oklch))
    );
  });

  test('keeps a card inside its cell however many languages a Project has', async ({
    electronApp,
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    // Every language Core supports that the probe needs, which is more than ci
    // ever draws on a card: the codes have to give way to the name and the
    // description rather than push them out of the card.
    await createProjectViaIpc(mainWindow, {
      name: 'Every language',
      description: 'A Project in a dozen languages',
      settings: {
        language: {
          default: 'en',
          supported: [
            'en',
            'de',
            'fr',
            'es',
            'it',
            'nl',
            'pt',
            'pl',
            'cs',
            'da',
            'sv',
            'fi',
          ],
        },
      },
    });
    await createProjectViaIpc(mainWindow, {
      name: 'One language',
      description: 'A Project in one language',
      settings: { language: { default: 'en', supported: ['en'] } },
    });
    // The check never runs, so the card is measured without waiting on a
    // network.
    await stubCoreHang(electronApp, 'core:projects:getChanges');
    await navigate(mainWindow, '#/projects');
    await expect(projectCardOf(mainWindow, 'Every language')).toBeVisible();
    await resizeWindow(electronApp, mainWindow, MINIMUM_WINDOW_SIZE);

    const measured = await mainWindow.evaluate(() => {
      const cards = Array.from(
        document.querySelectorAll('[data-slot="project-card"]')
      );

      return cards.map((card) => {
        const name = card.querySelector('.text-label');
        const codes = card.querySelector('ul');

        return {
          name: name?.textContent ?? '',
          // What the cell holds against what it shows, which says whether
          // anything is cut off, and how wide the name and the codes ended up.
          overflow: card.scrollWidth - card.clientWidth,
          nameWidth: Math.round(name?.getBoundingClientRect().width ?? 0),
          codesWidth: Math.round(codes?.getBoundingClientRect().width ?? 0),
          codesRight: Math.round(codes?.getBoundingClientRect().right ?? 0),
          cardRight: Math.round(card.getBoundingClientRect().right),
        };
      });
    });

    for (const card of measured) {
      // Nothing of the card is cut off, the codes end inside it, and the name
      // keeps a width to be read in.
      expect(card.overflow, `${card.name} overflows`).toBe(0);
      expect(
        card.codesRight,
        `${card.name} keeps its codes inside`
      ).toBeLessThanOrEqual(card.cardRight);
      expect(card.nameWidth, `${card.name} keeps its name`).toBeGreaterThan(40);
    }
  });

  test('shows the page at once while the checks are still running', async ({
    electronApp,
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    await createProjectViaIpc(mainWindow, { name: 'Used cars' });
    await setRemoteOriginUrlViaIpc(mainWindow, {
      id: (await createProjectViaIpc(mainWindow, { name: 'Service app' })).id,
      url: 'https://example.invalid/service-app.git',
    });

    // A Project on a host Simple Icons has a logo for. Its address is never
    // reached here, because the check is held below, so the card draws what
    // the address alone says.
    await setRemoteOriginUrlViaIpc(mainWindow, {
      id: (await createProjectViaIpc(mainWindow, { name: 'Used bikes' })).id,
      url: 'https://github.com/example/used-bikes.git',
    });

    // A check that never answers, which is a Git repository taking its time.
    await stubCoreHang(electronApp, 'core:projects:getChanges');
    await navigate(mainWindow, '#/projects');

    // The page is there with every card on it, each saying where it syncs,
    // while the line the check fills is still a placeholder.
    await expect(
      mainWindow.getByRole('heading', { name: 'Projects', level: 1 })
    ).toBeVisible();
    await expect(projectCardOf(mainWindow, 'Used cars')).toBeVisible();
    const waiting = projectCardOf(mainWindow, 'Service app');
    // A host Simple Icons has no logo for reads as its hostname, with Lucide's
    // git-branch beside it.
    await expect(waiting.getByText('example.invalid')).toBeVisible();
    await expect(
      waiting.locator('[data-slot="skeleton"]').first()
    ).toBeVisible();

    // One it has a logo for reads as the brand's own name, with that logo.
    const named = projectCardOf(mainWindow, 'Used bikes');
    await expect(named.getByText('GitHub')).toBeVisible();
    await expect(named.locator('[data-brand-logo]')).toBeVisible();

    // A logo never stands on its own: every brand logo on the page has the
    // host's name beside it in words.
    const unnamed = await mainWindow.evaluate(() =>
      Array.from(document.querySelectorAll('[data-brand-logo]'))
        .map(
          (logo) =>
            logo.closest('[data-slot="project-state-line"]')?.textContent ?? ''
        )
        .filter((name) => name.trim() === '')
    );
    expect(unnamed).toEqual([]);
  });

  test('keeps a new Project on this computer when its Git repository refuses it', async ({
    mainWindow,
  }, testInfo) => {
    // Slow on purpose: the create is followed by two more calls, and each one
    // re-reads the Project before the next runs.
    test.slow();
    await setUserViaIpc(mainWindow);
    await navigateToProjectCreate(mainWindow);

    // Another Git host, with an address no repository is at, so the first sync
    // cannot go through.
    await fillProjectForm(mainWindow, {
      name: 'Used cars',
      description: 'The cars for sale on the website',
    });
    await mainWindow.getByRole('radio', { name: 'Another Git host' }).click();
    await mainWindow
      .getByLabel('Address', { exact: true })
      .fill(join(testInfo.outputPath('nowhere'), 'gone.git'));
    await mainWindow.getByRole('button', { name: 'Create Project' }).click();

    // The Project was created before the sync was tried, so Desktop says it is
    // here rather than leaving the editor on a form that would make a second
    // one.
    const dialog = mainWindow.getByRole('dialog');
    await expect(
      dialog.getByRole('heading', {
        name: 'Used cars was created, but not synced',
      })
    ).toBeVisible({ timeout: 30000 });
    await expect(
      dialog.getByText('Everything you entered is on this computer.')
    ).toBeVisible();
    // The cause, in words rather than as Core wrote it, since an address can
    // carry a password.
    await expect(
      dialog.getByText('The Git repository could not be reached')
    ).toBeVisible();

    // Opening it leads to the Project, and the Projects page lists it.
    await dialog.getByRole('button', { name: 'Open the Project' }).click();
    await expect(mainWindow).toHaveURL(/#\/projects\/[^/]+\/dashboard/);
    await navigate(mainWindow, '#/projects');
    await expect(projectCardOf(mainWindow, 'Used cars')).toBeVisible();
  });

  test('keeps a new Project on this computer when Core refuses its address', async ({
    electronApp,
    mainWindow,
  }) => {
    // Slow on purpose, for the same reason as the spec above.
    test.slow();
    await setUserViaIpc(mainWindow);
    // The address itself refused, which is the first of the two calls after the
    // create and a separate catch from the sync below it. No local repository
    // can be arranged into an Unauthorized, so it is injected.
    await stubCoreRejectWithType(
      electronApp,
      'core:projects:setRemoteOriginUrl',
      'Unauthorized'
    );
    await navigateToProjectCreate(mainWindow);

    await fillProjectForm(mainWindow, {
      name: 'Used cars',
      description: 'The cars for sale on the website',
    });
    await mainWindow.getByRole('radio', { name: 'Another Git host' }).click();
    await mainWindow
      .getByLabel('Address', { exact: true })
      .fill('https://github.com/example/used-cars.git');
    await mainWindow.getByRole('button', { name: 'Create Project' }).click();

    // The same dialog as a refused sync, with the reason for this type, rather
    // than the error screen with the Project already made.
    const dialog = mainWindow.getByRole('dialog');
    await expect(
      dialog.getByRole('heading', {
        name: 'Used cars was created, but not synced',
      })
    ).toBeVisible({ timeout: 30000 });
    await expect(
      dialog.getByText(
        'The Git repository refused access, so ask whoever set it up.'
      )
    ).toBeVisible();
    await expect(errorScreenTitle(mainWindow)).toBeHidden();

    // The Project is here, so every way out of the dialog opens it, Escape
    // included: the form behind it would otherwise make a second Project out of
    // the same fields.
    await dismissDialog(mainWindow);
    await expect(mainWindow).toHaveURL(/#\/projects\/[^/]+\/dashboard/);
    await expect(
      mainWindow.getByRole('button', { name: 'Create Project' })
    ).toBeHidden();
    const { total } = await listProjectsViaIpc(mainWindow);
    expect(total).toBe(1);
  });

  test('puts a new Project on the Git repository its address names', async ({
    electronApp,
    mainWindow,
  }, testInfo) => {
    // Slow on purpose, for the same reason as the spec above.
    test.slow();
    await recordLogsViaIpc(electronApp);
    await setUserViaIpc(mainWindow);
    const remote = setupRemote(testInfo);
    await navigateToProjectCreate(mainWindow);

    await fillProjectForm(mainWindow, {
      name: 'Used cars',
      description: 'The cars for sale on the website',
    });
    // The address is asked for only once another Git host is chosen, and it
    // says it is needed.
    await expect(
      mainWindow.getByLabel('Address', { exact: true })
    ).toBeHidden();
    await mainWindow.getByRole('radio', { name: 'Another Git host' }).click();
    await mainWindow.getByLabel('Address', { exact: true }).fill(remote.url);
    await mainWindow.getByRole('button', { name: 'Create Project' }).click();

    // Both calls went through, so the Project opens and its card names where it
    // syncs rather than this computer.
    await expect(mainWindow).toHaveURL(/#\/projects\/[^/]+\/dashboard/, {
      timeout: 60000,
    });
    await navigate(mainWindow, '#/projects');
    await expect(
      projectCardOf(mainWindow, 'Used cars').getByText('Another Git host')
    ).toBeVisible();

    // Nothing of the three calls reached an error boundary on the way: the
    // Project the create wrote into the cache is read back through its own
    // query, so the two invalidations after it have something to refetch with.
    const caught = (await recordedLogs(electronApp)).filter((record) =>
      record.message.startsWith('Uncaught route error:')
    );
    expect(caught).toEqual([]);
  });

  test('renders a persisted project after a renderer reload', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const name = 'Seeded Project';
    await createProjectViaIpc(mainWindow, { name });

    // The list was fetched empty before the seed, so a reload is what surfaces
    // the persisted project. This proves the renderer reads Core's state on a
    // fresh load rather than showing an optimistic cache entry.
    await reloadWindow(mainWindow);
    await expect(mainWindow).toHaveURL(/#\/projects$/);
    await expect(mainWindow.getByText(name)).toBeVisible();
  });

  test('holds Create Project with its reason while a field is empty', async ({
    electronApp,
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    await navigateToProjectCreate(mainWindow);
    const create = mainWindow.getByRole('button', { name: 'Create Project' });

    // Name and Description are empty on open, and the Project starts with one
    // language, so two fields still need a Value and the button says so.
    await expect(blockedReason(mainWindow)).toHaveText(
      '2 fields are still empty'
    );
    await expect(create).toBeDisabled();
    // Blocked means aria-disabled, so the button keeps its place in the tab
    // order and points at the reason.
    await expect(create).toHaveAttribute('aria-describedby', /.+/);

    // Nothing reaches Core while it is blocked, however the submit is raised,
    // and the validator does not even run, so no field is flagged either.
    await stubCoreRecord(electronApp, 'core:projects:create');
    // A click, which the control still takes, since it is not `disabled`.
    await create.click({ force: true });
    await mainWindow
      .getByLabel('Name', { exact: true })
      .press('Enter', { noWaitAfter: true });
    expect(await recordedCoreCalls(electronApp)).toEqual([]);
    await expect(
      mainWindow.getByLabel('Name', { exact: true })
    ).toHaveAttribute('aria-invalid', 'false');
    await expect(mainWindow).toHaveURL(/#\/projects\/create$/);

    // Filling both frees the button and clears the reason.
    await fillProjectForm(mainWindow, {
      name: 'Used cars',
      description: 'The cars for sale on the website',
    });
    await expect(blockedReason(mainWindow)).toBeHidden();
    await expect(create).toBeEnabled();
  });

  test('asks before what was typed into the create form is lost', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    await navigateToProjectCreate(mainWindow);
    await mainWindow.getByLabel('Name', { exact: true }).fill('Used cars');

    // Leaving the page with something nobody saved asks, named by the page.
    await mainWindow
      .getByRole('banner')
      .getByRole('link', { name: 'elek.io Desktop, Projects' })
      .click();
    const dialog = mainWindow.locator('[data-slot="discard-changes-dialog"]');
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByText('Discard your changes to Create Project?')
    ).toBeVisible();

    // Keeping the changes stays on the page with what was typed.
    await dialog.getByRole('button', { name: 'Keep editing' }).click();
    await expect(mainWindow).toHaveURL(/#\/projects\/create$/);
    await expect(mainWindow.getByLabel('Name', { exact: true })).toHaveValue(
      'Used cars'
    );
  });

  test('shows Welcome with both ways in, then a card once a project exists', async ({
    mainWindow,
  }) => {
    // A User but no Project: the Projects page is its own empty state, which is
    // the Welcome screen, with the mark, both actions and the three notes, and
    // no page head to repeat them.
    await setUserViaIpc(mainWindow);
    await navigate(mainWindow, '#/projects');
    await expect(
      mainWindow.getByText('Create your first Project')
    ).toBeVisible();
    // The mark leads the screen, which is what ci draws above the title here
    // rather than the framed icon every other empty state shows.
    await expect(
      mainWindow.locator('[data-slot="brand-mark"]:visible')
    ).toHaveCount(1);
    await expect(
      mainWindow.getByRole('button', { name: 'Create Project' })
    ).toBeVisible();
    await expect(
      mainWindow.getByRole('button', {
        name: 'Download from another Git host',
      })
    ).toBeVisible();
    for (const note of ['Offline', 'Sync', 'Release']) {
      await expect(
        mainWindow.getByRole('main').getByText(note, { exact: true }),
        `the note ${note}`
      ).toBeVisible();
    }
    await expect(mainWindow.getByLabel('Filter Projects')).toBeHidden();
    // Nothing of elek.io Cloud, which the alpha does not offer.
    await expect(mainWindow.getByText(/elek\.io Cloud/)).toBeHidden();

    // Seeding a project (over IPC, which skips the renderer cache) and reloading
    // surfaces its card with both name and description, and Welcome goes.
    await createProjectViaIpc(mainWindow);
    await reloadWindow(mainWindow);

    await expect(mainWindow.getByText('Test Project')).toBeVisible();
    await expect(
      mainWindow.getByText('A Project created by the E2E tests')
    ).toBeVisible();
    await expect(
      mainWindow.getByText('Create your first Project')
    ).toBeHidden();
  });

  test('updates a project through the form, gated on a dirty change', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow, {
      name: 'Test Project',
    });

    // Land on the settings form fresh, which reads the Project from Core
    await navigateToProjectSettings(mainWindow, project.id);

    // Wait for the form to reset from the loaded Project. Until it settles, the
    // dirty gate cannot be trusted, so key off the name field showing.
    await expect(mainWindow.getByLabel('Name', { exact: true })).toHaveValue(
      'Test Project'
    );

    // Nothing edited yet, so Save is gated
    await expect(
      mainWindow.getByRole('button', { name: 'Save' })
    ).toBeDisabled();

    // Editing the name dirties the form, so Save enables
    await mainWindow
      .getByLabel('Name', { exact: true })
      .fill('Renamed Project');
    await expect(
      mainWindow.getByRole('button', { name: 'Save' })
    ).toBeEnabled();
    await mainWindow.getByRole('button', { name: 'Save' }).click();

    // Wait for the save to come back before booting fresh. Core writes the
    // Project only after the click returns, so a boot that reads it first gets
    // the old name.
    await expect(
      mainWindow.getByText('Project Renamed Project saved')
    ).toBeVisible();

    // A successful Project update stays on the settings page, so prove the
    // change persisted through a read surface: boot fresh on the Projects list,
    // which re-reads from Core, and see the renamed card with the old name gone.
    await navigate(mainWindow, '#/projects');
    await expect(mainWindow.getByText('Renamed Project')).toBeVisible();
    await expect(mainWindow.getByText('Test Project')).toBeHidden();
  });

  test('deletes a Project without a Git repository from one confirm', async ({
    mainWindow,
  }) => {
    await setTheme(mainWindow, 'light');
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow, {
      name: 'Autohaus Ebersfelde',
    });

    await navigate(mainWindow, `#/projects/${project.id}/settings/general`);

    // Its folder here is its only copy, so General ends in Delete Project
    // rather than in Remove from this computer.
    await expect(
      mainWindow.getByRole('heading', { name: 'Delete Project' })
    ).toBeVisible();
    await expect(
      mainWindow.getByText(
        'Its folder here is its only copy, since it has no Git repository.'
      )
    ).toBeVisible();
    await mainWindow
      .getByRole('button', { name: 'Delete Project', exact: true })
      .click();

    // The confirm names the Project and says, in the warning color, that this
    // cannot be brought back. Cancel changes nothing.
    const confirm = mainWindow.getByRole('alertdialog');
    await expect(
      confirm.getByRole('heading', { name: 'Delete Autohaus Ebersfelde?' })
    ).toBeVisible();
    const warning = confirm.getByText(
      "Once deleted, it can't be brought back."
    );
    await expect(warning).toBeVisible();
    expect(await textColorOf(warning)).toEqual(warningColor());
    await confirm.getByRole('button', { name: 'Cancel' }).click();
    await expect(confirm).toBeHidden();
    expect((await listProjectsViaIpc(mainWindow)).total).toBe(1);

    // Confirming deletes it, and the Projects page is empty again.
    await mainWindow
      .getByRole('button', { name: 'Delete Project', exact: true })
      .click();
    await confirmDialog(mainWindow, 'Delete Project');
    await expect(mainWindow).toHaveURL(/#\/projects$/);
    await expect(
      mainWindow.getByText('Create your first Project')
    ).toBeVisible();
  });

  test('removes a Project whose changes are not synced from one confirm', async ({
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);

    // Mirror the Project's draft branch into a bare origin, so the
    // Project starts out level with its remote (ahead 0). clone --bare copies
    // the refs without a working tree, sidestepping Core's LFS push path.
    const projectPath = join(
      testDataDirs(testInfo).dataDir,
      'projects',
      project.id
    );
    const remote = setupRemote(testInfo, { mirror: projectPath });
    await setRemoteOriginUrlViaIpc(mainWindow, {
      id: project.id,
      url: remote.url,
    });

    // One real local write moves work ahead of the remote, so the removal would
    // now take work that has not left this computer. This is the state that
    // separates this case from the Project without a Git repository above.
    await createCollectionViaIpc(mainWindow, { projectId: project.id });

    await navigate(mainWindow, `#/projects/${project.id}/settings/general`);

    // With a Git repository, General ends in Remove from this computer and
    // says what stays behind.
    await expect(
      mainWindow.getByRole('heading', { name: 'Remove from this computer' })
    ).toBeVisible();
    await mainWindow
      .getByRole('button', { name: 'Remove from this computer' })
      .click();

    // The confirm counts the changes the removal would lose, which is what the
    // check of the Git repository answers, so nobody presses it without being
    // told. One Collection was written after the mirror, so one change is not
    // synced.
    const confirm = mainWindow.getByRole('alertdialog');
    await expect(
      confirm.getByText("1 change isn't synced. Removing loses it.")
    ).toBeVisible();
    await confirmDialog(mainWindow, 'Remove Project');

    // The removal goes through and the UI reflects it
    await expect(mainWindow).toHaveURL(/#\/projects$/);
    await expect(
      mainWindow.getByText('Create your first Project')
    ).toBeVisible();
  });

  test('says at a removed Project’s address that it is no longer on this computer', async ({
    mainWindow,
    electronApp,
  }) => {
    // Slow on purpose: a read of something that is gone is retried before it
    // gives up, see `READ_GIVES_UP`.
    test.slow();
    // Back after a removal reaches the address of a Project this computer no
    // longer holds, which says where it is gone from rather than that it no
    // longer exists: one with a Git repository is still in that repository.
    await recordLogsViaIpc(electronApp);
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow, {
      name: 'Autohaus Ebersfelde',
    });

    // A Project without a Git repository is deleted rather than removed from
    // this computer, which is the same address afterwards either way.
    await navigate(mainWindow, `#/projects/${project.id}/settings/general`);
    await mainWindow
      .getByRole('button', { name: 'Delete Project', exact: true })
      .click();
    await confirmDialog(mainWindow, 'Delete Project');
    await expect(mainWindow).toHaveURL(/#\/projects$/);

    await goBack(mainWindow);

    // A Project has no sidebar to stand beside, so it takes a screen of its
    // own with Back to Projects as its one button.
    await expect(
      mainWindow.getByRole('heading', {
        name: 'This Project is no longer on this computer',
      })
    ).toBeVisible({ timeout: READ_GIVES_UP });
    await expect(
      mainWindow.getByText(
        'If it has a Git repository, download it again to work on it here.'
      )
    ).toBeVisible();
    const back = mainWindow.getByRole('link', { name: 'Back to Projects' });
    await expect(back).toBeVisible();
    // The way out is not the page somebody is on, even though the list it
    // leads to is an ancestor of this address.
    await expect(back).not.toHaveAttribute('aria-current', 'page');
    await expect(
      mainWindow.getByRole('button', { name: 'Reload' })
    ).toHaveCount(0);
    await expect(errorScreenTitle(mainWindow)).toBeHidden();

    // An address that is gone is no failure of the app, so nothing is written
    // down for it.
    const records = await recordedLogs(electronApp);
    expect(
      records.filter((record) =>
        record.message.includes('Uncaught route error')
      )
    ).toEqual([]);
    expect(
      records.filter((record) => record.message.includes('Uncaught pane error'))
    ).toEqual([]);

    await back.click();
    await expect(mainWindow).toHaveURL(/#\/projects$/);
  });

  test('blocks removing the default language and persists the supported set', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow, {
      settings: { language: { default: 'en', supported: ['en', 'de'] } },
    });

    await navigateToProjectSettings(mainWindow, project.id);

    // Wait for the form to reset from the loaded Project, so both language chips
    // and their (accessibly named) remove buttons are present.
    await expect(
      mainWindow.getByRole('button', { name: 'Remove en' })
    ).toBeVisible();
    await expect(
      mainWindow.getByRole('button', { name: 'Remove de' })
    ).toBeVisible();

    // Adding one goes through the picker: its list holds the languages this
    // Project does not support yet, the search narrows them, and choosing one
    // adds its chip. A language already supported is not offered.
    await mainWindow.getByRole('combobox', { name: 'Add language' }).click();
    const languages = mainWindow.getByRole('listbox');
    await expect(languages).toBeVisible();
    await expect(languages.getByRole('option', { name: 'de' })).toBeHidden();
    const search = mainWindow.getByRole('combobox', {
      name: 'Search languages',
    });
    // The field keeps its name inside itself as well, since no label stands
    // above it, which is the one exception ci makes to placeholder text.
    await expect(search).toHaveAttribute('placeholder', 'Search languages');
    await search.fill('es');
    await languages.getByRole('option', { name: 'es' }).click();
    // Choosing closes the picker. Wait for its popup to be gone rather than
    // its list: the popup carries the dialog role for as long as it animates
    // out, and the dialog helpers further down resolve to every dialog.
    await expect(
      mainWindow.locator('[data-slot="combobox-content"]')
    ).toBeHidden();
    await expect(
      mainWindow.getByRole('button', { name: 'Remove es' })
    ).toBeVisible();

    // Removing the default language is blocked in place: the guard dialog opens
    // and 'en' is not removed.
    await mainWindow.getByRole('button', { name: 'Remove en' }).click();
    await expect(
      mainWindow.getByText('Deleting the default language')
    ).toBeVisible();
    await dismissDialog(mainWindow);
    await expect(
      mainWindow.getByRole('button', { name: 'Remove en' })
    ).toBeVisible();

    // Removing a non-default language is confirmed first: Core writes the new
    // settings without checking content, so the removal orphans anything already
    // translated into it. Cancelling keeps the chip.
    await mainWindow.getByRole('button', { name: 'Remove de' }).click();
    await expect(
      mainWindow.getByText('Remove de from this Project?')
    ).toBeVisible();
    await mainWindow.getByRole('button', { name: 'Cancel' }).click();
    await expect(
      mainWindow.getByRole('button', { name: 'Remove de' })
    ).toBeVisible();

    // Confirming drops its chip and dirties the form.
    await mainWindow.getByRole('button', { name: 'Remove de' }).click();
    await mainWindow.getByRole('button', { name: 'Remove language' }).click();
    await expect(
      mainWindow.getByRole('button', { name: 'Remove de' })
    ).toBeHidden();

    // Saving persists the set as it now stands. A reload re-reads from Core and
    // shows 'en' and the added 'es' (de gone, en stayed), guarding the
    // default-remove guard, the picker and the supported-set persistence. The
    // reload waits for the save to come back, since Core writes the Project
    // only after the click returns, and a reload that reads it first gets the
    // old set.
    await mainWindow.getByRole('button', { name: 'Save' }).click();
    await expect(
      mainWindow.getByText('Project Test Project saved')
    ).toBeVisible();
    await reloadWindow(mainWindow);
    await expect(
      mainWindow.getByRole('button', { name: 'Remove en' })
    ).toBeVisible();
    await expect(
      mainWindow.getByRole('button', { name: 'Remove es' })
    ).toBeVisible();
    await expect(
      mainWindow.getByRole('button', { name: 'Remove de' })
    ).toBeHidden();
  });

  test('sets the remote origin URL and reveals Sync', async ({
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);

    // A bare mirror of the Project's draft is a reachable origin, so the
    // sidebar's check succeeds once the origin is set and the console stays
    // clean (clone --bare copies the refs without an LFS push path).
    const projectPath = join(
      testDataDirs(testInfo).dataDir,
      'projects',
      project.id
    );
    const remote = setupRemote(testInfo, { mirror: projectPath });

    await navigateToSync(mainWindow, project.id);

    // No origin yet: Save is gated and the sidebar shows no Sync (it renders
    // only when remoteOriginUrl != null).
    await expect(
      mainWindow.getByRole('button', { name: 'Save' })
    ).toBeDisabled();
    await expect(mainWindow.getByRole('button', { name: 'Sync' })).toBeHidden();

    // Setting the origin dirties the form, so Save enables.
    await mainWindow.getByLabel('Git repository').fill(remote.url);
    await expect(
      mainWindow.getByRole('button', { name: 'Save' })
    ).toBeEnabled();
    await mainWindow.getByRole('button', { name: 'Save' }).click();

    // The origin is set: the Sync button appears, which renders only for
    // a Project that has one, so the change reached Core. The page stays open
    // and makes its form pristine again with what it saved, which re-gates
    // Save.
    await expect(
      mainWindow.getByRole('button', { name: 'Sync' })
    ).toBeVisible();
    await expect(
      mainWindow.getByRole('button', { name: 'Save' })
    ).toBeDisabled();

    // The clearing half (empty URL removes the origin) is dropped: an empty
    // submit resolves in Core but leaves a non-null value rather than clearing
    // it, so the origin is not actually cleared.
  });

  test('reload lists multiple projects without duplication or loss', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);

    // Seed three Projects with distinct names over IPC (skipping the renderer
    // cache), then reload so the list re-reads all of them from Core.
    const names = ['Alpha Project', 'Beta Project', 'Gamma Project'];
    for (const name of names) {
      await createProjectViaIpc(mainWindow, { name });
    }
    await reloadWindow(mainWindow);
    await verifyCurrentRouteHash(mainWindow, '#/projects');

    // Every name renders exactly once: none lost, none duplicated. Each name is
    // its own card title, so an exact-text match counts one element per Project.
    for (const name of names) {
      await expect(mainWindow.getByText(name, { exact: true })).toHaveCount(1);
    }
  });

  test('downloads a project from another Git host and shows it in the list', async ({
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow, {
      name: 'Cloned Project',
    });

    // Mirror the Project into a bare remote (clone --bare copies its refs), then
    // force-delete the local copy. The bare now holds a Project the local data
    // dir does not, which is what the clone flow pulls back down.
    const projectPath = join(
      testDataDirs(testInfo).dataDir,
      'projects',
      project.id
    );
    const remote = setupRemote(testInfo, { mirror: projectPath });
    await deleteProjectViaIpc(mainWindow, { id: project.id, force: true });

    // With the local copy gone, the Projects page is the Welcome screen again,
    // which carries the same way in as the page head does.
    await navigate(mainWindow, '#/projects');
    await expect(
      mainWindow.getByText('Create your first Project')
    ).toBeVisible();

    // The address the dialog asks for is the bare's plain filesystem path (what
    // setupRemote returns), which Core stores as the Project's origin. A path
    // has no hostname, so its card says "Another Git host" rather than the
    // address itself, which can carry a credential.
    const dialog = await downloadProject(mainWindow, remote.url);

    // The download reaches Core without throwing: the dialog closes and the
    // Project reappears on the page by its name, its card rendered rather than
    // crashing to the error boundary. Core's on-disk clone (files, LFS
    // materialization) is Core's own test, not asserted here. Downloading the
    // same id twice hits the root error boundary, which the spec below drives.
    await expect(dialog).toBeHidden();
    // Scoped to the page, since the toast that confirmed it names the Project
    // too.
    await expect(
      mainWindow.getByRole('main').getByText('Cloned Project')
    ).toBeVisible();
    await expect(
      mainWindow.getByText('Create your first Project')
    ).toBeHidden();
    await expect(
      projectCardOf(mainWindow, 'Cloned Project').getByText('Another Git host')
    ).toBeVisible();
  });

  test('answers a download Core refuses in the dialog, with the address kept', async ({
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow, {
      name: 'Old Project',
    });

    // A Project made before Core 0.25 has the branches work and production.
    // Renaming a mirror's branches back gives such a remote, and removing the
    // local copy leaves nothing for a Conflict to trip over.
    const projectPath = join(
      testDataDirs(testInfo).dataDir,
      'projects',
      project.id
    );
    const remote = setupRemote(testInfo, { mirror: projectPath });
    renameBranchesOnRemote(remote.path, {
      draft: 'work',
      main: 'production',
    });
    await deleteProjectViaIpc(mainWindow, { id: project.id, force: true });

    await navigate(mainWindow, '#/projects');
    const dialog = await downloadProject(mainWindow, remote.url);

    // Core refuses it with PreconditionFailed, which the dialog explains in
    // place, keeping the address to correct
    await expect(
      dialog.getByText(
        'This repository holds no Project, or one made with an older version of elek.io Desktop. Ask whoever set it up.'
      )
    ).toBeVisible();
    await expect(dialog.getByLabel('Address', { exact: true })).toHaveValue(
      remote.url
    );
    await expect(
      mainWindow.getByText('Create your first Project')
    ).toBeVisible();
  });

  test('routes a download of a Project already here to the root error boundary', async ({
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);

    // The mirror holds the same Project id the data directory already has, so
    // Core answers Conflict, which the Clone dialog does not handle in place
    const projectPath = join(
      testDataDirs(testInfo).dataDir,
      'projects',
      project.id
    );
    const remote = setupRemote(testInfo, { mirror: projectPath });

    await navigate(mainWindow, '#/projects');
    await downloadProject(mainWindow, remote.url);

    await expect(errorScreenTitle(mainWindow)).toBeVisible();
    await expect(
      mainWindow.getByText('This repository holds no Project')
    ).toBeHidden();
  });

  test('holds Download on an empty address, untouched or cleared', async ({
    electronApp,
    mainWindow,
  }) => {
    // `cloneProjectSchema.url` takes any string, so an untouched press would
    // send '' to Core, which answers `Internal` and would take the whole window
    // to the error screen. Download is blocked instead, as Save is on every
    // form, and nothing reaches Core either way the field is empty: untouched,
    // which is '', or typed into and cleared, which `TextControl` normalizes to
    // null.
    await setUserViaIpc(mainWindow);
    await stubCoreRecord(electronApp, 'core:projects:clone');

    await navigate(mainWindow, '#/projects');
    const dialog = await openDownloadDialog(mainWindow);
    // The words the dialog used to go by are gone from it.
    await expect(mainWindow.getByText('Clone a Project by URL')).toBeHidden();

    const url = dialog.getByLabel('Address', { exact: true });
    const download = dialog.getByRole('button', { name: 'Download' });

    // On open the one field is empty, so Download says why it cannot go
    // through, and the field itself is not flagged, since no validation has
    // run.
    await expect(blockedReason(dialog)).toHaveText('1 field is still empty');
    await expect(download).toBeDisabled();
    // Blocked means aria-disabled, so the button keeps its place in the tab
    // order and points at the reason.
    await expect(download).toHaveAttribute('aria-describedby', /.+/);
    await expect(url).toHaveAttribute('aria-invalid', 'false');

    // Pressing it, which the control still takes since it is not `disabled`,
    // sends nothing: the dialog stays open and the route stays on the Projects
    // list. Enter in the field raises a submit of its own, which is ignored
    // too.
    await download.click({ force: true });
    await url.press('Enter', { noWaitAfter: true });
    expect(await recordedCoreCalls(electronApp)).toEqual([]);
    await expect(dialog).toBeVisible();
    await expect(mainWindow).toHaveURL(/#\/projects$/);
    await expect(url).toHaveAttribute('aria-invalid', 'false');

    // Typing into the field and clearing it again is the other empty shape,
    // which normalizes to null rather than '', and is held the same way.
    await url.fill('placeholder');
    await expect(blockedReason(dialog)).toBeHidden();
    await url.fill('');
    await expect(blockedReason(dialog)).toHaveText('1 field is still empty');
    await download.click({ force: true });
    expect(await recordedCoreCalls(electronApp)).toEqual([]);
    await expect(dialog).toBeVisible();
    await expect(mainWindow).toHaveURL(/#\/projects$/);

    // Spaces are the third empty shape: the control normalizes anything blank
    // to null, so they hold Download too rather than reaching Core as an
    // address made of spaces.
    await url.fill('   ');
    await expect(blockedReason(dialog)).toHaveText('1 field is still empty');
    await download.click({ force: true });
    expect(await recordedCoreCalls(electronApp)).toEqual([]);
    await expect(dialog).toBeVisible();

    // An address frees it again.
    await url.fill('https://github.com/example/used-cars.git');
    await expect(blockedReason(dialog)).toBeHidden();
    await expect(download).toBeEnabled();
  });

  test('routes an unexpected delete failure to the root error boundary', async ({
    mainWindow,
    electronApp,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);

    await navigate(mainWindow, `#/projects/${project.id}/settings/general`);

    // Make the delete reject with a non-guard error (a plain Error carries no
    // CoreError type). The removal handles no type at all, because the one
    // guard Core raises is what its confirm has already said, so every failure
    // must reach the root error boundary. This guards the mutation against a
    // regression back to a blanket throwOnError: false, which would swallow the
    // failure and drop it from the logs entirely.
    await stubCoreReject(electronApp, 'core:projects:delete');

    await mainWindow
      .getByRole('button', { name: 'Delete Project', exact: true })
      .click();
    await confirmDialog(mainWindow, 'Delete Project');

    // The failure propagates: the root error boundary replaces the view and the
    // confirm is not left standing in front of it.
    await expect(errorScreenTitle(mainWindow)).toBeVisible();
    await expect(mainWindow.getByRole('alertdialog')).toBeHidden();
  });
});

test.describe("A Project's Settings", () => {
  test('lists General and Sync beside the chosen page, each with its Save', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow, {
      name: 'Autohaus Ebersfelde',
    });
    await navigateToProjectSettings(mainWindow, project.id);

    // The list of 296 px beside the chosen page, with a row per page. Each row
    // carries its own slot, so this reads the list rather than the crumb of
    // the same name.
    const pages = mainWindow.locator('[data-slot="settings-page"]');
    const list = pages.filter({ hasText: 'General' });
    await expect(list).toBeVisible();
    await expect(
      mainWindow.getByText('Name, description and languages')
    ).toBeVisible();

    // Without a Git repository the Sync row says so, rather than naming a host
    // this Project has none of.
    const sync = pages.filter({ hasText: 'Sync' });
    await expect(sync).toContainText('This computer only');

    // General is the page that is open, and the chosen row is marked by more
    // than its color: it carries the bar ci draws on it.
    await expect(list).toHaveAttribute('data-active', 'true');
    const bar = await list.evaluate((row) => getComputedStyle(row).boxShadow);
    expect(bar).toContain('inset');

    // Each page has its own Save, and each says what keeps it from saving.
    await expect(
      mainWindow.getByRole('heading', { name: 'General' })
    ).toBeVisible();
    const save = mainWindow.getByRole('button', { name: 'Save' });
    await expect(save).toBeVisible();
    const name = mainWindow.getByLabel('Name', { exact: true });
    await name.fill('');
    await expect(blockedReason(mainWindow)).toHaveText(
      '1 field is still empty'
    );
    await expect(save).toBeDisabled();
    await expect(save).toHaveAttribute('aria-describedby', /.+/);

    // Put back what was emptied, so leaving for the next page asks nothing:
    // that the page asks is its own spec.
    await name.fill('Autohaus Ebersfelde');
    await expect(blockedReason(mainWindow)).toBeHidden();

    // Sync opens from its row, with a Save of its own.
    await sync.click();
    await expect(
      mainWindow.getByRole('heading', { name: 'Sync' })
    ).toBeVisible();
    await expect(sync).toHaveAttribute('data-active', 'true');
    await expect(
      mainWindow.getByLabel('Git repository', { exact: true })
    ).toBeVisible();
    await expect(
      mainWindow.getByRole('button', { name: 'Save' })
    ).toBeVisible();
  });

  test('names the Git host of a Project that syncs, in the Sync row', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    await setRemoteOriginUrlViaIpc(mainWindow, {
      id: project.id,
      url: 'https://github.com/autohaus-ebersfelde/website.git',
    });
    await navigateToProjectSettings(mainWindow, project.id);

    await expect(
      mainWindow.locator('[data-slot="settings-page"]').filter({
        hasText: 'Sync',
      })
    ).toContainText('GitHub');
  });

  test('shows the Git address with its password masked, and keeps the stored one', async ({
    mainWindow,
  }) => {
    const password = 'a-token-nobody-may-read';
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    await setRemoteOriginUrlViaIpc(mainWindow, {
      id: project.id,
      url: `https://mara-klein:${password}@example.invalid/website.git`,
    });
    await navigateToSync(mainWindow, project.id);

    const address = mainWindow.getByLabel('Git repository', { exact: true });
    const masked = 'https://mara-klein:••••••••@example.invalid/website.git';

    // The user name stays readable, the password is bullets, and the stored
    // password is nowhere on the screen or in what a copy of the field takes.
    await expect(address).toHaveValue(masked);
    expect(await mainWindow.content()).not.toContain(password);
    await expect(
      mainWindow.getByText('A password or token in the address stays hidden.')
    ).toBeVisible();

    // Untouched, there is nothing to save, so the mask cannot reach Core by a
    // press that changed nothing.
    await expect(
      mainWindow.getByRole('button', { name: 'Save' })
    ).toBeDisabled();

    // Changing another part of the address and saving puts the stored password
    // back, so the Project still points at a repository it can reach.
    await address.fill(masked.replace('website.git', 'site.git'));
    await mainWindow.getByRole('button', { name: 'Save' }).click();
    await expect(mainWindow.getByText('Git repository saved')).toBeVisible();

    const stored = await mainWindow.evaluate(
      async (id) =>
        (await window.ipc.core.projects.read({ id })).remoteOriginUrl,
      project.id
    );
    expect(stored).toBe(
      `https://mara-klein:${password}@example.invalid/site.git`
    );

    // And the field shows the mask again rather than what it saved.
    await expect(address).toHaveValue(
      masked.replace('website.git', 'site.git')
    );
    expect(await mainWindow.content()).not.toContain(password);
  });

  test('masks a token that stands alone in the Git address', async ({
    mainWindow,
  }) => {
    // Over HTTPS git takes what stands alone before the at sign as a
    // credential, which is how GitHub and GitLab are handed a token, so it is
    // hidden the way a password is.
    const token = 'ghp_0123456789abcdefSECRET';
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    await setRemoteOriginUrlViaIpc(mainWindow, {
      id: project.id,
      url: `https://${token}@example.invalid/website.git`,
    });
    await navigateToSync(mainWindow, project.id);

    const address = mainWindow.getByLabel('Git repository', { exact: true });
    const masked = 'https://••••••••@example.invalid/website.git';
    await expect(address).toHaveValue(masked);
    // Nowhere on the screen, so it cannot be read off it or copied with the
    // field either.
    expect(await mainWindow.content()).not.toContain(token);

    // And saving another part of the address puts it back, so the Project
    // still points at a repository it can reach.
    await address.fill(masked.replace('website.git', 'site.git'));
    await mainWindow.getByRole('button', { name: 'Save' }).click();
    await expect(mainWindow.getByText('Git repository saved')).toBeVisible();

    const stored = await mainWindow.evaluate(
      async (id) =>
        (await window.ipc.core.projects.read({ id })).remoteOriginUrl,
      project.id
    );
    expect(stored).toBe(`https://${token}@example.invalid/site.git`);
    expect(await mainWindow.content()).not.toContain(token);
  });

  test('saves a password typed over the mask', async ({ mainWindow }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    await setRemoteOriginUrlViaIpc(mainWindow, {
      id: project.id,
      url: 'https://mara-klein:the-old-one@example.invalid/website.git',
    });
    await navigateToSync(mainWindow, project.id);

    const address = mainWindow.getByLabel('Git repository', { exact: true });
    await address.fill(
      'https://mara-klein:the-new-one@example.invalid/website.git'
    );
    await mainWindow.getByRole('button', { name: 'Save' }).click();
    await expect(mainWindow.getByText('Git repository saved')).toBeVisible();

    const stored = await mainWindow.evaluate(
      async (id) =>
        (await window.ipc.core.projects.read({ id })).remoteOriginUrl,
      project.id
    );
    expect(stored).toBe(
      'https://mara-klein:the-new-one@example.invalid/website.git'
    );
  });

  test('says changes may be lost when the Git repository cannot be checked', async ({
    electronApp,
    mainWindow,
  }) => {
    await setTheme(mainWindow, 'light');
    await recordLogsViaIpc(electronApp);
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    await setRemoteOriginUrlViaIpc(mainWindow, {
      id: project.id,
      url: 'https://example.invalid/website.git',
    });

    // The one check of the Git repository fails, so nothing can be counted.
    await stubCoreRejectWithType(
      electronApp,
      'core:projects:getChanges',
      'Internal'
    );
    await navigateToProjectSettings(mainWindow, project.id);
    await mainWindow
      .getByRole('button', { name: 'Remove from this computer' })
      .click();

    // The confirm says changes may be lost, never that there are none, so
    // nothing goes without a warning. It says only that they could not be
    // counted, and names neither the Git repository nor what it could not do:
    // the check fails on this computer too when the Project's own git is
    // broken, which is the state a Project Core cannot read is often in.
    const confirm = mainWindow.getByRole('alertdialog');
    const warning = confirm.getByText(
      "Changes that aren't synced may be lost. Desktop could not count them.",
      { exact: false }
    );
    await expect(warning).toBeVisible();
    expect(await textColorOf(warning)).toEqual(warningColor());
    await expect(confirm.getByText("aren't synced. Removing")).toBeHidden();
    // The sentence above says where the other copies are, so only the warning
    // itself is held to naming no Git repository.
    await expect(warning).not.toContainText('Git repository');
    // And it names the app the way the sentence beside it does, which is what
    // keeps the two lines of one dialog reading as one.
    await expect(warning).not.toContainText('elek.io Desktop');

    // And the failed check is in the log file with its type, the way a pane's
    // boundary writes one, so what the dialog says is never only on screen.
    await expect
      .poll(async () =>
        (await recordedLogs(electronApp)).filter((record) =>
          record.message.startsWith('Project card check error:')
        )
      )
      .not.toHaveLength(0);
    const logged = (await recordedLogs(electronApp)).filter((record) =>
      record.message.startsWith('Project card check error:')
    );
    expect(logged[0]?.level).toBe('error');
    expect(logged[0]?.meta['error.type']).toBe('Internal');
  });
});

/**
 * The Projects on this computer that do not open in this version: what their
 * cards say, what can be done with them, and what the Upgrade of a Project an
 * older version of elek.io saved does.
 *
 * Core opens a Project while the major and the minor of the version in its
 * `project.json` match its own, so each of these is arranged by writing
 * another version into that file out of band, which is the one thing no call
 * of this Core can write.
 */
test.describe('A Project that does not open in this version', () => {
  /** The message that heads one group of Projects, in the words it says. */
  function groupMessages(page: Page): Locator {
    return page.locator('[data-slot="project-group-message"]');
  }

  /** The Upgrade dialog of one Project, by the question it asks. */
  function upgradeDialog(page: Page, name: string): Locator {
    return page.getByRole('dialog', { name: `Upgrade ${name}?` });
  }

  /** Arranges one Project of each kind the page groups, and opens the page. */
  async function arrangeEveryKind(
    page: Page,
    testInfo: TestInfo
  ): Promise<{
    opens: Project;
    older: Project;
    newer: Project;
    broken: Project;
  }> {
    await setUserViaIpc(page);
    const opens = await createProjectViaIpc(page, { name: 'Opens' });
    const older = await createProjectViaIpc(page, { name: 'Older' });
    const newer = await createProjectViaIpc(page, { name: 'Newer' });
    const broken = await createProjectViaIpc(page, { name: 'Broken' });
    saveProjectWithCoreVersion(testInfo, older.id, '0.31.0');
    saveProjectWithCoreVersion(testInfo, newer.id, '0.33.0');
    breakProjectFile(testInfo, broken.id);
    await navigate(page, '#/projects');

    return { opens, older, newer, broken };
  }

  test('has a card in a group of its own, under a message that says what to do', async ({
    mainWindow,
  }, testInfo) => {
    const { opens, older, newer, broken } = await arrangeEveryKind(
      mainWindow,
      testInfo
    );

    // Every Project on this computer is counted and drawn, whether it opens or
    // not.
    await expect(projectCardOf(mainWindow, 'Opens')).toBeVisible();
    await expect(projectCardOf(mainWindow, 'Older')).toBeVisible();
    await expect(projectCardOf(mainWindow, 'Newer')).toBeVisible();
    await expect(
      mainWindow.getByRole('heading', { name: 'On this computer' })
    ).toBeVisible();
    await expect(mainWindow.getByText('4', { exact: true })).toBeVisible();

    // One message per group, in the order the page draws them, each naming the
    // cards below it rather than only their number.
    await expect(groupMessages(mainWindow)).toHaveText([
      'An older version of elek.io saved 1 Project on this computer. Upgrade it to open it in this version.',
      /^A newer version of elek\.io saved 1 Project on this computer\./,
      'elek.io Desktop cannot read 1 Project on this computer. Ask whoever set it up.',
    ]);

    // With no Project that opens, the messages stand in place of the cards,
    // where the page says that no Project matches the filter.
    await mainWindow
      .getByRole('textbox', { name: 'Filter Projects' })
      .fill('Older');
    await expect(projectCardOf(mainWindow, 'Opens')).toHaveCount(0);
    await expect(
      mainWindow.getByText('No Project matches the filter.')
    ).toBeHidden();
    await expect(groupMessages(mainWindow)).toHaveText([
      'An older version of elek.io saved 1 Project on this computer. Upgrade it to open it in this version.',
    ]);
    // And a filter nothing matches says so, since the page itself is not empty.
    await mainWindow
      .getByRole('textbox', { name: 'Filter Projects' })
      .fill('Nothing');
    await expect(
      mainWindow.getByText('No Project matches the filter.')
    ).toBeVisible();
    await mainWindow.getByRole('textbox', { name: 'Filter Projects' }).fill('');

    // A card whose Project's name could not be read says what it is, and never
    // the id, which tells nobody which Project it is.
    const unnamed = projectCardOf(mainWindow, "A Project that can't be read");
    await expect(unnamed).toBeVisible();

    // Core answers no Git repository for a Project it could not read both
    // where the folder names none and where its git could not answer, so the
    // card says what elek.io Desktop does not know rather than that this
    // folder is the only copy.
    await expect(unnamed.getByText("Can't read where it syncs")).toBeVisible();
    await expect(unnamed.getByText('This computer only')).toHaveCount(0);
    await expect(
      projectCardOf(mainWindow, 'Opens').getByText('This computer only')
    ).toBeVisible();
    await expect(mainWindow.getByText(broken.id)).toBeHidden();
    await expect(mainWindow.getByText('Broken')).toBeHidden();

    // Only the card of a Project an older version saved offers the Upgrade.
    const upgrade = projectCardOf(mainWindow, 'Older').getByRole('button', {
      name: 'Upgrade Older',
    });
    await expect(upgrade).toBeVisible();
    // It carries no icon, because the one that would fit it is the one ci
    // gives the update of elek.io Desktop itself.
    await expect(upgrade.locator('svg')).toHaveCount(0);
    await expect(
      projectCardOf(mainWindow, 'Newer').getByRole('button', {
        name: /Upgrade/,
      })
    ).toHaveCount(0);
    await expect(unnamed.getByRole('button', { name: /Upgrade/ })).toHaveCount(
      0
    );

    // A card that does not open opens nothing, where one that opens is a link
    // into the Project.
    await expect(
      projectCardOf(mainWindow, 'Opens').getByRole('link')
    ).toHaveAttribute('href', /\/projects\/[^/]+\/dashboard/);
    await expect(
      projectCardOf(mainWindow, 'Older').getByRole('link')
    ).toHaveCount(0);
    await expect(unnamed.getByRole('link')).toHaveCount(0);
    expect([opens.id, older.id, newer.id]).toHaveLength(3);
  });

  test('says on its card and in the message what the editor does next, by where the update stands', async ({
    electronApp,
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    // Two of them, so the message reads in the plural: every sentence of it
    // counts the Projects it is about.
    const newer = await createProjectViaIpc(mainWindow, { name: 'Newer' });
    const alsoNewer = await createProjectViaIpc(mainWindow, { name: 'Later' });
    saveProjectWithCoreVersion(testInfo, newer.id, '0.33.0');
    saveProjectWithCoreVersion(testInfo, alsoNewer.id, '0.33.0');
    await navigate(mainWindow, '#/projects');

    // A build that asks no feed found no update when it started, so the
    // message says to start elek.io Desktop again and whom to ask.
    await expect(groupMessages(mainWindow)).toHaveText([
      'A newer version of elek.io saved 2 Projects on this computer. Start elek.io Desktop again to look for an update, and ask whoever set up each one if none opens them.',
    ]);
    await expect(
      mainWindow.getByRole('button', { name: 'Install update' })
    ).toHaveCount(0);

    // While it looks for one, the message says that and offers nothing to
    // press yet.
    await sendUpdateState(electronApp, { status: 'checking' });
    await expect(groupMessages(mainWindow)).toHaveText([
      'A newer version of elek.io saved 2 Projects on this computer. elek.io Desktop is looking for an update.',
    ]);
    await expect(
      mainWindow.getByRole('button', { name: 'Install update' })
    ).toHaveCount(0);

    // A check that could not be made says so, and says to check the
    // connection and start elek.io Desktop again, since neither a check nor a
    // download that failed says whether an update exists at all.
    await sendUpdateState(electronApp, { status: 'failed' });
    await expect(groupMessages(mainWindow)).toHaveText([
      'A newer version of elek.io saved 2 Projects on this computer. elek.io Desktop could not get an update. Check your internet connection and start elek.io Desktop again.',
    ]);
    await expect(
      mainWindow.getByRole('button', { name: 'Install update' })
    ).toHaveCount(0);

    // Once an update is ready, the same message says to install it, and
    // Install update opens the update dialog.
    await sendUpdateState(electronApp, {
      status: 'ready',
      version: '99.0.0',
      releaseNotes: null,
      isPasswordAsked: false,
    });
    await expect(groupMessages(mainWindow)).toContainText([
      'A newer version of elek.io saved 2 Projects on this computer. Install the update to open them.',
    ]);
    await groupMessages(mainWindow)
      .getByRole('button', { name: 'Install update' })
      .click();
    await expect(
      mainWindow.getByRole('dialog', { name: 'Update elek.io Desktop?' })
    ).toBeVisible();
  });

  test('offers the Upgrade that opens it, and nothing upgrades it without that click', async ({
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const older = await createProjectViaIpc(mainWindow, { name: 'Older' });
    saveProjectWithCoreVersion(testInfo, older.id, '0.31.0');
    await navigate(mainWindow, '#/projects');

    // The card stands with its Upgrade, and the Project is still the one an
    // older version saved: nothing upgraded it on the way here.
    await projectCardOf(mainWindow, 'Older')
      .getByRole('button', { name: 'Upgrade Older' })
      .click();
    const dialog = upgradeDialog(mainWindow, 'Older');
    await expect(dialog).toBeVisible();
    expect(readProjectFile(testInfo, older.id)['coreVersion']).toBe('0.31.0');

    // Before the click it says what the upgrade needs, what it means for
    // everyone else on the Project, and that a failed upgrade changes nothing.
    await expect(
      dialog.getByText(
        'If this Project syncs, the upgrade first syncs with its Git repository, so it needs a connection.'
      )
    ).toBeVisible();
    const warning = dialog.getByText(
      'Everyone on this Project then needs this version of elek.io Desktop or a newer one to sync it. Until they update, their changes wait on their computer.'
    );
    await expect(warning).toBeVisible();
    await expect(
      dialog.getByText(
        'elek.io Desktop is in Alpha, so an upgrade can fail. If it fails, this Project stays exactly as it was.'
      )
    ).toBeVisible();

    // Cancel changes nothing, which is what makes the press the one way in.
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
    expect(readProjectFile(testInfo, older.id)['coreVersion']).toBe('0.31.0');

    // The click upgrades it, a toast says so, and the card joins the Projects
    // that open, with the focus on it.
    await projectCardOf(mainWindow, 'Older')
      .getByRole('button', { name: 'Upgrade Older' })
      .click();
    await upgradeDialog(mainWindow, 'Older')
      .getByRole('button', { name: 'Upgrade Project' })
      .click();
    await expect(
      mainWindow.getByText('Older upgraded', { exact: true })
    ).toBeVisible();
    const card = projectCardOf(mainWindow, 'Older');

    // The dialog closes as soon as the upgrade is done, so the page behind it
    // is the editor's again right away rather than inert while every read of
    // the Project is made again.
    await expect(upgradeDialog(mainWindow, 'Older')).toBeHidden();
    await expect(mainWindow.getByRole('main')).toHaveCount(1);
    await expect(card.getByRole('link')).toHaveAttribute(
      'href',
      /\/projects\/[^/]+\/dashboard/
    );
    await expect(groupMessages(mainWindow)).toHaveCount(0);
    await expect(card.getByRole('link')).toBeFocused();
    expect(readProjectFile(testInfo, older.id)['coreVersion']).toBe('0.32.0');
  });

  test('gives the focus back to the Upgrade of a Project that was not upgraded', async ({
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const first = await createProjectViaIpc(mainWindow, { name: 'Older' });
    const second = await createProjectViaIpc(mainWindow, { name: 'Other' });
    saveProjectWithCoreVersion(testInfo, first.id, '0.31.0');
    saveProjectWithCoreVersion(testInfo, second.id, '0.31.0');
    await navigate(mainWindow, '#/projects');

    // One Project is upgraded, which is what takes its card's Upgrade away and
    // sends the focus to the card instead.
    await projectCardOf(mainWindow, 'Older')
      .getByRole('button', { name: 'Upgrade Older' })
      .click();
    await upgradeDialog(mainWindow, 'Older')
      .getByRole('button', { name: 'Upgrade Project' })
      .click();
    await expect(
      mainWindow.getByText('Older upgraded', { exact: true })
    ).toBeVisible();
    await expect(
      projectCardOf(mainWindow, 'Older').getByRole('link')
    ).toBeFocused();

    // The next Project's dialog answers for itself: Cancel changed nothing, so
    // the focus goes back to the Upgrade it was opened from, which is still
    // there.
    const upgradeOther = projectCardOf(mainWindow, 'Other').getByRole(
      'button',
      { name: 'Upgrade Other' }
    );
    await upgradeOther.click();
    const dialog = upgradeDialog(mainWindow, 'Other');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
    await expect(upgradeOther).toBeFocused();
    expect(readProjectFile(testInfo, second.id)['coreVersion']).toBe('0.31.0');
  });

  test('says in the Upgrade dialog what stopped it, and leaves the Project exactly as it was', async ({
    electronApp,
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const older = await createProjectViaIpc(mainWindow, { name: 'Older' });
    saveProjectWithCoreVersion(testInfo, older.id, '0.31.0');
    await navigate(mainWindow, '#/projects');

    const refusals = [
      {
        type: 'Internal' as const,
        says: 'Nothing was upgraded, and this Project is exactly as it was. The Git repository could not be reached, so check your connection and try again.',
      },
      {
        type: 'Unauthorized' as const,
        says: 'Nothing was upgraded, and this Project is exactly as it was. The Git repository refused access, so ask whoever set up this Project.',
      },
      {
        type: 'UpgradeFailed' as const,
        says: 'Nothing was upgraded, and this Project is exactly as it was. Try again, and ask whoever set up this Project if it keeps failing.',
      },
      {
        type: 'Conflict' as const,
        // One file of the Project Core could not read with the schemas of this
        // version, which is the shape its own list of them comes in.
        cause: [
          {
            objectType: 'entry',
            id: '0f1d1b0b-6f0c-4a4e-8e6a-2b7f2e0f1a11',
            collectionId: '2a7f2e0f-1a11-4a4e-8e6a-0f1d1b0b6f0c',
            type: 'BadRequest',
            message: 'unreadable',
          },
        ],
        says: 'Nothing was upgraded, and this Project is exactly as it was. This version of elek.io Desktop cannot read some of its files, so report an issue under Help.',
      },
    ];

    for (const refusal of refusals) {
      await stubCoreRejectWithType(
        electronApp,
        'core:projects:upgrade',
        refusal.type,
        refusal.cause === undefined ? {} : { cause: refusal.cause }
      );
      await projectCardOf(mainWindow, 'Older')
        .getByRole('button', { name: 'Upgrade Older' })
        .click();
      const dialog = upgradeDialog(mainWindow, 'Older');
      await dialog.getByRole('button', { name: 'Upgrade Project' }).click();

      // The line above the buttons says that nothing was upgraded, then what
      // stopped it, and Upgrade Project stays, since the same press tries
      // again.
      await expect(dialog.getByRole('alert')).toHaveText(refusal.says);
      await expect(
        dialog.getByRole('button', { name: 'Upgrade Project' })
      ).toBeEnabled();
      // Neither Core's type nor its own message reaches the screen.
      await expect(dialog.getByText(refusal.type)).toBeHidden();
      await expect(errorScreenTitle(mainWindow)).toBeHidden();
      expect(readProjectFile(testInfo, older.id)['coreVersion']).toBe('0.31.0');

      await dismissDialog(mainWindow);
    }

    // A newer version in the Git repository takes the message about one in
    // place of that line, since what to do then is the update rather than
    // another press.
    await stubCoreRejectWithType(
      electronApp,
      'core:projects:upgrade',
      'VersionSkew',
      { reason: 'newer_core_version' }
    );
    await sendUpdateState(electronApp, {
      status: 'ready',
      version: '99.0.0',
      releaseNotes: null,
      isPasswordAsked: false,
    });
    await projectCardOf(mainWindow, 'Older')
      .getByRole('button', { name: 'Upgrade Older' })
      .click();
    const dialog = upgradeDialog(mainWindow, 'Older');
    await dialog.getByRole('button', { name: 'Upgrade Project' }).click();
    // The line stands first, because it is the one thing the editor who just
    // pressed Upgrade needs, and the message follows it.
    await expect(dialog.getByRole('alert')).toContainText(
      'Nothing was upgraded, and this Project is exactly as it was.'
    );
    await expect(dialog.getByRole('alert')).toContainText(
      'On another computer, a newer version of elek.io saved changes to this Project. Install the update, then upgrade this Project again.'
    );
    await expect(
      dialog.getByRole('button', { name: 'Install update' })
    ).toBeVisible();
    expect(readProjectFile(testInfo, older.id)['coreVersion']).toBe('0.31.0');
    await dismissDialog(mainWindow);

    // A failure of no type the dialog answers is unexpected, so it takes the
    // whole window to the error screen rather than becoming a line in the
    // dialog: nothing here is opted out of the boundary as a whole.
    await stubCoreReject(electronApp, 'core:projects:upgrade');
    await projectCardOf(mainWindow, 'Older')
      .getByRole('button', { name: 'Upgrade Older' })
      .click();
    await upgradeDialog(mainWindow, 'Older')
      .getByRole('button', { name: 'Upgrade Project' })
      .click();
    await expect(errorScreenTitle(mainWindow)).toBeVisible();
    await expect(upgradeDialog(mainWindow, 'Older')).toHaveCount(0);
  });

  test('keeps the upgrade on this computer where only a rule of the sync breaks', async ({
    mainWindow,
  }, testInfo) => {
    // A real upgrade of a real Project, with a Git repository to share it
    // with, which is minutes rather than seconds on the slowest runner.
    test.slow();
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow, { name: 'Older' });
    const collection = await createCollectionViaIpc(mainWindow, {
      projectId: project.id,
      fieldDefinitions: [textFieldDefinition(), referenceFieldDefinition()],
    });
    const target = await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({ en: 'Target' }),
        related: referenceValue(),
      },
    });
    await createEntryViaIpc(mainWindow, {
      projectId: project.id,
      collectionId: collection.id,
      values: {
        title: stringValue({ en: 'Source' }),
        related: referenceValue(target.id, collection.id),
      },
    });

    // A Git repository to share the upgrade with, which is what Core checks the
    // result against before it pushes.
    const remote = setupRemote(testInfo, {
      mirror: projectPathOf(testInfo, project.id),
    });
    await setRemoteOriginUrlViaIpc(mainWindow, {
      id: project.id,
      url: remote.url,
    });

    // The reference target deleted out of band, which Core's own delete would
    // never allow, so the tree the upgrade writes holds a reference that leads
    // nowhere.
    deleteFileInProject(
      testInfo,
      project.id,
      `collections/${collection.id}/${target.id}.json`
    );
    saveProjectWithCoreVersion(testInfo, project.id, '0.31.0');
    await navigate(mainWindow, '#/projects');

    await projectCardOf(mainWindow, 'Older')
      .getByRole('button', { name: 'Upgrade Older' })
      .click();
    await upgradeDialog(mainWindow, 'Older')
      .getByRole('button', { name: 'Upgrade Project' })
      .click();

    // The upgrade is in place and only sharing it was refused, so the dialog
    // says what the sync dialog says about the same check.
    const refused = mainWindow.getByRole('alertdialog', {
      name: 'Sync failed',
    });
    // A whole upgrade, the check of its result and a push stand between the
    // press and this dialog, which takes seconds on a slower computer, so the
    // wait is the test's own rather than the default of one assertion.
    await expect(refused).toBeVisible({ timeout: UPGRADE_RUNS });
    await expect(
      refused.getByText('Older was upgraded on this computer.')
    ).toBeVisible();
    await expect(
      refused.getByText(
        'Each field below points at an Entry or an Asset that no longer exists, because it was deleted here or on another computer. Open each Entry, choose something else or empty the field, then sync again.'
      )
    ).toBeVisible();
    // The Entry the upgrade left behind, which opens because the Project opens
    // in this version now.
    await expect(refused.getByRole('link', { name: 'Source' })).toBeVisible();
    await expect(
      refused.getByText(
        'Nothing was synced, and your changes stay on this computer.'
      )
    ).toBeVisible();
    await expect(refused.getByRole('button')).toHaveText(['Close']);
    expect(readProjectFile(testInfo, project.id)['coreVersion']).toBe('0.32.0');

    // The card joined the Projects that open, and the focus goes to it once
    // the dialog has had its say.
    await refused.getByRole('button', { name: 'Close' }).click();
    const card = projectCardOf(mainWindow, 'Older');
    await expect(card.getByRole('link')).toBeFocused();
    await expect(groupMessages(mainWindow)).toHaveCount(0);
  });

  test('keeps the upgrade on this computer where the Git repository refuses the push', async ({
    mainWindow,
  }, testInfo) => {
    // A real upgrade of a real Project, with a Git repository to share it
    // with, which is minutes rather than seconds on the slowest runner.
    test.slow();
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow, { name: 'Older' });
    const remote = setupRemote(testInfo, {
      mirror: projectPathOf(testInfo, project.id),
    });
    await setRemoteOriginUrlViaIpc(mainWindow, {
      id: project.id,
      url: remote.url,
    });

    // Core writes the upgrade, squash-merges it and tags it before it pushes,
    // so a Git repository that takes the fetch and refuses the push leaves the
    // Project upgraded on this computer and unshared.
    refusePushOnRemote(remote.path);
    saveProjectWithCoreVersion(testInfo, project.id, '0.31.0');
    await navigate(mainWindow, '#/projects');

    await projectCardOf(mainWindow, 'Older')
      .getByRole('button', { name: 'Upgrade Older' })
      .click();
    await upgradeDialog(mainWindow, 'Older')
      .getByRole('button', { name: 'Upgrade Project' })
      .click();

    // So the dialog says what the sync dialog says rather than that nothing
    // was upgraded, which the Project's own version on disk is what it reads.
    const refusedPush = mainWindow.getByRole('alertdialog', {
      name: 'Sync failed',
    });
    await expect(refusedPush).toBeVisible({ timeout: UPGRADE_RUNS });
    await expect(
      refusedPush.getByText('Older was upgraded on this computer.')
    ).toBeVisible();
    await expect(
      refusedPush.getByText(
        'Nothing was synced, and your changes stay on this computer.'
      )
    ).toBeVisible();
    await expect(refusedPush.getByText('Nothing was upgraded')).toHaveCount(0);
    await expect(refusedPush.getByRole('button')).toHaveText(['Close']);
    expect(readProjectFile(testInfo, project.id)['coreVersion']).toBe('0.32.0');

    // And the card joins the Projects that open, with the focus on it, so the
    // editor can sync from inside the Project rather than press an Upgrade
    // that answers that the Project is already upgraded.
    await refusedPush.getByRole('button', { name: 'Close' }).click();
    await expect(
      projectCardOf(mainWindow, 'Older').getByRole('link')
    ).toBeFocused();
    await expect(groupMessages(mainWindow)).toHaveCount(0);
  });

  test('is taken off this computer from its own card, with the dialog of the Settings', async ({
    mainWindow,
  }, testInfo) => {
    const { broken } = await arrangeEveryKind(mainWindow, testInfo);

    // Every card holds the same More menu, also the ones whose Settings are
    // out of reach.
    for (const name of ['Opens', 'Older', 'Newer']) {
      const menu = await openProjectCardMenu(mainWindow, name);
      await expect(
        menu.getByRole('menuitem', { name: 'Delete Project' })
      ).toBeVisible();
      await mainWindow.keyboard.press('Escape');
      await expect(menu).toBeHidden();
    }

    // The card of a Project whose name could not be read says "this Project"
    // in place of a name, in its menu and in the dialog it opens.
    await projectCardOf(mainWindow, "A Project that can't be read")
      .getByRole('button', { name: "More for a Project that can't be read" })
      .click();
    await mainWindow.getByRole('menuitem', { name: 'Delete Project' }).click();
    const confirm = mainWindow.getByRole('alertdialog');
    await expect(
      confirm.getByRole('heading', { name: 'Delete this Project?' })
    ).toBeVisible();
    // Where the Project syncs is exactly what could not be read, so the dialog
    // says only what goes, and never that this folder is the only copy.
    await expect(
      confirm.getByText('Its folder here goes, with everything in it.')
    ).toBeVisible();
    await expect(
      confirm.getByText(
        'elek.io Desktop could not read where this Project syncs, so its folder here may be its only copy.'
      )
    ).toBeVisible();
    await expect(
      confirm.getByText("Once deleted, it can't be brought back.")
    ).toHaveCount(0);

    // The delete goes through for a Project Core cannot read at all, the
    // dialog closes onto the Projects page, and the toast names what went.
    await confirmDialog(mainWindow, 'Delete Project');
    await expect(
      mainWindow.getByText('Project deleted', { exact: true })
    ).toBeVisible();
    await expect(
      projectCardOf(mainWindow, "A Project that can't be read")
    ).toHaveCount(0);
    await expect(mainWindow).toHaveURL(/#\/projects$/);
    expect((await listProjectsViaIpc(mainWindow)).total).toBe(3);
    expect(broken.id).not.toBe('');
  });

  test('leaves the focus on the next card, the page title, or the Welcome screen', async ({
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    await createProjectViaIpc(mainWindow, { name: 'Alpha' });
    await createProjectViaIpc(mainWindow, { name: 'Beta' });
    const older = await createProjectViaIpc(mainWindow, { name: 'Older' });
    saveProjectWithCoreVersion(testInfo, older.id, '0.31.0');
    await navigate(mainWindow, '#/projects');

    const deleteFromCard = async (name: string): Promise<void> => {
      const menu = await openProjectCardMenu(mainWindow, name);
      await menu.getByRole('menuitem', { name: 'Delete Project' }).click();
      await confirmDialog(mainWindow, 'Delete Project');
    };

    // The two cards that open, in the order the page draws them, since the
    // focus follows that order rather than the order they were made in. Only a
    // Project that opens draws a link, so the two of them are what the page
    // ends up with.
    const openCardLinks = mainWindow
      .getByRole('main')
      .locator('[data-slot="project-card"]')
      .getByRole('link');

    // Waited for, because `allInnerTexts` is one read of the DOM and no card is
    // there at all until `projects.list` has answered, which on a slow machine
    // is after the page head and the section are.
    await expect(openCardLinks).toHaveCount(2);

    const [first, second] = await openCardLinks.allInnerTexts();

    if (first === undefined || second === undefined) {
      throw new Error('The page draws fewer than two Projects that open');
    }

    // A card with a card after it leaves the focus on that one, which is the
    // link where the Project opens.
    await deleteFromCard(first);
    await expect(
      projectCardOf(mainWindow, second).getByRole('link')
    ).toBeFocused();

    // The last card of the last group leaves it on the page's own title, since
    // no card took its place.
    await deleteFromCard('Older');
    await expect(
      mainWindow.locator('h1[data-slot="page-title"]')
    ).toBeFocused();

    // And the last Project on this computer leaves the Welcome screen in place
    // of the whole page, head and all, so its own title takes the focus.
    await deleteFromCard(second);
    await expect(
      mainWindow.getByRole('heading', { name: 'Create your first Project' })
    ).toBeFocused();
  });

  test('downloads with its Upgrade where an older version saved it', async ({
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const older = await createProjectViaIpc(mainWindow, { name: 'Older' });
    saveProjectWithCoreVersion(testInfo, older.id, '0.31.0');
    const remote = setupRemote(testInfo, {
      mirror: projectPathOf(testInfo, older.id),
    });
    await deleteProjectViaIpc(mainWindow, { id: older.id, force: true });

    // Core keeps a Project an older version saved, so it downloads, and the
    // Projects page shows it among the ones that need an Upgrade rather than
    // among the ones that open.
    await navigate(mainWindow, '#/projects');
    await downloadProject(mainWindow, remote.url);
    await expect(
      projectCardOf(mainWindow, 'Older').getByRole('button', {
        name: 'Upgrade Older',
      })
    ).toBeVisible();
    await expect(groupMessages(mainWindow)).toHaveText([
      'An older version of elek.io saved 1 Project on this computer. Upgrade it to open it in this version.',
    ]);
    await expect(errorScreenTitle(mainWindow)).toBeHidden();
  });

  test('says above Download that a newer version saved the Project, and downloads nothing', async ({
    electronApp,
    mainWindow,
  }, testInfo) => {
    await setUserViaIpc(mainWindow);
    const newer = await createProjectViaIpc(mainWindow, { name: 'Newer' });
    saveProjectWithCoreVersion(testInfo, newer.id, '0.33.0');
    const remote = setupRemote(testInfo, {
      mirror: projectPathOf(testInfo, newer.id),
    });
    await deleteProjectViaIpc(mainWindow, { id: newer.id, force: true });

    // Core leaves nothing on this computer for a Project a newer version
    // saved, so the dialog stays open with the address and says what to do.
    await navigate(mainWindow, '#/projects');
    const dialog = await downloadProject(mainWindow, remote.url);
    await expect(dialog.getByRole('alert')).toContainText(
      'A newer version of elek.io saved this Project.'
    );
    await expect(
      dialog.getByRole('button', { name: 'Download' })
    ).toBeEnabled();
    await expect(errorScreenTitle(mainWindow)).toBeHidden();
    expect((await listProjectsViaIpc(mainWindow)).total).toBe(0);

    // Once an update is ready, the next step is this dialog's own: install it,
    // then download the Project again, since nothing of it is on this computer.
    await sendUpdateState(electronApp, {
      status: 'ready',
      version: '99.0.0',
      releaseNotes: null,
      isPasswordAsked: false,
    });
    await expect(dialog.getByRole('alert')).toContainText(
      'A newer version of elek.io saved this Project. Install the update, then download it again.'
    );
    await expect(
      dialog.getByRole('button', { name: 'Install update' })
    ).toBeVisible();
  });
});
