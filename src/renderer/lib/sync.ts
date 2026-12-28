import { i18n, type MessageDescriptor } from '@lingui/core';
import { msg } from '@lingui/core/macro';
import { parseIpcError } from '@root/src/shared/ipcError';

import { type CoreErrorHandlers } from '@renderer/hooks/useAppMutation';
import {
  NEWER_CORE_VERSION,
  OLDER_CORE_VERSION,
  refusalMessage,
} from '@renderer/lib/coreErrorText';
import { syncConflictOf, type SyncConflict } from '@renderer/lib/syncRefusals';

import { type CoreErrorReason, type CoreErrorType } from '@elek-io/core';

/**
 * Everything Desktop says about a synchronization that did not go through, and
 * about a check of the Git repository that did not either.
 *
 * A sync the editor started is answered in the sync dialog for the five types
 * below and reaches the root error screen for every other one, see
 * [`contributing/error-handling.md`](../../../contributing/error-handling.md).
 * A failed check is answered as a state line in the Project card, which is one
 * of the reads a screen catches itself.
 *
 * Every sentence is a message of the catalog, held as a `MessageDescriptor` so
 * a map at module scope is not read before a catalog is active, and rendered at
 * the moment it is shown: a refused sync through `syncRefusalSentence` below,
 * which picks the one sentence by the cause Core named, then by the kind of
 * refusal [`syncRefusals.ts`](./syncRefusals.ts) reads off the cause, and falls
 * back to the type through [`coreErrorText.ts`](./coreErrorText.ts).
 *
 * The words live here and the shapes Core names live beside them, in
 * `syncRefusals.ts`, which holds no words at all.
 */

/**
 * The `CoreError` types the sync dialog answers.
 *
 * One list, so the sentence a type is worded with and the in-place answer the
 * mutation gives it cannot drift apart: `SYNC_REFUSALS` is exhaustive over it,
 * and `syncRefusalHandlers` builds the mutation's `handled` map from it, which
 * is also what `useAppMutation` derives its `throwOnError` predicate from. A
 * type that is not here reaches the root error screen.
 */
export const SYNC_REFUSAL_TYPES = [
  'Conflict',
  'PreconditionFailed',
  'Unauthorized',
  'Internal',
  'VersionSkew',
] as const satisfies readonly CoreErrorType[];

export type SyncRefusalType = (typeof SYNC_REFUSAL_TYPES)[number];

/**
 * That nothing left this computer, which holds for every refusal: Core pushes
 * nothing until every step before it went through.
 *
 * The line that closes the dialog below the cause's own sentence, in ci's
 * words for it.
 */
export const NOTHING_SYNCED = msg`Nothing was synced, and your changes stay on this computer.`;

/**
 * What a refusal Desktop cannot name says instead.
 *
 * The same fact, since it is the only one that holds whatever stopped the
 * sync, and then the only next step left: syncing again, and whoever set the
 * Project up where that keeps failing. ci asks every message to say what
 * stopped the action and what the person does next, so the sentence that can
 * name no cause carries a next step too, and names none itself.
 *
 * The dialog leads with it and leaves the line above out, so what it says
 * about the changes stands once rather than twice.
 */
export const NOTHING_SYNCED_TRY_AGAIN = msg`Nothing was synced, and your changes stay on this computer. Try again, and ask whoever set up this Project if it keeps failing.`;

/**
 * Why a synchronization stopped, for a refusal that names neither a cause nor a
 * kind, per type.
 *
 * Each sentence names what stopped the sync and what to do next. The two that
 * name something leave out that nothing was synced, which the dialog says once
 * below what it lists, and the three that can name nothing are that fact
 * itself, which is the slot below.
 *
 * The types are Core's, read off its
 * [git-and-sync doc](../../../node_modules/@elek-io/core/docs/git-and-sync.md#errors-during-git-operations):
 * the scan of the integrated tree before the push raises `Conflict`, refused
 * credentials raise `Unauthorized`, and a git command that failed at all, most
 * often a repository nothing can reach, raises `Internal`. Three of the types
 * carry what stopped the sync beside themselves, so none of them keeps a
 * sentence of its own worth writing: a `PreconditionFailed` names a cause,
 * which `SYNC_REFUSAL_CAUSES` words, a `Conflict` names a kind of refusal by
 * what it puts on its cause, which `SYNC_CONFLICTS` words, and a `VersionSkew`
 * names which way the Project's version differs, which is one of those causes.
 * Their slots here are what a refusal naming neither is left with: that
 * nothing was synced and to try again, since every cause or kind the type
 * stands for would be a guess.
 */
