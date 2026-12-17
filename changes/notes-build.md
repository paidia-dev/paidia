---
audience: sites
kind: feature
---

Code blocks can carry notes a build answers: write `^?`, `^|`, `^^^`, the `---cut---` family,
`@filename`, `@noErrors` and `@errors` in the language's line comment, give the fence the flag
`notes`, allow it in the Markdown plugin (`allow: ["notes"]`, or the Astro integration's
`annotate: true`), and `paidia annotate <site> <playgrounds>` writes each hover and completion
under its line, failing the build for an error the notes do not expect (docs/fences.md, "Notes").
