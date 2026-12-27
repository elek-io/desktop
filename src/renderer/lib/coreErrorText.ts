import { i18n, type MessageDescriptor } from '@lingui/core';
import { msg } from '@lingui/core/macro';

import { type CoreErrorReason, type CoreErrorType } from '@elek-io/core';

/**
 * Maps a CoreError's `type` (preserved across IPC, see
 * [`shared/ipcError.ts`](../../shared/ipcError.ts)) to short, user-facing copy.
 *
 * Every sentence is a message of the catalog, held as a `MessageDescriptor` so
 * a map at module scope is not read before a catalog is active, and rendered
 * through `i18n._` at the moment it is shown. A consumer passes
 * context-specific overrides and a fallback for the types it does not override,
 * as descriptors too. This is the single seam that maps a `type` to a localized
 * string, see contributing/renderer/internationalization.md.
 *
 * `refusalMessage` below puts the cause Core named in front of the type, for a
 * refusal that carries one.
 */

/** App-wide, jargon-free copy per type, used when a consumer gives no fallback. */
const GENERIC_CORE_ERROR_TEXT: Record<CoreErrorType, MessageDescriptor> = {
  NotFound: msg`What you were looking for could not be found.`,
  BadRequest: msg`Some of the information provided was not valid.`,
  Unauthorized: msg`You need to set up a user before doing this.`,
  Conflict: msg`This change conflicts with the current state. Please review and try again.`,
  PreconditionFailed: msg`A required condition was not met, so the action was stopped.`,
  UpgradeFailed: msg`Upgrading this Project did not work.`,
  VersionSkew: msg`Another version of elek.io saved this, so this version cannot open it. Ask whoever set up this Project.`,
  RateLimited: msg`Too much was sent from here recently. Please try again shortly.`,
  Internal: msg`Something went wrong. Please try again.`,
};

/** Shown when the error carries no known type (a non-CoreError) and no fallback. */
const DEFAULT_CORE_ERROR_TEXT = msg`Something went wrong. Please try again.`;

/**
 * The two reasons Core refuses a Project of another major or minor with, each
 * saying what to do about it.
 *
 * Core opens a Project while the major and the minor of the version in its
 * `project.json` match its own, and names which way it differs beside the
 * `VersionSkew` it refuses with, see Core's
 * [which Core opens a Project](../../../node_modules/@elek-io/core/docs/schema-changes.md#which-core-opens-a-project).
 * The two need opposite things of the person: an older Project is upgraded
 * here, and a newer one needs the update of elek.io Desktop that reads it.
 *
 * `refusalMessage` reads them after the caller's own causes, so a screen that
 * says it in its own words, such as the message about a newer version, keeps
 * them, and every other refusal gets the sentence of the reason it carries
 * rather than the one of its type, which could only name one of the two.
 */
export const NEWER_CORE_VERSION = msg`A newer version of elek.io saved this Project. Install the update to open it.`;
export const OLDER_CORE_VERSION = msg`An older version of elek.io saved this Project. Upgrade it on the Projects page to open it in this version.`;

const VERSION_SKEW_TEXT: Partial<Record<CoreErrorReason, MessageDescriptor>> = {
  newer_core_version: NEWER_CORE_VERSION,
  older_core_version: OLDER_CORE_VERSION,
};

/**
 * The message a decoded CoreError type is answered with. A matching `override`
 * wins, then the consumer's `fallback` (its own generic copy), then the
 * app-wide generic, and finally the default for an unknown type.
 *
 * Held back as the descriptor for a caller that has to know which message
 * answered rather than only its words, which is what `refusalMessage` below
 * hands on. The sync dialog needs it: a refusal whose sentence is already the
 * one saying that nothing was synced must not repeat it below, see
 * [`sync.ts`](./sync.ts).
 */
export function coreErrorMessage(
  type: CoreErrorType | undefined,
  overrides?: Partial<Record<CoreErrorType, MessageDescriptor>>,
  fallback?: MessageDescriptor
): MessageDescriptor {
  const override = type !== undefined ? overrides?.[type] : undefined;
  if (override !== undefined) {
    return override;
  }
  if (fallback !== undefined) {
    return fallback;
  }
  if (type !== undefined) {
    return GENERIC_CORE_ERROR_TEXT[type];
  }
  return DEFAULT_CORE_ERROR_TEXT;
}

/**
 * The message a refusal is answered with: the cause Core named first, then its
 * type, then the caller's fallback.
 *
 * Core names what it refused for beside the type wherever it has a value for
 * it, so a refusal that carries one is answered by the one thing that stopped
 * this call rather than by every cause its type could stand for. A caller
 * passes a sentence per cause it words, a sentence per type for the refusals
 * that name no cause, and a fallback for everything else.
 *
 * The cause is looked up rather than taken as a key, so a value a newer Core
 * names falls back the same way a refusal without one does, and a value that
 * happens to be an inherited member, such as `toString`, answers nothing
 * rather than something of `Object.prototype`. That is why the cause crosses
 * IPC as a plain string, see
 * [`shared/ipcError.ts`](../../shared/ipcError.ts).
 *
 * A `VersionSkew` the caller words no cause for is answered by
 * `VERSION_SKEW_TEXT`, so the sentence says which way the Project's version
 * differs rather than the type's, which holds for neither on its own.
 *
 * Held back as the descriptor rather than its words, for the same reason
 * `coreErrorMessage` is: the sync dialog has to know which message answered,
 * see [`sync.ts`](./sync.ts).
 */
export function refusalMessage(
  refusal: { type: CoreErrorType | undefined; reason: string | undefined },
  sentences: {
    causes?: Partial<Record<CoreErrorReason, MessageDescriptor>>;
    types?: Partial<Record<CoreErrorType, MessageDescriptor>>;
  },
  fallback?: MessageDescriptor
): MessageDescriptor {
  // Read under a string key, which is what the cause arrives as. `hasOwn` is
  // what keeps an inherited member out, since the index itself would answer
  // with one.
  const byCause: Record<string, MessageDescriptor | undefined> =
    sentences.causes ?? {};
  const cause =
    refusal.reason !== undefined && Object.hasOwn(byCause, refusal.reason)
      ? byCause[refusal.reason]
      : undefined;

  const byVersion: Record<string, MessageDescriptor | undefined> =
    VERSION_SKEW_TEXT;
  const version =
    refusal.reason !== undefined && Object.hasOwn(byVersion, refusal.reason)
      ? byVersion[refusal.reason]
      : undefined;

  return (
    cause ??
    version ??
    coreErrorMessage(refusal.type, sentences.types, fallback)
  );
}

/**
 * Returns copy for a decoded CoreError type, rendered through the active
 * catalog at the moment it is shown.
 */
export function describeCoreError(
  type: CoreErrorType | undefined,
  overrides?: Partial<Record<CoreErrorType, MessageDescriptor>>,
  fallback?: MessageDescriptor
): string {
  return i18n._(coreErrorMessage(type, overrides, fallback));
}
