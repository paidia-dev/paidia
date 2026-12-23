---
audience: sites
kind: feature
---

`paidia pages` can write the states of a proof into a built site: a fence with the word `states` (or `paidia pages --states` for every playground whose package steps) has its code stepped by the build, and what its goals show after each sentence goes into a file under `paidia-states/`. The reader's Step, Step back and Step to cursor are answered from it while the code is as built, with no engine; after an edit the engine answers as before. A proof that does not check fails the build. The words of `data-build` are a list now (`fails states`). `docs/playgrounds.md` has "Proof states".
