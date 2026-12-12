# @elek-io/desktop

## 0.6.0

### Minor Changes

- 9d6a40e: Say which one thing stopped a sync, and what to do about it.
  
  elek.io Core now names what it refused a synchronization for, so the sync dialog says that one thing with what gets past it, rather than a sentence listing everything it could have been. A few of them, as an editor reads them:
  
  - "The Git repository holds something other than this Project. Ask whoever set up this Project for an empty Git repository."
  - "The Git repository will not take this Project's Assets. Ask whoever set up this Project to turn on Git LFS there, or to use another Git host."
  - "The same text was changed here and on another computer, so the two cannot be put together. Ask whoever set up this Project."
  - "Somebody else kept syncing with the Git repository while this sync ran. Try again."
  - "The Git repository holds a published Release this computer does not have. Sync on the computer that published it, then sync here again."
  
  Every cause elek.io Core has a value for gets a sentence of its own, fourteen of them, so a sync stopped by something rarer says so too: a Git host that cannot take all of the changes in one go, a Project whose files were changed outside elek.io Desktop, or a copy of a Project made for building a site.
  
  A refusal elek.io Core names no cause for says the one thing that is true whatever stopped it and the one step left to take: "Nothing was synced, and your changes stay on this computer. Try again, and ask whoever set up this Project if it keeps failing." It names no cause at all, and nor does a sync stopped by something a newer elek.io Core added, instead of a sentence about the wrong cause.
  
  What you read is still only that sentence. The name elek.io Core uses for a cause is for code to read, so it never reaches the screen, and neither does the message elek.io Core or Git wrote, which can carry the password in a Git repository's address.
  
  Nothing about your Projects changes, and nothing needs a migration.
- 37d934b: Say what every field needs before you save, and explain a refused Value below the field it belongs to.
  
  Each field now states its rules at the top right of its label, such as "Required, up to 200 characters", "Required, unique" or "Required, images only". They move below the label when they do not fit beside it, and a screen reader reads them out with the field. A toggle and a slider show none, since they always hold a Value, and so does a switch a field type leaves you no choice about, such as the Unique switch of a slug. Until now the app marked what is optional instead, with a " - optional" suffix, so a field you had to fill was one you could only tell by the absence of that suffix, and no hand-written form said anything at all. Create Project, a Project's settings, Version control, a Collection's and a Component's settings, the Asset form, the Profile, the markdown editor's link dialog and each field's own settings all say it now, and every rule comes from elek.io Core, so what a field shows is what Core will accept.
  
  Three refusals that used to interrupt you now stand below the field they are about, in the section and the language they happened in:
  
  - A Value another Entry of the Collection already holds, where a unique field asks for one of its own. It used to open a dialog that did not say which field it meant.
  - A reference to an Asset or an Entry that is no longer there, which someone else may have removed while you were writing. It used to replace the screen with the error screen.
  - An Asset of a type the field does not take, which happens when the field was narrowed after the Entry was written.
  
  A number field keeps its decimals. A price of 19.99 used to be saved as 19, without a word about it.
  
  No input shows placeholder text any more, since it makes an empty field look filled and rarely says anything the label does not. A filter is the one exception and keeps its name inside itself, above a list and inside a picker's popup, because no label stands above it.
  
  Two fields side by side now stack when the area they sit in is too narrow for them, each measured against that area rather than against the window.
  
  Nothing about your Projects changes, and nothing needs a migration.
- c09dd7f: Set a Collection up on one page, and change a field after it exists.
  
  A Collection's settings are one page. The Collection name and the Entry name, the Collection slug and the Entry slug, the description, and then every field as editors will see it. One Save, and a More menu beside it that holds Delete Collection. The title and Save stay in place while the page scrolls. Create Collection opens the same page, empty, and a settings button at the head of a Collection's list of Entries opens it.
  
  Add field opens a pane with all 18 field types, in groups, each with its icon: Text, Numbers, Choices, Dates and times, Contact and web, and Links. Choosing one adds the field and opens its settings right away, so there is nothing left to confirm.
  
  A field can be changed after it exists, which was not possible before. Choosing a field opens its settings filled with what is stored: its Label, its Type, its Slug, its Description, its Width, the rules its type takes, a Default Value where the type takes one, and Required, Unique and Disabled. Its More menu moves the field up, moves it down and removes it, with no dragging needed, and the grip is still there for whoever prefers to drag. Every list a type takes is rows with Add and Remove: a select's options, the Collections an Entry field points into, the Components a section may be built from, the blocks and marks a markdown field allows, the file types an Asset field takes, and the fields a slug is written from.
  
  The fields beside the pane follow every edit at once, so what editors will see is on screen before anything is saved. A field keeps its identity through every change, including a change of its type, which is what keeps the Values every Entry holds: a renamed slug moves its Values, a looser rule applies, and a type change goes through wherever the stored Values fit the new type. A change elek.io Core will not carry out saves nothing at all and says so, and the Collection stays exactly as it was.
  
  One language switch above the page switches every name, every label and every description, with the line "Switches names, labels and descriptions. Slugs and fields are the same in every language." Save waits while a language is still missing one of them and says which language misses how many, such as "German is missing 1 translation". Leaving the page with changes nobody saved asks first.
  
  Every refusal is said in words an editor uses, below the field it is about: a slug two fields share, a slug elek.io keeps for itself, a minimum above a maximum, a Default Value outside a field's own bounds, and a unique field that carries a Default Value. None of them shows the English a validator wrote.
  
  A Component's fields are defined with the same editor and the same language switch.
- ab63c6b: Name each object a sync stopped on, and say how to fix it.
  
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
  
  **A Project an older elek.io Desktop made takes two steps by hand before this release reads it.** Add `"isSingleEntry": false` to each `collections/<id>/collection.json`, and add an empty `contracts/` and `destinations/` folder beside them, each with a `.gitkeep` so git keeps it, then commit. Neither is migrated for you. Without the first, the Project opens with no Collections, each of them a file elek.io Desktop cannot read. Without the second, every sync of it fails.
- 9f7cac2: Start with your name and your first Project, and see on every Project card where it syncs and what is not synced yet.
  
  The first minutes with elek.io Desktop are new. Until now the app opened on an empty Projects list, and the only way to a User was the Profile, which you had to find yourself. Now there is a screen for it, and the Projects page says what to do next.
  
  **The first start.** Before any User exists, Desktop opens one card with your name and your email address, both marked as needed, and Continue. Every address settles on it until you have filled it in, because elek.io Core marks every change you make with those two, so nothing can be saved without them. The card says what they are for and where they go: they are saved with each change, so whoever you sync a Project with sees them, and Desktop sends them nowhere else without asking. The one thing that does send them is Report an issue, which fills them in for you to change or clear before you send it.
  
  **Welcome.** A computer with no Project shows the elek.io mark, "Create your first Project", both ways to get one, and three short notes on working offline, syncing and publishing a Release. Nothing of it offers a service that does not exist yet.
  
  **The Projects page.** Your Projects now stand in a ruled grid under "On this computer", with how many there are. A card shows the Project's name, its description and its languages, then where it syncs, by the Git host's name and logo or "This computer only", then what is not synced, what is coming in, and the last Release that went out. The lines are the ones the open Project's card shows in the sidebar, so a Project reads the same from the outside and the inside. A Git repository that cannot be reached, or one that refuses access, says so in its own card and nowhere else: each card checks its own, so one slow or unreachable repository no longer holds up the page or takes it to the error screen. A Project whose Releases cannot be read says that in its own card too, and the other Projects stay where they are. Filter Projects narrows the grid by name and description.
  
  **Create Project.** One page asks where to keep the Project, on this computer or on another Git host, and for its name, description, languages and default language. Choosing another Git host asks for the address of an empty repository that supports Git LFS, and Desktop sets it up and syncs the Project with it. Where that does not work, the Project is still on this computer with everything you entered, and Desktop says what to check and opens it, rather than leaving you in front of a form that would make a second one. Create Project now says what is still missing instead of letting you press it and find out, and it asks before what you typed is lost.
  
  **Download from another Git host** replaces "Clone a Project by URL". It asks for the address of the Project's Git repository, says who sends it to you, and answers a repository that holds no Project in the dialog, with the address kept so you can correct it. Download waits until you have entered an address and says that it is still missing, the way Save does on every form.
  
  **Every empty state** is now one screen: the one elek.io gradient filling the panel, an icon of what is missing, a title, one sentence and the screen's own button. Assets, Releases, Components and a Project without a Collection all read the same way, and no button repeats the one the screen already offers. A filter without matches is not an empty state and says so in plain text in its list, because the page itself is not empty.
  
  Nothing about your Projects changes, and nothing needs a migration.
- 6c00040: Choose which field names the Entries of a Collection.
  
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
- 53ff1c1: Keep your Assets tidy: a grid of cards, a pane that renames one without touching its file, and a copy you can actually use.
  
  The Assets screen is new. Until now every Asset was a card with four icon buttons on it, and everything you could do with one happened in a dialog: a preview in one, the name and the description in another, the delete confirm in a third.
  
  **The grid.** Your Assets now stand in a ruled grid of four columns, each card with a preview, the file name it is stored under and its type and size. A PDF, an audio file and an archive show an icon of what they are instead of a preview, and a video shows its first frame with a play mark on it. The page head says how many there are, and Filter Assets narrows the grid as you type, by the file name the cards show, so typing `.jpg` leaves the JPGs.
  
  **The pane.** A card opens that Asset beside the grid, and the card it belongs to stays marked while it is open. The pane holds its preview, its type and size, its Name with the file's extension after it, its Description, Replace file, Save a copy, Save, and Delete Asset in its More menu. Which Asset is open is part of the address, so the back button walks through the Assets you looked at.
  
  **A name and a description without a new file.** Saving the pane changes the two of them and leaves the file alone. Replace file picks the new file and waits for Save, so nothing is replaced until you say so, and the name you gave an Asset survives a replacement.
  
  **Add Asset** opens the system's file dialog and then the pane for the file you picked, with its name filled in from the file and the description still to write. Save adds it. The Asset picker of a field has Add Asset beside its filter too, so a file you forgot to add does not send you to another screen: it asks for the name and the description in a dialog there, and what you add stands in the grid you were choosing from.
  
  **Save a copy** offers the Asset's own name with its stored extension, once and whole, and the dialog offers that one type. Until now it offered no type at all, so a JPG could be saved as a `.png`.
  
  **Deleting** moved into the More menu beside the Asset's name, and its confirm names the Asset and says the file goes for everyone on the Project once you sync. An Asset an Entry still uses stays where it is and says why it cannot go. After a delete the keyboard focus stays in the grid, on the card that took the deleted one's place, so you can delete several without tabbing in from the top.
  
  **Save says what is missing.** elek.io Core needs both a name and a description, so Save is blocked with the reason while either is empty, and leaving the pane, opening another Asset or leaving the screen with something unsaved asks before it is lost.
  
  Nothing about your Assets changes, and nothing needs a migration.
