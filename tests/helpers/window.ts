import {
  expect,
  type ElectronApplication,
  type Locator,
  type Page,
} from '@playwright/test';

import type { WindowTheme } from '../../src/shared/windowTheme.js';

/**
 * The smallest window elek.io Desktop supports, in CSS pixels at 100% zoom.
 *
 * The same pair the main process passes to Electron. Written out here rather
 * than imported, so a spec fails when the app's value drifts from what the
 * design asks for instead of following it.
 */
export const MINIMUM_WINDOW_SIZE = { width: 1168, height: 560 };

/** The height of the bar the window controls get to themselves. */
export const WINDOW_CONTROLS_BAR_HEIGHT = 32;

/** The height of the header below it, the same on every system. */
export const HEADER_BAR_HEIGHT = 48;

/** What Electron refuses to make the window smaller than. */
export async function windowMinimumSize(
  app: ElectronApplication
): Promise<{ width: number; height: number }> {
  return app.evaluate(({ BrowserWindow }) => {
    const [width = 0, height = 0] =
      BrowserWindow.getAllWindows()[0]?.getMinimumSize() ?? [];
    return { width, height };
  });
}

/** How many windows the app holds open right now. */
export async function openWindowCount(
  app: ElectronApplication
): Promise<number> {
  return app.evaluate(
    ({ BrowserWindow }) => BrowserWindow.getAllWindows().length
  );
}

/** The window's size right now. */
export async function windowSize(
  app: ElectronApplication
): Promise<{ width: number; height: number }> {
  return app.evaluate(({ BrowserWindow }) => {
    const [width = 0, height = 0] =
      BrowserWindow.getAllWindows()[0]?.getSize() ?? [];
    return { width, height };
  });
}

/**
 * What bounds a resize of the window the app opened: Electron's own minimum,
 * which it enforces, and the work area of the screen the window stands on,
 * which some systems keep no window bigger than.
 *
 * Read for the message a resize that never settles fails with, so a size no
 * screen has room for reads apart from one a window manager swallowed.
 */
async function windowLimits(app: ElectronApplication): Promise<{
  minimum: { width: number; height: number };
  room: { width: number; height: number };
}> {
  return app.evaluate(({ BrowserWindow, screen }) => {
    const window = BrowserWindow.getAllWindows()[0];
    const [width = 0, height = 0] = window?.getMinimumSize() ?? [];
    const display =
      window === undefined
        ? screen.getPrimaryDisplay()
        : screen.getDisplayMatching(window.getBounds());
    return {
      minimum: { width, height },
      room: display.workAreaSize,
    };
  });
}

/**
 * Ask the window for a size, wait until it keeps it, and return the size it
 * settled at.
 *
 * Asked repeatedly on purpose. A window manager can swallow a resize issued
 * while it is still mapping the window, which it does right after a launch, and
 * it can take one and hand the old size back a moment later. Either leaves a
 * spec measuring the size the window opened at, so the size is read in a round
 * trip of its own after the one that asks, and anything but the size it settled
 * at means asking again.
 *
 * What counts as settled is the asked size raised to the window's own minimum,
 * which Electron enforces. The minimum is read off the window rather than
 * written out here, so what it should be stays the spec's own assertion.
 *
 * The size is not lowered to the screen. X11 and Windows keep a window bigger
 * than its screen, so lowering it would measure a narrower window than those
 * systems give, while macOS keeps none, so a size beyond its screen never
 * settles there. A spec therefore asks for a size every screen has room for,
 * which the smallest window the app supports is, and takes the room it needs
 * from the panes it closes rather than from the window.
 */
export async function resizeWindow(
  app: ElectronApplication,
  page: Page,
  size: { width: number; height: number }
): Promise<{ width: number; height: number }> {
  const { minimum, room } = await windowLimits(app);
  const asked = {
    width: Math.max(size.width, minimum.width),
    height: Math.max(size.height, minimum.height),
  };
  let settled = asked;

  await expect
    .poll(
      async () => {
        const asking = await app.evaluate(({ BrowserWindow }, target) => {
          const window = BrowserWindow.getAllWindows()[0];
          if (window === undefined) {
            return false;
          }

          window.setSize(target.width, target.height);
          return true;
        }, asked);

        if (asking === false) {
          return false;
        }

        // Read the size the window ended up with after it was laid out, inside
        // the same attempt. A window manager that hands the old size back a
        // frame later would otherwise pass a check taken before the bounce and
        // leave the caller measuring a window of another size.
        await waitForLayout(page);
        settled = await windowSize(app);
        return settled.width === asked.width && settled.height === asked.height;
      },
      {
        // The room is named, because a size the screen has no room for is the
        // one reason a window never keeps it that nothing about the app can
        // change.
        message: `the window never kept ${asked.width}x${asked.height} on a screen with room for ${room.width}x${room.height}`,
      }
    )
    .toBe(true);

  return settled;
}

