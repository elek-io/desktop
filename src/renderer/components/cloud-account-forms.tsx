import { zodResolver } from '@hookform/resolvers/zod';
import { plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { Link, type LinkProps, useRouter } from '@tanstack/react-router';
import { Eye, EyeOff } from 'lucide-react';
import {
  type ReactElement,
  type ReactNode,
  useCallback,
  useEffect,
  useState,
} from 'react';
import {
  type FieldPath,
  type FieldValues,
  type SubmitHandler,
} from 'react-hook-form';
import { toast } from 'sonner';

import { Pane, Panel } from '@renderer/components/pane';
import {
  type AppFieldRenderProps,
  AppField,
  AppForm,
  FormActions,
  SubmitButton,
} from '@renderer/components/ui/app-form';
import { Button } from '@renderer/components/ui/button';
import { TextControl } from '@renderer/components/ui/field-controls';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
} from '@renderer/components/ui/input-group';
import { UserAvatar } from '@renderer/components/user-avatar';
import { useAppForm } from '@renderer/hooks/useAppForm';
import {
  type CoreErrorHandlers,
  useAppMutation,
} from '@renderer/hooks/useAppMutation';
import { useCloudAccount } from '@renderer/hooks/useCloudAccount';
import { useUser } from '@renderer/hooks/useUser';
import { countEmptyFields, emptyFieldsReason } from '@renderer/lib/emptyFields';
import { queryOptions } from '@renderer/queries';

import {
  type SignInProps,
  type SignUpProps,
  signInSchema,
  signUpSchema,
  type User,
} from '@elek-io/core';

/**
 * Where an account page was opened from. It decides the breadcrumb and where
 * its links lead: the Projects page, or the First start before a User exists.
 */
export type AccountPageOrigin = 'projects' | 'welcome';

/* eslint-disable lingui/no-unlocalized-strings -- a route's own address, which
no language has a form of its own for */
const accountPaths = {
  projects: {
    signIn: '/projects/sign-in',
    createAccount: '/projects/create-account',
  },
  welcome: {
    signIn: '/welcome/sign-in',
    createAccount: '/welcome/create-account',
  },
} as const;

/** Where an account page sends somebody who cannot use it. */
const PROJECTS_PAGE = '/projects';
const SIGN_IN_AGAIN_PAGE = '/projects/sign-in-again';
/* eslint-enable lingui/no-unlocalized-strings */

/**
 * The Terms of Service and the Privacy Policy, at the addresses the website
 * will have. Until it does they answer 404, see
 * contributing/cloud-account.md.
 */
const termsOfServiceUrl = 'https://elek.io/terms';
const privacyPolicyUrl = 'https://elek.io/privacy';

/**
 * How long the button waits after elek.io Cloud refused too many attempts. A
 * fixed wait, since Core does not yet pass on the Retry-After Cloud sends.
 *
 * @todo Wait as long as Cloud says, once Core's RateLimited carries it
 */
const RATE_LIMIT_WAIT_SECONDS = 10;

/**
 * Counts down the wait after a `RateLimited`, in whole seconds, so the form
 * can say how long is left.
 */
function useRetryCountdown(): { secondsLeft: number; start: () => void } {
  const [until, setUntil] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (until === null) {
      return;
    }
    const timer = setInterval(() => {
      const time = Date.now();
      setNow(time);
      if (time >= until) {
        setUntil(null);
      }
    }, 250);
    return () => clearInterval(timer);
  }, [until]);

  const start = useCallback(() => {
    const time = Date.now();
    setNow(time);
    setUntil(time + RATE_LIMIT_WAIT_SECONDS * 1000);
  }, []);

  return {
    secondsLeft:
      until === null ? 0 : Math.max(0, Math.ceil((until - now) / 1000)),
    start,
  };
}

/**
 * A password, with the button that shows it.
 *
 * Its value stays a string, since Core's account schemas take no `null` and an
 * empty password is one nobody typed yet. The input keeps the control's `id`
 * and `aria-*`, so the label and any message still point at it, and the button
 * beside it is no input, so it takes no press while the form's own save runs,
 * see contributing/renderer/forms.md#a-form-is-read-only-while-it-saves.
 */
function PasswordControl<
  TFieldValues extends FieldValues,
  TName extends FieldPath<TFieldValues>,
