import { expect, test } from '@playwright/test';
import electronUpdater from 'electron-updater';
import { tmpdir } from 'node:os';

import {
  FEED_URL_VARIABLE,
  isPasswordAsked,
  namesTheInstall,
  RELEASE_FEED_URL,
  updateFeedUrl,
} from '../../src/main/updater.js';
import { updateStateSchema } from '../../src/shared/updateState.js';

/**
 * What decides where elek.io Desktop asks for an update and what it says
 * about one, which no window shows: a release build is not what the E2E suite
 * runs, and the updater a `.deb` gets is not the one the unpacked build gets.
 */

/** An app as electron-updater reads it, so an updater runs without Electron. */
const app: ConstructorParameters<typeof electronUpdater.DebUpdater>[1] = {
  version: '1.0.0',
  name: 'elek.io Desktop',
  isPackaged: true,
  appUpdateConfigPath: '',
  userDataPath: tmpdir(),
  baseCachePath: tmpdir(),
  whenReady: async () => {},
  relaunch: () => {},
  quit: () => {},
  onQuit: () => {},
};

test.describe('Where an update comes from', () => {
  const elsewhere = { [FEED_URL_VARIABLE]: 'http://127.0.0.1:1/desktop' };

  test('a release build asks its own HTTPS feed, whatever the variable names', () => {
    for (const platform of ['win32', 'linux'] as const) {
      expect(
        updateFeedUrl({ isRelease: true, platform, environment: elsewhere })
      ).toBe(RELEASE_FEED_URL);
      expect(
        updateFeedUrl({ isRelease: true, platform, environment: {} })
      ).toBe(RELEASE_FEED_URL);
    }
    expect(RELEASE_FEED_URL).toBe('https://download.elek.io/desktop');
  });

  test('any other build asks only the feed the variable names', () => {
    expect(
      updateFeedUrl({ isRelease: false, platform: 'linux', environment: {} })
    ).toBeNull();
    expect(
      updateFeedUrl({
        isRelease: false,
        platform: 'win32',
        environment: { [FEED_URL_VARIABLE]: '' },
      })
    ).toBeNull();
    expect(
      updateFeedUrl({
        isRelease: false,
        platform: 'linux',
        environment: elsewhere,
      })
    ).toBe(elsewhere[FEED_URL_VARIABLE]);
  });

  test('macOS asks no feed, not even in a release build', () => {
    for (const isRelease of [true, false]) {
      expect(
        updateFeedUrl({ isRelease, platform: 'darwin', environment: elsewhere })
      ).toBeNull();
    }
  });
});

test.describe('What an update says about itself', () => {
  test('the system asks for a password for a .deb, an .rpm and a .pacman alone', () => {
    expect(isPasswordAsked(new electronUpdater.DebUpdater(null, app))).toBe(
      true
    );
    expect(isPasswordAsked(new electronUpdater.RpmUpdater(null, app))).toBe(
      true
    );
    expect(isPasswordAsked(new electronUpdater.PacmanUpdater(null, app))).toBe(
      true
    );
    expect(isPasswordAsked(new electronUpdater.NsisUpdater(null, app))).toBe(
      false
    );
    expect(
      isPasswordAsked(new electronUpdater.AppImageUpdater(null, app))
    ).toBe(false);
  });

  test('the lines that name the install stay out of the log', () => {
    const id = '8d1b6a2e-3c4f-5a6b-9c8d-7e6f5a4b3c2d';

    expect(namesTheInstall(`Generated new staging user ID: ${id}`)).toBe(true);
    expect(
      namesTheInstall(
        `Staging percentage: 0.5, percentage: 0.25, user id: ${id}`
      )
    ).toBe(true);
    expect(
      namesTheInstall(
        `Staging user id file exists, but content was invalid: ${id}`
      )
    ).toBe(true);
    expect(namesTheInstall('Checking for update')).toBe(false);
  });

  test('a feed whose release notes are no text does not cross to the window', () => {
    const ready = {
      status: 'ready',
      version: '99.0.0',
      isPasswordAsked: false,
    };

    expect(
      updateStateSchema.safeParse({ ...ready, releaseNotes: 'Notes.' }).success
    ).toBe(true);
    expect(
      updateStateSchema.safeParse({ ...ready, releaseNotes: null }).success
    ).toBe(true);
    expect(
      updateStateSchema.safeParse({
        ...ready,
        releaseNotes: [{ version: '99.0.0', note: '<b>Notes</b>' }],
      }).success
    ).toBe(false);
  });
});
