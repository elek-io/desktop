# Error Handling

This is the single reference for how elek.io Desktop handles errors end to end: where they come from, how a `CoreError` keeps its meaning across the IPC boundary, how errors surface in the UI, where and when things are logged, and how to handle a specific expected error in place. For what the errors themselves mean (the `CoreError` types and when Core raises them), read Core's own [error-handling doc](../node_modules/@elek-io/core/docs/error-handling.md).

> [!NOTE]
> Nothing here reports anywhere. Desktop sends no error data off the machine on its own, and there is no remote error tracker. An error is only ever written to Core's local log files, and it only reaches us if the user chooses to tell us.

## Where errors come from

Two kinds of error reach the renderer, and the difference drives everything below.

- **`CoreError`** is thrown by a Core operation and travels to the renderer through an IPC channel. It is the app's expected failure shape. Core raises a `CoreError` with a `type` (`NotFound`, `BadRequest`, `Unauthorized`, `Conflict`, `PreconditionFailed`, `UpgradeFailed`, `VersionSkew`, `RateLimited`, `Internal`) and a matching `statusCode`. The `type` is the stable, machine readable contract, like an HTTP status code. See Core's [error-handling doc](../node_modules/@elek-io/core/docs/error-handling.md) for the full table.
- **Renderer errors** are ordinary JavaScript or React errors: a route that fails to load, a render that throws, a bug. These are not `CoreError`s and carry no `type`.

