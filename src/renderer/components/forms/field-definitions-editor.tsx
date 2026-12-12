import { Trans, useLingui } from '@lingui/react/macro';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CornerLeftUpIcon,
  EllipsisIcon,
  GroupIcon,
  PlusIcon,
  Trash2Icon,
  XIcon,
} from 'lucide-react';
import { useId, type ReactElement } from 'react';
import {
  useWatch,
  type FieldPath,
  type FieldValues,
  type UseFormReturn,
} from 'react-hook-form';

import {
  DraggableComponent,
  SortableFieldArray,
  SortableGroupFields,
  type SortableRow,
} from '@renderer/components/drag-and-drop';
import { fieldModule, fieldTypeGroups } from '@renderer/components/fields';
import {
  FieldDefinitionGroup,
  FieldDefinitionPreview,
} from '@renderer/components/fields/field-from-definition';
import { type FieldDefinitionsOwner } from '@renderer/components/fields/module';
import {
  DefinitionTexts,
  FieldDefinitionEditor,
} from '@renderer/components/forms/field-definition-editor';
import { PaneHead } from '@renderer/components/pane';
import { FieldSubtreeError } from '@renderer/components/ui/app-form';
import { Button } from '@renderer/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@renderer/components/ui/dropdown-menu';
import { ScrollArea } from '@renderer/components/ui/scroll-area';
import { useAppFormIsSaving } from '@renderer/hooks/useAppFormContext';
import {
  type DefinitionsEditorState,
  type RowPlace,
} from '@renderer/hooks/useDefinitionsEditor';
import { useFieldGroupLabel } from '@renderer/hooks/useFieldGroupLabel';
import { useProject } from '@renderer/hooks/useProject';

import {
  type FieldDefinitionGroup as FieldDefinitionGroupType,
  type FieldDefinitionOrGroup,
  type FieldType,
  type SupportedLanguage,
} from '@elek-io/core';

// The fields a Collection or a Component defines: each one as editors see it,
// and the pane of 296 px beside them, which is either the field types or the
// settings of the chosen field.
//
// The two are rendered in different panes of the screen but belong to the one
// form the page is saved from, so they take the state the form holds through
// `useFieldDefinitions`.
//
// See contributing/renderer/dynamic-form-field-generation.md.

export interface FieldDefinitionsListProps<
  TFieldValues extends FieldValues,
  TTransformedValues extends FieldValues = TFieldValues,
> {
  form: UseFormReturn<TFieldValues, unknown, TTransformedValues>;
  definitions: DefinitionsEditorState;
  owner: FieldDefinitionsOwner;
  /**
   * Where the form holds the name the fields are filled in for, which is the
   * Collection's plural name or the Component's own, in the language on screen.
   */
  ownerNamePath: FieldPath<TFieldValues>;
  /** Where the form holds the field definitions themselves. */
  name: FieldPath<TFieldValues>;
}

/**
 * What the fields are filled in for, which follows the name as it is typed and
 * says it without a name while nobody has written one.
 *
 * Its own component, so a keystroke in the name draws this sentence again
 * rather than every preview below it.
 */
function OwnerSentence<
  TFieldValues extends FieldValues,
  TTransformedValues extends FieldValues = TFieldValues,
>({
  form,
  owner,
  ownerNamePath,
}: {
  form: UseFormReturn<TFieldValues, unknown, TTransformedValues>;
  owner: FieldDefinitionsOwner;
  ownerNamePath: FieldPath<TFieldValues>;
}): ReactElement {
  const written: unknown = useWatch({
    control: form.control,
    name: ownerNamePath,
  });
  const name = typeof written === 'string' ? written.trim() : '';

  if (name === '') {
    return owner === 'collection' ? (
      <Trans>
        Editors fill in these fields for every Entry, in this order.
      </Trans>
    ) : (
      <Trans>
        Editors fill in these fields in every section built from this Component,
        in this order.
      </Trans>
    );
  }

  return owner === 'collection' ? (
    <Trans>Editors fill in these fields for all {name}, in this order.</Trans>
  ) : (
    <Trans>
      Editors fill in these fields in every section built from {name}, in this
      order.
    </Trans>
  );
}

