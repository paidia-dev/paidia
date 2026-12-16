---
audience: sites
kind: feature
---

A program asks the reader for a line while it runs: the line appears below the output, with the
program's prompt, and Enter sends it; Ctrl+D or "End of input" ends the input.

A package whose variant declares the feature `input` gets the feature `input-live`: `serve()` of
`@paidia/worker` gives a run `ctx.input(prompt?)`, and the host names `input`. The line takes the
focus only when the reader pressed Run; Stop ends the wait. A page with its own interface cancels
the event `playground-ask { output, prompt, run }` and answers with
`playground.feature("input-live").answer({ text })` or `answer({ eof: true })`; `snapshot.asking`
and the state `:state(asking)` say a run waits. The run's time limit stops while it waits, for ten
minutes in all per run; then the line says the limit counts again. In a browser that runs a
variant without `input`, a note under the input field says to type the input before Run (part
`stdin-note`). Parts `ask`, `ask-prompt`, `ask-line`, `ask-end`, `ask-note`. The conformance kit
takes `input`, the lines it answers. A page whose packages declare no `input` downloads none of it.