- 5ce7bc9: Build a Collection's field groups in its settings, and fill in, move and remove them.
  
  A Collection can hold its fields in groups, which elek.io Core has always stored and elek.io Desktop only showed. There was no way to make one, to put a field into one or to take it out again, and a Collection that held a group could not be saved at all once its Project gained a language: the group's own label and the labels of the fields inside it were owed in that language, Save said so, and no control on the screen reached either of them. You can now do all of it:
  
  - **Add field offers Field group** below the field types, which adds an empty group and opens its settings. They hold the group's label and its description, in the language the switch above the page shows, so a Collection that holds a group can be saved in every language of the Project.
  - **A field inside a group opens the same settings as any other field**, with its group named beside its type, such as "text in Address". Nothing about a field changes by being in a group.
  - **Move a field into a group, out of it and between groups** from the More menu of its settings, and by dragging it with the grip every field has. A group moves up and down with the fields inside it, and never goes inside another group.
  - **A group and the fields inside it are removed as any field is**, a group together with its fields. Removing asks first where it would delete what your Entries hold, naming each Entry, and Cancel changes nothing. A group whose last field you remove stays until you remove it too.
  - **Every move also works from the keyboard.** The grip of the field or group you chose picks it up with space or enter, the arrow keys choose where it goes, and escape leaves everything as it was. A screen reader says what was picked up and where it would land, such as "in the field group Address, 2 of 3".
  - **While a field is dragged**, the rows give way to show where it would land, and the group it would enter is ringed. A field dropped on a group's heading lands before or after the group rather than inside it. An empty group takes a field as well: its ring goes around the sentence that says it holds no fields yet, and that is where the field lands when you let go.
  
  A group is drawn the same wherever its fields are: filled in an Entry, as previews in a Collection's settings, and read in the History. An empty group says that it holds no fields yet. A Value belongs to its field rather than to the group around it, so moving a field keeps everything your Entries hold for it, and nothing about your Projects needs a migration.
  
  Only a Collection takes a group, since a Component holds a flat list of fields.
- de4e7a8: Translate an Entry in place, with one switch above its fields, its Collection beside it and its own History on the right.
  
  An Entry now opens in three panes. On the left, every Entry of its Collection, each with its title and when it last changed, with a filter above them and the two ways on at its head: the Collection's settings and a new Entry. In the middle, the Entry itself, with its title and Save at its head. On the right, the History of that one Entry, which names the Release each of its changes first went out in and who published it, or leaves it unnamed while no Release holds it yet. Close the History and the editor takes its room, and the button in the editor's head brings it back. The next Entry is one click away, and saving keeps you where you are instead of sending you back to a list.
  
  **One switch takes the whole Entry into another language.** Every field used to carry a button that opened a dialog of its own, so translating an Entry of eight fields meant opening eight dialogs and reading each of them next to nothing. Now the switch above the fields sets the language for the whole Entry at once, it stays in the address so coming back opens the language you left open, and no field opens a dialog any more. With more languages than fit side by side the switch is one dropdown instead, which a Project of more than a handful of languages gets at the smallest window.
  
  **What is missing is marked everywhere you look for it.** elek.io Core refuses an Entry until every language of the Project holds each required Value, so Save says which language misses how many rather than offering a save that fails:
  
  - The switch marks each language that misses a Value or holds one that was refused, and says so for a screen reader as well as with the warning mark.
  - Choosing that language marks each field that misses its Value, with the Value in the Project's default language below it to translate from, such as "In English: From March 1, the showroom is open until 7 pm on weekdays."
  - A row of the list of Entries carries one Missing badge, which is how you find the Entries a language your Project gained has left behind. A screen reader hears what exactly is missing.
  
  **A dynamic field's sections read as the groups they are.** Each section is a ruled group headed by its Component's name and its place in the list, with Move up, Move down and Remove at the right of its head and its own fields inside, errors and missing translations included. Add section lists the Components the field allows. Removing a section leaves the focus in the list of sections rather than on the page, so a keyboard keeps its place.
  
  The list of Entries no longer shows a column per field, a page at a time with a column picker above it. It shows one row per Entry and scrolls, which is what leaves room for the Entry beside it.
  
  Nothing about your Projects changes, and nothing needs a migration.
- 7409b49: Reach every part of a Project from one sidebar, with how many things each part holds.
  
  The Project's sidebar now lists every screen of the Project and every Collection in one place: the Dashboard, Assets and Components, then your Collections by their own plural names, then the History, Releases and Settings. A rule ends the Collections, so the three below them do not read as one. Until now the Collections had a second sidebar of their own, 296 px wide, which only appeared once you were already inside Collections and left the Entries of a Collection with the rest of the window.
  
  Assets, Components, every Collection and Releases say how many things they hold, counted by elek.io Core. A number follows what you do straight away: add an Entry and its Collection counts it, delete an Asset and Assets counts one fewer, without reopening the Project. A long Collection name is cut rather than pushing its number out of the row, and a screen reader reads a Collection's number as "3 Entries" rather than as a bare number.
  
  Create Collection is a button on the Collections label, so the first Collection of a Project is one click away from wherever you are.
  
  A search field stands below the Project, disabled, because elek.io Core cannot search across a Project yet. It says "Search comes later" rather than only looking unavailable, shows no shortcut it does not have, and a screen reader reaches it and hears that it is disabled. Every filter inside a screen, such as Filter Blog posts, works as before.
  
  The navigation keeps every row at its full height at the smallest window elek.io Desktop supports and scrolls instead of squeezing them, and a hairline at its top or bottom edge says that the list continues past it. The screen you are on is marked by the surface it takes, and a screen reader says it is the current page. The rows stand 2 px apart, so the screen you are on and the row under the pointer never read as one.
  
  Nothing about your Projects changes, and nothing needs a migration.
- b3c4832: Say why Save cannot save yet, and ask before changes you have not saved are lost.
  
  Save now says what keeps it from saving, instead of looking available and then doing nothing. An Entry that is still missing a required Value shows the reason on a line below Save, such as "German is missing 1 Value", and Save is marked unavailable while it stands there. Nothing is saved by pressing it, and nothing is saved by pressing Enter in a field either, so no half-finished Entry reaches elek.io Core.
  
  The button stays reachable with the keyboard while it is blocked, and a screen reader reads it out together with the line that says why. A button that is switched off cannot be reached at all, which would have left the reason unread. The two other things that keep Save from saving, a save that is still running and a form nothing was changed in, now mark it the same way and say nothing, because there is nothing to fix in either case.
  
  Leaving a page with changes you have not saved asks before they are lost: "Discard your changes to Spring opening hours?", named by the page you are on, with Keep editing and a red Discard. Until now choosing the next Entry, or anything else in the app, threw away what you had typed with nothing on screen to stop it. The pages that edit something ask: an Entry, a Collection's settings, a Component, the Project's general and version control settings, and your profile.
  
  It asks the same thing in the same dialog when you close the window or quit elek.io Desktop, and the window stays open with your changes until you answer. Without changes it closes at once, as before.
  
  What does not ask:
  
  - Saving. The page you land on after a save is where the save was taking you.
  - Deleting what the page is about, since the page and everything typed into it are gone either way.
  - Reloading, which is how the error screen gets you back into the app.
  
  The Entry page is now titled by the Entry's own name, the one its row, its breadcrumb and every picker already use, rather than by its id.
  
  While a page is saving, its fields stay readable and keep the cursor where it was, and they take no change until the save is through. Typing into one while its save was on its way could leave what you typed on screen with nobody having saved it, Save unavailable and leaving the page asking nothing. The Project's settings no longer turns grey while it saves either.
  
  On macOS, clicking the app's icon while elek.io Desktop is still starting no longer opens a second window. Two windows shared one answer to the question above, so the window you had typed in could close without asking.
  
  Closing elek.io Desktop while it is still starting now just closes it, instead of saying it could not start. Closing the window stops it from loading, which the app read as a start that had failed, and the box saying so had to be clicked away before the app would go.
  
  Nothing about your Projects changes, and nothing needs a migration.
- 5657ba2: Rebuild the window around one inset panel and a two bar header, and answer a part that cannot be read where it sits.
  
  The window is one ground with a panel on it. The header has two bars: the top one holds nothing but your system's own window controls, so it looks the same on Windows, macOS and Linux, and the one below it holds the elek.io Desktop logo, which opens your Projects, then back and forward with the trail of where you are, and Help and your account on the right. On Windows and Linux the controls follow the theme you chose, light or dark. On macOS they stay your system's own, where they always sat.
  
  Help is new, and it holds the documentation, Report an issue and the versions of elek.io Desktop, elek.io Core and the runtime they run on. The versions used to be behind the name in the old title bar, and Report an issue used to be a Feedback button of its own.
  
  A part of a screen that is still reading now shows still rows where its content will be, instead of a pulsing block: nothing moves while a screen loads. A part whose content cannot be read says so in one sentence in its own place, with Try again, and the rest of the window keeps working. Until now a single read that failed replaced the whole screen with the error screen. A failed save still goes there, where you can report it.
  
  The window cannot be made smaller than 1168 by 560 px, which is the smallest size it opens at. A window that opens smaller than that opens at it instead.
  
  Nothing about your Projects changes, and nothing needs a migration.
- 6a0a2c6: Show a select's options as a list, an Asset or an Entry field as what it holds, and a markdown button as pressed while its format is on.
  
  A select field shows its options as radio buttons, so you read them all without opening anything. A field whose Value may stay empty leads the list with None. A list longer than seven options becomes a dropdown with a filter instead, because a list of 86 is not a list to read. What a select saves is unchanged.
  
  An Asset field shows the Asset it holds as a row with its preview, its name, its type and its size, and Replace and Remove beside it. With nothing in it, it says so and offers Choose. An Entry field lists each Entry it holds with its title and its Collection, and Remove, then Choose while it allows another. Until now both showed one button that said "Select Assets" or "Select Entries" and a grid of thumbnails above it, with no way to tell which Asset a field held apart from its picture.
  
  Choose and Replace open a dialog with a filter, which lists the Assets as a grid or the Entries the field allows as rows. Each carries a radio button where the field takes one and a checkbox where it takes several, so you can see what is chosen before you commit to it, and Cancel leaves the field as it was. The line below its title says what the field takes and how many you have chosen, such as "Images only. Up to 2 Assets. 1 chosen.", in words rather than in file types. The field's maximum holds inside the dialog: where the field takes several, the rest are out once you have chosen as many as it takes, until you untick one. The markdown editor's Reference an Asset and Reference an Entry are the same dialogs with one choice.
  
  A field that points at an Asset or an Entry that is no longer there says so in that row, with Remove beside it, instead of reading as if it held nothing. A synchronize can leave such a field behind, when somebody else removed what it points at, and elek.io Core refuses to save it until you take the reference out or point the field at something else. Until now the field looked empty while it still held the reference, and where it takes a single Asset it showed no button at all, so there was no way to save that Entry again.
  
  A markdown toolbar button whose format is on shows as pressed, with a surface and a ring rather than color alone, so you can tell whether the text under the cursor is already bold, italic, code or struck through, and with nothing selected it says what the next thing you type will be. Every toolbar button now works from the keyboard too, where before only the mouse reached them.
  
  A screen reader now hears what an Asset, an Entry or a markdown field needs from the element it lands on. Every Choose, Replace and Remove button says which field it belongs to, such as "Replace Cover" or "Remove Mara Klein from Authors", and the two that fill a required field say that as well. The markdown editor's own text box carries its field's name, that it is required, its description and its error, which it carried nowhere before, so a required markdown field used to be silent about being required and about what it refused.
  
  Nothing about your Projects changes, and nothing needs a migration.
