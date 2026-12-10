---
'@elek-io/desktop': minor
---

Every file a release offers is now installed and started on a clean system of its kind before the release goes out: the Windows installer on Windows, the `.deb` on Ubuntu 24.04, the `.rpm` on Fedora and the `.pacman` on Arch. If one of them cannot be installed or does not start, no file of that release goes out at all.

That found two broken downloads, both fixed here:

- The `.deb` did not start on a clean Ubuntu 24.04, because it did not ask for the sound library the app needs. It asks for it now.
- The `.pacman` could not be installed on Arch at all, because it asked for two packages Arch no longer carries. It asks for what Arch carries today.

Two kinds of file a release does not carry any more:

- **No macOS file.** elek.io Desktop is not signed for macOS yet, and no check we can run shows what macOS asks a person before it opens an unsigned app, so a release carries no macOS download until the app is signed.
- **No AppImage.** On Ubuntu 24.04 and later, an AppImage cannot keep Chromium's sandbox, which is what holds the part of the app that draws your content apart from the rest of your computer. It would start without that sandbox and nothing would tell you. On Debian and Ubuntu, use the `.deb`, which keeps it. An AppImage comes back when it can run sandboxed.
