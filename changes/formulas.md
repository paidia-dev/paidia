---
audience: languages
kind: feature
---

A formula is an item kind: `application/mathml+xml`, `{ mathml, alt }`. The browser lays the MathML
out, without a library or a font to load; `alt` is the formula in words, for a screen reader and a
copy as text. A page takes a closed list of MathML Core and shows `alt` for a formula that holds
anything else, which `paidia check` reports.