>({
  field,
  controlProps,
  disabled,
  autoComplete,
}: AppFieldRenderProps<TFieldValues, TName> & {
  autoComplete: 'current-password' | 'new-password';
}): ReactElement {
  const { t } = useLingui();
  const [isShown, setIsShown] = useState(false);

  return (
    <InputGroup>
      <TextControl
        field={field}
        type={isShown ? 'text' : 'password'}
        autoComplete={autoComplete}
        // A password is a string wherever it is empty too, so the input hands
        // back what was typed rather than the `null` every Value contract uses.
        transform={(value) => value}
        data-slot="input-group-control"
        className="flex-1 rounded-none border-0 bg-transparent shadow-none focus-visible:ring-0 dark:bg-transparent"
        {...controlProps}
        disabled={disabled}
      />
      <InputGroupAddon align="inline-end">
        <InputGroupButton
          aria-label={isShown ? t`Hide password` : t`Show password`}
          Icon={isShown ? EyeOff : Eye}
          disabled={disabled || controlProps.readOnly === true}
          onClick={() => setIsShown((shown) => shown === false)}
        />
      </InputGroupAddon>
    </InputGroup>
  );
}

/**
 * What every account form does with the failures it shares.
 *
 * Each one the person acts on in the form stands in one line above the button,
 * which is what a refusal on the form's root draws, and `RateLimited` makes the
 * form wait instead. See contributing/error-handling.md.
 */
function useSharedAccountRefusals(
  setRefusal: (message: string) => void,
  startWait: () => void
): CoreErrorHandlers {
  const { t } = useLingui();

  return {
    PreconditionFailed: () =>
      setRefusal(
        t`Can't reach elek.io Cloud. Check your internet connection and try again.`
      ),
    BadRequest: () =>
      setRefusal(
        t`elek.io Cloud didn't accept this. Check each field and try again.`
      ),
    RateLimited: () => startWait(),
  };
}

/**
 * Why an account form cannot be sent right now: the wait elek.io Cloud asked
 * for, else the fields that are still empty.
 *
 * The wait comes first, because it is what elek.io Cloud just answered and no
 * field of the form is wrong about it.
 */
function useAccountBlock(
  secondsLeft: number,
  missing: number
): string | undefined {
  const { t } = useLingui();

  if (secondsLeft > 0) {
    return t`${plural(secondsLeft, {
      one: 'Try again in # second',
      other: 'Try again in # seconds',
    })}`;
  }
  return emptyFieldsReason(missing);
}

type AccountRedirect = typeof PROJECTS_PAGE | typeof SIGN_IN_AGAIN_PAGE;

/**
 * Sends somebody who cannot use the page they are on where they belong, and
 * answers whether the page is giving way.
 *
 * One navigation from an effect rather than a `<Navigate>`, which navigates
 * again on every render of the page it stands in. The gate on the root route
 * reads the User on every navigation, and signing in makes that read stale, so
 * a page that re-renders while the read is running cancels its own navigation
 * and starts another, over and over. The address is replaced, so the way back
 * does not lead into a page that sends the person away again.
 */
function useSendAway(to: AccountRedirect | null): boolean {
  const router = useRouter();

  useEffect(() => {
    if (to === null) {
      return;
    }
    void router.navigate({ to, replace: true });
  }, [router, to]);

  return to !== null;
}

/**
 * Where resetting a password starts. elek.io Cloud sends no code yet and Core
 * has no call to reset one, so it does nothing until both do.
 *
 * @todo Open Reset password once Core can reset one, see
 * contributing/not-yet-implemented.md
 */
function ForgotPasswordLink(): ReactElement {
  return (
    <Button
      type="button"
      variant="link"
      size="xs"
      className="h-auto self-start border-0 p-0 text-small"
      disabled
    >
      <Trans>Forgot your password?</Trans>
    </Button>
  );
}

/** The line below the button that leads to the other account page. */
function AlternativeLink({
  question,
  to,
  children,
}: {
  question: ReactNode;
  // The router's own addresses, so a wrong one is a compile error here as it is
  // on every other Link. `NonNullable` because `exactOptionalPropertyTypes`
  // takes no `undefined` in a required prop.
  to: NonNullable<LinkProps['to']>;
  children: ReactNode;
}): ReactElement {
  return (
    <p className="text-center text-small text-muted-foreground">
      {question} <Link to={to}>{children}</Link>
    </p>
  );
}

