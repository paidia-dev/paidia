---
audience: languages
kind: feature
---

`startTestServer({ remote: { url, token } })` of `@paidia/core/testing` names a remote to the harness page (`packages.test-harness`), whose `window.harness.playground(id, host, { code, remote: true })` draws a playground that runs there: a package with no browser variant gets browser tests.
