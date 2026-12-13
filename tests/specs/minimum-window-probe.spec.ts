import {
  type ElectronApplication,
  type Page,
  type TestInfo,
} from '@playwright/test';

import { test } from '../fixtures/electronApp.js';
import { makeTempFile, pngBytes } from '../helpers/asset.js';
import {
  appWordsIn,
  dialogsOf,
  readTheAppIn,
  screensOf,
  seedTheApp,
  WALKED_ASSET_FILE,
  type AppLanguage,
  type Seed,
} from '../helpers/screens.js';
import { setTheme } from '../helpers/theme.js';
import {
  layoutFaultsIn,
  MINIMUM_WINDOW_SIZE,
  resizeWindow,
  waitForLayout,
} from '../helpers/window.js';

/**
 * The probe that measures the smallest window every screen of elek.io Desktop
 * holds.
 *
 * It is no guard, so it stays out of the suite: it walks every screen in both
 * languages and both themes at one size after another, which takes longer than
 * any test should, and what it answers is a number for the design rather than a
 * pass or a fail. Run it on its own when the design asks for the minimum again:
 *
 * ```sh
 * MINIMUM_WINDOW_PROBE=1 pnpm exec playwright test minimum-window-probe
 * ```
 *
 * `window.spec.ts` is what holds the app to the size this answers, by walking
 * the same list of screens at the minimum on every run.
 */

/** How far down the probe steps, as the design measures the window. */
const STEP = 8;

/**
 * How far down each side is tried.
 *
 * As low as the lowest a laptop screen the design names leaves: 1366 by 768 px
 * at a display scaling of 200% is 683 by 384 px, the smallest of them, and
 * nobody has a window lower or narrower than their screen. A side that reaches
 * this has no size at which a screen stops holding, which is an answer of its
 * own.
 */
const FLOOR = { width: 680, height: 384 };

/** Where a walk stands, which every line of the probe's report names. */
interface At {
  language: AppLanguage;
  theme: 'light' | 'dark';
  size: { width: number; height: number };
}

test.describe('The smallest window every screen holds', () => {
  test.skip(
    process.env['MINIMUM_WINDOW_PROBE'] === undefined,
    'The probe runs on its own, not in the suite. See the comment at the top of this file.'
  );

  // A measurement rather than a test, so it is given the room to walk every
  // screen at one size after another, all the way to the floor below.
  test.beforeEach(() => {
    test.setTimeout(4 * 60 * 60 * 1000);
  });

  test('lists what no screen holds at the size the design names', async ({
    electronApp,
    mainWindow,
  }, testInfo) => {
    const seed = await prepare(electronApp, mainWindow, testInfo);
    const lines: string[] = [];

    for (const theme of ['light', 'dark'] as const) {
      for (const language of ['en', 'de'] as const) {
        lines.push(
          ...(await walkAt(
            { electronApp, mainWindow, testInfo, seed },
            { language, theme, size: MINIMUM_WINDOW_SIZE },
            { shoot: true }
          ))
        );
      }
    }

    await say(testInfo, 'the faults at the size the design names', lines);
  });

  test('steps the window down in 8 px until a screen stops holding', async ({
    electronApp,
    mainWindow,
  }, testInfo) => {
    const seed = await prepare(electronApp, mainWindow, testInfo);
    const lines: string[] = [];
    /**
     * Write a line as the probe reaches it, rather than only at the end.
     *
     * A run that is cut short, by the clock or by a stop it cannot reach, has
     * then still said every size it got to, which is what the measurement is
     * for.
     */
    const note = (line: string): void => {
      lines.push(line);
      console.log(`[minimum window] ${line}`);
    };
    const holds = async (size: {
      width: number;
      height: number;
    }): Promise<boolean> => {
      for (const theme of ['light', 'dark'] as const) {
        for (const language of ['en', 'de'] as const) {
          const faults = await walkAt(
            { electronApp, mainWindow, testInfo, seed },
            { language, theme, size },
            { shoot: false }
          );
          if (faults.length > 0) {
            for (const fault of faults) {
              note(fault);
            }
            return false;
          }
        }
      }
      return true;
    };
    /**
     * Ask the window for the next size and walk it, or say which of the three
     * ways the step down ends it is.
     *
     * A window that will not take a size is one of them, and it is bounded
     * here rather than left to the resize: the system draws no window below a
     * size of its own, and the probe would otherwise end on that rather than
     * on a measurement.
     */
    const stepTo = async (size: {
      width: number;
      height: number;
    }): Promise<'holds' | 'a screen stops' | 'the window refuses'> => {
      try {
        await resizeWindow(electronApp, mainWindow, size);
      } catch {
        return 'the window refuses';
      }

      return (await holds(size)) ? 'holds' : 'a screen stops';
    };

    // Each side on its own, as the design steps it: the width down to where a
    // screen stops holding, then the height at the width that answered.
    let { width, height } = MINIMUM_WINDOW_SIZE;
    let sideways: 'holds' | 'a screen stops' | 'the window refuses' = 'holds';
    let upAndDown: 'holds' | 'a screen stops' | 'the window refuses' = 'holds';

    while (width - STEP >= FLOOR.width) {
      sideways = await stepTo({ width: width - STEP, height });
      if (sideways !== 'holds') {
        break;
      }
      width -= STEP;
      note(`every screen holds ${String(width)} by ${String(height)} px`);
    }
    while (height - STEP >= FLOOR.height) {
      upAndDown = await stepTo({ width, height: height - STEP });
      if (upAndDown !== 'holds') {
        break;
      }
      height -= STEP;
      note(`every screen holds ${String(width)} by ${String(height)} px`);
    }

    // How each side ended: a screen that stopped holding is the measurement,
    // and the floor and a window that would go no lower are both "nothing
    // stops it", which leaves what the design names for that side a choice
    // about how little of a screen is still worth showing.
    const ended = (
      how: 'holds' | 'a screen stops' | 'the window refuses',
      side: 'wide' | 'high',
      at: number
    ): string =>
      how === 'a screen stops'
        ? `the smallest window every screen holds is ${String(at)} px ${side}`
        : how === 'the window refuses'
          ? `no screen stops holding down to ${String(at)} px ${side}, which is as low as the window went`
          : `no screen stops holding down to ${String(at)} px ${side}, which is as low as the lowest a laptop screen the design names leaves`;

    note(ended(sideways, 'wide', width));
    note(ended(upAndDown, 'high', height));
    await say(testInfo, 'the step down in 8 px', lines);
  });
});

