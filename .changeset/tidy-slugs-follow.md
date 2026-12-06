---
'@elek-io/desktop': patch
---

Keep a slug you typed, and fill an empty one only while you type in the field it follows.

A slug field can be written from other fields of an Entry, such as a Handle made from its Title. It used to write itself whenever the Entry was drawn: opening an Entry replaced a Handle somebody had typed with one made from the Title, and switching the Entry to another language filled the Handle of the language it brought on screen, which turned Save on with nothing typed. A save then stored a slug nobody wrote.

Now it follows the fields it is written from while you are typing in one of them, and nothing else fills it. An empty slug stays empty until you type in one of those fields or in the slug itself, a stored slug stays as it was typed, and Generate still writes it from its sources on demand. So a permalink keeps the form you gave it, and switching an Entry to another language leaves every stored Value as it is, with Save off until something is typed.
