import { cva } from 'class-variance-authority';

/*
  Every `cva` of a `ui/` component lives here, so no module in
  `components/ui/` exports anything but a component. A `ui/` module that also
  exports a variant object loses its React fast refresh, which
  `react-refresh/only-export-components` reports. See
  contributing/renderer/theming-and-styling.md.
*/

export const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-md border border-transparent bg-clip-padding text-sm font-medium whitespace-nowrap transition-all select-none aria-pressed:bg-muted aria-pressed:text-foreground aria-pressed:inset-ring-1 aria-pressed:inset-ring-input active:not-aria-disabled:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:opacity-50 aria-disabled:opacity-50 aria-invalid:border-error [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          'bg-primary text-primary-foreground hover:not-aria-disabled:bg-primary-hover',
        outline:
          'border-border bg-transparent hover:not-aria-disabled:bg-muted hover:not-aria-disabled:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:border-input',
        secondary:
          'bg-secondary text-secondary-foreground hover:not-aria-disabled:bg-[color-mix(in_oklch,var(--secondary),var(--foreground)_5%)] aria-expanded:bg-secondary aria-expanded:text-secondary-foreground',
        ghost:
          'hover:not-aria-disabled:bg-muted hover:not-aria-disabled:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:hover:not-aria-disabled:bg-muted/50',
        destructive:
          'bg-destructive text-destructive-foreground hover:not-aria-disabled:bg-destructive-hover',
        link: 'underline decoration-link-underline decoration-2 underline-offset-4',
      },
      size: {
        default:
          'h-8 gap-1.5 px-2.5 in-data-[slot=button-group]:rounded-md has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2',
        xs: "h-6 gap-1 rounded-[min(var(--radius-md),8px)] px-2 text-xs in-data-[slot=button-group]:rounded-md has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: 'h-7 gap-1 rounded-[min(var(--radius-md),10px)] px-2.5 in-data-[slot=button-group]:rounded-md has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5',
        lg: 'h-10 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2',
        icon: 'size-8',
        'icon-xs':
          "size-6 rounded-[min(var(--radius-md),8px)] in-data-[slot=button-group]:rounded-md [&_svg:not([class*='size-'])]:size-3",
        'icon-sm':
          'size-7 rounded-[min(var(--radius-md),10px)] in-data-[slot=button-group]:rounded-md',
        'icon-lg': 'size-10',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
);

