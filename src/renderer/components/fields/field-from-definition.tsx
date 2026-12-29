import { Trans, useLingui } from '@lingui/react/macro';
import * as React from 'react';
import type { ReactElement, ReactNode } from 'react';
import {
  useWatch,
  type ControllerRenderProps,
  type FieldPath,
  type FieldValues,
  type UseFormReturn,
} from 'react-hook-form';

import { DragHandle, DragHead } from '@renderer/components/drag-and-drop';
import { fieldModule } from '@renderer/components/fields';
import { isMissingValue } from '@renderer/components/fields/missing-values';
import {
  AppField,
  FieldShell,
  type AppFieldRenderProps,
  type FieldRefusal,
} from '@renderer/components/ui/app-form';
import {
  AddedTag,
  ChangedTag,
  Marked,
  Marks,
  RemovedTag,
} from '@renderer/components/ui/change-marks';
import { type FieldControlProps } from '@renderer/components/ui/field-controls';
import { useErrorTarget } from '@renderer/hooks/useAppFormContext';
import { useFieldGroupLabel } from '@renderer/hooks/useFieldGroupLabel';
import { useFormLanguage } from '@renderer/hooks/useFormLanguage';
import { useProject } from '@renderer/hooks/useProject';
import { type DefinitionMark } from '@renderer/lib/definitionMarks';
import { fieldRulesLine } from '@renderer/lib/fieldRules';
import { unknownRefusalText } from '@renderer/lib/refusedValueText';
import { cn, fieldWidth, languageName } from '@renderer/lib/utils';
import { valueMarks, type ValueMark } from '@renderer/lib/valueMarks';

import type { FieldDefinition, FieldDefinitionGroup } from '@elek-io/core';

// A field drawn from a field definition, and the non-editable preview of one.
// Both go through the one field shell, so a generated field and a hand-written
// one are the same field.
//
// See contributing/renderer/dynamic-form-field-generation.md.

/**
 * The control-association props the shell minted, with the name a caller gave
 * the field and with `aria-required` kept only where the control's role allows
 * it.
 *
 * The name is carried on the control rather than left to the label, because a
 * label of more than one line is flattened into the name without the
 * punctuation between its lines, and a row of a refused change is named by the
 * Entry and the section its Value belongs to.
 *
 * `aria-required` the shell offers to every required field, since required is
 * one fact about a field. Which roles accept it is the field type's own answer,
 * so its folder says so, and the attribute is dropped rather than set to false,
 * so it never lands on a role that does not allow it at all.
 */
function controlPropsFor(
  fieldDefinition: FieldDefinition,
  controlProps: FieldControlProps,
  named: string | undefined
): FieldControlProps {
  const withName =
    named === undefined
      ? controlProps
      : { ...controlProps, 'aria-label': named };

  if (fieldModule(fieldDefinition).acceptsAriaRequired) {
    return withName;
  }

  const { 'aria-required': _dropped, ...allowed } = withName;
  return allowed;
}

// TTransformedValues is defaulted and never read: only `control` and
// `formState.errors` are used, and both are typed by TFieldValues alone.
// Carrying the generic lets a caller pass its form as it is, instead of erasing
// the third generic through a cast. See contributing/renderer/forms.md#form-typing.
export interface FieldFromDefinitionProps<
  TFieldValues extends FieldValues,
  TTransformedValues extends FieldValues = TFieldValues,
> {
  fieldDefinition: FieldDefinition;
  form: UseFormReturn<TFieldValues, unknown, TTransformedValues>;
  /**
   * The path to the field's `content`, without a language. Which type's Value
   * is per-language is its folder's to know, so the language is appended here
   * rather than at every call site.
   */
  name: FieldPath<TFieldValues>;
  /**
   * What names this field instead of its definition's own label, where one
   * field stands for one Entry: the rows of a refused change name the Entry
   * each Value belongs to beside the field, and the section it sits in below
   * them. `text` is the whole of it as one line, which names the control
   * itself, so what a screen reader reads is the row's own words rather than
   * the label's lines run together.
   */
  label?: { node: ReactNode; text: string };
  /**
   * What the field says while its required Value is still missing, where that
   * is something other than the language it is missing in: the rows of a
   * refused change say that the change cannot be saved yet.
   */
  missingWarning?: ReactNode;
  className?: string;
}

/**
 * One field built from a field definition and bound to any path: the label, the
 * control from the type's folder, the description and the error, all in the one
 * field shell.
 *
 * The same field fills an Entry and a section of a dynamic field. The language
 * it edits comes from the switch above the whole form rather than from a dialog
 * of its own, see `useFormLanguage`.
 */
