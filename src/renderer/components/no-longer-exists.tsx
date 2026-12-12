import { select } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { Link, type LinkProps } from '@tanstack/react-router';
import { ArrowLeft, FileQuestionMark } from 'lucide-react';
import { type ReactElement } from 'react';

import { ErrorScreen } from '@renderer/components/error-screen';
import { Pane, Panel } from '@renderer/components/pane';
import { Button } from '@renderer/components/ui/button';
import {
  EmptyActions,
  EmptyDescription,
  EmptyMedia,
  EmptyTitle,
} from '@renderer/components/ui/empty';
import { isNotFoundRead } from '@renderer/lib/readFailure';

// What an address whose object is gone says, such as one reached with Back
// after a delete.
//
// It is the one screen for all five, because the answer is the same: the object
// no longer exists, and the way on is the list it stood in. Nothing here
// retries, since no retry brings it back, which is what sets it apart from a
// pane that cannot read what it holds, see contributing/error-handling.md.

/** Which object an address no longer finds. */
type GoneObject = 'entry' | 'asset' | 'collection' | 'component';

type NoLongerExistsProps = { error: unknown } & (
  | { kind: 'project' }
  | {
      kind: 'asset' | 'collection' | 'component';
      /** The list the object stood in, which is where deleting it already lands. */
      backTo: LinkProps;
    }
  | {
      kind: 'entry';
      backTo: LinkProps;
      /**
       * The Collection's name in plural, which its list of Entries is named
       * by, or `undefined` where that name is not known.
       */
      listName: string | undefined;
    }
);

/**
 * The screen of an address whose object no longer exists.
 *
 * It is a route's `errorComponent`, so it stands where that route's own screen
 * would and the list beside it stays. Only a read Core answered with
 * `NotFound` is this: a failed write and every other failure are re-thrown,
 * which carries them to the root error screen the way they land there today.
 *
 * It writes no record of its own, as the screen for an address no route matches
 * writes none. An address that is simply gone is not a failure of the app.
 */
export function NoLongerExists(props: NoLongerExistsProps): ReactElement {
  // Below no hook of its own, so re-throwing leaves none of them conditional.
  if (isNotFoundRead(props.error) === false) {
    throw props.error;
  }

  return props.kind === 'project' ? (
    <ProjectIsGone />
  ) : (
    <ObjectIsGone
      kind={props.kind}
      backTo={props.backTo}
      listName={props.kind === 'entry' ? props.listName : undefined}
    />
  );
}

/**
 * One muted sentence in the pane the object would stand in, with the way back
 * to its list in place of Try again, which cannot bring it back.
 *
 * Laid out like the sentence a pane shows for a read it could not make, so an
 * address that is gone and one that could not be read read the same way in the
 * same place.
 */
function ObjectIsGone({
  kind,
  backTo,
  listName,
}: {
  kind: GoneObject;
  backTo: LinkProps;
  listName: string | undefined;
}): ReactElement {
  const { t } = useLingui();
  // `other` is the Component, since the three above it are every other object
  // an address names and ICU asks every select for one.
  const says = t`${select(kind, {
    entry: 'This Entry no longer exists.',
    asset: 'This Asset no longer exists.',
    collection: 'This Collection no longer exists.',
    other: 'This Component no longer exists.',
  })}`;

  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-3 px-(--pane-edge) py-4 text-muted-foreground"
    >
      <p>{says}</p>
      {/*
        An Entry whose Collection's name is not known goes back to the list of
        Collections instead, named as that list. The sentence above stays the
        Entry's own, because the Entry is what no longer exists and its
        Collection is there.
      */}
      <WayBack
        kind={kind === 'entry' && listName === undefined ? 'collection' : kind}
        listName={listName ?? ''}
        backTo={backTo}
      />
    </div>
  );
}

/**
 * The way out of a pane whose object is gone: the list it stood in, as an
 * outline button with the arrow, in place of a Try again that cannot work.
 *
 * An Entry's list is its Collection, so the way back is named by what somebody
 * called that Collection. The others are named by what they are.
 */
function WayBack({
  kind,
  listName,
  backTo,
}: {
  kind: GoneObject;
  listName: string;
  backTo: LinkProps;
}): ReactElement {
  const { t } = useLingui();
  const back = t`${select(kind, {
    entry: `Back to ${listName}`,
    asset: 'Back to Assets',
    collection: 'Back to Collections',
    other: 'Back to Components',
  })}`;

  return (
    <Button
      variant="outline"
      size="sm"
      Icon={ArrowLeft}
      className="no-underline"
      // Exact, because the list is an ancestor of the address this screen
      // stands at, so the way out would otherwise mark itself as the page
      // somebody is already on.
      render={<Link {...backTo} activeOptions={{ exact: true }} />}
    >
      {back}
    </Button>
  );
}

/**
 * A Project that is no longer on this computer, which has no sidebar to stand
 * beside, so it takes a screen of its own like the one for an address no route
 * matches.
 *
 * It says where the Project is gone from rather than that it no longer exists,
 * because a Project with a Git repository is only removed from this computer
 * and can be downloaded again, see ci's docs/desktop.md on deleting.
 */
function ProjectIsGone(): ReactElement {
  const { t } = useLingui();

  return (
    <Panel>
      <Pane name={t`what this screen shows`}>
        <ErrorScreen>
          <EmptyMedia>
            <FileQuestionMark />
          </EmptyMedia>
          <EmptyTitle>
            <Trans>This Project is no longer on this computer</Trans>
          </EmptyTitle>
          <EmptyDescription>
            <Trans>
              If it has a Git repository, download it again to work on it here.
            </Trans>
          </EmptyDescription>
          <EmptyActions>
            <Button
              Icon={ArrowLeft}
              className="no-underline"
              // Exact, for the reason the way out of every other address
              // carries it.
              render={<Link to="/projects" activeOptions={{ exact: true }} />}
            >
              <Trans>Back to Projects</Trans>
            </Button>
          </EmptyActions>
        </ErrorScreen>
      </Pane>
    </Panel>
  );
}
