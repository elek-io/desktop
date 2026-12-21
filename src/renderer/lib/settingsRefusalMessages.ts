// The English Core writes into a refusal of a Collection's, a Component's or a
// field definition's own settings, which `lib/settingsRefusals.ts` replaces
// with words an editor uses.
//
// It imports nothing, so a spec that runs in Node can read it. The words
// beside it use Lingui's macros, which only the build compiles.
//
// See contributing/renderer/forms.md#the-words-a-refused-value-is-explained-in.

/**
 * The part of each message that stays the same, so the ones Core writes a
 * value of its own into are matched by the rest. Most of them open with it,
 * and the one that names the field's own type carries it after that type, so
 * each is looked for anywhere in the message rather than at its start.
 */
/* eslint-disable lingui/no-unlocalized-strings -- Core's own English, matched
   so it can be replaced, and never shown. */
export const settingsRefusals = {
  /** A slug Core keeps for itself, such as `settings`. */
  reservedSlug: 'This slug is reserved and cannot be used',
  /** A slug another field of the same object already holds. */
  takenFieldSlug: 'Slug already in use',
  /** A minimum above the maximum. */
  minAboveMax: 'min must be less than or equal to max',
  /** A Default Value that is not one of the options. */
  defaultNotAnOption: 'The default value must be one of the defined options',
  /** A Default Value whose length is outside the field's own bounds. */
  defaultLengthOutOfRange:
    'The default value length must be within the min and max range',
  /** A Default Value outside the field's own bounds. */
  defaultOutOfRange: 'The default value must be within the min and max range',
  /** A Default Value on a field every Entry has to hold a different Value in. */
  uniqueWithDefault: 'A unique field cannot have a default value',
  /** A separator that is not one of the ones a web address takes. */
  badSeparator: 'Separator must be empty or one of',
  /** Task lists without the lists they sit in. */
  taskListsWithoutLists: 'taskListItems requires lists to be enabled',
  /** A slug written from itself. */
  slugFromItself: 'A slug field cannot reference itself as a source',
  /** The same field twice in the list a slug is written from. */
  duplicateSlugSource: 'Duplicate slug source field definition',
  /** A field the slug is written from that the object no longer holds. */
  goneSlugSource: 'Slug source field definition does not exist in this',
  /** A field a slug cannot be written from. */
  unusableSlugSource: 'A slug source must be a non-slug string field',
  /** A slug field inside a Component, which Core enforces per Collection. */
  slugInComponent: 'Slug fields are not supported inside Components',
  /** A unique field inside a Component, for the same reason. */
  uniqueInComponent: 'Unique fields are not supported inside Components',
  /** A markdown Default Value the field's own features do not allow. */
  markdownDefault: 'defaultValue:',
  /** The field chosen to title an Entry that this Collection no longer holds. */
  goneEntryTitleField:
    'The field definition that titles an Entry does not exist in this',
  /** A field chosen to title an Entry whose type cannot. */
  unusableEntryTitleField: 'field definition cannot title an Entry',
} as const;
/* eslint-enable lingui/no-unlocalized-strings */
