import { zodResolver } from '@hookform/resolvers/zod';
import { type MessageDescriptor } from '@lingui/core';
import { msg } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { everyCoreErrorType, parseIpcError } from '@root/src/shared/ipcError';
import { errorLogAttributes } from '@root/src/shared/logError';
import {
  reportAddress,
  type MailReport,
  type ReportError,
} from '@root/src/shared/report';
import {
  AlertCircle,
  ExternalLink,
  FileText,
  GripVertical,
  Mail,
} from 'lucide-react';
import { useEffect, useId, useState, type ReactElement } from 'react';
import { type SubmitHandler } from 'react-hook-form';

import {
  Alert,
  AlertDescription,
  AlertTitle,
} from '@renderer/components/ui/alert';
import {
  AppField,
  AppForm,
  FormActions,
  SubmitButton,
} from '@renderer/components/ui/app-form';
import { Button } from '@renderer/components/ui/button';
import { ButtonGroup } from '@renderer/components/ui/button-group';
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
import { SwitchControl } from '@renderer/components/ui/field-controls';
import { useAppForm } from '@renderer/hooks/useAppForm';
import { useAppMutation } from '@renderer/hooks/useAppMutation';
import { describeCoreError } from '@renderer/lib/coreErrorText';
import { logToCore } from '@renderer/lib/logToCore';
import { queryOptions } from '@renderer/queries';

import { z, type CoreErrorType } from '@elek-io/core';

const GITHUB_ISSUES_URL = 'https://github.com/elek-io/desktop/issues';

export type ReportMode = 'bug' | 'feedback';

/**
 * The one thing the dialog asks for: whether the editor adds their log file.
 *
 * Everything else the mail carries is the main process's own, and what the
 * editor wants to say they write in their mail app.
 */
const reportFormSchema = z.strictObject({ hasLogFile: z.boolean() });

type ReportFormValues = z.infer<typeof reportFormSchema>;

/** Which step of writing the mail failed, which is what the alert says. */
type WriteStep = 'saveLog' | 'openMail';

/** Copy for the one failure each step has words for, keyed by CoreError type. */
const failureDescriptions: Record<
  WriteStep,
  Partial<Record<CoreErrorType, MessageDescriptor>>
> = {
  saveLog: {
    BadRequest: msg`elek.io Desktop could not write the log file where you picked. Choosing another folder usually helps.`,
    Internal: msg`elek.io Desktop could not write the log file where you picked. Choosing another folder usually helps.`,
  },
  openMail: {},
};

const failureTitles: Record<WriteStep, MessageDescriptor> = {
  saveLog: msg`Could not save your log file`,
  openMail: msg`Could not open your mail app`,
};

const failureFallbacks: Record<WriteStep, MessageDescriptor> = {
  saveLog: msg`The log file was not saved, so no email was opened. You can try again.`,
  openMail: msg`No email was opened. The address is below, so you can write it yourself.`,
};

/**
 * The error the screen behind the dialog failed with, as the mail carries it.
 *
 * An empty `type` is an error that is no `CoreError`, which is any ordinary
 * bug of the renderer. The mail then opens with the message alone, the way the
 * error screen's Details do, see `lib/errorDetails.ts`.
 */
function reportErrorOf(error: unknown): ReportError | null {
  if (error === undefined || error === null) {
    return null;
  }

  const { type, message } = parseIpcError(error);

  return { type: type ?? '', message };
}

/**
 * Writing the mail handles **every** `CoreError` type in place, which is the
 * one deliberate departure from the usual recipe in
 * contributing/error-handling.md. Two reasons, and the second is the load
 * bearing one:
 *
 * - The in-place surface is not built for one specific reason. It is a generic
 *   "this step did not go through" alert driven by `describeCoreError`, which
 *   has copy for every type, so an unexpected type still reads sensibly.
 *   Showing an unexpected failure through a dialog meant for one reason is
 *   what the usual rule exists to prevent, and that does not apply here.
 * - One of the two mount points is inside the root error boundary's own
 *   fallback. React cannot catch an error thrown there with the same boundary,
 *   so it escapes to TanStack Router's global catch boundary, which replaces
 *   the crash screen with its bare fallback. A mutation that can be mounted
 *   inside a boundary's fallback must not depend on that boundary.
 *
 * Exhaustive over `CoreErrorType` through `everyCoreErrorType`, so a new type
 * in Core is a compile error rather than a silent escalation. What this does
 * not cover is an error carrying no type at all (a bug in our own IPC plumbing
 * rather than a Core failure), which `useAppMutation` still routes to the
 * boundary by design.
 */
