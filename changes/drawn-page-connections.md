---
audience: sites
kind: fix
---

A web page that a program draws no longer reaches another server, by a frame with an address in it or by a link that the
reader presses. Before, Chrome, Edge and Firefox opened a connection, which told that server the reader's address, and its name
could carry what the program knew; some links sent a whole request. A link in a drawn page now has no address that a browser
could go to: it shows it as its tooltip, and a style with `[href="…"]` does not find it.
