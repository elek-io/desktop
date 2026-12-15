# Loading and Updating Data

## Overview

elek.io Desktop uses [TanStack Query](https://tanstack.com/query/latest) (formerly React Query) for all data fetching and mutations. This provides a consistent, type-safe way to interact with the main process via IPC, with built-in caching, loading states, and error handling.

## Configuration

### Query Client Setup

The base configuration for all queries and mutations is in [`client.ts`](../../src/renderer/queries/client.ts):

**Key Settings:**

- `staleTime: Infinity` - Queries remain "fresh" indefinitely and won't automatically refetch. This is appropriate for local data that only changes through user actions.
- `retry: false` - a read is made once and answers the first time it fails. No read reaches elek.io Cloud, and the two that reach a Git repository, the Project card's check and the Release dialog's diff, offer a retry of their own, so nothing is won by asking again. With TanStack's default of three retries, an address whose object is gone stood on its skeleton for about seven seconds before it said so. The retry a person has is the one a screen offers: Try again in the pane, Sync and Check now for the check, and opening the screen again.
- `networkMode: 'always'` for queries and mutations - every read and every change runs whatever the browser says about the network. Everything the app reads and writes is on this computer, through Core, so an offline computer holds none of it up. TanStack pauses both by default while offline, which left a screen nobody had opened yet on its skeleton and a Save on its spinner, with no message, until the computer was online again. Nothing is paused, so no read and no change waits for a reconnect, which is why `refetchOnReconnect` then defaults to `false`. A read that failed while the computer was offline is asked again by what its screen offers, such as Try again in the pane and Check now in the Project card.
- A `QueryCache` whose `onError` marks every read that failed, which is how a pane's error boundary tells a failed read from a failed write (see [A read that fails belongs to its pane](#a-read-that-fails-belongs-to-its-pane)).

### Query and Mutation Options

All `queryOptions` and `mutationOptions` are centrally defined in the [`options/`](../../src/renderer/queries/options/) directory with separate files for each domain (`projectOptions.ts`, `releaseOptions.ts`, `collectionOptions.ts`, `componentOptions.ts`, `entryOptions.ts`, `assetOptions.ts`, `userOptions.ts`, `cloudOptions.ts`, `apiOptions.ts`) and re-exported through [`queries/index.ts`](../../src/renderer/queries/index.ts). These files contain:

- Typed wrappers around IPC calls
- Query keys for cache management
- Automatic cache updates on mutations - Mutations automatically update related queries' cache data. For example, when you create a Project, both the individual Project cache AND the Projects list cache are updated without requiring a refetch.
- Metadata for the log records (method and objectType), and the sentence each of a mutation's two toasts says

### Query Key Structure

Query keys follow a consistent hierarchy so individual items, lists and historical states can be cached and invalidated independently. Each level is followed by a state marker (`'current'` for HEAD or a commit hash for a historical state), list queries end in `'list'` and a count of what a level holds ends in `'count'`:

```typescript
// all projects
['projects', 'list'];

// a project at HEAD / at a specific commit
['projects', projectId, 'current'];
['projects', projectId, commitHash];

// uncommitted git changes of a project
['projects', projectId, 'current', 'changes'];

// commit history of a project, and of one of its Entries
['projects', projectId, 'history'];
[
  'projects',
  projectId,
  'current',
  'collections',
  collectionId,
  'current',
  'entries',
  entryId,
  'history',
];

// the Releases of a project, what one of them changed, and what a Release
// would publish right now
['projects', projectId, 'current', 'releases', 'list'];
['projects', projectId, 'current', 'releases', 'changes', tagId];
['projects', projectId, 'current', 'releases', 'pending'];

// the Assets of a project, and how many there are
['projects', projectId, 'current', 'assets', 'list'];
['projects', projectId, 'current', 'assets', 'count'];

// components in a project, how many there are, and one Component at HEAD
['projects', projectId, 'current', 'components', 'list'];
['projects', projectId, 'current', 'components', 'count'];
['projects', projectId, 'current', 'components', componentId, 'current'];

// collections in a project
['projects', projectId, 'current', 'collections', 'list'];

// a collection at HEAD
['projects', projectId, 'current', 'collections', collectionId, 'current'];

// entries in a collection
[
  'projects',
  projectId,
  'current',
  'collections',
  collectionId,
  'current',
  'entries',
  'list',
];

// how many Entries a collection holds
[
  'projects',
  projectId,
  'current',
  'collections',
  collectionId,
  'current',
  'entries',
  'count',
];

// an entry at HEAD
[
  'projects',
  projectId,
  'current',
  'collections',
  collectionId,
  'current',
  'entries',
  entryId,
  'current',
];
```

### The counts beside the sidebar's rows

The Project's sidebar says how many things each of its rows leads to, and each
number is Core's rather than the length of a list the renderer happens to hold:

| Row              | Where its number comes from                                                                                                        |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Assets           | `assets.count`, one directory read of the sidecars                                                                                 |
| Components       | `components.count`                                                                                                                 |
| Every Collection | `entries.count` of that Collection, one query per row through [`useQueriesNoError`](../../src/renderer/hooks/useQueriesNoError.ts) |
| Releases         | `releases.list`, because Core counts no Releases. It is the query the Releases screen reads, so both show the same number          |

**A count is invalidated, not incremented.** Every mutation that adds or removes
one of the counted things invalidates that count's key from its `onSuccess`,
beside the direct cache update it does for the list, so the number comes back
from Core instead of being guessed from what the renderer knows. That is what
makes a count follow a create and a delete without the Project being opened
again. `tests/specs/navigation.spec.ts` drives it through an Entry create and an
Asset delete, `tests/specs/components.spec.ts` through a Component create and a
Component delete, and `tests/specs/releases.spec.ts` through a Release.

A synchronize and a Release invalidate everything under the Project, so both
carry the counts with them without naming them.

## Querying Data

### Using Context Providers for User and Project Data

For accessing the current user and project data, prefer using the `useUser()` and `useProject()` hooks instead of directly calling `useQuery()` with `queryOptions.user.get()` or `queryOptions.projects.read()`.

**Benefits:**

- Reduces the number of active query observers - the providers create a single query that's shared across all components
- Provides convenient utility methods (`formatDatetime`, `translateContent`) that automatically use the current user/project context
- Ensures consistent data access patterns throughout the application
- Better performance with fewer unnecessary query subscriptions

#### UserProvider and useUser Hook

The [`UserProvider`](../../src/renderer/providers/UserProvider.tsx) wraps the entire application at the root level, in `RootComponent` (see [`routes/__root.tsx`](../../src/renderer/routes/__root.tsx)). It provides:

- `userQuery: UseQueryResultNoError<User | null>` - The current user query result
- `formatDatetime: (props: FormatDatetimeProps) => { relative: string; absolute: string }` - Formats datetime strings according to the user's locale

**Example:** See `HeaderUser` in [`components/app-header.tsx`](../../src/renderer/components/app-header.tsx)

```typescript
import { useUser } from '@renderer/hooks/useUser';

function HeaderUser() {
  const { userQuery, formatDatetime } = useUser();

  // Access user data
  const user = userQuery.data;

  // Format a datetime
  const formattedDate = formatDatetime({ datetime: user?.createdAt });

  return (
    <div>
      <p>{user?.name}</p>
      <p>Joined {formattedDate.relative}</p>
    </div>
  );
}
```

#### ProjectProvider and useProject Hook

The [`ProjectProvider`](../../src/renderer/providers/ProjectProvider.tsx) wraps all project-specific routes, in `ProjectLayout` (see [`routes/projects/$projectId.tsx`](../../src/renderer/routes/projects/$projectId.tsx)). It provides:

- `projectId: string` - The current project ID from the route
- `projectQuery: UseQueryResultNoError<Project>` - The current project query result
- `userQuery: UseQueryResultNoError<User | null>` - The current user query result (inherited from UserProvider)
- `formatDatetime: (props: FormatDatetimeProps) => { relative: string; absolute: string }` - Datetime formatter (inherited from UserProvider)
- `formatRelativeShort: (datetime) => string | null` - How long ago a moment was, in the shortest words the User's language has for it, or `null` under a minute (inherited from UserProvider)
- `translateContent: (props: TranslateContentProps) => string` - Translates user-defined content to the current user's language, falling back to the project's default language, then English

**Example:** See [`components/project-sidebar.tsx`](../../src/renderer/components/project-sidebar.tsx)

```typescript
import { useProject } from '@renderer/hooks/useProject';

function ProjectSettings() {
  const { projectQuery, translateContent } = useProject();
  const { data: project, isPending: isReadingProject } = projectQuery;

  if (isReadingProject) return <LoadingSkeleton />;

  // project (and its name) is now defined
  const title = translateContent({
    key: 'project.title',
    record: project.name, // TranslatableString object
  });

  return <h1>{title}</h1>;
}
```

#### Reading a Project's history

A Project's commit history is not part of the Project read result. Fetch it with `queryOptions.projects.history({ id })`, which calls `core.projects.history()` through the `core:projects:history` IPC channel (exposed in [`preload/index.ts`](../../src/preload/index.ts), handled in [`main/index.ts`](../../src/main/index.ts), and typed in [`index.d.ts`](../../src/index.d.ts)). It returns a `ProjectHistoryResult` with a `history` array (changes to the Project itself, e.g. its settings) and a `fullHistory` array (every commit in the Project). The chosen change, the list beside it and the dashboard's latest-changes widget all read `fullHistory` from this query, and so does each change view, to find the change before the one it shows.

```typescript
const { data: history } = useQueryNoError(
  queryOptions.projects.history({ id: projectId })
);
// history?.fullHistory is the full git log, history?.history is Project-only changes
```

**A commit names its object by id only, so a change row reads it.** `ChangeRow` in [`change-list.tsx`](../../src/renderer/components/change-list.tsx) names the Entry, Collection, Component or Asset the change was about, which the commit message carries as an `objectType` and an `id`. The read passes the row's own `commitHash`, so the object is read as it stood at that change, and a `read` of HEAD would fail for one that has since been deleted or whose Collection has. A `delete` commit took the object out of the Project altogether, so that row runs no read and keeps what its sentence says.

### Non-Blocking Page Loads

We prioritize fast, responsive UI by rendering pages immediately without waiting for data to load. Navigation between pages should feel instantaneous.

**Pattern:** Show Skeleton components while data loads, then replace them with actual content when ready.

**Nothing moves while a pane loads.** [`Skeleton`](../../src/renderer/components/ui/skeleton.tsx) is a still placeholder in the muted surface, not a pulse, because the design rules out motion while a page loads. It is the one skeleton: a screen does not write its own `bg-muted` placeholder, and a list uses `SkeletonRows` from the same file, which draws the rows of a list in the geometry of a real row and carries the `aria-busy` label that says what is being read. `tests/specs/panes.spec.ts` drives one loading pane, the History's list of changes, and reads both the computed animation of every skeleton on that screen and whether the document runs any animation at all, so a pulse put back on that screen fails a test. A pulse somewhere no spec drives does not.

**Example:** See [`routes/projects/index.tsx`](../../src/renderer/routes/projects/index.tsx)

```typescript
const { data: projects, isPending: isListingProjects } = useQueryNoError(
  queryOptions.projects.list({ limit: 0 })
);

return (
  <ProjectGrid>
    {isListingProjects
      ? [1, 2, 3].map((key) => <ProjectCardSkeleton key={key} />)
      : shown.map((project) => (
          <ProjectCard key={project.id} project={project} />
        ))}
  </ProjectGrid>
);
```

This ensures the page structure renders immediately, with placeholders that are replaced by real data as it loads.

**Lists load fully and filter client side.** List queries pass `limit: 0`, so Core returns the whole list into a single cached `'list'` query (kept fresh by `staleTime: Infinity` and updated in place by `writeToCache`, not refetched). Any filtering a list view offers is therefore applied client side over that already-loaded list, not by refetching a page from Core. The Entries of a Collection are the current example: the list beside the editor holds a row per Entry and scrolls, as ci's list of 296 px does, and its filter narrows the rows by the title each Entry is named by. Filter Projects is the same shape: it narrows the loaded list by the name and the description. A filter with no matches says so in plain text in the list's place rather than in an empty state, because the page itself is not empty.

**A read beside what a screen shows runs beside it, never before it.** The
History of an Entry is the case: it is a query of its own in the editor's route,
so the Entry's form draws without waiting for a read of the Project's git
history, and the pane shows still rows until it answers. An Entry's history
costs 25 to 90 ms, which is only acceptable because it never holds up the
Entry's form.

**An Entry's row says when it last changed, not who by.** Core stores an author
on each change of an Entry rather than on the Entry, so naming the author in the
list would cost a read of every Entry's history, which is the one read per row
this app does not do.

### A read that fails belongs to its pane

A query failure is not fatal to the view. The pane that read it keeps its place in the window and says in one sentence that it cannot be read, with Try again, while the header, the sidebar and every other pane carry on. That comes from [`Pane`](../../src/renderer/components/pane.tsx), which puts a `CatchBoundary` inside a `QueryErrorResetBoundary` around whatever it holds, and it is why no screen writes an `isError` branch of its own.

Two rules follow for a screen:

- **Do not catch a failed read.** No `isError` branch and no `throwOnError: false`. Both would show the same sentence and write nothing to the log, while the pane's boundary logs what it caught exactly as the root boundary does. A Project card's own reads and the Components list's count of Entries are the exceptions, below.
- **Read inside the pane that shows the data.** A boundary catches only what is thrown below it, so a read in a layout above two panes takes both of them. That is right when both depend on it, and wrong when one does.

A failed write and a component that throws are not a read: they still replace the whole view with the root error screen, which offers Report an issue. How the two are told apart, and what a pane's name in the sentence comes from, is in [Error Handling](../error-handling.md#a-read-that-failed-the-pane-says-so).

### The reads a screen catches: a Project card's own

A Project's card runs the one check of the Git repository, `projects.getChanges`, and answers its failure itself as a state line rather than leaving it to a boundary. It is the only query in the app whose own options carry `throwOnError: false`, and a card reads it with a plain `useQuery` rather than `useQueryNoError`. Its line stands the first time the check fails, because no read is asked again and none waits for the network, which `client.ts` sets for every query. The card's read of the Releases is answered the same way, opted out for that read alone, since nothing else catches a failed `releases.list`. What that buys, and what each of them logs so the failure still reaches the log file, is in [Error Handling](../error-handling.md#the-reads-a-screen-catches-a-project-cards-own).

Four places draw it, the sidebar's card for the open Project, one card per Project on the Projects page, the Remove confirm of a Project's Settings and the change rows of its Dashboard, and all of them read it through [`useProjectState`](../../src/renderer/hooks/useProjectState.ts), which is also where that log is written. Each one runs its own, so a slow or failing read holds up nothing but its own lines: the Projects page is on screen with every card on it while each one's state line is still a placeholder, and one Project whose Releases cannot be read leaves every other card standing.

The second such read is how many Entries use each Component, which [`useComponentUsage`](../../src/renderer/hooks/useComponentUsage.ts) reads for the list of Components, opted out for those reads alone in the same way. The row says it cannot tell, rather than the pane saying the Components could not be read when they were, see [Error Handling](../error-handling.md#the-other-read-a-screen-catches-how-many-entries-use-a-component).

### What a Project card reads

| Line                  | Where it comes from                                                                                                                                |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Changes not synced    | `projects.getChanges().ahead`                                                                                                                      |
| Incoming changes      | `projects.getChanges().behind`                                                                                                                     |
| Everything synced     | Both of the above empty, which is a state of its own rather than two lines saying zero                                                             |
| The last Release      | `releases.list`, the newest item of type `release`. A preview Release tags `draft` without publishing it, so it is not the Release a Project is at |
| When it last checked  | `dataUpdatedAt` of the check, worded by `formatRelativeShort` and re-read on a clock of its own every 30 seconds                                   |
| Can't reach / refused | The check's own failure, by its `CoreError` type                                                                                                   |

The check refetches every three minutes, as it did before the card drew it, and Check now refetches at once.

**Every reader of that query reads it through the one hook**, and it is keyed per Project, so each Project has one check however many of them are on screen. Which screens those are is in [Error Handling](../error-handling.md#the-reads-a-screen-catches-a-project-cards-own). The History itself reads neither `getChanges` nor `ahead` and `behind`, and it lists the Project's commits with no group for what is not synced, so there is no second number to agree with today. The Dashboard's change rows mark what is synced off this same query, which is what keeps their markers and the card's count behind one number.

| Line                                     | Which card shows it                                                                                            |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Where it syncs, by the Git host's name   | The Projects page's cards                                                                                      |
| Changes not synced, incoming, all synced | Both                                                                                                           |
| Can't reach, refused access              | Both                                                                                                           |
| The last Release                         | Both, in cyan in the sidebar's card and in gray on the Projects page, because a list has one highlight at most |
| When it last checked, and Check now      | The sidebar's card only                                                                                        |
| A sync of its own that failed            | The sidebar's card only                                                                                        |

### Error Handling - Prefer useQueryNoError

**Always use [`useQueryNoError`](../../src/renderer/hooks/useQueryNoError.ts) instead of `useQuery` for data fetching.**

This hook solves a TypeScript limitation where `data` is typed as `T | undefined` even with `throwOnError: true`. It manually throws errors to the error boundary and returns a narrowed type without error states.

**Example:** See [`routes/projects/$projectId/collections/$collectionId/index.tsx`](../../src/renderer/routes/projects/$projectId/collections/$collectionId/index.tsx)

```typescript
import { useQueryNoError } from '@renderer/hooks/useQueryNoError';

const { data: collection, isPending } = useQueryNoError(
  queryOptions.collections.read({ projectId, id: collectionId })
);

if (isPending) return <LoadingSkeleton />;

// data is now safely typed as defined (no error or loading states)
return <div>{collection.name}</div>;
```

See the hook's JSDoc for implementation details. A failed read is caught by the boundary of the pane it was read in, and by the root `ErrorComponent` in [`routes/__root.tsx`](../../src/renderer/routes/__root.tsx) where it was read above every pane.

For fetching a variable-length list of same-typed queries (for example one `entries.list` per Collection), use the sibling [`useQueriesNoError`](../../src/renderer/hooks/useQueriesNoError.ts) hook, which applies the same error narrowing to an array of query options.

**Naming Conventions:**

When destructuring `useQueryNoError`, follow these patterns based on the query operation:

- `data` → Name it as the resulting object (e.g., `project`, `collection`, `entries`)
- `isPending` → Prefix with the query operation (e.g., `isReadingProject`, `isListingProjects`, `isReadingCollection`)

Always look at the `queryOptions` method used to determine the correct names:

```typescript
// queryOptions.projects.read() → reading a single project
const { data: project, isPending: isReadingProject } = useQueryNoError(
  queryOptions.projects.read({ id: projectId })
);

// queryOptions.projects.list() → listing multiple projects
const { data: projects, isPending: isListingProjects } = useQueryNoError(
  queryOptions.projects.list({ limit: 0 })
);

// queryOptions.collections.read() → reading a single collection
const { data: collection, isPending: isReadingCollection } = useQueryNoError(
  queryOptions.collections.read({ projectId, id: collectionId })
);
```

**Component props vs query state:**

Query state uses `isPending` (TanStack Query's term). The `Button` component, however, accepts an `isLoading` prop for component API consistency. Both are intentional - pass the query's pending state into the button's `isLoading` prop:

```typescript
const { mutateAsync: createProject, isPending: isCreatingProject } = useMutation(
  queryOptions.projects.create
);

<Button isLoading={isCreatingProject}>Create</Button>;
```

## Mutating Data

### Filling a form from its query

A form that edits something that was stored has to show what is stored, and that
comes from a query which may not have answered yet. Every form does it the same
way, through [`useAppForm`](../../src/renderer/hooks/useAppForm.ts):

- **`values`** holds the loaded object. react-hook-form fills the form from it
  whenever it changes, deep-compared, so an answer equal to what the form
  already holds does nothing at all.
- **`resetOptions: { keepDirtyValues: true }`** is pinned by the hook. A field
  somebody has touched keeps what they typed, and every field they have not
  takes the new state, so a read that arrives beside an editor does not replace
  what is being written: a synchronize reads every query of a Project again, and
  before this the open form took the new state without a word. What it keeps is
  the value and not the dirtiness, see
  [Gating Save](#gating-save).
- **`disabled`** holds the query's pending state. The form shows at once with
  its fields disabled, rather than appearing empty and filling in a moment
  later, and `SubmitButton` disables with it, so a form cannot be saved before
  it knows what it holds.

**Example:** see
[`routes/user/profile.tsx`](../../src/renderer/routes/user/profile.tsx)

```typescript
// Source the user from the useUser() hook (see "Using Context Providers" above)
const {
  userQuery: { data: user, isPending: isGettingUser },
} = useUser();

const setUserForm = useAppForm<SetUserProps>({
  resolver: zodResolver(setUserSchema),
  defaultValues: {
    /* every bound key, so each control is controlled from the first render */
  },
  // exactOptionalPropertyTypes forbids passing `values: undefined`, so the key
  // is left off entirely while the query is pending.
  ...(user === null || user === undefined ? {} : { values: user }),
  disabled: isGettingUser,
});
```

Two rules follow:

- **Never call `reset()` in an effect**, which is a lint error. It is what
  overwrote a Value somebody was writing: the effect re-ran on every answer,
  equal or not, and replaced the whole form.
- **Fill exactly the keys the form holds**, which a lint rule enforces. Two
  reasons. react-hook-form infers the form's value type from its resolver, so
  a `values` written out with a key the schema does not have is a type error
  on that key. And a Core props schema names exactly the keys its call takes,
  while a read answers with the file envelope on top: `objectType`,
  `coreVersion`, `created` and `updated`, and the `id` too for a form whose
  resolver is a create schema. The form's own parse drops them on the way to the
  save today, so nothing on screen says they are there, and a parse that refuses
  a key it does not know would answer the save with a refusal that belongs to no
  field.

  So a form whose stored object carries more than its call takes names its keys
  one by one. `projectFormValuesOf`
  ([`lib/projectForm.ts`](../../src/renderer/lib/projectForm.ts)) does it for a
  Project's General settings, and `entryFormValuesOf`,
  `collectionSettingsValuesOf` and `componentSettingsValuesOf`
  ([`lib/formValues.ts`](../../src/renderer/lib/formValues.ts)) for an Entry, a
  Collection's settings and a Component's settings. The Asset pane and a
  Project's Sync page write their props out key by key at the form itself, and
  the Profile needs none of this, because a User holds exactly the keys
  `setUser` takes.

  Neither the parse nor the type check makes a stray key visible, since the one
  drops it and the other does not see a spread. So the spread is banned where it
  is written, straight into a `values` or a `defaultValues` of `useAppForm`, and
  [`tests/specs/form-values.spec.ts`](../../tests/specs/form-values.spec.ts)
  holds the three functions of `formValues.ts` against the `shape` of Core's own
  props schema. A spread a variable carries into the call slips past both.

A form whose own save is running is a different thing: its fields are held
read-only until the state the save brings back has arrived, see
[forms.md](./forms.md#a-form-is-read-only-while-it-saves). A form that is only
still loading is neither, it is disabled.

A form that is not filled from a query at all, a create form, needs neither
`values` nor `disabled`, unless its defaults depend on something loaded. The
Collection, Component and Entry create forms do: a translatable key per Project
language, and a default Value per field definition, both of which the Project and
the Collection answer.

[`tests/specs/forms.spec.ts`](../../tests/specs/forms.spec.ts) drives it: an
Entry is changed behind an open form, a synchronize reads it again, and the field
being written keeps what was typed while the field nobody touched takes the new
state.

### Gating Save

Every mutation Save/Update button is a `SubmitButton` inside a `FormActions`,
which blocks it while the form is submitting and while the form is still filling
from its query. `requireDirty` adds the third gate per form: an update form uses
it, so Save stays blocked until something changes, because an unchanged form has
nothing to commit and Core would reject an empty change. Create forms do not, so
the button is available immediately and validation happens on click.

Blocked means `aria-disabled` rather than `disabled`, so Save keeps its place in
the tab order. The fourth gate is a reason the page gives the form, which is the
only one with words on screen, see
[forms.md](./forms.md#saves-block).

This is distinct from validation. Validation is surfaced on click through the
field's own error, not by keeping the button blocked, so an invalid but changed
form still shows its Save button available and reports the errors when submitted.

**An Entry stays open after it saved.** ci's three panes put the list of the
Collection's Entries beside the editor, so the next Entry is one click away and
there is nothing to go back to: the toast answers the save, the History pane
gains the change, and the form is pristine again. A create form is the one that
leaves, for the Collection it just added to.

**A form that stays open after it saved is pristine again.** `isDirty` is what
both `requireDirty` and the guard that asks before unsaved changes are lost
read, so a form that kept it set after a save would offer Save with nothing left
to save and ask about changes that are already stored. Two things clear it: the
state the save brings back, which fills the form through `values`, and the
`form.reset(values)` a submit handler calls after the mutation resolved. The
General and the Sync page of a Project's Settings, and the Profile, do the
second as well, so the form is pristine the moment the save is through rather
than when its data comes back.

**`keepDirtyValues` keeps a dirty field's value, not its dirtiness.** Every reset
goes through it, the `reset()` above as much as the one `values` runs, because
react-hook-form merges `useForm`'s own `resetOptions` into both. A refetch
therefore never overwrites what somebody is typing, which is what the option is
pinned for, while `isDirty` comes back as `false` either way unless `keepDirty`
is passed as well. That is why a form takes no edit while its own save runs: one
typed in between would stay on screen while the form counted as clean, so Save
would be unavailable and leaving would ask nothing, see
[forms.md](./forms.md#a-form-is-read-only-while-it-saves).

**A reset that has to drop a value passes `{ keepDirtyValues: false }`.** The
Asset pane is the one form that does, because what it holds is not all stored:
Replace file puts the picked path into the form, and the save that carried it to
Core leaves nothing pending. The value it keeps is what the save brought back,
and no edit can be newer, since the form took none while the save ran.

### Mutation Metadata

Every mutation carries both `meta` and `toasts`, and `customMutationOptions` from [`util.ts`](../../src/renderer/queries/util.ts) is what requires them. A `toasts.success` of `null` says a change is its own answer and shows none, which `user.setPreference` and `assets.create` use: the app's words change language in front of the person, and Add Asset creates one Asset per picked file and says once what all of them did, see [error-handling.md](../error-handling.md#expected-errors-handled-in-place). It also adds `throwOnError: true`, so a failure propagates to the nearest error boundary, and logs every mutation with Core:

```typescript
customMutationOptions({
  mutationFn: async () => {
    /* ... */
  },
  meta: {
    method: 'create',
    objectType: 'project',
  },
  toasts: {
    success: (createdProject) => {
      const { name } = createdProject;
      return t`Project ${name} created`;
    },
    error: () => t`Could not create the Project`,
  },
  // ...
});
```

`meta` is what the log records carry: `method` and `objectType` go into the record under the names Core uses for them, so one query finds a mutation across both sources.

`toasts` is what the two notifications say. Each sentence is written for the person in front of the app and read from the message catalog when the toast shows, never built from `meta`, so no toast can read as a method and an object. Both are functions, so a mutation with nothing to name takes no argument and still reads the catalog at the moment the toast shows. `success` is handed the answer, the variables and the mutation's `context`, which is how a name stored per language is read in the language the screen reads it in, see [internationalization.md](./internationalization.md#translating-content-translatecontent) and [error-handling.md](../error-handling.md#handling-expected-errors-in-place).

The wrapper awaits the `onSuccess` it is given, so a mutation resolves only once its own cache updates are done. A caller that awaits `mutateAsync` and then closes a dialog or navigates can rely on what it reads next, and a rejection inside `onSuccess` reaches the mutation rather than becoming an unhandled rejection.

## Cache Management

### Automatic Cache Updates

All mutations in the [`options/`](../../src/renderer/queries/options/) directory include `onSuccess` handlers that automatically update the cache. This ensures the UI reflects changes immediately without requiring refetches.

A query that fetches something another query owns writes its answer there too. `releases.prepare` has to fetch `origin` before it diffs, which `prepare()` itself never does, so it calls `fetchProjectChanges` from [`projectOptions.ts`](../../src/renderer/queries/options/projectOptions.ts) and puts the result into the `['projects', projectId, 'current', 'changes']` cache from its `queryFn`'s `client`. That is the count behind the Project card's Sync, which otherwise refreshes only every three minutes and would stay disabled right after the dialog told the editor to synchronize. It is written only when the call succeeded, and the fetch itself stays outside the shared query. A failure belongs to the dialog, which answers it in place with Try again, while the shared query answers its own as a state line in the Project card.

### The `writeToCache` Helper

Located in [`util.ts`](../../src/renderer/queries/util.ts), this helper writes what one mutation did into the cache: the object's own read, and the list it belongs to.

```typescript
function writeToCache<T extends BaseFile>(
  client: QueryClient,
  keys: {
    read: DataTag<QueryKey, T, unknown>;
    list: DataTag<QueryKey, PaginatedList<T>, unknown>;
  },
  write: CacheWrite<T>
): void;

type CacheWrite<T extends BaseFile> =
  { method: 'create' | 'update'; object: T } | { method: 'delete'; id: string };
```

**Behavior:**

- **A create, an update or a clone:** writes the object into its own read, and into the list in place where the list already holds it, else at the end with the total one up.
- **A delete:** empties the object's own read with that query's own `reset`, and filters the list with the total one down. Writing `undefined` over a read does nothing, because TanStack Query's `setQueryData` ignores it, which left the deleted object in the cache for its own address to show again. It is `reset` rather than `removeQueries`: a query that is removed is built again by the observer a screen that is still open holds, which reads the deleted object from Core once more, while a query that is reset keeps its place with no data and starts no read of its own, so the next read of that address goes to Core. A read of the same object at a commit hash is a key of its own and stays, since the History still reads it.
- **A delete of an object the list does not hold:** leaves the list as it is, rather than adding a row of only an id and counting one up.
- **A list nobody read:** stays unwritten. A list of the one object a write touched is not what Core holds, and the screen that mounts the list next would read it as the whole one.

The keys are the query options' own `queryKey`, which TanStack Query tags with the type of what the query holds, so no caller shapes a key or casts an object.

**Usage in Mutations:**

```typescript
// Create mutation - add to the list
onSuccess: (createdProject, _variables, _result, context) => {
  writeToCache(
    context.client,
    {
      read: projectOptions.read({ id: createdProject.id }).queryKey,
      list: projectOptions.list().queryKey,
    },
    { method: 'create', object: createdProject }
  );
};

// Delete mutation - drop the read and filter the list
onSuccess: (_deletedProject, variables, _result, context) => {
  writeToCache(
    context.client,
    {
      read: projectOptions.read({ id: variables.id }).queryKey,
      list: projectOptions.list().queryKey,
    },
    { method: 'delete', id: variables.id }
  );
};
```

The list the write leaves behind comes from `mergeListWithObject` in [`listMerge.ts`](../../src/renderer/queries/listMerge.ts). It is a module of its own because it imports nothing at run time, so a Node spec drives it without a window, see [Testing](../testing.md).

### Individual Cache Population from Lists

List queries automatically populate individual item caches to avoid redundant fetches:

**Example from project options (see [`options/projectOptions.ts`](../../src/renderer/queries/options/projectOptions.ts)):**

```typescript
list: (props?: ListProjectsProps) =>
  queryOptions({
    queryKey: ['projects', 'list'],
    queryFn: async () => {
      const projects = await window.ipc.core.projects.list(props);

      // Cache each project individually too
      // so we can access them directly without refetching later
      projects.list.forEach((project) => {
        queryClient.setQueryData(['projects', project.id, 'current'], project);
      });

      return projects;
    },
    throwOnError: true,
  });
```

**Benefit:** When navigating to a project detail page after viewing the list, the data is already cached - no loading spinner needed.

### Cache Invalidation Strategies

**Two approaches for cache updates:**

#### 1. Direct Cache Updates (Preferred for CRUD)

Use `writeToCache` for operations where you know exactly what changed:

```typescript
onSuccess: (updatedItem, variables, _result, context) => {
  writeToCache(
    context.client,
    {
      read: itemOptions.read({ id: updatedItem.id }).queryKey,
      list: itemOptions.list().queryKey,
    },
    { method: 'update', object: updatedItem }
  );
};
```

**Pros:** Instant UI updates, no network/IPC calls

**Use for:** create, update, delete, user settings, API start/stop

A Component update is the one mutation that also invalidates. Core cascades a field definition change into every Entry holding the Component, in the same commit, and which Entries those are is Core's to know rather than ours, so `componentOptions.update` drops the whole `['projects', projectId, 'current', 'collections']` subtree and lets it be read again. An Entry's query key sits under its Collection's, which is why it invalidates from `collections` down.

#### 2. Query Invalidation (For Unknown Scope)

Use `invalidateQueries` for operations that may affect multiple caches:

```typescript
onSuccess: async (_data, variables, _result, context) => {
  await context.client.invalidateQueries({
    queryKey: ['projects', variables.id],
    refetchType: 'all', // Refetch all matching queries
  });
};
```

**Pros:** Safe when scope is unknown, handles cascading updates

**Cons:** Triggers refetches (slower), may refetch unnecessary data

**Use for:** synchronize (git pull), setRemoteOriginUrl

### Anti-Patterns to Avoid

**Do not use `router.invalidate()` after mutations:**

```typescript
// Invalidates all queries for the route
const onSave = async (data) => {
  await saveMutation(data);
  await router.invalidate(); // Too broad, redundant
};
```

**Let mutations handle their own cache updates:**

Mutations already have `onSuccess` handlers that update the necessary caches. Using `router.invalidate()` is redundant and invalidates unrelated queries.

## Error Handling

Data loading and mutations lean on the app's error handling defaults:

- `throwOnError: true` is set by default, via `useQueryNoError` for queries and `customMutationOptions` for mutations, so a failure bubbles to the nearest error boundary. For a read that is the pane it was read in, and for everything else the root `ErrorComponent` in [`routes/__root.tsx`](../../src/renderer/routes/__root.tsx). A mutation failure also shows a toast through the global handler.
- All mutations and navigations, and any error that reaches the boundary, are logged through the Core logger via `logToCore` ([`lib/logToCore.ts`](../../src/renderer/lib/logToCore.ts)), which is the renderer's one way to `window.ipc.core.logger`. That is the only sink, and nothing it writes leaves the machine.
- An expected, recoverable Core guard (a `409`/`412` from a normal user action) should not take over the whole view. Such a mutation is built with [`useAppMutation`](../../src/renderer/hooks/useAppMutation.ts) and a `handled` map from `CoreError` type to an in-place handler, never a blanket `throwOnError: false`. The examples in [error-handling.md](../error-handling.md#handling-expected-errors-in-place) show how the app's forms and dialogs do it.
- One query does the same in its own layer. `releases.prepare` catches the `CoreError` types the Release dialog can explain inside its `queryFn` and returns them as a `refused` outcome, re-throwing everything else so its `throwOnError: true` still reaches the boundary. The caught set is the same map the dialog's copy comes from, so the two cannot drift apart.

The full picture, including how `CoreError.type` survives IPC, the step-by-step guide to handling an expected error in place with those worked examples, and exactly where and when things are logged, lives in the dedicated [Error Handling](../error-handling.md) doc.
