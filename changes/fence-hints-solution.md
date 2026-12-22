---
audience: sites
kind: feature
---

An exercise's hints and its solution can be written in Markdown: fences marked `hint` (any number, in
order) and `solution`, in the playground's language and before it, as `tests` is. A hint is shown as
text, as you wrote it ([docs/fences.md](docs/fences.md)). `renderStatic` takes `hints` and `solution`.
A fence that already had one of these two words and no `playground` was a plain code block; now a
plugin takes it off the page.
