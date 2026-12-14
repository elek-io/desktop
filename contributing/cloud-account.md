# Signing in to elek.io Cloud

How Desktop signs in to an elek.io Cloud account through Core's `core.cloud.account`, where it keeps the session, what the renderer may see of it, and what each screen does. Core took its elek.io Cloud pages out of its published docs in 0.26, so the calls and the errors they throw are documented on `cloud.account` itself, in the types the package ships. This doc covers what Desktop builds on top.

The rules for the screens and their copy come from the `ci` repository's `docs/desktop.md` (Header, Screens, Signing in, Messages and Sync) and `docs/voice.md`. Every one of these screens is built on the app's own form layer and its message catalog, see [forms](./renderer/forms.md) and [internationalization](./renderer/internationalization.md), so none of them words a sentence or draws a field of its own.

## Where the session lives

Core keeps the session's token in memory and never writes it anywhere, so a session ends with the process unless the host keeps the token. Desktop keeps it in the main process, in [`src/main/cloudSession.ts`](../src/main/cloudSession.ts):

- **Encrypted with Electron's `safeStorage`**, written to `cloud-session` under `app.getPath('userData')` with mode `0600`.
- **Never in Core's data directory.** That directory sits in people's backups, and a token there would travel with every copy.
- **Handed back as the `cloud.token` option** when the main process constructs Core. A stored token that does not decrypt, or does not read as one Core accepts (`cloudTokenSchema`), is deleted first, since Core refuses to start with a malformed token.
- **Kept current through `onTokenChange()`.** Core reports every token it keeps or drops, and `null` deletes the file. Nothing else tracks the token.

### Without encryption

When `safeStorage.isEncryptionAvailable()` is false, nothing is written and the token stays in Core's memory. The session lasts until Desktop quits, and the person signs in again after a restart, which the header shows as Sync paused. The main process logs a warning when that happens.

On Linux, Desktop counts Chromium's `basic_text` backend as no encryption, decided by Nils on 2026-10-19. Its key is the same on every machine, so a token "encrypted" with it is as good as plain text in a backup. Electron 43 already reports `basic_text` as unavailable unless an app calls `safeStorage.setUsePlainTextEncryption(true)`, which Desktop never does.

Chromium picks a keyring from `XDG_CURRENT_DESKTOP`, and falls back to `basic_text` on desktops it does not know, such as niri, sway or Hyprland, even while gnome-keyring or KeePassXC runs. So before the app is ready, `preferSecretServiceOnLinux()` appends `--password-store=gnome-libsecret` on Linux, except on KDE, which keeps KWallet, and except when a `--password-store` was passed at launch. Without a Secret Service on D-Bus the backend is then unavailable, and the session is kept in memory only. Each start on Linux logs which backend keeps the session.

On macOS `safeStorage` uses the Keychain, and on Windows DPAPI.

## What the renderer sees

The renderer never sees the token. The password crosses IPC once, from the sign in form into the main process, and nothing the main process answers carries the token back.

| Channel                       | Wraps                          | Answers the renderer                                               |
| ----------------------------- | ------------------------------ | ------------------------------------------------------------------ |
| `core:cloud:account:signUp`   | `core.cloud.account.signUp()`  | `{ outcome: 'session', account }` or `{ outcome: 'verification' }` |
| `core:cloud:account:signIn`   | `core.cloud.account.signIn()`  | `{ account }`                                                      |
| `core:cloud:account:signOut`  | `core.cloud.account.signOut()` | nothing                                                            |
| `core:cloud:account:read`     | `core.cloud.account.read()`    | the account, or `null`                                             |
| `core:cloud:account:hasToken` | `core.cloud.account.hasToken`  | whether Core holds a token                                         |

The wrappers are `cloudAccountHandlers()` in [`src/main/cloudSession.ts`](../src/main/cloudSession.ts), typed by `CloudAccountHandlers` in [`src/shared/cloudAccount.ts`](../src/shared/cloudAccount.ts), so the main process and `ContextBridgeApi` agree on what crosses.

The main process also tells the renderer when the session may have changed, on `cloud:account:changed`, one of the two channels that run from main to renderer. It sends it when Core keeps or drops a token, which includes a 401 from any call that carried the session, a report too, and after the check of a stored session at start. The preload exposes it as `window.events.onCloudAccountChanged(listener)`, and [`renderer/index.ts`](../src/renderer/index.ts) subscribes before the app mounts and reads the User and `['cloud', 'account']` again.