export function FieldFromDefinition<
  TFieldValues extends FieldValues,
  TTransformedValues extends FieldValues = TFieldValues,
>({
  form,
  name,
  fieldDefinition,
  label: naming,
  missingWarning,
  className,
}: FieldFromDefinitionProps<
  TFieldValues,
  TTransformedValues
>): React.ReactElement {
  const { t } = useLingui();
  const { translateContent, formatInUserLocale } = useProject();
  const { language, defaultLanguage } = useFormLanguage();
  const module = fieldModule(fieldDefinition);
  // A per-language Value is bound one level deeper, at the language the switch
  // above the fields shows. A dynamic field's Value is one flat array, so it
  // binds to `content` itself. FieldPath cannot reduce the appended path for an
  // unresolved generic, so it is asserted here.
  const leafName = module.translatable
    ? // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- react-hook-form cannot reduce a field's path on a form typed over its caller's values.
      (`${name}.${language}` as FieldPath<TFieldValues>)
    : name;
  // The path of the same Value in the Project's default language, which stands
  // below this one while this language is still missing it. A field that cannot
  // be translated from anything points at the path it already draws, so there
  // is no second path to watch for it.
  const translateFromName =
    module.translatable && language !== defaultLanguage
      ? // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- react-hook-form cannot reduce a field's path on a form typed over its caller's values.
        (`${name}.${defaultLanguage}` as FieldPath<TFieldValues>)
      : leafName;
  // Both are watched rather than read once, because whether this field is
  // missing its Value and what it would be translated from both change while
  // somebody types, in this language and in the default one.
  //
  // Each is watched at the one path it is read from, and `exact` keeps a Value
  // below that path out of it. A field holding sections is bound to the list
  // itself, so without that it was handed every Value typed inside any of its
  // sections and drew the whole list again on each of them.
  const leafValue: unknown = useWatch({
    control: form.control,
    name: leafName,
    exact: true,
  });
  const defaultLanguageValue: unknown = useWatch({
    control: form.control,
    name: translateFromName,
    exact: true,
  });
  const definitionLabel = translateContent({
    key: 'fieldDefinition.label',
    record: fieldDefinition.label,
  });
  // The label as text, which names the control, and the label as it stands
  // above it, which a caller may draw as more than text.
  const label = naming?.text ?? definitionLabel;
  const shownLabel = naming?.node ?? definitionLabel;
  const description =
    fieldDefinition.description === null
      ? null
      : translateContent({
          key: 'fieldDefinition.description',
          record: fieldDefinition.description,
        });

  // The words for a refusal Core wrote its own English for, from the field
  // type it landed on. Everything zod refuses is worded by the error map
  // `lib/refusedValueText.ts` installs. Core's own refusals carry a message
  // that outranks that map, so the type's folder words them instead, and one
  // sentence stands for a refusal no folder knows. Either way Core's English
  // never reaches the field.
  const coreRefusalText = (refusal: FieldRefusal): string =>
    module.coreRefusalText?.({ ...refusal, fieldDefinition }) ??
    unknownRefusalText();

  // Whether this field is one of the Values the language on screen is still
  // missing. It is the one answer the count under Save and the switch above
  // the fields read, asked for this one field, so the three never disagree. It
  // reads the whole Value, so the Value watched above is put back under the
  // language it was bound at where the field holds one per language.
  const isMissing = isMissingValue({
    fieldDefinition,
    content: module.translatable ? { [language]: leafValue } : leafValue,
    language,
    defaultLanguage,
  });
  // What the Value reads as in the Project's default language, so somebody
  // translating has the text they are translating in front of them. It stands
  // only below a Value that is missing, and never below the default language
  // itself, which is what it would be read from.
  const translateFrom =
    isMissing && translateFromName !== leafName
      ? module.renderValue({
          content: { [defaultLanguage]: defaultLanguageValue },
          fieldDefinition,
          language: defaultLanguage,
          formatInUserLocale,
        })
      : null;
  const defaultLanguageName = languageName(defaultLanguage);
  const shownLanguageName = languageName(language);
  // The whole Value is claimed, not only the language on screen, because a
  // refusal in a language this form is not drawing is answered by the mark the
  // switch above the fields puts on that language rather than by the form's
  // backstop for a bug, see
  // contributing/renderer/forms.md#when-an-error-has-no-field-to-land-on.
  useErrorTarget(name);

  return (
    <AppField
      form={form}
      name={leafName}
      label={shownLabel}
      rules={module.rules(fieldDefinition)}
      coreRefusalText={coreRefusalText}
      {...(description === null ? {} : { description })}
      {...(isMissing
        ? {
            warning: missingWarning ?? t`Missing in ${shownLanguageName}`,
          }
        : {})}
      {...(translateFrom === null
        ? {}
        : {
            translateFrom: t`In ${defaultLanguageName}: ${translateFrom}`,
          })}
      className={cn(
        `col-span-12 ${fieldWidth(fieldDefinition.inputWidth)}`,
        className
      )}
    >
      {({ field, controlProps }: AppFieldRenderProps<TFieldValues>) => (
        // The fragment is what makes this an element rather than any node a
        // field type's control may answer with.
        <>
          {module.Control({
            field,
            fieldDefinition,
            disabled: fieldDefinition.isDisabled || field.disabled === true,
            controlProps: controlPropsFor(
              fieldDefinition,
              controlProps,
              naming?.text
            ),
            label,
          })}
        </>
      )}
    </AppField>
  );
}

