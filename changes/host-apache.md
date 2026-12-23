---
audience: sites
kind: feature
---

Apache is a host: `paidia headers <dir> --base <base> --host apache` writes the directory's
`.htaccess`, and `paidia verify`, the integrations and the Nix module know it (`docs/hosts.md`).

A file of a language package whose name begins with a dot no longer reaches a built directory, since Apache
would obey an `.htaccess` in it; the build fails if the manifest names such a file. A built package from
npm is refused unless it lies under its manifest's id at `packages/<id>.<hash>/`, as its files name it.
Under the `.htaccess`, Apache sends every file of the directory as the file it is, also one whose name the
site has a handler for (a `.php` example), by whatever address it is asked for.
