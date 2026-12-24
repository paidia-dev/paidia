---
audience: sites
kind: breaking
---

`paidia site` into the directory of an earlier build replaces it as a whole: a package that you took out is gone. A
directory that holds a file which no build wrote, or one changed since, is refused; a header file that `paidia headers`
wrote there stays. The build lists its files in `files.json`, each with its SHA-256. `paidia verify <directory>`, without `--base`, checks a playgrounds
directory alone, each file by that list, and `lib.checkPlaygrounds` runs it
([docs/building.md](docs/building.md#with-the-paidia-command)).
