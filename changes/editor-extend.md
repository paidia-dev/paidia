---
audience: sites
kind: feature
---

A feature's editor part (`host.editor.part()`) reaches every editor a playground makes, and an editor of the site's own (`attach(host, { editor })`) that offers `extend(extension)` takes the parts and `configure({ editorExtensions })` too. An editor extension that CodeMirror refuses, such as one made with a second copy of `@codemirror/state`, is a console error and the editor starts without it, where before no editor appeared.