- 71a3deb: Keep the unsaved settings of a Collection or a Component in the Project you left them in.
  
  elek.io Desktop keeps the settings you have not saved while you answer the question a refused change asks, so following its link to an Entry and coming back shows them as you left them.
  
  What is kept belongs to the page you left it on, and that page says which Project it is in. So where two Projects hold the same Collection or the same Component, the second opens on it as that Project holds it, with nothing unsaved, and the changes you left in the first are still waiting there when you come back.
- f236e31: See a changed Collection or Component in the History as its settings, with every field it touched marked.
  
  A change of a Collection or a Component used to stand in the History as two whole forms side by side, Before and After, in about 300 px each, with nothing marking what was different between them. Now it is the settings once, read rather than edited and laid out like the settings screen: the icon, the names, the slugs and the description, then every field as editors see it.
  
  - **A field that was added has its label underlined and says "Added", one that went is struck through and says "Removed"**, and it stands in the place it stood in, so you see where it was rather than that it is gone.
  - **A field that changed says "Changed" after its label**, with a renamed label marked word by word, and at its top right the rule it had struck through beside the rule it has. Where its type changed, the type it was stands struck through before the type it is.
  - **The change opens scrolled to itself**, starting at the top of a whole field, so a change deep in a long list of fields is on screen without scrolling for it.
  - **A changed name or description is marked like a changed Value**, in the language it changed in, and the switch above the settings opens on that language.
  - Beside that switch, one line counts what happened to the fields, such as "1 field added".
  
  **A field you are writing in now keeps its place while elek.io Desktop saves.** An Entry, a Collection's settings and a Component's settings used to grey out while they saved: every field dimmed, and the field you were writing in lost the cursor. Now the fields refuse the edit instead, until the state the save brings back has arrived. A text field keeps its cursor and its look, a rich text box stops taking keystrokes and says so, a switch and a checkbox keep their look and ignore the press, and a slider, a date picker, a choice between types and the buttons that would choose an Asset, add a section, add a field or open a field's settings take no press while the save runs. Nothing you type in that moment can be dropped by what the save brings back.
  
  Closing the window while a save is still running now asks before it goes, since the save may not have landed.
- 774c2a8: Ask before a field change deletes what your Entries hold, and fill in the Values it needs right there.
  
  Changing the fields of a Collection or a Component can delete Values your Entries hold, or leave Entries without a Value they now need. elek.io Core refuses such a change rather than carrying it out, and until now the app only said that nothing was saved, and for a Component listed the Entries it could not reach by their internal ids, with nothing you could do about it but put your changes back.
  
  Saving now opens one dialog that says what the change would do and lets you answer it:
  
  - **Lost when you save** names each Value that would go, by the Entry's own title and the field, with the Value struck through and "Would be lost" read out beside it. Every title is a link to that Entry, so you can look before you decide.
  - **Needs a Value** shows the field as editors see it under its new rules, one per Value the change needs, to fill in without leaving the dialog. A field still without a Value says "Missing, so the changes can't be saved yet", and the button waits for it, as Save does. Where your Project has more than one language, a switch above those fields takes them into another one, because a Value is needed in each.
  - **The red button names the loss**, such as "Remove Published on from 3 Entries", and nothing at all is written until you press it. **Cancel changes nothing**, and a change elek.io Core carries out on its own, such as a renamed label or a looser rule, still saves with no dialog in the way. Without a loss, the button is the usual Save.
  
  Opening an Entry from the dialog keeps the settings you had not saved, so you come back to them as you left them and can press Save again. Leaving the page any other way still asks first.
  
  A Component's field change is answered in the same dialog, for what it would delete and for the Values it needs.
  
  The dialog shows what elek.io Core's refusal names and sends back what elek.io Core takes, so what you see is what will happen. Of an Entry, only the Value that would be deleted ever leaves the part of the app that reads your files, and nothing else it holds does.
- 294f5cb: Take every color, corner, shadow and type role from elek.io's brand package, and show the app in Geist.
  
  The app now draws itself from `@elek-io/branding`, the package elek.io publishes its design from, instead of from a copy of those values it kept. Text is set in Geist and code in Geist Mono, where it used to be Montserrat and Roboto, and every interface icon is a Lucide icon. A Git host's logo stays its own brand's. The installers carry elek.io's app icon, which they did not before, and so does the window the app opens.
  
  Three things are now visible that were not:
  
  - A label on a button reaches 4.5:1 against its fill in light and in dark mode, which WCAG 2.2 AA asks for. So do red text and the text you type in a field. The fill of a primary button goes from cyan-600 to cyan-700 for it, and red text that was the color of a red button is now its own red, darker in light mode and lighter in dark mode.
  - Focus is a 2 px ring at full opacity, 2 px outside whatever you are on. The ring before was 50% opaque and reached 1.86:1 on white.
  - A chosen segment of a segmented control, such as Report a bug next to Share feedback, carries a ring as well as a surface, so the choice does not rest on color alone.
  
  Every interface component was rebuilt from the current shadcn/ui on Base UI, which adds radio buttons, checkboxes, toggles and a spinner.
  
  Nothing about your Projects changes, and nothing needs a migration.
- 5c9bdac: Read the History in one column, with the words that changed struck through and underlined where they stand.
  
  The History used to show a change as the whole form twice, side by side: Before on the left and After on the right, each a disabled copy of the editor, with nothing marking what was different between them. Finding what somebody had changed meant reading both forms and comparing them line by line, and at the width two forms share each of them had about 300 px.
  
  It is one column now. The list of changes stands on the left, and the change you chose beside it shows the Entry, the Asset or the Project once, read rather than edited and laid out like its own editor, with what changed marked in place.
  
  - **A changed field says so**, with the bar on its left and "Changed" right after its label, so you see which fields a change touched before you read any of them.
  - **Inside the field, the words that went are struck through and the words that came are underlined.** The strike and the underline carry it, so nothing is told by a color alone.
  - **A Value that is not text is marked whole**: a toggle, a date or a choice shows the old Value struck through beside the new one underlined. A field that points at Assets or Entries shows the rows its own editor shows, each with its preview or its Collection's icon, so a change there says which file or which Entry took the other's place.
  - **A change opens on the language it happened in** and says how many Values changed there, such as "1 Value changed in German". The switch above the fields takes it into another language, and Open Entry opens the Entry in the language you were reading.
  - **An Entry somebody added shows without marks**, because everything in it is new, and one somebody deleted shows the state it was last in.
  - **The head of a change names what changed** and says below it what it is, who changed it, how long ago that was, and whether it is synced, in place of the "update entry" it used to read. The breadcrumb above it names it too.
  
  The list beside it is the ruled rows every other list of the app has.
  
  - **Each change is listed once**, saying who made it, what they did, the Entry or the Collection it was about, and when. A change that deleted something names it too, as it was last called. The one you have open is marked.
  - **With a Git repository the rows are grouped into Not synced and Synced**, a hollow marker for a change that has not reached the repository yet and a filled one for a change that has. Not synced holds as many changes as the Project card beside it counts as not synced.
  - **Without a Git repository, and while the app cannot reach one**, the changes are listed without the groups. They are on this computer either way, so the History never stops showing them because a repository stopped answering.
  - **A Release is marked in the brand color**, the only color the list uses, and its marker arrives the way the period of the elek.io mark does, unless you asked your system for less motion. Opening it shows its version, its bump and what it published, the way the Releases screen shows a Release.
  
  A changed Collection and a changed Component still show as the two states side by side.
  
  Nothing about your Projects changes, and nothing needs a migration.
- c0d9057: Delete an Entry you no longer want.
  
  An open Entry now has a More menu beside Save, with Delete named after its Collection, such as Delete Blog post. It asks before anything goes, in a dialog that names the Entry, the languages its Values go in and who the delete reaches: everyone on the Project once you sync, or this computer alone where the Project has no Git repository. Cancel changes nothing and reaches elek.io Core with nothing.
  
  Once it is gone you stand in its Collection with no Entry open, the Entry is out of the list and out of the Collection's count, and nothing asks about changes you had typed into it. The keyboard focus stays in the list: it goes to the row that took the deleted one's place, else the row before it, else the way to a new Entry.
  
  An Entry other Entries still point at is not deleted. The dialog names each of those Entries by its own title, as a link that opens it, so you can take the link out there and try again. An Entry one of those links names that the Project no longer holds says so in its own row, and the rows beside it still name theirs.
  
  The Asset, Collection and Component deletes ask and refuse exactly as before. The delete is a change of your Project like any other, so the History lists it and shows the Entry as it last stood, and the website sees it with your next Release.