/**
 * The fields of a Collection or a Component as editors see them, each at its
 * own width, with the way to add one.
 */
export function FieldDefinitionsList<
  TFieldValues extends FieldValues,
  TTransformedValues extends FieldValues = TFieldValues,
>({
  form,
  definitions,
  owner,
  ownerNamePath,
  name,
}: FieldDefinitionsListProps<TFieldValues, TTransformedValues>): ReactElement {
  // While the page's own save runs the fields take no edit, as every field of
  // this form does: a row opens nothing and Add field takes no press, so
  // nothing is changed that the state the save brings back would drop, see
  // contributing/renderer/forms.md#a-form-is-read-only-while-it-saves.
  const isSaving = useAppFormIsSaving();
  const { t } = useLingui();
  const { translateContent } = useProject();
  const groupLabel = useFieldGroupLabel();
  const headingId = useId();
  // What the drag calls each row, which is the label somebody gave it. A row
  // nobody has named yet reads as what it is, since a sentence about nothing
  // tells a screen reader nothing.
  const rowLabel = (row: FieldDefinitionOrGroup): string => {
    if ('isGroup' in row) {
      return groupLabel(row);
    }
    const named = translateContent({
      key: 'fieldDefinition.label',
      record: row.label,
    });

    return named === '' ? t`A field with no label` : named;
  };
  // Every row by its id, which is how a row the drag draws somewhere else is
  // found again: the drag knows ids and labels, the list draws definitions.
  const definitionOf = new Map<string, FieldDefinitionOrGroup>(
    definitions.list.flatMap((row) => [
      [row.id, row] as const,
      ...('isGroup' in row
        ? row.fieldDefinitions.map(
            (member) => [member.id, member] as [string, FieldDefinitionOrGroup]
          )
        : []),
    ])
  );
  const items: SortableRow[] = definitions.list.map((row) => ({
    id: row.id,
    label: rowLabel(row),
    ...('isGroup' in row
      ? {
          fields: row.fieldDefinitions.map((member) => ({
            id: member.id,
            label: rowLabel(member),
          })),
        }
      : {}),
  }));

  return (
    <section className="flex flex-col gap-4 border-t px-(--pane-edge) py-6">
      <div>
        <h2 id={headingId} className="text-h4">
          {owner === 'collection' ? (
            <Trans>Define this Collection&apos;s fields</Trans>
          ) : (
            <Trans>Define this Component&apos;s fields</Trans>
          )}
        </h2>
        <p className="mt-1 text-small text-muted-foreground">
          <OwnerSentence
            form={form}
            owner={owner}
            ownerNamePath={ownerNamePath}
          />
        </p>
      </div>

      {/* The definitions are drawn as the fields they define, not as bound
      fields, so a Core refinement that lands on the array itself (a duplicate
      slug, a stale slug source) has no field to land on. Without this, such an
      error would make Save a silent no-op. See
      contributing/renderer/forms.md#when-an-error-has-no-field-to-land-on. */}
      <FieldSubtreeError form={form} name={name} />

      <div
        className="@container grid grid-cols-12 gap-x-6 gap-y-2"
        ref={definitions.focus.listRef}
        // The fields and Add field are several controls rather than one, so the
        // list is a group named by the heading above it, and it is focusable
        // only to be focused: it is where the focus lands once the last field
        // was removed and nothing else can take it, see `useListFocus`.
        role="group"
        aria-labelledby={headingId}
        tabIndex={-1}
      >
        <SortableFieldArray
          items={items}
          onMove={definitions.moveTo}
          // Core lets no group hold a group, so a group is dragged among the
          // fields and never into one.
          canEnterGroup={(id) =>
            definitions.list.some(
              (row) => row.id === id && 'isGroup' in row
            ) === false
          }
        >
          {/* The rows as the drag draws them, which is where a dragged row
          would land: its own list while nothing is dragged, and the list a
          dragged row crossed into while one is, unless that list is a group
          holding no field. */}
          {(rows) =>
            rows.map((row) => {
              const fieldDefinition = definitionOf.get(row.id);

              if (fieldDefinition === undefined) {
                return null;
              }
              // A group is a row of its own, which opens the group's settings,
              // with its fields as rows inside it.
              if ('isGroup' in fieldDefinition) {
                const members = (row.fields ?? []).flatMap((field) => {
                  const member = definitionOf.get(field.id);

                  return member === undefined || 'isGroup' in member
                    ? []
                    : [member];
                });

                return (
                  <DraggableComponent
                    key={fieldDefinition.id}
                    id={fieldDefinition.id}
                    dropOnHead
                  >
                    <FieldDefinitionGroup
                      fieldDefinitionGroup={fieldDefinition}
                      bodyClassName="gap-y-2"
                      isChosen={
                        definitions.chosenGroup?.id === fieldDefinition.id
                      }
                      isDraggable={isSaving === false}
                      {...(isSaving
                        ? {}
                        : {
                            onChoose: () =>
                              definitions.choose(fieldDefinition.id),
                            rowRef: definitions.focus.rowRef,
                          })}
                    >
                      <SortableGroupFields
                        groupId={fieldDefinition.id}
                        fields={members}
                        className="col-span-12 grid grid-cols-12 gap-x-6 gap-y-2"
                      >
                        {members.length === 0 ? (
                          // An empty group says so, and that sentence is the
                          // inside a field is dropped into, as ci asks, which
                          // is why it stands here as well as in the group
                          // itself.
                          <p className="col-span-12 py-2 text-muted-foreground">
                            <Trans>No fields in this group yet.</Trans>
                          </p>
                        ) : (
                          members.map((member) => (
                            <DraggableComponent
                              key={member.id}
                              id={member.id}
                              insideGroup
                            >
                              <FieldDefinitionPreview
                                fieldDefinition={member}
                                isChosen={definitions.chosen?.id === member.id}
                                isDraggable={isSaving === false}
                                {...(isSaving
                                  ? {}
                                  : {
                                      onChoose: () =>
                                        definitions.choose(member.id),
                                      rowRef: definitions.focus.rowRef,
                                    })}
                              />
                            </DraggableComponent>
                          ))
                        )}
                      </SortableGroupFields>
                    </FieldDefinitionGroup>
                  </DraggableComponent>
                );
              }

              return (
                <DraggableComponent
                  key={fieldDefinition.id}
                  id={fieldDefinition.id}
                >
                  <FieldDefinitionPreview
                    fieldDefinition={fieldDefinition}
                    isChosen={definitions.chosen?.id === fieldDefinition.id}
                    isDraggable={isSaving === false}
                    {...(isSaving
                      ? {}
                      : {
                          onChoose: () =>
                            definitions.choose(fieldDefinition.id),
                          rowRef: definitions.focus.rowRef,
                        })}
                  />
                </DraggableComponent>
              );
            })
          }
        </SortableFieldArray>
      </div>

      <Button
        type="button"
        variant="outline"
        size="sm"
        Icon={PlusIcon}
        className="w-fit"
        ref={definitions.focus.addRef}
        aria-pressed={definitions.isAddingField}
        // A button is no input, so it takes no press while the save runs
        // rather than carrying `readOnly`, as the controls of the Project's
        // languages do.
        disabled={isSaving}
        onClick={definitions.addField}
      >
        <Trans>Add field</Trans>
      </Button>
    </section>
  );
}

