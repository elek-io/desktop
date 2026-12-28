import { zodResolver } from '@hookform/resolvers/zod';
import { plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, useRouter } from '@tanstack/react-router';
import { Download, Plus, RefreshCw, Tag, WifiOff } from 'lucide-react';
import {
  type ReactElement,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { type SubmitHandler } from 'react-hook-form';

import { BrandMark } from '@renderer/components/brand-mark';
import { NewerVersionMessage } from '@renderer/components/newer-version-message';
import { Page } from '@renderer/components/page';
import { Pane, Panel } from '@renderer/components/pane';
import {
  ProjectCard,
  ProjectCardSkeleton,
  UnreadableProjectCard,
  type ProjectCardActions,
} from '@renderer/components/project-card';
import {
  AppField,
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
import {
  Empty,
  EmptyActions,
  EmptyDescription,
  EmptyMedia,
  EmptyTitle,
} from '@renderer/components/ui/empty';
import { TextControl } from '@renderer/components/ui/field-controls';
import { FilterInput } from '@renderer/components/ui/filter-input';
import { UpgradeDialog } from '@renderer/components/upgrade-dialog';
import { useAppForm } from '@renderer/hooks/useAppForm';
import { useAppMutation } from '@renderer/hooks/useAppMutation';
import { useQueryNoError } from '@renderer/hooks/useQueryNoError';
import { countEmptyFields, emptyFieldsReason } from '@renderer/lib/emptyFields';
import queryOptions from '@renderer/queries/options';

import {
  type CloneProjectProps,
  cloneProjectSchema,
  type CoreErrorReason,
  type UnreadableProject,
} from '@elek-io/core';

export const Route = createFileRoute('/projects/')({
  component: ListProjectsPage,
});

/**
 * The three notes the Welcome screen ends on, each an icon, a word and a line.
 *
 * The rule between two of them stops short of both edges by the text edge or a
 * fifth of the note, whichever is less, which is what ci insets every rule
 * between two cells by.
 */
function WelcomeNotes(): ReactElement {
  return (
    <div
      data-slot="welcome-notes"
      className="mt-14 grid w-full grid-cols-3 text-left"
    >
      {[
        {
          // The note's own key, which nobody reads.
          key: 'offline',
          icon: WifiOff,
          title: <Trans>Offline</Trans>,
          line: <Trans>Every change is saved on this computer first.</Trans>,
        },
        {
          key: 'sync',
          icon: RefreshCw,
          title: <Trans>Sync</Trans>,
          line: <Trans>Share changes with everyone on the Project.</Trans>,
        },
        {
          key: 'release',
          icon: Tag,
          title: <Trans>Release</Trans>,
          line: <Trans>Version the whole Project for your site.</Trans>,
        },
      ].map(({ key, icon: Icon, title, line }) => (
        <div
          key={key}
          className="relative px-5 py-1 text-small text-muted-foreground not-first:before:absolute not-first:before:inset-y-[min(32px,20%)] not-first:before:left-0 not-first:before:w-px not-first:before:bg-border"
        >
          <span className="mb-1 flex items-center gap-1.5 text-label text-foreground">
            <Icon className="size-4" />
            {title}
          </span>
          {line}
        </div>
      ))}
    </div>
  );
}

/**
 * The Projects page with nothing on it yet, which is the first thing an editor
 * sees once they have a User: the mark, what to do, both ways to do it, and
 * three notes on what a Project is good for.
 *
 * It is the empty state of this page rather than a screen of its own, so the
 * page head with its filter is gone and nothing repeats the two actions.
 *
 * Its title takes the focus where the last Project on this computer was just
 * removed from its card: this screen takes the place of the whole page then,
 * page title and all, so there is no card and no title left for the focus to
 * go to.
 */
function Welcome({
  onDownload,
  isFocused,
}: {
  onDownload: () => void;
  isFocused: boolean;
}): ReactElement {
  const router = useRouter();
  const title = useRef<HTMLHeadingElement | null>(null);

  useEffect(() => {
    if (isFocused) {
      title.current?.focus();
    }
  }, [isFocused]);

  return (
    <Empty>
      <EmptyMedia variant="mark">
        <BrandMark className="size-16" />
      </EmptyMedia>
      {/* Focusable only to be focused, never in the tab order. */}
      <EmptyTitle ref={title} tabIndex={-1}>
        <Trans>Create your first Project</Trans>
      </EmptyTitle>
      <EmptyDescription>
        <Trans>
          A Project holds the content of one website or app. It is a folder of
          files on this computer, and you can work on it offline.
        </Trans>
      </EmptyDescription>
      <EmptyActions>
        <Button
          Icon={Plus}
          onClick={async () => router.navigate({ to: '/projects/create' })}
        >
          <Trans>Create Project</Trans>
        </Button>
        <Button Icon={Download} variant="outline" onClick={onDownload}>
          <Trans>Download from another Git host</Trans>
        </Button>
      </EmptyActions>
      <WelcomeNotes />
    </Empty>
  );
}

/** The head of one section of the page: what it holds, and how many. */
function SectionHead({
  title,
  count,
}: {
  title: ReactNode;
  count: number;
}): ReactElement {
  const { i18n } = useLingui();

  return (
    <div className="flex items-baseline gap-2 pb-3">
      <h2 className="text-label">{title}</h2>
      <span className="text-muted-foreground">{i18n.number(count)}</span>
    </div>
  );
}

/**
 * The Projects on this computer, as a ruled grid of three columns.
 *
 * The grid spans the pane rather than the page body's text edge, so a card's
 * rule ends on the pane's own edge the way ci draws it, which is what the
 * negative margin takes back. The rule between two cards stops short of both
 * edges by the text edge or a fifth of the card, whichever is less, as every
 * rule between two cells does.
 */
function ProjectGrid({ children }: { children: ReactNode }): ReactElement {
  return (
    <div className="-mx-(--pane-edge) grid grid-cols-3 border-t [&>*:not(:nth-child(3n+1))]:before:absolute [&>*:not(:nth-child(3n+1))]:before:inset-y-[min(32px,20%)] [&>*:not(:nth-child(3n+1))]:before:left-0 [&>*:not(:nth-child(3n+1))]:before:w-px [&>*:not(:nth-child(3n+1))]:before:bg-border">
      {children}
    </div>
  );
}

/**
 * The message that heads one group of Projects that do not open: what is wrong
 * with them, and what to do next.
 *
 * It names the group of cards below it rather than only their number, because
 * the cards are what the editor acts on. It stands below "On this computer",
 * or in place of the cards where no Project opens at all.
 */
function GroupMessage({ children }: { children: ReactNode }): ReactElement {
  return (
    <div
      data-slot="project-group-message"
      className="py-4 text-muted-foreground"
    >
      {children}
    </div>
  );
}

/**
 * Everything the Projects page shows, read inside the pane that shows it.
 *
 * A component of its own, because the read is what the pane answers for: the
 * boundary only catches what is thrown below it, so a read in the route
 * component above the pane would take the whole window to the error screen
 * instead. See contributing/error-handling.md.
 *
 * The page head belongs here too, since a computer with no Project at all shows
 * the Welcome screen in place of the whole page, head and all.
 *
 * Every Project on this computer gets a card, whether it opens or not: the
 * ones that open first, then one group per reason a Project does not, each
 * under its own message. Core answers the Projects it could not read beside
 * the ones it read, with the name and the Git repository it reads for them
 * anyway, see Core's `docs/schema-changes.md`.
 */
function ProjectsPane({
  onDownload,
}: {
  onDownload: () => void;
}): ReactElement {
  const { t } = useLingui();

  const router = useRouter();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState('');
  // Which card takes the focus once it is drawn, which is how the focus
  // follows a card that is gone or one that joined the Projects that open.
  const [focusId, setFocusId] = useState<string | null>(null);
  // The Project whose Upgrade was asked for, which stays while the dialog
  // closes: a popup that is dropped while it is open leaves the screen behind
  // it inert.
  const [upgrading, setUpgrading] = useState<UnreadableProject | null>(null);
  const [isUpgradeOpen, setIsUpgradeOpen] = useState(false);
  // The Project whose upgrade is in place, which takes the focus once the
  // Projects are read again: the card the dialog was opened from is gone then,
  // and the card drawn in its place is a Project that opens.
  const [upgradedId, setUpgradedId] = useState<string | null>(null);
  const title = useRef<HTMLHeadingElement | null>(null);
  // Whether the last Project on this computer was just removed from its card,
  // which is what leaves the Welcome screen to take the focus.
  const [isEmptied, setIsEmptied] = useState(false);
  const { data: projects, isPending: isListingProjects } = useQueryNoError(
    queryOptions.projects.list({
      limit: 0,
    })
  );
  /** Whether this Project opens in this version, off the list just read. */
  const opensNow = (id: string): boolean =>
    isListingProjects === false &&
    projects.list.some((project) => project.id === id);
  // Whether the upgraded Project's own card is drawn among the ones that open
  // by now, which is what the read after an upgrade brings.
  const isUpgradedDrawn = upgradedId !== null && opensNow(upgradedId);

  useEffect(() => {
    if (upgradedId === null || isUpgradeOpen || isUpgradedDrawn === false) {
      return;
    }

    // The card that took the older one's place is drawn, so it takes the
    // focus. It waits for that card, because the Projects are read again
    // while the dialog closes and the older card is still the one on screen.
    setFocusId(upgradedId);
    setUpgradedId(null);
  }, [upgradedId, isUpgradeOpen, isUpgradedDrawn]);

  if (isListingProjects === false && projects.total === 0) {
    return <Welcome onDownload={onDownload} isFocused={isEmptied} />;
  }

  // The whole list is read at once, so the filter runs over what is already
  // here, see contributing/renderer/loading-and-updating-data.md.
  const needle = filter.trim().toLocaleLowerCase();
  const matches = (words: string): boolean =>
    needle === '' || words.toLocaleLowerCase().includes(needle);
  const shown = isListingProjects
    ? []
    : projects.list.filter((project) =>
        matches(`${project.name} ${project.description}`)
      );
  // A Project that does not open is filtered by the name Core read for it. One
  // whose own file holds no name has nothing to filter by, so it shows while
  // nothing is typed.
  const unreadable = isListingProjects
    ? []
    : projects.unreadable.filter((project) => matches(project.name ?? ''));
  const ofVersion = (reason: CoreErrorReason): UnreadableProject[] =>
    unreadable.filter(
      (project) => project.type === 'VersionSkew' && project.reason === reason
    );
  const older = ofVersion('older_core_version');
  const newer = ofVersion('newer_core_version');
  // Every other type of error, which is a Project whose files Core cannot read
  // rather than one of another version.
  const unread = unreadable.filter(
    (project) =>
      older.includes(project) === false && newer.includes(project) === false
  );
  // The cards in the order the page draws them, which is what the focus
  // follows once one of them is gone.
  const drawn = [...shown, ...older, ...newer, ...unread];
  // Whether the Project the Upgrade dialog stands on opens in this version by
  // now. Core writes an upgrade before it shares it, so a refused upgrade can
  // leave the Project upgraded, and the dialog says that rather than that
  // nothing was upgraded. Read off the one list this page already read, so the
  // card and the dialog can never disagree. The filter is left out, since it
  // narrows what is drawn and says nothing about the Project's own version.
  const isUpgraded = upgrading !== null && opensNow(upgrading.id);
  // Whether this is the one Project on this computer, so that removing it
  // leaves the Welcome screen in place of the whole page.
  const isLastProject = isListingProjects === false && projects.total === 1;

  /**
   * Puts the focus on the card beside the one that was just removed, and reads
   * the Projects again.
   */
  const afterRemoval = (id: string): void => {
    const next = drawn[drawn.findIndex((project) => project.id === id) + 1];

    if (next === undefined) {
      // Nothing took the removed card's place, so the page's own title does.
      // Where it was the last Project on this computer, the Welcome screen
      // takes the place of the page, its title and all, so that screen takes
      // the focus once it is drawn instead.
      setIsEmptied(isLastProject);
      title.current?.focus();
    } else {
      setFocusId(next.id);
    }

    void queryClient.invalidateQueries({
      queryKey: queryOptions.projects.list().queryKey,
    });
  };

  const actions = (id: string): ProjectCardActions => ({
    isFocused: focusId === id,
    onFocused: () => setFocusId(null),
    onRemoved: () => afterRemoval(id),
  });

  return (
    <Page
      title={t`Projects`}
      titleRef={title}
      actions={
        <>
          <FilterInput
            name={t`Filter Projects`}
            className="w-56 flex-none"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          />
          <Button Icon={Download} variant="outline" onClick={onDownload}>
            <Trans>Download from another Git host</Trans>
          </Button>
          <Button
            Icon={Plus}
            onClick={async () => router.navigate({ to: '/projects/create' })}
          >
            <Trans>Create Project</Trans>
          </Button>
        </>
      }
    >
      {/* The count is of what the section shows, so it never contradicts the
      cards below it while a filter narrows them. */}
      <SectionHead
        title={<Trans>On this computer</Trans>}
        count={drawn.length}
      />
      {isListingProjects ? (
        <ProjectGrid>
          {[1, 2, 3].map((key) => (
            <ProjectCardSkeleton key={key} />
          ))}
        </ProjectGrid>
      ) : (
        <>
          {/* A filter without matches says so in plain text, because the page
          itself is not empty, see ci's docs/desktop.md. */}
          {drawn.length === 0 ? (
            <p className="py-4 text-muted-foreground">
              <Trans>No Project matches the filter.</Trans>
            </p>
          ) : null}

          {shown.length === 0 ? null : (
            <ProjectGrid>
              {shown.map((project) => (
                <ProjectCard
                  key={project.id}
                  project={project}
                  {...actions(project.id)}
                />
              ))}
            </ProjectGrid>
          )}

          {older.length === 0 ? null : (
            <>
              <GroupMessage>
                <p>
                  {t`${plural(older.length, {
                    one: 'An older version of elek.io saved # Project on this computer. Upgrade it to open it in this version.',
                    other:
                      'An older version of elek.io saved # Projects on this computer. Upgrade one to open it in this version.',
                  })}`}
                </p>
              </GroupMessage>
              <ProjectGrid>
                {older.map((project) => (
                  <UnreadableProjectCard
                    key={project.id}
                    project={project}
                    onUpgrade={() => {
                      setUpgrading(project);
                      setIsUpgradeOpen(true);
                    }}
                    {...actions(project.id)}
                  />
                ))}
              </ProjectGrid>
            </>
          )}

          {newer.length === 0 ? null : (
            <>
              <GroupMessage>
                <NewerVersionMessage place="projects" count={newer.length} />
              </GroupMessage>
              <ProjectGrid>
                {newer.map((project) => (
                  <UnreadableProjectCard
                    key={project.id}
                    project={project}
                    {...actions(project.id)}
                  />
                ))}
              </ProjectGrid>
            </>
          )}

          {unread.length === 0 ? null : (
            <>
              <GroupMessage>
                <p>
                  {t`${plural(unread.length, {
                    one: 'elek.io Desktop cannot read # Project on this computer. Ask whoever set it up.',
                    other:
                      'elek.io Desktop cannot read # Projects on this computer. Ask whoever set up each one.',
                  })}`}
                </p>
              </GroupMessage>
              <ProjectGrid>
                {unread.map((project) => (
                  <UnreadableProjectCard
                    key={project.id}
                    project={project}
                    {...actions(project.id)}
                  />
                ))}
              </ProjectGrid>
            </>
          )}
        </>
      )}

      {/*
        One dialog for whichever card asked for an upgrade, so the card it
        belongs to can join the Projects that open while it is still open. It
        is keyed by that Project, so nothing one upgrade left behind is read
        by the next Project's dialog.
      */}
      {upgrading === null ? null : (
        <UpgradeDialog
          key={upgrading.id}
          project={upgrading}
          isUpgraded={isUpgraded}
          open={isUpgradeOpen}
          onOpenChange={(isOpen) => {
            setIsUpgradeOpen(isOpen);
            // An upgrade that was refused after Core had written it leaves the
            // dialog saying so, with the card already among the Projects that
            // open, so closing it is what hands the focus over.
            if (isOpen === false && isUpgraded) {
              setUpgradedId(upgrading.id);
            }
          }}
          onUpgraded={() => setUpgradedId(upgrading.id)}
        />
      )}
    </Page>
  );
}

/**
 * Download a Project from another Git host, which is Core's clone.
 *
 * Download is blocked while the address is empty and says so, as Save is on
 * every form, so an untouched press sends nothing: `cloneProjectSchema` takes
 * any string, so Core would answer an empty address with `Internal` and the
 * whole window would go to the error screen. See
 * contributing/renderer/forms.md.
 *
 * It `handles` `PreconditionFailed`, which Core raises for a repository
 * without a `draft` branch, and `VersionSkew`, which it raises for a Project a
 * newer version of elek.io saved and which leaves nothing on this computer, so
 * the dialog stays open with the address to correct. A Project an older
 * version saved downloads, and the Projects page then shows it with Upgrade.
 * Every other failure reaches the root error screen, see
 * contributing/error-handling.md.
 */
function DownloadDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}): ReactElement {
  const cloneProjectForm = useAppForm<CloneProjectProps>({
    resolver: zodResolver(cloneProjectSchema),
    defaultValues: {
      url: '',
    },
  });
  // Core refuses a repository without a draft branch, which holds no Project
  // or one made before the branches were renamed. Said in the dialog, so the
  // address can be corrected. A git that cannot load a shared library raises
  // the same type, which the renderer cannot tell apart.
  // See contributing/error-handling.md.
  const [isCloneRefused, setIsCloneRefused] = useState(false);
  // A Project a newer version of elek.io saved, which Core refuses before it
  // leaves anything on this computer. What to do about it is the update of
  // elek.io Desktop, so the message about a newer version says it.
  const [isNewerVersion, setIsNewerVersion] = useState(false);
  const { mutateAsync: cloneProject, handleError: handleCloneError } =
    useAppMutation(queryOptions.projects.clone, {
      handled: {
        PreconditionFailed: () => setIsCloneRefused(true),
        VersionSkew: () => setIsNewerVersion(true),
      },
    });
  const formId = useId();

  const { url } = cloneProjectForm.watch();
  const blockedBy = emptyFieldsReason(countEmptyFields([url]));

  const onDownloadProject: SubmitHandler<CloneProjectProps> = async (props) => {
    setIsCloneRefused(false);
    setIsNewerVersion(false);
    try {
      await cloneProject(props);
      onOpenChange(false);
    } catch (error) {
      handleCloneError(error);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(isOpen) => {
        onOpenChange(isOpen);
        setIsCloneRefused(false);
        setIsNewerVersion(false);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            <Trans>Download from another Git host</Trans>
          </DialogTitle>
          <DialogDescription>
            <Trans>
              A Project on GitHub, GitLab or any other Git host, to work on it
              on this computer.
            </Trans>
          </DialogDescription>
        </DialogHeader>

        <DialogBody>
          <AppForm
            form={cloneProjectForm}
            schema={cloneProjectSchema}
            onSubmit={onDownloadProject}
            id={formId}
            blockedBy={blockedBy}
          >
            <AppField
              form={cloneProjectForm}
              name="url"
              label={<Trans>Address</Trans>}
              description={
                <Trans>
                  Whoever set the Project up sends you this address.
                </Trans>
              }
            >
              {({ field, controlProps }) => (
                <TextControl field={field} type="text" {...controlProps} />
              )}
            </AppField>
            {isCloneRefused ? (
              <p role="alert" className="mt-4 text-sm text-error">
                <Trans>
                  This repository holds no Project, or one made with an older
                  version of elek.io Desktop. Ask whoever set it up.
                </Trans>
              </p>
            ) : null}
            {isNewerVersion ? (
              <div role="alert" className="mt-4 text-sm text-error">
                <NewerVersionMessage place="download" />
              </div>
            ) : null}
          </AppForm>
        </DialogBody>

        {/* The reason stands under Download, so Cancel keeps the button's own
        height beside it rather than stretching to the column. */}
        <DialogFooter className="sm:items-start">
          <DialogClose render={<Button variant="ghost" />}>
            <Trans>Cancel</Trans>
          </DialogClose>
          <FormActions
            form={cloneProjectForm}
            id={formId}
            blockedBy={blockedBy}
          >
            <SubmitButton Icon={Download}>
              <Trans>Download</Trans>
            </SubmitButton>
          </FormActions>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ListProjectsPage(): ReactElement {
  const { t } = useLingui();
  const [isDownloadDialogOpen, setIsDownloadDialogOpen] = useState(false);

  return (
    <>
      <Panel>
        <Pane name={t`your Projects`}>
          <ProjectsPane onDownload={() => setIsDownloadDialogOpen(true)} />
        </Pane>
      </Panel>

      {/*
        A sibling of the panel rather than part of the pane, so what was typed
        into it is not thrown away by anything the pane re-reads.
      */}
      <DownloadDialog
        open={isDownloadDialogOpen}
        onOpenChange={setIsDownloadDialogOpen}
      />
    </>
  );
}
