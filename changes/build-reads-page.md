---
audience: sites
kind: fix
---

`paidia precompute` and `paidia annotate` read a playground's code and language as the page does, also with `attach`, `<template data-code>`, `diff`, an indented `<pre>` or only the class `language-x`, and skip HTML comments. `argv` and `<template data-stdin>` reach the outputs that take them, and `<template data-after>` and `<template data-file>` count only with `notes`. A playground with a character written by name, such as `&hellip;`, is left out with a message: write the character or its number.