/**
 * The pane of field types, in ci's groups, each with its icon, and Field group
 * below them where the object takes one.
 */
function FieldTypesPane({
  owner,
  isSaving,
  onAdd,
  onAddGroup,
  onClose,
}: {
  owner: FieldDefinitionsOwner;
  /** Whether the page's own save is running, which adds no field meanwhile. */
  isSaving: boolean;
  onAdd: (fieldType: FieldType) => void;
  onAddGroup: () => void;
  onClose: () => void;
}): ReactElement {
  const { t } = useLingui();
  const groups = fieldTypeGroups()
    .map((group) => ({
      ...group,
      // Core refuses a field type an object cannot hold, so it is never
      // offered there rather than offered and then refused.
      fieldTypes: group.fieldTypes.filter(
        (fieldType) =>
          owner === 'collection' ||
          fieldModule({ fieldType }).forbiddenInComponent !== true
      ),
    }))
    .filter((group) => group.fieldTypes.length > 0);
  const offered = groups.reduce(
    (count, group) => count + group.fieldTypes.length,
    0
  );

  return (
    <aside aria-label={t`Add field`} className="flex min-h-0 flex-1 flex-col">
      <PaneHead>
        <h2 className="min-w-0 flex-1 truncate text-label">
          <Trans>Add field</Trans>
        </h2>
        <span className="text-small text-muted-foreground">
          <Trans>{offered} types</Trans>
        </span>
        <Button
          variant="ghost"
          size="icon-sm"
          Icon={XIcon}
          aria-label={t`Close the field types`}
          onClick={onClose}
        />
      </PaneHead>
      <ScrollArea className="flex-1">
        <div className="flex flex-col gap-4 px-(--pane-edge) pb-6">
          {groups.map((group) => (
            <div key={group.group} className="flex flex-col gap-2">
              <h3 className="text-small text-muted-foreground">
                {group.label}
              </h3>
              <div className="grid grid-cols-2 gap-2">
                {group.fieldTypes.map((fieldType) => {
                  const Icon = fieldModule({ fieldType }).Icon;
                  return (
                    <Button
                      key={fieldType}
                      type="button"
                      variant="outline"
                      size="sm"
                      Icon={Icon}
                      className="justify-start"
                      disabled={isSaving}
                      onClick={() => onAdd(fieldType)}
                    >
                      {fieldType}
                    </Button>
                  );
                })}
              </div>
            </div>
          ))}
          {/* A group is no field type, so it stands on a line of its own below
          them and outside the count above. Only a Collection takes one, since
          Core's Components hold a flat list of fields. */}
          {owner === 'collection' ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              Icon={GroupIcon}
              className="justify-start"
              disabled={isSaving}
              onClick={onAddGroup}
            >
              <Trans>Field group</Trans>
            </Button>
          ) : null}
        </div>
      </ScrollArea>
    </aside>
  );
}

