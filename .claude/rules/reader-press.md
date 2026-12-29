---
paths:
  - "packages/kernel/**"
  - "packages/core/**"
  - "packages/remote/**"
  - "packages/conformance/node-*.ts"
  - "docs/remote.md"
  - "tests/{remote,reader-action,provenance,autorun,shared,preload,session-reads,engine-code}*.ts"
---

# The reader's press, and remotes

What starts a program, what brings a text to a worker, how foreign code is treated, and what goes to a server. `sandbox.md`, beside
this file, has the rest of containment and what needs the author's approval.

## The press

- **The reader's action is an event.** `by` is a trusted, recent (5 s), unused `click`, Enter,
  Space or Mod+Enter, or a `command` from such a click, read through the platform's getters; never
  a string, a flag or an object that only looks like one (D115). A test that needs a press uses
  `@paidia/core/testing` (`/testing/node` under Node) or the browser's own input, never a
  synthetic event.
- **A run that follows the typing (`live` naming a Run output, D193)** starts under the reason `auto`, only after a press of
  Run on this playground (`OutState.pressed`), starts no engine and never sends a foreign text: the model refuses it
  itself just before the send (`core/model/outputs.ts`), since the kernel lets the site repeat an admitted one.
- **Focus and a pointer start no engine (D178).** They bring the language server to an engine that
  runs already, under the reason `auto`, which the kernel refuses for a foreign text no press
  admitted. A new way to turn to the editor calls `turn()` and passes no `By`.
- **Format, Rename and Code actions name the act `activate` (D178)**, as the steps do (D95): a press
  admits a foreign text for a check, never for a run. A new control that asks the server something
  on a press does the same. Every check names its files by `checkKeys()` (`core/model/session.ts`).
- **An engine started ahead is told nothing (D109 row 4, D175).** `preload="engine"` is the
  site's alone (never from content, a message or the URL), off by default, and refused for
  foreign code, a foreign package, the remote, Save-Data, 2G and `sandbox.autorun: "off"` (asked
  last, after every wait). The handle (`kernel/engine/handle.ts`, `early.ts`) gives the engine
  that waits to nobody; only an admitted start takes it, and before one the registry lets it
  open no remote (`EngineHandle.waits`). Each `configure()` gives it back. A new path to an
  engine goes through the handle, never around it.
- Foreign code (a share link, another user's program, a collaborator's `applyChanges`,
  the framed embed's parent, a package from neither `sources` nor the elements' own directory) runs at the
  default, with no network, in an engine of its own on every page (D115). The model records each
  playground's provenance (`site`, `reader`, `foreign`), the composed document's most foreign
  part deciding; foreign is sticky until `reset()` or other text from the site (`code = <same
  text>` keeps it). The site's `run()` of foreign code, and any worker's receipt of it, the
  language server included, wait for a press that names the act (`foreign-code`), with every
  switch, the default included. A foreign package has no grammar or renderer and is never remote.
  A package without a required `integrity` is not read at all (`integrity-required`).

## Remotes

- **The site names the remote.** Its URL comes from `configure({ remotes })` (D93); never from a
  manifest, an element or a message. A path there is read against `location.origin`, never `document.baseURI`,
  which markup sets, and a ticket's path is asked of the page's own origin alone (`mode: "same-origin"`).
- **No page, element or manifest names a remote** (`docs/decisions/D78.md`). `remote` is `"off"` or
  a key of `configure({ remotes })`; a URL there is the error `remote-unknown`. The consent
  values are `sandbox.consent: "notice"` (the default, D109 row 22), `"ask"` and `"site"`.
- **A remote is opened by the page's kernel (`kernel/launch-remote.ts`), on the reader's
  action or a marked block's autorun (D123).** Never from a frame or a worker; never before
  `activate()` or `run()`.
- **The reader consents first.** Code goes to a remote only through a press (`by: event`) on a
  control, connected and visible, with the host in the text it shows (`innerText`), unless the site set
  `sandbox: { consent: "site" }`; a foreign document takes only its blocking question's button
  (`kernel/reader.ts`, D115). An autorun (D109 row 4, D123) sends the text its run was admitted
  with, and no other, and the page's files beside it (D179), without a press (a changed text is
  `remote-consent`); it records no
  agreement: until the reader agrees, the kernel weighs every page text toward the remote by its
  key (`Language.weighs`, `kernel/connection.ts`), lets only the autorun's own reason run code
  there, and their press asks. An autorun's run is wholly the page's: no field's value, no
  selection (`core/model/outputs.ts`), no line the reader types (`features/input-live.ts`).
- **Agreed once, sent playground by playground (D249).** A page's text goes to a worker on the remote only
  once the reader turned to that playground: a Run or check they pressed, or an event of theirs in its editor
  (`turnsTo`, `kernel/reader.ts`). The mark is the kernel's (`Line`, `kernel/connection.ts`). What speaks to a worker
  asks `takes` (`kernel/engine/stuck.ts`) first, also at a restart. A text that a Run took along is run there by
  that Run alone (`goesWith`), if a press of the reader's began it (`begins`) and for as long as it may itself run there. A no in a playground holds until a yes there (`decline`). A model or feature asks
  `CorePort.mayGo` of a text and `CorePort.turned` before the site's own run, never `consented` of another playground.
- **A remote's words are a worker's.** Checked the same way; text, never markup.
- **A remote worker has no network** and sees only its own closure and its session's directory.
