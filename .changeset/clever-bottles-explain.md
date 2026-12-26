---
'@elek-io/desktop': minor
---

Name each object a sync stopped on, and say how to fix it.

A sync that stopped used to say the same thing whatever it found: that every field below points at an Entry or an Asset that no longer exists. That is one of the things a sync checks for once two computers' changes come together, so for every other one it named a cause that was not there and listed nothing below it.

Now a sync that stopped says which of them it is, and names every object it stopped on:

- **Two Collections or two Components under one slug** stand as two rows, each by the name you know it under, each with the slug they share, and each opening its own settings in one step. They usually carry the same name as well, since a slug is taken from it, so the moment each was added stands beside the name that repeats.
- **Components that hold each other in a ring** stand as one row each, each opening its own settings.
- **Two Entries in a Collection that holds one Entry only** stand by their own titles, each opening the Entry.
- **Two Entries holding one Value in a field that has to differ in each** stand by their titles too, with the field and the Value they share beside them, which is the one thing to change.
- **A field left pointing at a Component that is no longer in the Project** names the Collection or the Component whose settings define it, with the field by its own label.
- **A file elek.io Desktop cannot read** is named by what kind of file it is and how many files of that kind there are, once per kind, and nothing of what it holds.
- **A website of the Project** is named by the name it was given, such as autohaus-ebersfelde.de, whether two of them ended up under one name or one is set to fill something its theme no longer asks for.

Reopening one of these with Show why, after you did what it asked, leaves a row for something the Project no longer holds. Such a row says that it cannot be read, and every row beside it still names what it can.

The three that nobody can fix in elek.io Desktop, which are the files it cannot read and the two about a website, say to ask whoever set up the Project. Every other one says the next step in the app. A sync that stopped on something this release has no sentence for still says that nothing was synced and your changes stay on this computer, and to try again, rather than another cause's sentence.

The History names a change to a website, and a change to what a website needs, as what it is rather than as "something". It shows nothing of what either holds, because elek.io Desktop reads neither.

**A Project an older elek.io Desktop last saved does not open in this release.** Nothing of such a Project is migrated for you, so every file an older release wrote in another shape has to be written by hand and committed. These steps prepare the upgrade that opens the Project again, and the Project stays closed until that upgrade has run:

- `"holdsOneEntry": false` in each `collections/<id>/collection.json`.
- An empty `contracts/` and `destinations/` folder beside them, each with a `.gitkeep` so git keeps it.
- Every `defaultValue` of a text, a textarea or a markdown field written per language, such as `{"en": "Contact", "de": "Kontakt"}` where it was `"Kontakt"`, or `null` for no default at all. It sits in each `collections/<id>/collection.json`, in each `components/<id>/component.json`, and in each copy of a Contract under `contracts/<id>/<version>.json`.
