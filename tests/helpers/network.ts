import { expect, type ElectronApplication, type Page } from '@playwright/test';

/**
 * Watch the two network events the window takes, and forget the ones before.
 *
 * Installed once per window: the array it fills stays on the window, so a
 * second call empties it rather than adding a second pair of listeners, and a
 * boot of its own wipes both.
 */
async function watchNetworkEvents(page: Page): Promise<void> {
  await page.evaluate(() => {
    const taken = window.networkEvents;
    if (taken !== undefined) {
      taken.length = 0;
      return;
    }

    const events: string[] = [];
    window.networkEvents = events;
    window.addEventListener('online', () => events.push('online'));
    window.addEventListener('offline', () => events.push('offline'));
  });
}

/**
 * Take the computer offline, as far as the app can tell, and wait until the
 * window knows.
 *
 * Playwright's own switch on the app's browser context puts Chromium's network
 * stack offline, which turns `navigator.onLine` false and gives the window an
 * `offline` event. That event is what TanStack Query reads the state of the
 * connection from, and it is what a real computer losing its connection gives
 * the window too. Nothing of the app is replaced for it, and nothing outside
 * the app is touched, so the suite runs on a computer that stays online.
 *
 * It is the window that goes offline, not the main process, so Core keeps
 * reaching whatever it can reach. A Git repository that answers nothing is
 * arranged there instead, by taking the repository away, see `offline.spec.ts`.
 *
 * A boot of the window starts over as connected, because the app learns of the
 * state of the connection from those two events alone. So a spec goes offline
 * after the last `navigate` or reload, never before one.
 *
 * Call it once per window: on a window that is already offline a second call
 * gets no `offline` event, so its wait times out.
 */
export async function goOffline(
  app: ElectronApplication,
  page: Page
): Promise<void> {
  await watchNetworkEvents(page);
  await app.context().setOffline(true);
  await expect
    .poll(async () => page.evaluate(() => window.networkEvents ?? []))
    .toContain('offline');
}