export const SYNC_REFUSALS: Record<SyncRefusalType, MessageDescriptor> = {
  Conflict: NOTHING_SYNCED_TRY_AGAIN,
  PreconditionFailed: NOTHING_SYNCED_TRY_AGAIN,
  VersionSkew: NOTHING_SYNCED_TRY_AGAIN,
  Unauthorized: msg`The Git repository refused access, so ask whoever set up this Project.`,
  Internal: msg`The Git repository could not be reached, so check your connection and try again.`,
};

/**
 * A sentence per cause Core names, which is the shape of the map below.
 *
 * Named, so the type check says which cause has no sentence yet rather than
 * only that a mapped type was not satisfied.
 */
export type SyncRefusalCauses = Record<CoreErrorReason, MessageDescriptor>;

/**
 * Why a synchronization stopped, per cause Core named.
 *
 * Core names what it refused a sync for beside the type, as one value of the
 * closed list it exports, so the dialog says the one thing that stopped this
 * sync rather than every cause its type could stand for. Each sentence says
 * what happened and who gets past it, from Core's own
 * [table of causes](../../../node_modules/@elek-io/core/docs/git-and-sync.md#a-refused-sync-names-its-cause),
 * and none of them says that nothing was synced.
 *
 * The map is typed against Core's list, so a cause a Core release adds fails
 * the type check here until it has a sentence of its own. It is the one place
 * that list is kept, which is why the cause crosses IPC as a plain string, see
 * [`shared/ipcError.ts`](../../shared/ipcError.ts).
 *
 * The four that name elek.io Cloud are met by a Project whose Git repository is
 * Cloud's, which is the address its Sync settings are pointed at. Core asks
 * Cloud for that Project's credential, and these are the four answers it
 * refuses the sync on.
 *
 * Two of them no sync names: Core raises `theme_without_version` while it reads
 * the git address a website's theme sits at, and `unreadable_objects` while a
 * build reads a provisioned copy, and a sync does neither. Both are worded all
 * the same, because this map is the one place Core's list is kept, and each
 * sentence says what its cause is about wherever it is met.
 *
 * The two a Project of another version is refused with take the sentences
 * [`coreErrorText.ts`](./coreErrorText.ts) holds for them, so one sentence
 * stands for each wherever it is met. A sync that meets a newer version shows
 * the message about one in place of that sentence, which says what to do by
 * where the update of elek.io Desktop stands, see
 * [`components/newer-version-message.tsx`](../components/newer-version-message.tsx).
 */
