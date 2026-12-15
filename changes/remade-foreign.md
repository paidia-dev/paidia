---
audience: sites
kind: fix
---

A playground made again (an attribute such as `language` changed, or the element came back after a while out of the page) keeps code from a share link as foreign, also when the site writes the same text back to `value` while the element is out of the page, so the page's `run()` still waits for the reader's Run. Reset and a form reset then bring back the page's own code (`defaultValue`), whatever code the playground kept.
