---
audience: everyone
kind: feature
---

Every type a signature of `@paidia/core`, `@paidia/core/conformance` or `@paidia/core/exercises` names is exported there by name: among them the snapshot's parts (`ModelSnapshot`, `LspKeys`, `StepsKeys`, …), the language server's answers (`CompletionItem`, `FoldingRange`, `SignatureHelp`, …), `Position`, `ReaderToken`, `SwitchOptions`, `PlaygroundEventArgs`; `Role`, `Position` and `RemoteOptions` (now also the type of `checkExercises`' `remote`) of the conformance kit; `Answer`, what the `judge*` functions read; and `Optional` of `@paidia/core/items`.
