---
audience: sites
kind: feature
---

The `sandbox` option of `@paidia/astro`, `@paidia/core/vite`, `mkPlaygrounds` and the flake module takes a default spelled out (`autorun: "marked"`, `markup: "html"`, `renderers: "built-in"`), so a site can give the same object to the build and to `configure({ sandbox })`. `mkPlaygrounds` fails on a key it does not know, which it ignored before.
