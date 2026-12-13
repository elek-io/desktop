import { Trans, useLingui } from '@lingui/react/macro';
import { Plus } from 'lucide-react';
import { useId, useState, type ReactElement, type RefObject } from 'react';

import { AssetRows } from '@renderer/components/forms/asset-rows';
import {
  AppForm,
  FormActions,
  SubmitButton,
} from '@renderer/components/ui/app-form';
import { Button } from '@renderer/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@renderer/components/ui/dialog';
import { useAddAssets } from '@renderer/hooks/useAddAssets';

/**
 * Add Asset: the system's file dialog, which takes several files, and then one
 * row per file asking for what Core requires of each.
 *
 * The Assets screen takes the picked files through `onFilesPicked` and opens
 * its own pane for them, which is where that screen asks. A picker has no pane
 * to ask in, so there this button asks in a dialog of its own and the new
 * Assets land in the grid the picker is showing.
 */
export function AddAssetButton({
  onFilesPicked,
  variant = 'outline',
  buttonRef,
}: {
  onFilesPicked?: (filePaths: string[]) => void;
  variant?: 'default' | 'outline';
  /** The button itself, for a screen that puts the focus back on it. */
  buttonRef?: RefObject<HTMLButtonElement | null>;
}): ReactElement {
  const { t } = useLingui();
  const [pickedFilePaths, setPickedFilePaths] = useState<string[]>([]);

  async function onAddAsset(): Promise<void> {
    const result = await window.ipc.electron.dialog.showOpenDialog({
      title: t`Choose files to add as Assets`,
      buttonLabel: t`Add to Assets`,
      properties: ['openFile', 'multiSelections'],
    });

    if (result.canceled === true || result.filePaths.length === 0) {
      return;
    }

    if (onFilesPicked !== undefined) {
      onFilesPicked(result.filePaths);
      return;
    }

    setPickedFilePaths(result.filePaths);
  }

  return (
    <>
      <Button
        ref={buttonRef}
        variant={variant}
        Icon={Plus}
        onClick={async () => onAddAsset()}
      >
        <Trans>Add Asset</Trans>
      </Button>

      {/* Only where this button asks for the three fields itself. A screen that
      opens its own pane for the picked files takes them through
      `onFilesPicked`, and no dialog of this one is ever on screen there. */}
      {onFilesPicked === undefined ? (
        <Dialog
          open={pickedFilePaths.length > 0}
          onOpenChange={(isOpen) => {
            if (isOpen === false) {
              setPickedFilePaths([]);
            }
          }}
        >
          <AddAssetsDialog
            filePaths={pickedFilePaths}
            onAdded={() => setPickedFilePaths([])}
          />
        </Dialog>
      ) : null}
    </>
  );
}

/**
 * The dialog the Asset picker adds in: the same rows the Assets screen's pane
 * draws, scrolling between the head and the button.
 *
 * The button stands in the dialog's own footer, outside the rows, so it stays
 * in view however many files were picked. That is what the detached submit is
 * for, see contributing/renderer/forms.md#detached-submit-buttons.
 */
function AddAssetsDialog({
  filePaths,
  onAdded,
}: {
  filePaths: string[];
  /** Says that every row is an Asset now, which closes the dialog. */
  onAdded: () => void;
}): ReactElement {
  const { t } = useLingui();
  const formId = useId();
  const addAssets = useAddAssets({
    filePaths: filePaths,
    onEveryRowAdded: onAdded,
  });

  return (
    <DialogContent>
      <DialogHeader>
        <DialogTitle>
          <Trans>Add Asset</Trans>
        </DialogTitle>
        <DialogDescription>
          {t`Each file is added once it has a name, a slug and a description.`}
        </DialogDescription>
      </DialogHeader>

      <DialogBody>
        <AppForm
          id={formId}
          form={addAssets.form}
          onSubmit={addAssets.onSubmit}
          schema={addAssets.schema}
          blockedBy={addAssets.blockedBy}
        >
          <AssetRows addAssets={addAssets} />
        </AppForm>
      </DialogBody>

      <DialogFooter>
        <DialogClose render={<Button type="button" variant="ghost" />}>
          <Trans>Cancel</Trans>
        </DialogClose>
        <FormActions
          form={addAssets.form}
          id={formId}
          blockedBy={addAssets.blockedBy}
        >
          <SubmitButton Icon={Plus}>{addAssets.submitLabel}</SubmitButton>
        </FormActions>
      </DialogFooter>
    </DialogContent>
  );
}
