---
'@elek-io/desktop': minor
---

Read every word the app shows from one catalog, and say in each message what happened rather than which call ran.

Every word elek.io Desktop shows now comes from one message catalog per language, in the window and in the native box the app shows when it cannot start. What stays as it is reads the same in every language: elek.io's own names and a third party's, a version number, a keyboard shortcut and a file size's unit. So the app can be shown in another language by translating one file, which is what the German in this release is, and a language it carries no translation for reads English rather than a code nobody can make sense of. The box shown when the app cannot start follows your system's language, since nothing about you is known at that point, and the window follows the language on your profile. The page now says which language its words are in, so a screen reader pronounces them correctly.

Every message after a change says what happened to what, in your words:

- "Project Autohaus Ebersfelde saved", "Collection Blog posts deleted", "Changes synced", "Release 1.4.0 created", "Report sent". Until now each of these read as the name of the call that ran and the kind of object it ran on, such as "update project" or "create report", which said nothing to anybody who had not written the app.
- A Collection or a Component you created, saved or deleted is named in its message, as "Collection Blog posts saved", by the same words the app names it by everywhere else, so one of fifteen Collections can be told from the other fourteen. A deleted Project, Collection, Component or Asset is named as well, which is where it counts most: it is gone, so you cannot open it to see which one went. An Entry's message says "Entry saved" instead, because what titles an Entry is one of its own fields rather than a name of its own.
- A message after something failed says what did not happen, such as "Could not save the Collection" or "Sync failed". It never shows an error type, an id, the name of a call or what Git wrote.
- A count is now one message with plural rules of its own, such as "1 Collection" and "3 Collections". A language that has more forms than English's two gets its own wording for each of them.

Where each message appears is unchanged, and so is which failure takes you to the error screen. Nothing about your Projects changes, and nothing needs a migration.
