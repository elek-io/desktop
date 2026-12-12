import { plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { ListIcon, TriangleAlertIcon, XIcon } from 'lucide-react';
import * as React from 'react';
import type {
  ControllerRenderProps,
  FieldPath,
  FieldValues,
} from 'react-hook-form';

import { CollectionIcon } from '@renderer/components/collection-icon';
import { entryTitle } from '@renderer/components/fields/entry-title';
import {
  EntryPickerDialog,
  type PickableEntry,
} from '@renderer/components/pickers/entry-picker-dialog';
import { Button } from '@renderer/components/ui/button';
import { type FieldControlProps } from '@renderer/components/ui/field-controls';
import { useListFocus } from '@renderer/hooks/useListFocus';
import { useProject } from '@renderer/hooks/useProject';
import { useQueriesNoError } from '@renderer/hooks/useQueriesNoError';
import { useQueryNoError } from '@renderer/hooks/useQueryNoError';
import { cn } from '@renderer/lib/utils';
import { queryOptions } from '@renderer/queries';

import {
  type Collection,
  type EntryFieldDefinition,
  type ValueContentReferenceToEntry,
} from '@elek-io/core';

/** One row of the field: a stored reference, and the Entry it points at. */
type ChosenRow = { id: string; pickable: PickableEntry | undefined };

export interface FormEntryFieldProps<
  TFieldValues extends FieldValues,
  TName extends FieldPath<TFieldValues> = FieldPath<TFieldValues>,
> extends FieldControlProps {
  field: ControllerRenderProps<TFieldValues, TName>;
  fieldDefinition: EntryFieldDefinition;
  /** The field's label, which every button of the field names itself with. */
  label: string;
  disabled: boolean;
}

/**
 * The control of an Entry field: a row per chosen Entry with its title, its
 * Collection and Remove, then Choose while the field allows another, which is
 * how ci draws it. A reference to an Entry the field can no longer show, one
 * that is gone or in a Collection the field stopped allowing, keeps its row
 * too, saying so, with Remove.
 *
 * The field is several controls rather than one, so the control-association
 * props land on their container, and every button inside names the field's
 * rules, its description and its error, so each of them is read out with them.
 * `aria-required` never arrives, since a button's role does not take it: Choose
 * carries the word in its accessible name instead.
 */
export function EntryControl<TFieldValues extends FieldValues>({
  field,
  fieldDefinition,
  label,
  disabled,
  className,
  ...controlProps
}: FormEntryFieldProps<TFieldValues>): React.ReactElement {
  const { t } = useLingui();
  const [isPickerOpen, setIsPickerOpen] = React.useState(false);
  const focus = useListFocus();

  const {
    projectId,
    translateContent,
    projectQuery: { data: project, isPending: isReadingProject },
  } = useProject();
  /* eslint-disable lingui/no-unlocalized-strings -- a language code, which is
  the same in every language */
  const titleLanguage = isReadingProject
    ? 'en'
    : project.settings.language.default;
  /* eslint-enable lingui/no-unlocalized-strings */
  const { data: collectionList, isPending: isReadingCollections } =
    useQueryNoError(queryOptions.collections.list({ projectId, limit: 0 }));

  const allowedCollections: Collection[] = isReadingCollections
    ? []
    : fieldDefinition.ofCollections.length > 0
      ? collectionList.list.filter((collection) =>
          fieldDefinition.ofCollections.includes(collection.id)
        )
      : collectionList.list;

  const entryQueries = useQueriesNoError(
    allowedCollections.map((collection) =>
      queryOptions.entries.list({
        projectId,
        collectionId: collection.id,
        limit: 0,
      })
    )
  );
  const isReadingEntries = entryQueries.some((query) => query.isPending);

  const availableEntries: PickableEntry[] = isReadingEntries
    ? []
    : allowedCollections.flatMap((collection, index) => {
        const entryQuery = entryQueries[index];
        if (entryQuery === undefined || entryQuery.isPending) {
          return [];
        }
        return entryQuery.data.list.map((entry) => ({
          entry,
          collection,
          title: entryTitle({
            entry,
            collection,
            language: titleLanguage,
          }),
        }));
      });

  const chosenRefs: ValueContentReferenceToEntry[] = Array.isArray(field.value)
    ? field.value
    : [];
  // A row per stored reference, so what the field draws is what it holds. A
  // reference to an Entry the field can no longer show keeps its row and says
  // so, which is the only way somebody can take it out again.
  // Nothing is drawn as missing while a query is still reading, since the
  // Collections are what the Entries are read per.
  const chosenRows: ChosenRow[] =
    isReadingCollections || isReadingEntries
      ? []
      : chosenRefs.map((reference) => ({
          id: reference.id,
          pickable: availableEntries.find(
            (candidate) => candidate.entry.id === reference.id
          ),
        }));
  const chosenEntries: PickableEntry[] = chosenRows
    .map((row) => row.pickable)
    .filter((pickable): pickable is PickableEntry => pickable !== undefined);
  // The one Collection this field allows, where it allows exactly one, which
  // is what the row that holds no Entry is drawn by.
  const onlyCollection =
    allowedCollections.length === 1 ? allowedCollections[0] : undefined;
  const maxReached =
    fieldDefinition.max !== null && chosenRefs.length >= fieldDefinition.max;
  const describedBy = controlProps['aria-describedby'];
  const isInvalid = controlProps['aria-invalid'] === true;
  // Every button of this field is no input, so each takes no press while the
  // form's own save runs, which leaves the rows readable rather than dimming
  // the field, see
  // contributing/renderer/forms.md#a-form-is-read-only-while-it-saves.
  const isReadOnly = controlProps.readOnly === true;
  const required = fieldDefinition.isRequired;
  // What the dialog is called, and what its button is called. Required belongs
  // to the field rather than to the dialog, so only the button says it.
  const chooseTitle = t`Choose ${label}`;
  const chooseName = required ? t`Choose ${label}, Required` : chooseTitle;
  // The dialog's one line: how many Entries the field allows, which is how ci
  // words it. How many are chosen is the dialog's own, since that changes
  // while it is open, and a field that takes one says nothing about a maximum,
  // since its radio buttons say that themselves.
  const describesTheChoice =
    fieldDefinition.max === null || fieldDefinition.max === 1
      ? t`The Entries this field allows.`
      : t`Up to ${plural(fieldDefinition.max, {
          one: '# Entry',
          other: '# Entries',
        })}.`;
  const rowClassName = cn(
    'flex w-full items-center gap-3 rounded-lg border p-2',
    isInvalid ? 'border-error' : 'border-border'
  );

  /**
   * Core's `valueContentReferenceToEntrySchema` wants `collectionId` beside
   * `id` and `objectType`, and refines it against the definition's
   * `ofCollections`, so the Collection comes off the chosen Entry's own rather
   * than being worked out later.
   */
  function chosen(entries: PickableEntry[]): void {
    field.onChange(
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- react-hook-form cannot reduce a field's value type on a form typed over its caller's values.
      entries.map((pickable) => ({
        id: pickable.entry.id,
        objectType: 'entry' as const,
        collectionId: pickable.collection.id,
      })) as typeof field.value
    );
  }

  /**
   * Takes one Entry out of the field and leaves the focus in the list: on the
   * row that takes its place, else the one before it, else Choose where that
   * can take it, else the list itself. See `useListFocus`.
   */
  function remove(entryId: string): void {
    const staying = chosenRefs.filter((reference) => reference.id !== entryId);
    field.onChange(staying);
    focus.afterRemoval(
      chosenRefs.findIndex((reference) => reference.id === entryId)
    );
  }

  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- The blur is react-hook-form's own, which the group takes for the rows it holds.
    <div
      {...controlProps}
      className={cn('flex flex-col gap-2', className)}
      ref={(element) => {
        field.ref(element);
        focus.listRef(element);
      }}
      onBlur={field.onBlur}
      // The rows and Choose are several controls rather than one, so this is a
      // group named by the field's own label, and it is focusable only to be
      // focused: it is where the focus lands once the last row was removed and
      // Choose is not back yet.
      role="group"
      aria-label={label}
      tabIndex={-1}
    >
      {chosenRows.length === 0 ? (
        <div className={rowClassName} data-slot="field-row">
          <span className="flex h-10 w-16 shrink-0 items-center justify-center rounded-sm bg-muted text-muted-foreground">
            {/* The icon of the one Collection this field allows, which is what
            ci draws in the row that holds no Entry yet. A field that allows
            several has no one Collection to show, so it draws the list. */}
            {onlyCollection === undefined ? (
              <ListIcon className="size-4" />
            ) : (
              <CollectionIcon name={onlyCollection.icon} className="size-4" />
            )}
          </span>
          <span className="flex-1 text-sm text-muted-foreground">
            <Trans>No Entry chosen</Trans>
          </span>
        </div>
      ) : (
        chosenRows.map((row) => {
          const pickable = row.pickable;

          // An Entry this field can no longer show: it is gone, or its
          // Collection is one the field stopped allowing. Core refuses to save
          // it either way, so the row says so and Remove is what repairs it.
          if (pickable === undefined) {
            return (
              <div key={row.id} className={rowClassName} data-slot="field-row">
                <span className="flex h-10 w-16 shrink-0 items-center justify-center rounded-sm bg-muted text-muted-foreground">
                  <TriangleAlertIcon className="size-4" />
                </span>
                <span className="flex-1 text-sm text-muted-foreground">
                  <Trans>This Entry is no longer available</Trans>
                </span>
                {disabled ? null : (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    ref={focus.rowRef}
                    disabled={isReadOnly}
                    aria-describedby={describedBy}
                    aria-label={t`Remove the missing Entry from ${label}`}
                    onClick={() => remove(row.id)}
                    Icon={XIcon}
                  >
                    <Trans>Remove</Trans>
                  </Button>
                )}
              </div>
            );
          }

          const title = pickable.title;

          return (
            <div
              key={pickable.entry.id}
              className={rowClassName}
              data-slot="field-row"
            >
              {/* The box ci draws in place of an Asset's preview, with the
              icon the Entry's own Collection is shown by. */}
              <span
                aria-hidden="true"
                className="flex h-10 w-16 shrink-0 items-center justify-center rounded-sm bg-muted text-muted-foreground"
              >
                <CollectionIcon
                  name={pickable.collection.icon}
                  className="size-4"
                />
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm">{title}</span>
                <span className="text-small text-muted-foreground">
                  {translateContent({
                    key: 'collection.name.plural',
                    record: pickable.collection.name.plural,
                  })}
                </span>
              </span>
              {disabled ? null : (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  ref={focus.rowRef}
                  disabled={isReadOnly}
                  aria-describedby={describedBy}
                  aria-label={t`Remove ${title} from ${label}`}
                  onClick={() => remove(pickable.entry.id)}
                  Icon={XIcon}
                >
                  <Trans>Remove</Trans>
                </Button>
              )}
            </div>
          );
        })
      )}

      {/* Choose stands while the field allows another Entry, which is what ci
      draws, so a field that holds its maximum shows its rows alone. */}
      {disabled || maxReached ? null : (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="self-start"
          ref={focus.addRef}
          disabled={isReadOnly}
          aria-describedby={describedBy}
          aria-label={chooseName}
          onClick={() => setIsPickerOpen(true)}
        >
          <Trans>Choose</Trans>
        </Button>
      )}

      <EntryPickerDialog
        open={isPickerOpen}
        onOpenChange={setIsPickerOpen}
        title={chooseTitle}
        description={describesTheChoice}
        ofCollections={fieldDefinition.ofCollections}
        chosenIds={chosenEntries.map((pickable) => pickable.entry.id)}
        max={fieldDefinition.max}
        onChoose={chosen}
      />
    </div>
  );
}
