import { expect, type Locator, type Page } from '@playwright/test';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * The header's user menu trigger. Its accessible name holds the name and,
 * below it, where the person works.
 */
export function userMenuTrigger(page: Page, name: string): Locator {
  return page.getByRole('button', { name: new RegExp(name) });
}

/**
 * Assert the account line under the name in the header: "On this computer",
 * "elek.io Cloud" or "Sync paused", in whichever language the app is read in.
 */
export async function expectAccountLine(
  page: Page,
  name: string,
  line: string
): Promise<void> {
  await expect(userMenuTrigger(page, name)).toContainText(line);
}

/** Open the user menu and choose one of its items. */
export async function chooseFromUserMenu(
  page: Page,
  name: string,
  item: string
): Promise<void> {
  await userMenuTrigger(page, name).click();
  await page.getByRole('menuitem', { name: item }).click();
}

/** What keeps an account form from being sent, below its one button. */
export function accountBlockedReason(page: Page): Locator {
  return page.locator('[data-slot="form-blocked-reason"]');
}

/** The region that announces that reason, which is read rather than seen. */
export function accountBlockedAnnouncement(page: Page): Locator {
  return page.locator('[data-slot="form-blocked-announcement"]');
}

/** A refusal of the whole send, which stands above the button. */
export function accountRefusal(page: Page): Locator {
  return page.locator('[data-slot="form-refusal"]');
}

/** The wait a form was given, which stands on its button. */
export function accountWait(page: Page): Locator {
  return page.locator('[data-slot="submit-wait"]');
}

/** The region that announces that wait, which is read rather than seen. */
export function accountWaitAnnouncement(page: Page): Locator {
  return page.locator('[data-slot="form-wait"]');
}

/** Fill the Sign in page and press its button. */
export async function signIn(
  page: Page,
  { email, password }: { email: string; password: string }
): Promise<void> {
  // The First start has fields of the same names, so wait for this page
  await expect(
    page.getByRole('heading', { name: 'Sign in to elek.io Cloud' })
  ).toBeVisible();
  await page.getByLabel('Email address', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

/** Fill the Create account page and press its button. */
export async function createAccount(
  page: Page,
  { name, email, password }: { name: string; email: string; password: string }
): Promise<void> {
  // The First start has fields of the same names, so wait for this page
  await expect(
    page.getByRole('heading', { name: 'Create an elek.io Cloud account' })
  ).toBeVisible();
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByLabel('Email address', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();
}

/**
 * The codes of a file this cannot read while the app it belongs to runs:
 * `ENOENT` for one the app deleted between the walk and the read, and `EBUSY`
 * for one Windows holds open. Both are skipped, every other failure is thrown,
 * so a file this could not read for any other reason never passes as a file
 * without the token in it.
 */
const UNREADABLE_WHILE_RUNNING = ['ENOENT', 'EBUSY'];

/**
 * Every file below `directory` whose contents hold `needle`, read on the
 * runner. Used to prove a session token was never written in plain text.
 *
 * Only a file that is gone or locked by the time it is read is skipped, since
 * the app keeps running while this reads, see
 * `UNREADABLE_WHILE_RUNNING`.
 */
export async function filesContaining(
  directory: string,
  needle: string
): Promise<string[]> {
  const found: string[] = [];
  const entries = await readdir(directory, {
    recursive: true,
    withFileTypes: true,
  });
  for (const entry of entries) {
    if (entry.isFile() === false) {
      continue;
    }
    const path = join(entry.parentPath, entry.name);
    const contents = await readFile(path).catch((error: unknown) => {
      if (
        error instanceof Error &&
        'code' in error &&
        typeof error.code === 'string' &&
        UNREADABLE_WHILE_RUNNING.includes(error.code)
      ) {
        return null;
      }
      throw error;
    });
    if (contents?.includes(needle) === true) {
      found.push(path);
    }
  }
  return found;
}
