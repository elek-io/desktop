import { Trans, useLingui } from '@lingui/react/macro';
import { Link } from '@tanstack/react-router';
import { Ellipsis, FolderX, Trash2 } from 'lucide-react';
import * as React from 'react';

import {
  CannotReadWhereItSyncs,
  CheckFailureLine,
  LastReleaseLine,
  SyncStateLines,
  WhereItSyncs,
} from '@renderer/components/project-state';
import {
  RemoveProjectAction,
  RemoveProjectDialog,
  type ProjectToRemove,
} from '@renderer/components/remove-project';
import { Button } from '@renderer/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuTrigger,
} from '@renderer/components/ui/dropdown-menu';
import { Skeleton } from '@renderer/components/ui/skeleton';
import { useProjectState } from '@renderer/hooks/useProjectState';
import { cn, initials } from '@renderer/lib/utils';

import type {
  Project,
  SupportedLanguage,
  UnreadableProject,
} from '@elek-io/core';

/**
 * One cell of the ruled grid the Projects page lists its Projects in.
 *
 * The focus ring is drawn inside the cell, which the pane's edge would
 * otherwise clip, whichever of the card's own controls takes the focus: the
 * link that opens the Project, its More button, or its Upgrade.
 */
const cardClass =
  'relative flex flex-col gap-3.5 border-b px-6 pt-5 pb-5.5 has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-4 has-[:focus-visible]:outline-ring';

/**
 * The Project's initials, 36 px as ci draws them on a card, on the inverted
 * surface.
 *
 * A Project whose name could not be read has no initials to take, so
 * `folder-x` stands in their place.
 *
 * Hidden from assistive technology, because the Project's name stands beside
 * it.
 */
function ProjectInitials({ name }: { name: string | null }): React.JSX.Element {
  return (
    <span
      aria-hidden="true"
      className="flex size-9 shrink-0 items-center justify-center rounded-md bg-foreground text-tag font-semibold text-background"
    >
      {name === null ? <FolderX className="size-4" /> : initials(name)}
    </span>
  );
}

/**
 * One language of the Project, by its code.
 *
 * A code rather than the language's name, because this labels the Project
 * rather than speaking about it, which is where ci puts the code.
 */
function LanguageTag({
  language,
}: {
  language: SupportedLanguage;
}): React.JSX.Element {
  return (
    <span className="flex h-[18px] items-center rounded-sm border px-[5px] font-mono text-tag font-medium text-muted-foreground">
      {language.toLocaleUpperCase()}
    </span>
  );
}

/** What every card of the Projects page tells the page about itself. */
export interface ProjectCardActions {
  /**
   * Whether this card takes the focus as soon as it is drawn, which is what
   * the page asks of the card beside a removed one and of a Project that was
   * just upgraded.
   */
  isFocused: boolean;
  /** The card took the focus, so the page can forget that it asked. */
  onFocused: () => void;
  /** The Project is off this computer now. */
  onRemoved: () => void;
}

/**
 * The shell every card on this computer is drawn in: the Project, what state
 * it is in, and what can be done with it.
 *
 * The card is no longer one link, because a menu and a button cannot stand
 * inside one. The name is the link instead, and it covers the whole cell, so a
 * card that opens still opens the Project from anywhere on it while the More
 * button keeps a focus of its own.
 *
 * Every card holds the same More menu, with the Settings' own way of taking
 * the Project off this computer in it, so a Project that no longer opens can
 * still leave. A card of a Project an older version saved adds Upgrade below
 * its lines.
 */
