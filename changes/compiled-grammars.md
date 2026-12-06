---
audience: languages
kind: feature
---

`assemble` writes a compiled form of the grammar (`<name>.compiled.json`, manifest `grammar.compiled`) where its tokens equal the translated grammar's, and prints why where it cannot. A page fetches that file in place of the grammar, as data, and downloads no translator (17.8 kB); a package without one works as before. Pass `nodeModules` to `lib.mkLanguage` to compile.
