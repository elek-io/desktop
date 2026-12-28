import { zodResolver } from '@hookform/resolvers/zod';
import { Trans, useLingui } from '@lingui/react/macro';
import { createFileRoute, useRouter } from '@tanstack/react-router';
import { Trash2 } from 'lucide-react';
import { type ReactElement, useId, useState } from 'react';
import { type SubmitHandler } from 'react-hook-form';

import { ProjectForm } from '@renderer/components/forms/project-form';
import { Page } from '@renderer/components/page';
import {
  RemoveProjectAction,
  RemoveProjectDialog,
  WhatGoesWithIt,
} from '@renderer/components/remove-project';
import { FormActions, SubmitButton } from '@renderer/components/ui/app-form';
import { Button } from '@renderer/components/ui/button';
import { useAppForm } from '@renderer/hooks/useAppForm';
import { useAppMutation } from '@renderer/hooks/useAppMutation';
import { useBreadcrumb } from '@renderer/hooks/useBreadcrumb';
import { useProject } from '@renderer/hooks/useProject';
import { useSaveRefusals } from '@renderer/hooks/useSaveRefusals';
import { emptyFieldsReason } from '@renderer/lib/emptyFields';
import {
  missingProjectValues,
  newProjectFormValues,
  projectFormSchema,
  projectFormValuesOf,
  type ProjectFormValues,
} from '@renderer/lib/projectForm';
import { queryOptions } from '@renderer/queries';

import { type Project } from '@elek-io/core';

export const Route = createFileRoute('/projects/$projectId/settings/general')({
  component: ProjectSettingsGeneralPage,
});

/**
 * Removing the Project from this computer, or deleting one that has no Git
 * repository anywhere else to come back from.
 *
 * The dialog itself is the one every Project card on the Projects page opens,
 * so a Project that no longer opens is taken off this computer with the same
 * words and the same guards, see `components/remove-project.tsx`.
 */
function RemoveProject({ project }: { project: Project }): ReactElement {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  // A Project whose Settings are open is one elek.io Desktop read, so the Git
  // repository it names is the one Core read for it.
  const toRemove = { ...project, opens: true };

  return (
    <section className="mt-7 border-t pt-5">
      <div className="mb-5">
        <h2 className="text-h4">
          <RemoveProjectAction project={toRemove} />
        </h2>
        <p className="mt-1 text-small text-muted-foreground">
          <WhatGoesWithIt project={toRemove} />
        </p>
      </div>

      {/* The outline button in the error text color, as ci draws it. */}
      <Button
        variant="outline"
        Icon={Trash2}
        className="text-error"
        onClick={() => setIsOpen(true)}
      >
        <RemoveProjectAction project={toRemove} />
      </Button>

      <RemoveProjectDialog
        project={toRemove}
        open={isOpen}
        onOpenChange={setIsOpen}
        onRemoved={async () => {
          // The page takes this way out itself, so leaving it asks nothing:
          // the Project and everything typed into its settings are gone.
          await router.navigate({ to: '/projects', ignoreBlocker: true });
        }}
      />
    </section>
  );
}

/**
 * The General page of a Project's Settings: what the Project is called, what
 * it holds, and the way to remove it from this computer.
 */
function ProjectSettingsGeneralPage(): ReactElement {
  const { t } = useLingui();

  const { projectId } = Route.useParams();
  useBreadcrumb(Route, t`General`);
  const {
    projectQuery: { data: project, isPending: isReadingProject },
  } = useProject();
  const formId = useId();
  // The form holds what a person edits. The Project's id goes with the save,
  // not into a field, so the create and the update form are the same shape and
  // check against the same Core schema.
  const updateProjectForm = useAppForm<ProjectFormValues>({
    resolver: zodResolver(projectFormSchema),
    defaultValues: newProjectFormValues(),
    // Filled from the query, so a refetch never overwrites what is being typed
    // and the form needs no reset of its own. Where the Project is kept comes
    // along, because this page shows no field for it and so keeps it as it is:
    // the address itself is changed on the Sync page.
    ...(isReadingProject ? {} : { values: projectFormValuesOf(project) }),
    disabled: isReadingProject,
  });

  // A refusal about no field at all stands on the form.
  // See contributing/error-handling.md.
  const saveRefusals = useSaveRefusals(updateProjectForm);
  const { mutateAsync: updateProject, handleError: handleSaveError } =
    useAppMutation(queryOptions.projects.update, { handled: saveRefusals });

  const blockedBy = emptyFieldsReason(
    missingProjectValues(updateProjectForm.watch())
  );

  function Actions(): ReactElement {
    return (
      <FormActions form={updateProjectForm} id={formId} blockedBy={blockedBy}>
        <SubmitButton requireDirty>
          <Trans>Save</Trans>
        </SubmitButton>
      </FormActions>
    );
  }

  const onUpdate: SubmitHandler<ProjectFormValues> = async (values) => {
    try {
      await updateProject({
        id: projectId,
        name: values.name,
        description: values.description,
        settings: values.settings,
      });
      // This page stays open after it saved, so the form is made pristine again
      // with what went in. Without it Save would stay available and leaving would
      // ask about changes that are already saved. A refused save never gets
      // here, so what was typed stays in the form.
      updateProjectForm.reset(values);
    } catch (error) {
      handleSaveError(error);
    }
  };

  return (
    <Page title={t`General`} actions={<Actions />}>
      <ProjectForm
        schema={projectFormSchema}
        id={formId}
        projectForm={updateProjectForm}
        onFormSubmit={onUpdate}
        blockedBy={blockedBy}
        unsavedChangesTitle={t`General`}
      >
        {isReadingProject ? null : <RemoveProject project={project} />}
      </ProjectForm>
    </Page>
  );
}
