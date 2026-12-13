# elek.io Desktop

> A modern, offline-first content management system (CMS) and digital asset manager (DAM).

[![elek.io Desktop for Windows and Linux, with macOS to follow](https://img.shields.io/badge/platform-Windows%20%7C%20Linux%20%7C%20macOS%20to%20follow-lightgrey.svg)](https://elek.io/en/desktop)

> [!IMPORTANT]  
> elek.io Desktop is under active development and not yet ready for production usage! Feel free to check it out and make suggestions.

### Motivation

Traditional CMS solutions like WordPress need to be installed on a server, leading to costs for hosting it 24/7, security vulnerabilities by exposing the server to the internet, and the need to maintain / keep the server, database and CMS up to date.

elek.io Desktop solves these problems by being an offline-first desktop application that works entirely on your local machine, with optional remote synchronization.

### What Makes It Special

- **Offline-first**: Works entirely locally with optional remote synchronization
- **Cross-Platform**: Desktop apps for Windows and Linux, with macOS to follow once the app is signed for it
- **Version Control**: Every Project is a Git repository with full version history
- **Easy backups & collaboration (optional)**: Synchronize to any Git hosting service (GitHub, GitLab, Bitbucket etc.) to work together with others and have a backup if needed
- **Multi-Language**: Built-in support for 24 languages
- **Structured Content**: Define custom content types (Collections) with field definitions
- **Developer-Friendly**: Local read-only OpenAPI REST API with optional typesafe TS/JS API Client generation and JSON file exports for programmatic access to your content e.g. to use with static site generators

## Installation

### Download

Download elek.io Desktop from [its page on elek.io](https://elek.io/en/desktop), which carries a download for every system a release supports:

- **Windows**: an installer
- **Linux**: a DEB, an RPM or a pacman package, x64
- **macOS**: not available yet, because elek.io Desktop is not signed for macOS yet. It follows once the app is signed for it.

Every file a release offers was installed and started on a clean system of its kind before the release went out, which is why there is no AppImage, see [releasing.md](contributing/releasing.md#what-a-release-offers).

Every download comes from elek.io's own server in Germany rather than from GitHub, see [releasing.md](contributing/releasing.md#where-a-release-is-served-from). An installed app updates itself from the same server. For older versions and checksums, see the [releases page](https://github.com/elek-io/desktop/releases).

## For Developers

For insight on how elek.io Desktop works, please refer to the [contributing folder](contributing/README.md).

## License

elek.io Desktop is published under the [Functional Source License, Version 1.1, MIT Future License](./LICENSE), `FSL-1.1-MIT`. Every release of it also becomes MIT 2 years after it was made available.

Common cases and what the license says about each:

| Who                  | What you want to do                                                                                                                | Does the license allow it?                                                        |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Agency or freelancer | Install and set up Desktop on a client's computers, and charge for that work                                                       | Yes, if the client follows the license too                                        |
| Agency or freelancer | Write a client's content with Desktop and charge for it                                                                            | Yes                                                                               |
| Editor               | Write and publish content with Desktop, at work or for yourself, in a company of any size and on as many computers as you need     | Yes                                                                               |
| Editor               | Use or sell what you write with Desktop                                                                                            | Yes, the license covers Desktop, not what you write                               |
| Developer            | Read, change and build the source code for your own use                                                                            | Yes                                                                               |
| Developer            | Give a changed copy to somebody else                                                                                               | Yes, if it keeps this license and the copyright notice and is not a Competing Use |
| Anyone               | Use Desktop without paying us                                                                                                      | Yes, Desktop costs nothing                                                        |
| Anyone               | Offer a commercial product or service built on Desktop's code that replaces Desktop or does much the same, such as a hosted editor | No, that is a Competing Use                                                       |
| Anyone               | Use the elek.io name or logo for your own product                                                                                  | No, but you can say that it is built on elek.io Desktop                           |

If this table and the license differ, the license decides.

elek.io Desktop is built on elek.io Core and ships a copy of it. That copy keeps the [elek.io Core license](https://github.com/elek-io/core), which this license does not replace.

elek.io Cloud gets its own terms with its release.
