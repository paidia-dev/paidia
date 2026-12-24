---
audience: sites
kind: fix
---

The Vite plugin writes only into the output for browsers: stopping the dev server writes nothing, and a server's output (SSR) gets no copy. `vite preview` serves the playgrounds with the headers that `host` will send, as the dev server does. The plugin needs Vite 6 or later.
