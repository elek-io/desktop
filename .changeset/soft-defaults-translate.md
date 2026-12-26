---
'@elek-io/desktop': minor
---

Give a text field a Default Value in each language.

A text and a textarea field now hold their own Default Value in every language of the Project. The switch above a Collection's or a Component's settings takes the Default Value into another language, the way it already takes the names, the labels and the descriptions, and the line below the field says which language you are filling in: "In German, every new Entry starts with it."

**A new Entry starts with each language's own words.** A German page no longer opens with the English default in it. A language you leave empty is no error, since a Default Value is optional, and a new Entry simply starts empty there. elek.io Desktop copies nothing from one language into another.

Every other field type keeps one Default Value that goes into every language, as before, and its line still reads "Every new Entry starts with it, in every language."

**A field change that needs a Value says which languages it needs one in.** Making a field required, or tightening what it takes, can leave Entries without a Value, and elek.io now asks for that Value per language. The dialog lists each field of each Entry once, with every language it waits for a Value in below it, such as "Needed in English and German", and each language the field's own default covers is already filled in. The languages below a field are the ones the line under Save counts, so what one field asks for and what the whole dialog waits for can never disagree.

The switch's own line now reads "Switches names, labels, descriptions and the Default Values of text and textarea fields. Slugs and every other setting are the same in every language."