- 859c306: See in the sidebar what is synced, what is not and what was published, and read in a dialog what stopped a sync.
  
  The Project at the top of the sidebar is a card now, and it says what state the Project is in. How many changes are not synced yet, counted by elek.io Core, and how many are waiting in the Git repository, each on a line of its own. Which Release the Project last published, with the day it went out. And "Everything synced" when there is nothing either way, so you no longer have to read two zeros to find that out.
  
  Sync takes the card's full width and says "Syncing" while it runs. Below it, "Checked 2 min. ago" says when the Git repository was last asked, and Check now asks again at once. Desktop keeps asking on its own every three minutes, as it did before.
  
  A Project without a Git repository says "This computer only" and links to the Settings page that sets one up, instead of showing a Sync that cannot do anything.
  
  **A Git repository Desktop cannot reach no longer empties the window.** Opening such a Project used to leave the counts blank and then replace everything with the error screen. The card says "Can't reach the Git repository" straight away and keeps Sync as the way to try again. A repository that answered and refused you says so in its own words, "The Git repository refused access", rather than claiming it could not be reached.
  
  **A sync that fails now tells you what stopped it.** Press Sync and, while you are still waiting on it, a dialog says in one sentence what went wrong and what to do next:
  
  - An Entry or an Asset that something still points at was deleted here or on another computer. The dialog lists each Entry as a link with the field inside it, so you can open it, choose something else and sync again.
  - Whichever one of these it was, named on its own: the Git repository holds something other than this Project, it will not take the Assets, or the same text was changed in two places.
  - The Git repository refused access.
  - The Git repository could not be reached.
  
  Either way the dialog says that nothing was synced and your changes stay on this computer, which is true: elek.io Core pushes nothing until every step before it went through. If you had already moved on to something else, a toast with Retry answers instead, so no dialog takes the keyboard away from what you were typing. And the card keeps one "Sync failed" line with Show why until a sync goes through, so the dialog is always one click away.
  
  Any other failure of a sync still leads to the error screen, where it can be reported.
  
  Nothing about your Projects changes, and nothing needs a migration.
- 321c652: Fill in the Value each section needs when you change a Component's fields.
  
  Changing the type or the rules of a Component's field reaches every section built from it, in every Entry. elek.io Core refuses such a change until each of those sections holds a Value that follows the new field, and a section's Value could be written nowhere: the Entry's editor draws the fields the stored Component holds, and the refused change is the one that would ask for the new Value, so there was no control to fill it in. The way through was to change the field back until the sections were allowed as they were, or to open each Entry and remove the section, which deleted what it held.
  
  The dialog now takes those Values like any other. Each section gets the field as editors see it under its new rules, to fill in without leaving the dialog, and one press carries the change into every section at once. The Value lands in the section whose row you wrote it in, and everything else that section and its Entry hold stays as it was.
  
  Each row says which section it is about, so two sections of one Entry never read alike:
  
  - The field and the Entry, with the Entry's title as a link to it, as the rows of a Collection's change already read.
  - Below it the way to the section, from the section outward: "Teaser, section 1 of 3 in Page sections of Blog posts". A section inside another one names every step of the way, such as "Teaser, section 1 of 1 in Cards of Grid, section 2 of 3 in Page sections of Blog posts", because a section's number alone is counted inside the field that holds it and would read the same for both.
  - A screen reader reads the whole of it as the row's name, in the words the section's own head uses inside the Entry, so following the link leads to what the row just said.
  - A row of what the save would delete says the way to its section the same way, on the line below it. Those rows used to say the section's number alone, so a Value lost from a section inside another one read exactly like one lost at the top level.
  
  Where your Project has more than one language, the switch above the rows takes them into another one, because elek.io Core takes the change only once every language holds each Value. The button waits while one is missing and says which language misses how many, as it does for a Collection. Cancel still changes nothing, and a change elek.io Core carries out on its own, such as a looser rule or a new label, still saves with no dialog in the way.
  
  Where a section a Value was written for is gone by the time you press Save, because somebody removed it in another window or on another computer, the app says that an Entry has changed in the meantime and that nothing was saved. Closing that takes the rows of the Entry that moved on with it, so pressing Save again starts from what the change needs now.
  
  Nothing about your Projects changes, and nothing needs a migration.
- 1812354: Say what a field needs when it refuses a Value, instead of what the validator wrote.
  
  A Value a field would not take is explained below that field in words you use. Until now you were shown the validator's own text, such as "Too small: expected array to have >=1 items" under a field you left empty, or "Invalid input: expected string, received null" under one that needs filling in. Both named a type, a comparison and an internal measure, and neither said what to do.
  
  Every field of an Entry says it now, and the same case reads the same everywhere:
  
  - A Value that is missing says "Fill in this field.", whether the field holds text, a number, a date, rich text, or Assets and Entries to choose.
  - A length says "Use at least 3 characters." or "Use up to 200 characters.", and a field that takes several Assets, Entries or sections says how many it needs at least.
  - A number says "Use 2 or more." and "Use 8 or less.".
  - A format says what it takes, with an example: an email address, a web address, an IPv4 address and a phone number with its country code. A date and a time ask you to choose one.
  - A slug says which form it needs, naming the slug to use, and text nothing can be made of says to use letters or numbers.
  - A rich text field says how many blocks it needs at least or takes at most, and an Entry it links to that its Collections do not cover says to point it somewhere else.
  
  Every one of these sentences comes from the message catalog, so each language gets its own, with its own plural forms. A refusal elek.io Desktop has no words for says one sentence of its own rather than passing the validator's text on.
  
  A field also says it where only a part of its Value was refused, such as the blocks of a rich text field or one of the Entries a field links to. Pressing Save used to do nothing at all in those cases, with nothing on the screen to say why.
  
  A Collection's and a Component's settings still show the validator's words where elek.io Core refuses a field you are defining. The rebuild of those screens carries them over.
  
  Nothing about your Projects changes, and nothing needs a migration.
- 617e338: See every Release of a Project beside the one you chose, with who published it and what it changed.
  
  **Releases is a list beside the chosen Release.** Each Release stands in a ruled row of its own, newest first, with its version, the day it went out, who published it and its bump as a badge saying Major, Minor or Patch, so none of them is read by its color alone. The Release the Project is at carries the one highlighted marker and every other row the gray one. Until now the page listed a version and a date in a card and said nothing about who published it or what it held.
  
  **The chosen Release says what it published.** Its own pane names it, says that it was the whole Project and who released it when, then the version it moved from and to with its bump, one sentence on what made it that bump, and the Entries and Assets it added, changed and deleted, each kind on a row with its count. Open in History takes you to the Release among the changes it published. All of it comes from elek.io Core, which reports a Release that went out in the same shape as one that is about to, so the Release dialog and this pane say it the same way.
  
  **Create Release stands at the head of the list**, and in the empty state while the Project has published nothing, so one button leads to a Release wherever you are on the screen.
  
  **The Release dialog lists what would go out.** It says "Desktop sets the version from what changed" and then what makes this Release the bump it is, and below that the Entries and Assets it would add, change and delete, one row per kind with its count. It used to list every change as a sentence of its own, which said nothing about how much of it there was. A Release that changes nothing a site reads still says so, a Project with nothing to release says that instead of a version, and a refusal still says in one sentence what stopped it and what to do next.
  
  Nothing about your Projects changes, and nothing needs a migration.
- 06abb77: Open Components as a list beside the one you chose, with its settings laid out like a Collection's.
  
  Components used to be a page of rows, and opening one took you off it to a form of its own. It is now one screen, like Collections and Releases: a list on the left with every Component of the Project, and the one you chose open beside it. Each row says how many Entries use that Component and how many fields it has, so you can tell at a glance which of them a change would reach and which nothing is built from yet. The row you have open is marked, and choosing another one is a single click.
  
  The settings beside it are laid out like a Collection's: the Component's name, its slug and its description, then the fields it defines as editors will see them, with the settings of the field you chose in the pane on the right.
  
  - **The list is in alphabetical order**, by the name you gave each Component, so you find one where you expect it rather than wherever it happens to sit.
  - **One Save** for the whole screen, the Component's own fields and the fields it defines alike. While a language is still missing a name, a label or a description, Save says which language misses how many and stays where it is, so you can reach it and read the reason rather than hunting for a button that went away.
  - **It asks before changes are lost.** Choosing the next Component in the list, leaving the screen or closing the window with something unsaved asks "Discard your changes to Settings of the Teaser Component?" first. Keep editing changes nothing.
  - **Saving keeps you where you are**, with the Component still chosen, instead of dropping you back on the list.
  - **Delete Component moved into the More menu** beside Save, where an Entry's and a Collection's already are, and it asks before it deletes. The "Danger Zone" at the end of the page is gone. A Component a Collection or another Component still uses says why it cannot go.
  - **Create Component opens that same screen, empty**, beside the list, rather than a page of its own.
  - **The Slug field says that it has to be unique** among its rules, where every other field states its rules, instead of saying it in the sentence below the input.
  
  Nothing about your Projects changes, and nothing needs a migration.
- 165c003: Give each Collection an icon of its own, so editors find one at a glance.
  
  Every Collection in the sidebar used to be drawn by the same mark, and nothing let you change it. A Collection's settings and Create Collection now open with an Icon field, with 63 icons to pick from in groups, from Pages and posts to Marks and signs.
  
  - **You find an icon by what it shows**, not by the name the icon set gives it: each one carries the everyday word for what it draws, such as Car, Location or Graduation cap. The filter in the picker matches a group's name too, so "vehicle" reaches the Car.
  - **The icon stands wherever the Collection appears**: beside its name in the sidebar, in the rows of an Entry field that points at that Collection, and in the dialog that asks for the Values a change to the Collection's fields needs before it can be saved. An icon you save shows at once, with nothing reloaded.
  - **A new Collection starts with the Layers mark**, the one every Collection was drawn by before.
  - **A Collection made in elek.io Desktop before this release is drawn by the House mark**, not by Layers, and its Icon field reads `home`. That is the name every Collection was written with while they were all drawn the same, and it stays until you pick an icon for that Collection.
  - **The icon stays decoration.** A screen reader reads a Collection's name and how many Entries it holds, as before, and never the drawing beside them. In the picker each choice is read out as its own word, and the one that is chosen is marked with a check rather than by its highlight alone.
  
  A Collection that was given another Lucide name through elek.io Core keeps it. The picker shows that name as it is stored and saves it again untouched, and the Collection is drawn by the Layers mark where elek.io Desktop has no drawing of its own for it.
  
  Nothing in your Projects is rewritten, and nothing needs a migration.
- 54a4ff8: Read what stopped a screen without reading the password in a Git address or your own folder names.
  
  **The screen an error replaces your work with is rebuilt.** It says that an unexpected error stopped this screen, that nothing about it was sent to us, and offers Report an issue as its one button, with Reload and Back to Projects beside it. The address the app has no screen for takes the same screen, which now names the address it tried.
  
  **The error itself stands behind Details, closed until you open it.** It carries what elek.io Core raised: the kind of error, its message and the stack it came from. Copy details, in the text's own top right corner, puts exactly that text on the clipboard and says "Details copied". The text opens below Details without moving the screen, and scrolls in a block you can reach with the keyboard.
  
  **What you read there, and what you copy, is masked where elek.io Core runs.** It runs the same rules it masks its own log files with, so the credentials in an address such as `https://you:your-token@github.com/org/repo.git` become `[redacted]`, an email address becomes `[email]`, and your home folder becomes `~`. The address still says which host and which repository it was about, so a report still says what went wrong. Where that masking cannot run, Details says it has no details rather than showing the text, and offers nothing to copy.
  
  **The box that comes up when elek.io Desktop cannot start at all says what happened in your words.** It used to paste in the message elek.io Core raised, which can carry the address of a Git repository with its password and the name of your home folder, with nowhere to hide either. It now says that something went wrong while starting and what to try, and the error itself goes to the log files on this computer, where elek.io Core got far enough to write one.
  
  Nothing about your Projects changes, and nothing needs a migration.