export const SYNC_REFUSAL_CAUSES: SyncRefusalCauses = {
  uncommitted_changes: msg`Something outside elek.io Desktop changed this Project's files, so they cannot be synced as they are. Ask whoever set up this Project.`,
  not_on_draft: msg`Something outside elek.io Desktop set this Project to another version of its content, so ask whoever set up this Project.`,
  remote_holds_something_else: msg`The Git repository holds something other than this Project. Ask whoever set up this Project for an empty Git repository.`,
  remote_main_without_draft: msg`The Git repository holds a published Release this computer does not have. Sync on the computer that published it, then sync here again.`,
  remote_without_atomic_push: msg`This Git host cannot take all of the changes in one go, which elek.io Desktop needs. Ask whoever set up this Project for another Git host.`,
  git_lfs_endpoint_unusable: msg`The Git repository will not take this Project's Assets. Ask whoever set up this Project to turn on Git LFS there, or to use another Git host.`,
  textual_conflict: msg`The same text was changed here and on another computer, so the two cannot be put together. Ask whoever set up this Project.`,
  remote_advanced: msg`Somebody else kept syncing with the Git repository while this sync ran. Try again.`,
  read_only_mode: msg`elek.io Desktop is set up to read content only, so it cannot sync. Ask whoever set it up on this computer.`,
  provisioned_copy: msg`This Project is a copy made for building a site, so it cannot sync. Remove it and download the Project again to work on it.`,
  git_library_missing: msg`Git on this computer is missing a part it needs. Ask whoever set up this computer to install it.`,
  remote_names_no_project: msg`The address this Project syncs with names no Project on elek.io Cloud. Ask whoever set up this Project to check it.`,
  project_on_another_host: msg`elek.io Cloud keeps this Project somewhere other than the address it syncs with. Ask whoever set up this Project to check that address.`,
  cloud_unreachable: msg`Can't reach elek.io Cloud. Check your internet connection and try again.`,
  git_host_unreachable: msg`elek.io Cloud could not reach this Project's Git host. Try again later.`,
  theme_without_version: msg`The Git repository a website of this Project is built from has tagged no version yet. Ask whoever set up this Project.`,
  unreadable_objects: msg`Some of this Project's files can't be read, so they cannot be used as they are. Ask whoever set up this Project.`,
  older_core_version: OLDER_CORE_VERSION,
  newer_core_version: NEWER_CORE_VERSION,
};

/**
 * A sentence per kind of refusal Core's scan names, which is the shape of the
 * map below.
 *
 * Named, so the type check says which kind has no sentence yet rather than only
 * that a mapped type was not satisfied.
 */
export type SyncConflictSentences = Record<
  SyncConflict['kind'],
  MessageDescriptor
>;

/**
 * Why a synchronization stopped, per kind of refusal Core's scan of the
 * integrated tree raises.
 *
 * Core refuses a sync with one `Conflict` whatever it found, and names which of
 * the eight things it checks for only by the shape it puts on the cause, which
 * [`syncRefusals.ts`](./syncRefusals.ts) reads. So the one sentence the dialog
 * leads with comes from here, and it says what the merge left behind and what
 * to do about it, from Core's own
 * [steps of a sync](../../../node_modules/@elek-io/core/docs/git-and-sync.md#synchronizing).
 *
 * Each one is worded for the editor in front of it rather than for whoever set
 * the Project up. Three of them are nobody's to fix in elek.io Desktop, because
 * it opens neither a file it cannot read nor a website, so those say whom to
 * ask, and the rest name the next step in the app. None of them says that
 * nothing was synced, which the dialog says once below what it lists.
 *
 * The map is typed against the readers' own list of kinds, so a kind added
 * there fails the type check here until it has a sentence of its own.
 */
export const SYNC_CONFLICTS: SyncConflictSentences = {
  unreadable: msg`The files below can't be read any more, because the same file was changed here and on another computer. Ask whoever set up this Project.`,
  dangling_references: msg`Each field below points at an Entry or an Asset that no longer exists, because it was deleted here or on another computer. Open each Entry, choose something else or empty the field, then sync again.`,
  mapping_rows: msg`The websites below are set to fill something they no longer ask for, because the Project and the website changed apart. Ask whoever set up this Project.`,
  crowded_one_entry_collections: msg`The Entries below ended up in a Collection that holds one Entry only, because they were added here and on another computer. Delete all but one, then sync again.`,
  unique_values: msg`The Entries below hold one Value in a field that has to differ in each, because they were changed here and on another computer. Open each and change all but one, then sync again.`,
  missing_components: msg`Each field below points at a Component that is no longer in this Project, because it was deleted here or on another computer. Open each and take that Component off the field, then sync again.`,
  component_rings: msg`The Components below hold each other in a ring, so each of them would contain itself. Open one of them and take the Component it holds off its field, then sync again.`,
  shared_slugs: msg`The Collections, Components or Assets below ended up under one slug, because each was added here and on another computer. Open each and give all but one another slug, then sync again.`,
  shared_names: msg`The websites below ended up under one name, because each was added here and on another computer. Ask whoever set up this Project.`,
};

