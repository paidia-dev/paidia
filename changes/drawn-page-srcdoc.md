---
audience: sites
kind: fix
---

In WebKit an output that is a web page (`text/html`) opened a connection to another host for a
`<link rel="preconnect">` in an `<iframe srcdoc>`. The document in a `srcdoc` is no longer drawn.