- 80ae473: Work in German, from the first start on.
  
  Desktop now speaks German as well as English. Choosing Deutsch under Language in the user menu turns every screen, dialog, toast and field rule German at once, and the app opens in German again next time. The language you choose stays yours whatever the computer is set to.
  
  **A computer set to German opens Desktop in German.** Welcome and the first start are already German before there is anybody to have a preference, and the profile they create reads the app in German, so a new editor at a German client never has to find the setting first. On a computer set to a language Desktop has no words for yet, it opens in English, as it did.
  
  **The German is written for German readers**, with the domain words elek.io uses: a Sammlung, an Eintrag, a Wert and a Komponente, dates in the German format, and the informal "du". Sync reads "Synchronisieren" on the button, and a Project's state says "3 Änderungen nicht synchron" where there is room for less.
  
  Some things changed for everybody, whichever language they read:
  
  - The light and dark setting in the user menu is now **Appearance** rather than Theme, and holds the same System, Light and Dark.
  - **The filter above the list of Entries matches the title each row shows.** On a Project whose default language is not your own, typing what you can see found nothing before.
  - A count beside a row of the sidebar is written in the format of the language on screen, so it reads 1,234 in English and 1.234 in German, which is what a screen reader already said.
  - The Release dialog says that a deleted Entry, Collection, Component or Asset was deleted, where it said removed, and a Release's own page and the History say the same. Removed is left for what is taken out of something that keeps it, such as a language a Project no longer supports.
- 5bce1c5: Read every word the app shows from one catalog, and say in each message what happened rather than which call ran.
  
  Every word elek.io Desktop shows now comes from one message catalog per language, in the window and in the native box the app shows when it cannot start. What stays as it is reads the same in every language: elek.io's own names and a third party's, a version number, a keyboard shortcut and a file size's unit. So the app can be shown in another language by translating one file, which is what the German in this release is, and a language it carries no translation for reads English rather than a code nobody can make sense of. The box shown when the app cannot start follows your system's language, since nothing about you is known at that point, and the window follows the language on your profile. The page now says which language its words are in, so a screen reader pronounces them correctly.
  
  Every message after a change says what happened to what, in your words:
  
  - "Project Autohaus Ebersfelde saved", "Collection Blog posts deleted", "Changes synced", "Release 1.4.0 created", "Report sent". Until now each of these read as the name of the call that ran and the kind of object it ran on, such as "update project" or "create report", which said nothing to anybody who had not written the app.
  - A Collection or a Component you created, saved or deleted is named in its message, as "Collection Blog posts saved", by the same words the app names it by everywhere else, so one of fifteen Collections can be told from the other fourteen. A deleted Project, Collection, Component or Asset is named as well, which is where it counts most: it is gone, so you cannot open it to see which one went. An Entry's message says "Entry saved" instead, because what titles an Entry is one of its own fields rather than a name of its own.
  - A message after something failed says what did not happen, such as "Could not save the Collection" or "Sync failed". It never shows an error type, an id, the name of a call or what Git wrote.
  - A count is now one message with plural rules of its own, such as "1 Collection" and "3 Collections". A language that has more forms than English's two gets its own wording for each of them.
  
  Nothing about your Projects changes, and nothing needs a migration.
- b50ca0a: Add several files as Assets at once, each with a name you keep and a slug you choose.
  
  Add Asset opens the system's file dialog, which now takes several files, and then asks for each one before any of them is stored. Every picked file gets a row of its own, headed by its file's name, with Name, Slug and Description. Name starts as the file's name without its extension, and Slug follows Name until you write your own. The button says what it will do, such as Add 3 Assets, and one message says how many were added.
  
  An Asset keeps the name you typed, with its capitals, its spaces and its accents, and carries a slug beside it. The slug is what names the Asset's file where a site serves it, so it stands below Name in its pane as well, in the mono font and marked unique, and you change it there whenever the address of that file should move. The History reads the name and the slug as that pane holds them, so a change that moved an address says so, and a file you replaced no longer reads as a changed name.
  
  A slug another Asset already holds is refused below that file's own Slug, in one sentence, and the files added before it stay added. The refused row keeps everything you typed into it, so another slug is all it takes to add it too. A file that could not be added for another reason, such as one that left the disk after you picked it, says why on its own row as well, and one line above the button says how many files were not added.
  
  A sync can stop because two Assets ended up under one slug, which is new with the Core release behind this one, and it then names both, each by its file's name with the slug they share beside it, and opens its own pane in one step.
  
  **A Project an older elek.io Desktop made takes one step by hand before this release reads its Assets.** Add a `"slug"` to each `assets/<id>.json` beside its `"name"`, copying the name into it, since the older release had already stored the name as a slug, then commit. It is not migrated for you. Two Assets left under one name need two different slugs, because a slug is unique within a Project, and a name longer than 128 characters or one that reads as a reserved word needs a slug of its own choosing. Until the key is there, that Asset is a file elek.io Desktop cannot read: it is left out of the Assets grid, which says how many Assets of the Project it could not read, and a sync of the Project says so.
- f73713b: See what a Project holds on its Dashboard, keep its settings on two pages, and find your Profile and the app's language where they belong.
  
  **The Dashboard** is the Project's first page and says what it holds: how many Entries there are and in how many Collections, how many Assets and how many of those are images, the languages with the default named, and the Release it is at. Below that the five latest changes stand in the History's own rows, each saying who did what, which Entry, Collection or Asset it was about, and when, with Full History beside them. Until now the page printed the Project's stored file as raw text, which said nothing an editor could use.
  
  **A Project's settings** are a list of pages beside the chosen one, which is where more of them will go. General holds the name, the description and the languages, and ends with Remove from this computer. Sync holds the address of the Git repository and says that Desktop checks it for incoming changes every three minutes. The list says where the Project syncs, by the name of its Git host or "This computer only", so you can tell without opening the page.
  
  **A password or token in a Git address stays hidden.** An address such as `https://you:your-token@github.com/...` used to stand on the Sync page in full, readable by anyone looking at the screen and copied along with the address. The password is now bullets, and so is a token that stands alone before the at sign, which is how GitHub and GitLab are handed one over HTTPS. Saving puts the stored one back, so changing the rest of the address keeps the Project pointing at a repository it can reach, and typing a new one over the bullets saves that instead. An ssh login name, such as the `git` of `git@github.com:you/site.git`, is no secret and stays readable.
  
  **Removing a Project asks once and says what it loses.** The confirm names the Project, says that its folder here goes while its Git repository and the copies on other computers stay, and counts the changes that are not synced yet. A Project without a Git repository is deleted rather than removed, and the confirm says it cannot be brought back. Where Desktop cannot reach the Git repository to count, it says changes that are not synced may be lost, rather than saying there are none. Until now a removal was refused first and then offered again in a second dialog that spoke of remotes and unpushed commits.
  
  **The Profile** is one form of 360 px: your name and your email address, the same note about them the first start shows, and the Local API's port with the address other apps on this computer read your Projects at. Save says which of its fields is still empty rather than letting you press it and find out, and saving keeps you on the page, as every other settings page does.
  
  **The user menu** holds Profile, Local API, Appearance and Language. The app's language moved here from the Profile and offers the languages Desktop has words for, each named in its own language, in place of the 24 language codes Core knows and Desktop cannot speak. The Local API's switch is the one place it is turned on and off, and it now remembers your choice, so the API comes back the next time you open Desktop.
  
  Nothing about your Projects changes, and nothing needs a migration.

### Patch Changes

- cf3e29b: Keep the keyboard focus in a list when you take one row out of it.
  
  Removing a row used to drop the focus on the page, because the button you had just pressed went with the row. Working from the keyboard, you then had to tab in from the top of the screen again for every row you wanted gone. The focus now stays in the list you are working in: it goes to the row that takes the removed one's place, else to the row before it, else to the control that adds one, else to the list itself. Where it lands says what it is and carries the focus ring, in light and in dark mode.
  
  Every list whose rows carry their own Remove does it, so all of them behave alike:
  
  - A field of a Collection or a Component, removed from its own pane.
  - A field's settings: a select's options, the Collections, Components, blocks, marks, source fields and file types a field allows.
  - The Assets and Entries a reference field holds.
  - The sections of a page, which already did, and the languages of a Project.
  
  A list, and the row of a select's option, now name themselves to a screen reader as a group, which is what the focus lands on where nothing else can take it. Nothing else about those lists changes, and nothing about your Projects needs a migration.
- 3d2e35a: Open a rich text field as one text box rather than two.
  
  Opening an Entry with a rich text field showed that field twice for a moment: one box above the other, the upper one not yet taking edits. It happened as the field's stored Value arrived, because the editor was built again the moment the form started taking edits, and the box it replaced stayed on the screen until it had finished closing down. A screen reader landing in between found two text boxes with the same name.
  
  The editor is now built once and reads what changes while you work through the field itself, so there is one box from the moment the Entry opens.
- 66112e2: Draw every control, menu, dialog, field and header the size and the color the design asks for.
  
  The redesigned screens were measured against the design they were built from, and everything that had drifted from it is corrected. The parts every screen shares are what changed, so the whole app reads the same way:
  
  - Every button, input, select and search field is a step shorter, and none of them carries a shadow any more. A control is as tall as the design draws it, and the app no longer looks heavier than it is.
  - A selection is never cyan. A ticked checkbox, a chosen option and a switch that is on are drawn in the text color, and cyan is kept for the one button a screen is about, the focus ring and a link. A switch that is off is an outlined track with a small gray knob instead of a filled gray bar, so it reads as off rather than as a color.
  - A field that was refused shows its border in the error color and nothing else, where it used to add a red halo around it.
  - Menus and dialogs take the same 8 px corners, hairline border and shadow. A menu opens a little further below its button, and a dialog no longer carries a cross in its corner: every dialog says what its buttons do, and Cancel or Close is one of them.
  - A dialog's title, the line below it, and every field's description and error are set in the sizes the design gives them, so a dialog no longer shouts and a field's description no longer competes with its label.
  - The header shows only steps that open something. "Collections", "Update" and "User", which opened nothing, are gone, and the Entry you are editing is the last step. That step is the page you are on rather than a link, and a title too long for the header is cut with an ellipsis instead of pushing the trail onto a second line over the screen. Its whole name stays there for a screen reader and appears when you point at it.
  - Back and forward are two separate buttons again, and the user button shows your name beside a round avatar instead of your name and your email address in two lines.
  - Help lists the versions of Desktop, Core, Electron, Chromium and Node in tighter rows, each version in the monospace typeface and without a "v" in front of it.
  - The Project's navigation stands its rows directly on each other, its Collections label is lighter and closer to the first Collection, and the open row keeps the hairline that sets it apart from the ground in light mode.
  - A chosen Asset or Entry fills the width of its field instead of shrinking to its content, each with a preview or an icon of the same size, and so does the markdown editor. An Entry says which Collection it comes from by that Collection's own name, so "Team" rather than "Team member".
  - The Entry picker lists the Entries a field allows as ruled rows across the dialog, and the Asset picker is as wide as its four columns of previews need, where it used to squeeze four cards into a narrow dialog and cut every name. The filter stands above the list in both of them rather than scrolling away with it, and what you chose is marked by its own checkbox or radio button.
  - A slug is set in the monospace typeface, like every other value that is code.
  - A pane that cannot be read says so in gray with a smaller Try again, so the sentence reads as a state rather than as content.
  
  Nothing about your Projects changes, and nothing needs a migration.