## At every start

With a stored token, the main process calls `read()` once Core exists, without awaiting it, since an unreachable Cloud can take 15 seconds to answer and the app must not wait for it.

| Cloud answers        | Token   | User                | The header shows |
| -------------------- | ------- | ------------------- | ---------------- |
| A live session       | kept    | follows the account | elek.io Cloud    |
| No live session      | dropped | stays `cloud`       | Sync paused      |
| Nothing, unreachable | kept    | unchanged           | elek.io Cloud    |

An unreachable Cloud keeps the token, since only Cloud can say a session ended.

## The three states

[`useCloudAccount()`](../src/renderer/hooks/useCloudAccount.ts) derives where the person works from the User's type and `hasToken`:

| State    | User                 | Header line, with its icon             | User menu                   |
| -------- | -------------------- | -------------------------------------- | --------------------------- |
| `local`  | `local`              | On this computer, `hard-drive`         | Sign in to elek.io Cloud    |
| `cloud`  | `cloud` with a token | elek.io Cloud, `cloud`                 | Sign out                    |
| `paused` | `cloud` without one  | Sync paused, `triangle-alert`, warning | Sign in again, and Sign out |

The line stands under the name in the header's user menu trigger, in place of the address, so it shows without opening the menu. The menu's label keeps the name and the address. `AccountLine` draws it, and the paused state takes the warning color, which is the token ci asks for.

## The screens

| Screen         | Route                                                 | What it does                                                                                                                                                                                                                                                                                                                                                                                                                 |
| -------------- | ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| First start    | `/welcome/`                                           | Before any User exists. It stands on the one gradient, with a card of two columns on it: "Work on this computer" sets a local User with the two fields and the note the Profile shows too, and Continue is the screen's one primary button. The elek.io Cloud column, marked Optional, leads to Sign in and Create account. The gate sends a start without a User here, see [routing](./renderer/routing.md#the-first-start) |
| Sign in        | `/projects/sign-in`, `/welcome/sign-in`               | Email address, filled from a local User, and Password. Only for a local User or none, so a signed in person lands on the Projects page and one whose session ended on Sign in again                                                                                                                                                                                                                                          |
| Create account | `/projects/create-account`, `/welcome/create-account` | Name and Email address, filled from a local User, and Password with its rule "12 to 128 characters". Below the button the notice of the Terms of Service and the Privacy Policy                                                                                                                                                                                                                                              |
| Sign in again  | `/projects/sign-in-again`                             | Only after a session ended. The account shows read-only, and only the password is asked for. Switching to another account goes through Sign out                                                                                                                                                                                                                                                                              |
| Profile        | `/user/profile`                                       | For a cloud User, Name and Email address are read-only with "Your name and email address come from your elek.io Cloud account.", since `read()` brings them back from the account at every start. The Local API's port stays editable, and saving keeps the cloud User and its id. Decided by Nils on 2026-10-19                                                                                                             |

