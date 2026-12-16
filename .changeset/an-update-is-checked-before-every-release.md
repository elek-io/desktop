---
'@elek-io/desktop': minor
---

Every file a release offers is now updated to from an older elek.io Desktop before the release goes out, so an update you install is one that was seen to work. If one file cannot be updated to, no file of that release goes out at all.

What is checked per file, on a clean system of its kind:

- **The installed app finds the new version and downloads it on its own**, from a stand-in for elek.io's own server that holds this version's files at the addresses a release gives them.
- **It installs after one click on Restart and install**, through your system's own installer: the Windows installer on Windows, `dpkg` on Ubuntu, `dnf` on Fedora and `pacman` on Arch.
- **It installs as you install it.** On Ubuntu, Fedora and Arch it installs as somebody who is not an administrator, so the step that would ask you for a password runs too, answered in the check without a prompt. On Windows it installs for the one person, which asks for nothing.
- **elek.io Desktop opens again as the new version** afterwards, and its window comes up.

This runs on every change to elek.io Desktop, not only on a release, so a change that would break your update shows up before it reaches a release.
