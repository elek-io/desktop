# Forms

Forms are the largest surface of this app. Every create, update and view flow the
user has is a form, and they all share one submission model, one submit control,
one way to handle expected errors, and one set of typed field wrappers that carry
the value contracts Core expects.

This document covers that shared layer, which every form uses. Forms whose fields
are generated at runtime from a Collection's field definitions have a second layer
on top, documented in [dynamic-form-field-generation.md](./dynamic-form-field-generation.md).

The shared form components live in [`components/forms/`](../../src/renderer/components/forms/)
(project, collection, component, entry and asset), and the field-definition
authoring engine plus the one field definitions editor both Collection and
Component forms render sit in the same folder. The remaining forms are written inline in their
route, except the two in
[`report-dialog.tsx`](../../src/renderer/components/report-dialog.tsx), which are
reached from the header and from the root error boundary rather than from a route,
and the three account forms in
[`cloud-account-forms.tsx`](../../src/renderer/components/cloud-account-forms.tsx),
which two routes each render, see [routing](./routing.md#the-first-start).
To find every form in the app, `grep -rn "<AppForm" src/renderer`.

Everything the app knows about a single field type lives in that type's own
folder under [`components/fields/`](../../src/renderer/components/fields/),
never here, see
[dynamic-form-field-generation.md](./dynamic-form-field-generation.md).

## Form invariants

Read these before touching any form. Each is enforced (a compile error, a lint
error, or a test), so a change that breaks one fails CI rather than shipping. Why
they exist is in [Why it is built this way](#why-it-is-built-this-way).

- **Every form is an `AppForm`.** It is the only place a `<form>` element is
  written. It owns `noValidate`, the `handleSubmit` wiring, the `id` a detached
  button associates with, `stopPropagation` (so a nested form cannot cross-submit
  its parent), a blocked submit and the guard that asks before unsaved changes
  are lost. A lint rule bans a raw `<form>` anywhere else.
- **A form that cannot be saved says why, and ignores the submit.** While a page
  passes `blockedBy` or `waitingFor`, Save is `aria-disabled` rather than
  `disabled`, so it keeps its place in the tab order, and `AppForm` ignores a
  submit however it was raised, so Enter in a field saves nothing either. A
  reason stands below Save and a wait stands on it, and both can stand at once.
  See [Save's block](#saves-block).
- **A page form that edits something asks before changes are lost.** It passes
  its own title as `unsavedChangesTitle`, and one dialog asks for leaving the
  page, closing the window and quitting alike. The form's own Save never asks,
  nor does a way out the page takes on purpose. See
  [Leaving unsaved changes](#leaving-unsaved-changes).
- **A list keeps the focus inside itself when a row is removed.** Every list
  takes that answer from `useListFocus`, so none moves the focus its own way
  and no removal drops a keyboard user on the page. See
  [Keeping focus after a row is removed](#keeping-focus-after-a-row-is-removed).
- **A form takes no edit while its own save runs.** Every field it draws is
  read-only until the state the save brings back has arrived, so an edit typed
  in between cannot be dropped by the state that arrives. Read-only rather than
  disabled, so the field keeps its focus and its look. See
  [A form is read-only while it saves](#a-form-is-read-only-while-it-saves).
- **Every submit control is a `SubmitButton`.** It sets `type="submit"` and the
  form association structurally, so a submit button can never silently do nothing.
  `SubmitButtonProps` omits `type`, `render`, `form`, `isLoading`, `disabled`
  and `onClick`, so none of them can be passed, and the caller's props are
  spread before the structural ones rather than after. A lint rule bans a
  literal `type="submit"` outside `app-form.tsx`.
- **A failed submit is never silent.** `AppForm` passes `handleSubmit` an
  `onInvalid` that reports any validation error no mounted message covers, and
  routes a rejection thrown after the awaited `onSubmit` to the root error
  boundary. `FormActions` shows a refusal of the whole save that a `handled` map
  put on the form's root, above the button it was pressed on. See
  [When an error has no field to land on](#when-an-error-has-no-field-to-land-on).
- **Every field is an `AppField`.** It is the only thing that draws a label, a
  rule, a warning, a description and an error, and it draws them in shadcn's
  `Field`. A field with no form behind it, the Collection editor's previews,
  uses the same shell through `FieldShell`. `name` is typed against the form
  passed in, so a path that form does not hold is a compile error at the call
  site. See [The field shell](#the-field-shell).
- **A field's rules come from Core, never from a form.** A generated field
  takes them from its field definition, through its type's `rules`, and a
  hand-written field reads them off the Core schema its `AppForm` is given. A
  limit Core sets is therefore never written out in a form. Where no schema can
  answer, `required` is a prop with no default. See
  [What a field says it needs](#what-a-field-says-it-needs).
- **No input carries placeholder text.** A lint rule bans the attribute across
  the renderer, with one exception: a filter keeps its name inside its field,
  through `FilterInput` above a list and `ComboboxInput` inside a popup. See
  [Placeholder text](#placeholder-text).
- **Every field type has a folder, and the registry is exhaustive over Core's
  `FieldType`.** A field type Core adds fails to compile until it has one, and
  nothing outside a type's folder branches on a field type or a value type,
  which a lint rule holds. See
  [dynamic-form-field-generation.md](./dynamic-form-field-generation.md).
- **Every form is built with `useAppForm` and filled through `values`.** A lint
  rule keeps react-hook-form's own `useForm` to that one wrapper and refuses a
  `reset()` inside an effect. See
  [loading-and-updating-data.md](./loading-and-updating-data.md#filling-a-form-from-its-query).
- **The registry emits no native constraint attributes.** No `required` / `min` /
  `max` / `minLength` / `maxLength` reaches an input, and zod through
  react-hook-form is the sole validator. The one exception is the range `Slider`'s
  `min` / `max`, which is its functional value domain. A test asserts a required
  field renders without them. Required-ness still reaches assistive tech through
  `aria-required`, an ARIA state that never blocks submit. A numeric input does
  carry `step="any"`, which is the opposite of a constraint: without it the
  browser steps by whole numbers and marks a decimal as a step mismatch, while
  Core's number Values take any number.
- **By-type `CoreError` handling goes through `useAppMutation`.** Its `handled`
  map is the single source of the "expected" set, never a blanket
  `throwOnError: false`. Unhandled failures reach the root error boundary. See
  [error-handling.md](../error-handling.md).
- **No validator's own words reach a field.** One zod error map words every
  refusal zod raises. A refusal Core worded itself is worded by the field type
  it lands on where that field is a Value, and by the refusals of a Collection's,
  a Component's and a field definition's settings everywhere else, with one
  sentence standing for a refusal nothing knows. An issue code without words
  fails the type check. See
  [The words a refused Value is explained in](#the-words-a-refused-value-is-explained-in).

## Writing a form

Form state lives in the route or component that owns the mutation, not inside
`AppForm`. `AppForm` takes the form object as a prop, so calling `useAppForm` at
the call site is correct and expected.

A form has four parts:

1. A `useAppForm` with a zod resolver built from a Core schema, and `values` and
   `disabled` where it is filled from a query, see
   [loading-and-updating-data.md](./loading-and-updating-data.md#filling-a-form-from-its-query).
2. A mutation, usually `useMutation` with the matching
   [`queryOptions`](../../src/renderer/queries/options/), or `useAppMutation` when
   a specific `CoreError` should be handled on the page.
3. An `id`, from `useId`, shared between the form and its submit button.
4. An `AppForm` wrapping the fields, and a `SubmitButton` inside a `FormActions`.

[`routes/welcome.tsx`](../../src/renderer/routes/welcome.tsx), the first start, is
the smallest complete example: two fields, one mutation, and one button inside
the form's own subtree.

[`routes/projects/create.tsx`](../../src/renderer/routes/projects/create.tsx) is
the same four parts with the button detached into the page head:

```tsx
const createProjectForm = useAppForm<ProjectFormValues>({
  resolver: zodResolver(projectFormSchema),
  defaultValues: newProjectFormValues(),
});
const { mutateAsync: createProject } = useMutation(queryOptions.projects.create);
const formId = useId();
// Why it cannot be saved yet, which both halves below are given, see Save's block.
const blockedBy = emptyFieldsReason(missingProjectValues(createProjectForm.watch()));

const onCreate: SubmitHandler<ProjectFormValues> = async (values) => {
  const newProject = await createProject({ name: values.name, ... });
  await router.navigate({ to: '/projects/$projectId', params: { projectId: newProject.id } });
};

// The submit button, rendered in the Page header (outside the form).
<FormActions form={createProjectForm} id={formId} blockedBy={blockedBy}>
  <SubmitButton Icon={Plus}>Create Project</SubmitButton>
</FormActions>

// The form itself, rendered in the Page body.
<ProjectForm
  schema={projectFormSchema}
  id={formId}
  projectForm={createProjectForm}
  blockedBy={blockedBy}
  unsavedChangesTitle={title}
  onFormSubmit={onCreate}
/>
```

**One form value type per object, whichever page edits it.** Both forms that edit
a Project check against [`projectFormSchema`](../../src/renderer/lib/projectForm.ts),
which is Core's own create schema plus where the Project is kept, so neither of
them views its form as something else. Where it is kept is not a field of a
Project: Core's create takes no remote, so the address goes to
`setRemoteOriginUrl` and the first push to `synchronize`, which is why Create
Project asks for it and the Project's Settings keeps it as it found it and shows
the address on its Sync page instead.

`ProjectForm` renders an [`AppForm`](../../src/renderer/components/ui/app-form.tsx),
which owns the policies that used to be pasted at each call site:

- **`noValidate`** is always set. It is not a prop, so it cannot be forgotten. Zod
  through react-hook-form is the single validator, so the browser's native
  constraint check must never run first and block `handleSubmit`. This is only
  safe because the field layer emits no native constraint attributes, so there is
  nothing for the browser to reject.
- **`handleSubmit`** is always wired.
- **The submit event is always `stopPropagation`d**, so an `AppForm` rendered
  inside another form's React subtree cannot cross-submit its parent. This is not
  theoretical. A Sheet or Dialog is portaled out of the outer form's DOM, but React
  still bubbles the synthetic submit event up the React tree, so a form inside
  a Sheet or a Dialog used to submit the page's form as well.
- **The read-only hold while it saves** is `AppForm`'s own, see [a form is
  read-only while it saves](#a-form-is-read-only-while-it-saves). There is no
  view-only form: a Value that is read rather than edited is no form at all, see
  [a Value that is read rather than edited](#a-value-that-is-read-rather-than-edited),
  and a form that is only still loading carries `disabled`, see
  [loading-and-updating-data.md](./loading-and-updating-data.md#filling-a-form-from-its-query).
- **Everything it draws sits in one `<fieldset>`**, which groups the form's
  fields, and **`fieldsetClassName`** styles it. That prop exists because the
  fieldset sits between the `<form>` and its content, so a caller laying the form
  out cannot reach it, and its default sizing breaks any containment the caller
  set up. The report dialog is the case: `DialogContent` is a three-row grid whose
  middle row scrolls while the footer stays put, and without a
  `flex min-h-0 flex-1 flex-col` fieldset the scroll area is unbounded and the
  footer is pushed off. Style it through this prop rather than working around it
  at the call site, since `AppForm` owns that element.

## Detached submit buttons

A form's primary action usually lives in the head of the pane it stands in, a
`Page` head or one a screen draws itself, or in a dialog or sheet footer, all
outside the `<form>` subtree. That is the normal case, not the exception. An
Entry's Save sits in the editor's own head, beside the button that opens the
History, with the language switch below it, which is why that screen draws its
head rather than taking `Page`'s.

`SubmitButton` is the only submit control. It sets `type="submit"` and associates
back with `form={id}`, the HTML form-association mechanism, so a click in the
header fires a real submit event on the form in the body. The id comes from the
enclosing `FormActions`, else from the enclosing `AppForm`, and from no caller. Because both the `type`
and the association are structural, a submit button can never silently do nothing.

A detached button sits outside the form's provider, so it cannot read `formState`
there. **`FormActions`** bridges that gap. Wrap the header or footer area in
`<FormActions form={form} id={formId}>` and the enclosed `SubmitButton` gets the
form id plus reactive gating:

- **Pending gating is always on.** The button blocks and shows a loading state
  while `isSubmitting` is true, which spans the awaited `mutateAsync` inside the
  submit handler.
- **Dirty gating is opt-in** per form, through `requireDirty` on the button.
  Update forms use it so Save stays blocked until something changes. Create forms
  do not, so the button is available immediately and validation happens on click.
- **A reason the form cannot be saved** comes in through `blockedBy`, and **a
  wait it was given** through `waitingFor`, see [Save's block](#saves-block).
  They are the only things the caller passes in that put words on screen.
- **A refusal of the whole save** is passed in by nobody: `FormActions` reads it
  off the form's root and draws it above the button, see
  [A refusal about no field at all](#when-an-error-has-no-field-to-land-on).

Do not block a submit button to express "the form is invalid". Validation runs
on submit and reports through the field's own error and `aria-invalid`. What
blocks Save is the pending gate, the dirty gate, `blockedBy` and `waitingFor`,
plus a form still filling from its query, see
[loading-and-updating-data.md](./loading-and-updating-data.md#gating-save).

## Save's block

A form that cannot be saved yet says so, rather than letting somebody press Save
and find out. ci's rule is one line under the button in the warning color, which
Save points at, and the button blocked but still reachable.

Both halves are passed the same string, because the button sits outside the
form's own subtree and the two things that have to happen are on either side of
that line:

```tsx
const blockedBy = missing === 0 ? undefined : t`...`;

// In the page header, where Save is.
<FormActions form={form} id={formId} blockedBy={blockedBy}>
  <SubmitButton requireDirty Icon={Check}>Update Article</SubmitButton>
</FormActions>

// In the page body, where the form is.
<EntryForm id={formId} entryForm={form} blockedBy={blockedBy} ... />
```

- **`FormActions` draws the line** below the button, as a `FieldWarning` with the
  id Save names in `aria-describedby`. The line is `aria-hidden`, and a region
  beside it holds the same sentence and announces it, so a reader hears the
  reason once when it appears or changes while the page stands. Both regions of
  this area, the reason's and the wait's, are in the document from the first
  render and hold nothing while there is nothing to say, because a live region
  that arrives with its words is announced by no reader reliably. Neither is
  seen. A form with neither a reason nor a refusal of its last save gains
  nothing on screen here, so every other form's row of buttons is laid out as
  before.
- **`SubmitButton` is `aria-disabled`, never `disabled`.** An `aria-disabled`
  control keeps its place in the tab order, so it can be reached and read out
  together with the reason it points at, which a `disabled` button cannot be.
  That is why the pending and the `requireDirty` gates say it the same way,
  though neither of them has words. The look comes from `aria-disabled:opacity-50`
  in `buttonVariants`, where every variant's hover color and the press animation
  are guarded with `not-aria-disabled:`, so a blocked control does not answer the
  pointer the way an available one does.
- **A wait stands on the button**, which is the one message ci puts there rather
  than below it, and the reason below the button stays free for what a field is
  missing, so both can be read at once. A page passes it as `waitingFor`, to the
  same two halves `blockedBy` goes to, and it blocks the submit the same way.
  What follows from the words sitting on the control itself:
  - **The name is the action word**, the same string before, during and after
    the wait. `SubmitButton` keeps its children in a visually hidden span and
    draws the wait as the visible child with `aria-hidden="true"`, so a reader
    hears "Sign in" rather than a name that counts down and is read out again
    every second. The language switch does the opposite and says its sentence
    beside the code it shows, because that code is the segment's own label,
    which is what WCAG 2.5.3 asks of a name that carries more than its label. A
    wait is no label of the button it stands on, so its words go the other way.
  - **The button points at its own wait** with `aria-describedby`, before the
    reason below it where both stand, so somebody who tabs back mid-wait hears
    the seconds that are left.
  - **The wait is announced once per refusal**, from the polite `role="status"`
    region `FormActions` keeps in the document from its first render. It holds
    the sentence the wait started with rather than the seconds that run down,
    which a region would read out again every second, and it empties when the
    wait ends, so nothing is announced then.
  - **A waiting button keeps its full fill.** `SubmitButton` passes
    `aria-disabled:opacity-100` while it carries a wait, which holds the dim of
    `buttonVariants` off for that one button, because ci's sentence on the
    primary fill reads 2.12:1 dimmed and 5.06:1 without it. The words say that
    the button cannot be pressed, which is what WCAG 1.4.1 asks of a state the
    color alone would say. The search of a Project's sidebar holds the same dim
    off, for the same reason.
- **The click is stopped in `SubmitButton`** and **`AppForm` ignores a blocked
  submit**, because a control that still takes a click still raises one, and
  Enter in a field raises a submit of the form itself. So nothing reaches the
  mutation however the submit arrived, and the validator does not even run: a
  blocked form shows no field error from a press, which is what tells it apart
  from a form that is checked on submit.
- **The words are the page's or its screen's**, never the form layer's. What is
  missing is something only the page or the screen it draws knows, and there
  are three shapes of answer:
  - A form whose fields are generated from field definitions names the language,
    as ci's example does. `missingRequiredValues` in
    [`components/fields/missing-values.ts`](../../src/renderer/components/fields/missing-values.ts)
    answers that per language of the Project, a dynamic field's sections
    included, and each field marks itself through `isMissingValue` beside it,
    which is the one question that count asks per language, see
    [dynamic-form-field-generation.md](./dynamic-form-field-generation.md#a-value-that-holds-nothing).

    **The page reads that count through `useMissingValues`**
    ([`hooks/useMissingValues.ts`](../../src/renderer/hooks/useMissingValues.ts)),
    never by watching the Values itself. It keeps the count as state and sets it
    again only where a number changed, so the page draws itself again when the
    line under Save or a mark on the switch changes rather than on every
    keystroke. A page that watched the Values instead was handed every edit, and
    since nothing below it is memoized it drew every field of the Entry again
    per key: measured on the built app, one keystroke in an Entry of a hundred
    fields cost about 12 ms against under 2 ms in an Entry of three. The count is taken on every change
    of a Value and again whenever what it is counted against changes, because
    the field definitions and the Components a section is built from arrive from
    reads of their own, which no edit follows. That second half is why it
    subscribes rather than using `useWatch`'s `compute`, which recomputes only
    when a Value changes.

  - A form of hand-written fields counts them, since none of them belongs to a
    language. `emptyFieldsReason` in
    [`lib/emptyFields.ts`](../../src/renderer/lib/emptyFields.ts) words that
    once, because the answer is the same wherever such a form stands, and which
    fields a form counts stays the form's own, as `missingProjectValues` is.

  - A screen two pages share answers for both, which is what a Collection's
    settings do for the field its Entries are titled by: the choice is read
    off the field definitions that form holds, so the screen says it and the
    page passes whatever else it knows, see
    [A Collection's settings](#a-collections-settings).

  All three run without a validator, so each is cheap on every change.

## Keeping focus after a row is removed

Every list of rows somebody can remove leaves the focus inside that list rather
than on the page: the row that takes the removed one's place, else the one
before it, else the control that adds one where that control can take the
focus, else the list itself. A focus that falls to the body loses a keyboard
user their place, which the redesign rules out.

[`useListFocus`](../../src/renderer/hooks/useListFocus.ts) holds that one
answer, and every list in a form takes it, so no form moves the focus its own
way.

A row that goes only once Core has deleted what it stood for takes
[`useFocusAfterDelete`](../../src/renderer/hooks/useFocusAfterDelete.ts)
instead, which holds the same order: the Assets grid in
[`routes/projects/$projectId/assets.tsx`](../../src/renderer/routes/projects/$projectId/assets.tsx)
and the list of Entries in
[`components/entry-list.tsx`](../../src/renderer/components/entry-list.tsx).
`useListFocus` cannot answer for either, because it is told how long the list
was while it still holds the row and then waits for it to be drawn shorter,
where a delete comes back a whole navigation later, by which time the row may
already be gone. So that hook keeps where each row last stood, is told which
one went, and places the focus once the list is drawn without it. The screen
that deleted the object says which one it was, through the context its screen
shares with its list, since the pane the delete was pressed in is gone by
then.

A list registers what the focus can land on and says when a row went:

- `rowRef` on every row, one ref for all of them.
- `addRef` on the control that adds a row, where the list has one.
- `listRef` on the list, which is a `role="group"` with `tabIndex={-1}`, named
  by the field's own label or by the heading above it. It is focusable only to
  be focused, so the tab order is unchanged.
- `afterRemoval(at)` from the handler that removes the row, with the place that
  row stood at. No list says which rows stay.

What stands for a row is the row's own element where an editor works inside it,
the row's own Remove where the row is that one control, and the row's own
control over what it shows where the whole row is one:

| List                                                                             | What the focus lands on                                                                                                                   |
| -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| A dynamic field's sections                                                       | The section, a group named "Hero, section 1 of 3"                                                                                         |
| A select's options                                                               | The row, a group named "Option 2 of 2", since the one option Core needs has its Remove switched off and a disabled control takes no focus |
| The Collections, Components, blocks, source fields and file types a field allows | The row's Remove, which says what it takes out of what                                                                                    |
| A reference field's picked Assets and Entries                                    | The row's Remove                                                                                                                          |
| The Project's languages                                                          | The chip's Remove                                                                                                                         |
| A Collection's and a Component's fields                                          | The row, which is one control over the field it shows. A field group's head is a row of its own, which the fields inside it follow        |

What follows from that order:

- **The place is taken once the list draws fewer rows than it did**, from the
  rows it then holds, in the order they stand in the document. So it is a row
  that is there, however many rows the removal took: a markdown field's blocks
  takes Task lists out with Lists, because Core refuses the one without the
  other, and the focus still lands on the row that took their place. What is
  waited on is one row fewer rather than that row's own element going, because
  a list whose rows carry no id of their own is drawn by place, as a select's
  options are, and React hands the pressed row's element to the option that
  takes its place. A list that needs more than one render to be drawn again is
  waited out the same way.
- **The control that adds a row takes the focus only where it could when the
  row went.** A list at its maximum is the case: the removal is what frees that
  control again, so when the row went it was still disabled, or not drawn at
  all as Choose is, and neither is where somebody pressing Remove was.
- **The list itself is the last place.** That is where the focus lands once the
  last row is gone and there is nothing to add from, as a field whose Project
  holds no Component it allows, and where the control that adds one cannot take
  the focus.
- **A removal pressed inside a menu or a dialog takes the popup out of it.**
  Such a popup returns the focus itself once it has closed, and the control it
  would return it to is the one that went with the row. So the field
  definitions' More menu and the dialog that asks before a language goes call
  `afterRemovalOnceClosed` and pass `finalFocus={focus.finalFocus}`, which
  tells the popup to move nothing. A dialog closes after the list was drawn
  again, so the place is taken there and then. A menu inside a pane that goes
  with the row closes while React is still drawing, so the place is left to the
  render that drops the row, the same one every other list waits for.
  Without a removal behind it the popup keeps its own way, which is the control
  it was opened from, so Cancel still goes back to that row's own Remove.

## A form is read-only while it saves

A form that stays open after it saved is filled again from what the save brought
back, and a reset keeps a dirty field's value without its dirtiness, see
[Gating Save](./loading-and-updating-data.md#gating-save). An edit typed while
the save was still on its way would therefore stand on screen with nobody having
saved it, Save unavailable and leaving asking nothing. So the form takes no edit
while its own save runs.

- **`AppForm` publishes it** as `isSaving` on the `AppFormContext`. It is the
  form's own state rather than react-hook-form's `isSubmitting`, which the
  `reset()` a submit handler calls at its end already clears.
- **`AppField` puts `readOnly` on the control props it mints**, the bag each
  control already places on its real control, so an input refuses the keystroke.
  That is one fold rather than a per-type opt-in.
- **A control that is no input reads `readOnly` off the render props** and
  refuses the change itself, because only an input carries the attribute with a
  meaning. Which way it refuses is that control's own:
  - **A role that takes the state says it and locks its Value.** The control
    stays where it is, with its look and its focus. A switch and a checkbox
    ignore the change and say `aria-readonly`, a list of radio buttons and the
    dropdown of a choice take Base UI's own `readOnly`, which locks the Value
    while the popup still opens and can be read, and the markdown box stops
    being editable, says `aria-readonly` and keeps its `tabindex`, so its text
    can still be reached.
  - **Every other control takes no press**, since one that opened and then did
    nothing would say less. That is each button that changes a Value or a
    field, Choose, Replace and Remove on an Asset or an Entry field, Add
    section, Move and Remove on a dynamic field, Add field, the items of the
    More menu beside a chosen field, a date picker and a slug's Generate, plus
    the select of a field's type, the segmented choice of its width and the
    slider, whose `role="slider"` sits on the thumb rather than on the group a
    field's props land on. A row of a Collection's fields opens no settings
    either, since the row is one control over the field it shows.

  The Project's languages were the first case of it: the picker and the remove
  buttons of Languages take no press while the form saves, and the default
  language takes no choice.

- **It lasts as long as the submit handler**, which is until the state the save
  brings back has arrived rather than until Core answered.
  `customMutationOptions` awaits a mutation's own `onSuccess`, so a mutation that
  invalidates resolves once its refetch landed, see
  [Mutation Metadata](./loading-and-updating-data.md#mutation-metadata).
- **Read-only, not disabled.** A read-only input keeps its focus and its look,
  while a disabled control loses the focus of whoever was typing in it and dims.
  That is why no page hands its pending save to the form it draws: a read-only
  form of its own would have greyed the whole form on every save.

[`tests/specs/unsaved-changes.spec.ts`](../../tests/specs/unsaved-changes.spec.ts)
drives it on both pages that stay open after they saved.

## A Value that is read rather than edited

The History shows the change it opens once, read rather than edited: the Entry,
the Asset, the Project, or the settings of the Collection or the Component it
was about. Nothing there is a form: a Value that is read needs no control to
hold it, which is what ci asks for, with the border in the divider color, no
toolbar and no buttons. No form in the app is view-only.

It still goes through the one field shell.
[`components/history/read-field.tsx`](../../src/renderer/components/history/read-field.tsx)
draws `FieldShell` with `hasControl={false}`, which leaves the label without a
`htmlFor`, because a `<label>` cannot be for text and what it names follows it
in reading order anyway. So the label, its rules and the field's geometry are
the ones every other field has, and a field type Core adds needs nothing here.

What a Value reads as is its own field type's answer, `renderValue` from that
type's folder, see
[dynamic-form-field-generation.md](./dynamic-form-field-generation.md). The
History asks for it twice, once per state of the object, and marks the
difference:
[`components/history/value-reading.ts`](../../src/renderer/components/history/value-reading.ts)
compares the two states and
[`lib/valueMarks.ts`](../../src/renderer/lib/valueMarks.ts) builds the runs,
word by word with jsdiff where the type reads as words and as the old Value
beside the new one where it does not, which is that type's own
`readsAsWords`.

- **A type that shows more than text draws its own rows**, which is `ReadRows`
  in its folder. A reference reads as how many it points at, which names
  neither the Asset nor the Entry, so the `asset` and the `entry` folder draw
  the rows their own control draws: the preview or the Collection's icon, what
  it is called, and what the file is or which Collection it is in. Each row is
  read at the commit its own state stood at, so a file replaced since still
  reads as it did then, and a read that fails belongs to the pane the change is
  drawn in, as every other read of it does. Which rows a change shows is
  `markedReferences` in
  [`fields/value-contracts.ts`](../../src/renderer/components/fields/value-contracts.ts),
  one contract for every kind of reference: what went stands struck through
  before what the field holds, with what came underlined.
- **A Value that reads as a key is drawn in the mono font**, which is
  `readsAsKey`. A slug is the one field type that answers it, as its own
  control draws it and as ci's `.val.mono` draws it, and an Asset's own slug is
  read the same way.
- **The stored content decides whether a Value of a field type is marked, not
  the two readings.** A Value replaced by another that reads the same, such as
  one Asset for another, still changed.
- **An Asset's File field is marked by its type and its size**, which is all
  Desktop can read of the file itself: an Asset's sidecar carries no
  fingerprint of its content, so a file replaced by another of the same type
  and byte count leaves the field unmarked. The name, the slug and the
  description beside it are compared as the text they are.
- **A create and a delete mark nothing.** Everything in a created Entry is new,
  and a deleted one is shown as it last stood, which is what ci asks.
- **The language a change is read in lives in the address**, as it does in the
  Entry's own editor, and it opens on the language that changed, see
  [internationalization.md](./internationalization.md#one-language-at-a-time).

### A changed Collection and a changed Component

A changed Collection and a changed Component are their settings, read the same
way: the names, the slugs and the description as read fields, then the fields
they define, each as editors see it.
[`components/history/settings-change.tsx`](../../src/renderer/components/history/settings-change.tsx)
draws both, since the two screens differ only in the lines above their fields,
as their settings do.

- **A text that is no Value of a field type is read as the text it is**, which
  is `textReading` beside `valueReading`, used by the Asset's and the Project's
  change too. A slug reads as the key it is, in the mono font, and a
  Collection's icon as the word editors choose it by, with the icon beside it
  as decoration, the way its own control draws it. The field a Collection
  titles its Entries by reads as that field's own label, and whether the choice
  changed is answered by comparing the two ids rather than the two labels,
  since the label of a field that stayed chosen can change on its own.
- **A field is drawn by the same preview the settings show**, which is
  `FieldDefinitionPreview` with the mark of what happened to it, so a field
  type Core adds shows up here with no extra work, see
  [dynamic-form-field-generation.md](./dynamic-form-field-generation.md#drawing-a-field-from-a-definition).
  [`lib/definitionMarks.ts`](../../src/renderer/lib/definitionMarks.ts) matches
  the two states by id, as Core does, answers what changed through
  `holdsSameContent`, walks a group's members the same way, and answers the
  list the screen draws, with each removed field back in the place it stood in.
- **The change is scrolled to**, which is the first field or text it touched,
  put at the top of the pane with the gap `scroll-mt-3` keeps above it, so a
  change deep in a long list of fields is on screen without anybody scrolling
  for it. It happens once per change rather than once per render, so switching
  the language leaves the pane where it was.
- **The line beside the language switch counts the fields**, as ci's "1 field
  added" does, and it stays below the head while the settings scroll, which is
  `Page`'s `belowHead`. It names every kind this change did and no other, so a
  change that added one field and took one out reads "1 field added, 1 field
  removed" rather than calling two fields changed that carry no such mark. The
  parts are joined the way the language the app is read in joins a list of
  units.

[`tests/specs/history.spec.ts`](../../tests/specs/history.spec.ts) drives it on
screen, [`tests/specs/value-marks.spec.ts`](../../tests/specs/value-marks.spec.ts)
drives the runs of a Value without a window and
[`tests/specs/definition-marks.spec.ts`](../../tests/specs/definition-marks.spec.ts)
the marks of a field the same way.

## A Collection's settings

A Collection's settings are one page with one Save, and the pane of 296 px
beside its fields is part of the same form. The screen is
[`forms/collection-form.tsx`](../../src/renderer/components/forms/collection-form.tsx),
which renders the `<AppForm>` around all of its panes, so the pane beside the
fields edits the same unsaved state the fields do and a detached submit button
is not needed at all.

- **One form, one unsaved state.** `useDefinitionsEditor`
  ([`hooks/useDefinitionsEditor.ts`](../../src/renderer/hooks/useDefinitionsEditor.ts))
  holds the field definitions and which of them is open, and the route hands
  that state to both halves of the editor. A field's settings are that type's
  own `DefinitionEditor` in the pane, with every control bound into the page's
  form, see
  [dynamic-form-field-generation.md](./dynamic-form-field-generation.md#one-form-one-unsaved-state).
- **One language at a time.** The switch above the page sets the language every
  name, every label and every description binds, and it lives in the route's
  search params, as an Entry's does.
- **Save is blocked while a language misses a text.** Core takes a Collection
  only once each of its names, its description and every field's label holds a
  text in every language of the Project, and a field's description either holds
  one in every language or none at all. `useMissingTranslations`
  ([`hooks/useMissingTranslations.ts`](../../src/renderer/hooks/useMissingTranslations.ts))
  counts that, which is what the line below Save and the marks on the switch
  both read, so the two never disagree.
- **A field group is one more row of that list**, with the fields inside it as
  rows of their own. Its head opens the group's own settings, which hold its
  label and its description, and whose More menu holds Move up, Move down and
  Remove field group, taking the fields inside it with it. The settings of a
  field inside a group are that field's own, with the group named beside its
  type, and its More menu moves it within the group, out of the group and away.
  A field of the Collection's own list is offered Move into each group instead.
  Every one of those moves is also a drag, and every drag is one write, see
  [dynamic-form-field-generation.md](./dynamic-form-field-generation.md#one-form-one-unsaved-state).
- **One drag holds the Collection's own list and one list per group.**
  [`components/drag-and-drop.tsx`](../../src/renderer/components/drag-and-drop.tsx)
  opens one `DndContext` with a `SortableContext` for the Collection's own rows
  and one for the fields of each group, plus a drop area inside a group that
  holds no field of its own, which draws no row of its own a drop could land
  on. A drop on a group's head lands before or after the group rather than
  inside it, which is why the head is the row the group registers, as its drop
  target and as what is dragged,
  while the whole of it is what moves. Where the dragged row would land is the
  one thing a drag holds, and the rows are drawn from it: a row that would land
  in another list is drawn in that list, since dnd-kit reads the transform that
  makes a row give way off one `SortableContext` and has no index for either
  side across an edge. The list it is drawn in moves no row by a transform on
  top of that, so the gap stands where the row lands. A group that holds no
  field is the one list a row is not drawn into: it keeps its one sentence
  under the ring, which is the whole of what an empty group shows. Drawing the
  row in there would grow the group's inside to the row's height and close the
  place the row came from above it, so the area and the row after the group
  each end up under the pointer in the other's layout, and the drag's two
  answers write each other until React gives up. What that costs is the
  transforms: while such a landing stands no row of the dragged row's own list
  moves, the lifted row included, since dnd-kit has no index for that area in
  that `SortableContext`. Which landing a drag holds is read off the row it is
  over again only once the person has moved the drag through the list, because
  drawing a row where it would land moves the rows it lands among and so hands
  dnd-kit another row to be over, and the place after a group and the inside of
  one sit near enough that each layout names the other. The two sensors measure
  that move differently: a pointer moves the drag by the translate alone, so it
  is read against dnd-kit's own collision box for the drag, while a key moves it
  by translating the row or by scrolling the pane under a standing box, so it is
  read against the row's place plus dnd-kit's own drag delta, which carries that
  scroll. Both stand still while the rows are redrawn under them. What makes
  them name each other is the measuring: dnd-kit's `getClientRect` inverts an
  element's own transform alone, so a drop area inside a row that gives way is
  measured through that row's transform while the rows it competes with are
  measured at rest, which no collision metric or coordinate getter can answer.
  The landing a drag holds is therefore the one truth: it is what the ring
  marks, what the announcement of the drop says and what the drop writes, and a
  drag that holds none has its row in its own list, where dnd-kit's own `over`
  is the place.
  Nothing is written until the drop, so Escape changes nothing, and
  every word the drag says comes from the message catalog: what it picked up,
  where that would land, by label and place, and how to move it from the
  keyboard. An arrow key steps one row, and the pane scrolls along at once
  rather than smoothly where that step would take the row outside its view, so
  every key is spent on a step, including the step out of a group that holds no
  field and on to the place after it. The rows give way in dnd-kit's own 200
  ms, and stand where they end up
  at once where less motion was asked for:
  `DraggableComponent` hands `useSortable` no transition while
  `usePrefersReducedMotion`
  ([`hooks/usePrefersReducedMotion.ts`](../../src/renderer/hooks/usePrefersReducedMotion.ts))
  matches, since the style that moves a row is one dnd-kit writes inline.
- **Save is blocked too while no field of the Collection titles its Entries.**
  Core takes no Collection without that choice, so the form says why beside the
  control and below Save, and that reason comes first, see
  [dynamic-form-field-generation.md](./dynamic-form-field-generation.md#the-field-that-titles-an-entry).
  It is the one reason the screen holds rather than the page, because the
  choice is read off the field definitions the form itself holds, and the page
  passes whatever else it knows through `blockedBy` as before.

### A Component's settings

A Component's settings are the same screen with the same parts, in
[`forms/component-form.tsx`](../../src/renderer/components/forms/component-form.tsx):
one `<AppForm>` around its panes, one Save, one language switch, the leave
guard, and the pane of 296 px for the chosen field. It differs from a
Collection's in three ways, each of them the screen's own rather than the
form layer's.

- **It stands beside the list of Components**, which the layout route
  [`components.tsx`](../../src/renderer/routes/projects/$projectId/components.tsx)
  draws, so a Component is chosen and opened without leaving the screen. Its
  panes are therefore children of the form rather than siblings of that list,
  which is what the divider in
  [theming-and-styling.md](./theming-and-styling.md#the-window-the-ground-the-panel-and-its-panes)
  is about.
- **Save keeps the page**, with the Component still chosen, so the form is made
  pristine again with what went in, as a Project's General settings do. A
  Collection's settings are a page of their own and leave for the Collection
  instead.
- **One name and one slug**, where a Collection has two of each, and no field
  of a Component can be unique, see
  [dynamic-form-field-generation.md](./dynamic-form-field-generation.md#components).

## A slug that follows a name

Core never derives a slug from a name, so the suggestion is Desktop's to make.
[`useSlugFollowingName`](../../src/renderer/hooks/useSlugFollowingName.ts) is the
one answer for every slug nobody has to type: it writes Core's own `slug()` of
the name into the slug field while that field still holds what the name put
there, and stops for good once somebody writes their own.

- A field definition's slug follows its label, in
  [`forms/field-definition-editor.tsx`](../../src/renderer/components/forms/field-definition-editor.tsx),
  which is how a new field gets a key without being asked for one.
- A picked file's slug follows its Name in the rows that add Assets, below.
- A stored object's slug follows nothing: a field definition that came with
  one passes `null`, and an Asset's own pane calls the hook not at all. So
  renaming an Asset leaves the address of its file where it is until the editor
  moves it.

## Adding several Assets at once

Add Asset takes several files from the system's file dialog, through
`'multiSelections'`, and asks for the name, the slug and the description Core
requires of each before any of them is stored.
[`useAddAssets`](../../src/renderer/hooks/useAddAssets.ts) is the form behind
that and [`forms/asset-rows.tsx`](../../src/renderer/components/forms/asset-rows.tsx)
draws it, so the pane on the Assets screen and the Asset picker's own dialog
ask for the same three things in the same words.

- **One row per picked file**, as a `useFieldArray` over Core's own create
  schema, once per row. So each row's rules and each refusal of one come off the
  schema of the call that row becomes, and the row is the props of that call.
- **The rows are filled from the picked files through `values`**, as every form
  is filled, and this is the one form that turns `keepDirtyValues` off. A
  second pick is another set of files, so a name typed for the third of three
  would land on a file nobody typed it for, and a shorter pick would leave a
  row behind with no file at all. Nothing but a pick fills these rows, so there
  is no refetch to lose anything to.
- **Each row is created in turn**, one commit each, so what Core refuses stops
  that row alone. The rows Core took are Assets and leave the list, a refused
  one keeps what was typed, and the first Slug of a slug another Asset holds
  takes the focus. Nothing else removes a row, so this list answers the focus
  itself rather than through `useListFocus`.
- **Every row that was not added says why below itself.** A slug another Asset
  holds is the one refusal a field of the row is wrong about, so it stands
  below that row's own Slug. Everything else is about the file, so it stands on
  the row's `filePath`, which `AssetRowRefusal` draws below the file's own name:
  a file that left the disk between the pick and the add, a Project sitting off
  the branch Core writes to, an Asset of the Project that does not read, and a
  kind of file Core does not know. Each one is worded through `refusalMessage`,
  so the row says the cause Core named rather than every cause its type could
  stand for, see [error-handling.md](../error-handling.md).
- **Every `CoreError` type is answered in the loop**, rather than by the
  mutation, which is the second deliberate departure from the recipe in
  [error-handling.md](../error-handling.md#the-second-exception-one-press-one-create-per-picked-file)
  and is documented there. One mutation runs every row, so its error state is
  the last call's: a type left to the boundary reached it only where the last
  row raised it, and the same unreadable file was swallowed in the middle of the
  rows.
- **One toast says how many were added**, which is why
  [`assetOptions.create`](../../src/renderer/queries/options/assetOptions.ts)
  raises none of its own, and no row's failure reaches a toast either. How many
  rows were not added stands once above the button, in the same line a refusal
  about no field at all stands in, and it goes with the next press.
- **The button says what it will do**, such as Add 3 Assets, and the rows scroll
  between the head and it: the pane pins it below its own scroll area and the
  dialog puts it in its footer, through the detached submit above.

## The words a refused Value is explained in

Core's schemas stay the only judge of what is valid. What a field shows is not
their English: zod writes "Too small: expected string to have >=3 characters",
which names a type, a comparison sign and an internal measure, none of which an
editor asked about.

[`lib/refusedValueText.ts`](../../src/renderer/lib/refusedValueText.ts) holds one
sentence per zod issue code, keyed by the code and by what the code measures: a
length for text, a count for a list, the number itself for a number, and the
format a field type asks of its text.
[`app.tsx`](../../src/renderer/app.tsx) installs it once as zod's global
`customError`, which reaches every schema the renderer parses with, Core's
generated ones included, because the renderer loads one copy of zod. Each
sentence is read from the message catalog at the moment an issue is raised, so a
change of language reaches the next refusal. `RefusalWords` is a mapped type
over zod's own union of codes, so a code zod adds fails to compile until it has
words, which `refusal-words.spec.ts` drives with a probe.

One refusal the map cannot reach: zod lets a message that arrives with an issue
outrank every error map, and Core raises several of its own with their own
English. Those are worded by the field type they land on, through
`FieldTypeModule.coreRefusalText`, which `FieldFromDefinition` passes to
`AppField` and `AppField` applies to the message it shows where that message
arrives under zod's `custom` code, at the field's own path or below it. Core gives them no code, so a module matches the opening of the text,
which [`components/fields/core-refusals.ts`](../../src/renderer/components/fields/core-refusals.ts)
holds in one place. A refusal no module knows gets one sentence of its own, so a
message a Core release rewords falls to that rather than showing Core's English
in the field.
`refusal-words.spec.ts` triggers each of them against the installed Core, so a
reword fails there instead, and `entries.spec.ts` drives one of each type
through a field and reads what that field says.

The map is global, so a refusal zod raises reads the same under a hand-written
field as under a generated one. A refusal Core worded itself is the one that
needs a second answer, and a field gets it either way:
[`lib/settingsRefusals.ts`](../../src/renderer/lib/settingsRefusals.ts) words
the refusals Core writes for a Collection, a Component and a field definition,
matched by the part of their text that stays the same, and
`shownRefusalText` reads it for any field that passes no `coreRefusalText` of
its own. So a slug Core keeps for itself, a slug two fields share, a minimum
above a maximum, a Default Value outside a field's own bounds and a type a
Component cannot hold all read as sentences an editor uses, and a refusal
neither table knows falls to the one sentence for a refusal nothing has words
for. `FieldSubtreeError` words what it renders through the same function, since
a refusal of the field definitions array lands there rather than on a field.

## When an error has no field to land on

A form is only honest if pressing Save either saves or says why not. Two paths
used to end nowhere, and `AppForm` closes both. On an Entry with more than one
language a refusal lands on the language's own field, which the form only draws
while that language is the one on screen, so the switch above the fields marks
the language it sits in and says so for a screen reader, see
[internationalization.md](./internationalization.md#one-language-at-a-time).
A Collection's and a Component's settings edit one language at a time the same
way, through the switch above the page: every name, every label and every
description binds the language that switch shows, so a refusal in another
language is marked on that language rather than on a field nobody is looking at.

**A validation error with no mounted message.** zod validates the whole form
value, so an error can land on a path that no field renders. The field
definitions editor is the standing case: its `fieldDefinitions` array is one
`Controller`-bound value drawn as previews, so a Core refinement reporting
`fieldDefinitions.0.label.de` had no field message to appear in and no input to
focus. Save simply did nothing.

`AppForm` now passes `handleSubmit` an `onInvalid`. Every component that renders
messages claims the paths it covers through `useErrorTarget(name)` (`AppField`
claims its own path, and a generated field claims the whole Value above the
language it draws, because the switch above the fields marks a language nobody
is looking at). On a failed submit
`AppForm` flattens `formState.errors`, subtracts everything a claimed path
covers, and says one sentence in a focused `role="alert"` at the top of the form
where anything is left, plus an error through Core's logger so it is loud in a
dev run.

**The sentence carries no path, and the log record carries every one of them.**
An internal path says nothing to the person reading it, while it is the one
thing of use to whoever has to fix the bug behind it, and that is the log file.
`FieldSubtreeError` follows the same rule: it renders each message and not the
path it sits at. That surface is a backstop for a bug, not a design: an error
that reaches it should get a real home.

Giving one a real home is what `FieldSubtreeError` is for. Point it at a value
that is bound as a single `Controller` but rendered as something else, and it
renders every message at or below that path and claims the subtree:

```tsx
<FieldSubtreeError form={form} name="fieldDefinitions" />
```

An `AppField` cannot serve there, because the field definitions are drawn as
previews rather than as one field, so there is no field shell for a message to
sit in, and a refinement on the array reports several at once.

**A field shows a refusal of a part of its own Value.** `AppField` reads the
errors at its path and below it and shows the first one, because Core measures a
part of a Value where the Value is a tree or a list: the blocks of a markdown
field land on `content.en.children` and one reference of an Entry field on
`content.en.0`, neither of which is the path the field binds. Before that they
sat where nothing read them, so Save did nothing and no field said why.
[`lib/formErrors.ts`](../../src/renderer/lib/formErrors.ts) holds the rule, and
`@hookform/resolvers`' `root` needs no case of its own: an error reported on an
array itself moves under `root` as soon as any path inside that array is a
registered field name, which a dynamic field's sections are the moment one has
been mounted, and `root` is then a key below the field like any other.

**A nested error marks only the field it belongs to.** What a field leaves alone
is a message an error target mounted below it renders, so a required field left
empty inside a section is answered by that field and the dynamic field around it
says nothing, since pointing at the list of sections would not say which field
to fill. [`entries.spec.ts`](../../tests/specs/entries.spec.ts) drives both
halves of that.

The UX follows the rest of the app: nothing is blocked to express "invalid",
validation runs on the submit click, and the error appears then. What does block
Save is a reason the page gives it, which is on screen before anything is
pressed, see [Save's block](#saves-block).

**A refusal about no field at all.** A `handled` map can answer a refusal that
is about nothing in the form: Core refuses every write of a Project whose
working tree sits off `draft` with the cause `not_on_draft`, and no field is
wrong about that. Such a handler calls `setError('root', ...)`, and
`FormActions` draws it as one line in the error color with `role="alert"` and
without a box, which is how ci draws a submit that failed.

**It stands above the button that was pressed**, which is where ci's Messages
table puts a failed submit, and `FormActions` is the one place every form has
there: Save sits in a page head, a dialog or a sheet footer wherever a screen
holds it, see [Detached submit buttons](#detached-submit-buttons). A page head
stays on screen while the form below it scrolls, so the line is read where the
editor pressed Save even on a form taller than its pane, which the line at the
top of the form was not. It takes no margin of its own and wraps inside the
column `FormActions` draws, so it keeps that area's edge, and its width is
capped, so a head wide enough for both keeps its title beside it. In the
narrowest head the app has, an Entry's editor at ci's smallest window with the
list and the History beside it, the title truncates away while the line stands,
and the breadcrumb above the panes still names the Entry. Focus stays on Save, since the same press saves
once the Project is back, and `role="alert"` is what announces the line where it
stands. One hook words it for every form, see
[Handling submit errors by type](#handling-submit-errors-by-type).

**The line stands in a box that is no box.** `FormActions` draws one box
whatever it has to say, and that box carries `display: contents` while it says
nothing, so the row of buttons every other form renders there is laid out by
the area around it exactly as before. It stands either way because a button
that is taken out of the document and put back loses the focus, and a dialog
answers a focus lost inside it by taking it to itself: the rows that add
Assets say how many were not added in this line and put the focus on the first
refused Slug in the same press, see
[Adding several Assets at once](#adding-several-assets-at-once).

react-hook-form clears the root on the next submit on its own: `handleSubmit`
replaces `formState.errors` with what the resolver reported, which never holds a
`root`. So the line goes the moment the next submit runs, and the `onInvalid`
above never sees it, which is why it is no "error with no field to land on"
either. [`form-errors.spec.ts`](../../tests/specs/form-errors.spec.ts) drives
both.

**A rejection thrown after the awaited `onSubmit`.** `handleSubmit` re-throws
whatever `onSubmit` rejected with, after awaiting it. By then the submit event is
long over, so a floated call left an unhandled rejection that reached no React
boundary. `AppForm` catches it and re-throws it during render, where the root
error boundary takes it.

This does not disturb the `useAppMutation` recipe below, whose `catch` sits
inside `onSubmit`: a handled `CoreError` never rejects out of the handler, so it
stays in place. What reaches the boundary is what nothing chose to handle.

## Handling submit errors by type

A form's `onSubmit` awaits a TanStack Query mutation. Most failures should reach
the root error boundary, but some expected `CoreError` types should be handled in
place instead of taking over the screen. An Entry whose Value another Entry
already holds is the canonical case.

[`useAppMutation`](../../src/renderer/hooks/useAppMutation.ts) is the single home
for that. Pass a `handled` map from `CoreError` type to an in-place handler. The
hook derives both the mutation's `throwOnError` predicate (false only for the
handled types) and its `onError` (suppressed for the handled types, delegated to
the wrapped options for every other) from that one map, so the predicate and the
dispatch can never drift. It returns a `handleError(error)` to call from the
`catch` of `await mutateAsync(...)`:

```tsx
const refusals = useEntryRefusals(createEntryForm);
const { mutateAsync, handleError } = useAppMutation(queryOptions.entries.create, {
  handled: refusals,
});

try {
  await mutateAsync(props);
  await router.navigate({ ... });
} catch (error) {
  handleError(error);
}
```

Keep the success path inside the `try`, so a handled failure skips it. Every other
failure still propagates to the boundary. Never opt a whole mutation out with a
blanket `throwOnError: false`. The full recipe, including how to map a type to
user-facing copy, is in [error-handling.md](../error-handling.md).

**A refusal that belongs on a field is marked on it, with `setError`.** An
Entry's two forms share one map,
[`useEntryRefusals`](../../src/renderer/hooks/useEntryRefusals.ts), so both
answer the same refusals the same way, and the Value another Entry holds, a
reference that points at nothing and an Asset of a type the field does not take
each land below their own field, in their section and their language. That is
where ci's Messages table puts a field that is wrong, and it replaced the dialog
both forms used to open.

**Every save answers the refusal that is about the Project rather than the
form.** [`useSaveRefusals`](../../src/renderer/hooks/useSaveRefusals.ts) is the
one map for it, and every form's save spreads it into its own `handled`:

```tsx
const saveRefusals = useSaveRefusals(form);
const { mutateAsync, handleError } = useAppMutation(
  queryOptions.entries.update,
  {
    handled: { ...saveRefusals, ...refusals },
  }
);
```

It answers a `PreconditionFailed` whose cause is `not_on_draft` on the form's
root and throws every other cause on, so a read-only Core or a provisioned copy
still reaches the root error boundary. One sentence for every save is what makes
an Entry, a Collection's and a Component's settings, an Asset and a Project's
settings read the same way, see
[A refusal about no field at all](#when-an-error-has-no-field-to-land-on). The
rows that add Assets do not spread it in: one press there is one create per
picked file, so each row says the cause on itself and the line above the button
counts them, see
[Adding several Assets at once](#adding-several-assets-at-once).

**A handler whose refusal names no place in this form throws the error on.** The
same `Conflict` Core raises for a taken Value also stands for refusals that name
nothing a form holds, and a `BadRequest` does too. A place is the field, the
sections around it and its language together, so a refusal on a field the
Collection no longer has, on a section somebody removed while the save was in
flight, or on a language the form holds no slot for is each one of these. The
handler runs inside the submit's `catch`, so throwing there leaves
`handleSubmit` rejecting, which `AppForm` re-throws during render and the root
error boundary takes, see
[When an error has no field to land on](#when-an-error-has-no-field-to-land-on).
Swallowing it instead would leave a save that said nothing and wrote nothing to
the log.

Most forms do not need this. A plain `useMutation` sends every failure to the
boundary, which is the right default.

## Leaving unsaved changes

A page form that edits something asks before what was typed into it is lost:
leaving the page, closing the window, or quitting the app. It is one question in
one dialog, "Discard your changes to \<title\>?", with Keep editing as a ghost
button and a red Discard, which is the pair ci draws for an answer that cannot be
taken back. Dismissing the dialog any other way keeps editing.

A page opts in by passing its own title:

```tsx
<AppForm form={form} onSubmit={onSave} unsavedChangesTitle={title}>
```

Every page form that edits something does: the Entry, a Collection's settings, a
Component, the General and the Sync page of a Project's Settings, and the
Profile. A
form that passes no title asks nothing, which is every dialog, sheet and create
form.

**The parts**

| Where                                                                               | What it does                                                                                                                                                                                       |
| ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AppForm`                                                                           | Owns the guard per form: `useBlocker` with `withResolver`, and the claim that this page holds something unsaved while it is dirty                                                                  |
| [`UnsavedChangesProvider`](../../src/renderer/providers/UnsavedChangesProvider.tsx) | Mounted above the route in `__root.tsx`. Holds the dirty forms by their page's title, renders the one dialog, tells the main process whether anything is unsaved, and answers the question it asks |
| [`lib/leaveGuard.ts`](../../src/renderer/lib/leaveGuard.ts)                         | Which navigations count as leaving the page                                                                                                                                                        |
| [`KeptFormsProvider`](../../src/renderer/providers/KeptFormsProvider.tsx)           | Mounted above the route too. Holds what a page keeps for itself across the one way out that comes back to it                                                                                       |
| `src/main/index.ts`                                                                 | Holds the window's own `close` while the renderer says something is unsaved, and closes or quits once Discard is pressed                                                                           |

**What does not ask**

- **The form's own Save.** `AppForm` sets a ref before it submits and the guard
  reads it when the router asks, because the navigation a submit ends in happens
  inside the awaited handler, before React has rendered `isSubmitting`.
- **A way out the page takes on purpose**, such as Delete. Those navigations pass
  TanStack Router's own `ignoreBlocker: true`, since the page and everything
  typed into it are gone either way.
- **A link that comes back**, which is the link to an Entry in [the dialog of a
  refused field definition change](./dynamic-form-field-generation.md#the-dialog-of-a-refused-field-definition-change).
  Following it keeps the settings rather than losing them, so there is nothing to
  ask about: the page hands its own unsaved state to
  [`KeptFormsProvider`](../../src/renderer/providers/KeptFormsProvider.tsx)
  through `useKeptForm` before the link is followed, and fills from it instead of
  from its query when it comes back, with `resetOptions: { keepDefaultValues: true }`
  so it comes back holding unsaved changes: Save is there to press and leaving any
  other way asks again. The store sits above the route, because the page that
  keeps something is unmounted the moment the link is followed, and what comes
  back is dropped as soon as the page holds it, so it is handed over once. What
  is kept is kept per page, under the page's own address without its search
  params, which no page writes out itself. The address carries the Project, so
  the same Collection or Component in another Project is another page: it opens
  on what is stored there, and what the first Project kept stays kept for it. A
  page that was left by the link and never came back leaves what it kept in the
  store, and the next visit to it opens on that however it was reached: the way
  back through the app is as much a way back as the one the link went, so nothing
  drops a draft on the first step of it. Nothing is persisted, so a reload or a
  closed window keeps nothing, which is what the question before closing the
  window is for.
- **A change of nothing but the search params.** The router runs its blockers on
  every push and replace, and a form keeps the language it edits in the search
  params, so `isLeavingThePage` compares the route rather than the address.
- **A reload.** It is not a close, so nothing holds it, which is what lets the
  error screen's Reload work and what most of the suite arranges a route with.

**Why the main process holds the close**

A renderer cannot stop its own window from closing, and a native box could draw
neither ci's buttons nor the page's name. So the window's `close` event is held
in the main process while the renderer says there is something unsaved, over
`electron:window:setUnsavedChanges`, and the renderer is asked for the question
over `electron:window:askBeforeClose`. It answers `discard` or `keep` over
`electron:window:answerClose`, and on `discard` the main process closes the
window the answer came from, or quits where a quit is what was closing it.

Three things follow from holding `close` rather than the document's
`beforeunload`:

- **TanStack Router's `enableBeforeUnload` stays off.** `close` is emitted before
  the document's unload events, so a `beforeunload` that cancels would stop the
  close again after the main process let it through, and with no
  `will-prevent-unload` handler nobody would be told. The window would silently
  stay open.
- **A close is only ever held on the renderer's own claim**, which only a living
  renderer makes and which it withdraws when it unmounts. A crashed renderer can
  show no question, so `webContents.isCrashed()` holds nothing either, and a
  fresh document starts with nothing unsaved.
- **A test that leaves a form changed needs a teardown that destroys the window**,
  since a held close cannot be answered by one. The `electronApp` fixture and
  `relaunchApp` both go through `closeApp`, which destroys every window before it
  closes the app.

## Form typing

Core's generated entry and collection schemas transform a loose input into a
strict `*Props` output (their `values` is a `z.pipe`, and Collections carry
recursive mdast), so their `z.input` differs from their `z.output`. Two rules
follow:

- **Do not pass an explicit `useAppForm<...>()` generic** when the resolver comes
  from a generated or recursive Core schema. Let react-hook-form infer from
  `zodResolver(schema)`: the form values become the schema input and
  `handleSubmit` yields the typed output. What breaks is passing the `*Props`
  output type as the sole generic, which makes the resolver unassignable and, for
  the recursive Collection schema, produces a "two unrelated types" error. A
  static schema like `createProjectSchema` has no such divergence, so
  `useAppForm<CreateProjectProps>` is fine there.
- **A shared form body that stays generic is generic over the schema input
  shape**, not the `*Props` union, so a concrete caller, a create or an update,
  is assignable without variance errors. It takes
  `UseFormReturn<TFieldValues, unknown, TTransformedValues>`. A body that serves
  one object is concrete over that object's values instead, which is what checks
  the names it binds, see below.

### Resolve against Core's language-aware schema, not the wire schema

Core exports two flavours of each Collection/Component/Entry schema. The bare
one (`updateCollectionSchema`) is the wire schema, where
`partialTranslatableStringSchema` makes every language key optional. The
language-aware factory (`getUpdateCollectionSchemaFromLanguages(languages)` and
its create/component/entry siblings, from Core's `strictEntitySchema.ts`) adds
the rule Core enforces on the way in: a non-empty string for every Project
language.

Resolve a form against the factory, not the wire schema, so client validation
matches what Core will accept. The gap the wire schema leaves open is real: a
Collection written when the Project had one language has no key for a language
added later, and the wire schema permits that while Core rejects it. The factory
flags the missing language on its own field (Core reports the nested path, e.g.
`fieldDefinitions.0.fieldDefinitions.1.label.de`, since 0.22.0).

Build the schema each render from the loaded Project's languages, falling back
to an empty set until it loads, exactly as the Entry routes do:

```typescript
const schema =
  isReadingProject === false
    ? getCreateCollectionSchemaFromLanguages(
        project.settings.language.supported
      )
    : getCreateCollectionSchemaFromLanguages([]);
const form = useAppForm({ resolver: zodResolver(schema) /* ... */ });
```

A Collection's and a Component's settings resolve against the create factory on
both of their routes, since the id of the one being changed goes with the save
rather than into a field.

This keeps Core the single source of truth: the form needs no compensating
pre-seed and no refinement of its own.

No form views its form as something else. The whole-form laundering cast is a
lint error everywhere, with no exemption left.

**A shared form body is concrete over one values type.** `ProjectForm` takes a
`UseFormReturn<ProjectFormValues>`, where `ProjectFormValues` is every key of a
Project a person edits. An update carries the Project's id beside the save
rather than in a field, so the create and the update form are the same shape and
check against the same Core schema. A Collection's and a Component's settings
are built that way too:
[`forms/collection-form.tsx`](../../src/renderer/components/forms/collection-form.tsx)
takes a `UseFormReturn<CollectionSettingsValues, unknown, CreateCollectionProps>`
and
[`forms/component-form.tsx`](../../src/renderer/components/forms/component-form.tsx)
the Component's equivalent. Each exports its values type beside its form as the
input of Core's own create factory, such as
`z.input<ReturnType<typeof getCreateCollectionSchemaFromLanguages>>`, so every
name the body binds is written out literally and a misspelled one is a compile
error on the line that writes it.
[`tests/specs/form-typing.spec.ts`](../../tests/specs/form-typing.spec.ts) drives
that with a copy of each body that misspells a plain name, a name written per
language and the name it hands on to the list of fields.

Both routes that change one resolve against that same create factory and add the
id from the route param at submit. Core's update schema is its create schema plus
`id`, `resolutions` and `acceptedContentLoss`, and it layers the same refinement,
so nothing the screen edits is checked any differently, while the dialog of a
refused change adds the other two keys at submit, see
[a changed Collection and a changed Component](#a-changed-collection-and-a-changed-component).

**A body that stays generic over its caller's values takes every path in from
that caller**, where the form type is concrete and a path the form does not
hold is a compile error at the call site. `FieldDefinitionsList` and
`useDefinitionsEditor` take the path the field definitions sit at, and
`AssetForm` and the report dialog's `ContactFields` the paths of the fields they
draw. None of them constrains its `TFieldValues` to a shape holding
`fieldDefinitions`, although two of them read exactly that key: a generated Core
schema's **input** type for the array is not `FieldDefinitionOrGroup[]` itself,
so such a constraint rejects every real caller.

**One asserted path is left in these settings**, in `definitionPath`
([`hooks/useDefinitionsEditor.ts`](../../src/renderer/hooks/useDefinitionsEditor.ts)),
which is where a field's own settings bind a path inside that array: they address
the row they edit by its index, which no literal path can name. The key beside
that prefix is typed rather than asserted, as `DefinitionKey<FieldType>`, so a
key no field definition holds is a compile error where it is written.
`FieldDefinitionEditor`'s `path` and `set`, the two keys `changeType` writes back
and `DefinitionTexts`, which a field group's settings draw as well, all go
through that one helper, since a group's label and description are two of a field
definition's own keys.

**An Entry's form cannot be made concrete the same way.** Core's generated entry
schema types the Values as an object keyed by field slug, with an index signature
rather than a key per field, so even over the input of that very schema
react-hook-form reduces the paths below the Values to `` `values.${string}` ``:
`values.<a slug nothing holds>.content` is as much a path of it as a slug the
Collection defines, while a name misspelled above the Values is refused. A
misspelled slug there is therefore no compile error, which is why `EntryForm`
asserts the one line that names a Value's path and why every field of an Entry is
generated from the field definitions Core stored rather than written out by
hand.

A cast that only erases the third generic needs none either. `EntryForm` used to
carry one, because `FieldFromDefinition` declared its `form` as
`UseFormReturn<TFieldValues>`. Carrying a defaulted
`TTransformedValues extends FieldValues = TFieldValues` through
`FieldFromDefinition` and `AppField` removed the need for it, and the generic is
never read, since only `control` and `formState.errors` are used and both are
typed by `TFieldValues` alone.

## The field shell

Every field of every form is one `AppField`
([`components/ui/app-form.tsx`](../../src/renderer/components/ui/app-form.tsx)):
react-hook-form's `Controller` drawn in the one shell. Nothing else in the app
draws a label, a rule, a warning, a description or an error.

```tsx
<AppField
  form={assetForm}
  name="name"
  label={<Trans>Name</Trans>}
  description={<Trans>What this Asset is called in your Project.</Trans>}
>
  {({ field, controlProps }) => (
    <TextControl field={field} type="text" {...controlProps} />
  )}
</AppField>
```

- **The shell is shadcn's `Field`**, holding the label with the field's rules at
  its top right, then the control, the warning, the description and the error,
  which is the order ci draws a field in. `orientation="horizontal"` puts the
  words beside the control instead, which is what the switches of the field
  definition forms are.
- **It mints its own ids** with `useId` and hands them to the control through
  `controlProps`, so the label's `htmlFor` names the real focusable element by
  construction rather than by a caller remembering to wire it.
- **`aria-describedby` names only the parts that are on screen**, in the order
  they stand in: the rules, the warning, the Value to translate from, the
  description, the error. A field with none of them says nothing, instead of
  pointing at elements that are not there. `aria-invalid` is always said, since
  a control that was valid and then is not has to change rather than gain the
  state.
- **A warned field takes the warning border and surface on its control**, which
  ci draws on the input of a Value a language is still missing. The shell puts
  those classes into `controlProps.className` wherever it draws a warning, so
  the look and the words always arrive together and the color is never the only
  thing that says it.
- **`translateFrom` is the same Value in another language**, which stands below
  the warning in the muted small role, as "In English: ...". It is what somebody
  translating reads from, and it is only ever shown below a Value that is
  missing, see
  [dynamic-form-field-generation.md](./dynamic-form-field-generation.md#the-path-a-value-is-bound-to).
- **`name` is typed against the form that is passed in.** A path the form does
  not hold is a compile error at the call site. A shared form body that stays
  generic over its caller's values takes its paths in from that caller, see
  [Form typing](#form-typing). It asserts only a path it builds from a slug or
  an index, such as `EntryForm`'s path of each Value, and then only the name
  (`as FieldPath<T>`), never the whole form.
- **The error it shows is the first one at its own path or below it** that no
  error target mounted deeper renders, see
  [When an error has no field to land on](#when-an-error-has-no-field-to-land-on).
  It claims its path as an error target whether a message is on screen or not,
  so `AppForm`'s backstop never reports an error this field would show.
- **The words of the error sit in a paragraph inside the alert**, so one message
  and a list of them read the same. That paragraph's slot is what
  [`branding.spec.ts`](../../tests/specs/branding.spec.ts) measures the error
  color on.
- **The rules say whether the field is required**, and the shell offers
  `aria-required` to every control of a required field. A control whose role
  does not take the attribute drops it, see
  [What a field says it needs](#what-a-field-says-it-needs).
- **A field takes the width its definition asks for**, through `fieldWidth`
  ([`lib/utils.ts`](../../src/renderer/lib/utils.ts)), as a container query
  rather than a viewport one: a field that would get less than 160 px stacks at
  full width, measured against the area it sits in. The grid that lays fields
  out is the container, which is why each of those grids carries `@container`.
  [`forms.spec.ts`](../../tests/specs/forms.spec.ts) drives it at the smallest
  window.

**`FieldShell`** is the same shell without a form, for a field that has no form
state behind it. The Collection editor's previews are the case: the control
holds a static Value from its type's folder, so there are no phantom form paths
and the label still names a real, disabled control. `hasControl={false}` is for
a field with no control at all, which the History's read Values are, and it
leaves the label without a `htmlFor` rather than pointing it at text, see [a
Value that is read rather than
edited](#a-value-that-is-read-rather-than-edited).

**`FieldSubtreeError`** renders every message at or below one path, for a value
bound as a single `Controller` but drawn as something other than a field (the
field definitions array). See
[When an error has no field to land on](#when-an-error-has-no-field-to-land-on).

### What a field says it needs

A field states its rules at the top right of its label before anybody presses
Save, such as "Required, up to 200 characters". They wrap below the label when
they do not fit beside it, and the control names them in `aria-describedby`, so
they are read out with it rather than left to somebody who can see them.

Nothing in a form writes a rule out. Each of the two kinds of field has one
source:

- **A generated field** asks its type's folder, through `rules(fieldDefinition)`
  ([`components/fields/rules.ts`](../../src/renderer/components/fields/rules.ts)
  holds the ones more than one type shares). A type that always holds a Value, a
  toggle or a slider, answers with none: Core marks it required because it can
  never be empty, so saying so would name a rule nobody can break.
- **A hand-written field** reads the Core schema its `AppForm` is given, through
  [`lib/fieldRules.ts`](../../src/renderer/lib/fieldRules.ts) and the walk in
  [`lib/schemaConstraints.ts`](../../src/renderer/lib/schemaConstraints.ts).
  Pass the same schema the resolver was built from, as every form does. The walk
  reads zod's own API, so a limit Core changes reaches the label with no change
  here.

Two answers the walk deliberately does not give, because Core asking for a key
is not a rule the person in front of the field could break: a list is never
reported as required, and neither is a boolean, whether Core takes either value
or pins it to one with `z.literal(true)` or `z.literal(false)`, as it does for
the Unique switch of a slug and the Required switch of a range. A list that
really has to hold something says so through the `required` prop, which carries
no default, and a field nothing can answer for shows no rule rather than
claiming it is optional. The prop is read on top of what the schema said rather
than instead of it, so a list keeps the bounds the schema carries and only ever
gains the word: a Core schema stays the authority on what Core refuses, and a
Project's supported languages are the case, where Core takes no empty list and
zod's public API carries no minimum for an array.
That is the way round ci asks for: the app marks what is needed, where the old
" - optional" suffix marked what is not.

A rule a change touched is drawn in the same place, struck through where it
went and underlined where it came, which is `rulesMarks` on the shell: the runs
replace the line, and the one line they read as is what the control names in
`aria-describedby`. A rule that went is separated from the rule that came by a
space, because what the marks set apart on screen runs together in that line
otherwise, and "up to 200400 characters" is a limit that never stood anywhere.
Only the History passes them, which is why an `AppField` leaves the prop out:
a field a form binds has two states of nothing.

Required also reaches assistive tech as the state, `aria-required`, on every
control whose role takes it, which the field type's `acceptsAriaRequired`
answers. Where a role does not, the word stands in the rules the control names
in `aria-describedby`, and the buttons of an Asset or an Entry field carry it in
their accessible name too, such as "Choose Cover, Required", since a button
shows no rule of its own.

### Placeholder text

No input carries placeholder text. It makes an empty field look filled and
rarely adds anything the label does not already say, and a lint rule holds it
across the renderer.

The one exception is a filter, which keeps its name inside itself because no
label stands above it and what somebody types in it is never read back as a
Value. Two components draw one, and the rule is dropped in those two files and
nowhere else:

- [`components/ui/filter-input.tsx`](../../src/renderer/components/ui/filter-input.tsx)
  is the filter above a list, such as the Entries of a Collection.
- [`components/ui/combobox.tsx`](../../src/renderer/components/ui/combobox.tsx)
  is the filter inside a combobox's popup, such as the one that adds a language
  to a Project or the one a select field with a long list of options opens. Its
  name is a required prop, so a combobox cannot be drawn with
  an unnamed field.

Both put the name on `aria-label` as well, rather than leaving the accessible
name to the placeholder, which is only the last thing a field's name is
computed from.
[`field-registry.spec.ts`](../../tests/specs/field-registry.spec.ts) drives the
rule on every spelling of the attribute and on both components.

### The shared controls and their value contracts

A control is value-typed: it takes the already-bound `field` plus the
`controlProps` to place on the real input, and owns no form path. That is what
lets one control serve a hand-written form and a generated one alike.

The controls more than one field type or more than one form shares live in
[`components/ui/field-controls.tsx`](../../src/renderer/components/ui/field-controls.tsx),
and everything a single field type owns lives in that type's folder, see
[dynamic-form-field-generation.md](./dynamic-form-field-generation.md). Do not
hand-roll a raw `<Input>` in a form, because these contracts are easy to get
subtly wrong and Core validates tightly:

- **`TextControl`** is a text input bound to one Value. An empty input is
  `null`, never an empty string, because Core's schemas are `.nullable()` and
  refuse `''`. Pass the HTML input type the field type uses, not Core's field
  type: a numeric input yields a number, every other one text. Where Core
  declares a plain, non-nullable string, such as a field definition's slug or a
  select option's value, pass `transform={rawTextFromInput}`.
- **`TextareaControl`** is the same contract over several lines.
- **`SwitchControl`** binds a `Switch` to a boolean, and **`CheckboxControl`**
  a `Checkbox` to one. Both take the same contract, `booleanControlOf`: on
  where the Value is `true` and off everywhere else, rather than passing the
  Value through, and no change while the form's own save runs. A form filled
  from its query holds `undefined` there on its first render, which either
  control reads as having no state to follow at all. It would then keep drawing
  the state it started in and ignore every later Value, so a stored `true`
  would read as off, announce itself off, and take a first click that changes
  nothing.
- **`OptionChoice`** ([`fields/select/control.tsx`](../../src/renderer/components/fields/select/control.tsx)) is the choice between named options: a list of radio buttons up to seven of them and a combobox with a filter beyond that, with None leading wherever the Value may stay empty. The select field's control and the Default Value of a select's own settings are both it, see [dynamic-form-field-generation.md](./dynamic-form-field-generation.md#the-select-fields-options). It lives in the select folder rather than here, because the select field is what it is about.
- **`CollectionIconControl`** ([`components/collection-icon.tsx`](../../src/renderer/components/collection-icon.tsx)) is the icon a Collection is drawn by: the set of 63 of them in its groups, as the same combobox with a filter, since the set is longer than what reads as a list of radio buttons. A stored name the set does not hold stays the Value and shows as the name itself. It lives beside what draws a Collection's icon rather than here, for the reason `OptionChoice` lives in the select's folder, see [theming-and-styling.md](./theming-and-styling.md#a-collections-icon).
- The transforms themselves are in
  [`lib/fieldValues.ts`](../../src/renderer/lib/fieldValues.ts), so a form that
  needs one does not reach into a control.

Each control places the props on its real focusable element (the `input` for the
scalars, the group for a list of radio buttons, the editable element for the
markdown editor), so a label, a description and an error always point at
something a user can focus. A field whose control is several controls, such as
the Asset and Entry fields, puts them on their container and hands its
`aria-describedby` to each button inside, so the parts are read out with
whichever one has focus. The Project form's Languages field puts them on its
container alone. A control whose element takes no name from a `<label>` says the
field's label itself with `aria-label`, which is what the shell hands every
control as text.

## Guardrails

These make the fixed bug classes hard to reintroduce. Each lint rule was proven to
fire on an intentional violation.

- **A raw `<form>` outside `app-form.tsx` is a lint error.** Kills layout-only
  `<form>` elements and stray submission paths. Blunt by design, since it matches
  the literal element.
- **A literal `type="submit"` outside `app-form.tsx` is a lint error.** A computed
  `type={variable}` slips through, which is acceptable. It is a backstop, and
  submit controls should be `SubmitButton` anyway.
- **The whole-form laundering casts `as unknown as UseFormReturn` and
  `as unknown as Control` are a lint error** across the whole renderer, with no
  exemption: no form views its form as something else, see
  [Form typing](#form-typing). It is a backstop, not a proof, since an aliased or
  single-step cast still slips through.
- **A branch on a field type or a value type outside that type's folder is a
  lint error**, in every shape the read takes: a member, an optional chain, a
  computed key, a destructured name and a switch. A set of types built by hand
  elsewhere still slips through, so it is a backstop.
  [`tests/specs/field-registry.spec.ts`](../../tests/specs/field-registry.spec.ts)
  drives each shape.
- **The registry is exhaustive over Core's `FieldType`**, so a field type Core
  adds fails to compile until it has a folder. The same spec drives that, with a
  probe annotated `FieldTypeRegistry`, which
  [`fields/index.ts`](../../src/renderer/components/fields/index.ts) exports for
  it, so what refuses an incomplete registry is this registry's own type rather
  than a mapped type written out again in the test.
- **react-hook-form's own `useForm` may only be imported by
  [`hooks/useAppForm.ts`](../../src/renderer/hooks/useAppForm.ts), and a
  `reset()` inside an effect is a lint error.** Both are how a form used to lose
  what somebody was typing, see
  [loading-and-updating-data.md](./loading-and-updating-data.md#filling-a-form-from-its-query).
- **`SubmitButton` sets `type="submit"` structurally** and `AppForm` owns
  `noValidate`, the `id` and `stopPropagation`. None of these are props a caller
  can get wrong: `SubmitButtonProps` omits `type`, `render`, `form`,
  `isLoading`, `disabled` and `onClick` outright, so passing one of them is a
  compile error rather than a button that renders as a submit control and does
  not submit, or one blocked by something the enclosing `FormActions` does not
  know about.
- **A test asserts no native constraint attributes.** An E2E spec in
  [`tests/specs/entries.spec.ts`](../../tests/specs/entries.spec.ts) checks that a
  rendered required text and number field carry no `required` / `min` / `max` /
  `minLength` / `maxLength`, that they do carry `aria-required`, that an optional
  field does not, and that the range slider carries its `min` and `max`, which
  are its value domain, and no `aria-required`.
- **A test asserts every field sits in the shell.**
  [`tests/specs/forms.spec.ts`](../../tests/specs/forms.spec.ts) reads every
  label of an Entry's generated fields and of a Collection's hand-written ones
  and previews, and checks that each sits in a `Field`, names a control that
  exists, points at no part that is not shown, and that the slots the old form
  primitives drew appear nowhere.
- **A test asserts the shell's order, after a refused submit.** The same spec
  reads a described required field's `aria-describedby` once before a submit and
  once after one the resolver refused, and checks that the label leads the
  control, that the ids name the rules, the description and then the error, and
  that the last two sit after the control while the rules do not. The order is
  only observable with an error on screen, which is why a refused submit is what
  drives it.
- **A test asserts a loading form is disabled.** The same spec hangs the Entry's
  own read, so the window a form fills in is stable, and checks that the field
  is on screen, cannot be written into, and that Save is held with it.
- **A test asserts what each kind of field says it needs.** The same spec reads
  the rules of a generated field per shape of rule, and of the Profile's
  hand-written ones, whose character limits exist only in Core's own User
  schema, so a number on screen there proves the walk reads the real schema.
- **A spread into a form's `values` is a lint error**, and into its
  `defaultValues` too. The object a read answered with carries the file
  envelope, of which a save takes the `id` at most, so a form names the keys of
  its call one by one, see
  [loading-and-updating-data.md](./loading-and-updating-data.md#filling-a-form-from-its-query).
  It is a backstop, since a spread into a variable that is handed in instead
  still slips through.
- **Placeholder text is a lint error**, in every shape the attribute is written
  in, with the one exception of a filter, which `FilterInput` and
  `ComboboxInput` draw.
  [`field-registry.spec.ts`](../../tests/specs/field-registry.spec.ts) drives
  all of them, see [Placeholder text](#placeholder-text).
- **A test asserts a blocked Save saves nothing and stays reachable.**
  [`unsaved-changes.spec.ts`](../../tests/specs/unsaved-changes.spec.ts) empties
  the one required Value of an Entry, then presses Save and Enter in a field
  with the `core:entries:update` channel recorded, and checks that neither
  reached it, that no field was marked either (so the submit was ignored rather
  than run), and that Save carries `aria-disabled` and names the reason while
  carrying no `disabled`.
- **A test asserts each question before changes are lost.** The same spec drives
  leaving with Keep editing and with Discard, a save that asks nothing, a Delete
  that asks nothing, all five page forms, and closing the window and quitting
  the app both ways. A reload and a run that ends with a form left changed are
  in there too, since both go through the close the main process holds.
  [`leave-guard.spec.ts`](../../tests/specs/leave-guard.spec.ts) drives which
  navigations count as leaving, including the search-only change a language
  switch makes, which no route takes yet.

Every lint rule lives in [`eslint.config.mjs`](../../eslint.config.mjs). A
rule's options replace rather than merge with an earlier config block's, so the
renderer's whole `no-restricted-syntax` list is declared once as
`rendererRestrictedSyntax` and each blessed file reads it back through
`exceptFor`, naming only what it drops: `app-form.tsx` drops the raw `<form>`
and the literal `type="submit"`, a field type's folder drops the two field-type
bans, `useAppForm.ts` drops the raw-`useForm` ban, and `filter-input.tsx` and
`combobox.tsx` drop the placeholder ban. Add a new ban to that one list, so it
reaches those files too.

One rule was deliberately **not** written: "forbid `useAppForm` outside
`components/forms`". It is self-contradictory, because `AppForm` takes the form
object as a prop, so every route legitimately calls `useAppForm` and hands it in.
Centralize the policies in `AppForm` and in `useAppForm`, not in where they are
called.

## Why it is built this way

The root cause of the bugs this layer fixes was a missing abstraction, not the
wrong library. Every cross-cutting policy used to be applied per call site, so
each rollout took a sweep of 7 to 16 files and at least one follow-up regression.
Adding one place that owns a form's behavior fixes the class, not the instance.

**Why react-hook-form and zod stayed.** The library was not the problem. The two
hardest constraints, recursive-type instantiation depth and `z.input`/`z.output`
divergence, are not solved by any alternative, so a migration would have risked a
green E2E suite to fix the least important problem.

**Why not TanStack Form.** Its `createFormHook` composition is a genuinely better
answer to the generic-component path problem. But it has the same open recursion
defect (issues #1484 and #1553), and its `onSubmit` receives raw input rather than
the schema's parsed output, so the input/output divergence becomes manual. It
would have cost a full rewrite of the form layer to fix the least important
requirement.

**Why not React 19 form actions or Conform.** Both are built around FormData and
uncontrolled inputs, and the action model targets server functions rather than a
client-only IPC mutation. FormData cannot round-trip this app's value shapes, an
mdast tree, an array of references, or a per-language record, without a bespoke
codec per field. The useful insight, that native submission is safe when the form
always sets `noValidate` and never emits native constraint attributes, was adopted
without the rest.

**Why not JSONForms, RJSF or uniforms.** Core emits zod, and its schemas carry
`.pipe`, `.transform` and recursion that make a JSON Schema conversion lossy, so
we would be converting away from the source of truth. Their core pattern, a
registry keyed by field type where each entry has a uniform value contract, is
exactly right, and is what the two registries adopt bespoke on top of
react-hook-form.

**Why `fieldDefinitions` is `Controller`-bound and not a `useFieldArray`.**
react-hook-form cannot type a field array whose element is the deep
`FieldDefinitionOrGroup` union, which forced opaque `{ id }` rows and casts. Worse,
react-hook-form overwrites each row's `id` with its own render key, so the slug
source picker stored render keys instead of the definitions' real ids, which Core
then rejected. A `Controller` holds one opaque value react-hook-form never
introspects, so it sidesteps the depth limit and keeps the real ids.

The chosen field's settings bind a path **inside** that value all the same, at
`fieldDefinitions.<index>.<key>`. That `Controller` is written through rather
than read: `useController` is told about its own exact path, so its value is
already stale once a field's settings have written inside the array. What draws
the previews again is `useDefinitionsEditor`'s own `form.subscribe` on the
array's name, which answers a write at any path below it and refills the list
the previews are drawn from. That is what makes the preview follow each
keystroke, and the array keeps every definition's id because nothing replaces an
element to edit one of its keys. That is what lets the page have one Save and
one unsaved state while a refusal Core answers it with still lands on the
control it is about, see [A Collection's settings](#a-collections-settings).

**Why not a `useReducer` for the same array.** It would sit outside the resolver,
so the Collection schema's refinements would not run, `formState.isDirty` would
not flip on a definition-only edit, and `reset()` would not hydrate it. Keeping
the array inside form state avoids a second source of truth.

**Why `CoreError` handling sits at the mutation layer.** Folding it into
`AppForm.onSubmit` is tempting but is a layer confusion. In-place handling
requires overriding the mutation's `throwOnError` predicate and its `onError`,
both of which belong to the `useMutation` call that `AppForm` does not own.
`useAppMutation` puts the policy where the mutation is.
