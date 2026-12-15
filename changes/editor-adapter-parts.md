---
audience: sites
kind: breaking
---

An editor of the site's own (`attach(host, { editor })`) no longer needs `setServer`, `link`,
`mark`, `decorate`, `diagnostics()`, `onDiagnostics()` or the options `disable` and `onHover`:
the language server's session and the marks reach it as the features' editor parts, through
`extend()`. The built-in editor no longer has them either.
