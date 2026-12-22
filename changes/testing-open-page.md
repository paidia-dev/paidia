---
audience: languages
kind: feature
---

`openPage(page, url)` of `@paidia/core/testing` opens a page in a browser test. Use it in place of `page.goto`, which can wait for ever in WebKit on a loaded machine when the page sends `Cross-Origin-Opener-Policy`, as the test server's pages and the harness page do.
