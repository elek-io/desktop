import { type VariantProps } from 'class-variance-authority';

import { cn } from '@renderer/lib/utils';
import { buttonGroupVariants } from '@renderer/lib/variants';

function ButtonGroup({
  className,
  orientation,
  ...props
}: React.ComponentProps<'div'> &
  VariantProps<typeof buttonGroupVariants>): React.JSX.Element {
  return (
    <div
      role="group"
      data-slot="button-group"
      data-orientation={orientation}
      className={cn(buttonGroupVariants({ orientation }), className)}
      {...props}
    />
  );
}

export { ButtonGroup };
