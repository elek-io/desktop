import { Trans } from '@lingui/react/macro';
import { MinusIcon, PencilIcon, PlusIcon } from 'lucide-react';
import { type ReactElement, type ReactNode } from 'react';

import { type ValueMark } from '@renderer/lib/valueMarks';

// What a change marks, wherever it is drawn: the runs inside a Value, and the
// word that says what happened to a field. The History draws them on a Value
// it reads, the field shell on a rule that changed and the preview of a field
// definition on a field that was added, went or changed.
//
// It sits here rather than in the History, because the field shell draws these
// too and nothing in `components/ui/` may read from a screen above it.
//
// See contributing/renderer/forms.md#a-value-that-is-read-rather-than-edited.

/**
 * One stretch of a change, struck through where it went, underlined where it
 * came, and as it stands where it did neither.
 *
 * Both marks carry a decoration as well as a color, so neither is told by its
 * color alone, which is what ci asks for and what WCAG 1.4.1 holds.
 */
export function Marked({
  mark,
  children,
}: {
  mark: ValueMark['mark'];
  children: ReactNode;
}): ReactElement {
  if (mark === 'removed') {
    return (
      <del
        data-slot="value-removed"
        className="rounded-[3px] bg-error-surface px-0.5 text-error line-through"
      >
        {children}
      </del>
    );
  }

  if (mark === 'added') {
    return (
      <ins
        data-slot="value-added"
        className="rounded-[3px] bg-success-surface px-0.5 text-success underline underline-offset-[3px]"
      >
        {children}
      </ins>
    );
  }

  return <>{children}</>;
}

/** One run of a Value or of a rule, struck through, underlined or as it stands. */
export function Mark({ run }: { run: ValueMark }): ReactElement {
  return <Marked mark={run.mark}>{run.text}</Marked>;
}

/**
 * The runs of one reading, in the order they are read.
 *
 * A run's place in the reading is its identity: the whole list is worked out
 * again from the two states whenever either of them changes, so nothing is
 * ever inserted between two runs, and a run holds no state of its own that
 * reconciling by place could lose.
 */
export function Marks({ marks }: { marks: ValueMark[] }): ReactElement {
  return (
    <>
      {marks.map((run, index) => (
        // oxlint-disable-next-line react/no-array-index-key -- A run of one Value has nothing to tell it apart but its place in the text.
        <Mark key={index} run={run} />
      ))}
    </>
  );
}

/** What happened, right after the label, which is where ci puts it. */
function Tag({
  slot,
  Icon,
  children,
}: {
  slot: string;
  Icon: typeof PencilIcon;
  children: ReactNode;
}): ReactElement {
  return (
    <span
      data-slot={slot}
      className="inline-flex items-center gap-1 text-foreground"
    >
      {/* The word says it, so the icon is decoration. */}
      <Icon aria-hidden className="size-3" />
      {children}
    </span>
  );
}

/** "Changed", for a Value or a field this change touched. */
export function ChangedTag(): ReactElement {
  return (
    <Tag slot="field-changed" Icon={PencilIcon}>
      <Trans>Changed</Trans>
    </Tag>
  );
}

/** "Added", for a field this change defined. */
export function AddedTag(): ReactElement {
  return (
    <Tag slot="field-added" Icon={PlusIcon}>
      <Trans>Added</Trans>
    </Tag>
  );
}

/** "Removed", for a field this change took out. */
export function RemovedTag(): ReactElement {
  return (
    <Tag slot="field-removed" Icon={MinusIcon}>
      <Trans>Removed</Trans>
    </Tag>
  );
}