/**
 * An account page: the form of 360 px alone on the main panel, centered, with
 * its title and description centered above it.
 *
 * The same column the Profile stands in, with an auto margin rather than
 * centered content, so a form taller than the window keeps both its ends
 * reachable while the pane scrolls. See contributing/cloud-account.md.
 */
export function AccountPage({
  title,
  description,
  children,
}: {
  title: ReactNode;
  description: ReactNode;
  children: ReactNode;
}): ReactElement {
  const { t } = useLingui();

  return (
    <Panel>
      {/* Nothing in here is read, so the name is never shown. */}
      <Pane name={t`what this screen shows`}>
        <main className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          <div className="m-auto px-(--pane-edge) py-6">
            <div className="w-90">
              <div className="mb-6 text-center">
                <h1 className="text-h3">{title}</h1>
                <p className="mt-2 text-muted-foreground">{description}</p>
              </div>
              {children}
            </div>
          </div>
        </main>
      </Pane>
    </Panel>
  );
}

function SignInForm({
  origin,
  defaultEmail,
}: {
  origin: AccountPageOrigin;
  defaultEmail: string;
}): ReactElement {
  const { t } = useLingui();
  const router = useRouter();
  const wait = useRetryCountdown();
  const form = useAppForm<SignInProps>({
    resolver: zodResolver(signInSchema),
    defaultValues: { email: defaultEmail, password: '' },
  });
  const setRefusal = (message: string): void =>
    form.setError('root', { type: 'core', message });
  const { mutateAsync: signIn, handleError } = useAppMutation(
    queryOptions.cloud.account.signIn,
    {
      handled: {
        ...useSharedAccountRefusals(setRefusal, wait.start),
        Unauthorized: () =>
          form.setError(
            'password',
            { message: t`The email address or the password is wrong.` },
            { shouldFocus: true }
          ),
        Conflict: () =>
          setRefusal(
            t`This account isn't confirmed yet, and this version of Desktop can't confirm it.`
          ),
      },
    }
  );

  const values = form.watch();
  const blockedBy = useAccountBlock(
    wait.secondsLeft,
    countEmptyFields([values.email, values.password])
  );

  const onSubmit: SubmitHandler<SignInProps> = async (props) => {
    form.clearErrors('root');
    try {
      await signIn(props);
      await router.navigate({ to: '/projects' });
    } catch (error) {
      handleError(error);
    }
  };

  return (
    <AppForm
      form={form}
      schema={signInSchema}
      onSubmit={onSubmit}
      blockedBy={blockedBy}
      fieldsetClassName="flex flex-col gap-4"
    >
      <AppField form={form} name="email" label={<Trans>Email address</Trans>}>
        {({ field, controlProps, disabled }) => (
          <TextControl
            field={field}
            type="email"
            autoComplete="username"
            disabled={disabled}
            {...controlProps}
          />
        )}
      </AppField>
      <AppField
        form={form}
        name="password"
        label={<Trans>Password</Trans>}
        description={<ForgotPasswordLink />}
      >
        {(props) => (
          <PasswordControl {...props} autoComplete="current-password" />
        )}
      </AppField>
      <FormActions form={form} blockedBy={blockedBy}>
        <SubmitButton className="w-full">
          <Trans>Sign in</Trans>
        </SubmitButton>
      </FormActions>
      <AlternativeLink
        question={<Trans>No account yet?</Trans>}
        to={accountPaths[origin].createAccount}
      >
        <Trans>Create one</Trans>
      </AlternativeLink>
    </AppForm>
  );
}

