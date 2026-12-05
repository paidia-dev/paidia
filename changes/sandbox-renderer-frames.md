---
audience: sites
kind: fix
---

A language package's renderer can no longer open a WebRTC connection from its frame (all three engines let it send requests to any address, whatever the policy says), and HTML output drops its `<link>` elements (WebKit opened a connection for `rel=preconnect`). Nothing else about a renderer changes.