export interface FieldDefinitionGroupProps extends Omit<
  React.ComponentProps<'div'>,
  'children'
> {
  fieldDefinitionGroup: FieldDefinitionGroup;
  /** The row gap of the grid inside it, which each screen sets its own. */
  bodyClassName?: string;
  /**
   * The fields of the group, drawn by whoever draws the group. A group handed
   * none says that it holds none.
   */
  children: ReactNode;
  /**
   * Opens the group's settings. Undefined where a group is read rather than
   * edited, and then its head is not a control at all.
   */
  onChoose?: (() => void) | undefined;
  /**
   * Registers the head's own control, which is where the focus lands once the
   * row before it was removed, see `useListFocus`.
   */
  rowRef?: React.RefCallback<HTMLElement> | undefined;
  /** Whether this is the group whose settings the pane beside it shows. */
  isChosen?: boolean;
  /** Whether the chosen group can be dragged to another place. */
  isDraggable?: boolean;
}

/**
 * A group of fields: its label on a ruled head, then its fields in the same
 * grid of twelve the fields around it stand in.
 *
 * It is the one part of a Collection that is drawn the same wherever its fields
 * are: filled in an Entry, as previews in the settings, and read in the
 * History. In the settings the head is one control that opens the group's own
 * settings, and the chosen head takes the muted surface and the bar a chosen
 * field's row takes, as ci draws a chosen row.
 *
 * A group with no fields in it says so, wherever it is drawn, rather than
 * standing as a head with nothing under it. A Collection's settings hand in
 * that sentence themselves, since there it is also the box a field is dropped
 * into.
 */
export function FieldDefinitionGroup({
  fieldDefinitionGroup,
  bodyClassName,
  className,
  children,
  onChoose,
  rowRef,
  isChosen = false,
  isDraggable = false,
  ...rest
}: FieldDefinitionGroupProps): ReactElement {
  const { t } = useLingui();
  const label = useFieldGroupLabel()(fieldDefinitionGroup);

  return (
    <div
      {...rest}
      data-slot="field-definition-group"
      // A group of fields rather than a `fieldset`, as a dynamic field's
      // sections are, so its head can hold the control that opens it.
      role="group"
      aria-label={label}
      className={cn('col-span-12', className)}
    >
      {/* A drop on this group is a drop on its head, since its own box holds
      the rows inside it, see `DraggableComponent`. */}
      <DragHead>
        <div
          data-slot="field-definition-group-head"
          // The mark of a chosen group goes on its head alone, as ci asks.
          data-chosen={isChosen}
          className={cn(
            'relative mb-3 flex items-center gap-2 border-b py-2',
            // The chosen head alone bleeds out to the pane's edge, which is
            // where ci draws its surface and its bar, as a chosen field's row
            // does. The grip then sits in the room that leaves on the left.
            isChosen
              ? '-mx-(--pane-edge) bg-muted px-(--pane-edge) shadow-[inset_2px_0_0_var(--color-foreground)]'
              : null
          )}
        >
          <span className="min-w-0 flex-1 truncate text-label">{label}</span>
          {onChoose === undefined ? null : (
            // The whole head, as one control over the group it names. Its ring
            // sits inside its own edge, as the rows beside it have it, since
            // the chosen head reaches the pane's edge.
            <button
              type="button"
              aria-pressed={isChosen}
              aria-label={t`Settings of the ${label} field group`}
              className="absolute inset-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
              onClick={onChoose}
              {...(rowRef === undefined ? {} : { ref: rowRef })}
            />
          )}
          {/* Above the head's own control, so dragging the chosen group stays
          possible for whoever prefers it, as ci keeps it. */}
          {isChosen && isDraggable ? (
            <DragHandle className="absolute top-1.5 left-1 z-10 size-5 bg-transparent" />
          ) : null}
        </div>
      </DragHead>
      <div
        data-slot="field-definition-group-fields"
        className={cn('grid grid-cols-12 gap-x-6', bodyClassName)}
      >
        {React.Children.count(children) === 0 ? (
          <p className="col-span-12 py-2 text-muted-foreground">
            <Trans>No fields in this group yet.</Trans>
          </p>
        ) : (
          children
        )}
      </div>
    </div>
  );
}