/** Two frames, so a resize has been laid out before anything is read. */
export async function waitForLayout(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const frame = async (): Promise<void> =>
      new Promise((resolve) => {
        window.requestAnimationFrame(() => {
          resolve();
        });
      });
    await frame();
    await frame();
  });
}

/** One way the layout fails to hold what a screen draws. */
export type LayoutFaultKind =
  /** A box stands outside the box that holds it in, so it is cut off. */
  | 'overflows'
  /** A box cuts its own text off and the cut ends in no ellipsis. */
  | 'cut without an ellipsis'
  /** A box would have to be scrolled before it can be read, which `way` says. */
  | 'scrolls'
  /** Two parts of one row stand over each other rather than beside. */
  | 'overlaps';

/** One fault of the layout, as `layoutFaultsIn` reads it. */
export interface LayoutFault {
  kind: LayoutFaultKind;
  /** Which way it runs out. */
  way: 'sideways' | 'up and down';
  /**
   * The box it is, by what it is in the markup rather than by its words, so
   * the same box reads as the same fault in either language. A fault between
   * two boxes names both.
   */
  box: string;
  /** The first words of it, so the fault can be found on the screen. */
  text: string;
  /** How far it runs past the box, in whole CSS pixels. */
  over: number;
}

/**
 * Every way the layout fails to hold what is on screen right now, at the size
 * the window stands at.
 *
 * What counts as a fault is what the design asks of every screen: nothing
 * collides or runs out of its box, and a cut title ends in an ellipsis. So
 * these are faults, and the box each of them is read against is the box that
 * would hide it:
 *
 * - A box that stands outside the nearest box which hides what is outside it,
 *   because that is where something is cut off. The window itself is one of
 *   them, as is the main panel and every pane in it. Where that box scrolls
 *   sideways the fault is that it has to be, rather than that anything is
 *   lost. A box that stands outside one which shows what is outside it is
 *   still on screen, and the design has parts reach the pane's own edges out
 *   of the box they are drawn in on purpose, such as a row whose surface and
 *   bar run to the pane's edge.
 * - A box that cuts its own text off, unless the cut ends in an ellipsis.
 * - Two parts of one row standing over each other.
 *
 * An overlap is read between siblings that both stand in the normal flow,
 * because that is where a layout puts one thing beside another: two boxes that
 * cannot overlap unless a negative margin, a width or a grid placement made
 * them. Anything positioned is drawn over its surroundings on purpose, such as
 * a popup, a sticky head or a focus ring, and is left out of both reads for the
 * same reason.
 *
 * A box of a pixel or less is left out, since that is how text meant for a
 * screen reader alone is taken off screen. A box standing below one that
 * scrolls up and down is no fault either, because that is what the design asks
 * a pane to do once the window is lower than what it holds. Nor is the text of
 * an input, which is the one box somebody scrolls by typing in it.
 *
 * Read once the screen stands still, since an animation holds what it moves
 * away from where it comes to rest, and the design has a marker arrive from one
 * gap to the right of its place.
 */
