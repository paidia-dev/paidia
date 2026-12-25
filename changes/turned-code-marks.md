---
audience: sites
kind: fix
---

The invisible characters that turn the order of the letters after them (U+202A to U+202E, U+2066 to U+2069) are drawn as marks with
their numbers in code, and turn nothing: code can no longer look like other code than what runs. The code keeps them.
`highlight()` marks them too.
