import { useLingui } from '@lingui/react/macro';
import { parseIpcError } from '@root/src/shared/ipcError';
import type { FieldValues, UseFormReturn } from 'react-hook-form';

import { type CoreErrorHandlers } from '@renderer/hooks/useAppMutation';

import { type CoreErrorReason } from '@elek-io/core';

// The one map of the refusals every save answers, whatever it saves: an Entry,
// a Collection's or a Component's settings, an Asset or a Project's settings.
// Core refuses each of them the same way while the Project sits off the branch
// it writes to, so one hook words it once and every form says it the same way.
//
// The sentence stands on the form itself rather than below a field, because
// nothing in the form is wrong: what stops the save is the state the Project is
// in, which whoever set it up puts back. `FormActions` draws it above Save, see
// contributing/renderer/forms.md.
//
// A `PreconditionFailed` Core refused for anything else is thrown on, so it
// still reaches the root error boundary rather than being worded as this one.
//
// See contributing/error-handling.md.

/** What Core names a Project sitting off the branch every change is written to. */
// One value of Core's own list of causes, which is a name for code to branch on
// rather than words anybody reads, which is why `pnpm lint` leaves it alone
// where it stands against Core's type. Held against that list, so a Core
// release that renames the cause is a compile error here rather than seven
// saves that stop answering, see
// contributing/error-handling.md#what-the-reason-carries.
const NOT_ON_DRAFT = 'not_on_draft' satisfies CoreErrorReason;

/**
 * The `handled` map every form's save adds to its own.
 *
 * Takes the form rather than a setter, so each site passes what it already
 * holds and no screen writes a path of its own.
 */
export function useSaveRefusals<
  TFieldValues extends FieldValues,
  TTransformedValues extends FieldValues = TFieldValues,
>(
  form: UseFormReturn<TFieldValues, unknown, TTransformedValues>
): CoreErrorHandlers {
  const { t } = useLingui();

  return {
    PreconditionFailed: (error) => {
      const { reason } = parseIpcError(error);

      if (reason !== NOT_ON_DRAFT) {
        throw error;
      }

      // Focus is deliberately left on Save: the save can be pressed again once
      // the Project is back, and the sentence carries `role="alert"`, so it is
      // announced where it stands. The same rule the refusals of an Entry's
      // own fields follow, see `useEntryRefusals`.
      form.setError('root', {
        type: 'core',
        message: t`Nothing was saved. Something outside elek.io Desktop set this Project to another version of its content, so ask whoever set up this Project.`,
      });
    },
  };
}
