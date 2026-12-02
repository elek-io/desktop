---
'@elek-io/desktop': patch
---

Keep every field as it is while elek.io Desktop saves it.

An Entry, a Collection's settings and a Component's settings used to grey out while they saved: every field dimmed, and the field you were writing in lost the cursor. Now each field stays as it is and refuses the edit instead, until the state the save brings back has arrived. The cursor keeps its place, a rich text box stops taking keystrokes and says so, a switch and a slider keep their look and ignore the change, and the buttons that would choose an Asset, add a section, add a field or open a field's settings take no press. Nothing you type in that moment can be dropped by what the save brings back.