/** The one sentence a refused synchronization leads with, and what it is about. */
export interface SyncRefusalSentence {
  /** What stopped the sync and what to do next, in the words of the catalog. */
  text: string;
  /**
   * Whether that sentence already says that nothing was synced, which is what
   * a refusal naming neither a cause nor a kind leads with, so the dialog does
   * not say it twice.
   */
  saysNothingWasSynced: boolean;
  /**
   * The kind of refusal the sentence is about, with what Core named, or
   * `undefined` for a refusal that names none. Read here rather than in the
   * dialog, so the sentence and the list below it cannot disagree about which
   * refusal this is.
   */
  conflict: SyncConflict | undefined;
  /**
   * Whether a newer version of elek.io saved the Project in the Git
   * repository, which the dialog answers with the message about a newer
   * version in place of the sentence: what to do then is the update of elek.io
   * Desktop rather than anything in the Project.
   */
  isNewerVersion: boolean;
}

/**
 * What a refused synchronization says: the cause Core named, the kind of
 * refusal it put on the cause, or, where it named neither and for a cause or a
 * kind this build has no sentence for, that nothing was synced and to try
 * again.
 *
 * The cause is looked up rather than taken as a key, so a value a newer Core
 * names falls back the same way a refusal without one does, which is the one
 * answer that stays true whatever stopped it. A kind falls back the same way,
 * since a `Conflict` whose cause no reader matches is a refusal this build
 * cannot tell apart.
 */
export function syncRefusalSentence(error: unknown): SyncRefusalSentence {
  const { type, reason } = parseIpcError(error);
  // The cause wins, so the kind of refusal is read only where the cause has no
  // sentence of its own. Asked of the map directly, because `refusalMessage`
  // answers with a sentence either way and this is the one caller that has to
  // know whether the cause was the one that answered.
  const conflict =
    reason !== undefined && Object.hasOwn(SYNC_REFUSAL_CAUSES, reason)
      ? undefined
      : syncConflictOf(error);
  const message =
    conflict === undefined
      ? refusalMessage(
          { type, reason },
          { causes: SYNC_REFUSAL_CAUSES, types: SYNC_REFUSALS },
          NOTHING_SYNCED_TRY_AGAIN
        )
      : SYNC_CONFLICTS[conflict.kind];

  return {
    text: i18n._(message),
    saysNothingWasSynced: message === NOTHING_SYNCED_TRY_AGAIN,
    conflict,
    isNewerVersion: type === 'VersionSkew' && reason === 'newer_core_version',
  };
}

/**
 * The `handled` map of the synchronize mutation: every type above answered the
 * same way, which is the dialog while focus is still on Sync and a toast with
 * Retry once it has moved on.
 */
export function syncRefusalHandlers(
  answer: (error: unknown) => void
): CoreErrorHandlers {
  const handlers: CoreErrorHandlers = {};

  for (const type of SYNC_REFUSAL_TYPES) {
    handlers[type] = answer;
  }

  return handlers;
}

/**
 * What a failed check of the Git repository says in the Project card.
 *
 * `getChanges()` asks the remote before it counts, so it fails the two ways
 * talking to a remote fails: the remote refused the credentials, which Core
 * raises as `Unauthorized`, and the git command failed at all, which Core
 * raises as `Internal` and which an unreachable repository is by far the most
 * common cause of. ci draws the line for a repository that cannot be reached,
 * and one that answered and refused is not unreachable, so each gets its own.
 *
 * Anything else answers `unreachable` too, because the card has to say
 * something true and nothing could be counted whichever way this one call
 * failed. The failure is logged either way, the way a pane's boundary logs one.
 */
export function checkRefusal(error: unknown): 'refused' | 'unreachable' {
  const { type } = parseIpcError(error);

  return type === 'Unauthorized' ? 'refused' : 'unreachable';
}
