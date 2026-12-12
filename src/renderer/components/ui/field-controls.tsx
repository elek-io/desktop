import * as React from 'react';
import type { ControllerRenderProps, FieldValues } from 'react-hook-form';

import { Checkbox } from '@renderer/components/ui/checkbox';
import { Input } from '@renderer/components/ui/input';
import { Switch } from '@renderer/components/ui/switch';
import { Textarea } from '@renderer/components/ui/textarea';
import { numberFromInput, textFromInput } from '@renderer/lib/fieldValues';

// The value-typed controls more than one field type and more than one
// hand-written form share. What a single field type knows stays in its own
// folder, see components/fields/. Each control places the control-association
// props on its real focusable element, so a label, a description and an error
// always point at something a user can focus.
//
// See contributing/renderer/forms.md.

/**
 * Control-association props a control spreads onto its real input, so the
 * label's `htmlFor`, the description and the error all point at a focusable
 * element. `aria-required` rides along on the same bag, since no field emits
 * the native `required`.
 */
export interface FieldControlProps {
  id?: string;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
  'aria-required'?: boolean;
  /**
   * The control's own name, where what names the field is more than its label
   * shows, such as a row of a refused change naming the Entry and the section
   * its Value belongs to. Set only where a caller named the field itself, so
   * every other control is named by its label as before, see
   * `FieldFromDefinition`.
   */
  'aria-label'?: string;
  /**
   * Set while the form's own save is running, so an input refuses a keystroke
   * instead of taking an edit the state the save brings back would drop. It
   * keeps its focus and its look, which `disabled` would both take away, see
   * contributing/renderer/forms.md#a-form-is-read-only-while-it-saves.
   */
  readOnly?: boolean;
  className?: string;
}

export interface TextControlProps<
  TFieldValues extends FieldValues,
> extends Omit<React.ComponentProps<'input'>, 'type'> {
  field: ControllerRenderProps<TFieldValues>;
  /** The HTML input type, which a field type's own folder decides. */
  type: React.ComponentProps<'input'>['type'];
  /**
   * How the typed text becomes the Value's content. A numeric input yields a
   * number and every other one text, which is the contract an input carries
   * rather than anything a field type decides.
   */
  transform?: (value: string) => unknown;
}

/**
 * A text input bound to one Value. It owns the one contract every scalar Value
 * shares: an empty input is `null`, never an empty string.
 */
export function TextControl<TFieldValues extends FieldValues>({
  field,
  type,
  transform = type === 'number' ? numberFromInput : textFromInput,
  ...props
}: TextControlProps<TFieldValues>): React.ReactElement {
  return (
    <Input
      type={type}
      // A numeric input steps by whole numbers unless it is told otherwise,
      // which marks a decimal somebody typed as a step mismatch and snaps the
      // spinner past it. zod is the sole validator here, so the input carries
      // no bound of its own and leaves the step open, see
      // contributing/renderer/forms.md#form-invariants.
      {...(type === 'number' ? { step: 'any' } : {})}
      {...field}
      // Content can be null (cleared) or undefined (language absent from the
      // partial record); the input needs a string either way
      value={field.value ?? ''}
      onChange={(event) => field.onChange(transform(event.target.value))}
      {...props}
    />
  );
}

export interface TextareaControlProps<
  TFieldValues extends FieldValues,
> extends React.ComponentProps<'textarea'> {
  field: ControllerRenderProps<TFieldValues>;
}

/** A multi-line text input bound to one Value, with the same null contract. */
export function TextareaControl<TFieldValues extends FieldValues>({
  field,
  ...props
}: TextareaControlProps<TFieldValues>): React.ReactElement {
  return (
    <Textarea
      {...field}
      value={field.value ?? ''}
      onChange={(event) => field.onChange(textFromInput(event.target.value))}
      {...props}
    />
  );
}

/**
 * What a switch and a checkbox are handed on top of the control's own props.
 *
 * Both are bound to one boolean Value and both answer a form that is saving
 * the same way, so the two take one contract.
 */
interface BooleanControlProps<TFieldValues extends FieldValues> {
  field: ControllerRenderProps<TFieldValues>;
  /** Set while the form's own save runs, see `FieldControlProps`. */
  readOnly?: boolean | undefined;
}

/**
 * What a switch and a checkbox pass their primitive: on where the Value is
 * `true` and off everywhere else, and no change while the form saves.
 *
 * Reading the Value as it is would hand the control `undefined` on the first
 * draw of a form whose Value has not arrived yet, which it takes as having no
 * state of its own to follow. It would then keep drawing the state it started
 * in and ignore the Value for good, so a stored `true` would read as off, be
 * announced off, and take a first click that changes nothing.
 *
 * Neither is an input, so each refuses the change itself while the form's own
 * save runs rather than carrying `readonly`, which keeps its focus and its
 * look, see contributing/renderer/forms.md#a-form-is-read-only-while-it-saves.
 */
function booleanControlOf<TFieldValues extends FieldValues>({
  field,
  readOnly,
}: BooleanControlProps<TFieldValues>): {
  checked: boolean;
  'aria-readonly': true | undefined;
  onCheckedChange: (checked: boolean) => void;
} {
  return {
    checked: field.value === true,
    'aria-readonly': readOnly === true ? true : undefined,
    onCheckedChange: (checked) => {
      if (readOnly === true) {
        return;
      }
      field.onChange(checked);
    },
  };
}

export interface SwitchControlProps<TFieldValues extends FieldValues>
  extends
    Omit<React.ComponentProps<typeof Switch>, 'readOnly'>,
    BooleanControlProps<TFieldValues> {}

/** A switch bound to one boolean Value, see `booleanControlOf`. */
export function SwitchControl<TFieldValues extends FieldValues>({
  field,
  readOnly,
  ...props
}: SwitchControlProps<TFieldValues>): React.ReactElement {
  return (
    <Switch {...field} {...booleanControlOf({ field, readOnly })} {...props} />
  );
}

export interface CheckboxControlProps<TFieldValues extends FieldValues>
  extends
    Omit<React.ComponentProps<typeof Checkbox>, 'readOnly'>,
    BooleanControlProps<TFieldValues> {}

/**
 * A checkbox bound to one boolean Value, which is how ci draws a field
 * definition's Required and Unique. It carries the switch's contract, see
 * `booleanControlOf`.
 */
export function CheckboxControl<TFieldValues extends FieldValues>({
  field,
  readOnly,
  ...props
}: CheckboxControlProps<TFieldValues>): React.ReactElement {
  return (
    <Checkbox
      {...field}
      {...booleanControlOf({ field, readOnly })}
      {...props}
    />
  );
}
