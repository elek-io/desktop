import { t } from '@lingui/core/macro';

import { settingsRefusals } from '@renderer/lib/settingsRefusalMessages';

// The words an editor reads for the English Core writes into a refusal of a
// Collection's, a Component's or a field definition's own settings. That
// English is in `lib/settingsRefusalMessages.ts`.
//
// Core raises these with a message of their own, and zod lets a message that
// arrives with an issue outrank every error map, so they are the one refusal
// `lib/refusedValueText.ts` cannot reach. Core gives them no code either, so
// they are matched by the part of their text that stays the same, and anything
// else falls to the one sentence for a refusal nothing knows rather than
// reaching a field as Core wrote it.
//
// See contributing/renderer/forms.md#the-words-a-refused-value-is-explained-in.

/**
 * The words for one refusal Core wrote its own English for, or `null` for one
 * these do not know.
 *
 * Each sentence is read from the message catalog as it is asked for, so a
 * change of language reaches the next refusal.
 */
export function settingsRefusalText(message: string): string | null {
  const { reservedSlug } = settingsRefusals;

  if (message.includes(reservedSlug)) {
    return t`This word is kept for elek.io. Choose another slug.`;
  }
  if (message.includes(settingsRefusals.takenFieldSlug)) {
    return t`Another field already uses this slug. Choose another one.`;
  }
  if (message.includes(settingsRefusals.minAboveMax)) {
    return t`The minimum can't be above the maximum.`;
  }
  if (message.includes(settingsRefusals.defaultNotAnOption)) {
    return t`Choose the Default Value from the options above.`;
  }
  if (
    message.includes(settingsRefusals.defaultLengthOutOfRange) ||
    message.includes(settingsRefusals.defaultOutOfRange)
  ) {
    return t`The Default Value doesn't fit between the minimum and the maximum.`;
  }
  if (message.includes(settingsRefusals.uniqueWithDefault)) {
    return t`A unique field takes no Default Value, since every Entry would start with the same one.`;
  }
  if (message.includes(settingsRefusals.badSeparator)) {
    return t`Choose a separator from the list.`;
  }
  if (message.includes(settingsRefusals.taskListsWithoutLists)) {
    return t`Task lists need Lists as well.`;
  }
  if (message.includes(settingsRefusals.slugFromItself)) {
    return t`A slug can't be written from itself.`;
  }
  if (message.includes(settingsRefusals.duplicateSlugSource)) {
    return t`This field is in the list twice.`;
  }
  if (message.includes(settingsRefusals.goneSlugSource)) {
    return t`This field is gone. Take it out of the list.`;
  }
  if (message.includes(settingsRefusals.unusableSlugSource)) {
    return t`A slug can only be written from a text field.`;
  }
  if (message.includes(settingsRefusals.slugInComponent)) {
    return t`A Component holds no slug field. Choose another type.`;
  }
  if (message.includes(settingsRefusals.uniqueInComponent)) {
    return t`A Component's fields can't be unique.`;
  }
  if (message.includes(settingsRefusals.markdownDefault)) {
    return t`This Default Value holds something the field doesn't allow.`;
  }
  if (message.includes(settingsRefusals.goneEntryTitleField)) {
    return goneEntryTitleFieldText();
  }
  if (message.includes(settingsRefusals.unusableEntryTitleField)) {
    return unusableEntryTitleFieldText();
  }

  return null;
}

/**
 * The words for the field a Collection chose to title its Entries being gone.
 *
 * A Collection's settings say it beside the choice and below Save before a
 * save, and Core refuses the same thing after one, so both read the same
 * sentence, see `forms/collection-form.tsx`.
 */
export function goneEntryTitleFieldText(): string {
  return t`The field for the Entry title is gone. Choose another one.`;
}

/** The same for a chosen field whose type cannot title an Entry. */
export function unusableEntryTitleFieldText(): string {
  return t`This field can't hold the Entry title. Choose another one.`;
}
