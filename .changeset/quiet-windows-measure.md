---
'@elek-io/desktop': patch
---

Keep every screen inside the smallest window, in German too.

The smallest window elek.io Desktop opens at, 1168 by 560 px, was measured again now that every screen is drawn the new way. Every screen and every dialog was walked at that size in English and in German, in light and in dark mode, and the window was stepped down from there in 8 px. 1168 px wide is where it stops: at 1160 px an Entry's editor no longer fits between the list of its Collection and its History. Nothing stops holding as the window gets lower, down to 384 px, which is as low as the lowest a laptop screen leaves, because each pane scrolls once the window is lower than what it holds.

Two things did not hold at that size, and now do:

- A Collection's settings with a field's settings open pushed that pane past the right edge of the window in German, so the field's type, its slug and the rules beside each of its labels were cut off. Those settings now give way the way a Component's already did.
- The Dashboard's list of changes stood 24 px outside the section it is drawn in to reach the pane's edges, the box a chosen radio button's dot is centered in stood 2 px outside that button, and the addon the button inside a slug's input stands in stood 4 px outside its input. None of those boxes draws anything, so none of it showed, and the dot and the button themselves never moved.

The lines below a Project's name in the sidebar, which say where it lives and what its last Release was, start 5 px further in, because the column their marker and their icon share is now as wide as the icon.

Nothing about your Projects changes, and nothing needs a migration.
