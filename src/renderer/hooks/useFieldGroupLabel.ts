import { useLingui } from '@lingui/react/macro';

import { useProject } from '@renderer/hooks/useProject';

import { type FieldDefinition, type FieldDefinitionGroup } from '@elek-io/core';

/**
 * What a field group is called: the label somebody gave it in the language on
 * screen, else what it is.
 *
 * A group nobody has named yet would otherwise read as nothing at all, which
 * leaves its head a sliver, its accessible name empty and every sentence built
 * from it with a hole in it. The first sight of a group a Collection's settings
 * just added is exactly that state.
 */
export function useFieldGroupLabel(): (group: FieldDefinitionGroup) => string {
  const { t } = useLingui();
  const { translateContent } = useProject();

  return (group) => {
    const named = translateContent({
      key: 'fieldDefinitionGroup.label',
      record: group.label,
    });

    return named === '' ? t`A field group with no label` : named;
  };
}

/**
 * What a field is called: the label somebody gave it in the language on screen,
 * else what it is.
 *
 * A field nobody has named yet would otherwise read as nothing at all, which
 * leaves an option with no words to choose and a row the drag cannot name. The
 * first sight of a field a Collection's settings just added is exactly that
 * state, as it is for a group.
 */
export function useFieldLabel(): (fieldDefinition: FieldDefinition) => string {
  const { t } = useLingui();
  const { translateContent } = useProject();

  return (fieldDefinition) => {
    const named = translateContent({
      key: 'fieldDefinition.label',
      record: fieldDefinition.label,
    });

    return named === '' ? t`A field with no label` : named;
  };
}
