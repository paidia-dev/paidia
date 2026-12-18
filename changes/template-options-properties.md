---
audience: sites
kind: feature
---

`<paidia-playground>` has the properties `stdin`, `afterCode`, `files` and `noteList`, and each
framework wrapper has them as props, as it has `setup`: the options the element reads from
`<template data-stdin>`, `data-after`, `data-file` and `data-notes`. A set property wins over its
template, and counts without the attribute `notes`.