function CreateAccountForm({
  origin,
  defaults,
}: {
  origin: AccountPageOrigin;
  defaults: { name: string; email: string };
}): ReactElement {
  const { t } = useLingui();
  const router = useRouter();
  const wait = useRetryCountdown();
  const form = useAppForm<SignUpProps>({
    resolver: zodResolver(signUpSchema),
    defaultValues: { name: defaults.name, email: defaults.email, password: '' },
  });
  const setRefusal = (message: string): void =>
    form.setError('root', { type: 'core', message });
  const { mutateAsync: signUp, handleError } = useAppMutation(
    queryOptions.cloud.account.signUp,
    {
      handled: {
        ...useSharedAccountRefusals(setRefusal, wait.start),
        // An account holds this address already
        Conflict: () =>
          form.setError(
            'email',
            {
              type: 'taken',
              message: t`An account uses this email address already.`,
            },
            { shouldFocus: true }
          ),
      },
    }
  );

  const values = form.watch();
  const blockedBy = useAccountBlock(
    wait.secondsLeft,
    countEmptyFields([values.name, values.email, values.password])
  );
  const isAddressTaken = form.formState.errors.email?.type === 'taken';

  const onSubmit: SubmitHandler<SignUpProps> = async (props) => {
    form.clearErrors('root');
    try {
      const answer = await signUp(props);
      if (answer.outcome === 'verification') {
        // @todo Ask for the code from the email once Core can send it on
        setRefusal(
          t`Your account needs a confirmed email address, and this version of Desktop can't confirm one yet. Sign in once an update can.`
        );
        return;
      }
      // Signing up ends in a session here, which is the one thing the toast
      // says. The mutation says nothing itself, because the other outcome is
      // no session and the form is what answers it.
      toast.success(t`Signed in to elek.io Cloud`);
      await router.navigate({ to: '/projects' });
    } catch (error) {
      handleError(error);
    }
  };

  return (
    <AppForm
      form={form}
      schema={signUpSchema}
      onSubmit={onSubmit}
      blockedBy={blockedBy}
      fieldsetClassName="flex flex-col gap-4"
    >
      <AppField
        form={form}
        name="name"
        label={<Trans>Name</Trans>}
        description={<Trans>Shown in the History next to your changes.</Trans>}
      >
        {({ field, controlProps, disabled }) => (
          <TextControl
            field={field}
            type="text"
            autoComplete="name"
            disabled={disabled}
            {...controlProps}
          />
        )}
      </AppField>
      <AppField
        form={form}
        name="email"
        label={<Trans>Email address</Trans>}
        description={
          isAddressTaken ? (
            <Trans>
              <Link to={accountPaths[origin].signIn}>Sign in</Link> instead.
            </Trans>
          ) : (
            // @todo Send the code once elek.io Cloud and Core can
            <Trans>You get a code there to confirm it.</Trans>
          )
        }
      >
        {({ field, controlProps, disabled }) => (
          <TextControl
            field={field}
            type="email"
            autoComplete="username"
            disabled={disabled}
            {...controlProps}
          />
        )}
      </AppField>
      <AppField form={form} name="password" label={<Trans>Password</Trans>}>
        {(props) => <PasswordControl {...props} autoComplete="new-password" />}
      </AppField>
      <FormActions form={form} blockedBy={blockedBy}>
        <SubmitButton className="w-full">
          <Trans>Create account</Trans>
        </SubmitButton>
      </FormActions>
      {/*
        The terms are agreed through this notice beside the button and the
        Privacy Policy is there to read, so neither is a checkbox, see ci's
        docs/desktop.md.
      */}
      <p className="-mt-1 text-center text-small text-balance text-muted-foreground">
        <span className="block">
          <Trans>
            By creating an account, you agree to the{' '}
            <a href={termsOfServiceUrl} target="_blank" rel="noreferrer">
              Terms of Service
            </a>
            .
          </Trans>
        </span>
        <span className="block">
          <Trans>
            The{' '}
            <a href={privacyPolicyUrl} target="_blank" rel="noreferrer">
              Privacy Policy
            </a>{' '}
            says what elek.io Cloud does with your data.
          </Trans>
        </span>
      </p>
      <AlternativeLink
        question={<Trans>Have an account?</Trans>}
        to={accountPaths[origin].signIn}
      >
        <Trans>Sign in</Trans>
      </AlternativeLink>
    </AppForm>
  );
}