function reportErrorHandlers(
  onFailure: (error: unknown) => void
): Record<CoreErrorType, (error: unknown) => void> {
  return everyCoreErrorType(onFailure);
}

/** A step that did not go through, with what it was. */
interface WriteFailure {
  step: WriteStep;
  error: unknown;
}

/**
 * A failure that we can explain stays inside the dialog, so the editor reads
 * what did not happen and can try again or write the mail themselves.
 */
function ReportFailure({
  failure,
}: {
  failure: WriteFailure | null;
}): ReactElement | null {
  const { i18n } = useLingui();

  if (failure === null) {
    return null;
  }

  const { type } = parseIpcError(failure.error);

  return (
    <Alert variant="destructive">
      <AlertCircle />
      <AlertTitle>{i18n._(failureTitles[failure.step])}</AlertTitle>
      <AlertDescription>
        {describeCoreError(
          type,
          failureDescriptions[failure.step],
          failureFallbacks[failure.step]
        )}
      </AlertDescription>
    </Alert>
  );
}

/**
 * The log file the editor saved, which they drag into the mail.
 *
 * A drag is the one way that works in every mail app and in webmail alike, and
 * Show in folder beside it is the way there for everybody who does not drag,
 * which is what WCAG 2.5.7 asks for. The drag itself is handed to the main
 * process, which drags the file it wrote, so the renderer names no path.
 */
function SavedLogFile({ fileName }: { fileName: string }): ReactElement {
  return (
    <div
      data-slot="report-log-file"
      draggable
      onDragStart={(event) => {
        // Electron drags the file out of the main process, so the drag the
        // renderer started is the one that must not go on.
        event.preventDefault();
        window.ipc.electron.report.dragLog();
      }}
      className="flex items-center gap-2 rounded-lg border border-border bg-subtle px-3 py-2"
    >
      <GripVertical
        aria-hidden="true"
        className="size-4 shrink-0 text-muted-foreground"
      />
      <FileText
        aria-hidden="true"
        className="size-4 shrink-0 text-muted-foreground"
      />
      <span className="min-w-0 flex-1 truncate font-mono text-code">
        {fileName}
      </span>
      <Button
        variant="outline"
        size="sm"
        onClick={() => window.ipc.electron.report.showLog()}
      >
        <Trans>Show in folder</Trans>
      </Button>
    </div>
  );
}

/**
 * What is left to do once the mail app has the mail, and the file it needs.
 *
 * It is said where the editor is looking rather than in a message that takes
 * the focus away from it, which is what `role="status"` answers.
 */
function WhatIsLeft({ fileName }: { fileName: string | null }): ReactElement {
  return (
    <>
      <p role="status" className="text-sm text-foreground">
        {fileName === null ? (
          <Trans>Send the email to {reportAddress}.</Trans>
        ) : (
          <Trans>
            Drag {fileName} into the email, then send it to {reportAddress}.
          </Trans>
        )}
      </p>
      {fileName === null ? null : <SavedLogFile fileName={fileName} />}
    </>
  );
}

/**
 * What the dialog holds for one kind of report, from its question to the mail
 * it opened.
 *
 * Mounted with a `key` of the mode, so switching between the two starts clean
 * rather than carrying the other one's saved file and its status message.
 */
