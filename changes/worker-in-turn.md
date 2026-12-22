---
audience: languages
kind: feature
---

A worker whose runs share a runtime names those outputs: `serve({ …, inTurn: ["run"] })`. Each run then begins when the one before has ended, and its time counts from its turn.