export async function layoutFaultsIn(
  page: Page,
  inside?: Locator
): Promise<LayoutFault[]> {
  const root = inside ?? page.locator('body');

  // Everything the design animates ends, but for the two the Project's
  // navigation declares for the rule that marks the edge its list continues
  // past: those follow the scroll position rather than a clock, so neither ever
  // finishes. One that did is still held by the document, since an animation
  // that fills forwards keeps its last frame in effect, so what is waited for
  // is the ones still to run.
  await expect
    .poll(async () =>
      page.evaluate(() =>
        Array.from(document.getAnimations())
          .filter(
            (animation) =>
              animation.playState !== 'finished' &&
              animation.animationName?.startsWith('sidebar-content-') !== true
          )
          .map((animation) => animation.animationName ?? 'a transition')
      )
    )
    .toEqual([]);

  return root.evaluate((node: ProbedElement) => {
    // What a box is in the markup rather than by its words: its tag, the slot
    // it fills and the first of its classes, which name it on a screen without
    // carrying a whole Tailwind class list into every line of a report.
    const named = (element: ProbedElement): string =>
      `${element.tagName}[${element.getAttribute('data-slot') ?? ''}].${(element.getAttribute('class') ?? '').split(' ').slice(0, 3).join(' ')}`;
    const words = (element: ProbedElement): string =>
      (element.textContent ?? '').trim().slice(0, 60);
    // The half pixel every other read of the suite carries: a scaled display
    // lands an edge just over a whole one, and two boxes that touch stand
    // beside each other rather than over.
    const slack = 0.5;
    const faults: LayoutFault[] = [];
    const drawn = (element: ProbedElement): boolean =>
      element.clientWidth > 1 && element.clientHeight > 1;
    /** Whether a box stands where the layout put it, rather than over it. */
    const inTheFlow = (element: ProbedElement): boolean => {
      const position = getComputedStyle(element).position;
      return position === 'static' || position === 'relative';
    };
    // A box of a pixel or less in either direction is off screen rather than
    // laid out, which is how text for a screen reader alone is hidden.
    const boxes = Array.from(node.querySelectorAll('*')).filter(drawn);

    /**
     * Every box that hides or scrolls what stands outside it, with the box it
     * holds its content in.
     *
     * `clientWidth` and `clientHeight` measure the padding box, so a scrollbar
     * of the box's own is already out of what it holds.
     */
    const holdsItIn = new Map<
      ProbedElement,
      {
        left: number;
        top: number;
        right: number;
        bottom: number;
        scrolls: boolean;
      }
    >();
    for (const element of [node, ...boxes]) {
      const style = getComputedStyle(element);
      if (style.overflowX === 'visible') {
        continue;
      }
      const box = element.getBoundingClientRect();
      const left = box.left + parseFloat(style.borderLeftWidth);
      const top = box.top + parseFloat(style.borderTopWidth);
      holdsItIn.set(element, {
        left,
        top,
        right: left + element.clientWidth,
        bottom: top + element.clientHeight,
        scrolls: style.overflowX === 'auto' || style.overflowX === 'scroll',
      });
    }

    const siblings = new Map<ProbedElement, ProbedElement[]>();

    for (const element of boxes) {
      const style = getComputedStyle(element);

      // The box's own text, which is the one thing a box holds that is no box.
      // An input is left out: its value is no text of the document, and typing
      // in one scrolls it, which is the control working rather than a fault.
      const writes =
        element.matches('input, textarea') === false &&
        (element.textContent ?? '') !== '' &&
        element.querySelectorAll('*').length === 0;
      const wider = element.scrollWidth - element.clientWidth;

      if (writes && wider > 1) {
        if (style.overflowX === 'auto' || style.overflowX === 'scroll') {
          faults.push({
            kind: 'scrolls',
            way: 'sideways',
            box: named(element),
            text: words(element),
            over: Math.round(wider),
          });
        } else if (style.textOverflow !== 'ellipsis') {
          faults.push({
            kind:
              style.overflowX === 'visible'
                ? 'overflows'
                : 'cut without an ellipsis',
            way: 'sideways',
            box: named(element),
            text: words(element),
            over: Math.round(wider),
          });
        }
      }

      if (inTheFlow(element) === false) {
        continue;
      }

      // The nearest box above it that hides what is outside it, which is the
      // box it has to stand in to be seen in full.
      let holder = element.parentElement;
      let held = holder === null ? undefined : holdsItIn.get(holder);
      while (holder !== null && held === undefined) {
        holder = holder.parentElement;
        held = holder === null ? undefined : holdsItIn.get(holder);
      }
      const rect = element.getBoundingClientRect();

      if (
        holder !== null &&
        held !== undefined &&
        rect.width > 0 &&
        rect.height > 0
      ) {
        const sideways = Math.max(
          held.left - rect.left,
          rect.right - held.right
        );
        // Below a box that scrolls up and down is where the design puts what
        // the window is too low for, so only sideways is read of one.
        const upAndDown = held.scrolls
          ? 0
          : Math.max(held.top - rect.top, rect.bottom - held.bottom);

        if (sideways > 1) {
          faults.push({
            kind: held.scrolls ? 'scrolls' : 'overflows',
            way: 'sideways',
            box: `${named(element)} outside ${named(holder)}`,
            text: words(element),
            over: Math.round(sideways),
          });
        }
        if (upAndDown > 1) {
          faults.push({
            kind: 'overflows',
            way: 'up and down',
            box: `${named(element)} outside ${named(holder)}`,
            text: words(element),
            over: Math.round(upAndDown),
          });
        }
      }

      const parent = element.parentElement;
      if (parent === null) {
        continue;
      }
      const beside = siblings.get(parent);
      if (beside === undefined) {
        siblings.set(parent, [element]);
      } else {
        beside.push(element);
      }
    }

    for (const beside of siblings.values()) {
      for (const [index, part] of beside.entries()) {
        for (const other of beside.slice(index + 1)) {
          const first = part.getBoundingClientRect();
          const second = other.getBoundingClientRect();
          const sideways =
            Math.min(first.right, second.right) -
            Math.max(first.left, second.left);
          const upAndDown =
            Math.min(first.bottom, second.bottom) -
            Math.max(first.top, second.top);

          if (sideways > slack && upAndDown > slack) {
            faults.push({
              kind: 'overlaps',
              way: sideways < upAndDown ? 'sideways' : 'up and down',
              box: `${named(part)} over ${named(other)}`,
              text: `${words(part)} over ${words(other)}`,
              over: Math.round(Math.min(sideways, upAndDown)),
            });
          }
        }
      }
    }

    return faults;
  });
}

