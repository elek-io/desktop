---
'@elek-io/desktop': patch
---

Keep every screen inside the smallest window, in German too.

The smallest window elek.io Desktop opens at, 1168 by 560 px, was measured again now that every screen is drawn the new way. Every screen and every dialog was walked at that size in English and in German, in light and in dark mode, and the window was stepped down from there in 8 px. 1168 px wide is where it stops: at 1160 px an Entry's editor no longer fits between the list of its Collection and its History. Nothing stops holding as the window gets lower, because each pane scrolls once the window is lower than what it holds.

Three things did not hold at that size, and now do:

- A Collection's settings with a field's settings open pushed that pane past the right edge of the window in German, so the field's type, its slug and the rules beside each of its labels were cut off. Those settings now give way the way a Component's already did.
- Where a screen's title is longer than the room beside its buttons, it now ends in an ellipsis rather than running on under them.
- The Dashboard's list of changes stood 24 px outside the section it is drawn in to reach the pane's edges, and the dot of a chosen radio button and the button inside a slug's input each stood a couple of pixels outside the control they belong to. None of it showed, and none of it is there now.

The lines below a Project's name in the sidebar, which say where it lives and what its last Release was, start 5 px further in, because the column their marker and their icon share is now as wide as the icon.

Nothing about your Projects changes, and nothing needs a migration.
