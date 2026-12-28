import { Trans, useLingui } from '@lingui/react/macro';
import { version as currentVersion } from '@root/package.json';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, TriangleAlert } from 'lucide-react';
import { type ReactElement, useId } from 'react';

import { Button } from '@renderer/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@renderer/components/ui/dialog';
import { useAppMutation } from '@renderer/hooks/useAppMutation';
import queryOptions from '@renderer/queries/options';

/**
 * What changed, in the words of the changelog's section of the version,
 * without its headings and without the short hash in front of each change.
 *
 * The section says "### Minor Changes" and "### Patch Changes", which are
 * words for whoever releases, and each change starts with the hash of the
 * commit that added it, which is an id. Neither belongs in front of an editor.
 *
 * The rest stays as it was written, as plain text, without the markdown a
 * changeset is written in: a line that holds only a code fence goes, every
 * `**` and backtick goes, and a link shows as its text with its address in
 * brackets.
 */
function changesOf(notes: string): string {
  return notes
    .split('\n')
    .filter((line) => /^#{1,6}\s/.test(line) === false)
    .filter((line) => /^\s*```[\w+-]*\s*$/.test(line) === false)
    .map((line) =>
      line
        .replace(/^(\s*[-*]\s+)[0-9a-f]{7,40}:\s+/, '$1')
        .replaceAll('**', '')
        .replaceAll('`', '')
        .replace(/\[([^\]]*)\]\(([^)\s]*)\)/g, '$1 ($2)')
    )
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * The update of elek.io Desktop, before it installs.
 *
 * It opens from the update button in the header, while the update downloads
 * and once it is ready. While it downloads, the dialog holds its title, the
 * warning and a button that waits. Once it is ready, it says which version
 * becomes which, whether the system will ask for a password, and what changed,
 * and Restart and install installs it.
 *
 * The warning stands for every update while elek.io Desktop is in Alpha,
 * because the feed does not say which update leaves a Project unopenable.
 *
 * The release notes are data from the feed rather than words of the catalog,
 * so they stay in English in every language and show as text, never as HTML.
 * In another language a line says so, and the block is marked as English for a
 * screen reader. The block scrolls on its own and takes the keyboard, so the
 * warning above it stays in view.
 *
 * Restart and install first asks about changes nobody saved, the way closing
 * the window does, which the main process asks, see `src/main/index.ts`. An
 * install that did not start, such as one whose password prompt was
 * cancelled, leaves the app running, so the dialog says so above its buttons
 * and Restart and install tries again.
 *
 * It stays open only while there is an update, so a download that failed does
 * not leave it waiting.
 */
export function UpdateDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}): ReactElement {
  const { t, i18n } = useLingui();
  const notesHeadingId = useId();
  const { data: state } = useQuery(queryOptions.update.state());
  // An install that did not start is answered from the update's state below.
  // A failure of the call itself is answered in no place, so it reaches the
  // error screen, see contributing/error-handling.md.
  const { mutate: install, isPending: isInstalling } = useAppMutation(
    queryOptions.update.install,
    { handled: {} }
  );
  const ready =
    state?.status === 'ready' || state?.status === 'installFailed'
      ? state
      : null;
  const isOpen = open && (ready !== null || state?.status === 'downloading');
  const nextVersion = ready?.version ?? '';
  const changes =
    ready === null || ready.releaseNotes === null
      ? ''
      : changesOf(ready.releaseNotes);
  const isEnglish = i18n.locale === 'en';

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            <Trans>Update elek.io Desktop?</Trans>
          </DialogTitle>
          {ready === null ? null : (
            <p className="flex items-center gap-2.5 text-h4">
              <span aria-hidden="true" className="text-muted-foreground">
                {currentVersion}
              </span>
              <ArrowRight
                aria-hidden="true"
                className="size-4 text-muted-foreground"
              />
              <span aria-hidden="true">{nextVersion}</span>
              <span className="sr-only">
                <Trans>
                  {currentVersion} becomes {nextVersion}
                </Trans>
              </span>
            </p>
          )}
        </DialogHeader>

        <DialogBody>
          <div
            data-slot="update-warning"
            className="flex gap-2 text-small text-warning"
          >
            <TriangleAlert
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0"
            />
            <p>
              <Trans>
                elek.io Desktop is in Alpha. It is for trying elek.io, not yet
                for a client's live content. An update can leave a Project
                unopenable.
              </Trans>
            </p>
          </div>

          {changes === '' || ready === null ? null : (
            <section className="grid gap-1 pt-2">
              <h3 id={notesHeadingId} className="text-label">
                <Trans>What changed in {nextVersion}</Trans>
              </h3>
              {isEnglish ? null : (
                <p className="text-small text-muted-foreground">
                  <Trans>These changes are only in English.</Trans>
                </p>
              )}
              <div
                data-slot="update-notes"
                tabIndex={0}
                role="region"
                aria-labelledby={notesHeadingId}
                lang={isEnglish ? undefined : 'en'}
                className="max-h-[200px] overflow-y-auto rounded-lg border bg-subtle px-4 py-3 text-small wrap-anywhere whitespace-pre-wrap"
              >
                {changes}
              </div>
            </section>
          )}

          {ready?.isPasswordAsked === true ? (
            <p className="text-small text-muted-foreground">
              <Trans>
                Your system asks for an administrator's password to install it.
              </Trans>
            </p>
          ) : null}

          {ready?.status === 'installFailed' ? (
            <p role="alert" className="text-sm text-error">
              <Trans>
                Could not install the update. Try again, or choose Later.
              </Trans>
            </p>
          ) : null}
        </DialogBody>

        <DialogFooter>
          <DialogClose render={<Button type="button" variant="ghost" />}>
            <Trans>Later</Trans>
          </DialogClose>
          <Button
            type="button"
            isLoading={ready === null || isInstalling}
            onClick={() => install()}
          >
            {ready === null
              ? t`Downloading the update`
              : t`Restart and install`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
