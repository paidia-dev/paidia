---
audience: sites
kind: feature
---

The `setup` of a playground (`<template data-setup>`, a `setup` fence) is no longer hidden for good. A line above the code says
"Hidden code runs first" with the number of lines, and a press shows them, read-only, with the prelude. The words are the key `setupToggle`.
With `load="click"` the line is there before the first press; its words are the build's option `words.setup`.
