import { zodResolver } from '@hookform/resolvers/zod';
import { plural } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import { parseIpcError } from '@root/src/shared/ipcError';
import { useMemo } from 'react';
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
import { useSaveRefusals } from '@renderer/hooks/useSaveRefusals';
import { assetNameFromFilePath } from '@renderer/lib/assetFile';
import { countEmptyFields, emptyFieldsReason } from '@renderer/lib/emptyFields';
import { queryOptions } from '@renderer/queries';

import { createAssetSchema, slug, type Asset } from '@elek-io/core';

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
 * checks the row as it stands.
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
 * Where one row's own field sits on the form, such as `rows.2.slug`.
 *
 * Written once, so every row binds its three fields, reads its file and lands
 * its refusals at the same paths.
 */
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

/**
 * The form behind Add Asset: one row per picked file, and a submit that tries
 * each row in turn.
 *
 * Each row is created on its own, so a slug another Asset already holds stops
 * that row alone: the rows added before it stay added, the refused one keeps
 * what was typed and says below its Slug what is wrong, and the first such
 * Slug takes the focus. One toast says how many were added, rather than one per
 * row, which is why the create itself raises none, see `queries/options/assetOptions.ts`.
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
  // A refusal about no field at all stands on the form.
  // See contributing/error-handling.md.
  const saveRefusals = useSaveRefusals(form);
  const { mutateAsync: createAsset, handleError: handleSaveError } =
    useAppMutation(queryOptions.assets.create, {
      handled: {
        ...saveRefusals,
        // A slug another Asset holds is said below the row's own Slug, which
        // the submit below does once every row has been tried: it is the one
        // place that knows which row Core refused and where that row stands
        // once the added ones have left the list. Named here so the refusal
        // reaches neither the error boundary nor a toast.
        Conflict: () => undefined,
      },
    });
  const typed = form.watch('rows');
  const blockedBy = emptyFieldsReason(
    countEmptyFields(
      typed.flatMap((row) => [row.name, row.slug, row.description])
    )
  );

  const onSubmit: SubmitHandler<AddAssetsValues> = async ({ rows }) => {
    const added: Asset[] = [];
    const addedAt: number[] = [];
    // Where a slug another Asset holds was refused, counted among the rows
    // that are left once the added ones have gone.
    const refusedSlugs: number[] = [];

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
        if (parseIpcError(error).type === 'Conflict') {
          refusedSlugs.push(at - addedAt.length);
          continue;
        }
        // Everything else is the same for every row, such as a Project sitting
        // off the branch Core writes to, so it stands once on the form itself.
        handleSaveError(error);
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
    // answered. The errors go on afterwards, against the places the rows then
    // stand in.
    remove(addedAt);

    for (const at of refusedSlugs) {
      form.setError(rowPath(at, 'slug'), {
        type: 'conflict',
        message: t`Another Asset in this Project already uses this slug. Choose another one.`,
      });
    }

    const first = refusedSlugs.at(0);
    if (first !== undefined) {
      form.setFocus(rowPath(first, 'slug'));
    }

    if (added.length === rows.length) {
      await onEveryRowAdded(added);
    }
  };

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