/**
 * Move up and Move down, which every row offers within its own list: the
 * Collection's own or one group's.
 *
 * Moving a field needs no dragging, as WCAG 2.5.7 asks.
 */
function MoveItems({
  id,
  place,
  isSaving,
  onMoveBy,
}: {
  id: string;
  /** Where the row stands in its own list, which says what it can still do. */
  place: RowPlace | undefined;
  isSaving: boolean;
  onMoveBy: (id: string, offset: number) => void;
}): ReactElement {
  return (
    <>
      <DropdownMenuItem
        disabled={isSaving || place === undefined || place.index <= 0}
        onClick={() => onMoveBy(id, -1)}
      >
        <ArrowUpIcon />
        <Trans>Move up</Trans>
      </DropdownMenuItem>
      <DropdownMenuItem
        disabled={
          isSaving || place === undefined || place.index >= place.count - 1
        }
        onClick={() => onMoveBy(id, 1)}
      >
        <ArrowDownIcon />
        <Trans>Move down</Trans>
      </DropdownMenuItem>
    </>
  );
}

export interface FieldDefinitionsPaneProps<
  TFieldValues extends FieldValues,
  TTransformedValues extends FieldValues = TFieldValues,
> {
  form: UseFormReturn<TFieldValues, unknown, TTransformedValues>;
  definitions: DefinitionsEditorState;
  owner: FieldDefinitionsOwner;
  supportedLanguages: SupportedLanguage[];
  /** The language the switch above the page shows. */
  language: SupportedLanguage;
}

