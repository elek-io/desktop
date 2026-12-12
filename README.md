# elek.io Desktop

> A modern, offline-first content management system (CMS) and digital asset manager (DAM).

[![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-lightgrey.svg)](https://github.com/elek-io/desktop)

> [!IMPORTANT]  
> elek.io Desktop is under active development and not yet ready for production usage! Feel free to check it out and make suggestions.

### Motivation

Traditional CMS solutions like WordPress need to be installed on a server, leading to costs for hosting it 24/7, security vulnerabilities by exposing the server to the internet, and the need to maintain / keep the server, database and CMS up to date.

elek.io Desktop solves these problems by being an offline-first desktop application that works entirely on your local machine, with optional remote synchronization.

### What Makes It Special

- **Offline-first**: Works entirely locally with optional remote synchronization
- **Cross-Platform**: Desktop apps for Windows, macOS, and Linux
- **Version Control**: Every Project is a Git repository with full version history
- **Easy backups & collaboration (optional)**: Synchronize to any Git hosting service (GitHub, GitLab, Bitbucket etc.) to work together with others and have a backup if needed
- **Multi-Language**: Built-in support for 24 languages
- **Structured Content**: Define custom content types (Collections) with field definitions
- **Developer-Friendly**: Local read-only OpenAPI REST API with optional typesafe TS/JS API Client generation and JSON file exports for programmatic access to your content e.g. to use with static site generators

## Installation

### Download

Download the latest release for your platform:

- **Windows**: [Installer](https://download.elek.io/desktop/latest/elek-io-desktop-setup.exe)
- **Linux**: [DEB](https://download.elek.io/desktop/latest/elek-io-desktop.deb) · [RPM](https://download.elek.io/desktop/latest/elek-io-desktop.rpm) · [pacman](https://download.elek.io/desktop/latest/elek-io-desktop.pacman)
- **macOS**: not available yet, because elek.io Desktop is not signed for macOS yet

Every file a release offers was installed and started on a clean system of its kind before the release went out, which is why there is no AppImage, see [releasing.md](contributing/releasing.md#what-a-release-offers).

Each link resolves to the newest published release, and comes from elek.io's own server in Germany rather than from GitHub, see [releasing.md](contributing/releasing.md#where-a-release-is-served-from). An installed app updates itself from the same server. For older versions and checksums, see the [releases page](https://github.com/elek-io/desktop/releases).

## For Developers

For insight on how elek.io Desktop works, please refer to the [contributing folder](contributing/README.md).

## License

elek.io Desktop is published under the [Functional Source License, Version 1.1, MIT Future License](./LICENSE), `FSL-1.1-MIT`. Every release of it also becomes MIT two years after it was made available.

What that allows your agency to do for a client:

- **Install elek.io Desktop on the client's computers and set it up for them**, as part of the professional services you provide to them, while that client follows the license too.
- **Write a client's content with it, and sell that work.** You may charge for it and keep what you deliver closed. The license covers the app, not the content you write with it.
- **Run elek.io Desktop inside your own agency**, on as many computers as you want, and use it for non-commercial education and research.

What it does not allow is a Competing Use: making elek.io Desktop available to others in a commercial product or service that substitutes for it, or for another product elek.io offered with it on the day that release came out, or that offers the same or substantially similar functionality. A hosted editor built on it is the example to think of, and the license itself is what decides.

elek.io Desktop is built on elek.io Core and ships a copy of it. That copy keeps [Core's own license](https://github.com/elek-io/core), which this license does not replace.
