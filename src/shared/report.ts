import { z } from 'zod';

/**
 * Where a report goes, which is the one address elek.io reads its mail at.
 *
 * One constant for both processes: the main process fills the mail in with it,
 * and the dialog says it, so an editor whose mail app does not open, or who
 * writes from webmail, reads the same address the mail would have gone to.
 */
export const reportAddress = 'info@elek.io';

/**
 * The error the dialog was opened on, as the error screen reads it.
 *
 * `type` is the type a `CoreError` crossed IPC with, and `null` for an error
 * that carries none, which is any ordinary bug of the renderer. The mail then
 * opens with the message alone, the way `lib/errorDetails.ts` opens the
 * screen's Details. `message` is the error's own message, without its stack:
 * the stack is what the log file carries, and the mail has a few hundred
 * characters to spend.
 */
export const reportErrorSchema = z.strictObject({
  type: z.string().min(1).nullable(),
  message: z.string(),
});

export type ReportError = z.infer<typeof reportErrorSchema>;

/**
 * What the report dialog hands the main process for the mail it opens.
 *
 * It is the kind of report and, for a bug, whether the editor added their log
 * file and which error opened the dialog. It carries no recipient, no subject
 * and no text: the renderer runs content somebody else wrote, so the address
 * and every word of the mail are the main process's own, see `main/report.ts`.
 *
 * Feedback carries neither of the two, because a log file and an error belong
 * to something that went wrong.
 */
export const mailReportSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('feedback') }),
  z.strictObject({
    type: z.literal('bug'),
    hasLogFile: z.boolean(),
    error: reportErrorSchema.nullable(),
  }),
]);

export type MailReport = z.infer<typeof mailReportSchema>;

/**
 * The mail a report opens, as the dialog shows it to copy.
 *
 * The main process answers it out of the one composition it opens the mail
 * with, so what the mail app got and what the dialog shows are the same text.
 * It has no schema: zod guards what the renderer hands this process, not what
 * this process answers, see `main/report.ts`.
 *
 * The address is not part of it. It is the constant `reportAddress` above,
 * which the dialog says before any mail is written.
 */
export type ReportMail = {
  subject: string;
  text: string;
};
