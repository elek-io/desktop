import { Trans } from '@lingui/react/macro';
import { useBlocker } from '@tanstack/react-router';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  Controller,
  FormProvider,
  useFormState,
  type ControllerRenderProps,
  type FieldPath,
  type FieldValues,
  type SubmitErrorHandler,
  type SubmitHandler,
  type UseFormReturn,
} from 'react-hook-form';

import { Button } from '@renderer/components/ui/button';
import { Marks } from '@renderer/components/ui/change-marks';
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldHeader,
  FieldLabel,
  FieldWarning,
} from '@renderer/components/ui/field';
import { type FieldControlProps } from '@renderer/components/ui/field-controls';
import { Spinner } from '@renderer/components/ui/spinner';
import {
  AppFormContext,
  useAppFormId,
  useAppFormIsSaving,
  useAppFormSchema,
  useDeeperErrorTarget,
  useErrorTarget,
  type AppFormContextValue,
} from '@renderer/hooks/useAppFormContext';
import { useFieldSchemaScope } from '@renderer/hooks/useFieldSchemaScope';
import {
  useUnsavedChanges,
  useUnsavedChangesClaim,
} from '@renderer/hooks/useUnsavedChanges';
import {
  alsoRequired,
  fieldRules,
  fieldRulesFromSchema,
  fieldRulesLine,
  withNotes,
  type FieldRules,
} from '@renderer/lib/fieldRules';
import {
  collectFieldErrorMessages,
  fieldErrorMessage,
  isAtOrBelow,
  type FieldErrorMessage,
} from '@renderer/lib/formErrors';
import { isLeavingThePage } from '@renderer/lib/leaveGuard';
import { logToCore } from '@renderer/lib/logToCore';
import { shownRefusalText } from '@renderer/lib/refusedValueText';
import { cn } from '@renderer/lib/utils';
import { type ValueMark } from '@renderer/lib/valueMarks';

// The form layer: the one <form>, the one submit control, the one field shell
// and the hook every form is built with. What Desktop knows about a single
// field type lives in components/fields/ instead.
//
// See contributing/renderer/forms.md.

/** One refusal Core wrote its own English for, as a field type is handed it. */
export interface FieldRefusal {
  /** Core's own English, which is never shown. */
  message: string;
  /**
   * This field's own value, which is what the refusal is about. A refusal of
   * one part of it, such as one reference of a list, carries the whole value
   * here, since that is what the field type can read.
   */
  content: unknown;
}

export interface FieldShellProps {
  label: ReactNode;
  /**
   * What the field says about itself at the top right of its label, such as
   * "Required, up to 200 characters". A field type's folder builds its own and
   * a hand-written field reads them off its Core schema, see
   * `lib/fieldRules.ts`.
   */
  rules: FieldRules;
  /**
   * The same rules as the runs of a change, where the History marks a rule
   * this change touched: the old rule struck through and the new one
   * underlined. Drawn in place of the line, and read out as the runs' text run
   * together, so a screen reader hears the rules rather than the marks.
   */
  rulesMarks?: ValueMark[];
  description?: ReactNode;
  /**
   * Something about the Value that is no refusal of what it holds, such as a
   * translation it is still missing, or a choice whose field is gone, which
   * the form is blocked on as well. A field that shows one also takes the
   * warning border and surface on its control.
   */
  warning?: ReactNode;
  /**
   * The same Value in another language, to translate from, which stands below
   * the warning in the muted small role as ci draws it.
   */
  translateFrom?: ReactNode;
  /** The message of the one error this field shows, if any. */
  error?: string | undefined;
  /**
   * The id of a sentence outside this field that its control names as well,
   * for a sentence two fields share, as ci's Minimum and Maximum do.
   */
  describedBy?: string | undefined;
  /** A field whose label, description and control sit side by side. */
  orientation?: 'vertical' | 'horizontal';
  /**
   * Whether the shell holds a control at all, which it does everywhere but in
   * the History: a Value that is read rather than edited is text, and a
   * `<label>` cannot be for text. The label then stands above the Value
   * without pointing at anything, since what it names follows it in reading
   * order anyway. Defaults to true.
   */
  hasControl?: boolean;
  className?: string;
  /** Renders the control, given the props that tie it to the parts above. */
  children: (controlProps: FieldControlProps) => ReactNode;
}

/**
 * The one field shell: shadcn's `Field` holding the label with the field's
 * rules, the control, the warning, the description and the error, in that
 * order, which is the order ci draws a field in.
 *
 * It mints the ids itself and names only the parts it shows in
 * `aria-describedby`, so a label, a description and an error always point at
 * the real focusable control and never at an element that is not there. It
 * holds no form state, which is what lets the Collection's preview draw a field
 * with the same shell and no form.
 *
 * See contributing/renderer/forms.md.
 */