- Every account page is ci's column of 360 px, alone on the main panel with no card of its own, its title and description centered above it, its primary button across the form without an icon and its links centered below. It is the column the Profile stands in, whose Save carries no icon either: both draw `CenteredPage` from [`components/page.tsx`](../src/renderer/components/page.tsx), and [`AccountPage`](../src/renderer/components/cloud-account-forms.tsx) adds the panel these pages need outside a Project's. The breadcrumb names it after Projects, or after Welcome from the First start, which is why the routes nest there. The breadcrumb of Sign in again reads Sign in, which is what ci names that screen.
- A password has a button that shows it, `PasswordControl` in the same file. Its value stays a string, since Core's account schemas take no `null`.
- An empty field keeps the form from being sent and says so below its button, which is what every hand-written form answers, see [Save's block](./renderer/forms.md#saves-block). A wait after a `RateLimited` stands on the button itself, which is where ci's message table puts a wait, so the row below the button stays free for the empty field and both are read at once.
- A refusal of the whole send stands in one line above the button, which `FormActions` draws from a refusal on the form's root, see [when an error has no field to land on](./renderer/forms.md#when-an-error-has-no-field-to-land-on).
- Signing in shows the toast "Signed in to elek.io Cloud", and so does creating an account that signed in. Signing out asks nothing, keeps every copy on this computer and the User's name and address, and shows "Signed out of elek.io Cloud".
- Signed out, the empty Projects page adds "Sign in to open your Projects on elek.io Cloud." below its text, with Sign in as the link.

### Placeholders until Cloud and Core can

elek.io Cloud sends no code yet, and Core has no calls for a code or a new password. Nils decided on 2026-10-19 that the pages show these anyway, without a function, until both can:

- "Forgot your password?" stands below Password on Sign in and Sign in again, disabled, where the field's own rules hold the place ci draws it in.
- Create account's Email address says "You get a code there to confirm it."

They are listed in [not-yet-implemented](./not-yet-implemented.md#codes-and-a-new-password) to be made to work.

### The Terms of Service and the Privacy Policy

Neither page exists yet. The notice links to the addresses the website will have, `https://elek.io/terms` and `https://elek.io/privacy`, which answer 404 until then, decided by Nils on 2026-10-19. A release build talks to the production Cloud, which is not up yet either, so it cannot create an account before the pages exist. The links open in the browser, since `elek.io` is on the external allow list in [overview.md](./overview.md#external-content-restrictions).

## Errors by type

Every account form builds its mutation with `useAppMutation`, see [error handling](./error-handling.md#example-signing-in-to-elekio-cloud). `Internal` is handled nowhere, so it reaches the root error boundary.

| Type                 | Means                                                | Sign in                                                                                             | Create account                                                                            | Sign in again            |
| -------------------- | ---------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------ |
| `Unauthorized`       | A wrong address or password                          | Under Password: "The email address or the password is wrong."                                       | not expected                                                                              | "The password is wrong." |
| `Conflict`           | Signing in: address not confirmed. Signing up: taken | Above the button: "This account isn't confirmed yet, and this version of Desktop can't confirm it." | Under Email address: "An account uses this email address already." and "Sign in instead." | as Sign in               |
| `RateLimited`        | Too many attempts                                    | The wait stands on the button: "Try again in 10 seconds", counting down                             | the same                                                                                  | the same                 |
| `PreconditionFailed` | Cloud can't be reached                               | Above the button: "Can't reach elek.io Cloud. Check your internet connection and try again."        | the same                                                                                  | the same                 |
| `BadRequest`         | Input Core or Cloud refused                          | Above the button: "elek.io Cloud didn't accept this. Check each field and try again."               | the same                                                                                  | the same                 |

- Core names a 429's `Retry-After` in the message of its `RateLimited` and passes on no number, so the wait is a fixed 10 seconds, decided by Nils on 2026-10-19. While it runs, the button carries the wait as its visible words, keeps the action word as its name, points at the wait and carries `aria-disabled`, and the form takes no submit however it is raised.
- A sign up that answers `verification` keeps the form with "Your account needs a confirmed email address, and this version of Desktop can't confirm one yet. Sign in once an update can." It does not happen while Cloud sends no code, and `Conflict` on signing in does not either.
- The copy that `docs/desktop.md` does not word was approved by Nils on 2026-10-19.

## One Desktop at a time

The `Main` constructor calls `app.requestSingleInstanceLock()`, decided by Nils on 2026-10-19. A second launch quits, and the running Desktop restores and focuses its window. Two Desktops would share one session, and each new git token for Cloud's hosts revokes the session's older ones, so they would break each other's sync. They would also write the same data directory.

Electron keeps the lock in the userData directory, so the E2E suite, which gives each test its own `--user-data-dir`, is not affected.

## Not built yet

These wait for Core calls or for elek.io Cloud, see [not-yet-implemented](./not-yet-implemented.md#elekio-cloud-in-desktop):

- The code from the email, "Send the code again", and Reset password.
- The Projects page in two sections, Create Project on elek.io Cloud, Move, Download, and the organization step.
- "Sync paused" on each Project's card and in its sidebar, which needs to know which Projects are on elek.io Cloud.
- git to Cloud's hosts. Core answers git's credential requests for them, and no Project is there to reach yet.

## Testing

[`tests/specs/cloud-account.spec.ts`](../tests/specs/cloud-account.spec.ts) drives each screen against the Cloud stub, see [testing](./testing.md#how-the-fixtures-work). Restarting with a stored session needs a keyring on Linux, which CI starts on a private D-Bus.
