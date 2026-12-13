import { useLingui } from '@lingui/react/macro';
import { type HTMLAttributes, type ReactElement, type ReactNode } from 'react';

import { PaneHead } from '@renderer/components/pane';
import { ScrollArea } from '@renderer/components/ui/scroll-area';
import { cn } from '@renderer/lib/utils';

export interface PageProps extends HTMLAttributes<HTMLElement> {
  title: string;
  /**
   * How many things the screen holds, which stands beside the title where ci
   * draws a count. The title says what is counted, so the number is read as it
   * stands.
   */
  count?: number | undefined;
  description?: ReactElement;
  actions?: ReactElement;
  /**
   * A row that stands below the head and above the body, such as the language
   * switch of a change. It stays where it is while the body scrolls, which is
   * what ci draws and what keeps a pane that opens scrolled to something from
   * pushing that row out of view.
   */
  belowHead?: ReactElement;
  /**
   * Classes for the body the screen's children sit in, which carries the
   * pane's text edge. A screen whose own parts reach the pane's edges, as the
   * settings of a Collection do with the rule above their fields, takes that
   * edge off here and pads each part itself, because a part that bleeds out of
   * a padded body is laid out wider than the body it is drawn in.
   */
  bodyClassName?: string;
  children?: ReactNode;
}

/**
 * A screen inside the main panel's pane: one page head, then what the screen
 * shows.
 *
 * The head holds the title on the pane's text edge, 20 px down, and the
 * screen's buttons ending on the same edge at the right. It stays while the
 * body below it scrolls, so a window at the smallest size the app supports
 * never pushes the title or a primary button out of reach.
 *
 * Everything inside starts on the pane's one text edge, `--pane-edge`, which
 * is 24 px in the main area and 16 px in a list of 296 px.
 */
export function Page({
  className,
  title,
  count,
  description,
  actions,
  belowHead,
  bodyClassName,
  children,
  ...props
}: PageProps): ReactElement {
  const { i18n } = useLingui();

  return (
    <main className={cn('flex min-h-0 flex-1 flex-col', className)} {...props}>
      <PaneHead>
        <div className="min-w-0 flex-1">
          {/*
            The title and the count beside it stand as two elements of a row,
            which is what ci draws and what makes a screen reader read the
            number as a word of its own rather than run onto the title.
          */}
          <h1 className="flex items-baseline gap-2 text-h3">
            <span>{title}</span>
            {count === undefined ? null : (
              <span className="text-ui font-normal text-muted-foreground">
                {i18n.number(count)}
              </span>
            )}
          </h1>
          {description ? (
            <p className="mt-1 max-w-prose text-small text-muted-foreground">
              {description}
            </p>
          ) : null}
        </div>
        {actions ? (
          <div className="flex flex-none items-center gap-2">{actions}</div>
        ) : null}
      </PaneHead>

      {belowHead === undefined ? null : (
        <div className="flex-none px-(--pane-edge)">{belowHead}</div>
      )}

      <ScrollArea className="flex-1">
        <div className={cn('px-(--pane-edge) pb-6', bodyClassName)}>
          {children}
        </div>
      </ScrollArea>
    </main>
  );
}

/**
 * A screen that is one column of 360 px, centered on the pane, with its title
 * and description centered above it.
 *
 * ci's shape for a screen that asks for a few things and nothing else: the
 * account pages and the Profile. The column carries the pane's text edge
 * around it rather than inside it, and an auto margin rather than centered
 * content, so a column taller than the window keeps both its ends reachable
 * while the pane scrolls.
 */
export function CenteredPage({
  title,
  description,
  children,
}: {
  title: ReactNode;
  description: ReactNode;
  children: ReactNode;
}): ReactElement {
  return (
    <main className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="m-auto px-(--pane-edge) py-6">
        <div className="w-90">
          <div className="mb-6 text-center">
            <h1 className="text-h3">{title}</h1>
            <p className="mt-2 text-muted-foreground">{description}</p>
          </div>
          {children}
        </div>
      </div>
    </main>
  );
}
