---
'@elek-io/desktop': patch
---

Electron is on 45.8.2, so the Chromium that draws every screen is 156.0.8078.159 and the Node that runs the app's file and Git work is 24.24.0. Help lists all three. None of Electron's releases since 45.1.0 drops an operating system version, so no machine loses the app with this update.

Six icons are drawn a little differently, because the icon set redrew them: Help at the top of the window, the icon of the date and time field type, the mark of a file the app cannot show and of a screen or Project that is no longer there, Link in the toolbar of a markdown field, Send in the dialogs that send a report or feedback, and the Bicycle and Question mark icons a Collection can take.

In a markdown field, text typed right after a link no longer becomes part of the link. With nothing selected, Link now gives the new URL to the link the cursor is in or right beside. Anywhere else, it puts the URL in as the text of a new link, rather than linking the text typed next. Both hold for every URL elek.io Core accepts, wherever a link can stand.
