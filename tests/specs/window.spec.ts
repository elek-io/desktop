import { expect } from '@playwright/test';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

import { colors } from '@elek-io/branding';

import { test } from '../fixtures/electronApp.js';
import { makeTempFile, pngBytes } from '../helpers/asset.js';
import { readAppSource } from '../helpers/checks.js';
import { contrastRatio, parseColor, toBytes } from '../helpers/color.js';
import { navigate } from '../helpers/navigation.js';
import { createProjectViaIpc } from '../helpers/project.js';
import {
  appWordsIn,
  DIALOGS_THE_APP_DRAWS,
  dialogsOf,
  namesOfEveryDialogStop,
  readTheAppIn,
  ROUTES_NO_WALK_OF_A_PROJECT_OPENS,
  routesOfEveryStop,
  screensOf,
  seedTheApp,
  WALKED_ASSET_FILE,
  type Walk,
} from '../helpers/screens.js';
import { setTheme } from '../helpers/theme.js';
import { navigateToFirstStart, setUserViaIpc } from '../helpers/user.js';
import {
  HEADER_BAR_HEIGHT,
  layoutFaultsIn,
  MINIMUM_WINDOW_SIZE,
  recordedTitleBarOverlays,
  recordTitleBarOverlay,
  resizeWindow,
  setWindowTheme,
  waitForLayout,
  WINDOW_CONTROLS_BAR_HEIGHT,
  windowButtonPosition,
  windowMinimumSize,
} from '../helpers/window.js';

/**
 * The window itself: the size it refuses to go below, the two bars of its
 * header, and the one channel its title bar overlay follows the theme through.
 *
 * It is also where every screen and every dialog is held to that size, in both
 * languages, by walking the list in `tests/helpers/screens.ts`. What each
 * screen does beyond holding together there is its own spec's.
 */
