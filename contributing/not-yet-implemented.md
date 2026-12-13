# Not Yet Implemented

A running list of things `@elek-io/core` already supports but the client has no working UI for yet. The goal is to make the gap visible and to give whoever picks it up a head start.

When you find a Core capability that the client cannot use yet (a field type with no form, an option Core validates but no input exposes, a value shape the renderer cannot draw), add an entry here. Keep each entry short and include:

- **Core support** - what Core provides (schema, type, or function).
- **Client today** - what the client does instead, including any crash or silent fallback.
- **Where to start** - the files and functions a contributor would touch first.
- **Notes** - gotchas, product decisions, or links.

Remove an entry once the feature works end to end.

## Reporting a bug or feedback to Cloud

The Desktop and Core halves are both done. The dialog, both forms, the header
button, the error screen's Report an issue, the IPC channel
`core:cloud:reports:create` and `core.cloud.reports.create()` all work, and
[`tests/specs/reports.spec.ts`](../tests/specs/reports.spec.ts) drives a real
send end to end. What is left is on the other side of the wire.

- **Core support**: complete. `core.cloud.reports.create()` holds the contract
  in its own types, and what a log tail holds is in
  [`usage.md`](../node_modules/@elek-io/core/docs/usage.md#the-log-tail) in the
  Core package.
- **Cloud support**: dev only. `POST /management/v1/reports` is live on
  `https://api.dev.elek.io`, which every build except a release talks to (see
  [Which elek.io Cloud a build talks to](./build-and-packaging.md#which-elekio-cloud-a-build-talks-to)),
  so `pnpm dev` shows the success path. Production, `https://api.elek.io`, is
  not up yet. Until it is, every send from a release build fails as
  `PreconditionFailed`, which is the failure the dialog is built to survive:
  the alert appears and the user's text stays.
- **Where to start**: bring the endpoint up on production against
  `reportRequestSchema`, answering `reportResponseSchema` (`201 { id }`). No
  Desktop change follows, and this entry goes away.

Two things about the endpoint, since they are decisions rather than details:

- **No credential today.** Core holds no Cloud session, and requiring an account
  would leave the button dead for the whole alpha, which is exactly when the
  feedback matters. Rate limit per IP. Everything in the body is self-declared:
  whether a sender is who they claim is a question a credential answers, never a
  question the body answers, which is why there is no `isVerified` field to set.
- **Since Desktop signs in**, Core sends a signed in person's report with
  `Authorization: Bearer <session>`. A request either carries a session or it
  does not, so nothing in the body changed and neither did the report dialog.
  A report with a session that ended is answered 401, which also pauses sync,
  see [Signing in to elek.io Cloud](./cloud-account.md#what-the-renderer-sees).

Caps are 5000 characters of message and 2 MB of total body, both of which Core
enforces before sending.

## elek.io Cloud in Desktop

Signing in, signing up, signing out and a session that ended work end to end,
see [Signing in to elek.io Cloud](./cloud-account.md). What the designs in the
`ci` repository's `docs/desktop.md` add on top waits for Core or for Cloud.

### Codes and a new password

- **Core support**: none yet. elek.io Cloud sends no code, and Core has no call
  to confirm an address with one, send it again, or reset a password.
- **Client today**: placeholders without a function, as Nils decided on
  2026-10-19. "Forgot your password?" stands disabled on Sign in and Sign in
  again, and Create account's Email address says "You get a code there to
  confirm it." A sign up answering `verification` and a sign in answering
  `Conflict` say this version of Desktop can't confirm an address.
- **Where to start**: `ForgotPasswordLink` and the `@todo`s in
  [`cloud-account-forms.tsx`](../src/renderer/components/cloud-account-forms.tsx).
  The code step and Reset password are designed in `ci`'s `docs/desktop.md`
  under Signing in, with mockups at `?page=account&step=code`, `reset` and
  `reset-code`.

### The wait after too many attempts

- **Core support**: Core reads a 429's `Retry-After` and names the seconds in
  the message of its `RateLimited`, but passes on no number to count down.
- **Client today**: the form waits a fixed 10 seconds,
  `RATE_LIMIT_WAIT_SECONDS` in
  [`cloud-account-forms.tsx`](../src/renderer/components/cloud-account-forms.tsx).
- **Where to start**: count down what Cloud sends once Core passes it on as a
  number.

### Projects on elek.io Cloud

- **Core support**: pending. The calls that list, create, move and download
  Projects on elek.io Cloud, and an organization's step, are not released.
- **Client today**: none of it. The Projects page shows the Projects on this
  computer, Create Project keeps a Project there, and the Download dialog takes
  a Git address. "Sync paused" shows in the header only, since Desktop cannot
  tell which Projects are on elek.io Cloud. Signed out, Welcome leads to Sign
  in, and the card listing what a signed in person can download is not built.
- **Where to start**: `ci`'s `docs/desktop.md` under Screens and Sync.

### git to elek.io Cloud's hosts

- **Core support**: since 0.26 Core answers git's credential requests itself,
  for elek.io Cloud's hosts with the session's git tokens. Its helper runs
  Desktop's own binary with `ELECTRON_RUN_AS_NODE=1`.
- **Client today**: Desktop sets no option for it, since Core derives the git
  hosts from `cloud.url`, and no Project reaches a Cloud host yet, see
  [Projects on elek.io Cloud](#projects-on-elekio-cloud).
- **Notes**: keep Electron's `RunAsNode` fuse on, see
  [build-and-packaging.md](./build-and-packaging.md#electron-fuses).

### The Terms of Service and the Privacy Policy

- **Client today**: the sign up notice links to `https://elek.io/terms` and
  `https://elek.io/privacy`, which answer 404 until the website has them.
- **Where to start**: nothing in Desktop, unless the addresses change.

### Renaming the account

- **Client today**: a cloud User's name and address are read-only on the
  profile. Whether Desktop may rename the account is an open question in
  Cloud's plans.

## Preview Releases

A full Release works end to end. The Releases page, the Release dialog, the IPC
channels `core:releases:list`, `core:releases:changes`, `core:releases:prepare`
and `core:releases:create` and
[`tests/specs/releases.spec.ts`](../tests/specs/releases.spec.ts) cut one
through the UI against a local bare remote. A preview Release does not.

- **Core support**: `core.releases.createPreview()`. It tags a pre-release
  snapshot such as `1.1.0-preview.3` on `draft` and pushes `draft` and the tag,
  without promoting anything into `main`. See
  [`releases.md`](../node_modules/@elek-io/core/docs/releases.md) in the Core
  package.
- **Client today**: no UI and no `core:releases:createPreview` channel. A
  preview made elsewhere does show in the Releases list, marked Preview, so it
  is never read as the version a site builds from.
- **Where to start**: a second outcome in the Release dialog or a control of its
  own, plus the channel in [`index.d.ts`](../src/index.d.ts), the preload bridge
  and the main process channel map. What a preview is for in elek.io Desktop is
  undecided, so the product question comes before the code.

## Field types

Core's `fieldTypeSchema` defines the field types below, and every one of them
works end to end: `text`, `textarea`, `number`, `range`, `toggle`, `asset`,
`entry`, `date`, `datetime`, `time`, `email`, `url`, `telephone`, `ipv4`,
`select`, `slug`, `markdown` and `dynamic`.

One thing is the source of truth for "what is implemented": the registry in [`fields/index.ts`](../src/renderer/components/fields/index.ts), a mapped type over Core's `FieldType`. A field type Core adds fails to compile until it has a folder of its own, and the message names the types whose folder is missing.

### To implement a type

1. Add a folder under [`components/fields/`](../src/renderer/components/fields/) and a module that implements `FieldTypeModule` for the type, see [dynamic-form-field-generation.md](./renderer/dynamic-form-field-generation.md). The contract itself is the compile error: every member has to be answered, so a type cannot be half built by accident.
2. Register the module in `fields/index.ts`, without which nothing compiles.
3. Confirm Core's `fieldTypeSchema` includes it.
4. Every type Core defines can be built and changed in a Collection's settings, since the registry is a mapped type over Core's `FieldType` and a type without a folder fails to compile.

## Markdown: v1 simplifications

- **Definition `defaultValue` stays null**: Core allows a default mdast tree applied to every language of a new Entry, but a markdown field's settings offer no editor for it. Authoring one would couple a mounted editor to the blocks being allowed in the same pane, and the recursive tree is deeper than react-hook-form's path type walks, so it is left out of the keys those settings can bind.
- **Entry reference labels flatten to plain text**: Core's `entryReference` node carries phrasing children, the editor stores them as a single text child. Rich formatting inside a reference label (authored via the API) is flattened to plain text when such content is edited.
- **Deep validation errors show without detail**: min/max block counts and feature violations surface as a message under the field, but zod issues addressed at nested tree paths may only mark the field invalid without a per-node explanation.

See [`renderer/markdown-editor.md`](./renderer/markdown-editor.md) for the editor's architecture.

## A Collection's icon outside the set it is offered

- **Core support**: `supportedIconSchema` takes any icon name in Lucide's spelling, at most 64 characters, and Core holds no list of Lucide's own names.
- **Client today**: a Collection is picked from a set of 63 icons, and [`lib/collectionIcons.ts`](../src/renderer/lib/collectionIcons.ts) draws those plus `home` and `plus`, the two names Core used to allow. A name outside them, which only a developer writing through Core can set, stays the Collection's Value and is shown as the name itself, with the Collection mark drawn in its place.
- **Where to start**: `lucide-react/dynamic` resolves any name by itself and takes a fallback component. It turns every Lucide icon into a chunk of its own: measured on 2026-11-25, importing it took the renderer's assets from 128 chunks and 6.2 MB to 1962 chunks and 8.3 MB, source maps left out of both. It also draws the fallback for a frame before the icon's own chunk arrives. Worth it with a way to keep the set out of that path, or once the icons ship as one bundle rather than per-chunk.
- **Notes**: what somebody reads an icon as comes from the message catalog, so a name outside the set carries no word of its own and the picker shows the name instead. What the set holds and why is in [`renderer/theming-and-styling.md`](./renderer/theming-and-styling.md#a-collections-icon).

## Range field: fixed step

- **Core support**: pending. The range field has `min` and `max` but no `step`.
- **Client today**: the range control steps by one.
- **Where to start**: add `step` to Core's range field definition first, then expose it in the range field's own settings and pass it through.
