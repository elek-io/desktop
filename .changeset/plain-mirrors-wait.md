---
'@elek-io/desktop': minor
---

See a changed Collection or Component in the History as its settings, with every field it touched marked.

A change of a Collection or a Component used to stand in the History as two whole forms side by side, Before and After, in about 300 px each, with nothing marking what was different between them. Now it is the settings once, read rather than edited and laid out like the settings screen: the icon, the names, the slugs and the description, then every field as editors see it.

- **A field that was added has its label underlined and says "Added", one that went is struck through and says "Removed"**, and it stands in the place it stood in, so you see where it was rather than that it is gone.
- **A field that changed says "Changed" after its label**, with a renamed label marked word by word, and at its top right the rule it had struck through beside the rule it has. Where its type changed, the type it was stands struck through before the type it is.
- **The change opens scrolled to itself**, starting at the top of a whole field, so a change deep in a long list of fields is on screen without scrolling for it.
- **A changed name or description is marked like a changed Value**, in the language it changed in, and the switch above the settings opens on that language.
- Beside that switch, one line counts what happened to the fields, such as "1 field added".

**A field you are writing in now keeps its place while elek.io Desktop saves.** An Entry, a Collection's settings and a Component's settings used to grey out while they saved: every field dimmed, and the field you were writing in lost the cursor. Now the fields refuse the edit instead, until the state the save brings back has arrived. A text field keeps its cursor and its look, a rich text box stops taking keystrokes and says so, a switch and a checkbox keep their look and ignore the press, and a slider, a date picker, a choice between types and the buttons that would choose an Asset, add a section, add a field or open a field's settings take no press while the save runs. Nothing you type in that moment can be dropped by what the save brings back.

Closing the window while a save is still running now asks before it goes, since the save may not have landed.