test.describe('The window', () => {
  test('cannot be made smaller than the smallest size it supports', async ({
    electronApp,
    mainWindow,
  }) => {
    expect(await windowMinimumSize(electronApp)).toEqual(MINIMUM_WINDOW_SIZE);

    // Electron enforces it, so asking for less gives the minimum back rather
    // than a window the layout cannot hold. `resizeWindow` answers the size
    // the window settled at.
    expect(
      await resizeWindow(electronApp, mainWindow, { width: 800, height: 400 })
    ).toEqual(MINIMUM_WINDOW_SIZE);
  });

  // The two languages the app is read in, each walked in one of the two themes,
  // so the suite holds every screen and every dialog to the smallest window in
  // both languages without walking each of them four times. The probe in
  // `minimum-window-probe.spec.ts` is what walks every pair of the two.
  const walked = [
    { language: 'en', theme: 'light' },
    { language: 'de', theme: 'dark' },
  ] as const;

  for (const { language, theme } of walked) {
    for (const [what, stopsOf] of [
      ['screen', screensOf],
      ['dialog', dialogsOf],
    ] as const) {
      test(`holds every ${what} at the smallest size, in ${language}`, async ({
        electronApp,
        mainWindow,
      }, testInfo) => {
        // One pass over the whole app, which is more than a test's own budget.
        test.slow();
        const seed = await seedTheApp(
          mainWindow,
          makeTempFile(testInfo, WALKED_ASSET_FILE, pngBytes)
        );
        await readTheAppIn(mainWindow, language);
        await setTheme(mainWindow, theme);
        const walk: Walk = {
          app: electronApp,
          page: mainWindow,
          seed,
          language,
          say: await appWordsIn(language),
        };

        for (const stop of stopsOf(seed)) {
          await stop.reach(walk);
          await resizeWindow(electronApp, mainWindow, MINIMUM_WINDOW_SIZE);
          await waitForLayout(mainWindow);

          // Nothing collides or runs out of its box, and a cut title ends in
          // an ellipsis, which is what the design asks of every screen at the
          // size it names.
          expect(
            await layoutFaultsIn(mainWindow),
            `${stop.name} in ${language}`
          ).toEqual([]);
        }
      });
    }
  }

  test('keeps what a control draws inside the control at the smallest size', async ({
    electronApp,
    mainWindow,
  }, testInfo) => {
    // The three parts the design draws inside a control of its own, each of
    // which stood outside the box that draws it before this was read: the icon
    // of a Project's state line in its lead column, the addon beside a slug's
    // input in its input group, and the box a chosen radio button's dot is
    // centered in. None of them is cut, because each of those boxes shows what
    // stands outside it, so the walks cannot read them.
    const seed = await seedTheApp(
      mainWindow,
      makeTempFile(testInfo, WALKED_ASSET_FILE, pngBytes)
    );
    await navigate(
      mainWindow,
      `#/projects/${seed.project.id}/collections/${seed.collection.id}/${seed.entry.id}/update`
    );
    await expect(
      mainWindow.locator('[data-slot="radio-group-item"]').first()
    ).toBeVisible();
    await resizeWindow(electronApp, mainWindow, MINIMUM_WINDOW_SIZE);
    await waitForLayout(mainWindow);

    const held = await mainWindow.evaluate(() => {
      /** How far what a control draws stands outside the box that draws it. */
      const outside = (
        holder: string,
        part: string
      ): { sideways: number; upAndDown: number } => {
        const box = document.querySelector(holder);
        const drawn = box?.querySelector(part) ?? null;
        if (box === null || drawn === null) {
          throw new Error(`${holder} draws no ${part}`);
        }
        const style = getComputedStyle(box);
        const outer = box.getBoundingClientRect();
        // The padding box, which is what a box holds what it draws in.
        const left = outer.left + parseFloat(style.borderLeftWidth);
        const top = outer.top + parseFloat(style.borderTopWidth);
        const rect = drawn.getBoundingClientRect();

        return {
          sideways: Math.max(
            left - rect.left,
            rect.right - (left + box.clientWidth)
          ),
          upAndDown: Math.max(
            top - rect.top,
            rect.bottom - (top + box.clientHeight)
          ),
        };
      };

      return {
        stateIcon: outside(
          '[data-slot="sidebar"] [data-slot="project-state-line"] > span',
          'svg'
        ),
        slugAddon: outside(
          '[data-slot="input-group"]',
          '[data-slot="input-group-addon"]'
        ),
        radioDot: outside(
          '[data-slot="radio-group-item"]',
          '[data-slot="radio-group-indicator"]'
        ),
      };
    });

    // Softly, so a run names every part that stands outside its control rather
    // than the first of them.
    for (const [what, how] of Object.entries(held)) {
      expect.soft(how.sideways, what).toBeLessThanOrEqual(1);
      expect.soft(how.upAndDown, what).toBeLessThanOrEqual(1);
    }
  });

  test('walks every dialog the app draws, at the smallest size', async () => {
    // A dialog stands on the route of the screen it opens on, so the route
    // check above cannot catch one that no walk opens. Read off the places the
    // app writes a dialog instead, so one added to the app fails this until a
    // stop opens it.
    const renderer = path.resolve(import.meta.dirname, '../../src/renderer');
    const drawn: string[] = [];
    const walk = async (folder: string): Promise<void> => {
      for (const entry of await readdir(folder, { withFileTypes: true })) {
        const inside = path.join(folder, entry.name);
        if (entry.isDirectory()) {
          // `ui/` holds the dialog itself rather than one the app draws.
          if (entry.name !== 'ui') {
            await walk(inside);
          }
          continue;
        }
        if (entry.name.endsWith('.tsx') === false) {
          continue;
        }
        // Only a probe file a spec beside this one took away again is read as
        // empty. Any other file that cannot be read fails this walk, see
        // tests/helpers/checks.ts.
        const source = await readAppSource(inside);
        const written = source.split(/<(?:Alert)?DialogContent/u).length;
        for (let which = 1; which < written; which++) {
          drawn.push(
            `${path
              .relative(path.resolve(import.meta.dirname, '../..'), inside)
              .split(path.sep)
              .join('/')}#${String(which)}`
          );
        }
      }
    };
    await walk(renderer);
    // A floor, so a walk that read nothing fails rather than passing on an
    // empty list. Well below what the app draws, since one dialog can stand
    // for several screens: the two of every delete are written once and the
    // Entry, the Asset, the Collection and the Component all pass through
    // them.
    expect(drawn.length).toBeGreaterThan(15);

    // Every dialog the app draws stands in the list, and nothing stands in it
    // that the app no longer draws.
    const listed = Object.keys(DIALOGS_THE_APP_DRAWS);
    expect(drawn.filter((one) => listed.includes(one) === false)).toEqual([]);
    expect(listed.filter((one) => drawn.includes(one) === false)).toEqual([]);

    // And each of them names a stop a walk opens.
    const opened = namesOfEveryDialogStop();
    expect(
      Object.values(DIALOGS_THE_APP_DRAWS).filter(
        (stop) => opened.includes(stop) === false
      )
    ).toEqual([]);
  });

  test("keeps a German slug in its input and a Component's title readable at the smallest size", async ({
    electronApp,
    mainWindow,
  }, testInfo) => {
    test.slow();
    const seed = await seedTheApp(
      mainWindow,
      makeTempFile(testInfo, WALKED_ASSET_FILE, pngBytes)
    );
    await readTheAppIn(mainWindow, 'de');
    const say = await appWordsIn('de');

    // The Entry in German, whose slug is the longest Value any field of it
    // holds.
    await navigate(
      mainWindow,
      `#/projects/${seed.project.id}/collections/${seed.collection.id}/${seed.entry.id}/update?language=de`
    );
    await expect(
      mainWindow.getByRole('heading', { level: 1, name: /Zwei Hallen/u })
    ).toBeVisible();
    await resizeWindow(electronApp, mainWindow, MINIMUM_WINDOW_SIZE);
    await waitForLayout(mainWindow);

    const slug = await mainWindow.evaluate(() => {
      const input = document.querySelector(
        '[data-slot="input-group"] [data-slot="input-group-control"]'
      );
      const group = input?.closest('[data-slot="input-group"]') ?? null;
      const field = group?.closest('[data-slot="field"]') ?? null;
      if (input === null || group === null || field === null) {
        throw new Error('The Entry draws no slug inside an input group');
      }
      const boxOf = (
        element: ProbedElement
      ): { left: number; right: number; height: number } => {
        const box = element.getBoundingClientRect();
        return { left: box.left, right: box.right, height: box.height };
      };

      return {
        input: boxOf(input),
        group: boxOf(group),
        field: boxOf(field),
      };
    });

    // The slug stands in its input, on one line of a control's own height,
    // inside the group that draws the border around it, inside its field.
    expect(slug.group.height).toBe(32);
    expect(slug.input.left).toBeGreaterThanOrEqual(slug.group.left);
    expect(slug.input.right).toBeLessThanOrEqual(slug.group.right);
    expect(slug.group.left).toBeGreaterThanOrEqual(slug.field.left);
    expect(slug.group.right).toBeLessThanOrEqual(slug.field.right);

    /**
     * The words of the screen's own title, how the box they stand in holds
     * them, and how much of the head's room that box took.
     *
     * The box is the heading where it holds nothing else, and the first box
     * inside it where it does, which is how a page head draws a count beside
     * the title.
     */
    const titleOfTheScreen = async (): Promise<{
      words: string;
      ends: string;
      room: number;
      beside: number;
    }> =>
      mainWindow.evaluate(() => {
        // The head that holds the title, which is the main area's rather than
        // the head of a list beside it.
        const heading = document.querySelector('[data-slot="pane-head"] h1');
        const head = heading?.closest('[data-slot="pane-head"]') ?? null;
        if (heading === null || head === null) {
          throw new Error('The screen draws no title');
        }
        const box = heading.querySelector('span') ?? heading;

        return {
          words: (box.textContent ?? '').trim(),
          ends: getComputedStyle(box).textOverflow,
          room: box.getBoundingClientRect().width,
          beside: Array.from(head.querySelectorAll(':scope > *'))
            .filter(
              (part) => part !== heading && part.querySelector('h1') === null
            )
            .reduce(
              (wide, part) => wide + part.getBoundingClientRect().width,
              0
            ),
        };
      });

    // The settings of a Component, whose title says which Component they are
    // about and which stands beside the screen's own buttons.
    await navigate(
      mainWindow,
      `#/projects/${seed.project.id}/components/${seed.component.id}`
    );
    await expect(
      mainWindow.getByRole('heading', {
        level: 1,
        name: say('Settings of the {name} Component', { name: 'Teaser' }),
      })
    ).toBeVisible();
    await resizeWindow(electronApp, mainWindow, MINIMUM_WINDOW_SIZE);
    await waitForLayout(mainWindow);
    const settings = await titleOfTheScreen();

    // The title says which Component the settings are about and keeps more of
    // the head than everything beside it put together, so it reads as a
    // sentence rather than being cut after a few letters, and where the room
    // does run out it ends in an ellipsis.
    expect(settings.words).toBe(
      say('Settings of the {name} Component', { name: 'Teaser' })
    );
    expect(settings.room).toBeGreaterThan(settings.beside);
    expect(settings.ends).toBe('ellipsis');
  });

  test('walks every route the app has, at the smallest size', async () => {
    // Read off the router's own tree rather than listed here a second time, so
    // a route added to the app fails this until a walk opens it or it is put
    // down as one no walk of a Project opens.
    const tree = await readFile(
      path.resolve(import.meta.dirname, '../../src/renderer/routeTree.gen.ts'),
      'utf8'
    );
    const byId = tree.split('export interface FileRoutesById {')[1] ?? '';
    const routes = Array.from(
      (byId.split('\n}')[0] ?? '').matchAll(/^ {2}(?:'([^']+)'|(__root__)):/gmu)
    ).map((line) => line[1] ?? line[2] ?? '');
    expect(routes.length).toBeGreaterThan(20);

    const opened = new Set([
      ...routesOfEveryStop(),
      ...Object.keys(ROUTES_NO_WALK_OF_A_PROJECT_OPENS),
    ]);

    // Every route is either walked or put down as one no walk opens.
    expect(routes.filter((route) => opened.has(route) === false)).toEqual([]);
    // And nothing is listed that the router no longer has, so a renamed route
    // fails here rather than leaving a walk pointing at nothing.
    expect(
      Array.from(opened).filter((route) => routes.includes(route) === false)
    ).toEqual([]);
  });

  test('keeps the Profile inside it at the smallest size', async ({
    electronApp,
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    await navigate(mainWindow, '#/user/profile');
    await resizeWindow(electronApp, mainWindow, MINIMUM_WINDOW_SIZE);
    await expect(
      mainWindow.getByRole('heading', { name: 'Profile' })
    ).toBeVisible();

    // The form is centered on the panel and scrolls inside its own pane, so a
    // window at the smallest size it supports cuts off neither its head nor
    // its Save.
    const measured = await mainWindow.evaluate(() => {
      const form = document.querySelector('form');
      const scroller = form?.closest('main');

      if (form === null || scroller === null || scroller === undefined) {
        throw new Error('The Profile has no form inside a pane that scrolls');
      }

      return {
        viewport: { width: window.innerWidth, height: window.innerHeight },
        document: {
          width: document.documentElement.scrollWidth,
          height: document.documentElement.scrollHeight,
        },
        scrolls: getComputedStyle(scroller).overflowY,
        reachable:
          scroller.scrollHeight <= scroller.clientHeight ||
          form.getBoundingClientRect().height < scroller.scrollHeight,
      };
    });

    expect(measured.document).toEqual({
      width: measured.viewport.width,
      height: measured.viewport.height,
    });
    expect(measured.scrolls).toBe('auto');
    expect(measured.reachable).toBe(true);
  });

  for (const { language, theme } of walked) {
    test(`keeps the Welcome screen inside it at the smallest size, in ${language}`, async ({
      electronApp,
      mainWindow,
    }) => {
      // A User but no Project, which is the one state the Projects page is the
      // Welcome screen in, so the walk above passes it with a Project seeded.
      await readTheAppIn(mainWindow, language);
      await setTheme(mainWindow, theme);
      await navigate(mainWindow, '#/projects');
      const say = await appWordsIn(language);
      await expect(
        mainWindow.getByText(say('Create your first Project'))
      ).toBeVisible();
      await resizeWindow(electronApp, mainWindow, MINIMUM_WINDOW_SIZE);
      await waitForLayout(mainWindow);
      expect(await layoutFaultsIn(mainWindow), language).toEqual([]);

      const measured = await mainWindow.evaluate(() => {
        // The empty state is the gradient's pane itself, which it takes over
        // as the screen's own main landmark.
        const pane = document.querySelector('main[data-slot="empty"]');
        const notes = document.querySelector('[data-slot="welcome-notes"]');

        if (pane === null || notes === null) {
          throw new Error('The Welcome screen has no gradient or no notes');
        }

        return {
          viewport: { width: window.innerWidth, height: window.innerHeight },
          document: {
            width: document.documentElement.scrollWidth,
            height: document.documentElement.scrollHeight,
          },
          pane: { scroll: pane.scrollHeight, shown: pane.clientHeight },
          notesBottom: Math.round(notes.getBoundingClientRect().bottom),
        };
      });

      // Nothing clips the window itself.
      expect(measured.document).toEqual({
        width: measured.viewport.width,
        height: measured.viewport.height,
      });
      // The whole screen fits without the gradient's pane scrolling, the mark,
      // the title, the sentence, both actions and the three notes together.
      expect(measured.pane.scroll).toBe(measured.pane.shown);
      expect(measured.notesBottom).toBeLessThanOrEqual(
        measured.viewport.height
      );
    });

    test(`keeps an account page inside it at the smallest size, in ${language}`, async ({
      electronApp,
      mainWindow,
    }) => {
      // Both account pages: ci's column of 360 px alone on the panel, with its
      // title above it and its links below. Sign in fits this window and
      // Create account does not, so the two cover a column the pane centers
      // and one it scrolls over. Neither needs elek.io Cloud to be drawn, only
      // a User to reach them from.
      await readTheAppIn(mainWindow, language);
      await setTheme(mainWindow, theme);
      const say = await appWordsIn(language);

      for (const { hash, heading } of [
        { hash: '#/projects/sign-in', heading: 'Sign in to elek.io Cloud' },
        {
          hash: '#/projects/create-account',
          heading: 'Create an elek.io Cloud account',
        },
      ]) {
        await navigate(mainWindow, hash);
        await expect(
          mainWindow.getByRole('heading', { name: say(heading) })
        ).toBeVisible();
        await resizeWindow(electronApp, mainWindow, MINIMUM_WINDOW_SIZE);
        await waitForLayout(mainWindow);
        expect(
          await layoutFaultsIn(mainWindow),
          `${hash} in ${language}`
        ).toEqual([]);

        const measured = await mainWindow.evaluate(() => {
          const form = document.querySelector('form');
          const scroller = form?.closest('main');
          // The column itself, which is the one box the pane holds, rather
          // than the form inside it: the title and the links are in there too.
          const column = scroller?.querySelector(':scope > div');

          if (
            form === null ||
            scroller === null ||
            scroller === undefined ||
            column === null ||
            column === undefined
          ) {
            throw new Error('the page has no form inside a pane that scrolls');
          }

          // Where the column sits inside what the pane can scroll over, read
          // from the top of that content rather than from the window. A column
          // centered with `justify-content` instead of an auto margin starts
          // above the scroll origin once it is taller than the pane, and
          // nothing can scroll back up to it.
          scroller.scrollTop = 0;
          const top =
            column.getBoundingClientRect().top -
            scroller.getBoundingClientRect().top;

          return {
            viewport: { width: window.innerWidth, height: window.innerHeight },
            document: {
              width: document.documentElement.scrollWidth,
              height: document.documentElement.scrollHeight,
            },
            scrolls: getComputedStyle(scroller).overflowY,
            columnTop: Math.round(top),
            columnBottom: Math.round(
              top + column.getBoundingClientRect().height
            ),
            scrollHeight: scroller.scrollHeight,
          };
        });

        // Nothing clips the window itself, and the pane scrolls where the form
        // and its lead need more than the window is high, so neither the title
        // above the form nor the links below it is out of reach.
        expect(measured.document, `${hash} in ${language}`).toEqual({
          width: measured.viewport.width,
          height: measured.viewport.height,
        });
        expect(measured.scrolls).toBe('auto');
        expect(
          measured.columnTop,
          `${hash} in ${language}`
        ).toBeGreaterThanOrEqual(0);
        expect(
          measured.columnBottom,
          `${hash} in ${language}`
        ).toBeLessThanOrEqual(measured.scrollHeight);
      }
    });

    test(`keeps the first start inside it at the smallest size, in ${language}`, async ({
      electronApp,
      mainWindow,
    }) => {
      // No User on purpose: the first start is the one screen that stands
      // before one exists, so no other test reaches it. The language comes
      // from the computer then, which the window's own theme does too.
      await setTheme(mainWindow, theme);
      await navigateToFirstStart(mainWindow);
      await resizeWindow(electronApp, mainWindow, MINIMUM_WINDOW_SIZE);
      await waitForLayout(mainWindow);
      expect(await layoutFaultsIn(mainWindow), language).toEqual([]);

      const measured = await mainWindow.evaluate(() => {
        const card = document.querySelector('.on-plate');

        if (card === null) {
          throw new Error('The first start has no card');
        }
        const rect = card.getBoundingClientRect();

        return {
          viewport: { width: window.innerWidth, height: window.innerHeight },
          document: {
            width: document.documentElement.scrollWidth,
            height: document.documentElement.scrollHeight,
          },
          card: {
            right: Math.round(rect.right),
            bottom: Math.round(rect.bottom),
          },
        };
      });

      // Nothing clips the window itself: the gradient's pane scrolls inside it
      // where the card and its lead need more than the window is high.
      expect(measured.document).toEqual({
        width: measured.viewport.width,
        height: measured.viewport.height,
      });
      expect(measured.card.right).toBeLessThanOrEqual(measured.viewport.width);
    });
  }

  test('inset the main panel on the ground, with the header in two bars', async ({
    electronApp,
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    await navigate(mainWindow, `#/projects/${project.id}/dashboard`);
    await resizeWindow(electronApp, mainWindow, MINIMUM_WINDOW_SIZE);

    const measured = await mainWindow.evaluate(() => {
      const rect = (
        selector: string
      ): { x: number; y: number; width: number; height: number } => {
        const element = document.querySelector(selector);
        if (element === null) {
          throw new Error(`Nothing matches ${selector}`);
        }
        const box = element.getBoundingClientRect();
        return {
          x: Math.round(box.x),
          y: Math.round(box.y),
          width: Math.round(box.width),
          height: Math.round(box.height),
        };
      };
      const background = (selector: string): string => {
        const element = document.querySelector(selector);
        if (element === null) {
          throw new Error(`Nothing matches ${selector}`);
        }
        return getComputedStyle(element).backgroundColor;
      };

      return {
        viewport: { width: window.innerWidth, height: window.innerHeight },
        header: rect('header'),
        controlsBar: rect('header > .window-draggable-area'),
        panel: rect('[data-slot="panel"]'),
        panelRadius: getComputedStyle(
          document.querySelector('[data-slot="panel"]')!
        ).getPropertyValue('border-top-left-radius'),
        sidebar: rect('[data-slot="sidebar"]'),
        ground: background('body'),
        panelSurface: background('[data-slot="panel"]'),
      };
    });

    // Two bars: the window controls get one of their own, as high on every
    // system, and the header below it is the same everywhere.
    expect(measured.controlsBar.height).toBe(WINDOW_CONTROLS_BAR_HEIGHT);
    expect(measured.controlsBar.width).toBe(measured.viewport.width);
    expect(measured.header.height).toBe(
      WINDOW_CONTROLS_BAR_HEIGHT + HEADER_BAR_HEIGHT
    );

    // The panel starts below both bars, sits 8 px from the window's right and
    // bottom edges and has 12 px corners. Its left edge is where the sidebar
    // ends, whose own padding is the gap.
    expect(measured.panel.y).toBe(measured.header.height);
    expect(
      measured.viewport.width - (measured.panel.x + measured.panel.width)
    ).toBe(8);
    expect(
      measured.viewport.height - (measured.panel.y + measured.panel.height)
    ).toBe(8);
    expect(measured.panelRadius).toBe('12px');
    expect(measured.panel.x).toBe(measured.sidebar.width);

    // The sidebar is the 248 px ci's Sidebar rule gives it, the gap to the
    // panel included, which is its own padding.
    expect(measured.sidebar.width).toBe(248);

    // The panel is a surface on the ground, not the ground itself, and the
    // lighter of the two in both themes. Measured as the contrast each reaches
    // against black, which is higher the lighter a color is.
    const black = { r: 0, g: 0, b: 0, a: 1 };
    expect(
      contrastRatio(parseColor(measured.panelSurface), black)
    ).toBeGreaterThan(contrastRatio(parseColor(measured.ground), black));
  });

  test('keeps the panel the lighter surface in both themes', async ({
    electronApp,
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);
    await navigate(mainWindow, `#/projects/${project.id}/dashboard`);

    const black = { r: 0, g: 0, b: 0, a: 1 };

    for (const theme of ['light', 'dark'] as const) {
      // setTheme reloads the renderer, so the route is set again after it.
      await setTheme(mainWindow, theme);
      await navigate(mainWindow, `#/projects/${project.id}/dashboard`);
      await resizeWindow(electronApp, mainWindow, MINIMUM_WINDOW_SIZE);

      // Waited for, because the read below takes the panel in one go and the
      // theme reloaded the renderer, so the panel can still be on its way.
      await expect(mainWindow.locator('[data-slot="panel"]')).toBeVisible();

      const surfaces = await mainWindow.evaluate(() => {
        const background = (selector: string): string => {
          const element = document.querySelector(selector);
          if (element === null) {
            throw new Error(`Nothing matches ${selector}`);
          }
          return getComputedStyle(element).backgroundColor;
        };

        return {
          ground: background('body'),
          panel: background('[data-slot="panel"]'),
        };
      });

      expect(
        contrastRatio(parseColor(surfaces.panel), black),
        `the panel is lighter than the ground in ${theme} mode`
      ).toBeGreaterThan(contrastRatio(parseColor(surfaces.ground), black));
    }
  });

  test('divides its panes with a rule that stops short of its edges', async ({
    electronApp,
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    const project = await createProjectViaIpc(mainWindow);

    // The History splits the panel into the list of changes and what it opens,
    // which is two panes with one divider between them.
    await navigate(mainWindow, `#/projects/${project.id}/history`);
    await resizeWindow(electronApp, mainWindow, MINIMUM_WINDOW_SIZE);

    const measured = await mainWindow.evaluate(() => {
      const panes = Array.from(
        document.querySelectorAll('[data-slot="panes"] > [data-slot="pane"]')
      );

      return {
        count: panes.length,
        dividers: panes.map((pane) => {
          const divider = getComputedStyle(pane, '::before');
          return {
            display: divider.display,
            width: divider.width,
            color: divider.backgroundColor,
            top: divider.top,
            bottom: divider.bottom,
          };
        }),
        border: getComputedStyle(document.documentElement).getPropertyValue(
          '--color-border'
        ),
      };
    });

    expect(measured.count).toBe(2);

    // The first pane draws none: a divider belongs between two panes.
    expect(measured.dividers[0]?.display).toBe('none');

    // The second draws a hairline rule in the border color, 8 px short of the
    // panel's top and bottom, which is the rule a row's own rule ends on.
    const divider = measured.dividers[1];
    expect(divider?.display).toBe('block');
    expect(divider?.width).toBe('1px');
    expect(divider?.top).toBe('8px');
    expect(divider?.bottom).toBe('8px');
    expect(toBytes(parseColor(divider?.color ?? ''))).toEqual(
      toBytes(parseColor(measured.border))
    );
  });

  test('leaves the window controls bar to the system, as high as it draws it', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);

    // Waited for through a locator, which retries until the bar is there.
    // `#app` is empty until React renders, and the IPC round trip above waits
    // only for the main process to answer, so the one-shot read below can
    // otherwise land before the header has mounted.
    await expect(
      mainWindow.locator('header > .window-draggable-area')
    ).toBeAttached();

    const bar = await mainWindow.evaluate(() => {
      const element = document.querySelector('header > .window-draggable-area');
      if (element === null) {
        throw new Error('The header has no window controls bar');
      }
      const overlay = navigator.windowControlsOverlay;

      return {
        controls: element.querySelectorAll('a, button').length,
        appRegion: getComputedStyle(element).getPropertyValue('app-region'),
        overlayHeight:
          overlay?.visible === true
            ? overlay.getTitlebarAreaRect().height
            : null,
      };
    });

    // Nothing of the app is in it, so the controls the system draws there have
    // it to themselves and the whole bar moves the window.
    expect(bar.controls).toBe(0);
    expect(bar.appRegion).toBe('drag');

    // Where the system draws the controls into an overlay, which is Windows
    // and Linux, it is as high as the bar the app left it. macOS draws its
    // traffic lights instead, which the group below places.
    if (bar.overlayHeight !== null) {
      expect(bar.overlayHeight).toBe(WINDOW_CONTROLS_BAR_HEIGHT);
    }
  });

  // Only macOS draws traffic lights, and only there does Electron answer a
  // custom position. Windows and Linux get the overlay instead, whose height
  // the bar above is measured against. Skipped for the whole group, so no app
  // is launched for it where it does not apply.
  test.describe('on macOS', () => {
    test.skip(
      process.platform !== 'darwin',
      'Only macOS draws the traffic lights'
    );

    test('places the traffic lights where the design draws them', async ({
      electronApp,
      mainWindow,
    }) => {
      // The window has to be open before it has buttons to place, and
      // `mainWindow` is what waits for it. It is also what keeps the app
      // closable: quitting it while its first window is still coming up
      // leaves the process running, and the fixture's teardown then waits for
      // an app that never exits.
      await expect(mainWindow.locator('header')).toBeAttached();

      // 16 px in, and centered in the 32 px bar: the buttons are 12 px, so
      // 10 px down.
      expect(await windowButtonPosition(electronApp)).toEqual({ x: 16, y: 10 });
    });
  });

  test('colors the window controls with the theme it is given', async ({
    electronApp,
    mainWindow,
  }) => {
    // The renderer tells the main process which theme it resolved to as soon
    // as it mounts, so the recorder starts after that one call and reads only
    // what the two below add.
    await expect(
      mainWindow.locator('header > .window-draggable-area')
    ).toBeAttached();
    await recordTitleBarOverlay(electronApp);

    await setWindowTheme(mainWindow, 'light');
    const afterLight = (await recordedTitleBarOverlays(electronApp)).at(-1);
    await setWindowTheme(mainWindow, 'dark');
    const afterDark = (await recordedTitleBarOverlays(electronApp)).at(-1);

    // macOS has no overlay to restyle, so the channel sets nothing there and
    // the traffic lights stay the system's own.
    if (process.platform === 'darwin') {
      expect(await recordedTitleBarOverlays(electronApp)).toEqual([]);
      return;
    }

    // The ground the header sits on and the text color on it, read from the
    // brand package rather than written out, and the height of the bar the app
    // left the controls.
    expect(afterLight).toEqual({
      color: colors.light.sidebar.hex,
      symbolColor: colors.light.foreground.hex,
      height: WINDOW_CONTROLS_BAR_HEIGHT,
    });
    expect(afterDark).toEqual({
      color: colors.dark.sidebar.hex,
      symbolColor: colors.dark.foreground.hex,
      height: WINDOW_CONTROLS_BAR_HEIGHT,
    });
  });

  test('takes the theme for its title bar overlay and nothing else', async ({
    mainWindow,
  }) => {
    // The two the channel is for.
    expect((await setWindowTheme(mainWindow, 'light')).accepted).toBe(true);
    expect((await setWindowTheme(mainWindow, 'dark')).accepted).toBe(true);

    // Everything else is refused in the main process, so neither a color nor a
    // window option can reach Electron through it. The neighbors of the two
    // names are in here on purpose: the third theme the app itself knows, the
    // other casing, and each shape that wraps a valid value.
    for (const refused of [
      'system',
      '',
      'Light',
      'DARK',
      ' dark',
      'light dark',
      null,
      undefined,
      0,
      true,
      ['dark'],
      { theme: 'dark' },
      { color: '#ffffff', symbolColor: '#000000' },
      { width: 1, height: 1 },
    ]) {
      const answer = await setWindowTheme(mainWindow, refused);
      const what = `${String(JSON.stringify(refused))} must be refused`;

      expect(answer.accepted, what).toBe(false);
      // Refused by the parse, which is the only thing between the renderer and
      // Electron here. A channel that stopped parsing would still reject some
      // of these, by tripping over them further in.
      expect(answer.message, what).toContain(
        'Refused to set a title bar theme'
      );
    }
  });
});