/**
 * Seed the Project every walk stands on, and lower what Electron enforces.
 *
 * The app enforces the size the design named and `resizeWindow` asks for no
 * less than that, while the probe is what measures whether that number is
 * right, so the window's own minimum goes down to the floor the probe tries.
 */
async function prepare(
  app: ElectronApplication,
  page: Page,
  testInfo: TestInfo
): Promise<Seed> {
  await app.evaluate(({ BrowserWindow }, floor) => {
    BrowserWindow.getAllWindows()[0]?.setMinimumSize(floor.width, floor.height);
  }, FLOOR);

  return seedTheApp(page, makeTempFile(testInfo, WALKED_ASSET_FILE, pngBytes));
}

/**
 * Walk every screen at one size, in one language and one theme, and answer one
 * line per fault, with nothing for a screen that held.
 */
async function walkAt(
  walked: {
    electronApp: ElectronApplication;
    mainWindow: Page;
    testInfo: TestInfo;
    seed: Seed;
  },
  at: At,
  how: { shoot: boolean }
): Promise<string[]> {
  const { electronApp, mainWindow, testInfo, seed } = walked;
  await readTheAppIn(mainWindow, at.language);
  await setTheme(mainWindow, at.theme);
  const walk = {
    app: electronApp,
    page: mainWindow,
    seed,
    language: at.language,
    say: await appWordsIn(at.language),
  };
  const lines: string[] = [];
  const where = `${String(at.size.width)}x${String(at.size.height)} ${at.language} ${at.theme}`;

  for (const stop of [...screensOf(seed), ...dialogsOf(seed)]) {
    await stop.reach(walk);
    await resizeWindow(electronApp, mainWindow, at.size);
    await waitForLayout(mainWindow);
    const faults = await layoutFaultsIn(mainWindow);

    lines.push(
      ...faults.map(
        (fault) =>
          `${where} | ${stop.name} | ${fault.kind} ${fault.way} by ${String(fault.over)} px | ${fault.box} | ${fault.text}`
      )
    );

    if (how.shoot && faults.length > 0) {
      await testInfo.attach(`${where} ${stop.name}`, {
        body: await mainWindow.screenshot(),
        contentType: 'image/png',
      });
    }
  }

  return lines;
}

/** Put what the probe measured where it can be read, in the run and in the report. */
async function say(
  testInfo: TestInfo,
  what: string,
  lines: string[]
): Promise<void> {
  const text = lines.join('\n');
  // The probe answers a number for the design rather than a pass or a fail, so
  // it writes what it measured where whoever ran it reads it. The step down
  // has said each of these as it reached it, and this is the whole of it in
  // one place.
  console.log(`\n=== ${what} ===\n${text}\n`);
  await testInfo.attach(what, { body: text, contentType: 'text/plain' });
}
