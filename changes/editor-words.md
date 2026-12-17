---
audience: sites
kind: breaking
---

An editor of the site's own (`attach(host, { editor })`) is given keys and names, not English
sentences: `unavailable()` returns a message's key (`hoverNoServer`, `hoverServerStarting` or
`nothingYet`), which a translator of `@paidia/core/i18n` says, and `name` is the language's name, with
`label` there only when the playground has one. The framework's editor says the same messages, and
its name ("Python code", `editorLabelNamed`), in the page's language, and a catalogue or `messages`
can say them. One word differs: where the server was not started, a screen reader hears that it is
"not running".
