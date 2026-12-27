---
'@elek-io/desktop': minor
---

Add several files as Assets at once, each with a name you keep and a slug you choose.

Add Asset opens the system's file dialog, which now takes several files, and then asks for each one before any of them is stored. Every picked file gets a row of its own, headed by its file's name, with Name, Slug and Description. Name starts as the file's name without its extension, and Slug follows Name until you write your own. The button says what it will do, such as Add 3 Assets, and one message says how many were added.

An Asset keeps the name you typed, with its capitals, its spaces and its accents, and carries a slug beside it. The slug is what names the Asset's file where a site serves it, so it stands below Name in its pane as well, in the mono font and marked unique, and you change it there whenever the address of that file should move. The History reads the name and the slug as that pane holds them, so a change that moved an address says so, and a file you replaced no longer reads as a changed name.

A slug another Asset already holds is refused below that file's own Slug, in one sentence, and the files added before it stay added. The refused row keeps everything you typed into it, so another slug is all it takes to add it too. A file that could not be added for another reason, such as one that left the disk after you picked it, says why on its own row as well, and one line above the button says how many files were not added.

A sync can stop because two Assets ended up under one slug, which is new with the Core release behind this one, and it then names both, each by its file's name with the slug they share beside it, and opens its own pane in one step.