- 5452d05: Show every keystroke of a long Entry at once, and every toggle in the state it was saved in.
  
  Writing in a long Entry is as quick as writing in a short one. A page like a site's home page, with hundreds of fields across its sections, shows each letter as it is typed, in the Title and in a section's field alike. A keystroke redraws the field being typed in, and the rest of the screen only where something on it changes. What is missing follows the keystroke that changes it: the mark on the field, the line under Save that names the language and how many Values it misses, and the marks on the language switch above the fields.
  
  A toggle opens in the state it was saved in, and announces that state to a screen reader. That holds in every language and however the Entry was opened: from the list of Entries, by its address, after a reload, and inside a section. One click turns a toggle to its other state, and Save stores the state the toggle shows, in the language on screen. The switches of a Collection's settings open as saved as well, so a toggle field whose Default value is on reads on there.
- 195a940: Name an Asset once, and say at the address of something you deleted that it is gone.
  
  These things an editor meets are fixed:
  
  - An Asset you named after its own file, such as `logo.png`, reads `logo.png` wherever elek.io Desktop names it: in the Assets grid, in the History, on the Dashboard and in its toasts. One name, however you reached it.
  - A delete no longer adds a row to a list of Entries, Assets, Collections, Components or Projects and never raises its count. It could do that after a sync elek.io Core refused.
  - Back to something you deleted now says that it no longer exists and offers the way back to the list it stood in, such as "This Entry no longer exists." with Back to Blog posts. It used to show the deleted Entry, Asset, Collection or Component as if it were still there. A Project is worded as no longer on this computer, since one with a Git repository is still in that repository, and it offers Back to Projects.
- c39fe66: Keep a Value you are writing when elek.io Desktop reads the same thing again.
  
  Until now, every form filled itself by replacing what it held the moment its data arrived. If that happened while you were writing, which a synchronization does for every Project screen at once, what you had typed and not saved was gone without a word. A form now keeps every field you have changed and takes the new state only for the fields you have not, so a change that arrives beside you never costs you a sentence.
  
  A form you open also appears at once with its fields disabled until its content is there, instead of appearing empty and filling in a moment later. Save stays unavailable for as long as that lasts, so a form cannot be saved before it knows what it holds.
  
  Three smaller things a field got wrong are fixed with it:
  
  - Clearing a date field from its calendar left a Value elek.io Desktop then refused to save, with a message about the field rather than about what you had done.
  - West of UTC, a date field's calendar highlighted the day before the one your Entry holds.
  - The button that removes one Asset or one Entry from a field now says which one it removes, so a screen reader names it, and it is visible while it has the keyboard focus rather than only under the mouse.
  
  Nothing else about a form changes, and nothing about your Projects needs a migration.
- abe8d8b: Keep every screen inside the smallest window, in German too.
  
  The smallest window elek.io Desktop opens at, 1168 by 560 px, was measured again now that every screen is drawn the new way. Every screen and every dialog was walked at that size in English and in German, in light and in dark mode, and the window was stepped down from there in 8 px. 1168 px wide is where it stops: at 1160 px an Entry's editor no longer fits between the list of its Collection and its History. Nothing stops holding as the window gets lower, down to 384 px, which is as low as the lowest a laptop screen leaves, because each pane scrolls once the window is lower than what it holds.
  
  Two things did not hold at that size, and now do:
  
  - A Collection's settings with a field's settings open pushed that pane past the right edge of the window in German, so the field's type, its slug and the rules beside each of its labels were cut off. Those settings now give way the way a Component's already did.
  - The Dashboard's list of changes stood 24 px outside the section it is drawn in to reach the pane's edges, the box a chosen radio button's dot is centered in stood 2 px outside that button, and the addon the button inside a slug's input stands in stood 4 px outside its input. None of those boxes draws anything, so none of it showed, and the dot and the button themselves never moved.
  
  The lines below a Project's name in the sidebar, which say where it lives and what its last Release was, start 5 px further in, because the column their marker and their icon share is now as wide as the icon.
  
  Nothing about your Projects changes, and nothing needs a migration.
- e1ede6f: Say why a save, a sync or a Release was refused because the Project is on another version of its content.
  
  A Project can be set to a version of its content that elek.io Desktop does not write to, by something outside the app. Every save, every sync and every Release is refused while it is, and nothing is written, synced or published.
  
  - **A save says so beside its Save.** One line above the button you pressed says that nothing was saved and to ask whoever set up the Project, and everything you typed stays in the form, so the same Save works once the Project is back.
  - **Every save says it the same way**: an Entry, a Collection's and a Component's settings, an Asset, and a Project's settings.
  - **A sync says it in the sync dialog**, beside the line that says your changes stay on this computer.
  - **The Release dialog says it on both halves**: when it reads what a Release would publish, and when the Release itself is refused. It used to say that changes were saved on another computer and to synchronize first, which was not true and did not help.
  
  A Project on the version it is edited on saves, syncs and releases as before.
- 3f1039e: Open an Entry whose rich text holds bold or italic text, instead of an empty field.
  
  A rich text field that held bold or italic text came back empty, with "The content could not be read from the editor" under it in red, whether you had written the text in the editor or it was already in your Project's files. Everything else in that field was gone from the screen with it, and saving the Entry then stored the empty field in place of the text.
  
  The cause was a Milkdown plugin that reads which character an author typed around bold text, `*` or `_`. It reads that out of the markdown text the content was parsed from, and your content is never parsed from text: elek.io Core stores rich text as a tree of its own, so there was nothing for it to read. It is gone now. Nothing is lost with it, because Core stores no such character either, so no marker was ever stored.
  
  Every format the editor's toolbar writes now opens the way it was saved: bold, italic, inline code, strike-through, a link, a heading, a quote, a bullet and a numbered list, a code block, a table, a dividing line, and a referenced Asset or Entry. A field that combines several of them opens with all of them, and saving an Entry you only reopened stores exactly what it held. That also holds for rich text another tool or a hand edit wrote, which the editor sometimes has to draw a little differently from how it is stored: a table of nothing but a header row is drawn with an empty row below it, and until you change something in that field, what is stored stays the table you opened.
  
  **A Value elek.io Desktop cannot read is kept rather than replaced.** Rich text written by a later version of elek.io, by another tool or by hand can hold something this editor has no way to show. The field then says "Desktop can't show this text. It stays saved as it is, and this Entry can't be saved until it is fixed.", takes no edit, and keeps what is stored: clicking in it, typing, leaving it or saving the Entry no longer replaces the text with an empty field. Saving says in the field's own words that it cannot take what is in it, and what failed is recorded in the log file rather than shown on the screen, where it used to appear as the message of whatever had failed inside. Your text stays out of that record: it holds the kind of failure and where it happened, never the content of the field.
  
  Nothing about your Projects changes, and nothing needs a migration.
- c95998d: Keep a slug you typed, and fill an empty one only while you type in the field it follows.
  
  A slug field can be written from other fields of an Entry, such as a Handle made from its Title. It used to fill an empty slug from them whenever it was drawn, which turned Save on with nothing typed, and a save then stored a slug nobody wrote.
  
  Now it follows the fields it is written from while you are typing in one of them, and nothing else fills it. An empty slug stays empty until you type in one of those fields or in the slug itself, a stored slug stays as it was typed, and Generate still writes it from its sources on demand. So a permalink keeps the form you gave it, and switching an Entry to another language leaves every stored Value as it is, with Save off until something is typed.

## 0.5.0

### Minor Changes

- 8538ad7: Allow another Component on a field that already holds sections.
  
  A page can gain a new kind of section without losing the sections it has. Open a Collection's or a Component's settings and press Edit on a dynamic field, and the Components it does not allow yet are offered one by one. The ones it allows already are named as allowed rather than offered again: taking one away would delete every section built from it, which elek.io Desktop cannot ask you about yet. A field where you chose no Component allows every Component of the Project, the ones added later included, so it says there is nothing to add. A field where you chose every Component the Project has says the same, and a Component you add later has to be allowed on it before an Entry can build a section from it.
  
  Nothing about the field itself changes, so every Entry keeps the sections it holds, with their content in every language, and the save lands in the Project's History as one change. Afterwards an Entry offers the Component that was just allowed when you add a section.
  
  On a Component, what the save reaches is said before you press it, as it is for every other change to a Component: which Collections use it, and how many of their Entries hold a section built from it.
  
  Nothing else about a field can be changed after it was added, and both screens say so where you add one.
- 416f4e0: Move to Electron 45, which needs macOS 13 (Ventura) or newer.
  
  Nearly every library the app ships and builds with moves to its newest release. The few that do not are each waiting on a fix upstream, on a screen that has to be rewritten first, or on the Node version the app runs on. Electron goes from 43 to 45, so the Chromium the interface is drawn with goes from 150 to 156 and brings its security fixes with it.
  
  On macOS this release needs macOS 13 (Ventura) or newer. Electron 44 raised that floor, and this release crosses it, so the app no longer starts on macOS 12 (Monterey). Stay on 0.4.0 there. The 32 bit Windows and ARMv7 Linux builds Electron also stopped publishing were never part of elek.io Desktop, so no Windows or Linux machine that ran 0.4.0 loses the app.
  
  The Git that versions your Projects moves from 2.53.0 to 2.56.0.
  
  Three icons are drawn a little differently, because the icon set redrew them. Each is still the same symbol in the same place: the delete icon now has two lines inside the bin, the check mark in a success message is redrawn, and so is the calendar on a date field's button. Every window, dialog, form and list is drawn by the same components as before, and every one of them behaves the same way.