export const badgeVariants = cva(
  'group/badge inline-flex h-5 w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-4xl border border-transparent px-2 py-0.5 text-xs font-medium whitespace-nowrap transition-all has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 [&>svg]:pointer-events-none [&>svg]:size-3!',
  {
    variants: {
      variant: {
        default:
          'bg-primary text-primary-foreground [a]:hover:bg-primary-hover',
        secondary:
          'bg-secondary text-secondary-foreground [a]:hover:bg-secondary/80',
        destructive: 'border-error-border bg-error-surface text-error',
        // What a row of a list says it is missing, which ci draws in the
        // warning color with the warning icon beside the word.
        warning: 'border-warning-border bg-warning-surface text-warning',
        outline:
          'border-border text-foreground [a]:hover:bg-muted [a]:hover:text-muted-foreground',
        ghost:
          'hover:bg-muted hover:text-muted-foreground dark:hover:bg-muted/50',
        link: 'underline decoration-link-underline decoration-2 underline-offset-4',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  }
);

export const alertVariants = cva(
  "group/alert relative grid w-full gap-0.5 rounded-lg border px-4 py-3 text-left text-sm has-data-[slot=alert-action]:relative has-data-[slot=alert-action]:pr-18 has-[>svg]:grid-cols-[auto_1fr] has-[>svg]:gap-x-2.5 *:[svg]:row-span-2 *:[svg]:translate-y-0.5 *:[svg]:text-current *:[svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: 'bg-card text-card-foreground',
        destructive:
          'bg-card text-error *:data-[slot=alert-description]:text-error *:[svg]:text-current',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  }
);

export const buttonGroupVariants = cva(
  "flex w-fit items-stretch *:focus-visible:relative *:focus-visible:z-10 has-[>[data-slot=button-group]]:gap-2 has-[select[aria-hidden=true]:last-child]:[&>[data-slot=select-trigger]:last-of-type]:rounded-r-md [&>[data-slot=select-trigger]:not([class*='w-'])]:w-fit [&>input]:flex-1",
  {
    variants: {
      orientation: {
        horizontal:
          '*:data-slot:rounded-r-none [&>[data-slot]:not(:has(~[data-slot]))]:rounded-r-md! [&>[data-slot]~[data-slot]]:rounded-l-none [&>[data-slot]~[data-slot]]:border-l-0',
        vertical:
          'flex-col *:data-slot:rounded-b-none [&>[data-slot]:not(:has(~[data-slot]))]:rounded-b-md! [&>[data-slot]~[data-slot]]:rounded-t-none [&>[data-slot]~[data-slot]]:border-t-0',
      },
    },
    defaultVariants: {
      orientation: 'horizontal',
    },
  }
);

export const toggleVariants = cva(
  "group/toggle inline-flex items-center justify-center gap-1 rounded-md text-sm font-medium whitespace-nowrap transition-[color,box-shadow] hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-error aria-pressed:bg-muted aria-pressed:inset-ring-1 aria-pressed:inset-ring-input [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: 'bg-transparent',
        outline: 'border border-input bg-transparent hover:bg-muted',
      },
      size: {
        default:
          'h-8 min-w-8 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2',
        // The height ci gives a segment of a segmented control, such as a
        // language of the switch above an Entry's fields, which is also the
        // Button's own `xs`.
        xs: 'h-6 min-w-6 gap-1 rounded-[min(var(--radius-md),8px)] px-2 text-xs',
        sm: 'h-7 min-w-7 px-2.5 has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5',
        lg: 'h-10 min-w-10 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
);

export const itemVariants = cva(
  'group/item flex w-full flex-wrap items-center rounded-md border text-sm transition-colors duration-100 [a]:transition-colors [a]:hover:bg-muted',
  {
    variants: {
      variant: {
        default: 'border-transparent',
        outline: 'border-border',
        muted: 'border-transparent bg-muted/50',
      },
      size: {
        default: 'gap-3.5 px-4 py-3.5',
        sm: 'gap-2.5 px-3 py-2.5',
        xs: 'gap-2 px-2.5 py-2 in-data-[slot=dropdown-menu-content]:p-0',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
);

export const itemMediaVariants = cva(
  'flex shrink-0 items-center justify-center gap-2 group-has-data-[slot=item-description]/item:translate-y-0.5 group-has-data-[slot=item-description]/item:self-start [&_svg]:pointer-events-none',
  {
    variants: {
      variant: {
        default: 'bg-transparent',
        icon: "[&_svg:not([class*='size-'])]:size-4",
        image:
          'size-10 overflow-hidden rounded-sm group-data-[size=sm]/item:size-8 group-data-[size=xs]/item:size-6 [&_img]:size-full [&_img]:object-cover',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  }
);

/*
  What an empty state leads with. `icon` is ci's framed icon of what is
  missing: 48 px on the pane's own surface with its border and the raised
  shadow, so it reads as a card on the gradient. `mark` is the elek.io mark at
  64 px, which the Welcome screen leads with instead, and which carries no
  frame.
*/
export const emptyMediaVariants = cva(
  "flex shrink-0 items-center justify-center [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-6",
  {
    variants: {
      variant: {
        icon: 'size-12 rounded-lg border bg-card text-foreground shadow-raised',
        mark: 'size-16',
      },
    },
    defaultVariants: {
      variant: 'icon',
    },
  }
);

export const fieldVariants = cva(
  'group/field flex w-full gap-3 data-[invalid=true]:text-error',
  {
    variants: {
      orientation: {
        vertical: 'flex-col *:w-full [&>.sr-only]:w-auto',
        horizontal:
          'flex-row items-center has-[>[data-slot=field-content]]:items-start *:data-[slot=field-label]:flex-auto has-[>[data-slot=field-content]]:[&>[role=checkbox],[role=radio]]:mt-px',
        responsive:
          'flex-col *:w-full @md/field-group:flex-row @md/field-group:items-center @md/field-group:*:w-auto @md/field-group:has-[>[data-slot=field-content]]:items-start @md/field-group:*:data-[slot=field-label]:flex-auto [&>.sr-only]:w-auto @md/field-group:has-[>[data-slot=field-content]]:[&>[role=checkbox],[role=radio]]:mt-px',
      },
    },
    defaultVariants: {
      orientation: 'vertical',
    },
  }
);

export const inputGroupAddonVariants = cva(
  "flex h-auto cursor-text items-center justify-center gap-2 py-1.5 text-sm font-medium text-muted-foreground select-none group-data-[disabled=true]/input-group:opacity-50 [&>kbd]:rounded-[calc(var(--radius)-5px)] [&>svg:not([class*='size-'])]:size-4",
  {
    variants: {
      align: {
        // A control of 32 px leaves an addon beside the input 30 px, which the
        // registry's own vertical padding and the pull it gives a button both
        // reach past, so the addon keeps the button where the registry puts it
        // by taking the room off its own padding instead.
        'inline-start':
          'order-first py-0 pl-2 has-[>button]:pl-1 has-[>kbd]:ml-[-0.15rem]',
        'inline-end':
          'order-last py-0 pr-2 has-[>button]:pr-1 has-[>kbd]:mr-[-0.15rem]',
        'block-start':
          'order-first w-full justify-start px-2.5 pt-2 group-has-[>input]/input-group:pt-2 [.border-b]:pb-2',
        'block-end':
          'order-last w-full justify-start px-2.5 pb-2 group-has-[>input]/input-group:pb-2 [.border-t]:pt-2',
      },
    },
    defaultVariants: {
      align: 'inline-start',
    },
  }
);

export const inputGroupButtonVariants = cva(
  'flex items-center gap-2 text-sm shadow-none',
  {
    variants: {
      size: {
        xs: "h-6 gap-1 rounded-[calc(var(--radius)-5px)] px-1.5 [&>svg:not([class*='size-'])]:size-3.5",
        sm: '',
        'icon-xs':
          'size-6 rounded-[calc(var(--radius)-5px)] p-0 has-[>svg]:p-0',
        'icon-sm': 'size-8 p-0 has-[>svg]:p-0',
      },
    },
    defaultVariants: {
      size: 'xs',
    },
  }
);

export const sidebarMenuButtonVariants = cva(
  'peer/menu-button group/menu-button flex w-full items-center gap-2 overflow-hidden rounded-md p-2 text-left text-sm  transition-[width,height,padding] group-has-data-[sidebar=menu-action]/menu-item:pr-8 group-data-[collapsible=icon]:size-8! group-data-[collapsible=icon]:p-2! hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:-outline-offset-2 active:bg-sidebar-accent active:text-sidebar-accent-foreground disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 data-open:hover:bg-sidebar-accent data-open:hover:text-sidebar-accent-foreground data-active:bg-sidebar-accent data-active:font-medium data-active:text-sidebar-accent-foreground [&_svg]:size-4 [&_svg]:shrink-0 [&>span:last-child]:truncate',
  {
    variants: {
      variant: {
        default: 'hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
        outline:
          'bg-background shadow-[0_0_0_1px_var(--sidebar-border)] hover:bg-sidebar-accent hover:text-sidebar-accent-foreground hover:shadow-[0_0_0_1px_var(--sidebar-accent)]',
      },
      size: {
        default: 'h-8 text-sm',
        sm: 'h-7 text-xs',
        lg: 'h-12 text-sm group-data-[collapsible=icon]:p-0!',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
);

export const chipVariants = cva(
  'inline-flex items-center justify-center whitespace-nowrap px-4 py-1 rounded-full text-sm font-medium border border-border'
);

/**
 * The rule between two panes: 1 px on the left edge, inset 8 px from the
 * panel's top and bottom.
 *
 * Its own builder, because a screen whose panes are not siblings draws it once
 * itself: the panes of a form stand inside that form, so the first of them
 * draws none and the form draws this in its place.
 */
export const paneDividerVariants = cva(
  "before:absolute before:inset-y-2 before:left-0 before:w-px before:bg-border before:content-['']"
);

/*
  The panes of the main panel. Panes are divided by a rule rather than split
  into panels of their own, so every pane but the first draws the divider on
  its left edge, inset 8 px from the panel's top and bottom. `--pane-edge` is
  the one text edge everything inside a pane starts on.
  See contributing/renderer/theming-and-styling.md.
*/
export const paneVariants = cva(
  `relative flex min-h-0 min-w-0 flex-col overflow-hidden ${paneDividerVariants()} first:before:hidden`,
  {
    variants: {
      width: {
        main: 'flex-1 [--pane-edge:24px]',
        list: 'w-74 flex-none [--pane-edge:16px]',
      },
    },
    defaultVariants: {
      width: 'main',
    },
  }
);

/*
  ci's Assets grid: four ruled columns, whatever the window does, with a
  divider between the columns of a row and a rule between its rows.

  The rule between two rows is the lower row's own top border, so the last row
  draws none against whatever follows the grid, which is what ci's grid does.
  The rule above the first row is the caller's, since only the caller knows
  whether something stands above it, and `gap-0` is the grid's, where a radio
  group would otherwise bring the registry's gap.
*/
export const assetGridVariants = cva(
  'grid grid-cols-4 gap-0 [&>*:not(:nth-child(4n+1))]:border-l [&>*:not(:nth-child(-n+4))]:border-t'
);

/*
  One card of that grid: its preview, then what the file is called and what it
  is.

  The card carries the text edge of the main area itself, so the grid spans its
  pane and a rule runs from one divider to the other. The focus ring is drawn
  inside the card, which the pane's edge would otherwise clip, whether the card
  itself takes the focus or a control inside it does.
*/
export const assetCardVariants = cva(
  'relative flex flex-col items-stretch gap-2.5 border-border px-6 pt-4 pb-4.5 font-normal focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-ring has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-4 has-[:focus-visible]:outline-ring'
);