export function FieldShell({
  label,
  rules,
  rulesMarks,
  description,
  warning,
  translateFrom,
  error,
  describedBy: sharedDescribedBy,
  orientation = 'vertical',
  hasControl = true,
  className,
  children,
}: FieldShellProps): ReactNode {
  const id = useId();
  const controlId = `${id}-control`;
  const rulesId = `${id}-rules`;
  const warningId = `${id}-warning`;
  const translateFromId = `${id}-translate-from`;
  const descriptionId = `${id}-description`;
  const errorId = `${id}-error`;
  // What the rules read as, which is the line the field's own rules make or
  // the text of the runs a change marked them with. Either way it is what the
  // control names in `aria-describedby`, and nothing is named where there is
  // nothing to say.
  const markedLine =
    rulesMarks === undefined
      ? null
      : rulesMarks.map((run) => run.text).join('');
  const rulesLine =
    markedLine === null
      ? fieldRulesLine(rules)
      : markedLine === ''
        ? null
        : markedLine;
  const warningPart =
    warning === undefined || warning === null ? null : (
      <FieldWarning id={warningId}>{warning}</FieldWarning>
    );
  const translateFromPart =
    translateFrom === undefined || translateFrom === null ? null : (
      <p
        data-slot="field-translate-from"
        id={translateFromId}
        className="text-small text-muted-foreground"
      >
        {translateFrom}
      </p>
    );
  // In the order they stand on screen, so what a screen reader reads after the
  // control follows what somebody sees around it.
  const describedBy = [
    rulesLine === null ? null : rulesId,
    warningPart === null ? null : warningId,
    translateFromPart === null ? null : translateFromId,
    description === undefined || description === null ? null : descriptionId,
    error === undefined ? null : errorId,
    sharedDescribedBy ?? null,
  ]
    .filter((part): part is string => part !== null)
    .join(' ');

  const control = children({
    id: controlId,
    // Only the parts that are on screen are named, so a label, a description
    // and an error always point at something that exists.
    ...(describedBy === '' ? {} : { 'aria-describedby': describedBy }),
    // Said either way, since a control that was valid and then is not has to
    // change rather than gain the state.
    'aria-invalid': error !== undefined,
    // Offered to every control. One whose role does not take it drops it
    // again, which is what a field type's `acceptsAriaRequired` answers.
    ...(rules.required ? { 'aria-required': true } : {}),
    // A warned field takes the warning border and surface, which is what ci
    // draws on the input of a Value a language is still missing. The warning
    // line below it says the same in words, so the color is never alone. The
    // border is the warning color itself, because an input's border is what
    // says where the field is and ci asks 3:1 of it, see ci's docs/color.md.
    ...(warningPart === null
      ? {}
      : { className: 'border-warning bg-warning-surface' }),
  });
  const headerPart = (
    <FieldHeader
      {...(rulesLine === null
        ? {}
        : {
            rules:
              rulesMarks === undefined ? (
                rulesLine
              ) : (
                <Marks marks={rulesMarks} />
              ),
            rulesId,
          })}
    >
      <FieldLabel {...(hasControl ? { htmlFor: controlId } : {})}>
        {label}
      </FieldLabel>
    </FieldHeader>
  );
  const descriptionPart =
    description === undefined || description === null ? null : (
      <FieldDescription id={descriptionId}>{description}</FieldDescription>
    );
  const errorPart =
    error === undefined ? null : (
      <FieldError id={errorId}>
        {/* The words sit in a paragraph inside the alert, so one message and a
        list of them read the same, and the color a person reads the error in
        is measured on this slot. */}
        <p data-slot="form-message">{error}</p>
      </FieldError>
    );

  // A horizontal field keeps its words together on one side of the control,
  // which is what the switches of the field definition forms are.
  if (orientation === 'horizontal') {
    return (
      <Field orientation="horizontal" className={className}>
        <FieldContent>
          {headerPart}
          {warningPart}
          {translateFromPart}
          {descriptionPart}
          {errorPart}
        </FieldContent>
        {control}
      </Field>
    );
  }

  return (
    <Field className={cn('gap-1.5', className)}>
      {headerPart}
      {control}
      {warningPart}
      {translateFromPart}
      {descriptionPart}
      {errorPart}
    </Field>
  );
}

export interface AppFieldRenderProps<
  TFieldValues extends FieldValues,
  TName extends FieldPath<TFieldValues> = FieldPath<TFieldValues>,
> {
  field: ControllerRenderProps<TFieldValues, TName>;
  /** The id and `aria-*` to place on the real focusable control. */
  controlProps: FieldControlProps;
  /** Whether the whole form or this one field is disabled. */
  disabled: boolean;
  /**
   * Whether the form's own save is running, which `controlProps` already
   * carries as `readOnly` for the control. A field drawn as several controls
   * reads it to leave out the ones that would change its Value, since only an
   * input can be read-only on its own. See
   * contributing/renderer/forms.md#a-form-is-read-only-while-it-saves.
   */
  readOnly: boolean;
}

