---
audience: sites
kind: fix
---

`paidia verify` and the Astro integration read a page's head as a browser builds it. A `>` or the words of a policy inside an attribute, a comment or a script are no tag; a `<meta>` policy after `</head>` and before the body counts, and one after text or an element of a body does not. A page with no policy whose `<meta>` policy stands in the body or in a `<template>` is told so. A page's code blocks are found the same way, in a `<template>` too, and a page holds a playground wherever its text writes `<paidia-playground` or `<paidia-output`: an island that has not shown its children yet keeps them in a `<template>`. A page of more than 500,000 elements, or with a NUL character, is not read and fails with the reason.
