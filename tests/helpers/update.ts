import { type ElectronApplication, type Page } from '@playwright/test';

import type { UpdateState } from '../../src/shared/updateState.js';

/** Where the update stands, as the main process answers the window. */
export async function updateStateViaIpc(page: Page): Promise<UpdateState> {
  return page.evaluate(async () => window.ipc.electron.update.getState());
}

/**
 * Tell the window that the update stands somewhere else, as the main process
 * does on every change, for what only the window decides.
 *
 * The header writes every change it is told into the one query of the update's
 * state, which every screen reads, so this is how a spec puts a screen in front
 * of a state no feed can be arranged into, such as a check that failed.
 */
export async function sendUpdateState(
  app: ElectronApplication,
  state: UpdateState
): Promise<void> {
  await app.evaluate(({ BrowserWindow }, next) => {
    BrowserWindow.getAllWindows()[0]?.webContents.send(
      'electron:update:stateChanged',
      next
    );
  }, state);
}
