---
'@elek-io/desktop': minor
---

Add several files as Assets at once, each with a name you keep and a slug you choose.

Add Asset opens the system's file dialog, which now takes several files, and then asks for each one before any of them is stored. Every picked file gets a row of its own, headed by its file's name, with Name, Slug and Description. Name starts as the file's name without its extension, and Slug follows Name until you write your own. The button says what it will do, such as Add 3 Assets, and one message says how many were added.

An Asset keeps the name you typed, with its capitals, its spaces and its accents, and carries a slug beside it. The slug is what names the Asset's file where a site serves it, so it stands below Name in its pane as well, in the mono font and marked unique, and you change it there whenever the address of that file should move. The History reads the name and the slug as that pane holds them, so a change that moved an address says so, and a file you replaced no longer reads as a changed name.

A slug another Asset already holds is refused below that file's own Slug, in one sentence, and the files added before it stay added. The refused row keeps everything you typed into it, so another slug is all it takes to add it too. A file that could not be added for another reason, such as one that left the disk after you picked it, says why on its own row as well, and one line above the button says how many files were not added.

A sync can stop because two Assets ended up under one slug, which is new with the Core release behind this one, and it then names both, each by its file's name with the slug they share beside it, and opens its own pane in one step.

**A Project an older elek.io Desktop made takes one step by hand to prepare the upgrade of its Assets.** Add a `"slug"` to each `assets/<id>.json` beside its `"name"`, copying the name into it, since the older release had already stored the name as a slug, then commit. It is not migrated for you. Two Assets left under one name need two different slugs, because a slug is unique within a Project, and a name longer than 128 characters or one that reads as a reserved word needs a slug of its own choosing. Without the key, that Asset is a file elek.io Desktop cannot read once the Project opens: it is left out of the Assets grid, which says how many Assets of the Project it could not read, and a sync of the Project says so.
