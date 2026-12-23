---
audience: sites
kind: fix
---

A text whose check has no end no longer stops the language for the page's other playgrounds (D208). The
language is restarted without it, their runs give their output, and that playground says "Checking the code
took too long and was stopped. The code is checked again when it changes." (the new text
`checkingStopped`, and `state.stuck` of the model). An edit or Run gives it to the language again.
