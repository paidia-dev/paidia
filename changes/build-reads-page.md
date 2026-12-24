---
audience: sites
kind: fix
---

`paidia pages` reads a playground's code and language as the page does, also with `<template data-code>`, `diff`, an indented `<pre>` or only the class `language-x`, and skips HTML comments. Characters by name (`&hellip;`) and badly nested HTML are read as a browser reads them. `argv` and `<template data-stdin>` reach the outputs that take them, and `<template data-after>` and `<template data-file>` count only with `notes`.
