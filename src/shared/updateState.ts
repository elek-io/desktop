import { z } from 'zod';

/**
 * Where an update of elek.io Desktop stands, as the main process tells the
 * window.
 *
 * - `none`: there is no update to install. That is also the answer of a build
 *   that asks no feed, such as a build that is not a release or one for macOS.
 * - `checking`: the app asks the feed whether there is a newer version.
 * - `downloading`: there is one, and it downloads on its own.
 * - `ready`: it downloaded and installs once the editor clicks install.
 * - `installFailed`: it downloaded, but the last install did not go through,
 *   such as when the editor cancelled the system's password prompt. The app
 *   kept running, and the editor can click install again.
 * - `failed`: the app could not ask the feed, or could not download the file
 *   it named.
 *
 * `ready` and `installFailed` carry the version and the release notes, which come from the
 * feed on elek.io's server. That is data from another system, so the main
 * process parses what it read with this schema before it crosses to the
 * window, and the window shows the notes as text. `isPasswordAsked` says
 * whether the system asks for a password to install it, which a `.deb`, an
 * `.rpm` and a `.pacman` do.
 */
const downloaded = {
  version: z.string().min(1),
  releaseNotes: z.string().nullable(),
  isPasswordAsked: z.boolean(),
};

export const updateStateSchema = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('none') }),
  z.strictObject({ status: z.literal('checking') }),
  z.strictObject({ status: z.literal('downloading') }),
  z.strictObject({ status: z.literal('ready'), ...downloaded }),
  z.strictObject({ status: z.literal('installFailed'), ...downloaded }),
  z.strictObject({ status: z.literal('failed') }),
]);

export type UpdateState = z.infer<typeof updateStateSchema>;
