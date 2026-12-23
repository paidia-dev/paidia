---
audience: languages
kind: feature
---

An output that runs an exercise's tests declares `tests: true`: the reader's Check runs it, Run leaves it out, and a page knows whether the exercise is passed. `paidia check` holds it to its examples with `tests`: they pass, an empty program does not, and without tests there is no verdict. `paidia exercises` judges by these outputs when `--output` is not given.
