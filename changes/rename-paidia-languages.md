---
audience: languages
kind: breaking
---
A language package imports `@paidia/protocol` and `@paidia/worker`, its checks `@paidia/core/conformance` and `@paidia/core/testing`, and runs `paidia check`; the flake is `github:paidia-dev/paidia`, and `lib.mkLanguageNpm` names a package `@paidia/lang-<id>` by default. The migration guide has the sed lines from the former names.