/**
 * The field's label as a change marks it: underlined where the field was
 * added, struck through where it went, and word by word where the label itself
 * changed.
 */
function markedLabel(
  label: string,
  before: string | undefined,
  mark: DefinitionMark | null
): ReactNode {
  if (mark === null) {
    return label;
  }

  if (mark.kind === 'added' || mark.kind === 'removed') {
    return <Marked mark={mark.kind}>{label}</Marked>;
  }

  return (
    <Marks
      marks={valueMarks({
        before: before ?? '',
        after: label,
        readsAsWords: true,
      })}
    />
  );
}

/** What happened to the field, in the word ci puts right after its label. */
function MarkTag({ mark }: { mark: DefinitionMark }): ReactElement {
  if (mark.kind === 'added') {
    return <AddedTag />;
  }
  if (mark.kind === 'removed') {
    return <RemovedTag />;
  }
  return <ChangedTag />;
}

/**
 * The rules of a field a change touched, as the runs to draw at the top right:
 * the type it was and the type it is where that changed, then the rules it had
 * and the rules it has.
 *
 * The old line is built from the field as it stood, through that state's own
 * module, since a change of the type changes which module words the rules.
 */
function markedRules(
  fieldDefinition: FieldDefinition,
  before: FieldDefinition
): ValueMark[] {
  const beforeModule = fieldModule(before);
  const module = fieldModule(fieldDefinition);
  /**
   * The runs with a space between a rule that went and the rule that came.
   *
   * What runs together on screen is read out as one word, so a limit that
   * went from 200 to 400 would be read as "up to 200400 characters", a number
   * that never stood anywhere. ci separates the two the same way, see the
   * `<del>` and `<ins>` of its own marked Value.
   */
  const apart = (marks: ValueMark[]): ValueMark[] =>
    marks.flatMap((run, at) =>
      run.mark === 'added' && marks[at - 1]?.mark === 'removed'
        ? [{ text: ' ', mark: null }, run]
        : [run]
    );
  // Whether the same folder still words this field, which is what a changed
  // type comes down to. The registry answers one module per type, so the two
  // modules say it without this asking which type either of them is.
  const types =
    beforeModule === module
      ? []
      : apart(
          valueMarks({
            before: before.fieldType,
            after: fieldDefinition.fieldType,
            readsAsWords: false,
          })
        );
  const rules = apart(
    valueMarks({
      before: fieldRulesLine(beforeModule.rules(before)) ?? '',
      after: fieldRulesLine(module.rules(fieldDefinition)) ?? '',
      readsAsWords: true,
    })
  );

  if (types.length === 0) {
    return rules;
  }
  if (rules.length === 0) {
    return types;
  }
  // The same separator the rules of one field are read with, so the type
  // stands in front of them as one more thing the field says about itself.
  return [...types, { text: ', ', mark: null }, ...rules];
}

export interface FieldDefinitionPreviewProps extends Omit<
  React.ComponentProps<'div'>,
  'children'
> {
  fieldDefinition: FieldDefinition;
  /**
   * What a change did to this field, where the History draws it: added, gone,
   * or changed with the field as it stood before. `null` in the settings
   * themselves, where nothing is marked, see `lib/definitionMarks.ts`.
   */
  mark?: DefinitionMark | null;
  /**
   * Opens this field's settings. Undefined where the fields are read rather
   * than edited, and then the row is not a control at all.
   */
  onChoose?: (() => void) | undefined;
  /**
   * Registers the row's own control, which is where the focus lands once the
   * field before it was removed, see `useListFocus`.
   */
  rowRef?: React.RefCallback<HTMLElement> | undefined;
  /** Whether this is the field whose settings the pane beside it shows. */
  isChosen?: boolean;
  /** Whether the chosen field can be dragged to another place. */
  isDraggable?: boolean;
  className?: string;
}

