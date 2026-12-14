import { expect } from '@playwright/test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { test } from '../fixtures/cloudStub.js';
import {
  closeApp,
  test as testWithoutCloud,
  testDataDirs,
} from '../fixtures/electronApp.js';
import {
  accountBlockedAnnouncement,
  accountBlockedReason,
  accountRefusal,
  accountWait,
  accountWaitAnnouncement,
  chooseFromUserMenu,
  createAccount,
  expectAccountLine,
  filesContaining,
  signIn,
} from '../helpers/account.js';
import { relaunchApp } from '../helpers/app.js';
import {
  bootOnHash,
  goBack,
  navigate,
  verifyCurrentRouteHash,
} from '../helpers/navigation.js';
import { createProjectViaIpc } from '../helpers/project.js';
import {
  closeReportDialog,
  openReportDialogFromHeader,
  switchReportMode,
} from '../helpers/report.js';
import { setUserViaIpc } from '../helpers/user.js';

const password = 'correct horse battery staple';
const mara = { name: 'Mara Klein', email: 'mara@example.com', password };

/** Where Desktop keeps the encrypted token, see contributing/cloud-account.md */
const tokenFileName = 'cloud-session';

test.describe('Signing in to elek.io Cloud', () => {
  test('the first start works on this computer without an account', async ({
    mainWindow,
  }) => {
    await verifyCurrentRouteHash(mainWindow, '#/welcome');
    await expect(
      mainWindow.getByRole('heading', { name: 'Work on this computer' })
    ).toBeVisible();
    await mainWindow.getByLabel('Name', { exact: true }).fill(mara.name);
    await mainWindow
      .getByLabel('Email address', { exact: true })
      .fill(mara.email);
    // ci draws every primary button of these screens without an icon, as the
    // Profile's Save is drawn.
    const continueButton = mainWindow.getByRole('button', { name: 'Continue' });
    await expect(continueButton.locator('svg')).toHaveCount(0);
    await continueButton.click();

    await verifyCurrentRouteHash(mainWindow, '#/projects');
    await expectAccountLine(mainWindow, mara.name, 'On this computer');
    // Signed out, the empty Projects page points to elek.io Cloud
    await expect(
      mainWindow.getByText('Sign in to open your Projects on elek.io Cloud.')
    ).toBeVisible();
  });

  test('creates an account from the first start and is signed in', async ({
    mainWindow,
    cloudStub,
  }) => {
    await verifyCurrentRouteHash(mainWindow, '#/welcome');
    await mainWindow.getByRole('button', { name: 'Create account' }).click();
    await verifyCurrentRouteHash(mainWindow, '#/welcome/create-account');
    await expect(
      mainWindow.getByRole('navigation', { name: 'breadcrumb' })
    ).toContainText('WelcomeCreate account');

    await createAccount(mainWindow, mara);

    await verifyCurrentRouteHash(mainWindow, '#/projects');
    await expect(
      mainWindow.getByText('Signed in to elek.io Cloud')
    ).toBeVisible();
    await expectAccountLine(mainWindow, mara.name, 'elek.io Cloud');
    expect(cloudStub.accounts.list().map(({ email }) => email)).toEqual([
      mara.email,
    ]);
  });

  test('the account pages are drawn like the rest of the redesigned Desktop', async ({
    mainWindow,
    cloudStub,
  }) => {
    cloudStub.accounts.add(mara);
    await setUserViaIpc(mainWindow);
    await navigate(mainWindow, '#/projects/sign-in');
    await expect(
      mainWindow.getByRole('heading', { name: 'Sign in to elek.io Cloud' })
    ).toBeVisible();

    // ci's column of 360 px, alone on the main panel with no card of its own,
    // which is the column the Profile stands in too.
    const form = mainWindow.locator('form');
    const box = await form.boundingBox();
    expect(box?.width).toBe(360);

    // Both fields are drawn in the redesign's field shell, and the button is
    // the form's one submit control, across the form.
    await expect(form.locator('[data-slot="field"]')).toHaveCount(2);
    const signInButton = mainWindow.getByRole('button', {
      name: 'Sign in',
      exact: true,
    });
    await expect(signInButton).toHaveAttribute('type', 'submit');
    expect((await signInButton.boundingBox())?.width).toBe(360);
    await expect(signInButton.locator('svg')).toHaveCount(0);

    // An empty field keeps the form from being sent and says so below the
    // button, rather than letting the press find out. A region of its own
    // reads the line out, which stands from the first render and says nothing
    // while there is no reason, because a region that arrives with its words
    // is announced by no reader reliably.
    const blockedAnnouncement = accountBlockedAnnouncement(mainWindow);
    await expect(blockedAnnouncement).toHaveAttribute('role', 'status');
    await mainWindow.getByLabel('Email address', { exact: true }).fill('');
    await expect(accountBlockedReason(mainWindow)).toHaveText(
      '2 fields are still empty'
    );
    await expect(blockedAnnouncement).toHaveText('2 fields are still empty');
    // The line on screen is hidden from the reader, so the same sentence is
    // not met twice, which is how the wait on the button is drawn as well.
    await expect(accountBlockedReason(mainWindow)).toHaveAttribute(
      'aria-hidden',
      'true'
    );
    await expect(signInButton).toHaveAttribute('aria-disabled', 'true');
    await expect(signInButton).toHaveAttribute(
      'aria-describedby',
      (await accountBlockedReason(mainWindow).getAttribute('id')) ?? ''
    );

    // The password is hidden until its own button shows it.
    const password = mainWindow.getByLabel('Password', { exact: true });
    await password.fill(mara.password);
    await expect(password).toHaveAttribute('type', 'password');
    await mainWindow.getByRole('button', { name: 'Show password' }).click();
    await expect(password).toHaveAttribute('type', 'text');
    await mainWindow.getByRole('button', { name: 'Hide password' }).click();
    await expect(password).toHaveAttribute('type', 'password');

    // A form with every field filled takes the line off the page, and the
    // region stays in the document and empties, which is what lets the next
    // reason be heard where it stands.
    await mainWindow
      .getByLabel('Email address', { exact: true })
      .fill(mara.email);
    await expect(accountBlockedReason(mainWindow)).toHaveCount(0);
    await expect(blockedAnnouncement).toHaveCount(1);
    await expect(blockedAnnouncement).toHaveText('');
    await password.fill('');
    await expect(blockedAnnouncement).toHaveText('1 field is still empty');
  });

  test('Create account is drawn in the same column, with the notice below it', async ({
    mainWindow,
  }) => {
    await setUserViaIpc(mainWindow);
    await navigate(mainWindow, '#/projects/create-account');
    await expect(
      mainWindow.getByRole('heading', {
        name: 'Create an elek.io Cloud account',
      })
    ).toBeVisible();

    // The taller of the two pages, with a third field and the two sentences of
    // legal text below its button. The walk of every screen passes it, since it
    // is reached from the user menu rather than from a Project.
    const form = mainWindow.locator('form');
    expect((await form.boundingBox())?.width).toBe(360);
    await expect(form.locator('[data-slot="field"]')).toHaveCount(3);
    const createButton = mainWindow.getByRole('button', {
      name: 'Create account',
    });
    await expect(createButton).toHaveAttribute('type', 'submit');
    expect((await createButton.boundingBox())?.width).toBe(360);
    await expect(createButton.locator('svg')).toHaveCount(0);
    await expect(
      mainWindow.getByRole('link', { name: 'Terms of Service' })
    ).toBeVisible();
    await expect(
      mainWindow.getByRole('link', { name: 'Privacy Policy' })
    ).toBeVisible();

    // The Name and the Email address come from the User on this computer, so
    // the password is the one field that is still empty. Every field that is
    // counts, the Name included.
    await expect(accountBlockedReason(mainWindow)).toHaveText(
      '1 field is still empty'
    );
    await mainWindow.getByLabel('Name', { exact: true }).fill('');
    await mainWindow.getByLabel('Email address', { exact: true }).fill('');
    await expect(accountBlockedReason(mainWindow)).toHaveText(
      '3 fields are still empty'
    );
    await mainWindow
      .getByLabel('Email address', { exact: true })
      .fill(mara.email);
    await mainWindow
      .getByLabel('Password', { exact: true })
      .fill(mara.password);
    await expect(accountBlockedReason(mainWindow)).toHaveText(
      '1 field is still empty'
    );
    await expect(createButton).toHaveAttribute('aria-disabled', 'true');
  });

  test('an account page somebody cannot use sends them where they belong', async ({
    mainWindow,
    cloudStub,
  }) => {
    cloudStub.accounts.add(mara);
    await setUserViaIpc(mainWindow);
    await navigate(mainWindow, '#/projects/sign-in');
    await signIn(mainWindow, mara);
    await verifyCurrentRouteHash(mainWindow, '#/projects');

    // Sign in navigates without replacing the address, so the header's Back
    // leads straight back onto the page that was just used. Signed in, nobody
    // stays on it.
    await goBack(mainWindow);

    await verifyCurrentRouteHash(mainWindow, '#/projects');
    await expect(
      mainWindow.getByText('Create your first Project')
    ).toBeVisible();
    await expectAccountLine(mainWindow, mara.name, 'elek.io Cloud');

    // And so does the address of Create account, opened while signed in. The
    // hash the router settles on is the Projects page.
    await bootOnHash(mainWindow, '#/projects/create-account', '#/projects');

    await expect(
      mainWindow.getByText('Create your first Project')
    ).toBeVisible();
  });

  test('the account pages read in the language the app is read in', async ({
    mainWindow,
    cloudStub,
  }) => {
    cloudStub.accounts.add(mara);
    await setUserViaIpc(mainWindow, { language: 'de' });
    await navigate(mainWindow, '#/projects/sign-in');

    // Every word of these pages comes from the message catalog, so a German
    // User reads them in German.
    await expect(
      mainWindow.getByRole('heading', { name: 'Bei elek.io Cloud anmelden' })
    ).toBeVisible();
    await expect(
      mainWindow.getByLabel('E-Mail-Adresse', { exact: true })
    ).toBeVisible();
    await expect(
      mainWindow.getByRole('button', { name: 'Anmelden', exact: true })
    ).toBeVisible();

    await navigate(mainWindow, '#/projects/create-account');
    await expect(
      mainWindow.getByRole('heading', {
        name: 'Konto für elek.io Cloud anlegen',
      })
    ).toBeVisible();
    await expect(
      mainWindow.getByText(
        'Mit dem Anlegen eines Kontos stimmst du den AGB zu.'
      )
    ).toBeVisible();
    await expect(
      mainWindow.getByText(
        'In der Datenschutzerklärung steht, was elek.io Cloud mit deinen Daten macht.'
      )
    ).toBeVisible();

    // The header says where the person works in German too.
    await expectAccountLine(mainWindow, 'Test User', 'Auf diesem Computer');
  });

  test('signs in from the user menu, and the User follows the account', async ({
    mainWindow,
    cloudStub,
  }) => {
    cloudStub.accounts.add(mara);
    await setUserViaIpc(mainWindow);
    await navigate(mainWindow, '#/projects');
    await expectAccountLine(mainWindow, 'Test User', 'On this computer');

    await chooseFromUserMenu(
      mainWindow,
      'Test User',
      'Sign in to elek.io Cloud'
    );
    await verifyCurrentRouteHash(mainWindow, '#/projects/sign-in');
    // Filled from the User on this computer
    await expect(
      mainWindow.getByLabel('Email address', { exact: true })
    ).toHaveValue('test@elek.io');

    await signIn(mainWindow, mara);

    await verifyCurrentRouteHash(mainWindow, '#/projects');
    await expectAccountLine(mainWindow, mara.name, 'elek.io Cloud');

    // A cloud User's name and address come from the account
    await navigate(mainWindow, '#/user/profile');
    const profileName = mainWindow.getByLabel('Name', { exact: true });
    await expect(profileName).toHaveValue(mara.name);
    await expect(profileName).toHaveAttribute('readonly', '');
    await expect(
      mainWindow.getByText(
        'Your name and email address come from your elek.io Cloud account.'
      )
    ).toBeVisible();
  });

  test('a wrong password says so under the field and changes nothing', async ({
    mainWindow,
    cloudStub,
  }) => {
    cloudStub.accounts.add(mara);
    await setUserViaIpc(mainWindow);
    await navigate(mainWindow, '#/projects/sign-in');

    await signIn(mainWindow, {
      email: mara.email,
      password: 'not the password',
    });

    await expect(
      mainWindow.getByText('The email address or the password is wrong.')
    ).toBeVisible();
    await expect(
      mainWindow.getByLabel('Password', { exact: true })
    ).toHaveAttribute('aria-invalid', 'true');
    await verifyCurrentRouteHash(mainWindow, '#/projects/sign-in');
    await expectAccountLine(mainWindow, 'Test User', 'On this computer');
  });

  test('too many attempts make the button wait, and it keeps its name', async ({
    mainWindow,
    cloudStub,
  }) => {
    await setUserViaIpc(mainWindow);
    await navigate(mainWindow, '#/projects/sign-in');
    cloudStub.accounts.refuseWith({ status: 429 });

    // The region that announces a wait stands from the first render and says
    // nothing until one starts, because a region that arrives with its words is
    // announced by no reader reliably.
    await expect(accountWaitAnnouncement(mainWindow)).toHaveCount(1);
    await expect(accountWaitAnnouncement(mainWindow)).toHaveText('');
    await expect(accountWaitAnnouncement(mainWindow)).toHaveAttribute(
      'role',
      'status'
    );

    await signIn(mainWindow, mara);

    // The wait stands on the button, which ci's message table asks for, and
    // the button keeps the name Sign in while its words count down: the words
    // are hidden from the name and the action word is read instead.
    const signInButton = mainWindow.getByRole('button', {
      name: 'Sign in',
      exact: true,
    });
    await expect(accountWait(mainWindow)).toHaveText(
      /^Try again in \d+ seconds?$/
    );
    await expect(signInButton.locator('[data-slot="submit-wait"]')).toHaveCount(
      1
    );
    await expect(accountWait(mainWindow)).toHaveAttribute(
      'aria-hidden',
      'true'
    );
    // The action word takes no room while the wait stands, so the button shows
    // the wait alone, as ci draws it, and still says "Sign in" when it is read.
    const actionWord = signInButton.locator('span').first();
    await expect(actionWord).toHaveText('Sign in');
    expect(await actionWord.boundingBox()).toMatchObject({
      width: 1,
      height: 1,
    });
    await expect(signInButton).toHaveAttribute('aria-disabled', 'true');
    // The button points at the wait it carries, so somebody who tabs back to it
    // mid-wait hears the seconds that are left.
    await expect(signInButton).toHaveAttribute(
      'aria-describedby',
      (await accountWait(mainWindow).getAttribute('id')) ?? ''
    );
    // Nothing stands below the button: the wait is no reason the form gives
    // about one of its fields.
    await expect(accountBlockedReason(mainWindow)).toHaveCount(0);

    // A waiting button keeps its full fill. Its words say that it cannot be
    // pressed, where the dim every other blocked control carries would take
    // them below 4.5:1. Polled, since the button is dimmed while the submit
    // runs and every button of the app animates the change.
    await expect
      .poll(async () =>
        signInButton.evaluate((node) => getComputedStyle(node).opacity)
      )
      .toBe('1');

    // The wait is announced once, from a region that stands empty until it
    // starts: the sentence it holds is the one the wait began with, while the
    // seconds on the button run down.
    await expect(accountWaitAnnouncement(mainWindow)).toHaveText(
      'Try again in 10 seconds'
    );
    await expect(accountWait(mainWindow)).toHaveText(
      /^Try again in [1-8] seconds?$/
    );
    await expect(accountWaitAnnouncement(mainWindow)).toHaveText(
      'Try again in 10 seconds'
    );

    // A wait holds the submit however it is raised, Enter in a field included,
    // so nothing reaches elek.io Cloud while it runs. The stub would accept the
    // sign in from here on, so a submit that got through would sign in and
    // leave the page.
    cloudStub.accounts.add(mara);
    cloudStub.accounts.refuseWith(null);
    await mainWindow.getByLabel('Password', { exact: true }).press('Enter');
    // And a submit raised on the form itself, which reaches past the button's
    // own gate to the one in AppForm. The specs type-check without the DOM
    // lib, so the form is reached through a string expression.
    await mainWindow.evaluate<void>(
      "document.querySelector('form').requestSubmit()"
    );

    // The wait ends by itself, and the button says what it does again
    await expect(signInButton).not.toHaveAttribute('aria-disabled', 'true', {
      timeout: 15000,
    });
    await expect(accountWait(mainWindow)).toHaveCount(0);
    await expect(accountWaitAnnouncement(mainWindow)).toHaveText('');
    await expect(signInButton).toHaveText('Sign in');
    // The Enter of the whole wait signed nobody in
    await verifyCurrentRouteHash(mainWindow, '#/projects/sign-in');
    expect(cloudStub.accounts.issuedTokens).toEqual([]);
  });

  test('a wait on the button and an empty field below it stand at once', async ({
    mainWindow,
    cloudStub,
  }) => {
    await setUserViaIpc(mainWindow);
    await navigate(mainWindow, '#/projects/sign-in');
    cloudStub.accounts.refuseWith({ status: 429 });

    await signIn(mainWindow, mara);
    await expect(accountWait(mainWindow)).toHaveText(
      /^Try again in \d+ seconds?$/
    );

    // Emptying a field while the wait runs leaves both on screen, each in its
    // own place: the wait on the button and the field's own reason in the row
    // below it, where neither takes the other's place.
    const signInButton = mainWindow.getByRole('button', {
      name: 'Sign in',
      exact: true,
    });
    await mainWindow.getByLabel('Email address', { exact: true }).fill('');
    await expect(accountBlockedReason(mainWindow)).toHaveText(
      '1 field is still empty'
    );
    await expect(accountWait(mainWindow)).toHaveText(
      /^Try again in \d+ seconds?$/
    );
    // The button is held by both and points at both, the wait it carries first
    await expect(signInButton).toHaveAttribute('aria-disabled', 'true');
    await expect(signInButton).toHaveAttribute(
      'aria-describedby',
      `${(await accountWait(mainWindow).getAttribute('id')) ?? ''} ${
        (await accountBlockedReason(mainWindow).getAttribute('id')) ?? ''
      }`
    );

    // The field is filled again while the wait runs, and the wait stays
    await mainWindow
      .getByLabel('Email address', { exact: true })
      .fill(mara.email);
    await expect(accountBlockedReason(mainWindow)).toHaveCount(0);
    await expect(accountWait(mainWindow)).toHaveText(
      /^Try again in \d+ seconds?$/
    );
  });

  test('Create account waits on its button too', async ({
    mainWindow,
    cloudStub,
  }) => {
    await setUserViaIpc(mainWindow);
    await navigate(mainWindow, '#/projects/create-account');
    cloudStub.accounts.refuseWith({ status: 429 });

    await createAccount(mainWindow, mara);

    await expect(accountWait(mainWindow)).toHaveText(
      /^Try again in \d+ seconds?$/
    );
    await expect(
      mainWindow.getByRole('button', { name: 'Create account' })
    ).toHaveAttribute('aria-disabled', 'true');
    await expect(accountBlockedReason(mainWindow)).toHaveCount(0);
  });

  test('input elek.io Cloud refuses says so above the button', async ({
    mainWindow,
    cloudStub,
  }) => {
    await setUserViaIpc(mainWindow);
    await navigate(mainWindow, '#/projects/sign-in');
    cloudStub.accounts.refuseWith({ status: 400 });

    await signIn(mainWindow, mara);

    await expect(accountRefusal(mainWindow)).toHaveText(
      "elek.io Cloud didn't accept this. Check each field and try again."
    );
  });

  test('an address not confirmed yet says Desktop cannot confirm it', async ({
    mainWindow,
    cloudStub,
  }) => {
    await setUserViaIpc(mainWindow);
    await navigate(mainWindow, '#/projects/sign-in');
    cloudStub.accounts.refuseWith({ status: 403, code: 'EMAIL_NOT_VERIFIED' });

    await signIn(mainWindow, mara);

    await expect(accountRefusal(mainWindow)).toHaveText(
      "This account isn't confirmed yet, and this version of Desktop can't confirm it."
    );
  });

  test('an unexpected answer reaches the root error boundary', async ({
    mainWindow,
    cloudStub,
  }) => {
    await setUserViaIpc(mainWindow);
    await navigate(mainWindow, '#/projects/sign-in');
    // A 500 is Internal, which no account form handles in place
    cloudStub.accounts.refuseWith({ status: 500 });

    await signIn(mainWindow, mara);

    await expect(
      mainWindow.getByRole('heading', { name: 'Error' })
    ).toBeVisible();
  });

  test('an address with an account already offers to sign in instead', async ({
    mainWindow,
    cloudStub,
  }) => {
    cloudStub.accounts.add(mara);
    await setUserViaIpc(mainWindow);
    await navigate(mainWindow, '#/projects/create-account');

    await createAccount(mainWindow, mara);

    await expect(
      mainWindow.getByText('An account uses this email address already.')
    ).toBeVisible();
    await mainWindow.getByRole('link', { name: 'Sign in' }).first().click();
    await verifyCurrentRouteHash(mainWindow, '#/projects/sign-in');
  });

  test('a sign up that needs a confirmed address says so', async ({
    mainWindow,
    cloudStub,
  }) => {
    await setUserViaIpc(mainWindow);
    await navigate(mainWindow, '#/projects/create-account');
    cloudStub.accounts.requireVerification(true);

    await createAccount(mainWindow, mara);

    await expect(accountRefusal(mainWindow)).toHaveText(
      "Your account needs a confirmed email address, and this version of Desktop can't confirm one yet. Sign in once an update can."
    );
    await expectAccountLine(mainWindow, 'Test User', 'On this computer');
  });

  test('signing out keeps every local Project and the name and address', async ({
    mainWindow,
    cloudStub,
  }, testInfo) => {
    cloudStub.accounts.add(mara);
    await setUserViaIpc(mainWindow);
    await createProjectViaIpc(mainWindow, { name: 'Kept Project' });
    await navigate(mainWindow, '#/projects/sign-in');
    await signIn(mainWindow, mara);
    await expectAccountLine(mainWindow, mara.name, 'elek.io Cloud');
    expect(
      existsSync(join(testDataDirs(testInfo).userDataDir, tokenFileName))
    ).toBe(true);

    await chooseFromUserMenu(mainWindow, mara.name, 'Sign out');

    await expect(
      mainWindow.getByText('Signed out of elek.io Cloud')
    ).toBeVisible();
    await expectAccountLine(mainWindow, mara.name, 'On this computer');
    await expect(mainWindow.getByText('Kept Project')).toBeVisible();
    // The local User keeps the account's name and address
    const user = await mainWindow.evaluate(async () =>
      window.ipc.core.user.get()
    );
    expect(user).toMatchObject({
      userType: 'local',
      name: mara.name,
      email: mara.email,
    });
    expect(
      existsSync(join(testDataDirs(testInfo).userDataDir, tokenFileName))
    ).toBe(false);
  });

  test('a session that ends while Desktop runs pauses sync', async ({
    mainWindow,
    cloudStub,
  }) => {
    cloudStub.accounts.add(mara);
    await setUserViaIpc(mainWindow);
    await navigate(mainWindow, '#/projects/sign-in');
    await signIn(mainWindow, mara);
    await expectAccountLine(mainWindow, mara.name, 'elek.io Cloud');

    // A report carries the session, and Cloud answers 401 for one that ended.
    // Core drops the token, and the main process tells the renderer.
    cloudStub.accounts.endSessions();
    const dialog = await openReportDialogFromHeader(mainWindow);
    await switchReportMode(dialog, 'Share feedback');
    await dialog
      .getByLabel('What would you like to tell us?')
      .fill('Sent after the session ended');
    await dialog.getByRole('button', { name: 'Send feedback' }).click();
    // The dialog keeps the text and says it could not be sent
    await expect(dialog.getByRole('alert')).toBeVisible();
    await closeReportDialog(mainWindow);

    await expectAccountLine(mainWindow, mara.name, 'Sync paused');

    // Sign in is for a local User or none, so a paused session is sent on to
    // Sign in again rather than asked for an address it already knows.
    await bootOnHash(
      mainWindow,
      '#/projects/sign-in',
      '#/projects/sign-in-again'
    );
    await expect(
      mainWindow.getByRole('heading', { name: 'Sign in again' })
    ).toBeVisible();

    // Signing in again waits on its button as well, which is the third form
    // that can be refused for too many attempts.
    cloudStub.accounts.refuseWith({ status: 429 });
    await mainWindow.getByLabel('Password', { exact: true }).fill(password);
    await mainWindow
      .getByRole('button', { name: 'Sign in', exact: true })
      .click();
    await expect(accountWait(mainWindow)).toHaveText(
      /^Try again in \d+ seconds?$/
    );
    await expect(accountBlockedReason(mainWindow)).toHaveCount(0);
  });

  test('a session that ended by the next start shows Sync paused and Sign in again', async ({
    mainWindow,
    electronApp,
    cloudStub,
  }, testInfo) => {
    cloudStub.accounts.add(mara);
    await setUserViaIpc(mainWindow);
    await navigate(mainWindow, '#/projects/sign-in');
    await signIn(mainWindow, mara);
    await expectAccountLine(mainWindow, mara.name, 'elek.io Cloud');
    const [token] = cloudStub.accounts.issuedTokens;

    cloudStub.accounts.endSessions();
    const { app, window } = await relaunchApp(testInfo, electronApp, {
      cloudUrl: cloudStub.url,
    });
    try {
      // The stored token was handed back and checked, and Cloud found no
      // session for it
      await expectAccountLine(window, mara.name, 'Sync paused');
      expect(cloudStub.accounts.bearerTokens).toContain(token);

      await chooseFromUserMenu(window, mara.name, 'Sign in again');
      await verifyCurrentRouteHash(window, '#/projects/sign-in-again');
      // ci names this screen Sign in, so that is what the crumb reads, while
      // the page's own title says it is a second time
      await expect(
        window.getByRole('navigation', { name: 'breadcrumb' })
      ).toContainText('ProjectsSign in');
      await expect(
        window.getByRole('navigation', { name: 'breadcrumb' })
      ).not.toContainText('Sign in again');
      // The account is shown, not asked for
      await expect(
        window.getByRole('main').getByText(mara.email)
      ).toBeVisible();
      await expect(window.getByLabel('Email address')).toHaveCount(0);

      // The same column of 360 px as the other two pages, with the password as
      // its one field and one submit control across the form
      const againForm = window.locator('form');
      expect((await againForm.boundingBox())?.width).toBe(360);
      await expect(againForm.locator('[data-slot="field"]')).toHaveCount(1);
      const againButton = window.getByRole('button', {
        name: 'Sign in',
        exact: true,
      });
      await expect(againButton).toHaveAttribute('type', 'submit');
      expect((await againButton.boundingBox())?.width).toBe(360);
      await expect(againButton.locator('svg')).toHaveCount(0);

      await window
        .getByLabel('Password', { exact: true })
        .fill('not the password');
      await window
        .getByRole('button', { name: 'Sign in', exact: true })
        .click();
      await expect(window.getByText('The password is wrong.')).toBeVisible();

      await window.getByLabel('Password', { exact: true }).fill(password);
      await window
        .getByRole('button', { name: 'Sign in', exact: true })
        .click();
      await verifyCurrentRouteHash(window, '#/projects');
      await expectAccountLine(window, mara.name, 'elek.io Cloud');
    } finally {
      await app.close();
    }
  });

  test('the token survives a restart and never reaches the renderer', async ({
    mainWindow,
    electronApp,
    cloudStub,
  }, testInfo) => {
    cloudStub.accounts.add(mara);
    await setUserViaIpc(mainWindow);
    await navigate(mainWindow, '#/projects/sign-in');
    await signIn(mainWindow, mara);
    await expectAccountLine(mainWindow, mara.name, 'elek.io Cloud');

    // What the account calls answer the renderer holds no token
    const answer = await mainWindow.evaluate(
      async (credentials) => window.ipc.core.cloud.account.signIn(credentials),
      { email: mara.email, password }
    );
    expect(Object.keys(answer)).toEqual(['account']);
    const token = cloudStub.accounts.issuedTokens.at(-1);
    if (token === undefined) {
      throw new Error('The stub issued no token');
    }
    expect(JSON.stringify(answer)).not.toContain(token);

    // Nor does the page or its storage
    // The specs type-check without the DOM lib, so the storage is read
    // through a string expression
    expect(await mainWindow.content()).not.toContain(token);
    const storage = await mainWindow.evaluate<string>(
      'JSON.stringify({ ...localStorage, ...sessionStorage })'
    );
    expect(storage).not.toContain(token);

    // It is stored encrypted under Electron's userData, and in plain text in no
    // file at all, Core's data directory included. The app is closed first, so
    // nothing holds a file open and every file is read: the one a running app
    // holds on Windows is its own Chromium profile, which is where a plain
    // token would sit, see filesContaining
    const { dataDir, userDataDir } = testDataDirs(testInfo);
    await closeApp(electronApp);
    expect(existsSync(join(userDataDir, tokenFileName))).toBe(true);
    expect(await filesContaining(dataDir, token)).toEqual([]);
    expect(await filesContaining(userDataDir, token)).toEqual([]);

    // Closed above already, which `relaunchApp` takes as it finds it
    const relaunched = await relaunchApp(testInfo, electronApp, {
      cloudUrl: cloudStub.url,
    });
    try {
      // Handed back to Core, checked with Cloud, and still signed in
      await expectAccountLine(relaunched.window, mara.name, 'elek.io Cloud');
      expect(cloudStub.accounts.bearerTokens).toContain(token);
    } finally {
      await relaunched.app.close();
    }
  });

  test('without a keyring the session lasts until Desktop quits', async ({
    electronApp,
    mainWindow,
    cloudStub,
  }, testInfo) => {
    test.skip(
      process.platform !== 'linux',
      'Only Linux runs without a keyring, through a D-Bus that leads nowhere'
    );
    cloudStub.accounts.add(mara);
    // libsecret reaches the keyring over D-Bus, so without one Desktop finds
    // no way to encrypt and keeps the token in memory only
    const withoutKeyring = {
      cloudUrl: cloudStub.url,
      env: { DBUS_SESSION_BUS_ADDRESS: 'unix:path=/nonexistent' },
    };
    // Let the first launch finish loading before it is closed
    await expect(mainWindow.locator('#app')).toBeVisible();
    const first = await relaunchApp(testInfo, electronApp, withoutKeyring);
    let second: Awaited<ReturnType<typeof relaunchApp>> | null = null;
    try {
      await setUserViaIpc(first.window);
      await navigate(first.window, '#/projects/sign-in');
      await signIn(first.window, mara);
      await expectAccountLine(first.window, mara.name, 'elek.io Cloud');
      expect(
        existsSync(join(testDataDirs(testInfo).userDataDir, tokenFileName))
      ).toBe(false);

      second = await relaunchApp(testInfo, first.app, withoutKeyring);
      await expectAccountLine(second.window, mara.name, 'Sync paused');
    } finally {
      await (second ?? first).app.close();
    }
  });
});

testWithoutCloud.describe('Signing in without elek.io Cloud', () => {
  testWithoutCloud(
    'an unreachable elek.io Cloud says so above the button',
    async ({ mainWindow }) => {
      // The fixture's Cloud is a closed port, which Core answers with
      // PreconditionFailed
      await setUserViaIpc(mainWindow);
      await navigate(mainWindow, '#/projects/sign-in');

      await signIn(mainWindow, mara);

      await expect(accountRefusal(mainWindow)).toHaveText(
        "Can't reach elek.io Cloud. Check your internet connection and try again."
      );
      await expectAccountLine(mainWindow, 'Test User', 'On this computer');
    }
  );
});
