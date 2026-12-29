---
audience: sites
kind: fix
---

A playground that builds on another one with `depends-on` now counts as foreign if that one's language package is foreign: one from a directory that is neither the elements' own nor listed in `configure({ sources })`. Before, the code of an example that the reader opened there passed for the reader's own, and your playground ran it like the page's code: also from a script or by `autorun`, without a press for it, and with the network or the other permissions that your `sandbox` setting grants. This concerned only sites that use such a package beside their own.
