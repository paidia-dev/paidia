---
audience: sites
kind: feature
---

`configure({ sandbox: { network: [...] } })` lets your own programs reach a list of exact origins and no others; build the frames for the same list (`paidia site --network`, `mkPlaygrounds { sandbox }`, the Astro and Vite options) and load `element/sandbox.js`. Code from a link still runs with no network. Read the warnings in docs/sandbox.md before listing a host.
