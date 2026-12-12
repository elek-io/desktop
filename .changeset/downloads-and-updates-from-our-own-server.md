---
'@elek-io/desktop': minor
---

Downloads and updates of elek.io Desktop now come from elek.io's own server in Germany, `https://download.elek.io/desktop`, and from nowhere else. Your address goes to no provider outside the EU, the server keeps nothing that says who downloaded or who asked for an update, and an outage at GitHub stops neither.

What that changes for you:

- **One address per file that stays the same.** `https://download.elek.io/desktop/latest/elek-io-desktop-setup.exe` and the three Linux packages beside it are always the newest published release.
- **An installed app on Windows and Linux asks that server for its next update.** Only a release the elek.io team publishes as a full release reaches it, so a draft and a pre-release reach no installed app.
- **A download you interrupt carries on where it stopped**, and a Windows update now downloads only the parts of the installer that changed.
- **Every file of a release is on the server before anything points at it.** If one file is missing, nothing an app or the download page reads changes, and the release names every file that is missing.

Every version also keeps its own address, `https://download.elek.io/desktop/<version>/<file>`, so an older release stays reachable. The GitHub release still carries the notes and the same files, for a checksum or an older version.

macOS is unchanged, because elek.io Desktop is not signed for macOS yet and no release carries a macOS file.
