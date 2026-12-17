---
audience: sites
kind: fix
---

`DefineModule.configure`, `addStyleSheet` and `setDefaultStyles` of `@paidia/core/loader` have the types of the functions `define.js` exports, so `configure()` through the loader takes every key of `configure()`.