/**
 * Where macOS draws the traffic lights, or `null` on a system that does not.
 *
 * Electron answers the custom position a frameless window was given, so this
 * reads what the app asked for rather than the pixels, which only macOS draws.
 */
export async function windowButtonPosition(
  app: ElectronApplication
): Promise<{ x: number; y: number } | null> {
  return app.evaluate(({ BrowserWindow }) => {
    if (process.platform !== 'darwin') {
      return null;
    }
    return BrowserWindow.getAllWindows()[0]?.getWindowButtonPosition() ?? null;
  });
}

/**
 * Keep every style the main process hands the window controls overlay.
 *
 * The overlay is Electron's and sits outside the document, so the renderer
 * cannot read its colors and a spec has to watch the call instead. The
 * window's own method is wrapped rather than replaced, so the window is styled
 * exactly as it is without the recorder.
 *
 * macOS draws its traffic lights in the system's own colors and has no such
 * method, so nothing is wrapped there and the list stays empty, which is the
 * no-op the channel is on that system.
 */
export async function recordTitleBarOverlay(
  app: ElectronApplication
): Promise<void> {
  await app.evaluate(({ BrowserWindow }) => {
    globalThis.titleBarOverlayCalls = [];

    if (process.platform === 'darwin') {
      return;
    }

    const window = BrowserWindow.getAllWindows()[0];
    if (window === undefined) {
      throw new Error('No window to record the title bar overlay of');
    }

    const setTitleBarOverlay = window.setTitleBarOverlay.bind(window);
    window.setTitleBarOverlay = (options): void => {
      globalThis.titleBarOverlayCalls?.push(options);
      setTitleBarOverlay(options);
    };
  });
}

/**
 * Every style the overlay was given since `recordTitleBarOverlay`, newest
 * last.
 */
export async function recordedTitleBarOverlays(
  app: ElectronApplication
): Promise<RecordedTitleBarOverlay[]> {
  return app.evaluate(() => globalThis.titleBarOverlayCalls ?? []);
}

/**
 * Record every claim about unsaved changes the window makes, as the main
 * process takes it.
 *
 * The claim is what the main process decides on before it closes a window, and
 * it only travels one way: the renderer says so over
 * `electron:window:setUnsavedChanges` whenever a guarded form turns dirty or
 * clean. It is still on its way while the spec goes on, so a close driven
 * right behind the typing can be taken before the claim is, and then it is
 * correctly not held and the window goes with what was typed in it. A spec
 * that drives a close waits for the claim rather than for the clock, see
 * `waitForUnsavedChangesClaim`.
 *
 * Watched here rather than in the window, because the bridge the renderer
 * calls is frozen and cannot be wrapped. The app's own handler is called first
 * and its answer handed back, so the channel does what it did, which is what
 * sets `stubCore*` apart: those replace a handler, this one wraps it.
 */
