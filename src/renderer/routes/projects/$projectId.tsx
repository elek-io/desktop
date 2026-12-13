import { useLingui } from '@lingui/react/macro';
import { Outlet, createFileRoute } from '@tanstack/react-router';

import { NoLongerExists } from '@renderer/components/no-longer-exists';
import { Pane, Panel } from '@renderer/components/pane';
import { ProjectSidebar } from '@renderer/components/project-sidebar';
import { useBreadcrumb } from '@renderer/hooks/useBreadcrumb';
import { useProject } from '@renderer/hooks/useProject';
import { ProjectProvider } from '@renderer/providers/ProjectProvider';

export const Route = createFileRoute('/projects/$projectId')({
  component: ProjectLayout,
  // An address kept from a Project this computer no longer holds, which is
  // where Back after removing one lands. It sits on this route, so it is
  // caught before the Project's own panes and before the root error screen,
  // see contributing/error-handling.md.
  errorComponent: ({ error }) => (
    <NoLongerExists error={error} kind="project" />
  ),
});

function ProjectLayoutContent(): React.JSX.Element {
  const { t } = useLingui();

  const {
    projectQuery: { data: project, isPending: isReadingProject },
  } = useProject();
  useBreadcrumb(Route, isReadingProject === false ? project.name : undefined);

  return (
    <>
      <ProjectSidebar />
      {/*
        The sidebar's own padding is the gap to the panel, so the panel takes
        none on that side.
      */}
      <Panel className="ml-0">
        {/*
          Whatever screen of the Project is open renders in here, so the name
          is the broadest of them. A screen that splits the panel into panes of
          its own names each of them.
        */}
        <Pane name={t`what this screen shows`}>
          <Outlet />
        </Pane>
      </Panel>
    </>
  );
}

function ProjectLayout(): React.JSX.Element {
  const { projectId } = Route.useParams();

  return (
    <ProjectProvider projectId={projectId}>
      <ProjectLayoutContent />
    </ProjectProvider>
  );
}
