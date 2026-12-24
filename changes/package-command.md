---
audience: languages
kind: feature
---

`paidia package <source-dir> <out-dir>` builds a language package without Nix, and with `--npm @me/tally` an npm
package that is ready to publish. `lib.mkLanguage` and `lib.mkLanguageNpm` give the same files
([docs/guide.md](docs/guide.md#5-build-it-and-check-it)).