// TTransformedValues is defaulted and never read here: only `control` is used,
// which is typed by TFieldValues alone. Carrying it lets a caller pass its form
// as it is, instead of erasing the generic through a cast.
// See contributing/renderer/forms.md#form-typing.
export interface AppFieldProps<
  TFieldValues extends FieldValues,
  TName extends FieldPath<TFieldValues>,
  TTransformedValues extends FieldValues = TFieldValues,
> extends Omit<FieldShellProps, 'error' | 'children' | 'rules' | 'rulesMarks'> {
  form: UseFormReturn<TFieldValues, unknown, TTransformedValues>;
  name: TName;
  /**
   * The field's rules, where its field definition says them. A generated field
   * passes its type's, see `FieldFromDefinition`.
   */
  rules?: FieldRules;
  /**
   * Whether the field has to be filled, for a field no field definition and no
   * Core schema can answer for. It carries no default, so a field says nothing
   * about itself rather than claiming it is optional.
   *
   * It only ever adds Required to what the schema says, never takes it away: a
   * list is the case it exists for, where Core refuses an empty one and zod's
   * public API carries no minimum to read it off.
   */
  required?: boolean;
  /**
   * A rule the Core schema cannot state, added to the ones it does, such as
   * that a Collection's slug is unique within the Project, which Core enforces
   * where it saves rather than in the schema.
   */
  notes?: string[];
  /**
   * This field type's words for a refusal Core wrote its own English for, see
   * `FieldFromDefinition`. A hand-written field passes none, and then the
   * message stands as it arrived.
   */
  coreRefusalText?: (refusal: FieldRefusal) => string;
  children: (props: AppFieldRenderProps<TFieldValues, TName>) => ReactNode;
}

/**
 * One field of a form: react-hook-form's `Controller` drawn in the field shell.
 *
 * Nothing else in the app draws a label, a rule, a warning or an error. `name`
 * is typed against the form that is passed in, so a path that does not exist on
 * it is a compile error at the call site.
 *
 * See contributing/renderer/forms.md.
 */
export function AppField<
  TFieldValues extends FieldValues,
  TName extends FieldPath<TFieldValues>,
  TTransformedValues extends FieldValues = TFieldValues,
>({
  form,
  name,
  rules,
  required,
  notes,
  coreRefusalText,
  children,
  ...shell
}: AppFieldProps<TFieldValues, TName, TTransformedValues>): ReactNode {
  // Claimed whether or not a message is on screen right now, so AppForm's
  // backstop never reports an error this field would show.
  useErrorTarget(name);
  // Whether this form's own save is running, which holds the field read-only
  // until it is through, see forms.md#a-form-is-read-only-while-it-saves.
  const isSaving = useAppFormIsSaving();
  // What this field leaves to the fields inside it, so a field holding sections
  // says nothing for a refusal one of those sections shows.
  const hasDeeperErrorTarget = useDeeperErrorTarget();
  // The Core schema this form checks against, so a hand-written field never
  // repeats a limit Core sets. A field definition's own rules win over it,
  // because the schema a generated field is checked by is built from that
  // definition in the first place.
  const schema = useAppFormSchema();
  // The schema of the part of the form this field sits in, where that part has
  // one of its own, with this field's path relative to it. A field definition
  // inside a Collection is the case, see `useFieldSchemaScope`.
  const scope = useFieldSchemaScope();
  const inScope = scope !== null && isAtOrBelow(name, scope.prefix);
  // What the schema says, which is nothing at all for a path it cannot follow,
  // and then the caller's own answer on top of it where it passed one. A list
  // is why the two are composed rather than ordered: its bounds come off the
  // schema while Required cannot, see `alsoRequired`.
  const fromSchema =
    fieldRulesFromSchema(
      inScope ? scope.schema : schema,
      inScope ? name.slice(scope.prefix.length + 1) : name
    ) ?? fieldRules({ required: false });
  const said = required === true ? alsoRequired(fromSchema) : fromSchema;
  const shownRules = withNotes(rules ?? said, notes);

  return (
    <Controller
      control={form.control}
      name={name}
      render={({ field, fieldState }) => {
        const error = shownRefusalText(
          fieldErrorMessage(fieldState.error, name, (path) =>
            hasDeeperErrorTarget(path, name)
          ),
          field.value,
          coreRefusalText
        );

        return (
          <FieldShell
            {...shell}
            rules={shownRules}
            {...(error === undefined ? {} : { error })}
          >
            {(controlProps): ReactNode =>
              children({
                field,
                controlProps: isSaving
                  ? { ...controlProps, readOnly: true }
                  : controlProps,
                disabled: field.disabled === true,
                readOnly: isSaving,
              })
            }
          </FieldShell>
        );
      }}
    />
  );
}

// The gating a detached SubmitButton reads, since a button outside the form's
// FormProvider subtree cannot read formState from context.
interface FormActionsContextValue {
  formId: string | undefined;
  isDirty: boolean;
  isSubmitting: boolean;
  isDisabled: boolean;
  /** Why the form cannot be saved yet, or `undefined` while it can be. */
  blockedBy: string | undefined;
  /** The id of the line that says it, which Save points at. */
  blockedById: string | undefined;
  /** The wait the button carries, or `undefined` while it carries none. */
  waitingFor: string | undefined;
}

