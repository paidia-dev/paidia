---
audience: sites
kind: fix
---

A playground's input fields follow the page: `update({ argv })`, `update({ stdin })` and `update({ inputs })` change the fields the reader has not typed in, and the next run. An input text of the page's is no longer stored or shared as the reader's, so a later version of the page shows its own.
