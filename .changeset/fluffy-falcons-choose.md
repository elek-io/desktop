---
'@elek-io/desktop': minor
---

Choose which field names the Entries of a Collection.

Until now elek.io Desktop picked that field itself, by taking the first one of the Collection that holds text. So moving a field to the front renamed every Entry in the Collection: a blog whose Date field was moved above its Title listed every article by its date, in the list of Entries, in the pickers, in the breadcrumb, in the History and in the sync dialog.

A Collection's settings now carry Entry title, below the description and above the fields it is made from. It offers the Collection's own fields that hold a single line, each by its label, and the Value of the field you choose is what names every Entry of that Collection, everywhere. It reads that Value as it is stored, so a field of words names an Entry by them, a choice names it by the key its option is stored under, and a date, a time or a datetime by the text it is stored as, such as `2026-03-01T13:30:00.000Z`. A field that holds more than one line is not offered, since a paragraph is nothing to name a row by. Reordering the fields renames nothing from now on.

Every Collection names one, so Create Collection asks for it too, and Save waits until it is settled:

- While the Collection has no field that could name an Entry, the page says to add a text field first.
- While none is chosen, it says to choose one.
- Remove the chosen field, or change it to a type that cannot hold a title, and it says so beside the choice and under Save until you pick another field. Nothing is moved for you, because that would rename every Entry of the Collection without asking.

The History marks a changed choice like the Collection's other settings, with the field it was and the field it is now.

An Entry whose chosen field holds nothing in any language, or nothing that reads as text, such as a choice between numbers, now reads "Untitled" wherever it is named, instead of the first eight characters of its id.

**A Project written by an earlier release needs one line added by hand.** elek.io Core requires the choice in every `collection.json`, with no migration, so until it is there that Collection is gone from the list of Collections, and a link straight to it opens a screen that never finishes loading. Add the id of one of its single-line fields to each `collections/<id>/collection.json`:

```diff
   "icon": "home",
+  "entryTitleFieldDefinitionId": "<the id of one of its single-line field definitions>",
   "fieldDefinitions": [
```

A Collection that holds no single-line field at all has nothing to name its Entries by, so give it one first and name that one. Its Entries hold no Value for it until each is saved, so they read "Untitled" until then.
