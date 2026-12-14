import { expect, type Page } from '@playwright/test';

import type { SetUserProps, User } from '@elek-io/core';

import { navigate } from './navigation.js';

// SetUserProps is a local | cloud union. The tests only ever set a local User,
// so overrides target that branch to keep the userType discriminant intact.
type LocalUserProps = Extract<SetUserProps, { userType: 'local' }>;

/**
 * Set a local User over IPC and wait until the renderer has it.
 *
 * Core stamps the git author from the current User, so a User must exist
 * before any write. This talks to `window.ipc` directly through
 * `page.evaluate`, which runs in the renderer where the bridge is exposed.
 *
 * The renderer reads the User once per document load and keeps it
 * (`staleTime: Infinity`), and nothing announces one written straight into
 * Core, so the next load is what brings it in.
 */
export async function setUserViaIpc(
  page: Page,
  overrides: Partial<LocalUserProps> = {}
): Promise<User> {
  const props: LocalUserProps = {
    userType: 'local',
    // A local User never has an elek.io account id. It is what tells the two
    // kinds of User apart, so it is set rather than left off.
    id: null,
    name: 'Test User',
    email: 'test@elek.io',
    language: 'en',
    localApi: {
      port: 31310,
      isEnabled: false,
    },
    ...overrides,
  };

  const user = await page.evaluate(
    async (props) => window.ipc.core.user.set(props),
    props
  );

  // The gate in front of every screen settles on the first start while there is
  // no User, so a window sitting there is sent on: the renderer reads the User
  // on its next load. The account pages opened from the first start sit under
  // it, so each of them is sent on too. Every other screen is left where it is.
  const { hash } = new URL(page.url());
  if (hash === '#/welcome' || hash.startsWith('#/welcome/')) {
    await page.reload();
    await expect(page).toHaveURL(/#\/projects$/);
  }

  return user;
}

/** The User Core holds right now, or `null` while there is none. */
export async function readUserViaIpc(page: Page): Promise<User | null> {
  return page.evaluate(async () => window.ipc.core.user.get());
}

/**
 * Choose one of the app's languages in the user menu.
 *
 * The row that opens the languages is found by the language it says the app is
 * read in, which is named in that language itself, so this works whichever of
 * them the app is in at the time.
 *
 * The submenu is opened and the language chosen with the keyboard. A mouse
 * press on a submenu trigger is ignored where the submenu opens on hover, so a
 * click would leave the opening to hover intent, and the entry it then clicks
 * is in a popup still animating in. A key opens the submenu outright, and
 * leaves both menus open the way a choice with the mouse does.
 */
export async function chooseAppLanguage(
  page: Page,
  props: { user: string; language: string }
): Promise<void> {
  await page.getByRole('button', { name: new RegExp(props.user) }).click();
  const menu = page.getByRole('menu').first();
  await expect(menu).toBeVisible();
  await menu
    .getByRole('menuitem')
    .filter({ hasText: /English|Deutsch/ })
    .press('Enter');

  const languages = page
    .getByRole('menu')
    .filter({ has: page.getByRole('menuitemradio') });
  await languages
    .getByRole('menuitemradio', { name: props.language, exact: true })
    .press('Enter');
}

/** Route to the first start, which is where every address settles without a User. */
export async function navigateToFirstStart(page: Page): Promise<void> {
  await navigate(page, '#/welcome');
}

/**
 * Walk the first start, which is the one way to get a User through the app.
 *
 * Nothing in Desktop can be written before one exists, so every spec that
 * drives a screen after it either comes through here or seeds a User with
 * `setUserViaIpc`.
 */
export async function completeFirstStart(
  page: Page,
  props: { name?: string; email?: string } = {}
): Promise<void> {
  const { name = 'Test User', email = 'test@elek.io' } = props;

  await navigateToFirstStart(page);
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByLabel('Email address', { exact: true }).fill(email);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(/#\/projects$/);
}

/** Route to the User profile page and confirm the app rendered there. */
export async function navigateToUserProfile(page: Page): Promise<void> {
  await navigate(page, '#/user/profile');
}

/**
 * Read whether Core's local API is currently running, over IPC.
 *
 * The API lifecycle is driven from the main process, so this observes it there
 * rather than through the renderer. Used to assert the desktop app started or
 * stopped the API in response to the profile's Enabled toggle (P2-11).
 */
export async function apiIsRunningViaIpc(page: Page): Promise<boolean> {
  return page.evaluate(async () => window.ipc.core.api.isRunning());
}

/**
 * Wait until the User set over IPC has reached the renderer's query cache.
 *
 * The report dialog reads its contact block out of that cache at the moment it
 * opens (see report-dialog.tsx), so a dialog opened while the user query is
 * still loading shows an empty contact even though a User exists. The header's
 * user dropdown carries the name, so it appearing is the signal.
 */
export async function waitForUserLoaded(
  page: Page,
  name = 'Test User'
): Promise<void> {
  await expect(
    page.getByRole('button', { name: new RegExp(name) })
  ).toBeVisible();
}