const FormActionsContext = createContext<FormActionsContextValue | null>(null);

export interface AppFormProps<
  TFieldValues extends FieldValues,
  TTransformedValues extends FieldValues = TFieldValues,
> {
  form: UseFormReturn<TFieldValues, unknown, TTransformedValues>;
  onSubmit: SubmitHandler<TTransformedValues>;
  /**
   * The Core schema this form checks against, the same one its resolver was
   * built from. Every field inside reads its own rules off it, so a limit Core
   * sets is never written out again in a form. A form whose fields are
   * generated from field definitions passes none, since each of those fields
   * takes its rules from its definition.
   */
  schema?: unknown;
  /**
   * The form's id. A detached submit button (page header, dialog or sheet
   * footer) associates with it via the HTML form attribute. Defaults to a
   * generated id when omitted, which is enough for a form whose submit button is
   * inside its own subtree.
   */
  id?: string | undefined;
  /**
   * Why this form cannot be saved yet, such as a required Value a language is
   * still missing. While it is set, the submit is ignored, so Enter in a field
   * saves nothing either and nothing reaches Core.
   *
   * The same reason goes to the `FormActions` that holds this form's Save,
   * which is what puts it on screen below the button. Both are given it,
   * because the button sits outside the form's own subtree, see
   * [Save's block](../../../../contributing/renderer/forms.md#saves-block).
   */
  blockedBy?: string | undefined;
  /**
   * The wait the form was given, such as the seconds elek.io Cloud asked for
   * after too many attempts. While it is set, the submit is ignored the same
   * way `blockedBy` ignores it.
   *
   * The same wait goes to the `FormActions` that holds this form's Save, which
   * is what puts it on the button, see
   * [Save's block](../../../../contributing/renderer/forms.md#saves-block).
   */
  waitingFor?: string | undefined;
  /**
   * The page's own title, which turns the leave guard on and names it in the
   * question: "Discard your changes to <title>?". A form that passes none asks
   * nothing, which every form but a page form does.
   */
  unsavedChangesTitle?: string | undefined;
  className?: string;
  /**
   * Classes for the `<fieldset>` AppForm wraps its children in. Needed because
   * that element sits between the form and its content, so a caller laying the
   * form out (a dialog whose body scrolls while its footer stays put) cannot
   * reach it otherwise and its default sizing breaks the containment. Exposing
   * it keeps that fix here rather than as a workaround at each call site.
   */
  fieldsetClassName?: string;
  children: ReactNode;
}

/**
 * The only place a <form> element is written in the app. It owns noValidate, the
 * handleSubmit wiring, the id a detached SubmitButton associates with, a
 * blocked submit and the guard that asks before unsaved changes are lost. See
 * contributing/renderer/forms.md.
 */
export function AppForm<
  TFieldValues extends FieldValues,
  TTransformedValues extends FieldValues = TFieldValues,