function ProjectCardShell({
  project,
  opens,
  description,
  languages,
  isFocused,
  onFocused,
  onRemoved,
  children,
  below,
}: {
  project: Omit<ProjectToRemove, 'opens'>;
  /** Whether the Project opens in this version, which is what names the link. */
  opens: boolean;
  description?: string | undefined;
  languages?: SupportedLanguage[] | undefined;
  /** The state lines of the card, which only a Project that opens has. */
  children?: React.ReactNode;
  /** What stands below the lines, which is Upgrade on an older Project. */
  below?: React.ReactNode;
} & ProjectCardActions): React.JSX.Element {
  const { t } = useLingui();
  const [isRemoveOpen, setIsRemoveOpen] = React.useState(false);
  const card = React.useRef<HTMLDivElement | null>(null);
  const { name } = project;
  // A Project whose own file holds no name reads as what it is, never as its
  // id, which tells nobody which Project it is.
  const shownName = name ?? t`A Project that can't be read`;
  // Whether elek.io Desktop could read the Project is what words the dialog
  // that takes it off this computer, so the card hands it over with it.
  const toRemove: ProjectToRemove = { ...project, opens };

  React.useEffect(() => {
    if (isFocused === false) {
      return;
    }

    // The card's first control, which is the link where the Project opens and
    // the More button where it does not, so the focus lands on the card
    // whichever shape it has.
    // A CSS selector, which nobody reads as words.
    // eslint-disable-next-line lingui/no-unlocalized-strings
    card.current?.querySelector<HTMLElement>('a[href], button')?.focus();
    onFocused();
  }, [isFocused, onFocused]);

  return (
    <div
      ref={card}
      data-slot="project-card"
      className={cn(cardClass, opens && 'hover:bg-muted/50')}
    >
      <div className="flex items-center gap-3">
        <ProjectInitials name={name} />
        <div className="flex min-w-0 flex-col leading-4">
          {opens ? (
            // The link spans the whole cell, so the card opens the Project
            // from anywhere on it while the More button stays its own control.
            <Link
              to="/projects/$projectId/dashboard"
              params={{ projectId: project.id }}
              className="truncate text-label no-underline after:absolute after:inset-0 after:content-['']"
            >
              {shownName}
            </Link>
          ) : (
            <span className="truncate text-label">{shownName}</span>
          )}
          {description === undefined ? null : (
            <span className="truncate text-small text-muted-foreground">
              {description}
            </span>
          )}
        </div>
        {/*
          The codes stand at the card's right edge, as ci draws them, and give
          way to the name and the description rather than pushing them out: a
          Project with many languages wraps its codes onto another row, which
          is what keeps every card inside its cell.
        */}
        {languages === undefined ? null : (
          <ul className="ml-auto flex flex-wrap justify-end gap-1 self-start">
            {languages.map((language) => (
              <li key={language}>
                <LanguageTag language={language} />
              </li>
            ))}
          </ul>
        )}
        {/* The menu stands above the link that covers the cell, so it is the
        control a press on it reaches. */}
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                Icon={Ellipsis}
                // At the card's top line, where ci puts it, so it stands at
                // the same height as the language codes beside it rather than
                // centered on a card two lines of name made taller.
                className={cn(
                  'relative self-start',
                  languages === undefined && 'ml-auto'
                )}
                aria-label={
                  name === null
                    ? t`More for a Project that can't be read`
                    : t`More for ${name}`
                }
              />
            }
          />
          <DropdownMenuPortal>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                variant="destructive"
                onClick={() => setIsRemoveOpen(true)}
              >
                <Trash2 />
                <RemoveProjectAction project={toRemove} />
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenuPortal>
        </DropdownMenu>
      </div>

      {/*
        ci gives a card's state lines 6 px between them and no row height of
        its own, so each line is as tall as its own words.
      */}
      <div className="flex flex-col gap-1.5 text-muted-foreground [--state-line-height:auto]">
        {/* A Project the list could not read answers no Git repository both
        where it has none and where its own git could not answer, so its card
        says what elek.io Desktop does not know rather than that this folder is
        the only copy. */}
        {opens === false && project.remoteOriginUrl === null ? (
          <CannotReadWhereItSyncs />
        ) : (
          <WhereItSyncs remoteOriginUrl={project.remoteOriginUrl} />
        )}
        {children}
      </div>

      {below}

      <RemoveProjectDialog
        project={toRemove}
        open={isRemoveOpen}
        onOpenChange={setIsRemoveOpen}
        onRemoved={() => {
          setIsRemoveOpen(false);
          onRemoved();
        }}
      />
    </div>
  );
}

/**
 * One Project on the Projects page: its name, description and languages, where
 * it syncs, then its state and its last Release.
 *
 * Each card runs the check of its own Git repository and the read of its own
 * Releases, and draws what each of them says through the lines every card
 * shares, so a slow or failing read holds up nothing but its own card. Its
 * last Release takes the gray marker, because a list has one highlight at
 * most, see ci's docs/color.md.
 */
function ProjectCard({
  project,
  ...actions
}: { project: Project } & ProjectCardActions): React.JSX.Element {
  const state = useProjectState(project);

  return (
    <ProjectCardShell
      project={project}
      opens
      description={project.description}
      languages={project.settings.language.supported}
      {...actions}
    >
      <SyncStateLines state={state} />
      <CheckFailureLine state={state} />
      <LastReleaseLine state={state} />
    </ProjectCardShell>
  );
}

/**
 * One Project on this computer that does not open in this version: its name,
 * where it syncs, and what can be done with it.
 *
 * It draws no state of its own, because Core answers no call of a Project of
 * another version and no file of one it cannot read, so neither the check's
 * counts nor the Releases can be shown. The message above its group says what
 * is wrong with it and what to do, see `routes/projects/index.tsx`.
 *
 * A Project an older version of elek.io saved offers the Upgrade that opens
 * it, named for the Project, as an outline button below its lines, since the
 * card's top right is the More menu's.
 */
function UnreadableProjectCard({
  project,
  onUpgrade,
  ...actions
}: {
  project: UnreadableProject;
  /**
   * Opens the Upgrade dialog, or nothing for a Project no upgrade in this
   * version opens.
   */
  onUpgrade?: (() => void) | undefined;
} & ProjectCardActions): React.JSX.Element {
  const { t } = useLingui();
  const { name } = project;

  return (
    <ProjectCardShell
      project={project}
      opens={false}
      {...actions}
      below={
        onUpgrade === undefined ? null : (
          // As wide as its own words, like every other button in the app, so
          // it does not read louder than the page's one primary button. It
          // carries no icon: the one that would fit it is the one ci gives the
          // update of elek.io Desktop, which every word of this screen keeps
          // apart from the upgrade of a Project.
          <Button
            variant="outline"
            size="sm"
            className="self-start"
            aria-label={
              name === null ? t`Upgrade this Project` : t`Upgrade ${name}`
            }
            onClick={onUpgrade}
          >
            <Trans>Upgrade</Trans>
          </Button>
        )
      }
    />
  );
}

/** The same cell while the Projects are still being read. */
function ProjectCardSkeleton(): React.JSX.Element {
  return (
    <div className={cardClass}>
      <div className="flex items-center gap-3">
        <Skeleton className="size-9 shrink-0 rounded-md" />
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <Skeleton className="h-3 w-2/3" />
          <Skeleton className="h-2 w-1/2" />
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <Skeleton className="h-[14px] w-24 rounded" />
        <Skeleton className="h-[14px] w-32 rounded" />
        <Skeleton className="h-[14px] w-28 rounded" />
      </div>
    </div>
  );
}

export { ProjectCard, ProjectCardSkeleton, UnreadableProjectCard };
