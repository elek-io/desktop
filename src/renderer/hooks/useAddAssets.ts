import { zodResolver } from '@hookform/resolvers/zod';
import { i18n, type MessageDescriptor } from '@lingui/core';
import { msg, plural } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import { parseIpcError } from '@root/src/shared/ipcError';
import { errorLogAttributes } from '@root/src/shared/logError';
import { useEffect, useMemo, useState } from 'react';
import {
  useFieldArray,
  type FieldArrayWithId,
  type SubmitHandler,
  type UseFormReturn,
} from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';

import { useAppForm } from '@renderer/hooks/useAppForm';
import { useAppMutation } from '@renderer/hooks/useAppMutation';
import { useProject } from '@renderer/hooks/useProject';
import { assetNameFromFilePath } from '@renderer/lib/assetFile';
import { refusalMessage } from '@renderer/lib/coreErrorText';
import { countEmptyFields, emptyFieldsReason } from '@renderer/lib/emptyFields';
import { SYNC_REFUSAL_CAUSES } from '@renderer/lib/sync';
import { queryOptions } from '@renderer/queries';

import {
  createAssetSchema,
  slug,
  type Asset,
  type CoreErrorReason,
  type CoreErrorType,
} from '@elek-io/core';

// Adding Assets: one row per picked file, each asking for the name, the slug
// and the description Core requires before any of them is stored.
//
// This is the form behind the rows, which the Assets screen draws in its pane
// and the Asset picker in a dialog of its own. The form belongs to the screen
// that holds it, as every form does, which is what lets the picker's dialog
// keep its button pinned outside the rows that scroll. The rows themselves are
// in components/forms/asset-rows.tsx.
//
// See contributing/renderer/forms.md#adding-several-assets-at-once.

/**
 * One picked file as the form holds it, which is exactly what the create takes.
 *
 * `projectId` and `filePath` are no fields anybody fills. They ride along so
 * one row is the props of the call it becomes and Core's own create schema
 * checks the row as it stands. `filePath` is also where a refusal about the
 * file rather than about a field lands, which is the line below the row's own
 * name, see `AssetRowRefusal`.
 */
export type AssetRow = z.infer<typeof createAssetSchema>;

/** Every picked file, as the one form that adds them all holds them. */
export interface AddAssetsValues {
  rows: AssetRow[];
}

/**
 * Core's own create schema, once per row, which is what every row's rules and
 * refusals are read off.
 */
const addAssetsSchema = z.object({
  rows: z.array(createAssetSchema).min(1),
});

/**
 * What a row says below its file's name, per cause Core named.
 *
 * Core refuses a create with `PreconditionFailed` in read-only mode, on a
 * provisioned copy, off the `draft` branch and while an Asset of the Project
 * does not read. The last two say the same thing wherever they are met, so
 * they are read from the one map that keeps Core's list of causes, and the
 * first two are worded for an add here, because that map words them for a
 * sync.
 */
const ROW_REFUSAL_CAUSES = {
  not_on_draft: SYNC_REFUSAL_CAUSES.not_on_draft,
  unreadable_objects: SYNC_REFUSAL_CAUSES.unreadable_objects,
  read_only_mode: msg`elek.io Desktop is set up to read content only, so it cannot add this file. Ask whoever set it up on this computer.`,
  provisioned_copy: msg`This Project is a copy made for building a site, so nothing can be added to it. Remove it and download the Project again to work on it.`,
} satisfies Partial<Record<CoreErrorReason, MessageDescriptor>>;

/** What a row says for a type Core refused it with that names no cause. */
const ROW_REFUSAL_TYPES = {
  BadRequest: msg`elek.io Desktop does not know this kind of file, so it cannot become an Asset. Pick another file.`,
} satisfies Partial<Record<CoreErrorType, MessageDescriptor>>;

/**
 * What a row says for anything else, which is the one thing that is true
 * whatever stopped it, with the step left either way.
 */
const ROW_NOT_ADDED = msg`This file was not added. Try it again, and ask whoever set up this Project if it keeps failing.`;

/**
 * Every `CoreError` type, answered by the loop below rather than by the
 * mutation, which is the second deliberate departure from the recipe in
 * contributing/error-handling.md and the reason for it:
 *
 * One mutation runs every row, so its error state is the last call's. A type
 * left to the boundary therefore reaches it only where the last row raised it:
 * the same unreadable file is swallowed in the middle of the rows and takes
 * the whole pane, with every row still typed, as the last of them. So each
 * row's failure is caught in the loop, which is the one place that knows which
 * row Core refused and where that row stands, and the decision what the screen
 * says is made once after it.
 *
 * Exhaustive over `CoreErrorType`, so a type a Core release adds is a compile
 * error here rather than a row that says nothing. An error carrying no type at
 * all is a bug of our own IPC rather than a Core failure, and `useAppMutation`
 * still routes it to the boundary.
 *
 * The handlers do nothing, because the loop words every refusal itself. What
 * this map is for is `useAppMutation`'s predicate and the suppression of the
 * wrapper's toast and log that comes with it, so no row's failure reaches a
 * toast, see `queries/options/assetOptions.ts`.
 */
