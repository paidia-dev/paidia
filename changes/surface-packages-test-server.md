---
audience: languages
kind: feature
---

`paidia test-server <dir>` is the static server of a browser test, in place of the bin `paidia-test-server` and of the file `node_modules/@paidia/core/dist/testing/serve.js`: a Playwright `webServer` runs `npx paidia test-server dist --port 4310`. It finds the playgrounds directory inside a built site, and does not start without one. `npx @paidia/core <command>` runs any command, as the package has only one bin.
