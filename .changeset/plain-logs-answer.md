---
'@elek-io/desktop': patch
---

Report an issue now says when elek.io Desktop could not write its log file, so you know that the file you send can be missing something.

- **The line stands beside Add my log file**, where the switch promises what elek.io Desktop recorded on this computer in the last 24 hours: "elek.io Desktop could not write the log file, so the file can miss what happened since then."
- **It stands every time you open Report an issue** until you quit elek.io Desktop, from the Help menu and from the error screen alike, and in a window that opens after the failure.
- **It says the same thing whatever went wrong with the file**, a full disk included, and nothing about what you wrote, which a log file never holds anyway.
- **elek.io Desktop stays open.** It does not close itself over a log file it could not write. What the failure leaves incomplete is its own diagnostics.
