---
'@elek-io/desktop': patch
---

Say at once what cannot be read, and keep working while your computer is offline.

- A screen whose read failed says so at once. Back to an Entry, Asset, Collection, Component or Project you deleted looked as if it was still reading for about 7 seconds before it said that the object is gone, and a pane that could not read what it holds took as long. elek.io Desktop now reads once: everything it reads is on this computer, apart from the Project card's check of the Git repository and the Release dialog's read, and each of those two can be asked again, with Check now on the card and Try again in the dialog.
- Offline, every screen of a Project on this computer opens as it does online. A Collection nobody had opened yet looked as if it was still reading its Entries until the computer was online again.
- Offline, Save and every other change on this computer go through at once. Save looked busy, said nothing and wrote nothing until the computer was online again.
- Offline, a Sync says in its dialog that nothing was synced and that your changes stay on this computer, and the Project card says that the Git repository cannot be reached. Both of them waited for the connection without a word.
