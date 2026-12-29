---
'@elek-io/desktop': patch
---

Keep the keyboard focus on a page's button while the page draws again.

Create Project, a Project's General settings and its Sync settings each build the row of buttons above the page. Until now that row was built again whenever anything on the page changed, and a button that is replaced loses the keyboard focus, so Create Project or Save could drop out from under the keyboard while you were on it.

Those three pages draw the same buttons across a redraw now, so the focus stays where you put it.

Nothing else about those pages changes, and nothing about your Projects needs a migration.
