---
'@elek-io/desktop': minor
---

elek.io Desktop now refuses every request it was not allowed to send, so nothing you write and nothing of your Projects reaches a provider you did not choose.

What it reaches, and what it does not:

- **One list of hosts, each with its reason.** elek.io Desktop asks elek.io's own server for a new version, and that is the only address it asks for anything. Every request of its window or of that check to another host is stopped before it leaves your computer.
- **Your Projects go where you sent them.** A Project still synchronizes with the Git host you chose, and a link you click still opens in your browser.
- **The spellchecker is off**, so no word you write is checked and no word leaves your computer for a check. Chromium takes its dictionaries from a host of Google's that nobody chose, which is why it is off, and elek.io Desktop downloads none of them.
- **A refused link is written down by its host alone.** A link can carry a password and a log file can go with a report, so a refusal keeps the host of the address and drops the rest of it.