>({
  form,
  onSubmit,
  schema,
  id,
  blockedBy,
  waitingFor,
  unsavedChangesTitle,
  className,
  fieldsetClassName,
  children,
}: AppFormProps<TFieldValues, TTransformedValues>): ReactNode {
  const generatedId = useId();
  const formId = id ?? generatedId;

  // The paths whose errors something mounted inside this form renders. A ref, not
  // state, because registering must not re-render the form. Counted rather than a
  // Set, since two components legitimately claim the same path (a translatable
  // field's visible message and the same language's message inside its dialog),
  // and closing one must not drop the other's claim.
  const errorTargets = useRef(new Map<string, number>());
  const registerErrorTarget = useCallback((name: string): (() => void) => {
    const targets = errorTargets.current;
    targets.set(name, (targets.get(name) ?? 0) + 1);
    return () => {
      const claims = targets.get(name) ?? 0;
      if (claims > 1) {
        targets.set(name, claims - 1);
      } else {
        targets.delete(name);
      }
    };
  }, []);
  // Which of the paths above is between a field and one of its own messages. A
  // target at `name` itself is not one, since a translatable field and the same
  // language inside its dialog claim one path and both show its message.
  const hasDeeperErrorTarget = useCallback(
    (path: string, name: string): boolean =>
      [...errorTargets.current.keys()].some(
        (target) =>
          target !== name &&
          isAtOrBelow(target, name) &&
          isAtOrBelow(path, target)
      ),
    []
  );
  const [unsurfacedErrors, setUnsurfacedErrors] = useState<FieldErrorMessage[]>(
    []
  );
  const unsurfacedRef = useRef<HTMLDivElement>(null);
  const [submitError, setSubmitError] = useState<Error | null>(null);

  useEffect(() => {
    if (unsurfacedErrors.length > 0) {
      unsurfacedRef.current?.focus();
    }
  }, [unsurfacedErrors]);

  // Whether this form holds something nobody saved. A form fills from its query
  // through `values`, which does not dirty it, so this is what somebody typed,
  // see loading-and-updating-data.md.
  const { isDirty } = useFormState({ control: form.control });
  // Whether the submit that is running right now is this form's own. A ref
  // rather than `formState.isSubmitting`, because the navigation a submit ends
  // in happens inside the awaited handler, before React has rendered the new
  // state, and the guard below is read at that moment.
  const isSubmittingRef = useRef(false);
  // Whether this form's own save is running, which holds every field it draws
  // read-only. The form's own state rather than `formState.isSubmitting`,
  // because the `reset()` a submit handler calls at its end clears that one,
  // and the form is filled from what the save brought back after it. See
  // contributing/renderer/forms.md#a-form-is-read-only-while-it-saves.
  const [isSaving, setIsSaving] = useState(false);
  const guardId = useId();
  const unsavedChanges = useUnsavedChanges();
  const isGuarded = unsavedChangesTitle !== undefined;

  // What the question before the window closes is about, which only the one
  // place that asks can know, since this form is not the only one on screen.
  useUnsavedChangesClaim(
    guardId,
    isGuarded ? unsavedChangesTitle : undefined,
    isDirty
  );

  // Leaving the page this form is on. The route is compared rather than the
  // whole address, because every push and replace runs the router's blockers,
  // a change of nothing but the search params included, and the language a form
  // edits lives there. `enableBeforeUnload` stays off: closing the window is
  // held in the main process instead, which is the only process that can tell
  // the renderer about it, see src/main/index.ts.
  const leaveGuard = useBlocker({
    disabled: isGuarded === false || isDirty === false,
    enableBeforeUnload: false,
    withResolver: true,
    shouldBlockFn: (navigation) =>
      isLeavingThePage(navigation) && isSubmittingRef.current === false,
  });

  useEffect(() => {
    if (
      leaveGuard.status !== 'blocked' ||
      unsavedChanges === null ||
      unsavedChangesTitle === undefined
    ) {
      return;
    }
    const { proceed, reset } = leaveGuard;
    unsavedChanges.ask({
      title: unsavedChangesTitle,
      onKeepEditing: reset,
      onDiscard: proceed,
    });
  }, [leaveGuard, unsavedChanges, unsavedChangesTitle]);

  const context = useMemo<AppFormContextValue>(
    // The schema is rebuilt each render where it is built from the Project's
    // languages, so this memo only holds while that form is not rendering
    // anyway.
    () => ({
      id: formId,
      isSaving,
      schema,
      registerErrorTarget,
      hasDeeperErrorTarget,
    }),
    [formId, isSaving, schema, registerErrorTarget, hasDeeperErrorTarget]
  );

  // A validation error nothing renders would make the submit a silent no-op, so
  // report it on the form itself and log it, rather than leaving the user with a
  // button that appears to do nothing. See contributing/renderer/forms.md.
  const onInvalid: SubmitErrorHandler<TFieldValues> = (errors) => {
    const unsurfaced = collectFieldErrorMessages(errors).filter((error) =>
      [...errorTargets.current.keys()].every(
        (target) => isAtOrBelow(error.path, target) === false
      )
    );
    setUnsurfacedErrors(unsurfaced);

    if (unsurfaced.length > 0) {
      void logToCore(
        'error',
        'Form submit blocked by a validation error with no message',
        { formId, errors: unsurfaced }
      );
    }
  };

  const submit = form.handleSubmit(onSubmit, onInvalid);
  const handleSubmit = (event: React.FormEvent<HTMLFormElement>): void => {
    // Load bearing: a Sheet or Dialog is portaled out of an outer form's DOM but
    // React still bubbles the synthetic submit event to its React ancestors, so
    // without this a nested AppForm also submits its parent. handleSubmit already
    // calls preventDefault.
    event.stopPropagation();
    // A blocked form saves nothing, however the submit was raised. Save is
    // `aria-disabled` rather than disabled, so it stays in the tab order and
    // takes a click, and Enter in a field raises a submit of its own, so the
    // one place both arrive is here. A wait holds the submit the same way, and
    // both can stand at once. See contributing/renderer/forms.md.
    if (blockedBy !== undefined || waitingFor !== undefined) {
      event.preventDefault();
      return;
    }
    setUnsurfacedErrors((previous) => (previous.length === 0 ? previous : []));
    // The navigation this submit may end in is the form's own, so the leave
    // guard lets it through. Set before the submit rather than read off
    // `formState`, which React has not rendered yet by then.
    isSubmittingRef.current = true;
    // The fields are read-only from here until the submit has settled.
    setIsSaving(true);
    // handleSubmit re-throws whatever onSubmit rejected with, after awaiting it.
    // Nothing is left to catch that by then, so hold it and re-throw it during
    // render, where the root error boundary sees it. A CoreError handled in place
    // never gets here, since that recipe catches inside onSubmit.
    void submit(event)
      .catch((error: unknown) => {
        setSubmitError(
          error instanceof Error ? error : new Error(String(error))
        );
      })
      .finally(() => {
        isSubmittingRef.current = false;
        setIsSaving(false);
      });
  };

  if (submitError !== null) {
    throw submitError;
  }

  return (
    <AppFormContext value={context}>
      <FormProvider {...form}>
        {/* noValidate is deliberately not a prop, so it cannot be forgotten. */}
        <form
          id={formId}
          noValidate
          className={className}
          onSubmit={handleSubmit}
        >
          <fieldset className={fieldsetClassName}>
            {unsurfacedErrors.length > 0 ? (
              // One sentence, and nothing of the path it happened at: an
              // internal path says nothing to the person reading it, and the
              // log is where it is of use. See
              // contributing/renderer/forms.md#when-an-error-has-no-field-to-land-on.
              <div
                ref={unsurfacedRef}
                tabIndex={-1}
                role="alert"
                className="m-6 rounded-md border border-destructive p-4 text-sm text-error"
              >
                <Trans>
                  This form can&apos;t be saved, and none of its fields says
                  why. Please report it, so we can fix it.
                </Trans>
              </div>
            ) : null}
            {children}
          </fieldset>
        </form>
      </FormProvider>
    </AppFormContext>
  );
}

