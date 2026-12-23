---
audience: sites
kind: feature
---

The Markdown plugins and the Astro integration warn on the console of a `hint`, `solution`, `setup`, `tests` or `stdin` fence that no playground takes. The markdown-it plugin no longer uses the renderer's `fence` rule, so a plugin that wraps it (a copy button, line numbers) leaves playgrounds alone.
