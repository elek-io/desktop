---
'@elek-io/desktop': patch
---

Name an Asset once, word a reference chip in your own language, and say at the address of something you deleted that it is gone.

Four things an editor meets are fixed:

- An Asset you named after its own file, such as `logo.png`, reads `logo.png` wherever elek.io Desktop names it: in the Assets grid, in the History, on the Dashboard and in its toasts. One name, however you reached it.
- A reference in the markdown editor that carries no label of its own now says what it points at in the language you read the app in, "Eintrag" in German rather than "Entry".
- A delete no longer adds a row to a list of Entries, Assets, Collections, Components or Projects and never raises its count. It could do that after a sync elek.io Core refused.
- Back to something you deleted now says that it no longer exists and offers the way back to the list it stood in, such as "This Entry no longer exists." with Back to Blog posts. It used to show the deleted Entry, Asset, Collection or Component as if it were still there. A Project is worded as no longer on this computer, since one with a Git repository is still in that repository, and it offers Back to Projects.
