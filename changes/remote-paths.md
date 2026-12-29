---
audience: sites
kind: feature
---

`configure({ remotes })` takes paths of your own site: `{ url: "/remote/", ticket: "/ticket" }`. The page asks for a ticket there before each connection, and the console says what was wrong with the answer. A function for `ticket` works as before, and is still the way to a backend on another origin ([docs/sandbox.md](docs/sandbox.md#running-on-a-remote)).
