---
audience: languages
kind: fix
---

The conformance kit's `inspect` check now asks with every kind the package and the protocol render, and looks for a tagged item on every example, at the places a goal may be open. A package whose first example gave no tag, so that the check was skipped, is now checked, and fails if its `playground/inspect` answer does not fit the schema.