- 2209b76: Move to elek.io Core 0.26.0, which refuses a change that would delete content and renames a Project's branches.
  
  A change in a Collection's settings that would delete Values is refused, and nothing is saved. Taking a Field out of a Collection deletes what every Entry holds in it, so that save is now blocked, the dialog says so, and the Project is left exactly as it was. Desktop can't accept such a loss yet, so until it can, a Field that holds something in any Entry stays. A Field no Entry has written in, and a Field of a Collection without Entries, still come out as before.
  
  Editing now happens on a branch named `draft`, and a Release promotes it to `main`. The branches `work` and `production` are gone, and nothing renames them for you. A Project made with an earlier version of elek.io Desktop still opens and still saves what you write, but it can't synchronize, and a copy of it can't be cloned, until its branches are renamed.
  
  That rename is the one step run by hand, and whoever set up the Project runs it. In every copy of such a Project, open a terminal in its folder, `elek.io/projects/<Project id>` in your home folder, and run:
  
  ```sh
  git branch -m work draft
  git branch -m production main
  ```
  
  If the Project synchronizes with a Git repository, rename the branches there too, from one copy only. Send the two new names first:
  
  ```sh
  git push --no-verify origin draft main
  ```
  
  The repository now has a `main`. Make it the default branch at your Git host, since most hosts refuse to delete the default branch. Then drop the old names and follow the new ones:
  
  ```sh
  git push --no-verify origin --delete work production
  git branch -u origin/draft draft
  git branch -u origin/main main
  ```
  
  Both pushes pass `--no-verify`, which turns off every check Git runs before a push, not one in particular. In a Project elek.io Desktop set up, that is the check looking for Git LFS on your computer, and elek.io Desktop carries its own copy rather than installing one. If you added checks of your own to that repository, those are skipped too. Then synchronize the Project in elek.io Desktop, which uploads anything the pushes left behind.
  
  Every other copy then runs `git fetch --prune` and the two `git branch -u` lines.
  
  What else changes when you synchronize:
  
  - The first synchronization with an empty Git repository uploads the Project with every Release made so far. A repository that holds anything else, such as a README your Git host created, is refused, so create it empty.
  - Cloning checks out `draft`. A repository without it holds no Project, or one made with an older version of elek.io Desktop, and the Clone dialog says so and keeps the address you typed.
  - When a synchronization stops, the dialog names only what can have stopped it: an Entry pointing at something that no longer exists, a repository holding something besides this Project, a repository that can't store Assets, or the same text changed in two places. A repository that can't be reached is reported on the error screen instead.
  - Your name and email still sign every change, and they are no longer written into each Project's Git repository, so a change you make after editing your profile is signed with the new name right away.
  - A Git repository that asks for a password stops the synchronization with an error instead of opening a password prompt. Use an SSH key or a credential helper set up on this computer.
  - The Git that ships with elek.io Desktop asks for the TLS library Fedora, RHEL, openSUSE and NixOS carry, so synchronizing over HTTPS no longer fails on those systems for a `libcurl-gnutls.so.4` none of them ships.
  
  Two more changes reach you from this Core. A slug derived from a label no longer breaks at an apostrophe before punctuation, so "Ada's, blog" gives `adas-blog` where it gave `ada-s-blog`, and a slug already stored keeps its value. And a Field's character limits count in Unicode code points: a smiling face counts as one where it counted as two, and a flag counts as two where it counted as four. A limit of 2 therefore takes two smiling faces, or one flag.
- 10237e9: Cut a Release of a Project, so a website can build from what you published.
  
  Every Project now has a Releases page, reached from its sidebar. It lists what was published and when, and a Project with nothing published yet says so. Release opens a dialog that shows what a Release would publish before you confirm it: the version it moves up from, the version it moves to, whether that is a major, a minor or a patch Release, why in one sentence, and each change in words. elek.io sets the version from what changed, so there is nothing to choose. A Release cannot be undone, and the dialog says so before you press Create Release. Afterwards the Project carries its new version and its History shows the Release.
  
  If the Project synchronizes with a Git repository, the Release is published there too: the dialog reads the repository before it shows you anything, so the version and the changes are the ones that will go out, and Create Release sends everything in one go.
  
  When a Release cannot be made, nothing is released and the Project is left exactly as it was:
  
  - Changes were saved or a Release was made on another computer, so you synchronize first and release again. The dialog reads the Git repository as it opens, so Synchronize is ready the moment the dialog asks you to use it.
  - The Git repository refused access or could not be reached, so you check your connection or ask whoever set up the Project, and press Create Release again.
  - Nothing has changed since the last Release, so the dialog says that and offers nothing to press.
  
  Preview Releases are not in elek.io Desktop yet. One made elsewhere shows in the list, marked Preview, so it is never read as the version a website builds from.
- 2b4c380: Write a page's sections with Components, and open an Entry that holds them.
  
  A Project now has Components, reached from its sidebar. A Component is a group of fields an Entry can hold more than once, in any order, which is what the sections of a page are. You create one, give it a name and a slug, add its fields, and change or delete it later. A Project with none says so and offers to create the first.
  
  A Collection's field can then allow Components. The Add Field picker offers the dynamic type, where you choose which Components may be added as a section and how few or how many sections an Entry has to hold. Choosing none allows every Component of the Project.
  
  In an Entry, such a field is the list of that page's sections. Add section offers each Component the field allows, by name. A section holds that Component's own fields, and it can be moved up, moved down or removed. An Entry with no section yet says so.
  
  Opening an Entry of a Collection that already held such a field used to fail with an error screen, however the field got there. It opens now.
  
  What a Component change reaches is said before you save it: which Collections use it and how many of their Entries hold a section built from it. elek.io Core carries the change into every Entry that holds the Component and saves the lot as one change, so nothing is left half done.
  
  When a change cannot be carried out, nothing is saved and the Component is exactly as it was:
  
  - Taking out a field that Entries have written in would delete what they hold, so the save is refused and each Entry that would lose something is named. Accepting such a loss is not possible in elek.io Desktop yet, so put the field back for now.
  - Adding a required field with no default value needs an answer for every Entry that already exists, which is not possible yet either. Give the field a default value, or leave it optional.
  - A slug another Component already uses is said below the Slug field.
  - A Component cannot use itself, directly or through another Component, and the screen says so rather than failing.
  - A Component a Collection or another Component still uses cannot be deleted. Take it out of the fields that allow it first.
  
  Both screens now say, where you add a field, what can be changed about it afterwards and what cannot, so you can check its label and slug first. A Component holds no slug field, and none of its fields can be unique, so neither is offered. Fields are reordered by dragging or with the Move up and Move down buttons, so a reorder no longer needs a mouse.
  
  Every change to a Component shows in the Project's History, laid out like its own screen, read-only.

### Patch Changes

- 608621f: Electron is on 45.1.0, so the Chromium that draws every screen is 156.0.8078.49 and the Node that runs the app's file and Git work is 24.22.1. Electron fixes a crash on Linux and how the app reads its own archive on every platform.
  
  The macOS 13 (Ventura) floor this release carries comes from the move to Electron 45, and 45.1.0 raises no floor of its own.
  
  Nothing else changes on screen. Every window, dialog, form and list is drawn by the same components and behaves as it did before.

## 0.4.0

### Minor Changes

- 32c35eb: Add an in-app way to report a bug or send feedback.

  With no automatic error reporting, a problem only reaches us if you tell us about it. A "Feedback" button now sits in the header on every screen, and the error screen offers to report the problem it is showing, with logs switched on since they already hold the error.

  A bug report can optionally carry the last 24 hours of this machine's logs. It is off by default everywhere except the error screen, and the form says plainly what a log holds: the ids of your Projects, Collections and Entries, the files they live in and the actions you took, never the content you wrote or the names you gave it. Feedback never carries logs at all.

  Your name and email are filled in from your local User and both stay editable, so you can be answered somewhere other than where your commits are signed. Leave them empty to send anonymously. A report still works before you have set up a User at all, which is when a broken first run is worth reporting most.

  Reports go to elek.io Cloud through Core. Nothing is sent unless you write it and press send, and no account is needed. If Cloud cannot be reached, the dialog says so and keeps what you wrote so you can try again.

  The elek.io menu's "Report an issue" link is gone, replaced by this. Reporting on GitHub is still offered as an alternative from inside the bug report form.

- 32c35eb: Remove Sentry, so the app sends no telemetry at all.

  elek.io is run by a German business and acts as a processor for its customers' content, and Sentry was the last part of the stack contracted outside the EU. Error, tracing, profiling and session replay reporting are gone from both processes, along with the source map upload during CD and the three `@sentry/*` dependencies. Nothing leaves the user's machine unless they send a report themselves.

  Local diagnostics are unaffected and are now the only sink. Core's logger keeps writing to the console and to its log files exactly as before, and the main process security checks that previously only reported remotely (a rejected file request from the custom protocol) now write a local log instead.

  Two global handlers the Sentry browser SDK used to install are replaced rather than dropped, so an uncaught error or a rejected promise in the interface is still written down. Uncaught throws in the main process were never Sentry's to catch, since Core's logger already registers them with winston.

  Renderer source maps are still emitted for local debugging and are now kept out of the packaged app by electron-builder rather than by the Sentry plugin.

### Patch Changes

- 7c939d4: Make Core the single validator for every form, and fix the mismatches found by cross-checking each form against Core's field definitions.

  Entry reference fields could not be saved at all: the stored reference was missing the `collectionId` Core requires, and a cast hid it from the type checker. References now carry the collection of the selected Entry, and an end-to-end test drives the picker so the write path stays covered.

  Field-definition authoring now matches what Core accepts. Types whose required or unique flag is fixed (a range is always required, a number, reference, markdown or slug field can never be unique) lock those switches instead of offering a choice that Core would reject, and a unique field can no longer be given a default value. Deleting a field also clears it from any slug field that used it as a source. Asset reference fields and markdown asset references can now be restricted to file types, and the picker only offers allowed types. Markdown heading depths are limited to the configured set while typing, not only in the toolbar.

  A Field's description is optional, as Core defines it, so a Field can be added without one. An empty description is stored as no description rather than an empty string Core rejects, and a description filled in one language must be filled in all, matching Core's rule.

  Read-only fields are now fully read-only. A disabled date, datetime or slug field can no longer be changed through its calendar or regenerate button, and a slug is not rewritten when its source fields change.

  Collections validate every project language on the field itself, so a Collection written before a language was added surfaces the missing translation in place rather than failing on save. A collection slug already used by another Collection is shown in a dialog instead of taking over the screen. Removing a project language now warns first, since Core applies the change without checking for content that still uses it.

  Updates `@elek-io/core` to 0.22.0, which moves the unique-and-default rule onto each field schema, reports language errors on the correct nested field, and requires a project's default language to be one of its supported languages. With Core enforcing these, the renderer's own compensating refinements and pre-seeding are removed, so the app no longer validates anything Core does not.

