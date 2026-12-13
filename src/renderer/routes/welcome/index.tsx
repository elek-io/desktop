import { zodResolver } from '@hookform/resolvers/zod';
import { Trans, useLingui } from '@lingui/react/macro';
import { resolveAppLocale } from '@root/src/shared/locale';
import { useMutation } from '@tanstack/react-query';
import { createFileRoute, useRouter } from '@tanstack/react-router';
import { ArrowRight, LogIn } from 'lucide-react';
import { type ReactElement, useId } from 'react';
import { type SubmitHandler } from 'react-hook-form';

import { BrandMark } from '@renderer/components/brand-mark';
import {
  UserIdentityFields,
  UserIdentityNote,
} from '@renderer/components/forms/user-form';
import { GradientPane } from '@renderer/components/gradient-pane';
import { Pane, Panel } from '@renderer/components/pane';
import {
  AppForm,
  FormActions,
  SubmitButton,
} from '@renderer/components/ui/app-form';
import { Badge } from '@renderer/components/ui/badge';
import { Button } from '@renderer/components/ui/button';
import { useAppForm } from '@renderer/hooks/useAppForm';
import { countEmptyFields, emptyFieldsReason } from '@renderer/lib/emptyFields';
import { queryOptions } from '@renderer/queries';

import { type SetUserProps, setUserSchema } from '@elek-io/core';

/** The product's name, which is never translated, see ci's naming rules. */
// eslint-disable-next-line lingui/no-unlocalized-strings
const CLOUD_NAME = 'elek.io Cloud';

export const Route = createFileRoute('/welcome/')({
  component: FirstStartPage,
});

/**
 * The first screen of all, before any User exists.
 *
 * Nothing in Desktop can be written without a name and an email address: Core
 * stamps them on every change it commits, so this asks for them before anything
 * else. elek.io Cloud stands beside that and stays optional, since every part
 * of Desktop works without an account, see contributing/cloud-account.md. The
 * route is reached by the gate on the root route, which sends every other
 * address here while there is no User and sends every address under this one
 * away once there is, see `routes/__root.tsx`.
 *
 * It stands on the one gradient, as the Welcome screen that follows it does,
 * with one card of two columns on it, 400 px and 320 px as ci draws them. The
 * card keeps the light colors in light mode through `on-plate`, because a form
 * to fill in reads like the rest of the app on its own surface.
 */
function FirstStartPage(): ReactElement {
  const { t } = useLingui();

  const router = useRouter();
  const setUserForm = useAppForm<SetUserProps>({
    resolver: zodResolver(setUserSchema),
    defaultValues: {
      userType: 'local',
      // A local User never has an elek.io account id, which is what tells the
      // two kinds of User apart. Runtime only, since the form is typed by the
      // whole SetUserProps union.
      id: null,
      name: '',
      email: '',
      // The language the app starts in, which the user menu changes. The
      // computer's language where Desktop has words for it, which is the
      // language this screen is already read in, see `shared/locale.ts`.
      language: resolveAppLocale(navigator.language),
      // What the Profile offers, where the local API is set up. It is off until
      // somebody switches it on there.
      localApi: {
        port: 31310,
        isEnabled: false,
      },
    },
  });
  const { mutateAsync: setUser } = useMutation(queryOptions.user.set);
  const formId = useId();

  const values = setUserForm.watch();
  const blockedBy = emptyFieldsReason(
    countEmptyFields([values.name, values.email])
  );

  const onContinue: SubmitHandler<SetUserProps> = async (user) => {
    await setUser(user);
    // The gate on the root route lets the Projects page through from here,
    // because the mutation wrote the User into the cache it reads.
    await router.navigate({ to: '/projects' });
  };

  return (
    <Panel>
      {/* Nothing in here is read, so the name is never shown. */}
      <Pane name={t`what this screen shows`}>
        <GradientPane>
          <BrandMark className="size-12" />
          <h1 className="mt-6 text-h3">
            <Trans>Welcome to elek.io Desktop</Trans>
          </h1>
          <p className="mt-2 text-body text-muted-foreground">
            <Trans>
              Start on this computer, or with elek.io Cloud. You can sign in
              later, or never.
            </Trans>
          </p>

          <div className="on-plate mt-8 grid grid-cols-[25rem_20rem] overflow-hidden rounded-lg border bg-card text-left">
            <section className="flex flex-col gap-4 p-6">
              <div className="flex flex-col gap-1">
                <h2 className="text-h4">
                  <Trans>Work on this computer</Trans>
                </h2>
                <p className="text-small text-muted-foreground">
                  <Trans>Every part of Desktop works without an account.</Trans>
                </p>
              </div>
              <AppForm
                form={setUserForm}
                schema={setUserSchema}
                onSubmit={onContinue}
                id={formId}
                blockedBy={blockedBy}
                fieldsetClassName="flex flex-col gap-4"
              >
                {/*
                  The two fields and the note the Profile shows too, so neither
                  screen words them on its own.
                */}
                <UserIdentityFields form={setUserForm} />
                <UserIdentityNote />
                <FormActions
                  form={setUserForm}
                  id={formId}
                  blockedBy={blockedBy}
                >
                  <SubmitButton Icon={ArrowRight} className="w-full">
                    <Trans>Continue</Trans>
                  </SubmitButton>
                </FormActions>
              </AppForm>
            </section>

            {/*
              elek.io Cloud, on the muted surface beside the form, so the
              column that is optional reads as the second of the two.
            */}
            <section className="flex flex-col gap-3 border-l bg-muted p-6">
              <div className="mb-1 flex flex-col gap-1">
                <h2 className="flex items-center gap-2 text-h4">
                  {CLOUD_NAME}
                  <Badge variant="outline">
                    <Trans>Optional</Trans>
                  </Badge>
                </h2>
                <p className="text-small text-muted-foreground">
                  <Trans>
                    Keeps your Projects, so you can sync them between computers
                    and work on them together.
                  </Trans>
                </p>
              </div>
              <Button
                variant="outline"
                Icon={LogIn}
                className="w-full"
                onClick={async () =>
                  router.navigate({ to: '/welcome/sign-in' })
                }
              >
                <Trans>Sign in</Trans>
              </Button>
              <Button
                variant="ghost"
                className="w-full"
                onClick={async () =>
                  router.navigate({ to: '/welcome/create-account' })
                }
              >
                <Trans>Create account</Trans>
              </Button>
              {/* Last in the column, as ci draws it, so it sits at its foot. */}
              <p className="mt-auto text-small text-muted-foreground">
                <Trans>
                  Invited to an organization? Use the email address the
                  invitation went to.
                </Trans>
              </p>
            </section>
          </div>
        </GradientPane>
      </Pane>
    </Panel>
  );
}