// TTransformedValues is defaulted and never read: only `form.control` is used
// here, which is typed by TFieldValues alone. Carrying the generic lets a caller
// pass its form as it is, instead of erasing the third generic through a cast.
// See contributing/renderer/forms.md#form-typing.
export interface FieldSubtreeErrorProps<
  TFieldValues extends FieldValues,
  TTransformedValues extends FieldValues = TFieldValues,
> {
  form: UseFormReturn<TFieldValues, unknown, TTransformedValues>;
  name: FieldPath<TFieldValues>;
  className?: string;
}

/**
 * Renders every validation message at or below `name`. Use it where a value is
 * bound as a single Controller but rendered as something other than a field (the
 * Collection editor's `fieldDefinitions` array), so a refinement landing on the
 * value itself or on a path inside it still has a surface. An `AppField` cannot
 * serve here, because that value is drawn as previews rather than as one field,
 * so there is no field shell to hold a message, and a refinement on the array
 * reports several at once while a field shows one.
 *
 * It claims the whole subtree as an error target, which is also what keeps
 * AppForm from reporting the same errors a second time.
 * See contributing/renderer/forms.md.
 */
export function FieldSubtreeError<
  TFieldValues extends FieldValues,
  TTransformedValues extends FieldValues = TFieldValues,
>({
  form,
  name,
  className,
}: FieldSubtreeErrorProps<TFieldValues, TTransformedValues>): ReactNode {
  useErrorTarget(name);
  const { errors } = useFormState({ control: form.control, name });
  const containerRef = useRef<HTMLDivElement>(null);
  const messages = collectFieldErrorMessages(errors)
    .filter((error) => isAtOrBelow(error.path, name))
    // Core words its refusals of a field definition itself, and a refusal of
    // the array lands here rather than on a field, so each one is read in an
    // editor's words here too.
    .map((error) => ({
      ...error,
      message: shownRefusalText(error, undefined, undefined) ?? error.message,
    }));
  // A primitive key, so the effect refocuses when the set of messages changes but
  // not on every re-render (the array is rebuilt each time).
  const messageKey = messages.map((error) => error.path).join(',');

  useEffect(() => {
    if (messageKey !== '') {
      containerRef.current?.focus();
    }
  }, [messageKey]);

  if (messages.length === 0) {
    return null;
  }

  return (
    <FieldError ref={containerRef} tabIndex={-1} className={className}>
      {/* The message only. The path it sits at is internal, so it belongs in
      the log rather than on screen. */}
      <ul className="list-inside list-disc">
        {messages.map((error) => (
          <li key={error.path} data-slot="form-message">
            {error.message}
          </li>
        ))}
      </ul>
    </FieldError>
  );
}

export interface FormActionsProps<
  TFieldValues extends FieldValues,
  TTransformedValues extends FieldValues = TFieldValues,
> {
  form: UseFormReturn<TFieldValues, unknown, TTransformedValues>;
  /**
   * The form's id, shared with the AppForm so a detached SubmitButton inside
   * this area associates with it. Defaults to the enclosing AppForm's id, which
   * is enough when the button sits inside the form's own subtree.
   */
  id?: string | undefined;
  /**
   * Why the form cannot be saved yet, in the words the person reads, such as
   * "de is missing 1 Value". It stands below Save on a row of its own, and Save
   * points at it.
   *
   * The same reason goes to the `AppForm`, which is what makes the submit a
   * no-op. Both are given it, because this area sits outside the form's own
   * subtree, see [Save's block](../../../../contributing/renderer/forms.md#saves-block).
   */
  blockedBy?: string | undefined;
  /**
   * The wait the form was given, in the words the person reads, such as "Try
   * again in 10 seconds". It stands on the button itself, so the row below it
   * is free for a reason of its own and both can be read at once.
   *
   * The same wait goes to the `AppForm`, which is what makes the submit a
   * no-op, see [Save's block](../../../../contributing/renderer/forms.md#saves-block).
   */
  waitingFor?: string | undefined;
  children: ReactNode;
}

