---
'@elek-io/desktop': minor
---

Build a Collection's field groups in its settings, and fill in, move and remove them.

A Collection can hold its fields in groups, which elek.io Core has always stored and elek.io Desktop only showed. There was no way to make one, to put a field into one or to take it out again, and a Collection that held a group could not be saved at all once its Project gained a language: the group's own label and the labels of the fields inside it were owed in that language, Save said so, and no control on the screen reached either of them. You can now do all of it:

- **Add field offers Field group** below the field types, which adds an empty group and opens its settings. They hold the group's label and its description, in the language the switch above the page shows, so a Collection that holds a group can be saved in every language of the Project.
- **A field inside a group opens the same settings as any other field**, with its group named beside its type, such as "text in Address". Nothing about a field changes by being in a group.
- **Move a field into a group, out of it and between groups** from the More menu of its settings, and by dragging it with the grip every field has. A group moves up and down with the fields inside it, and never goes inside another group.
- **A group and the fields inside it are removed as any field is**, a group together with its fields. Removing asks first where it would delete what your Entries hold, naming each Entry, and Cancel changes nothing. A group whose last field you remove stays until you remove it too.
- **Every move also works from the keyboard.** The grip of the field or group you chose picks it up with space or enter, the arrow keys choose where it goes, and escape leaves everything as it was. A screen reader says what was picked up and where it would land, such as "in the field group Address, 2 of 3".
- **While a field is dragged**, the rows give way to show where it would land, and the group it would enter is ringed. A field dropped on a group's heading lands before or after the group rather than inside it. An empty group takes a field as well: its ring goes around the sentence that says it holds no fields yet, and that is where the field lands when you let go.

A group is drawn the same wherever its fields are: filled in an Entry, as previews in a Collection's settings, and read in the History. An empty group says that it holds no fields yet. A Value belongs to its field rather than to the group around it, so moving a field keeps everything your Entries hold for it, and nothing about your Projects needs a migration.

Only a Collection takes a group, since a Component holds a flat list of fields.