Where one surfaces depends on what it was doing rather than on what it is: a read that failed stays in its pane, and everything else is fatal to the view. See [how errors surface in the UI](#how-errors-surface-in-the-ui).

## Preserving `CoreError.type` across IPC

The main and renderer processes are separate, so an error thrown by a handler does not travel to the renderer as itself. Electron reconstructs it on the renderer side, and that reconstruction **drops the `CoreError` subclass along with its `type` and `statusCode`, and carries no stack frames** (verified: the renderer-side rejection is a plain `Error` whose `message` is `Error invoking remote method '<channel>': <original message>` and whose `stack` has zero `at ...` frames). Without help the renderer sees only a message string, cannot tell a `Conflict` from a `PreconditionFailed`, and has no origin stack.

To keep all three, plus the structured `cause` Core attaches to some of them and what it refused for, the main and renderer sides cooperate through one small cross process module, [`src/shared/ipcError.ts`](/src/shared/ipcError.ts). It imports `CoreErrorType` type only, so it carries no runtime dependency on Core and bundles into both processes.

1. **Encode in main.** The single `ipcMain.handle` wrapper in [`src/main/index.ts`](/src/main/index.ts) (the one loop that registers every channel that reaches Core, `core:logger:mask` aside, which parses its own argument and raises no `CoreError`) try/catches the handler call. A thrown `CoreError` is re-thrown as `new Error(serializeCoreError(error.type, error.message, error.stack, error.cause, error.reason))`, which packs the `type`, the message, Core's own origin `stack`, the forwardable part of the `cause` and what Core refused for into the message behind a sentinel string. Anything that is not a `CoreError` propagates unchanged.
2. **Decode in the renderer.** `parseIpcError(error)` returns `{ type?, message, stack?, cause?, reason? }`. It finds the sentinel by substring, so it is robust to Electron prefixing the message, validates the decoded `type` against the known `CoreErrorType` values, and returns the clean message plus Core's stack, cause and reason. A non `CoreError` has no `type`, and keeps its own `stack`, which is the only one it has. A malformed payload degrades to the raw message with neither, because `error.stack` still holds the encoded form there and returning it would leak the sentinel.

Because the sentinel is located by substring and the type is validated, decoding never throws and always degrades to the raw message. This is why the renderer can safely call `parseIpcError` on any caught value, `CoreError` or not.

The `stack` is what fills the error screen's Details and the `meta` of the log written beside it. It matters because the reconstructed renderer error is frameless, so without forwarding, a `CoreError` that reaches the boundary would show and log no stack at all.

### What the `cause` carries, and what it does not

`serializeCoreError` forwards a `cause` only when it is an array or a plain object, meaning one whose prototype is `Object.prototype`. The cause exists for a screen to branch on, not to show, so everything else is dropped, and two shapes are worth naming:

- **An `Error`**, a `ZodError` included. JSON keeps none of an Error's own fields, so what would arrive is an empty object, and its message is already the `CoreError`'s message.
- **A primitive.** Core passes git's raw stderr and stdout as the cause of a push it refuses, and a remote URL there can carry a credential, so no primitive cause crosses.

Anything with a prototype of its own goes the same way, because it does not survive JSON as structured data either: a `Date` would arrive as a string, a `Map` or a `Set` as `{}`.

What is left is the causes below, all of them arrays Core raises with a `Conflict` or a `PreconditionFailed`. Two have a typed reader each, which validates what arrives rather than trusting the payload, and one has no reader at all:

- **The issue list Core attaches to a `Conflict` it raises for a field definition change it cannot carry out alone** (see Core's [schema-changes doc](../node_modules/@elek-io/core/docs/schema-changes.md)). Each element of an array cause that carries Core's `issue` key crosses as `forwardedIssueKeys` in `ipcError.ts` and nothing else: the Entry, its Collection, the field definition by id and by its new slug, the Component item the field belongs to where it has one, and the issue itself. An issue a corrected Value answers carries `forwardedNeededValueKeys` on top, which is the one language the issue is open in, so the dialog names a field once and says which languages the change needs a Value in. An issue of the one type that is accepted rather than answered with a Value, `content_loss`, carries `forwardedContentLossKeys` on top instead: `currentValue`, the Value the change would delete, with `reason`, `itemCount` and `language`. Read by `entryIssuesOf` in [`lib/schemaChange.ts`](/src/renderer/lib/schemaChange.ts).

  **Of an Entry, the Value a loss would delete is the only Value that crosses.** It does because the dialog that answers the refusal strikes it through, so the person sees what goes before they accept it, and because only Core knows which items of a narrowed allowlist those are. `transformedValues` stays in the main process on every issue, since it holds every Value of the Entry and a refused change in a large Collection would otherwise pack the content of each affected Entry into one message. So does the `currentValue` of the four issue types a corrected Value answers, which is written in the dialog rather than read from what is stored, and so do the colliding text and the other Entry's id of a `unique_collision`. `refused-change-cause.spec.ts` drives both halves of that.

- **What Core attaches to the `Conflict` it refuses a sync with**, which is one shape per kind of thing its scan of the integrated tree found, eight of them (see Core's [git-and-sync doc](../node_modules/@elek-io/core/docs/git-and-sync.md#synchronizing)). Those elements carry no `issue` key, so they cross as Core wrote them, which is ids, slugs and names of objects, plus two things that are not: the Value two Entries hold in a unique field, and the message the error reading a file Core cannot read was raised with, which can hold a Value a schema rejected. Read by the readers in [`lib/syncRefusals.ts`](/src/renderer/lib/syncRefusals.ts), one per shape, each strict about the keys Core documents, which is what tells the kinds apart: the `{ collectionId, entryIds }` of a Collection that holds one Entry is otherwise a unique Value's item with the rest of its keys left off. Of the two that are not ids the Value is kept, because the dialog shows it beside the Entries that hold it, and the message is dropped at the reader.
- **The file statuses Core attaches to the `PreconditionFailed` it refuses a sync with for uncommitted changes**, its `git status` of the Project, one element per file with the path it has inside the repository and what happened to it. Those are paths rather than ids, and they cross because they carry no element Core marks as an issue, which is the one thing the encoding narrows. Nothing reads them: the readers above are the only readers of an array cause from a sync, and each of them answers an empty list unless every element of the array parses against its own shape, so a file status answers no row and no path reaches a screen. Each path is relative to the repository too, so none of them names a folder of the computer, and no log record carries a cause at all.

**No cause reaches a log record.** `errorLogAttributes` ([`shared/logError.ts`](/src/shared/logError.ts)) reads the decoded `type`, `message` and `stack` and nothing else, which is what keeps a cause's own fields, such as an Entry's content or a git remote's URL, out of a log file. Nothing renders a cause raw either.

**A message is not safe by itself.** An error whose own message carries content somebody wrote logs through `errorLogAttributesWithoutMessage` from the same module, which leaves the message out and keeps the frames of the stack only, since a stack starts with the message it was thrown with. Milkdown's parser and serializer are such an error: each puts the whole node it could not match into what it throws, and for a markdown Value that node is the text itself, see [markdown-editor.md](./renderer/markdown-editor.md#when-a-stored-value-cannot-be-read).

An error Core raised without a cause encodes and decodes exactly as it did before the cause was carried: `JSON.stringify` omits the key, so the decoded result has no `cause` and the message is unchanged.

### What the `reason` carries

`reason` is what Core refused for, beside the `type` saying that it refused, as one value of the closed `CoreErrorReason` list Core exports. Every `PreconditionFailed` a `synchronize()` is refused with carries one (see Core's [git-and-sync doc](../node_modules/@elek-io/core/docs/git-and-sync.md#a-refused-sync-names-its-cause)), and so does a read-only Core, a provisioned copy, a git loader that failed and a refusal from elek.io Cloud wherever they are met.

- **It crosses as it is, which the cause cannot.** The value holds no git output, no address and no credential, where a refused git command's cause is the command's own stdout and stderr, in which a remote URL can carry a password.
- **It crosses as a `string`, not as Core's union.** `ipcError.ts` keeps no copy of the list, because the one place Desktop keeps it is the map that words each value, `SYNC_REFUSAL_CAUSES` in [`lib/sync.ts`](/src/renderer/lib/sync.ts). That map is a `Record` over Core's own list, so a cause a Core release adds is a compile error there until it has a sentence, and a value this build has no sentence for is read as a refusal that named none. `refusalMessage` ([`lib/coreErrorText.ts`](/src/renderer/lib/coreErrorText.ts)) is the one place that words a reason, and a caller that words only some of the causes passes a `Partial` map of its own beside its map per type, as the Release dialog does.
- **Nothing indexes a map with the value that arrived.** `refusalMessage` asks `Object.hasOwn` first, which is what keeps a value that happens to be an inherited key, such as `toString`, from answering with something of `Object.prototype`. Two readers branch on a cause without wording it and do the same: `syncRefusalSentence` in [`lib/sync.ts`](/src/renderer/lib/sync.ts), which asks whether the cause has a sentence at all before it reads the kind of refusal instead, and [`useSaveRefusals`](/src/renderer/hooks/useSaveRefusals.ts), which compares against the one cause it answers.
- **Every place that holds a value holds it against Core's list**, as a key of a `Record` over `CoreErrorReason` or with `satisfies CoreErrorReason`, so a Core release that renames a cause is a compile error rather than a branch that quietly stops matching.
- **Nothing shows it.** The value is a name for code to branch on, so what an editor reads is only the sentence it picks, never the value, the same way no screen shows a `CoreError` type.

A log record carries no reason either, for the same reason it carries no cause: `errorLogAttributes` reads the decoded `type`, `message` and `stack` and nothing else.

## How errors surface in the UI

### Unexpected errors: the root error boundary

By default, a mutation failure and a render error are meant to be fatal to the current view. `throwOnError: true` is set app wide, in the QueryClient's `defaultOptions.queries` ([`client.ts`](/src/renderer/queries/client.ts)) for queries and by `customMutationOptions` ([`util.ts`](/src/renderer/queries/util.ts)) for mutations. Only a read a screen answers itself says anything about it, by opting out with `throwOnError: false`. The error is re-thrown during render and caught by the root `ErrorComponent` in [`__root.tsx`](/src/renderer/routes/__root.tsx). It replaces the whole view with the error screen: one sentence, Report an issue as its one primary button, which opens the report dialog on top of it, then Reload and Back to Projects, and below them Details with the error itself. The route that matched no screen takes the same layout in `NotFoundComponent`, without Details, since nothing failed there. That one renders inside `RootComponent`, which draws the header and the ground, so it draws the panel alone like every other screen, and it names the address it tried by its hash, which is the address inside the app rather than the file the window is loaded from.

`ErrorComponent` runs the caught error through `parseIpcError`, so it logs the clean message and never the raw sentinel payload. Details is read from the same decoded error, see below.

### What Details shows, and why it is masked

Details ([`error-details.tsx`](/src/renderer/components/error-details.tsx)) is closed until somebody opens it, and holds the technical cause: Core's type in brackets after `CoreError`, its message, and the frames of the stack it was raised with. `errorDetailsOf` ([`lib/errorDetails.ts`](/src/renderer/lib/errorDetails.ts)) composes it from the decoded error and takes the frames rather than the whole stack, because a stack opens with the message the line above already carries. For a `CoreError` that stack is Core's origin stack and for anything else the error's own, so neither the block nor the log leaks the encoded form.

**What it shows is masked in the main process, through Core's own call.** Core's text can carry the address of a Git repository with its user and password in it, an email address, and the home folder, which often holds a person's name. `core.logger.mask()` runs the rules a log tail runs over its records: a credential in an address becomes `[redacted]`, an email address `[email]`, and the home folder `~` (see Core's usage docs). It masks a shape rather than a meaning, so what it has no shape for passes through it, a token standing on its own included, and Details carries what Core's rules cover and no more. Those rules read the home directory of the process they run in, so the call belongs where Core runs:

- One channel carries it, `core:logger:mask`, which takes a string and nothing else, parsed with zod in main against `maskableTextSchema` ([`shared/maskText.ts`](/src/shared/maskText.ts)). Anything else is refused and logged, like the three channels that drive the window.
- **Nothing unmasked is ever on screen or on the clipboard.** The screen asks for the masked text when it mounts and draws no block until it arrives. Details itself stands from the first render and opens onto nothing until then, so the column keeps its height and the centered screen does not move when the text arrives. A masking that fails leaves Details saying it has no details rather than showing Core's own text, and offers no Copy details, so there is nothing to copy either.
- **Copy details copies that same string**, so the two cannot drift apart. Its own name is an `aria-label`, since a text only a screen reader reads would stand inside the block and so in what is copied.

Details scrolls in a block of its own that takes keyboard focus, so the arrow keys scroll it and what it holds is reachable without a pointer. The block opens below Details out of the flow, and the screen keeps the room for its scrollbar either way, so neither the button somebody just pressed nor anything else moves when it opens.

**The box a start that failed shows carries none of this.** `dialog.showErrorBox` is native, so it has no Details to keep Core's text behind, and Core is one of the things whose failure brings it up, so the call that masks may not even exist. It says in the words of whoever opened the app that the app could not start and what to do next, and the error itself goes to the console and to Core's log file where Core got far enough to write one, see [`src/main/index.ts`](/src/main/index.ts).

This full view takeover is the right default for an unexpected failure but the wrong response to two other things: a read a pane could not make, which the pane answers itself, and an expected, recoverable guard, which is handled in place.

### A read that failed: the pane says so

A query failure is not fatal to the view. It belongs to the one pane that read it, so [`Pane`](/src/renderer/components/pane.tsx) puts a boundary of its own around what it holds: TanStack Router's `CatchBoundary` inside Query's `QueryErrorResetBoundary`. The pane keeps its place in the window and shows one sentence and Try again, while the header, the sidebar and every other pane carry on. Try again clears the query's error and then the boundary, so the read runs again, and navigating away clears it too, since the router's location is the boundary's reset key.

**Every pane names what it holds**, and the sentence reads with that name: `<Pane name="the changes of this Project">` says "Desktop can't read the changes of this Project." when that read fails. The prop is required, so a pane cannot ship saying only that it cannot read what belongs here, and a pane that holds whatever screen is open takes the broadest name of what can be open in it.

**It logs what it caught the way the root boundary does**, through `errorLogAttributes`, with the message `Uncaught pane error: ...`. That is the point of a boundary rather than an `isError` branch: a read that failed is in the log file with its type, message and stack, whichever pane it happened in. An `isError` branch or a blanket `throwOnError: false` would show the same sentence and write nothing.

**A pane's boundary takes a failed read and nothing else.** A React boundary catches everything thrown below it and cannot tell a failed read from a failed save, because both arrive as the same `CoreError`. So the query cache marks every read that failed, in [`client.ts`](/src/renderer/queries/client.ts), and `PaneReadFailed` re-throws anything without that mark, which carries it up to the root error screen. The mark is set there rather than in `useQueryNoError`, because `throwOnError: true` makes TanStack Query itself throw during render, before the hook looks at the result. It is kept in a `WeakSet` (see [`readFailure.ts`](/src/renderer/lib/readFailure.ts)), so nothing is added to what the error screen shows, what a log record carries or what crosses IPC.

**An address whose object is gone is not a read that failed.** A read Core answered with `NotFound` for the object the address names is the one exception to the rule above: the object no longer exists, so Try again cannot bring it back. [`NoLongerExists`](/src/renderer/components/no-longer-exists.tsx) is the `errorComponent` of the five routes that read the object their address names, which are `/projects/$projectId`, a Collection's, an Entry's, an Asset's and a Component's. It says that the object no longer exists and links to the list it stood in, which is where deleting it already lands, and the pane of the list beside it stays, even where the list is now empty. `isNotFoundRead` in [`readFailure.ts`](/src/renderer/lib/readFailure.ts) is what tells it apart, so a `NotFound` a write raised and every other failure are re-thrown and land where they land today. A Project is worded as no longer on this computer, because one with a Git repository is still in that repository, and it draws a screen of its own since it has no sidebar to stand beside. It writes no record of its own, as the screen for an address no route matches writes none. It is a React error boundary, so React's `onCaughtError` in `app.tsx` records that a boundary caught the read, which is what every boundary of the app leaves behind.

Two rules follow for a screen:

- **A screen does not catch a failed read.** No `isError` branch, no `throwOnError: false`. The pane the read happens in already answers it. The exceptions are the Project card and the list of Components below, which both answer a read that says something _about_ what the pane holds rather than what it holds, and the two dialogs of a refusal, which read the objects Core named and answer each failure in the row it belongs to: the sync dialog, see [the sync example](#example-a-sync-that-failed), and the dialog of a refused delete of an Entry, which lists the Entries that still point at it, see [the Entry example](#example-delete-an-entry-another-entry-points-at).
- **A read belongs inside the pane that shows it.** A boundary only catches what is thrown below it, so a read in a layout above two panes takes both of them, which is right when both depend on it and wrong when one does. Read in the component that shows the data.

### The reads a screen catches: a Project card's own

A Project's card answers its own failed reads itself, rather than leaving them to a boundary. What it reads is a state of the Project it has to show, whether the Git repository can be reached at all and which Release it is at, and the sidebar's card stands above every pane anyway. Every place that draws such a state reads it through [`useProjectState`](/src/renderer/hooks/useProjectState.ts), so none of them writes an `isError` branch of its own:

| Whose state        | Where                                                                                                                          | Shows                                                                                                                                      |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| The open Project's | The sidebar, in [`project-sidebar.tsx`](/src/renderer/components/project-sidebar.tsx)                                          | Every state line, plus when it last checked and a sync of its own that failed                                                              |
| One per Project    | Each cell of the Projects page, in [`project-card.tsx`](/src/renderer/components/project-card.tsx)                             | The same state lines, without the check's own line and without a failed sync, which only the open Project has                              |
| The open Project's | The Remove confirm of its Settings, in [`settings/general.tsx`](/src/renderer/routes/projects/$projectId/settings/general.tsx) | What removing cannot bring back: how many changes are not synced, or, where the check failed or has not answered, that changes may be lost |
| The open Project's | The change rows of its Dashboard, in [`dashboard.tsx`](/src/renderer/routes/projects/$projectId/dashboard.tsx)                 | Whether each change has reached the Git repository, and neither state where the check failed or has not answered, see `changeSyncState`    |
| The open Project's | The History, in [`history-sidebar.tsx`](/src/renderer/components/history-sidebar.tsx) and the head of the chosen change        | The rows grouped into Not synced and Synced, and one ungrouped list with plain markers where the check failed or has not answered          |

Each card runs its own two reads, which is what lets a slow or failing one hold up nothing but its own lines: the Projects page is on screen with every card on it while each one's state line is still a placeholder. It matters most on that page, which draws one card per Project, so a read left to the boundary would empty the page of every Project because one of them could not be read.

- `projects.getChanges` ([`projectOptions.ts`](/src/renderer/queries/options/projectOptions.ts)) is the only query that carries `throwOnError: false` in its own options, and it retries nothing. So a repository that cannot be reached, or one that refused access, becomes a state line in the card at once instead of three retries of waiting and then the root error screen, which is what used to leave the counts blank with no word about it.
- `releases.list` is read by the Releases screen and the sidebar's navigation too, and neither catches a failure: the navigation reads above every pane, so a refused read on a screen of a Project reaches the root error screen, see [Routing](./renderer/routing.md). That is why the card opts out for its own read rather than in the query's options. It keeps the retries, so its line arrives once the read has given up.
- The card reads both with a plain `useQuery`, not `useQueryNoError`, which throws on `isError` by design.
- **It logs what it caught the way a pane's boundary does**, through `errorLogAttributes`, with the message `Project card check error: ...` or `Project card Releases error: ...`, from an effect so a re-render does not write the same record again. So a repository that stopped answering is in the log file with its type, message and stack either way.
- Which line the check shows comes from `checkRefusal` in [`lib/sync.ts`](/src/renderer/lib/sync.ts): `Unauthorized` is a repository that answered and refused, which gets its own line, and everything else is one that could not be reached. Sync and Check now are the retry, so nothing else has to offer one. A failed Releases read says so where the last Release stands.

- **The History lists its changes whatever the check says.** They are on this computer either way, so a check that failed drops the groups rather than the screen: `tellsWhatIsSynced` in [`lib/changeSyncState.ts`](/src/renderer/lib/changeSyncState.ts) answers whether there is anything to group by, and `changeSyncState` answers what each row claims then, which is nothing. The list and the head of the chosen change read the one check through `useProjectState`, so the count in the card and the rows cannot disagree, and neither of them reaches the error screen for it.
- **The Remove confirm never says there is nothing to lose when it cannot tell.** A Project whose Git repository cannot be reached is exactly the one whose changes have not left this computer, so a failed check reads as "Changes that aren't synced may be lost", never as a count of zero. The count itself is the check's `ahead`.
- **One failure is one record.** Every read a screen answers itself writes its failure through [`useLoggedReadFailures`](/src/renderer/hooks/useLoggedReadFailures.ts), which takes the errors and the name the record carries. It keeps the errors it has written in a `WeakSet`, so neither a re-render nor a second screen reading the same error writes it again. A read that runs again and fails again is its own failure and its own record, which is what a second reader of a stale query brings about.

Every reader of the check is in the table above. A screen that needs it later shows its failure as a state the same way, through `useProjectState`, rather than catching a read of its own.

### The other read a screen catches: how many Entries use a Component

The list of Components says in each row how many Entries use that Component, which [`useComponentUsage`](/src/renderer/hooks/useComponentUsage.ts) counts off the Entries of every Collection that embeds one. Those reads of Entries are the hook's own, and it answers their failure itself, for the same reason the card does: the Components were read, the list is the only way into one, and a boundary cannot tell the two reads apart. So the row reads "Can't read how many Entries use it, 2 fields", in the warning color, and the list stays a list.

- It says it of the count alone. How many fields a Component has is read off the Component itself, so the row still says that, and no row claims "Not used yet" when nothing was counted.
- One failed read makes every count unknown, since a Component can hold a section in any Collection that embeds it.
- The opt-out is for this read alone, spread onto `entries.list` in the hook rather than written into the query's own options, because the Collection's own screens read the same query and leave a failure to their pane.
- **It logs what it caught the way a pane's boundary does**, with the message `Component usage error: ...`, through the same `useLoggedReadFailures` as above, from an effect and once per error object.
- The Components and the Collections it reads besides are not caught: without them there is no list and no row to say anything in, and the sidebar reads the Collections above every pane anyway, so a refused read of those reaches the root error screen.
- The retry is opening the screen again, which refetches a query that settled as an error.

### Expected errors: handled in place

Some `CoreError`s are raised by normal user actions and are recoverable. A `409`/`412` guard on a delete or a sync is not a crash, it is information the user can act on. For those, a mutation opts out of the boundary **for that specific `type` only** and drives the UI itself, while every other failure still propagates to the boundary. See the guide below.

**The default, in one line: catch only the `CoreError` types you have a specific handling for, and let everything else propagate.** A blanket `throwOnError: false` is a mistake. It routes every failure into the in-place `catch`, so an unexpected `Internal` gets shown through a dialog built for one specific reason, and because the in-place pattern also silences the wrapper toast and log, that unexpected error never reaches Core's log at all. Discriminate by `type` so the reason you know about gets its dialog and everything you do not know about stays loud and logged. This applies to any handler that catches some errors but not all, not just deletes and syncs.

## Handling expected errors in place

Use the [`useAppMutation`](/src/renderer/hooks/useAppMutation.ts) hook when a specific Core guard should stay on the page instead of hitting the boundary. It is the single home for this pattern, so the "expected" set is defined once and the boundary opt-out can never drift from the in-place dispatch.

1. **Declare the handled `type`s with their in-place handlers.** Give `useAppMutation(options, { handled })` a `handled` map from each `CoreError` `type` to the callback that drives its UI. From that map the hook sets `throwOnError` to a predicate returning `false` only for the handled `type`s (so just those reach the caller's `catch` and every other failure still hits the boundary) plus an `onError` that suppresses the wrapper's toast and log **for the handled `type`s only** and delegates to the wrapped options' `onError` for everything else. Suppression is per type, not per mutation: an unexpected failure on an in-place mutation keeps its `elek.method`/`elek.object.type` log with the error on it, exactly like on a plain `useMutation`. Never a blanket `throwOnError: false`.

   ```tsx
   const { mutateAsync, handleError } = useAppMutation(
     queryOptions.assets.delete,
     {
       handled: {
         Conflict: (error) => {
           setDeleteError(error);
           setIsDeleteErrorDialogOpen(true);
         },
       },
     }
   );
   ```

   A form's submit reads the same map and marks its fields instead of opening a
   dialog, see
   [a Value, a reference or an Asset type an Entry cannot be saved with](#example-a-value-a-reference-or-an-asset-type-an-entry-cannot-be-saved-with).

2. **Await inside try/catch, and dispatch in the catch.** `await mutateAsync(...)` still rejects on failure regardless of `throwOnError`, so the `catch` runs. Call `handleError(error)` there: it reads the `type` and runs the matching `handled` callback, or does nothing for an unhandled type (which `throwOnError` has already routed to the boundary, so touching state for it would fight it). Keep the success path (e.g. `router.navigate`) inside the `try`, so a handled failure skips it.

   ```tsx
   try {
     await mutateAsync(props);
     await router.navigate({ ... });
   } catch (error) {
     handleError(error);
   }
   ```

3. **Map the type to copy.** Use `describeCoreError(type, overrides?, fallback?)` from [`lib/coreErrorText.ts`](/src/renderer/lib/coreErrorText.ts). A matching per type `override` wins, then the consumer's `fallback` (its own generic sentence), then an app wide generic per type, then a default for an unknown type. Read the `type` with `parseIpcError(error)` on the held error state. Every sentence comes from the message catalog: the maps hold `msg` descriptors rather than strings, so a map at module scope is not read before a catalog is active, and `describeCoreError` renders one with `i18n._` at the moment it is shown. It is the single seam that maps a `type` to copy, see [internationalization.md](./renderer/internationalization.md). A caller that has to know which message answered, rather than only its words, takes `coreErrorMessage` from the same module, which is the same precedence without the rendering, and renders it where it is shown. A caller that words the cause Core named as well takes `refusalMessage`, which puts a map per cause in front of that precedence and answers as a descriptor too, see [What the `reason` carries](#what-the-reason-carries). The sync dialog and the Release dialog read through it, see the examples below.

Because the predicate and the dispatch both read the same `handled` map, they cannot fall out of sync, which is the whole point of the helper: the "expected" set lives in one place.

Keep dialog titles and button labels stable, since the E2E specs assert them. Only the description changes with the `type`. Assert the copy you wrote in specs, never Core's raw message, which belongs to Core's own tests.

**A mutation says its own two sentences.** `customMutationOptions` takes a required `toasts` with a `success` and an `error` function, each reading the catalog when the toast shows, so a mutation without them does not compile. A `success` of `null` is the one way out, for a change the person watches happen and for one a caller runs several times over and says once itself: `user.setPreference` writes the app's language and the Local API's switch, and both answer by happening, so a toast would name something nobody did, and `assets.create` is run once per picked file by the rows that add Assets, which say once how many were added. A failure always has words. Nothing builds a toast from the call any more: a success names what happened to what, where the answer carries its title, and a failure names what did not happen, with no call name, error type, id or git output. The log records beside them are unchanged, and still carry the method and the object type.

`success` is handed the mutation's `context` beside its answer and its variables, so a title stored per language, such as a Collection's or a Component's name, is read in the language the screen reads it in, see [internationalization.md](./renderer/internationalization.md#translating-content-translatecontent). It runs before the mutation's own `onSuccess`, which is what lets a delete name what went: its answer is empty, so the object is read out of the cache as that handler found it. An Entry carries no name, so its toast names the kind of object.

A `type` handled this way is intentionally invisible to the standard logging (see [Logging](#logging-where-what-and-when)): only the in place UI reacts. The `type`s you did not handle are unaffected, they still propagate to the boundary and are logged and toasted as usual, because the suppression is keyed on the same `handled` map. If you also want a handled `type` recorded, log it explicitly in the `catch`.

Every mutation below is built with `useAppMutation`, so the "predicate returns false only for X" behavior described in each is what the helper derives from that site's `handled` map. One read does the same thing in the query layer, where there is no mutation to hold the map, see the Release example.

### Example: a sync that failed

The Project card in [`project-sidebar.tsx`](/src/renderer/components/project-sidebar.tsx) catches a failed `synchronize`. The mutation `handles` the four types in `SYNC_REFUSAL_TYPES` ([`lib/sync.ts`](/src/renderer/lib/sync.ts)), so `useAppMutation`'s predicate returns false only for those four, and every other type still reaches the root error screen. The `onClick` catches the rejection and calls `handleError(error)`, which stores it with `setSyncError(error)` and then answers it in one of two places.

**Where the answer goes depends on where focus is**, which is ci's rule for a failure somebody is waiting for:

- While `document.activeElement` is still the Sync button, the [sync dialog](/src/renderer/components/sync-dialog.tsx) opens. It carries `role="alertdialog"`, takes focus and gives it back to Sync when it closes.
- Once focus has moved on, a toast with Retry answers instead, because a dialog would take the keyboard from whatever the editor moved to.
- Either way the card keeps one "Sync failed" line until a sync succeeds, with Show why, which opens the dialog. A toast disappears and cannot hold a lasting state.

Sync stays focusable while it waits (`focusableWhenDisabled`, so `aria-disabled` rather than `disabled`), which is also what keeps focus on it long enough for the refusal to land there.

**The dialog's sentence is the one thing that stopped this sync**, picked by `syncRefusalSentence` in [`lib/sync.ts`](/src/renderer/lib/sync.ts), so it says what happened and what to do about it rather than every cause its type could stand for:

- **A cause Core named** is worded by `SYNC_REFUSAL_CAUSES`, which holds a sentence per value of Core's list, from Core's own [table of causes](../node_modules/@elek-io/core/docs/git-and-sync.md#a-refused-sync-names-its-cause), and which `refusalMessage` reads before anything else. Every `PreconditionFailed` a `synchronize()` is refused with names one, which is why that type has no sentence of its own worth writing: a sentence for the type would be the list of causes again.
- **A kind of refusal Core's scan of the integrated tree found** is worded by `SYNC_CONFLICTS`, which holds a sentence per kind [`lib/syncRefusals.ts`](/src/renderer/lib/syncRefusals.ts) reads. A `Conflict` is what Core refuses that scan with, and it names the kind only by the shape it puts on the cause, so the type has no sentence of its own either. A slug two Collections or two Components share and a name two websites share are one check of Core's and two sentences here, because the first is the editor's own to fix and the second is not.
- **A refusal that named neither**, and one whose cause or kind this build has no sentence for, is left with the one thing that is true whatever stopped it, that nothing was synced and the changes stay on this computer, and with the one next step left, to sync again and ask whoever set the Project up if it keeps failing. ci asks every message for what stopped the action and what the person does next, so the sentence that can name no cause still carries a next step. The dialog leads with it then, and leaves the line it would close with out, so what it says about the changes stands once either way.
- **The other two types carry neither** and keep a sentence of their own, by `SYNC_REFUSALS` read through `refusalMessage`, each naming only what Core raises that type for while synchronizing, read off Core's [git-and-sync doc](../node_modules/@elek-io/core/docs/git-and-sync.md#synchronizing): `Unauthorized` is a repository that refused the credentials, and `Internal` is a git command that failed at all, most often a repository nothing can reach.

Handling `Internal` in place is the exception to make on purpose, the same one the Release dialog makes: every failure of this one call has the same, true, actionable answer, and it is what keeps Core's raw message off the screen, since a Git repository's address can carry a credential.

**Below the sentence stands every object Core named**, in one of three lists, by what the editor does with the kind of refusal:

- **The Entries to open**, which is a reference whose target is gone, several Entries in a Collection that holds one, and one Value two Entries hold in a unique field. Each row links the Entry by the title `entryTitle` gives it. A reference's row names the field by its own label, from wherever the field is defined: the Collection for a field of its own, and the Component for a field inside a Component item, which Core names with the chain of hops down to it. A field no longer defined at all, which is what a field removed between the write and the sync leaves, keeps the slug a site reads its Value under, since there is no label left to read. A unique field's row carries the Value the Entries share, which is the one fact the editor changes.
- **The Collections and Components whose settings to open**, which is a slug two of them share, a field naming a Component that is gone, and Components holding each other in a ring. Each row links those settings and names the object as every list of them does, a Collection by its plural and a Component by its one name. A slug two of them share stands beside them, and a field by its own label.
- **The rows there is nothing to open for**, which is a file Core cannot read and anything about a website. A file Core cannot read is named by its kind, once per kind and with how many files of it there are: the message Core sent with it can hold a Value a schema rejected, and an object nothing can read has no name to show, while the count is what whoever repairs them acts on, one file at a time. The Project's own settings say no count, since a Project has one such file, and a Contract counts its files rather than its websites, because a Contract's folder holds one copy per version. A website is named by the name it was given, such as autohaus-ebersfelde.de, which ci's `docs/naming.md` asks for, read through `core:destinations:list`. Neither is a link, since Desktop has no screen for either, and each of those three sentences says to ask whoever set up the Project.

Where two rows of a list carry one name, the moment each object was added stands beside it, which is what two Collections added under one slug on two computers leave: a slug is taken from the name, so the two names are the same as well. That moment carries its seconds, which nothing else in the app shows a moment to, because two computers that added the same Collection in one minute would otherwise leave two rows reading exactly alike.

Every object a row names is read by the id Core named rather than taken out of a list the screen behind the dialog already read. A refused sync has already integrated what it pulled, because Core's scan runs after the rebase, so an object that arrived with it is in the Project while every list in the cache is still the one from before. Those objects all parse, since Core checks the files it cannot read first and stops there. Two lookups keep a list all the same: the Component a reference's field is defined in, because a reference can sit in a Component the Project no longer holds, which leaves the row the field's own slug, where a read by that Component's id would fail instead, and the Project's websites, which the one new channel answers as a list and which is read fresh every time the dialog opens (`staleTime` and `gcTime` of 0 in [`destinationOptions.ts`](/src/renderer/queries/options/destinationOptions.ts)), since the app caches every other read forever and only a sync that went through invalidates the Project.

**These reads are the dialog's own, so a read that failed is answered in its row.** A refusal names what Core found before the push, and by the time the editor reopens it with Show why they may have done what the sentence asked, which is what a row of an Entry or a Collection the Project no longer holds is left with. Each of those reads is opted out of the boundary for that read alone, rather than in the query's own options, since every screen that reads the same query leaves a failure to its pane, and none of them retries, because an object the Project no longer holds does not become readable. So the row says that an Entry, a Collection, a Component or a website cannot be read while every row beside it still names what it can, and the dialog writes the failure to the log file the way a pane's boundary does. One object a refusal names would otherwise take the whole Project screen to the error screen, leaving the editor none of the objects that can be read.

**A Project an older elek.io Desktop made does not open in this build at all.** Core opens a Project while the major and the minor of the version in its `project.json` match its own, and refuses every call with `VersionSkew` until `upgrade()` has run, see Core's [which Core opens a Project](../node_modules/@elek-io/core/docs/schema-changes.md#which-core-opens-a-project). That upgrade reads every file with the installed schemas, and every one of Core's migration chains is empty, so each file an older Core wrote in another shape stops it. Three shapes changed:

- Core 0.30.0 made the key for a Collection that holds one Entry part of a `collection.json`, and Core 0.32.0 renamed that key to `holdsOneEntry`.
- Core 0.32.0 made the `defaultValue` of a `text`, a `textarea` and a `markdown` field definition a record per language, so a stored single default is refused wherever a field definition sits: in a `collection.json`, in a `component.json`, and in each copy of a Contract under `contracts/<id>/<version>.json`.
- Core 0.30.0 gave a Project a `contracts/` and a `destinations/` folder, see Core's [storage layout](../node_modules/@elek-io/core/docs/storage-layout.md#a-project-on-disk), where a missing folder makes the list of that kind answer `NotFound`.

So in a Project an older elek.io Desktop wrote, set `"holdsOneEntry": false` in each `collections/<id>/collection.json`, write each of those defaults per language, such as `{"en": "Contact", "de": "Kontakt"}` where it was `"Kontakt"`, or `null` for no default, add an empty `contracts/` and `destinations/` folder beside them, each with a `.gitkeep` so git tracks it, and commit. Those edits only put the files in the shape the upgrade reads. The Project opens once `core.projects.upgrade()` has run as well, which writes `project.json` with this Core's own version, and this build reaches that call through no channel of its own yet. The changeset of this change says the same, because it is what somebody upgrading has to do.

`synchronize()` pushes nothing until every step before it went through (see Core's [git-and-sync doc](../node_modules/@elek-io/core/docs/git-and-sync.md#synchronizing)), so the dialog says once that nothing was synced and the changes stay on this computer. It does not unwind what it already did locally: a `Conflict` comes after the rebase, and the integrated commits stay local on purpose, which is what lets the editor repair what the dialog names and sync again.

### Example: a download Core refuses

Download from another Git host, the dialog in [`routes/projects/index.tsx`](/src/renderer/routes/projects/index.tsx), is Core's clone. It `handles` only `PreconditionFailed`, which Core raises for a repository without a `draft` branch (see Core's [git-and-sync doc](../node_modules/@elek-io/core/docs/git-and-sync.md#cloning-an-existing-project)). Such a repository holds no Project, or one made before Core 0.25 renamed the branches, so the dialog stays open with the address and one line above its button: "This repository holds no Project, or one made with an older version of elek.io Desktop. Ask whoever set it up." It names no version, because the version an editor would have to compare it against is the one that wrote the repository, which Desktop cannot read without cloning it. Any other failure, a `Conflict` for a Project already on this computer included, still reaches the boundary.

A missing `draft` branch is not the only cause of the type. Core classifies a git command whose dynamic loader failed as `PreconditionFailed` as well, centrally for every command it runs, so a clone of a perfectly good repository shows that same line on a machine whose git cannot load a shared library it needs. Core's [table of git errors](../node_modules/@elek-io/core/docs/git-and-sync.md#errors-during-git-operations) lists both causes under the type. There the line is wrong about the repository, and the dialog does not tell the two apart yet, so `handled` discriminates on `type` alone here.

What it would take is in reach now: the loader case names `git_library_missing` in the error's `reason` and that value crosses the boundary (see [What the `reason` carries](#what-the-reason-carries)), while a remote without a `draft` branch names none, because Core's list holds no value for a clone's own refusals. So this dialog reads one cause and nothing else, where the sync dialog has a sentence per cause, and splitting its line is work of its own.

### Example: a new Project its Git repository will not take

Core's create takes no remote, so Create Project ([`routes/projects/create.tsx`](/src/renderer/routes/projects/create.tsx)) puts a Project on another Git host in three calls: the create, then `setRemoteOriginUrl`, then the first `synchronize`. The Project exists on this computer after the first one, so a failure of either call that follows it is not something to send to the error screen: the editor would be left thinking nothing happened, in front of a form that would make a second Project.

Both of those mutations therefore `handle` the four types a sync can be refused with, which [`lib/sync.ts`](/src/renderer/lib/sync.ts) lists, `Internal` among them. Handling `Internal` is the exception made on purpose here, the same one the Release dialog makes: every failure of these two calls has the same true answer, and it keeps Core's own message off the screen, since a Git repository's address can carry a credential. A type outside those four still reaches the boundary.

The answer is a dialog, which is where ci puts a failure somebody is waiting for. It says the Project is on this computer with everything that was entered, names the cause in the words of the page rather than Core's, says where the address can be set again, and opens the Project. The page takes that way out itself, so the guard for unsaved changes does not ask on it.

**The two reads the calls after the create invalidate are primed first.** The create writes the new Project into `projects.read` and `projects.list` rather than reading either, so while the create page is open neither key carries a query function of its own. `setRemoteOriginUrl` and `synchronize` invalidate both with `refetchType: 'all'`, and a query with no function cannot be refetched: the refetch fails, retries with backoff and reaches the root error screen with the Project already made. So the page reads both once before it goes on, which is what gives each key its own query. Each has to be a real read, because the app caches every read forever and a query that already holds data would be handed back without ever being given its function.

### Example: force delete a Project

[`settings/general.tsx`](/src/renderer/routes/projects/$projectId/settings/general.tsx) removes a Project from this computer, and deletes one that has no Git repository to come back from. Core blocks an unforced delete of a Project nothing else holds a copy of (`PreconditionFailed`) or one with unpushed commits (`Conflict`), and that block is a warning rather than a failure: it says the work has not left this computer.

So the warning is given before the call rather than caught after it. The confirm dialog names what goes and, in the warning color, what cannot be brought back, read from the Project's own state (see [the reads a screen catches](#the-reads-a-screen-catches-a-project-cards-own)), and its red button then deletes with `{ force: true }`. Nothing handles a `type`: the one guard Core raises is what the dialog has already said, so any failure that still arrives is unexpected and `throwOnError` routes it to the boundary. The `catch` only closes the dialog, so it is not left in front of the error screen.

### Example: delete an Asset still in use

[`components/asset-pane.tsx`](/src/renderer/components/asset-pane.tsx) catches Core's asset delete guard. Deleting an Asset that an Entry still references is blocked with a `Conflict` that lists the referring Entries (see Core's [asset-management doc](../node_modules/@elek-io/core/docs/asset-management.md)). Delete stands in the pane's More menu, as ci rules for deleting, and its confirm names the Asset and what goes. That confirm is the step before the call, not the error surface: its red button fires the delete, and on rejection the `catch` calls `handleError`, which for a `Conflict` opens a separate controlled "Could not delete this Asset" dialog. The confirm closes either way, so the in-use dialog is never left behind it, which keeps the failure on the Assets screen. A non-`Conflict` failure propagates to the boundary instead. The description uses `describeCoreError` with a `Conflict` override that tells the user to remove or repoint the references first. Nothing is deleted, so the Asset keeps its card and its pane.

A delete that went through is the one way out of the pane the screen takes on purpose: it navigates back to the grid with `ignoreBlocker`, so the question before unsaved changes are lost does not ask about a form whose Asset is gone, and the grid then takes the focus back to the card that stands where the deleted one stood.

### Example: delete an Entry another Entry points at

[`$entryId/update.tsx`](/src/renderer/routes/projects/$projectId/collections/$collectionId/$entryId/update.tsx) catches Core's Entry delete guard, which is the same guard the Asset's delete above meets: Core scans every surviving Entry of the Project and refuses with a `Conflict` whose cause is one record per referring Entry, its first match (see Core's [references doc](../node_modules/@elek-io/core/docs/references.md#the-conflict-contract-for-consumers)). Desktop reads nothing before it calls, so the guard stays Core's, and only `Conflict` is handled: a delete Core refused because the Project sits off its `draft` branch reaches the boundary with every other type.

**What the refusal names stands in the dialog.** [`lib/deleteRefusals.ts`](/src/renderer/lib/deleteRefusals.ts) parses the cause against Core's own `ReferencingEntry`, strictly, so another shape answers an empty list and the dialog is left with its sentence alone. Each record becomes a row of [`ReferencingEntryList`](/src/renderer/components/referencing-entry-list.tsx), the same list the sync dialog draws for a reference whose target is gone, so one Entry reads the same way in both: by the title `entryTitle` gives it, as a link that opens it. The rows name no field, because Core names one record per Entry with the field it was found in first, so an Entry that points at the target from two fields would be named by one of them and the editor would be refused again over the same Entry. Those reads are the dialog's own, for the reason the sync dialog's are, so a row whose Entry the Project no longer holds says that an Entry cannot be read while every row beside it still names what it can, and writes its failure to the log file as `Delete dialog read error`, through the same `useLoggedReadFailures` every read a screen answers itself writes through.

**The two dialogs of every delete are one component**, [`DeleteDialog`](/src/renderer/components/delete-dialog.tsx): the confirm that asks first and the refusal that takes its place. An Entry, an Asset, a Collection and a Component each pass their own question, the one sentence on what goes and who it reaches, the words of the red button and the refusal they word with `describeCoreError`, and the Entry passes the list besides. What is refused stays with the caller, since the sentence belongs to the type Core refused with. The Project's own Remove is not one of these: it stands at the end of its Settings and says what cannot be brought back.

**Following a row's link takes the refusal off screen.** The router draws the next Entry with this same screen rather than a new one, so the dialog would otherwise stand over the Entry the editor went to take the link out of. The refusal holds which Entry it is about and is open only while that Entry is the open one. A render that finds another Entry open drops it, rather than holding it hidden, so opening the refused Entry again draws no dialog nobody pressed. What a dialog still draws on its way out comes from the refusal that is held rather than the one that is open, which is what keeps it from emptying itself while it closes.

A delete that went through is the one way out of the screen the Entry takes on purpose: it navigates to its Collection with `ignoreBlocker`, so the question before unsaved changes are lost does not ask about an Entry that is gone, and the list of Entries then takes the focus back to the row that stands where the deleted one stood, see [keeping focus after a row is removed](./renderer/forms.md#keeping-focus-after-a-row-is-removed).

### Example: a Value, a reference or an Asset type an Entry cannot be saved with

The Entry create and update forms ([`collections/$collectionId/create.tsx`](/src/renderer/routes/projects/$projectId/collections/$collectionId/create.tsx) and [`$entryId/update.tsx`](/src/renderer/routes/projects/$projectId/collections/$collectionId/$entryId/update.tsx)) are the two form-submit sites that handle in place, not deletes or syncs. Both read one map, [`useEntryRefusals`](/src/renderer/hooks/useEntryRefusals.ts), so the same refusal reads the same way whichever of them somebody is in, and each refusal that names a field this form holds is marked below that field with `setError`, which is where ci's Messages table puts a field that is wrong. Neither form opens a dialog for such a refusal.

Three refusals land that way, two `CoreError` types between them:

- **A Value another Entry already holds.** Core rejects an Entry whose Value collides with another Entry's on a unique field with a `Conflict` whose cause lists each collision with its field slug and its language (see Core's [fields doc](../node_modules/@elek-io/core/docs/fields.md#uniqueness)). The message says another Entry already uses this Value.
- **A reference that points at nothing.** An Asset or an Entry that was deleted between being chosen and the save leaves Core refusing the write with a `BadRequest` whose cause carries one issue per reference, with the field, the language, and the sections it sits inside (see Core's [fields doc](../node_modules/@elek-io/core/docs/fields.md)).
- **An Asset of a type the field does not take.** The same `BadRequest`, with an issue of its own kind. Core cannot put the restriction in a schema, because a reference carries only an id, so a field narrowed to one type after an Entry was written refuses that Entry on its next save.

Each shape of cause has one typed reader in [`lib/entryRefusals.ts`](/src/renderer/lib/entryRefusals.ts), which parses it with zod and keeps only what a screen needs, the way [`entryIssuesOf`](/src/renderer/lib/schemaChange.ts) does for a refused field definition change. One helper there turns Core's location into the path of that field on the form: it walks the form's own Values to find the place of each section Core names, since Core names a section by its id while the form binds it by its place, so a section that was moved still gets its own message. It answers nothing where the form holds no such place, which is a field the Collection no longer has, a section somebody removed while the save was in flight, or a language the form holds no slot for.

**A refusal that names no field this form holds is thrown on.** The two types above also stand for refusals that name nothing a form holds, a `Conflict` on another object among them, and the reader answers with an empty list for each of those. The handler then re-throws, which leaves `handleSubmit` rejecting, so `AppForm` re-throws it during render and the root error boundary takes it with its log record (see [forms.md](./renderer/forms.md#when-an-error-has-no-field-to-land-on)). Three specs guard the legs of that: the Value another Entry holds lands on its field, an Asset of the wrong type lands on the field inside its section, and an injected `Conflict` with no cause reaches the error screen.

### Example: a save Core refuses because the Project is on another version of its content

Core refuses every content create, update and delete, and `projects.update()`, while the Project's working tree sits off `draft`, with a `PreconditionFailed` whose cause is `not_on_draft` and without writing anything (see its [git-and-sync doc](../node_modules/@elek-io/core/docs/git-and-sync.md#the-branch-model)). It is the one refusal every save of the app can meet, and nothing in it is about a field: no Value is wrong, and nothing the editor types changes the answer.

So one hook answers it for every save. [`useSaveRefusals`](/src/renderer/hooks/useSaveRefusals.ts) is a `handled` map with that one type in it, and each save spreads it into its own, which is what makes an Entry, a Collection's and a Component's settings, an Asset and a Project's settings say it in the same words. The sentence goes on the form's root with `setError`, and `FormActions` draws it as one line above the Save it was pressed on, which stays on screen while the form below it scrolls, see [forms.md](./renderer/forms.md#when-an-error-has-no-field-to-land-on). What was typed stays in the form, because every one of those handlers runs in the submit's `catch` and the `reset()` that follows a save is inside the `try`.

**A `PreconditionFailed` Core refused for anything else is thrown on.** A read-only Core and a provisioned copy carry the same type with a cause of their own, and neither is something to act on in a form, so the handler re-throws and the root error boundary takes it with the log record it writes. The saves that were still on a plain `useMutation` moved onto `useAppMutation` for this, so none of them opts a whole mutation out: adding an Asset in `add-asset-button.tsx` and in `asset-pane.tsx`, changing one in `asset-pane.tsx`, and a Project's settings in `settings/general.tsx`. `tests/specs/form-errors.spec.ts` drives the legs of it: the sentence on each of the saves above and on every save that creates something, the line standing beside the Save of a form taller than its pane, the line going on the next submit, and another cause reaching the error screen.

### Example: a field change Core cannot carry out

A Collection's settings ([`collections/$collectionId/update.tsx`](/src/renderer/routes/projects/$projectId/collections/$collectionId/update.tsx)) and a Component's ([`components/$componentId.tsx`](/src/renderer/routes/projects/$projectId/components/$componentId.tsx)) are where `type` alone is not enough. Core raises `Conflict` on both for two unrelated reasons: a slug another object already uses, and a field definition change it cannot carry into the Entries that already exist. The cause tells them apart, and nothing else does.

- With no issues in the cause the slug is taken, so the message lands on the slug's own field with `setError`, which is where ci's Desktop rules put a field that is wrong. Core checks a Collection's plural slug alone, so that is the field it is said below.
- With issues the [`RefusedChangeDialog`](/src/renderer/components/refused-change-dialog.tsx) opens, which is the one dialog ci draws for such a refusal: what the save would delete, by Entry title and field with the Value struck through, and each Entry that needs a Value. Its red button names the loss, Cancel changes nothing, and nothing is written until it is pressed, which is Core's own guarantee: it collects every issue before it writes anything.

**The refusal is answered where the save is**, rather than in the `handled` map, because applying it is the very same change sent again, with what Core takes back: `acceptedContentLoss`, the id of every field definition whose content may go, and the `resolutions` written in the dialog. So the props stay with the refusal in the route's own state, and the `Conflict` handler keeps the slug's half alone. `Conflict` stays in the map, which is what keeps the wrapper's toast and the boundary off this path.

A refusal that names other issues opens its own rows, since a resolution can raise a new collision of its own, and each Value the dialog sends is checked against the schema Core generates for its field before it goes, so a `BadRequest` for a Value a field does not allow is a bug rather than something an editor meets. A Component's resolution is also keyed by the item it belongs to, and that item or its whole Entry can be gone by the time the dialog is answered, which is the `BadRequest` of a resolution an editor does meet.

**A Component's Values go back keyed by the item each one belongs to.** A `components.update` resolution carries the Component item's id between the Entry's and the field's slug, so Core writes the Value into the item that raised the issue rather than at the Entry's top level (see Core's [schema-changes doc](../node_modules/@elek-io/core/docs/schema-changes.md)). The dialog writes both kinds in one form, keyed by what holds each Value, and hands the route the two maps Core's two calls take: `resolutions` for a Value of an Entry's own field, and `itemResolutions` for one of a Component item. Each map carries only the Values its call is keyed for, so neither call is ever handed the other's.

`BadRequest` is handled in place too, for the two reasons an editor meets here, and **what the save sent is what tells them apart**: Core words both in its message, which carries ids and which nothing branches on.

- **A save that carried no resolution** can only be the circular reference: a Component whose dynamic field reaches back into itself, directly or through another Component. Every other reason that save could be refused for is checked by the same schema the form resolves against.
- **A save that carried one** can also be a resolution Core could not place, since it checks every one against the item of the Entry it names before it writes anything. So the dialog says that an Entry has changed in the meantime and nothing was saved, and closing it drops the refusal with its rows, which ask for the Values of an Entry that has moved on. The next Save starts from what Core refuses now, and the focus is back on it.

Every other type reaches the boundary, which the "routes an unexpected Component save failure to the root error boundary with its message" spec guards.

The delete handles `Conflict` alone, for a Component a Collection or another Component still references.

### Example: local API port in use

Core's `api.start()` rejects with a `Conflict` when something else holds the port (see Core's [local-api doc](../node_modules/@elek-io/core/docs/local-api.md)). Both places that start the API `handle` only `Conflict`.

- **The Local API switch in the user menu** ([`components/user-dropdown.tsx`](/src/renderer/components/user-dropdown.tsx)) is where it is turned on and off. It has no field to mark, so its handler shows a toast that points to the Profile, where the port is changed. A toast action would not help here, because the open menu blocks pointer events outside itself, while its Profile item sits right above the switch. The switch also writes the preference the main process reads at launch, through `user.setPreference`, which shows no success toast: the API's own toast already says it started or stopped, and nothing else in the app sets that preference.
- **The Profile** ([`routes/user/profile.tsx`](/src/renderer/routes/user/profile.tsx)) holds the port. It carries the preference along untouched and starts the API before it saves the User, for the one case where the preference is on while the API is not running, which is a port that was still held at launch. Its handler marks the Port field with `setError`, which is where ci's Messages table puts a field that is wrong, so a busy port saves nothing and the form stays dirty to pick another port and save again.

At launch the main process does the same in its own way: it logs the failure and opens the app with the API off (see [overview.md](./overview.md#application-lifecycle)).

### Example: a Release Core refuses, and one it cannot even read

The Release dialog ([`components/release-dialog.tsx`](/src/renderer/components/release-dialog.tsx)) answers in place on both of its halves, and it is the one site where a read does so too.

**Making the Release.** Its `create` mutation `handles` `PreconditionFailed`, `Unauthorized` and `Internal`, each storing the error so one line above Create Release describes it through `refusalMessage` with `RELEASE_CREATE_REFUSAL_CAUSES` and `RELEASE_CREATE_REFUSALS` ([`lib/release.ts`](/src/renderer/lib/release.ts)). Three types rather than one, because `create()` commits, fetches and pushes, and Core's [table of git errors](../node_modules/@elek-io/core/docs/git-and-sync.md#errors-during-git-operations) puts a remote that moved on or cannot take a Release under `PreconditionFailed`, refused credentials under `Unauthorized`, and a git command that failed at all, most often an unreachable repository, under `Internal`. All three are recoverable in the same way: Core unwinds every step of a failed Release before the error arrives (see its [releases doc](../node_modules/@elek-io/core/docs/releases.md)), so nothing was released, the dialog says so, and pressing the same button again retries. `Conflict`, `NotFound`, `BadRequest`, `VersionSkew` and `UpgradeFailed` are not handled and reach the boundary. Two specs guard the two legs of the predicate: "routes an unexpected Release failure to the root error boundary" drives a failure carrying no `CoreError` type at all, and "routes a Release failure of an unhandled type to the root error boundary" drives a `Conflict`, which does carry one.

Handling `Internal` in place is the exception to make on purpose, not a habit. It is right here because every failure of this one call has the same, true, actionable answer, and because it is what keeps Core's raw message off the screen: a git failure's message belongs to git, and a Release talks to a remote whose URL may carry a credential.

**Reading what one Release changed** is not one of those two. `releases.changes` ([`releaseOptions.ts`](/src/renderer/queries/options/releaseOptions.ts)) is read by the chosen Release on the Releases screen, and it keeps `throwOnError: true` with nothing caught in place, so a failure is a pane's sentence rather than the error screen, see [a read that failed](#a-read-that-failed-the-pane-says-so). The route component reads it, so the boundary that catches it is the one above the screen, in [`$projectId.tsx`](/src/renderer/routes/projects/$projectId.tsx), which says it cannot read what this screen shows and takes both panes with it. That is where every route component's read lands, rather than in the pane that component renders itself, with one exception: a read of the object an address names that Core answered with `NotFound` is caught by that route's own `errorComponent`, see [an address whose object is gone](#a-read-that-failed-the-pane-says-so). Core refuses it with `NotFound` for a tag that is no Release of the Project, which is what an address kept from a Project that no longer holds that Release asks for, and with `PreconditionFailed` on a copy whose history does not hold the Release it compares against. Neither is something the editor acts on inside the screen, which is what sets the read apart from the dialog's two halves below. "says so in a pane when the chosen Release cannot be read" in `tests/specs/releases.spec.ts` drives the first of them.

**Reading what a Release would publish.** `releases.prepare` ([`releaseOptions.ts`](/src/renderer/queries/options/releaseOptions.ts)) is a query, so it has no `handled` map. Its `queryFn` catches the same shape of refusal itself and answers `{ status: 'refused', errorType, reason }` instead, re-throwing every other failure so `throwOnError: true` still routes it to the boundary. The set of caught types is the keys of `RELEASE_READ_REFUSALS`, the map the dialog's copy comes from, so the two cannot drift apart, exactly as `handled` cannot drift from the `throwOnError` predicate. The cause comes along with the type, because the dialog words the cause where it has a sentence for it, see below.

A refusal is modeled as an outcome of the read rather than a failure of it because it reads like one: Core already answers "nothing to release" with a null bump rather than an error, and "synchronize this Project first" is the same kind of answer. Both leave the dialog open with something the editor can act on.

`PreconditionFailed` covers more causes than one line can name, and naming one is on purpose: a refusal says what the person in front of it met and what to do next, in one sentence, not every cause the type could stand for. So each half reads the cause Core named first and the type only after it, through `refusalMessage` ([`lib/coreErrorText.ts`](/src/renderer/lib/coreErrorText.ts)) with a map of sentences per cause and one per type. The line per type is written for a `draft` behind the remote's on the read and for a remote that moved on between the read and the push on the create, which are the two an editor meets.

One cause has a sentence of its own, in `RELEASE_READ_REFUSAL_CAUSES` and `RELEASE_CREATE_REFUSAL_CAUSES`: a Project whose working tree sits off `draft`, which `prepare()` and `create()` both need. The line per type is wrong about it, since synchronizing puts it back no more than any other button of the app does, so the sentence says what stopped it and to ask whoever set up the Project, which is what every save says as well. A Project last written before Core renamed the branches is on `work`, which is the same cause. One spec per half drives it.

Core's [table of git errors](../node_modules/@elek-io/core/docs/git-and-sync.md#errors-during-git-operations) puts two more causes under the type on these two calls, and the line per type is wrong about each as well:

- A remote that does not support the atomic push a Release needs. Core never falls back to separate pushes, because a push that lands `main` without `draft` breaks the rule a Release keeps.
- A git that cannot load a shared library it needs, which is the cause the Download dialog carries as well.

Core names a cause for both, so each can get a sentence beside the one above rather than waiting on git's own output, which the encoding does not forward.

## Logging: where, what, and when

There is one sink. `window.ipc.core.logger.*` sends over the `core:logger:*` IPC channels to Core's own logger, which writes to the console and to Core's log files. It is local diagnostics, always on, including under test, and nothing it writes leaves the machine.

The renderer reaches it through `logToCore(level, message, meta?)` in [`lib/logToCore.ts`](/src/renderer/lib/logToCore.ts), the one place the source every record carries is set and a send that failed is swallowed. Every caller is already on a path where something went wrong, so a rejection raised from here would come straight back through the `unhandledrejection` listener, which logs the same way and would fail the same way. It is also what lets a mutation await its own record without a failed send failing the write that succeeded. The attributes of an error still come from `errorLogAttributes` at the call site, which is where it is known whether the error's own message may be written down.

| When                                     | Where                                                                               | What                                                     |
| ---------------------------------------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Every route navigation                   | `router.subscribe('onBeforeLoad')` in [`renderer/index.ts`](/src/renderer/index.ts) | info: "Desktop navigating from ... to ..."               |
| A mutation succeeds                      | `customMutationOptions` onSuccess ([`util.ts`](/src/renderer/queries/util.ts))      | info: "Successfully ran ... on ..." plus a success toast |
| A mutation fails (not handled in place)  | `customMutationOptions` onError                                                     | error: "Failed to run ... on ..." plus an error toast    |
| An error reaches the root boundary       | `ErrorComponent` in [`__root.tsx`](/src/renderer/routes/__root.tsx)                 | error: "Uncaught route error: {decoded message}"         |
| A read fails inside a pane               | `PaneReadFailed` in [`pane.tsx`](/src/renderer/components/pane.tsx)                 | error: "Uncaught pane error: {decoded message}"          |
| A React error not caught by any boundary | `onUncaughtError` in [`app.tsx`](/src/renderer/app.tsx)                             | error: "Uncaught React error"                            |
| A React error caught by a boundary       | `onCaughtError` in [`app.tsx`](/src/renderer/app.tsx)                               | error: "React error caught by a boundary"                |
| React recovers from an error             | `onRecoverableError` in [`app.tsx`](/src/renderer/app.tsx)                          | warn: "React recovered from an error"                    |
| A rejected floated promise (renderer)    | `unhandledrejection` listener in [`renderer/index.ts`](/src/renderer/index.ts)      | error: "Unhandled promise rejection: ..."                |
| An uncaught renderer error outside React | `error` listener in [`renderer/index.ts`](/src/renderer/index.ts)                   | error: "Uncaught error: ..."                             |
| An uncaught throw in the main process    | winston, through Core's logger                                                      | error: winston's own uncaught exception record           |
| A failed step of a report                | `ReportBody` in [`report-dialog.tsx`](/src/renderer/components/report-dialog.tsx)   | error: "Failed to save the log file of a report: ..."    |
| Main process security events             | main handlers in [`src/main/index.ts`](/src/main/index.ts)                          | error: blocked navigation, or a rejected file request    |
| The local API fails to start at launch   | `onAppReady` in [`src/main/index.ts`](/src/main/index.ts)                           | error: "Could not start the local API ..."               |
| The app fails to start                   | `onAppReadyFailed` in [`src/main/index.ts`](/src/main/index.ts)                     | error: "Failed to initialize the app", when Core exists  |

### What an error record carries

A log file is the only thing we get from a user who zips their logs instead of sending a report, so the shape of an error record is a contract rather than a detail. Every site that logs an error, in either process, builds its attributes with `errorLogAttributes` from [`shared/logError.ts`](/src/shared/logError.ts), or with its `errorLogAttributesWithoutMessage` where the thrown message itself carries content, so they cannot drift apart. In the main process a CoreError arrives as the instance itself rather than encoded by IPC, so its type is read off it.

Attributes are flat dotted keys, the same convention Core follows for its own records (see Core's `logAttributeNames`). The point is that one query answers a question across both sources: a grep for `exception.stacktrace` finds every stack in a file, whoever wrote it.

| Attribute                         | What it holds                                                                                             |
| --------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `error.type`                      | The `CoreError` type. Absent for an error that never came from Core                                       |
| `exception.type`                  | The JavaScript class, which is what tells a `TypeError` from a `RangeError`                               |
| `exception.message`               | The decoded message, never the raw sentinel payload. Absent where that message carries content, see below |
| `exception.stacktrace`            | Core's origin stack for a `CoreError`, the error's own stack otherwise                                    |
| `elek.react.component_stack`      | React's component stack, on the root callbacks only                                                       |
| `elek.method`, `elek.object.type` | Which mutation, on the mutation wrapper's records                                                         |

**A stack is always present.** It used to be absent for anything that was not a `CoreError`, because `parseIpcError` returned the decoded stack or nothing, and only the root boundary fell back to `error.stack`. So an ordinary renderer bug, the one class you cannot reproduce from a description, reached the log with no frames at all. `parseIpcError` now falls back to the error's own stack in its no-sentinel branch. The fallback is deliberately not in the malformed-payload branch, where `error.stack` still holds the encoded form and returning it would leak the sentinel onto the error screen.

**A message is left out where it carries content.** The markdown editor is the one site that logs with `errorLogAttributesWithoutMessage`, so its record holds no `exception.message` and its `exception.stacktrace` holds the frames alone, since a stack starts with the message it was thrown with, see [What the `cause` carries](#what-the-cause-carries-and-what-it-does-not).

**What is deliberately not logged.** The mutation wrapper logs neither `variables` nor `context`. `context` holds the QueryClient, whose functions and circular references would fail the structured clone and lose the log silently. `variables` is the mutation payload, which for an Entry is the content the user wrote, and Core never writes that to a log file. A `CoreError`'s `cause` is left out for the same reason, see [What the `cause` carries](#what-the-cause-carries-and-what-it-does-not).

### Which build wrote a log file

A record's `resource` carries `service.name`, `os.type` and `host.arch`, plus `service.version`. This matters because a chunk name in a component stack is content hashed, so a frame is only resolvable against the exact build that emitted it, and a log file zipped and mailed to us carries no report body to say which that was.

Core stamps its own version on its own records and cannot read ours, so Core takes `log.hostVersion` at construction and writes it on the records we log. [`src/main/index.ts`](/src/main/index.ts) passes `app.getVersion()`, so **every** `desktop` record identifies its build, not just the ones we remember to stamp. Leave it out and those records go back to carrying no version at all.

The runtime underneath is the one thing that cannot ride on the Resource, and a rendering bug is often specific to one Chromium. `logIdentity` writes one `info` record per app start naming the Electron, Chromium and Node versions. They do not change while the app runs, so repeating them per record would be waste. A tail reaches back 24 hours, so a long-running app drops that record out of the window and loses the runtime detail. The version survives regardless.

### The two global renderer listeners

React's root callbacks only see errors thrown during render. A rejected floated promise (the app is full of `void window.ipc.core.*` calls) or a throw inside a plain event handler reaches none of them. Sentry's browser SDK used to install `onerror` and `onunhandledrejection` itself, so removing it left those with no sink at all, and they would have been missing from the log tail a bug report attaches. [`renderer/index.ts`](/src/renderer/index.ts) now installs both at module scope.

**The main process needs no equivalent.** Core's logger builds its winston transport with `handleExceptions: true` and `handleRejections: true`, so winston installs the matching `process.on` handlers and an uncaught throw there already lands in Core's log files. That was true before Sentry was removed too.

**Everything these handlers send over IPC is flattened to plain strings first.** A structured clone failure would lose the log silently, which is the one thing a last-resort sink must not do. Two values would cause one: React's `onCaughtError` also passes `errorBoundary`, the boundary's class instance (TanStack Router's `CatchBoundaryImpl` extends `React.Component`, so it carries `updater` and `_reactInternals`), and a thrown value is `unknown`, so it need not be cloneable at all. Both go through `parseIpcError` and only `componentStack` is forwarded. For the same reason none of these logs floats a failed send: `logToCore` swallows it, so a rejection raised from inside the rejection handler cannot come straight back to it.

### Why all three React root handlers are defined

[`app.tsx`](/src/renderer/app.tsx) defines `onUncaughtError`, `onCaughtError` and `onRecoverableError`, even where the body is thin. Defining one **replaces** React's own default, which writes the error to the renderer console. The E2E fixture asserts a console-clean run and this app logs over IPC to Core instead, so leaving a handler out would hand that surface back to React's `console.error` and break the assertion. See [testing.md](./testing.md).

### The main process cannot always use Core's logger

Two main-process paths log through `console.error` behind an `eslint-disable-next-line no-console`: the app initialization failure handler, and the custom file protocol's "Core is not initialized" guard. In both, Core may be what failed or not there yet. Every other main-process path uses `this.core.logger.error`.

The initialization failure handler, `onAppReadyFailed`, does more than that, because a packaged app has no console anyone sees. When Core got far enough to exist, it also writes the error to Core's logger and disposes Core, which flushes that record to the log file before the process exits. Then it shows the error in a native box, pointing to GitHub issues since the in-app report needs a running app, and exits.

### What one unexpected mutation failure produces

A single failed mutation that is not handled in place fans out on purpose:

1. A `toast.error` from the wrapper's `onError`.
2. A local Core logger error "Failed to run ... on ..." from the same `onError`, carrying which mutation failed and the error itself.
3. `throwOnError` re-throws into the root boundary, so `ErrorComponent` writes a second local Core logger error "Uncaught route error: ..." with the decoded message and stack.
4. React's `onCaughtError` writes a third, carrying the component stack.

The three local logs are not a bug. They carry different context, which mutation failed, the fatal route surface and the React component stack, and all three help when reading a session's logs.

A mutation using the in-place pattern drops steps 1 and 2 **for its handled `type`s**, which is the whole point of handling them in place. An unexpected `type` on the same mutation is not suppressed: it fans out exactly as above, boundary included. Suppressing per mutation instead of per type is the bug this shape avoids, since it silently costs an unexpected failure its `elek.method`/`elek.object.type` log.

## User-initiated reports

Because nothing is reported automatically, an error only reaches us if the user sends it. [`components/report-dialog.tsx`](/src/renderer/components/report-dialog.tsx) is how, and nothing of a report leaves this computer through the app at all: the user writes it in their own mail app and sends it from their own address. The update check asks elek.io's server for a newer version and sends nothing of the user's, see [releasing.md](./releasing.md#how-an-installed-app-updates).

The dialog asks two things: whether this is a bug or feedback, and whether to add the log file. Everything the user wants to say they write in the mail, so the dialog has no text field, and no name and no email address either, since the mail carries the address it is sent from.

**Two entry points.**

- **The header.** Report an issue in the Help menu of [`app-header.tsx`](/src/renderer/components/app-header.tsx), which renders on every route, the error screen included. It sits outside anything that depends on a User: a broken first run is exactly the thing worth reporting, so reporting must not depend on having finished onboarding. It opens on the bug form with the log file switch **off** and carries no error.
- **The root error boundary.** `ErrorComponent` in [`__root.tsx`](/src/renderer/routes/__root.tsx) offers Report an issue as its one primary button, opening the same dialog in bug mode with the log file switch **on** and the error the screen failed with. A crash is the moment a report is worth most and the moment a user is least likely to go hunting for a header button. This screen replaces `RootComponent` outright, so it mounts its own `Toaster`, renders `HeadContent` itself (otherwise the window's title goes with `RootComponent` and the document has none) and writes its own log from an effect rather than the render body (otherwise opening and closing the dialog rewrites the same entry, inflating the very log tail the report carries).

**The dialog must not depend on `UserProvider`.** The boundary renders outside it, so `useUser()` would throw there. Nothing in the dialog reads a User, which is what keeps that true.

**What the mail carries.** The versions of elek.io Desktop, elek.io Core, Electron, Chromium and Node, and the system this is running on, which no user can be asked to look up. With the log file, it names the file to attach. From the error screen, and only with the log file, it also carries the error, masked by Core the way the error screen's Details are masked, with whole lines dropped from the end until the address fits. The address, the subject and every word of the mail are the main process's own, in [`src/main/report.ts`](/src/main/report.ts): the renderer hands over the kind of report, whether it added the log file and the error, and nothing else.

**The log file is written by Core, where the user picks it.** `core.logger.saveTail()` writes the same window `tail()` hands over, as plain text, so the user can read what they send. Desktop never reads or writes a log file itself, which keeps all file IO in Core. The main process keeps the path it wrote, so the drag out of the dialog and Show in folder can only reach that one file and the renderer names no path.

The log file switch is the one thing that puts data the user did not type into the report, so its description says plainly what a tail holds: the ids of Projects, Collections and Entries, the files they live in and the actions taken, but never the content written or the names given. Keep that in step with Core's own account of a tail, in [`usage.md`](/node_modules/@elek-io/core/docs/usage.md#the-log-tail) of the Core package, since it is what the consent rests on.

**Failure handling, and the first exception to the rule above.** The call that saves the log file handles **every** `CoreError` type in place, through `everyCoreErrorType` from [`shared/ipcError.ts`](/src/shared/ipcError.ts), which builds the map from the one list of the nine types, so a new type in Core is a compile error rather than a silent escalation. That is deliberate, and the report dialog is one of the two places in the app allowed to do it, the other being the rows that add Assets below:

- The in-place surface is not built for one specific reason. It is a generic "this step did not go through" alert driven by `describeCoreError`, which has copy for every type, so an unexpected type still reads sensibly. Showing an unexpected failure through a dialog meant for one reason is what the rule exists to prevent, and that does not apply here.
- **The boundary is not a valid destination for it.** One of the two mount points is inside the root error boundary's own fallback. React cannot catch an error thrown there with the same boundary, so it escapes to TanStack Router's global catch boundary, which replaces the crash screen with its bare fallback. A mutation that can be mounted inside a boundary's fallback must not depend on that boundary.

Handling a type suppresses the wrapper's toast and log, and here that would mean no record at all, so the dialog logs every failure explicitly. What is still not covered is an error carrying no type (a bug in our own IPC plumbing rather than a Core failure), which `useAppMutation` routes to the boundary by design.

**The call that opens the mail handles no type**, because `electron:report:openMail` carries none: it is registered outside `asRendererError`, a mail app that does not open is answered where that happens and rejects nothing, and the refused parse of the report carries no type either. So its one refusal is that untyped error, and the call is a plain `useMutation` of the shared options, whose `throwOnError: true` sends it to the boundary with the wrapper's toast and its log, the way the clause above describes.

**The failure to design around is a log file that cannot be written**, which Core refuses with `Internal` for a folder that is missing or one it cannot write to. The dialog says why and opens no mail, so no mail names a file that is not there. A cancelled save panel is no failure: nothing is written and nothing opens.

**A mail app that does not open is not answered.** A system that has no mail app refuses the address on one platform and hands it over without an answer on another, so the app cannot tell an address that opened from one that did not. The main process writes a refused open to the log and the dialog says what is left to do either way: it names the address and shows the saved file, which is also what an editor on webmail needs.

**Only Cancel and Close close the dialog.** `Dialog`'s `disablePointerDismissal` turns away a press outside, and its `onOpenChange` cancels the change whose `reason` is `escape-key`, because either would take away the address and the file that are left to use. The dialog is modal, so focus cannot leave it. `AlertDialog` was not used for this: it blocks outside clicks the same way, but it still closes on Escape and announces itself as an alert rather than a form.

> [!NOTE]
> A spec cannot drive a mail app or a native save panel, so the specs read what the app hands the system: the `mailto:` address `recordExternalOpensViaIpc` collects, and the file Core wrote where the stubbed panel said. See [testing.md](./testing.md).

## The second exception: one press, one create per picked file

Add Asset takes several files and creates one Asset per row, in a loop over one mutation, see [forms.md](./renderer/forms.md#adding-several-assets-at-once). [`useAddAssets`](/src/renderer/hooks/useAddAssets.ts) therefore handles **every** `CoreError` type in place too, through the same `everyCoreErrorType`, and the reason is the loop rather than the surface:

- **The boundary cannot tell the rows apart.** One `useMutation` runs every call, so `throwOnError` reads the error of the last one. An `Internal` on the third of four rows was followed by a handled `Conflict` and reached nothing, while the same `Internal` on the last row replaced the pane with the error screen and took every row still typed with it. Where a row stands decided whether its failure was swallowed or took the window.
- **Only the loop knows which row Core refused**, and where that row stands once the added ones have left the list, so only the loop can answer a failure on the row it belongs to. The handlers in the map do nothing for that reason: what the map is for is the predicate and the suppressed toast that come with it.

So every row's failure is caught in the loop and the decision what the screen says is made once after it: the row says the cause below itself, the line above the button says how many rows were not added, and nothing of it reaches a toast or the boundary. Handling a type suppresses the wrapper's log as well, so each failure that is not a slug another Asset holds is logged explicitly, with `errorLogAttributes` as every record is. A slug another Asset holds is not logged, as no refusal answered in place is. An error carrying no type at all still reaches the boundary, as it does everywhere.

## Testing implications

The E2E fixture asserts zero console errors or warnings on a passing test (see [testing.md](./testing.md)). A UI driven negative path that hits a boundary may need the console escape hatch, though the boundaries themselves are console-clean in the packaged build, because all three React root handlers are defined and the app logs over IPC rather than to the renderer console. A flow handled in place never reaches the boundary at all, which is one reason the expected error pattern above is preferred for recoverable guards. Assert the reason specific copy you wrote, not Core's raw message.

## Quick reference

| Scenario                                    | UI surface                                                                               | Local log                                                             |
| ------------------------------------------- | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| A read fails inside a pane                  | One sentence and Try again, in the pane                                                  | Pane error log plus the `onCaughtError` log                           |
| A read fails above every pane               | Root error boundary                                                                      | Boundary error log plus the `onCaughtError` log                       |
| A Project card's check of the remote        | A state line in the card, Sync as the retry, and the History's rows without their groups | `Project card check error` log                                        |
| A Project card's read of the Releases       | A state line where the last Release stands                                               | `Project card Releases error` log                                     |
| The Components list's count of Entries      | The row says it cannot tell, the list stands                                             | `Component usage error` log                                           |
| A read of a row of a refused sync or delete | The row says the object cannot be read, the list stands                                  | `Sync dialog read error` or `Delete dialog read error` log            |
| Unexpected mutation error                   | Root error boundary                                                                      | Wrapper error log, boundary error log, `onCaughtError` log, one toast |
| Handled `CoreError` `type` (in place)       | Dialog, field error or toast on the same page                                            | None by default                                                       |
| A save refused off the `draft` branch       | One line above Save, with what was typed kept                                            | None by default                                                       |
| A row of Add Asset Core refused             | The cause below that row, and how many rows were not added above the button              | One record per row, except a slug another Asset holds                 |
| Handled `type` whose cause names no field   | Root error boundary                                                                      | Boundary error log plus the `onCaughtError` log                       |
| Unhandled `type` on an in-place mutation    | Root error boundary                                                                      | Wrapper error log, boundary error log, `onCaughtError` log, one toast |
| A report's log file cannot be written       | Alert inside the dialog, and no mail opens                                               | One error log from the report dialog                                  |
| Route not found                             | `NotFoundComponent`                                                                      | None                                                                  |
| An address whose object is gone             | `NoLongerExists`, in the pane the object would stand in                                  | The `onCaughtError` log                                               |
| Main process security block                 | Denied, no window                                                                        | Core logger error                                                     |
| App init failure                            | Native error box with none of the error, then the app exits                              | console.error, plus a Core logger error when Core exists              |
