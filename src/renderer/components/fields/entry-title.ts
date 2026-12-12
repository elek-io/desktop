import { t } from '@lingui/core/macro';

import { fieldModule } from '@renderer/components/fields';

import {
  flattenFieldDefinitions,
  type Collection,
  type Entry,
  type SupportedLanguage,
} from '@elek-io/core';

/**
 * The one way Desktop names an Entry.
 *
 * An Entry has no title of its own, so it is named by the one field its
 * Collection chose for that, which Core keeps in
 * `entryTitleFieldDefinitionId`. Only that field is read, so reordering a
 * Collection's fields renames nothing. Core allows a one-line field type
 * there, and that type's own module answers what its Value reads as, in the
 * language the screen shows and otherwise in any language that holds
 * something.
 *
 * Where the chosen field holds nothing in any language, or nothing its own
 * module reads as text, as a choice between numbers holds, ci's word for an
 * Entry without a title stands in, so a row, a picker and a breadcrumb always
 * say something rather than an id, see ci's `docs/desktop.md`.
 *
 * Every place that names an Entry calls this: the list of Entries, the Entry
 * picker, the markdown editor's reference picker, the breadcrumb, the History
 * and the sync dialog.
 */
export function entryTitle({
  entry,
  collection,
  language,
}: {
  entry: Entry;
  /** The Collection the Entry belongs to, which holds the choice. */
  collection: Collection;
  /** The language the screen shows, preferred over every other. */
  language: SupportedLanguage;
}): string {
  const fieldDefinition = flattenFieldDefinitions(
    collection.fieldDefinitions
  ).find(
    (candidate) => candidate.id === collection.entryTitleFieldDefinitionId
  );
  const value =
    fieldDefinition === undefined
      ? undefined
      : entry.values[fieldDefinition.slug];
  const title =
    fieldDefinition === undefined || value === undefined
      ? null
      : fieldModule(fieldDefinition).titleText({
          content: value.content,
          language,
        });

  return title === null || title === '' ? t`Untitled` : title;
}
