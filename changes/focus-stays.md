---
audience: sites
kind: fix
---

A control that vanishes or cannot be pressed while it has the focus no longer drops the reader at the top of the page: the
focus goes on in the same playground. Your own button in a `<paidia-control>` is `aria-disabled`, not `disabled`, while it
has the focus. Enter and Space press nothing on a control that got the focus so, until the reader presses it with a pointer or
comes back to it by a key.
