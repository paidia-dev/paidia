---
audience: sites
kind: breaking
---

The flake module's `paidia.languages.<name>.packages` and `.modules` are gone: use `libraries` and `sources`. `libraries` also takes a
function of the engine's package set, and joins it with the lists of other modules
([docs/migrating.md](docs/migrating.md#the-directory-of-a-sites-build-and-its-checks-d217)).
