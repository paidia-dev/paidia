---
audience: sites
kind: feature
---

Every type a signature of `@paidia/core` or `@paidia/core/exercises` names is exported there by name: among them the snapshot's parts (`ModelSnapshot`, `LspKeys`, `StepsKeys`, …), the language server's answers (`CompletionItem`, `FoldingRange`, `SignatureHelp`, …), `Position`, `ReaderToken`, `SwitchOptions`, `PlaygroundEventArgs`; `Answer`, what the `judge*` functions of `@paidia/core/exercises` read, whose `checkExercises` takes the conformance kit's `RemoteOptions` as `remote`; and `Optional` of `@paidia/core/items`.