function ReportBody({
  mode,
  defaultHasLogFile,
  error,
  onClose,
}: {
  mode: ReportMode;
  defaultHasLogFile: boolean;
  error: unknown;
  onClose: () => void;
}): ReactElement {
  const { t } = useLingui();
  const formId = useId();
  const [failure, setFailure] = useState<WriteFailure | null>(null);
  /** The mail that was opened, or `null` while none was. */
  const [written, setWritten] = useState<{ fileName: string | null } | null>(
    null
  );

  const { mutateAsync: saveLog, handleError: handleSaveLogError } =
    useAppMutation(queryOptions.report.saveLog, {
      handled: reportErrorHandlers((failed) =>
        setFailure({ step: 'saveLog', error: failed })
      ),
    });
  const { mutateAsync: openMail, handleError: handleOpenMailError } =
    useAppMutation(queryOptions.report.openMail, {
      handled: reportErrorHandlers((failed) =>
        setFailure({ step: 'openMail', error: failed })
      ),
    });

  const form = useAppForm({
    resolver: zodResolver(reportFormSchema),
    defaultValues: { hasLogFile: mode === 'bug' && defaultHasLogFile },
  });

  /**
   * Handling a type in place suppresses the mutation wrapper's toast and log.
   * Every type is handled here, so without this a failure would never be
   * written down at all.
   */
  function logFailure(step: WriteStep, failed: unknown): void {
    const { message } = parseIpcError(failed);
    void logToCore(
      'error',
      `Failed to ${step === 'saveLog' ? 'save the log file of' : 'open the mail app for'} a report: ${message}`,
      errorLogAttributes(failed)
    );
  }

  const write: SubmitHandler<ReportFormValues> = async ({ hasLogFile }) => {
    setFailure(null);

    let fileName: string | null = null;

    if (mode === 'bug' && hasLogFile) {
      try {
        const saved = await saveLog();

        // The editor cancelled the save, so nothing opens and nothing changes.
        if (saved === null) {
          return;
        }

        fileName = saved.fileName;
      } catch (failed) {
        // No mail names a file that is not there.
        handleSaveLogError(failed);
        logFailure('saveLog', failed);
        return;
      }
    }

    const report: MailReport =
      mode === 'bug'
        ? {
            type: 'bug',
            hasLogFile: fileName !== null,
            // The error goes into the mail only with the log file, which is
            // where the editor said what may leave this computer.
            error: fileName === null ? null : reportErrorOf(error),
          }
        : { type: 'feedback' };

    try {
      await openMail(report);
    } catch (failed) {
      handleOpenMailError(failed);
      logFailure('openMail', failed);
      // The address and the file stand below either way, so an editor whose
      // mail app did not open can still send the report.
    }

    setWritten({ fileName });
  };

  return (
    <>
      <AppForm
        form={form}
        schema={reportFormSchema}
        onSubmit={write}
        id={formId}
        className="flex min-h-0 flex-col"
        fieldsetClassName="flex min-h-0 flex-1 flex-col"
      >
        <DialogBody>
          <ReportFailure failure={failure} />

          {mode === 'bug' ? (
            <AppField
              form={form}
              name="hasLogFile"
              label={<Trans>Add my log file</Trans>}
              orientation="horizontal"
              description={
                <Trans>
                  elek.io Desktop saves what it recorded on this computer in the
                  last 24 hours where you pick, and you attach the file to the
                  email yourself. It holds the ids of your Projects, Collections
                  and Entries, the files they live in and the actions you took,
                  but never the content you wrote or the names you gave them. It
                  is the single most useful thing for finding a bug.
                </Trans>
              }
            >
              {({ field, controlProps }) => (
                <SwitchControl field={field} {...controlProps} />
              )}
            </AppField>
          ) : null}

          {written === null ? null : <WhatIsLeft fileName={written.fileName} />}

          <p className="text-sm text-muted-foreground">
            <Trans>Prefer to report this in the open?</Trans>{' '}
            <Button
              variant="link"
              className="h-auto p-0 text-sm"
              onClick={() => window.open(GITHUB_ISSUES_URL, '_blank')}
            >
              <Trans>Open an issue on GitHub</Trans>
              <ExternalLink className="ml-1 h-3 w-3" />
            </Button>
          </p>
        </DialogBody>
      </AppForm>

      <FormActions form={form} id={formId}>
        <DialogFooter>
          {/*
            The dialog stays open once the mail app has the mail, because the
            address and the file are what an editor whose mail app did not
            open, or who writes from webmail, still needs.
          */}
          <DialogClose
            render={<Button variant="secondary" />}
            onClick={onClose}
          >
            {written === null ? <Trans>Cancel</Trans> : <Trans>Close</Trans>}
          </DialogClose>
          <SubmitButton Icon={Mail}>{t`Write email`}</SubmitButton>
        </DialogFooter>
      </FormActions>
    </>
  );
}