/**
 * The sentence a live region announces while a wait runs, which is the one the
 * wait started with.
 *
 * The seconds on the button run down every second, and a region holding them
 * would be read out again as often. So this holds the sentence of the moment
 * the wait started and empties when it ends, which announces the wait once per
 * refusal and nothing at its end. The seconds that are left are read off the
 * button, which points at them, see
 * contributing/renderer/forms.md#saves-block.
 */
function useWaitAnnouncement(waitingFor: string | undefined): string {
  const isWaiting = waitingFor !== undefined;
  const [announced, setAnnounced] = useState('');
  const [wasWaiting, setWasWaiting] = useState(isWaiting);

  // Adjusted during the render that starts or ends the wait, which is how
  // React derives state from a prop: no effect runs, and the region holds the
  // sentence in the same commit the wait appears in.
  if (isWaiting !== wasWaiting) {
    setWasWaiting(isWaiting);
    setAnnounced(waitingFor ?? '');
  }

  return announced;
}

/**
 * Wraps the area that holds a form's SubmitButton (a Page header, dialog or
 * sheet footer) and makes the form's reactive gating available to it. It
 * subscribes through `useFormState`, so the enclosed button re-renders when the
 * form dirties or starts submitting.
 *
 * It also draws the two things ci puts around that button: the reason the form
 * cannot be saved below it, and a refusal of the whole save above it, which a
 * `handled` map put on the form's root, see
 * [A refusal about no field at all](../../../../contributing/renderer/forms.md#when-an-error-has-no-field-to-land-on).
 */
export function FormActions<
  TFieldValues extends FieldValues,
  TTransformedValues extends FieldValues = TFieldValues,
>({
  form,
  id,
  blockedBy,
  waitingFor,
  children,
}: FormActionsProps<TFieldValues, TTransformedValues>): ReactNode {
  const {
    isDirty,
    isSubmitting,
    disabled: isDisabled,
    errors,
  } = useFormState({ control: form.control });
  // What a refused save says about the whole form: a `handled` map puts a
  // refusal nothing in the form is wrong about on the form's root, see
  // useSaveRefusals.ts. Reading `errors` beside the three above costs no extra
  // render, since a form validates on submit and nothing else writes an error
  // outside one.
  const refusal = errors.root?.message;
  const appFormId = useAppFormId();
  const formId = id ?? appFormId ?? undefined;
  const generatedId = useId();
  const blockedById = blockedBy === undefined ? undefined : generatedId;
  const announcedWait = useWaitAnnouncement(waitingFor);

  return (
    <FormActionsContext
      value={{
        formId,
        isDirty,
        isSubmitting,
        isDisabled,
        blockedBy,
        blockedById,
        waitingFor,
      }}
    >
      {/* A form with nothing to say lays this area out exactly as before, by
      a box that is no box: `display: contents` leaves the row of buttons every
      other form renders here to the area around it. The box stands either way,
      because a button that is taken out of the document and put back loses the
      focus, and a dialog answers a focus lost inside it by taking it to
      itself, which is what the refused Slug of a row would lose it to, see
      hooks/useAddAssets.ts. */}
      <div
        className={
          blockedBy === undefined && refusal === undefined
            ? 'contents'
            : 'flex flex-col items-end gap-1.5'
        }
      >
        {refusal === undefined ? null : (
          // A refusal of the whole save, in one line without a box above the
          // button, as ci draws a submit that failed, in the same role every
          // message of this layer takes. It stands here rather than in the
          // form's own subtree, because Save is detached on every page and in
          // every dialog, so this is the one place that is on screen wherever
          // the save was pressed from. Focus stays on Save, which is pressed
          // again once what stopped the save is gone, and `role="alert"` is
          // what announces the line where it stands. The width is capped, so
          // a head wide enough for both keeps its title beside the sentence
          // rather than giving it the whole row. See
          // contributing/renderer/forms.md#when-an-error-has-no-field-to-land-on.
          <p
            role="alert"
            data-slot="form-refusal"
            className="max-w-80 text-small text-error"
          >
            {refusal}
          </p>
        )}
        {children}
        {/* What announces the reason below the button. The region is in the
        document from the first render and holds the line only while there is
        one, because a live region that arrives with its words is announced by
        no reader reliably. It draws no box of its own, so a form with nothing
        to say is laid out exactly as before. See
        contributing/renderer/forms.md#saves-block. */}
        <div
          role="status"
          data-slot="form-blocked-announcement"
          className="contents"
        >
          {blockedBy === undefined ? null : (
            // The line itself, which the button points at while it stands, and
            // which is the one copy of those words on the page.
            <FieldWarning id={blockedById} data-slot="form-blocked-reason">
              {blockedBy}
            </FieldWarning>
          )}
        </div>
        {/* The wait, which stands on the button and is announced here. The
        region is in the document from the first render and empty until a wait
        starts, for the same reason. It says nothing itself, so it is read
        rather than seen. See contributing/renderer/forms.md#saves-block. */}
        <p role="status" data-slot="form-wait" className="sr-only">
          {announcedWait}
        </p>
      </div>
    </FormActionsContext>
  );
}