export async function recordUnsavedChangesClaims(
  app: ElectronApplication
): Promise<void> {
  await app.evaluate(({ ipcMain }) => {
    const channel = 'electron:window:setUnsavedChanges';
    const handlers = ipcMain._invokeHandlers;
    const handler = handlers?.get(channel);

    // Asked before anything is set up, so a helper that cannot watch leaves
    // no record of its own behind to read as an empty one.
    if (handlers === undefined || handler === undefined) {
      throw new Error(
        `No handler of "${channel}" to watch, so nothing would be recorded`
      );
    }

    globalThis.unsavedChangesClaims = [];
    handlers.set(channel, async (event, ...args) => {
      const answer: unknown = await Promise.resolve(handler(event, ...args));
      globalThis.unsavedChangesClaims?.push(args[0]);
      return answer;
    });
  });
}

/**
 * Wait until the main process has taken the claim the window was going to
 * make, so what it decides a close on is in place.
 */
export async function waitForUnsavedChangesClaim(
  app: ElectronApplication,
  claim: boolean
): Promise<void> {
  await expect
    .poll(
      async () =>
        app.evaluate(() => globalThis.unsavedChangesClaims?.at(-1) ?? null),
      {
        message: `the window never claimed unsaved changes to be ${claim}`,
      }
    )
    .toBe(claim);
}

/**
 * Hand the window theme channel a value and say what the main process did
 * with it.
 *
 * `theme` is `unknown`, because what this proves is which values the main
 * process refuses. The bridge's own type allows only the two it takes, so a
 * refused value has to come in untyped.
 *
 * The rejection's own message comes back as well, since Electron carries it to
 * the caller. A spec asserts it rather than only the rejection, because a
 * channel that stopped parsing would still reject a value it then tripped over
 * somewhere else.
 */
export async function setWindowTheme(
  page: Page,
  theme: unknown
): Promise<{ accepted: boolean; message: string }> {
  return page.evaluate(async (value) => {
    try {
      // The one cast in the suite that is the point of the test: the bridge is
      // typed to the two values it takes, so handing it anything else needs the
      // type out of the way. What the main process does with it is what this
      // measures.
      await window.ipc.electron.window.setTheme(value as WindowTheme);
      return { accepted: true, message: '' };
    } catch (error) {
      return { accepted: false, message: String(error) };
    }
  }, theme);
}

/**
 * Close the window the app has open and let it open one again, which is the
 * window an editor gets back from the dock on macOS.
 *
 * Everything the app keeps stays, Core and its logger included, so what the
 * new window shows it read for itself. The app's own `quit` is held back while
 * the window is gone, because every system but macOS ends the app when its
 * last window closes, and put back in a `finally`, so the test's own teardown
 * closes the app as it closes every other. A window that never comes up would
 * otherwise leave `quit` a no-op for the rest of the test, which turns the
 * teardown's close into a timeout: Playwright's own `close()` calls `quit()`
 * in the app, and so does `onAppAllWindowsClosed` of the main process.
 */
export async function openWindowAgain(app: ElectronApplication): Promise<Page> {
  const opening = app.waitForEvent('window');

  await app.evaluate(({ app: electronApp, BrowserWindow }) => {
    globalThis.appQuit = electronApp.quit.bind(electronApp);
    electronApp.quit = (): void => {};

    for (const window of BrowserWindow.getAllWindows()) {
      window.destroy();
    }

    // What the dock click is, which the app answers with a window when it has
    // none, see `onAppActivate` in the main process.
    electronApp.emit('activate');
  });

  try {
    const window = await opening;
    await expect(window.locator('#app')).toBeVisible();

    return window;
  } finally {
    await app.evaluate(({ app: electronApp }) => {
      const quit = globalThis.appQuit;

      if (quit !== undefined) {
        electronApp.quit = quit;
      }
    });
  }
}