function rowRefusalHandlers(): Record<CoreErrorType, () => void> {
  const onTheRow = (): void => undefined;

  return {
    NotFound: onTheRow,
    BadRequest: onTheRow,
    Unauthorized: onTheRow,
    Conflict: onTheRow,
    PreconditionFailed: onTheRow,
    UpgradeFailed: onTheRow,
    VersionSkew: onTheRow,
    RateLimited: onTheRow,
    Internal: onTheRow,
  };
}

/** Where one row's own field sits on the form, such as `rows.2.slug`. */
export function rowPath<TKey extends keyof AssetRow>(
  at: number,
  key: TKey
): `rows.${number}.${TKey}` {
  // A form field's path, which react-hook-form reads, rather than words.
  // eslint-disable-next-line lingui/no-unlocalized-strings
  return `rows.${at}.${key}`;
}

/** What the screen that holds the rows needs to draw and submit them. */
export interface AddAssets {
  form: UseFormReturn<AddAssetsValues>;
  /** One entry per row that is still there, each with a key of its own. */
  fields: FieldArrayWithId<AddAssetsValues, 'rows'>[];
  /** The schema the form checks against, which its fields read their rules off. */
  schema: unknown;
  /** Tries each row in turn, see `useAddAssets`. */
  onSubmit: SubmitHandler<AddAssetsValues>;
  /** Why nothing can be added yet, or `undefined` while it can be. */
  blockedBy: string | undefined;
  /** What the button reads, such as "Add 3 Assets". */
  submitLabel: string;
}

/** One row Core refused, by what it says and where that belongs. */
interface RowRefusal {
  /**
   * Where the row stands in the list the refusals are written against, which
   * is the list once the added rows have left it.
   */
  at: number;
  /**
   * Which of the row's paths the refusal lands on: `slug` for a slug another
   * Asset holds, which is about that field, and `filePath` for everything
   * else, which is about the file and stands below its name.
   */
  key: 'slug' | 'filePath';
  message: string;
}

/**
 * The form behind Add Asset: one row per picked file, and a submit that tries
 * each row in turn.
 *
 * Each row is created on its own, so what Core refuses stops that row alone:
 * the rows added before it stay added, the refused one keeps what was typed
 * and says below itself what is wrong, and the first Slug of a slug another
 * Asset holds takes the focus. One toast says how many were added, rather than
 * one per row, which is why the create itself raises none, see
 * `queries/options/assetOptions.ts`. How many rows were not added stands once
 * above the button, whatever refused them.
 *
 * `onEveryRowAdded` runs only once no row is left, which is what lets the pane
 * open the first new Asset and the picker's dialog close.
 */