/**
 * `type` and `render` are omitted, not just defaulted: a SubmitButton that can
 * be talked out of submitting is the bug this component exists to prevent. See
 * contributing/renderer/forms.md.
 */
export interface SubmitButtonProps extends Omit<
  React.ComponentProps<typeof Button>,
  'type' | 'render' | 'form' | 'isLoading' | 'disabled' | 'onClick'
> {
  /**
   * Disable the button until the form is dirty. Off by default, so a create form
   * stays enabled on open; update forms opt in to keep their per-form intent.
   * Requires an enclosing FormActions to read the dirty state.
   */
  requireDirty?: boolean;
}

/**
 * The only submit control. It blocks while the form is submitting, while it is
 * still filling from its query, while the form gave a reason it cannot be
 * saved, while it carries a wait, and on a pristine form when `requireDirty` is
 * set. All five read the enclosing FormActions.
 *
 * Blocked means `aria-disabled`, not `disabled`: the control keeps its place in
 * the tab order, so it can be reached and read out with the reason it points
 * at, which is what ci draws. The click it then still takes is stopped here,
 * and `AppForm` ignores a blocked submit however else it arrives.
 * See contributing/renderer/forms.md.
 */
export function SubmitButton({
  requireDirty = false,
  Icon,
  className,
  children,
  ...props
}: SubmitButtonProps): ReactNode {
  const actions = useContext(FormActionsContext);
  const appFormId = useAppFormId();
  const waitId = useId();
  // The form this submits, which comes from the enclosing FormActions, else
  // from the enclosing AppForm. It is the form association, so no caller
  // passes one of its own.
  const formId = actions?.formId ?? appFormId ?? undefined;

  const isSubmitting = actions?.isSubmitting ?? false;
  const isDirty = actions?.isDirty ?? true;
  // A form still waiting for its data cannot be saved: it would write the
  // defaults over what is stored. Its fields are disabled, so this is the same
  // fact said once more for the control that sits outside them.
  const isDisabled = actions?.isDisabled ?? false;
  const isBusy = isSubmitting;
  // The wait this button carries, which stands on it as its visible words.
  const waitingFor = actions?.waitingFor;
  const isBlocked =
    isBusy ||
    isDisabled ||
    actions?.blockedBy !== undefined ||
    waitingFor !== undefined ||
    (requireDirty && isDirty === false);
  // What the button points at: its own wait, then the reason below it. Both
  // can stand at once, and the order is the one they are read in.
  const describedBy = [
    waitingFor === undefined ? undefined : waitId,
    actions?.blockedById,
  ]
    .filter((id) => id !== undefined)
    .join(' ');

  return (
    // The spread comes first on purpose, so the structural props below it cannot
    // be overridden by a caller.
    <Button
      {...props}
      type="submit"
      form={formId}
      className={cn(
        className,
        // A waiting button keeps its full fill. Its words say that it cannot be
        // pressed, and the dim every other blocked control carries takes the
        // sentence below 4.5:1, see
        // contributing/renderer/forms.md#saves-block.
        waitingFor === undefined ? undefined : 'aria-disabled:opacity-100'
      )}
      {...(isBlocked ? { 'aria-disabled': true } : {})}
      {...(describedBy === '' ? {} : { 'aria-describedby': describedBy })}
      onClick={(event) => {
        if (isBlocked) {
          // Stops the submit a click on a submit button would raise, without
          // taking the control out of the tab order the way `disabled` would.
          event.preventDefault();
        }
      }}
      // The spinner is rendered here rather than through `Button`'s own
      // `isLoading`, which sets the native `disabled` this control must not
      // carry. It is what `Button` draws for a waiting button, hidden from the
      // accessible name the same way.
      {...(isBusy || Icon === undefined ? {} : { Icon })}
    >
      {isBusy ? <Spinner aria-hidden="true" /> : null}
      {waitingFor === undefined ? (
        children
      ) : (
        <>
          {/* The action word stays the button's name, the same before, during
          and after the wait, so a reader hears the control rather than a name
          that ticks. The wait is what is seen, and the button points at it,
          which is what reads out the seconds that are left. See
          contributing/renderer/forms.md#saves-block. */}
          <span className="sr-only">{children}</span>
          <span id={waitId} data-slot="submit-wait" aria-hidden="true">
            {waitingFor}
          </span>
        </>
      )}
    </Button>
  );
}
