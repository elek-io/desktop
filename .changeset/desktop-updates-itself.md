---
'@elek-io/desktop': minor
---

elek.io Desktop now keeps itself up to date on Windows and Linux. You get each new version without downloading it from the website again.

How an update reaches you:

- **It downloads on its own.** Each time elek.io Desktop starts, it asks elek.io's server for a newer version and downloads one it finds. While it downloads, a button with an arrow stands in the header before Help, and once the update is ready, the same button offers to install it.
- **It installs only when you say so.** Nothing installs when you quit. The button opens a dialog with the version you get and what changed in it, and Restart and install installs it and opens elek.io Desktop again. If a page holds changes you did not save, it first asks whether to discard them, as closing the window does.
- **The dialog says what to expect before you click.** elek.io Desktop is in Alpha, so the dialog says that it is for trying elek.io, not yet for a client's live content, and that an update can leave a Project unopenable. With the `.deb`, the `.rpm` or the `.pacman`, it also says that your system asks for an administrator's password to install it.
- **Only a newer version, and only the file the server lists.** elek.io Desktop never moves back to an older version, and it installs a download only when it matches what the server lists for it.

The check and the download carry no id of your installation.

macOS gets no updates yet, because elek.io Desktop is not signed for macOS.
