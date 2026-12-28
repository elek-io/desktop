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
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  AlertCircle,
  Copy,
  ExternalLink,
  FileText,
  GripVertical,
  Mail,
} from 'lucide-react';
import {
  useEffect,
  useId,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { type SubmitHandler } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';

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
import { FieldWarning } from '@renderer/components/ui/field';
import { SwitchControl } from '@renderer/components/ui/field-controls';
import { useAppForm } from '@renderer/hooks/useAppForm';
import { useAppMutation } from '@renderer/hooks/useAppMutation';
import { useLoggedReadFailures } from '@renderer/hooks/useLoggedReadFailures';
import { describeCoreError } from '@renderer/lib/coreErrorText';
import { logToCore } from '@renderer/lib/logToCore';
import { queryOptions } from '@renderer/queries';

import { type CoreErrorType } from '@elek-io/core';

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

/**
 * Copy for the one step that fails where the editor can do something about it,
 * keyed by CoreError type.
 *
 * Saving the log file is that step. A mail app that does not open is written
 * to the log where that happens and answered by the dialog's own line, which
 * names the address and shows the file, see `main/report.ts`.
 */
const failureDescriptions: Partial<Record<CoreErrorType, MessageDescriptor>> = {
  BadRequest: msg`elek.io Desktop could not write the log file where you picked. Choosing another folder usually helps.`,
  Internal: msg`elek.io Desktop could not write the log file where you picked. Choosing another folder usually helps.`,
};

const failureTitle = msg`Could not save your log file`;

const failureFallback = msg`The log file was not saved, so no email was opened. You can try again.`;

/**
 * The error the screen behind the dialog failed with, as the mail carries it.
 *
 * A `null` type is an error that is no `CoreError`, which is any ordinary bug
 * of the renderer. The mail then opens with the message alone, the way the
 * error screen's Details do, see `lib/errorDetails.ts`.
 */
function reportErrorOf(error: unknown): ReportError | null {
  if (error === undefined || error === null) {
    return null;
  }

  const { type, message } = parseIpcError(error);

  return { type: type ?? null, message };
}

/**
 * Saving the log file handles **every** `CoreError` type in place, which is the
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
 *
 * Writing the mail handles no type, because its channel carries none: a mail
 * app that does not open is answered where that happens and rejects nothing,
 * which leaves the refused parse of the report, and that one carries no type
 * either. So its one refusal is the untyped error the boundary answers.
 */
function reportErrorHandlers(
  onFailure: (error: unknown) => void
): Record<CoreErrorType, (error: unknown) => void> {
  return everyCoreErrorType(onFailure);
}

/**
 * A failure that we can explain stays inside the dialog, so the editor reads
 * what did not happen and can try again or write the mail themselves.
 */
function ReportFailure({ error }: { error: unknown }): ReactElement | null {
  const { i18n } = useLingui();

  if (error === null) {
    return null;
  }

  const { type } = parseIpcError(error);

  return (
    <Alert variant="destructive">
      <AlertCircle />
      <AlertTitle>{i18n._(failureTitle)}</AlertTitle>
      <AlertDescription>
        {describeCoreError(type, failureDescriptions, failureFallback)}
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
 * One part of the mail, under its label, with the button that copies it.
 *
 * The three parts stand as rows like the saved file row above them, so their
 * values line up on one left edge and their buttons on one right edge. Each
 * button draws an icon alone, so its name is a fixed `aria-label` with the
 * same words as its `title`, as Copy details carries them, see
 * `components/error-details.tsx`.
 */
function MailPart({
  slot,
  label,
  value,
  name,
  copied,
  scrolls = false,
}: {
  /** Which part this is, which is what the row is marked as. */
  slot: string;
  label: ReactNode;
  /** What this part is, which is what the button puts on the clipboard. */
  value: string;
  /** The name of the button, which says which part it copies. */
  name: string;
  /** What the toast says once the clipboard took it. */
  copied: string;
  /**
   * Whether the value stands in a block of its own, which the mail's text
   * does: it is the one part of several lines.
   */
  scrolls?: boolean;
}): ReactElement {
  const { t } = useLingui();
  const labelId = useId();

  async function copyPart(): Promise<void> {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(copied);
    } catch (copyError) {
      // One sentence for all three parts, which says the way out: the value
      // stands on screen and can be selected by hand.
      toast.error(
        t`elek.io Desktop could not copy it. You can select the text and copy it yourself.`
      );

      void logToCore(
        'error',
        'Failed to copy a part of the mail of a report',
        errorLogAttributes(copyError)
      );
    }
  }

  return (
    <div data-slot={slot} className="space-y-1">
      {/* The label stands above the value and points at no control, since the
          value is text rather than a field. The block that scrolls names it
          through `aria-labelledby`, the way the error screen's Details name
          their own button. */}
      <p id={labelId} className="text-small text-muted-foreground">
        {label}
      </p>
      <div className="flex items-start gap-2 rounded-lg border border-border bg-subtle px-3 py-2">
        {scrolls ? (
          /* A scrolling block has to take the keyboard, or its content is out
             of reach for anybody who does not use a pointer, which is what
             axe's scrollable-region-focusable asks for. */
          <pre
            tabIndex={0}
            role="region"
            aria-labelledby={labelId}
            className="m-0 max-h-[200px] min-w-0 flex-1 overflow-y-auto font-mono text-code wrap-anywhere whitespace-pre-wrap text-foreground"
          >
            {value}
          </pre>
        ) : (
          <span className="min-w-0 flex-1 font-mono text-code wrap-anywhere">
            {value}
          </span>
        )}
        <Button
          variant="outline"
          size="icon"
          Icon={Copy}
          aria-label={name}
          title={name}
          onClick={async () => copyPart()}
        />
      </div>
    </div>
  );
}

/**
 * The three parts of the mail to copy: its address, its subject and its text.
 *
 * They stand once the mail was written, which is the moment the mail carries
 * the saved file and the error, rather than from the moment the dialog opens:
 * before the press there is no saved file and no error in it yet, so an editor
 * who copied early would paste a report without them. They stand whatever the
 * mail app did, because nothing tells elek.io Desktop whether one opened, and
 * they are what a person pastes into webmail.
 *
 * The text is the mail's own, out of the one composition the main process
 * opens the mail with, so what the mail app got and what the editor copies are
 * the same. The address is a constant, so it stands even where the mail could
 * not be read at all.
 */
function MailToCopy({ report }: { report: MailReport }): ReactElement {
  const { t } = useLingui();
  const { data: mail, error } = useQuery(queryOptions.report.mail(report));

  // A read the dialog answers itself, so nothing else writes it down, the way
  // a Project card writes its own, see contributing/error-handling.md.
  useLoggedReadFailures([error], 'Report mail error');

  return (
    <>
      <MailPart
        slot="report-mail-address"
        label={<Trans>Email address</Trans>}
        value={reportAddress}
        name={t`Copy email address`}
        copied={t`Email address copied`}
      />
      {mail === undefined ? null : (
        <>
          <MailPart
            slot="report-mail-subject"
            label={<Trans>Subject</Trans>}
            value={mail.subject}
            name={t`Copy subject`}
            copied={t`Subject copied`}
          />
          <MailPart
            slot="report-mail-text"
            label={<Trans>Text</Trans>}
            value={mail.text}
            name={t`Copy text`}
            copied={t`Text copied`}
            scrolls
          />
        </>
      )}
    </>
  );
}

/**
 * What is left to do once the mail app has the mail, and the file it needs.
 *
 * It is said where the editor is looking rather than in a message that takes
 * the focus away from it, which is what `role="status"` answers. The paragraph
 * stands in the document from the start and is empty until the mail app has the
 * mail, so the live region is there before its text arrives, which is the
 * pattern the update message of `app-header.tsx` follows as well. It is the one
 * sign an editor who does not watch the screen has that the mail app got it.
 *
 * Its second sentence points at the three parts below, because a mail app that
 * did not open leaves the editor with this dialog alone, and nothing tells
 * elek.io Desktop that it did not.
 */
function WhatIsLeft({
  written,
}: {
  written: { fileName: string | null } | null;
}): ReactElement {
  const fileName = written?.fileName ?? null;
  const leftToDo =
    fileName === null ? (
      <Trans>Send the email to {reportAddress}.</Trans>
    ) : (
      <Trans>
        Drag {fileName} into the email, then send it to {reportAddress}.
      </Trans>
    );

  return (
    <>
      {/* `empty:mb-0` takes the body's 8 px off the paragraph while it is
          empty, so the dialog stands as it did before the mail was written.
          The feedback form needs it, where the paragraph is the body's first
          child and has no margin above it to collapse with. */}
      <p role="status" className="text-sm text-foreground empty:mb-0">
        {written === null ? null : (
          <>
            {leftToDo}{' '}
            <Trans>
              If no email opened, or you write from webmail, copy the parts
              below into a new email.
            </Trans>
          </>
        )}
      </p>
      {fileName === null ? null : <SavedLogFile fileName={fileName} />}
    </>
  );
}

/**
 * That the log file can miss what happened, which is what a log file Core
 * could not write leaves behind.
 *
 * It stands beside the log file switch, because that is where the promise it
 * corrects stands: the switch says what the last 24 hours of this computer
 * hold, and a file Core could not write can lack records from the failure on.
 * ci puts a lasting state where the state lives rather than in a toast, and a
 * toast closes itself long before an editor opens this dialog.
 *
 * It names no cause and no count. Core answers a label per failure, which is a
 * code of the system rather than anything an editor reads, and the words are
 * the same whether Core could not archive, write or remove a file. It promises
 * nothing about what the editor wrote either, which is not what a log file
 * holds, see `usage.md` of the Core package.
 */
function LogFileGap({ id }: { id: string }): ReactElement {
  return (
    <FieldWarning id={id} data-slot="report-log-gap">
      <Trans>
        elek.io Desktop could not write the log file, so the file can miss what
        happened since then.
      </Trans>
    </FieldWarning>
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
}: {
  mode: ReportMode;
  defaultHasLogFile: boolean;
  error: unknown;
}): ReactElement {
  const { t } = useLingui();
  const formId = useId();
  const logFileGapId = useId();
  const [failure, setFailure] = useState<unknown>(null);
  /** The mail that was opened, or `null` while none was. */
  const [written, setWritten] = useState<{
    fileName: string | null;
    /** What the mail was written from, which is what the dialog reads it by. */
    report: MailReport;
  } | null>(null);

  // Read again each time this form mounts, so a failure that happened while
  // the dialog was closed is in the answer, see `loggerOptions.ts`.
  const { data: logFileErrors, error: logFileErrorsError } = useQuery(
    queryOptions.logger.fileErrors()
  );

  // A read the dialog answers itself, so nothing else writes it down, the way
  // a Project card writes its own, see contributing/error-handling.md.
  useLoggedReadFailures([logFileErrorsError], 'Log file failures error');

  // Any label is the same line, and a read that failed shows none: what is
  // known then is nothing, not that the log file was written.
  const hasLogFileGap = logFileErrors !== undefined && logFileErrors.length > 0;

  const { mutateAsync: saveLog, handleError: handleSaveLogError } =
    useAppMutation(queryOptions.report.saveLog, {
      handled: reportErrorHandlers(setFailure),
    });
  const { mutateAsync: openMail } = useMutation(queryOptions.report.openMail);

  const form = useAppForm({
    resolver: zodResolver(reportFormSchema),
    defaultValues: { hasLogFile: mode === 'bug' && defaultHasLogFile },
  });

  /**
   * Handling a type in place suppresses the mutation wrapper's toast and log.
   * Every type is handled here, so without this a failure would never be
   * written down at all.
   */
  function logFailure(failed: unknown): void {
    const { message } = parseIpcError(failed);
    void logToCore(
      'error',
      `Failed to save the log file of a report: ${message}`,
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
        logFailure(failed);
        return;
      }
    }

    const report: MailReport =
      mode === 'bug'
        ? {
            type: 'bug',
            hasLogFile: fileName !== null,
            // Whether the mail carries it is the main process's rule, which
            // takes it only with the log file, see `main/report.ts`.
            error: reportErrorOf(error),
          }
        : { type: 'feedback' };

    // The address and the file stand below whatever the mail app does, so an
    // editor whose mail app did not open can still send the report. A refused
    // open is written to the log where it happens, see `main/report.ts`.
    await openMail(report);

    setWritten({ fileName, report });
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
          <ReportFailure error={failure} />

          {mode === 'bug' ? (
            <AppField
              form={form}
              name="hasLogFile"
              label={<Trans>Add my log file</Trans>}
              orientation="horizontal"
              // Named by the line below as well, where there is one, so the
              // switch is not read out with the last 24 hours alone.
              {...(hasLogFileGap ? { describedBy: logFileGapId } : {})}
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

          {/* Beside the switch, and in the bug form alone: the feedback form
              adds no log file, so it promises nothing about one. */}
          {mode === 'bug' && hasLogFileGap ? (
            <LogFileGap id={logFileGapId} />
          ) : null}

          <WhatIsLeft written={written} />
          {written === null ? null : <MailToCopy report={written.report} />}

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
          <DialogClose render={<Button variant="secondary" />}>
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
 * the system and the name of the saved file in it. The dialog then shows the
 * address, the subject and the text of that mail, each with a button that
 * copies it, so an editor whose mail app did not open, or who writes from
 * webmail, can send the report anyway. Nothing leaves this computer until the
 * editor sends that mail themselves, from their own address. See
 * contributing/error-handling.md.
 */
export function ReportDialog({
  open,
  onOpenChange,
  defaultHasLogFile = false,
  error,
}: ReportDialogProps): ReactElement {
  const { t } = useLingui();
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
          {/* The same words in both modes: Help and the error screen both send
              the editor here under this name, and a title that changes under
              them on every press is no name. Which of the two kinds it is, is
              what the two buttons below say. */}
          <DialogTitle>
            <Trans>Report an issue</Trans>
          </DialogTitle>
          <DialogDescription>
            <Trans>
              Write it in your mail app. It goes to {reportAddress} from your
              own address.
            </Trans>
          </DialogDescription>
          {/* Which of the two forms is shown, not a word. */}
          {/* eslint-disable lingui/no-unlocalized-strings */}
          {/* The two kinds are the one choice this dialog holds, so the group
              is named, and it takes the name of the dialog it sits in. */}
          <ButtonGroup className="mt-2" aria-label={t`Report an issue`}>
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
        />
      </DialogContent>
    </Dialog>
  );
}