- fb49564: Add an end-to-end Playwright test suite and the fixes it surfaced.

  Errors from Core now carry their type across IPC, so the renderer handles the ones it can act on in place and lets the rest reach the root error boundary. Force-deleting a project with local changes and resolving a sync conflict now show a specific message per reason, and the Core origin stack survives the trip across IPC. The error boundary shows the decoded stack instead of the raw sentinel.

  Accessibility: buttons default to type "button" so they no longer submit their form by accident, forms carry explicit ids so a submit button placed outside the form still targets it, and native validation is replaced by zod through react-hook-form. Single-language translatable fields regained their id, aria-describedby and aria-invalid, and back and forward navigation got proper labels.

  Hardening: the custom file protocol rejects path traversal and symlink escapes, long paths no longer overflow the Windows 260 character limit, and IPC handlers are registered before the renderer loads so early calls cannot race.

  Fixes: the entry table pagination total is correct and no longer strands an empty last page, the dialog footer stays visible while a long body scrolls, and deleting a collection warns before it cascades to its entries or explains why a delete is blocked.

- 7c939d4: Rework the renderer's form layer around one schema-driven field registry and a single blessed form primitive.

  Every form now renders through `AppForm`, the only place a `<form>` element is written. It owns `noValidate`, submit wiring, submit `stopPropagation` so a nested form cannot cross-submit its parent, the detached submit-button id, and the view-only mode. Every submit control is a `SubmitButton` that sets `type="submit"` and its form association structurally. Each of Core's field types has one `DefinitionSpec` and one `RenderSpec` in exhaustive `Record<FieldType, ...>` registries that drive both the entry renderer and the field-definition authoring forms, so a new Core field type is a compile error until both registries have an entry. This collapses the 18 near-duplicate `*-value-definition-form.tsx` files, their two 18-case switches and the imperative dispatcher into one form plus a data table.

  The registry emits no native constraint attributes, so zod through react-hook-form stays the sole validator (the range slider's value domain is the one exception). By-type `CoreError` handling moves into a `useAppMutation` helper instead of per-call-site handling or a blanket `throwOnError: false`. Collection `fieldDefinitions` are now bound through a single `Controller`, which removes three casts and fixes a slug-source id bug. Lint rules and a test enforce these invariants so breaking one fails CI.

  Accessibility: required fields expose `aria-required`, the field picker label is associated with its control, the collection-editor preview buttons are named, and the range slider thumb has an accessible name.

- 751fdf9: Fix Linux window association. Set desktopName in package.json and linux.syncDesktopName in electron-builder.yml so the installed .desktop filename, its StartupWMClass and the app_id Electron reports at runtime all agree on io.elek.desktop. A running window now shows the app's own icon and groups with its launcher in the dock instead of falling back to a generic icon, and the electron-builder window-association warning is gone.
- 9edf08a: Show date, datetime and time field values in the user's locale, and load date-fns locales on demand.

  Entry table cells for date, datetime and time fields now render a localized value (for example `07/09/2026`) instead of the raw stored ISO string. This is done by a new `formatTemporalFieldValue` helper on the user and project providers. Every other field type is shown unchanged. Date values are anchored to local midnight before formatting so the shown day cannot shift in a negative UTC offset timezone.

  The date-fns locales are now loaded through per-language dynamic imports instead of a single static map, so only the active language is fetched at runtime. This keeps roughly 400 kB of locale data out of the renderer startup chunk. As a result the first render after the user data resolves briefly uses date-fns's en-US default until the active locale chunk arrives, then re-renders in the user's locale.

- 7c939d4: Make a blocked save say why instead of doing nothing.

  A validation error that landed on a Collection's Fields rather than on one of the form's own inputs had nowhere to appear, so pressing Save simply did nothing. The Fields area now reports such an error, and any form whose save is blocked by a problem no field shows says so on the form itself rather than leaving the button looking broken. A failure raised after a save was already under way now reaches the error screen instead of being dropped.

  Markdown fields are now read-only where the rest of the form is. In the history and diff views the editor could still be typed into and did not look disabled, because turning a form read-only only reaches ordinary inputs and the markdown editor is not one.

  An unexpected failure on a page that handles some errors in place is logged and reported again. Silencing was applied to the whole page rather than to the specific errors it handles, so anything unforeseen lost its log entry and its notification on the way to the error screen.

- 32c35eb: Make an error in the logs say what actually went wrong.

  When you report a bug and attach your logs, the log is what we work from. Until now an ordinary crash was written down with its message but no stack trace at all, which is the one thing that says where in the app it happened. Only errors that came from Core kept theirs. Every error now records its stack, so a report about a problem we cannot reproduce is still something we can follow.

  A failed action used to be logged as little as "Failed to clone project", with the reason recorded separately by Core and only findable by matching timestamps. It now carries the reason and the stack on the same line.

  Every log record now names the version of elek.io Desktop that wrote it, and every app start records the Electron, Chromium and Node versions underneath it. A log file sent on its own, without a report around it, could not previously be tied to a release at all.

  Log records now name the error the same way Core already does, so one search finds everything relevant in a file rather than two.

  Nothing about this sends anything anywhere. Logs stay on your machine unless you attach them to a report yourself.

## 0.3.4

### Patch Changes

- afeae99: Rework the release pipeline and harden CI/CD.

  CD now produces a single draft GitHub Release per version with the changelog as its body, replacing the several empty drafts a release used to create. A new prepare-release job creates that one draft up front, and the build only runs for a genuinely new version, so an ordinary changeset-free push to main no longer rebuilds or overwrites an existing release. macOS publishes per-architecture update channels (latest-x64-mac.yml and latest-arm64-mac.yml) so the Intel and Apple Silicon runners no longer overwrite each other's update metadata.

  CI cancels superseded runs, uses a read-only token, and runs on reopened pull requests. Dependabot moves to weekly grouped updates and now also updates GitHub Actions. Workflow permissions are scoped per job, a combined "pnpm check" script replaces the duplicated lint, type and format commands, the CD jobs are renamed to say what they do (prepare-release and build-and-upload), and the contributor docs are updated to match.

## 0.3.3

### Patch Changes

- b5100bd: Added README.md and more developer documentation
- de46666: Add Playwright E2E tests that build the unpacked app and run against it in CI, across the same platforms as Core, with an isolated Electron userData directory and Core 0.21's ELEK_IO_DATA_DIR for test data. Modernize the toolchain to Electron 43 with electron-vite 5 on the Node 24 runtime, TypeScript 6, eslint 10, pnpm 11 supply-chain policies, and refreshed dependencies including lucide-react 1.x and react-day-picker 10. CD now publishes build artifacts to a draft GitHub Release.
- 3b5ff2c: Small visual improvements
- aa6d4f9: Adopt @elek-io/core 0.20.0 and align on a single zod 4.4.3. Core now declares zod as a peer dependency and re-exports z, so the app supplies the shared zod copy. This dedupes zod to one physical version and clears the zodResolver type errors.
- 31b87d5: Render field-definition groups and finish adapting the dynamic form system to @elek-io/core 0.20.0. Groups in a Collection's fieldDefinitions are shown as labeled fieldsets in the Entry form and Collection editor, field definitions are flattened where grouping is irrelevant, and a Project's commit history now comes from a dedicated projects.history query instead of the Project read. Form typing was reworked to infer react-hook-form types from the generated Zod schemas.
- adfcb0e: Shrink the packaged app and broaden Linux packaging. Renderer-only dependencies and @sentry/vite-plugin now live in devDependencies so only true runtime dependencies are bundled, and contributor docs, tests, changesets and dev configs are kept out of the asar. The Linux build drops the snap target, which electron-updater cannot auto-update, and adds rpm and pacman alongside AppImage and deb, so every Linux artifact keeps in-app updates working.
- 24520ae: Updated to latest Core
- 95241d7: Fixed Shadcn init and components
- b741e09: Using new provider for breadcrumbs to allow for static and dynamic page labels in conjuction with Tanstack router and query.
- b741e09: Using Tanstack query as a wrapper around IPC calls for cache handling. Improved perceived performance since we do not wait for data to load before rendering pages and components.

## 0.3.2

### Patch Changes

- 9493e23: Fix CD pipeline

## 0.3.1

### Patch Changes

- 2ff6e9b: Fixed CD pipeline

## 0.3.0

### Minor Changes

- fadeaad: Added local API for developers to be able to recieve Project data locally e.g. for usage in websites during a build step. The local API is based on the OpenAPI specification. Meaning there is a swagger UI available locally when enabled in the users profile. The API can be used to query the data manually or use the [OpenAPI Generator CLI](https://openapi-generator.tech/) like so: `openapi-generator-cli generate -i ./openapi.json -g typescript-fetch -o ./src/api-client --openapi-normalizer SET_TAGS_FOR_ALL_OPERATIONS=elek-io`, where `SET_TAGS_FOR_ALL_OPERATIONS=elek-io` merges the tagged APIs into one for ease of use.
- d488af9: Added basic diff view for changes that happen

## 0.2.0

### Minor Changes

- 3c5d46b: Re-added GUI - instead of using the old UI repository where we created completely custom UI components with headlessui for accessibility, I've switched to shadcn (which uses Radix UI) base components with custom changes. Currently all components exist inside this repository. Once "finished" I'll extract them into the elek-io/ui component library to use them for the website and docs too.

  Also switched from electron-forge to electron-vite and use ESM wherever possible - which is everywhere except the preload.

  There is still some UI isses especially when creating a collection - where the dialog is closing whenever the user inputs something into the modal.
  This can also be seen when the clone Project dialog is used.
  Also buttons sometimes need two clicks to work.

- a9adf5d: Initial setup - pre GUI

  - [x] Debugging main & renderer in VSCode. See https://www.electronforge.io/advanced/debugging
  - [x] CI/CD with lint, test & build
  - [x] Custom file protocol handler to access Assets on disk
  - [x] Working IPC calls
  - [x] Working IPC call to Core with git command execution with included dugite binary
  - [x] Using react inside renderer
  - [x] Typesafe routing working with data loading. See https://tanstack.com/router/latest
  - [x] Sentry.io
    - [x] Error monitoring in renderer, main & preload
    - [x] Replays on error
    - [x] Performance monitoring
    - [x] Profiling
    - [x] Creating releases incl. sourcemap upload
  - [x] First security & best practice audit. See https://github.com/doyensec/electronegativity & https://www.electronjs.org/docs/latest/tutorial/security
  - [x] Automatic updates working. See https://www.electronforge.io/advanced/auto-update (Should work but needs certificates I do not have for not - need to test later)
  - [x] Using an custom app icon
  - [x] Custom borderless window with draggable area
