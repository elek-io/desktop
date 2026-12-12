import { Trans } from '@lingui/react/macro';
import { Trash2 } from 'lucide-react';
import { type ReactElement, type ReactNode } from 'react';

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@renderer/components/ui/alert-dialog';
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

// The two dialogs of one delete: the one that asks first, and the one that
// takes its place where Core refused to delete it.
//
// Every delete of something kept on this computer is drawn by this, so an
// Entry, an Asset, a Collection and a Component all ask the same way: the
// question names what goes, one sentence says what goes with it and who it
// reaches, and the red button names what goes rather than saying only Delete,
// as ci rules for deleting. The Project's own Remove is not one of these: it
// stands at the end of its Settings and says what cannot be brought back.
//
// What is refused stays with the caller, because what a refusal says belongs to
// the type Core refused with, see contributing/error-handling.md.

/** What stands in the delete's place where Core refused it. */
export interface DeleteRefusal {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Its head, such as "Could not delete this Asset". */
  title: string;
  /** Why it could not go, in the words of the type Core refused with. */
  says: ReactNode;
  /**
   * What it names below that sentence, such as each Entry that still points at
   * this one. The dialog takes the width of a list where it has one, and
   * nothing below the sentence where the refusal names no object.
   */
  names?: ReactNode;
}

export interface DeleteDialogProps {
  /** Whether the dialog that asks first stands open. */
  open: boolean;
  /** Takes that dialog off screen, which deletes nothing. */
  onOpenChange: (open: boolean) => void;
  /** The question in its head, which names what goes. */
  question: string;
  /** What goes and who it reaches, in one sentence. */
  reach: ReactNode;
  /** The red button's own words, which name what goes. */
  confirm: string;
  /**
   * Deletes it. The dialog stays open until the delete has answered, so a
   * refusal can take its place rather than opening behind it.
   */
  onConfirm: () => void;
  refusal: DeleteRefusal;
}

/**
 * The dialog that asks before something is deleted, and the refusal that takes
 * its place.
 *
 * Its red button is a `Button` rather than the alert dialog's own action, so
 * the dialog stays until the delete answered. The caller closes it, in the same
 * step that opens the refusal, and leaves the screen it was pressed on where
 * the delete went through.
 */
export function DeleteDialog({
  open,
  onOpenChange,
  question,
  reach,
  confirm,
  onConfirm,
  refusal,
}: DeleteDialogProps): ReactElement {
  return (
    <>
      <AlertDialog open={open} onOpenChange={onOpenChange}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{question}</AlertDialogTitle>
            <AlertDialogDescription>{reach}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel variant="ghost">
              <Trans>Cancel</Trans>
            </AlertDialogCancel>
            <Button variant="destructive" Icon={Trash2} onClick={onConfirm}>
              {confirm}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={refusal.open} onOpenChange={refusal.onOpenChange}>
        {/* As wide as the sync dialog where it lists what Core named, so a
        title has the room the list is there for, and the dialog's own width
        where the refusal is one sentence. */}
        <DialogContent
          className={refusal.names === undefined ? undefined : 'sm:max-w-xl'}
        >
          <DialogHeader>
            <DialogTitle>{refusal.title}</DialogTitle>
            <DialogDescription>{refusal.says}</DialogDescription>
          </DialogHeader>
          {refusal.names === undefined ? null : (
            <DialogBody>{refusal.names}</DialogBody>
          )}
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="ghost" />}>
              <Trans>Close</Trans>
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