function SignInAgainForm({ user }: { user: User }): ReactElement {
  const { t } = useLingui();
  const router = useRouter();
  const wait = useRetryCountdown();
  // The account is the User's, read-only. Switching to another one goes
  // through Sign out.
  const form = useAppForm<SignInProps>({
    resolver: zodResolver(signInSchema),
    defaultValues: { email: user.email, password: '' },
  });
  const setRefusal = (message: string): void =>
    form.setError('root', { type: 'core', message });
  const { mutateAsync: signIn, handleError } = useAppMutation(
    queryOptions.cloud.account.signIn,
    {
      handled: {
        ...useSharedAccountRefusals(setRefusal, wait.start),
        Unauthorized: () =>
          form.setError(
            'password',
            { message: t`The password is wrong.` },
            { shouldFocus: true }
          ),
        Conflict: () =>
          setRefusal(
            t`This account isn't confirmed yet, and this version of Desktop can't confirm it.`
          ),
      },
    }
  );

  const values = form.watch();
  const blockedBy = useAccountBlock(
    wait.secondsLeft,
    countEmptyFields([values.password])
  );

  const onSubmit: SubmitHandler<SignInProps> = async (props) => {
    form.clearErrors('root');
    try {
      await signIn(props);
      await router.navigate({ to: '/projects' });
    } catch (error) {
      handleError(error);
    }
  };

  return (
    <AppForm
      form={form}
      schema={signInSchema}
      onSubmit={onSubmit}
      blockedBy={blockedBy}
      fieldsetClassName="flex flex-col gap-4"
    >
      {/*
        The account this signs back in to, which is read rather than edited, so
        it is no field at all, see
        contributing/renderer/forms.md#a-value-that-is-read-rather-than-edited.
      */}
      <div className="flex flex-col gap-1.5">
        <p className="text-label">
          <Trans>Account</Trans>
        </p>
        <div className="flex items-center gap-2.5 rounded-md border px-2.5 py-1.5">
          <UserAvatar className="rounded-lg" name={user.name} />
          <div className="grid leading-4">
            <span className="truncate">{user.name}</span>
            <span className="truncate text-small text-muted-foreground">
              {user.email}
            </span>
          </div>
        </div>
      </div>
      <AppField
        form={form}
        name="password"
        label={<Trans>Password</Trans>}
        description={<ForgotPasswordLink />}
      >
        {(props) => (
          <PasswordControl {...props} autoComplete="current-password" />
        )}
      </AppField>
      <FormActions form={form} blockedBy={blockedBy}>
        <SubmitButton className="w-full">
          <Trans>Sign in</Trans>
        </SubmitButton>
      </FormActions>
    </AppForm>
  );
}

/**
 * Sign in. Only for a person not signed in: signed in it leads to the
 * Projects page, and after a session ended to Sign in again.
 */
export function SignInPage({
  origin,
}: {
  origin: AccountPageOrigin;
}): ReactElement | null {
  const {
    userQuery: { data: user, isPending: isGettingUser },
  } = useUser();
  const account = useCloudAccount();
  const isSentAway = useSendAway(
    account === 'cloud'
      ? PROJECTS_PAGE
      : account === 'paused'
        ? SIGN_IN_AGAIN_PAGE
        : null
  );

  if (isSentAway) {
    return null;
  }

  return (
    <AccountPage
      title={<Trans>Sign in to elek.io Cloud</Trans>}
      description={<Trans>Open and sync your Projects on elek.io Cloud.</Trans>}
    >
      {isGettingUser ? null : (
        <SignInForm origin={origin} defaultEmail={user?.email ?? ''} />
      )}
    </AccountPage>
  );
}

/** Create account, filled from the User on this computer when there is one */
export function CreateAccountPage({
  origin,
}: {
  origin: AccountPageOrigin;
}): ReactElement | null {
  const {
    userQuery: { data: user, isPending: isGettingUser },
  } = useUser();
  const account = useCloudAccount();
  const isSentAway = useSendAway(
    account === 'cloud' || account === 'paused' ? PROJECTS_PAGE : null
  );

  if (isSentAway) {
    return null;
  }

  return (
    <AccountPage
      title={<Trans>Create an elek.io Cloud account</Trans>}
      description={
        <Trans>
          The account costs nothing. With it, you create or join organizations
          on elek.io Cloud.
        </Trans>
      }
    >
      {isGettingUser ? null : (
        <CreateAccountForm
          origin={origin}
          defaults={{ name: user?.name ?? '', email: user?.email ?? '' }}
        />
      )}
    </AccountPage>
  );
}

/** Sign in again, only after a session ended */
export function SignInAgainPage(): ReactElement | null {
  const {
    userQuery: { data: user, isPending: isGettingUser },
  } = useUser();
  const account = useCloudAccount();
  const isSentAway = useSendAway(
    account !== null && (account !== 'paused' || user === null)
      ? PROJECTS_PAGE
      : null
  );

  if (isGettingUser || account === null || isSentAway || user === null) {
    return null;
  }

  return (
    <AccountPage
      title={<Trans>Sign in again</Trans>}
      description={
        <Trans>
          Your session with elek.io Cloud ended. Sign in to sync your Cloud
          Projects again.
        </Trans>
      }
    >
      <SignInAgainForm user={user} />
    </AccountPage>
  );
}
