import { select, t } from '@lingui/core/macro';

import { type GitCommit } from '@elek-io/core';

// What one change of a Project says it is, in the sentence a row of the
// History shows.
//
// Core writes a commit's message as a method and a reference rather than as
// words, so the words are derived here. Every one of them is a message of the
// catalog, see contributing/renderer/internationalization.md.

/**
 * What a change was about and when it happened, as the row's second line reads.
 *
 * ci's row names its Entry or Collection, and the name stands before the time.
 * A commit carries that object as an id only, so a row whose object cannot be
 * read at all says the time alone. The name is a placeholder, because it is
 * what somebody wrote.
 *
 * Call it during a render, so the words come out of the catalog in use.
 */
export function changeContext({
  name,
  when,
}: {
  name: string | null;
  when: string;
}): string {
  if (name === null) {
    return when;
  }

  return t`${name}, ${when}`;
}

/**
 * What happened, in one sentence: who did it and what they did.
 *
 * One message per shape rather than a verb dropped into one sentence, because
 * a verb carries grammar that cannot be translated on its own, and one per
 * author too, since a language words what somebody else did differently from
 * what you did. What was changed is one variant of the same message per kind
 * of object, so a language writes its own article and its own case for each of
 * them rather than taking a phrase that has to fit every sentence.
 *
 * A website and what a website needs are named as what they are and nothing
 * more. Neither is read, so no sentence of the History says what either holds.
 *
 * Call it during a render, so the words come out of the catalog in use.
 */
export function changeSentence(commit: GitCommit, byYou: boolean): string {
  const author = commit.author.name;
  // Named so the variants reach a translator under the name of what they
  // choose on. `other` is never reached, since Core's object types are the
  // cases above it, and ICU asks every select for one.
  const objectType = commit.message.reference.objectType;

  switch (commit.message.method) {
    case 'create':
      // Nobody adds a Project to itself, so a Project's own first change is
      // the one that created it.
      if (objectType === 'project') {
        return byYou
          ? t`You created this Project`
          : t`${author} created this Project`;
      }

      return byYou
        ? t`You added ${select(objectType, {
            collection: 'a Collection',
            component: 'a Component',
            entry: 'an Entry',
            asset: 'an Asset',
            value: 'a Value',
            destination: 'a website',
            contract: 'what a website needs',
            other: 'something',
          })}`
        : t`${author} added ${select(objectType, {
            collection: 'a Collection',
            component: 'a Component',
            entry: 'an Entry',
            asset: 'an Asset',
            value: 'a Value',
            destination: 'a website',
            contract: 'what a website needs',
            other: 'something',
          })}`;
    case 'update':
      return byYou
        ? t`You changed ${select(objectType, {
            project: 'this Project',
            collection: 'a Collection',
            component: 'a Component',
            entry: 'an Entry',
            asset: 'an Asset',
            value: 'a Value',
            destination: 'a website',
            contract: 'what a website needs',
            other: 'something',
          })}`
        : t`${author} changed ${select(objectType, {
            project: 'this Project',
            collection: 'a Collection',
            component: 'a Component',
            entry: 'an Entry',
            asset: 'an Asset',
            value: 'a Value',
            destination: 'a website',
            contract: 'what a website needs',
            other: 'something',
          })}`;
    case 'delete':
      return byYou
        ? t`You deleted ${select(objectType, {
            project: 'this Project',
            collection: 'a Collection',
            component: 'a Component',
            entry: 'an Entry',
            asset: 'an Asset',
            value: 'a Value',
            destination: 'a website',
            contract: 'what a website needs',
            other: 'something',
          })}`
        : t`${author} deleted ${select(objectType, {
            project: 'this Project',
            collection: 'a Collection',
            component: 'a Component',
            entry: 'an Entry',
            asset: 'an Asset',
            value: 'a Value',
            destination: 'a website',
            contract: 'what a website needs',
            other: 'something',
          })}`;
    case 'upgrade':
      return byYou
        ? t`You upgraded this Project`
        : t`${author} upgraded this Project`;
    case 'release': {
      // An upgrade's tag carries a Core version rather than a Release, so only
      // a Release and a preview have a version to name.
      const version =
        commit.tag === null || commit.tag.message.type === 'upgrade'
          ? null
          : commit.tag.message.version;

      if (version === null) {
        return byYou
          ? t`You released this Project`
          : t`${author} released this Project`;
      }

      return byYou
        ? t`You released ${version}`
        : t`${author} released ${version}`;
    }
  }
}

/**
 * Who made the change and when, as the line below its name reads.
 *
 * What changed is named above that line already, so the sentence says "it".
 * How long ago it was comes in as a phrase, "2 min. ago" or "just now", which
 * is how ci words this line. One message per shape, as the sentence of a row
 * has them: a verb carries grammar that cannot be translated on its own, and a
 * language words what somebody else did differently from what you did.
 *
 * Call it during a render, so the words come out of the catalog in use.
 */
export function changeAuthorSentence(
  commit: GitCommit,
  byYou: boolean,
  when: string
): string {
  const author = commit.author.name;

  switch (commit.message.method) {
    case 'create':
      // Nobody adds a Project to itself, so a Project's own first change is
      // the one that created it.
      if (commit.message.reference.objectType === 'project') {
        return byYou
          ? t`You created it ${when}`
          : t`${author} created it ${when}`;
      }

      return byYou ? t`You added it ${when}` : t`${author} added it ${when}`;
    case 'update':
      return byYou
        ? t`You changed it ${when}`
        : t`${author} changed it ${when}`;
    case 'delete':
      return byYou
        ? t`You deleted it ${when}`
        : t`${author} deleted it ${when}`;
    case 'upgrade':
      return byYou
        ? t`You upgraded it ${when}`
        : t`${author} upgraded it ${when}`;
    case 'release':
      return byYou
        ? t`You released it ${when}`
        : t`${author} released it ${when}`;
  }
}