/**
 * Which of the two forms the dialog opens on. Both entry points want the bug
 * report, the header's as much as the error screen's.
 */
const OPENS_ON: ReportMode = 'bug';

export interface ReportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /**
   * Whether "Add my log file" starts on. Off from the header, on from the
   * error boundary, where the log file is the point.
   */
  defaultHasLogFile?: boolean;
  /**
   * The error the screen behind this dialog failed with, which the mail
   * carries once the editor adds their log file. Nothing from the header,
   * where no error opened the dialog.
   */
  error?: unknown;
}

/**
 * The one place a bug report or a piece of feedback is written.
 *
 * The editor writes it in their own mail app: the dialog asks which of the two
 * it is and whether to add the log file, and the mail opens with the versions,
 * the system and the name of the saved file in it. Nothing leaves this
 * computer until the editor sends that mail themselves, from their own
 * address. See contributing/error-handling.md.
 */
export function ReportDialog({
  open,
  onOpenChange,
  defaultHasLogFile = false,
  error,
}: ReportDialogProps): ReactElement {
  const [mode, setMode] = useState<ReportMode>(OPENS_ON);

  // Reset on open, in an effect rather than from onOpenChange. The dialog calls
  // onOpenChange only from its own parts (a trigger, the close button, Escape,
  // an overlay click), and both entry points open this dialog by flipping the
  // `open` prop instead, so an onOpenChange(true) never arrives.
  // Without this, switching to feedback and reopening would still show feedback.
  useEffect(() => {
    if (open) {
      setMode(OPENS_ON);
    }
  }, [open]);

  return (
    // Only Cancel and Close close it. A stray Escape or a click beside the
    // dialog would otherwise take away the address and the file that are left
    // to use, which is what this dialog holds once the mail app has the mail.
    // `disablePointerDismissal` turns away a press outside, and the Escape key
    // is canceled by its reason. The dialog is modal, so focus cannot leave it.
    <Dialog
      open={open}
      disablePointerDismissal
      onOpenChange={(nextOpen, eventDetails) => {
        if (eventDetails.reason === 'escape-key') {
          eventDetails.cancel();
          return;
        }
        onOpenChange(nextOpen);
      }}
    >
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {mode === 'bug' ? (
              <Trans>Report a bug</Trans>
            ) : (
              <Trans>Share feedback</Trans>
            )}
          </DialogTitle>
          <DialogDescription>
            <Trans>
              Write it in your mail app. It goes to {reportAddress} from your
              own address.
            </Trans>
          </DialogDescription>
          {/* Which of the two forms is shown, not a word. */}
          {/* eslint-disable lingui/no-unlocalized-strings */}
          <ButtonGroup className="mt-2">
            <Button
              variant="outline"
              aria-pressed={mode === 'bug'}
              onClick={() => setMode('bug')}
            >
              <Trans>Report a bug</Trans>
            </Button>
            <Button
              variant="outline"
              aria-pressed={mode === 'feedback'}
              onClick={() => setMode('feedback')}
            >
              <Trans>Share feedback</Trans>
            </Button>
          </ButtonGroup>
          {/* eslint-enable lingui/no-unlocalized-strings */}
        </DialogHeader>

        <ReportBody
          key={mode}
          mode={mode}
          defaultHasLogFile={defaultHasLogFile}
          error={error}
          onClose={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}