/**
 * One field as editors see it, which is how a Collection's and a Component's
 * settings show the fields they define.
 *
 * It draws the same shell as a real field, with no form behind it: the control
 * holds a static, disabled Value from the type's folder, so there are no
 * phantom form paths and the label still names a real, disabled control.
 *
 * The whole row opens the field's settings, so there is one way in and a
 * pointer hits it wherever it lands. The chosen row takes the muted surface
 * and the bar, as ci draws a chosen row, and keeps the grip for those who drag.
 */
export function FieldDefinitionPreview({
  fieldDefinition,
  mark = null,
  onChoose,
  rowRef,
  isChosen = false,
  isDraggable = false,
  className,
  ...rest
}: FieldDefinitionPreviewProps): React.ReactElement {
  const { t } = useLingui();
  const { translateContent } = useProject();
  const module = fieldModule(fieldDefinition);
  const label = translateContent({
    key: 'fieldDefinition.label',
    record: fieldDefinition.label,
  });
  // What the field was called before this change, which is what its label is
  // marked against where the label itself changed.
  const labelBefore =
    mark?.kind === 'changed'
      ? translateContent({
          key: 'fieldDefinition.label',
          record: mark.before.label,
        })
      : undefined;
  const description =
    fieldDefinition.description === null
      ? null
      : translateContent({
          key: 'fieldDefinition.description',
          record: fieldDefinition.description,
        });
  const previewField: ControllerRenderProps<FieldValues> = {
    name: `preview-${fieldDefinition.id}`,
    value: module.previewContent(fieldDefinition),
    onChange: () => {},
    onBlur: () => {},
    ref: () => {},
  };

  return (
    <div
      {...rest}
      data-slot="field-definition-preview"
      data-chosen={isChosen}
      data-changed={mark !== null}
      className={cn(
        'relative col-span-12 py-2',
        fieldWidth(fieldDefinition.inputWidth),
        // A field this change touched takes the bar 12 px to its left, in the
        // gap of the grid, as every changed field of the History does, and
        // keeps a gap above it where the change is scrolled to it, see
        // `history/settings-change.tsx`.
        mark === null
          ? null
          : 'scroll-mt-3 before:absolute before:inset-y-0 before:-left-3 before:w-0.5 before:rounded-full before:bg-foreground',
        // Every preview stands on the same text edge as the fields above it,
        // and the chosen row alone bleeds out to the pane's edge, which is
        // where ci draws its surface and its bar.
        isChosen
          ? '-mx-(--pane-edge) bg-muted px-(--pane-edge) shadow-[inset_2px_0_0_var(--color-foreground)]'
          : null,
        className
      )}
    >
      <FieldShell
        label={
          <>
            {markedLabel(label, labelBefore, mark)}
            {mark === null ? null : <MarkTag mark={mark} />}
          </>
        }
        rules={module.rules(fieldDefinition)}
        {...(mark?.kind === 'changed'
          ? { rulesMarks: markedRules(fieldDefinition, mark.before) }
          : {})}
        {...(description === null ? {} : { description })}
      >
        {(controlProps): ReactNode =>
          module.Control({
            field: previewField,
            fieldDefinition,
            disabled: true,
            // The preview is named by the field's own label, which stands
            // above it, so the control takes no name of its own.
            controlProps: controlPropsFor(
              fieldDefinition,
              controlProps,
              undefined
            ),
            label,
          })
        }
      </FieldShell>
      {onChoose === undefined ? null : (
        // The whole row, as one control over the field it shows. Its own
        // name says what it opens, since the field below it is a preview
        // rather than something to fill in here. Its ring sits inside its own
        // edge, as the rows of the lists beside it have it, since the chosen
        // row reaches the pane's edge.
        <button
          type="button"
          aria-pressed={isChosen}
          aria-label={t`Settings of the ${label} field`}
          className="absolute inset-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
          onClick={onChoose}
          {...(rowRef === undefined ? {} : { ref: rowRef })}
        />
      )}
      {/* Above the row's own control, so dragging the chosen field stays
      possible for whoever prefers it, as ci keeps it. */}
      {isChosen && isDraggable ? (
        <DragHandle className="absolute top-2.5 left-1 z-10 size-5 bg-transparent" />
      ) : null}
    </div>
  );
}