export function useAddAssets({
  filePaths,
  onEveryRowAdded,
}: {
  filePaths: string[];
  onEveryRowAdded: (addedAssets: Asset[]) => Promise<void> | void;
}): AddAssets {
  const { t } = useLingui();
  const { projectId } = useProject();
  // One row per picked file, with the file's own name offered and a slug
  // suggested from it, so a file called `logo.png` is added as `logo` without
  // anybody typing either again.
  const picked = useMemo<AddAssetsValues>(
    () => ({
      rows: filePaths.map((filePath) => {
        const name = assetNameFromFilePath(filePath);

        return {
          projectId: projectId,
          filePath: filePath,
          name: name,
          slug: slug(name),
          description: '',
        };
      }),
    }),
    [filePaths, projectId]
  );
  const form = useAppForm<AddAssetsValues>({
    resolver: zodResolver(addAssetsSchema),
    defaultValues: picked,
    // Filled from the picked files rather than from a mount of its own, so Add
    // Asset pressed again while the rows are open takes the new files and the
    // names that come with them.
    values: picked,
    // The one form that does not keep what was typed over what fills it: a
    // second pick is another set of files, so a name typed for the third of
    // three would land on a file nobody typed it for, and a shorter pick would
    // leave a row behind with no file at all. Nothing but a pick fills these
    // rows, so there is no refetch to lose anything to.
    resetOptions: { keepDirtyValues: false },
  });
  const { fields, remove } = useFieldArray({
    control: form.control,
    name: 'rows',
  });
  const { mutateAsync: createAsset } = useAppMutation(
    queryOptions.assets.create,
    { handled: rowRefusalHandlers() }
  );
  // Which row's Slug the focus goes to, held until the refusals are on screen.
  const [refusedSlugAt, setRefusedSlugAt] = useState<number | null>(null);
  const typed = form.watch('rows');
  const blockedBy = emptyFieldsReason(
    countEmptyFields(
      typed.flatMap((row) => [row.name, row.slug, row.description])
    )
  );

  /** What one row says, and which of its paths that lands on. */
  const refusalOnRow = (error: unknown): Omit<RowRefusal, 'at'> => {
    const { type, reason } = parseIpcError(error);

    // The one refusal a field of the row is wrong about, so it stands below
    // that Slug rather than below the file's name.
    if (type === 'Conflict') {
      return {
        key: 'slug',
        message: t`Another Asset in this Project already uses this slug. Choose another one.`,
      };
    }

    return {
      key: 'filePath',
      message: i18n._(
        refusalMessage(
          { type, reason },
          { causes: ROW_REFUSAL_CAUSES, types: ROW_REFUSAL_TYPES },
          ROW_NOT_ADDED
        )
      ),
    };
  };

  const onSubmit: SubmitHandler<AddAssetsValues> = async ({ rows }) => {
    const added: Asset[] = [];
    const addedAt: number[] = [];
    const refused: RowRefusal[] = [];

    for (const [at, row] of rows.entries()) {
      try {
        added.push(
          // The keys the call takes, named rather than spread, so nothing the
          // form carries for itself reaches Core.
          await createAsset({
            projectId: row.projectId,
            filePath: row.filePath,
            name: row.name,
            slug: row.slug,
            description: row.description,
          })
        );
        addedAt.push(at);
        continue;
      } catch (error) {
        // A row's place in the list the refusals are written against is its
        // index less the rows that left it, and only an added row ever leaves.
        refused.push({ at: at - addedAt.length, ...refusalOnRow(error) });

        // Handling every type in place suppresses the wrapper's own record,
        // see `rowRefusalHandlers`, so a failure is written down here instead.
        // A slug another Asset holds is not, as no refusal answered in place
        // is: it is the editor's own to fix and the row says how.
        if (parseIpcError(error).type !== 'Conflict') {
          const { message } = parseIpcError(error);
          void window.ipc.core.logger
            .error({
              source: 'desktop',
              message: `Failed to add an Asset: ${message}`,
              meta: errorLogAttributes(error),
            })
            .catch(() => undefined);
        }
      }
    }

    // Said once for all of them, as ci rules, and only where something was
    // added at all.
    if (added.length > 0) {
      toast.success(
        t`${plural(added.length, {
          one: '# Asset added',
          other: '# Assets added',
        })}`
      );
    }

    // An added row leaves the list, so what is left is what still has to be
    // answered. The refusals go on afterwards, against the places the rows
    // then stand in.
    remove(addedAt);

    for (const refusal of refused) {
      form.setError(rowPath(refusal.at, refusal.key), {
        type: 'core',
        message: refusal.message,
      });
    }

    // How many rows were not added, once and above the button, whatever
    // refused them, since each row says why below its own name. It goes with
    // the next press, which replaces every error of this submit.
    if (refused.length > 0) {
      form.setError('root', {
        type: 'core',
        message: t`${plural(refused.length, {
          one: '# file was not added. It says why below its name.',
          other: '# files were not added. Each says why below its name.',
        })}`,
      });
    }

    // The first Slug a slug another Asset holds was refused on takes the
    // focus, which is ci's rule for these rows. Nothing else moves it: a row
    // whose file is the problem has no field to fix, so focus stays on the
    // button, where the line above it is announced.
    const firstSlug = refused.find((refusal) => refusal.key === 'slug');
    if (firstSlug !== undefined) {
      setRefusedSlugAt(firstSlug.at);
    }

    if (added.length === rows.length) {
      await onEveryRowAdded(added);
    }
  };

  // Placed a render after the refusals are said, as every focus a form moves
  // is: the line above the button appears with them, which takes the button
  // that was pressed off the screen, and the picker's dialog answers a focus
  // lost inside it by taking it to the dialog itself.
  useEffect(() => {
    if (refusedSlugAt === null) {
      return;
    }

    form.setFocus(rowPath(refusedSlugAt, 'slug'));
    setRefusedSlugAt(null);
  }, [refusedSlugAt, form]);

  return {
    form,
    fields,
    schema: addAssetsSchema,
    onSubmit,
    blockedBy,
    submitLabel: t`${plural(fields.length, {
      one: 'Add # Asset',
      other: 'Add # Assets',
    })}`,
  };
}
