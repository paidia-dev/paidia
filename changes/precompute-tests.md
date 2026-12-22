---
audience: sites
kind: fix
---

`paidia precompute` sends a playground's `<template data-tests>` with each run, as the page does. Until now the stored result of an output that checks the code came from a run without the tests.
