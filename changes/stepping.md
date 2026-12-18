---
audience: sites
kind: feature
---

A playground whose package checks in steps draws it: the checked code wears the token `checked`
(`--pg-checked`) and a solid bar beside its lines, a dashed bar marks what is still being checked
(neither takes room), and the goals view shows goals whose terms are buttons: their detail opens
after a rest, on a click, Enter or Space, with "Go to definition". Name the controls `step-back`,
`step` and `step-to` in `toolbar` (keys Alt+P, Alt+N, Alt+Enter where the package steps; on a Mac
only Alt+Enter); Escape leaves stepping in the editor, and on `plain` and `none` the controls
move the checked code. A step on a foreign document is the
reader's press of Step; its goals wait for Run. An output that follows the cursor runs again once
it rests `follow-delay` ms (250 by default, 0 at once). To hold contrast on the checked tint, every
generated preset's hues moved a little, and Solarized's and Nord's accents too. `aria-keyshortcuts`
no longer names a key that types a character on a Mac (Format's Shift+Alt+F).