/**
 * The pane of 296 px beside the fields: the field types while a field is being
 * added, and otherwise the settings of the chosen field or field group.
 *
 * It answers `null` while none of them is open, so the screen draws no pane at
 * all rather than an empty one.
 */
export function FieldDefinitionsPane<
  TFieldValues extends FieldValues,
  TTransformedValues extends FieldValues = TFieldValues,
>({
  form,
  definitions,
  owner,
  supportedLanguages,
  language,
}: FieldDefinitionsPaneProps<
  TFieldValues,
  TTransformedValues
>): ReactElement | null {
  const { t } = useLingui();
  const { translateContent } = useProject();
  const groupLabel = useFieldGroupLabel();
  // The pane belongs to the same form as the fields beside it, so while the
  // page's own save runs it changes nothing either: no field is added, moved or
  // removed, as its own fields take no edit, see
  // contributing/renderer/forms.md#a-form-is-read-only-while-it-saves.
  const isSaving = useAppFormIsSaving();
  const { chosen, chosenGroup, place } = definitions;
  // Every group of the object, which a field can be moved into.
  const groups = definitions.list.flatMap<FieldDefinitionGroupType>((row) =>
    'isGroup' in row ? [row] : []
  );

  if (definitions.isAddingField) {
    return (
      <FieldTypesPane
        owner={owner}
        isSaving={isSaving}
        onAdd={definitions.add}
        onAddGroup={definitions.addGroup}
        onClose={definitions.close}
      />
    );
  }

  if (chosenGroup !== undefined) {
    const label = groupLabel(chosenGroup);

    return (
      <aside
        // Named after the group rather than after what the head that opens it
        // says, so a screen reader does not hear one name twice.
        aria-label={t`The ${label} field group`}
        className="flex min-h-0 flex-1 flex-col"
      >
        <PaneHead className="gap-2">
          <h2 className="min-w-0 flex-1 truncate text-label">{label}</h2>
          <span className="text-small whitespace-nowrap text-muted-foreground">
            <Trans>field group</Trans>
          </span>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  Icon={EllipsisIcon}
                  aria-label={t`More for ${label}`}
                />
              }
            />
            <DropdownMenuPortal>
              <DropdownMenuContent
                align="end"
                // This pane goes with the group, so the focus goes where the
                // removal left it in the list rather than to a control that is
                // no longer there, see `useListFocus`.
                finalFocus={definitions.focus.finalFocus}
              >
                <MoveItems
                  id={chosenGroup.id}
                  place={place}
                  isSaving={isSaving}
                  onMoveBy={definitions.moveBy}
                />
                <DropdownMenuSeparator />
                {/* The group goes with the fields inside it, which is what
                Core stores it as. */}
                <DropdownMenuItem
                  variant="destructive"
                  disabled={isSaving}
                  onClick={() => definitions.remove(chosenGroup.id)}
                >
                  <Trash2Icon />
                  <Trans>Remove field group</Trans>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenuPortal>
          </DropdownMenu>
          <Button
            variant="ghost"
            size="icon-sm"
            Icon={XIcon}
            aria-label={t`Close ${label}`}
            onClick={definitions.close}
          />
        </PaneHead>
        <ScrollArea className="flex-1">
          <div className="flex flex-col gap-5 px-(--pane-edge) pb-6">
            {/* A group holds no type, no slug and no rules, so its settings
            are its label and its description and nothing else, drawn by the
            part a field's settings draw them with. Core asks a group for a
            label in every language of the Project, and for a description
            either in every language or in none, which is the rule a field's
            two texts follow. */}
            <DefinitionTexts
              // Keyed by the group, so what each field holds belongs to the
              // group whose settings are open rather than to whichever was
              // open first.
              key={chosenGroup.id}
              form={form}
              prefix={definitions.chosenGroupPrefix}
              language={language}
              labelHint={
                <Trans>
                  Shown above the fields in this group, such as
                  &quot;Address&quot;.
                </Trans>
              }
              descriptionHint={
                <Trans>What this group of fields holds, for your team.</Trans>
              }
            />
          </div>
        </ScrollArea>
      </aside>
    );
  }

  if (chosen === undefined) {
    return null;
  }

  const label = translateContent({
    key: 'fieldDefinition.label',
    record: chosen.label,
  });
  // The group the field sits in, where it sits in one. Its name stands beside
  // the type, so the pane says which list this field is in.
  const inside = groups.find((group) =>
    group.fieldDefinitions.some((member) => member.id === chosen.id)
  );
  const fieldType = chosen.fieldType;
  const insideName = inside === undefined ? undefined : groupLabel(inside);
  // The type, and the group the field is in where it is in one, which is how
  // ci names a field inside a group, such as "text in Address".
  const typeWords =
    insideName === undefined ? fieldType : t`${fieldType} in ${insideName}`;

  return (
    <aside
      // Named after the field rather than after what the row button that opens
      // it says, so a screen reader does not hear one name twice.
      aria-label={t`The ${label} field`}
      className="flex min-h-0 flex-1 flex-col"
    >
      <PaneHead className="gap-2">
        <h2 className="min-w-0 flex-1 truncate text-label">{label}</h2>
        <span className="text-small text-muted-foreground">{typeWords}</span>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                Icon={EllipsisIcon}
                aria-label={t`More for ${label}`}
              />
            }
          />
          <DropdownMenuPortal>
            <DropdownMenuContent
              align="end"
              // This pane goes with the field, so the focus goes where the
              // removal left it in the list rather than to a control that is
              // no longer there, see `useListFocus`.
              finalFocus={definitions.focus.finalFocus}
            >
              <MoveItems
                id={chosen.id}
                place={place}
                isSaving={isSaving}
                onMoveBy={definitions.moveBy}
              />
              {inside === undefined ? null : (
                <DropdownMenuItem
                  disabled={isSaving}
                  onClick={() => definitions.moveOut(chosen.id)}
                >
                  <CornerLeftUpIcon />
                  <Trans>Move out of the group</Trans>
                </DropdownMenuItem>
              )}
              {/* A field of the Collection's own list is offered every group
              of it, so a group can be filled without dragging. */}
              {inside === undefined
                ? groups.map((group) => {
                    const into = groupLabel(group);

                    return (
                      <DropdownMenuItem
                        key={group.id}
                        disabled={isSaving}
                        onClick={() =>
                          definitions.moveInto(chosen.id, group.id)
                        }
                      >
                        <GroupIcon />
                        {t`Move into ${into}`}
                      </DropdownMenuItem>
                    );
                  })
                : null}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                disabled={isSaving}
                onClick={() => definitions.remove(chosen.id)}
              >
                <Trash2Icon />
                <Trans>Remove field</Trans>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenuPortal>
        </DropdownMenu>
        <Button
          variant="ghost"
          size="icon-sm"
          Icon={XIcon}
          aria-label={t`Close ${label}`}
          onClick={definitions.close}
        />
      </PaneHead>
      <ScrollArea className="flex-1">
        <div className="flex flex-col gap-5 px-(--pane-edge) pb-6">
          <FieldDefinitionEditor
            // Keyed by the definition, so what each field holds belongs to the
            // field whose settings are open rather than to whichever was open
            // first.
            key={chosen.id}
            form={form}
            fieldDefinition={chosen}
            prefix={definitions.chosenPrefix}
            owner={owner}
            siblings={definitions.list}
            supportedLanguages={supportedLanguages}
            language={language}
            onFieldTypeChange={definitions.changeType}
          />
        </div>
      </ScrollArea>
    </aside>
  );
}
