---
'@elek-io/desktop': patch
---

Say why a save, a sync or a Release was refused because the Project is on another version of its content.

A Project can be set to a version of its content that elek.io Desktop does not write to, by something outside the app. Every save, every sync and every Release is refused while it is, and nothing is written, synced or published.

- **A save says so beside its Save.** One line above the button you pressed says that nothing was saved and to ask whoever set up the Project, and everything you typed stays in the form, so the same Save works once the Project is back.
- **Every save says it the same way**: an Entry, a Collection's and a Component's settings, an Asset, and a Project's settings.
- **A sync says it in the sync dialog**, beside the line that says your changes stay on this computer.
- **The Release dialog says it on both halves**: when it reads what a Release would publish, and when the Release itself is refused. It used to say that changes were saved on another computer and to synchronize first, which was not true and did not help.

A Project on the version it is edited on saves, syncs and releases as before.
