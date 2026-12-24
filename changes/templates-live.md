---
audience: sites
kind: fix
---

A page may swap an exercise in place, its code, templates and attributes in one go and in any order. Each `<template>` in a
`<paidia-playground>` is read again when it changes, also one that is added later; computed outputs go with their
template; Reset brings back the new code; and of a new code and a write of `value` the later one holds. Before, the element kept the first exercise's tests, hints and states.
