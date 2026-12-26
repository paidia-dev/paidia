# Adding a language

How to make a language playable: an editor with diagnostics, hover and completion, a Run
button, and any other outputs, in any page that uses these playgrounds. The protocol is
`docs/protocol.md`; this guide is the route through it.

Three complete examples, two of them the same λ-calculus with five outputs (the TypeScript one has a sixth, for an exercise's tests). Copy one to start:

| Template | Server | Builds with |
|---|---|---|
| `templates/typescript/` | about 500 lines of TypeScript on `serve()` | npm, or Nix |
| `templates/rust/` | about 900 lines of Rust and 20 of JavaScript, JSON-RPC by hand, with `cargo test` | npm and cargo, or Nix |
| `templates/native/` | no server of your own: the λ-calculus as a native command-line tool, run on a remote (§7) | Nix |

Each is a project of its own, which builds wherever you put it: its `README.md` has the commands and says what
each file holds. Copy the directory, or in an empty one of yours:

```sh
nix flake init -t github:paidia-dev/paidia#typescript   # or #rust, #native
```

The templates are 0BSD: a copy owes nothing, not even a notice. Set the copy's `license` (in
`source.json`) to its own. A copy that imports `@paidia/worker` or
`@paidia/protocol` (MIT OR Apache-2.0) takes that licence for that dependency.

The ready-made languages, in `paidia-dev/languages`, are larger examples; its `docs/guide.md`
lists them by route.

## What you build

A **language package**, a directory:

| File | What |
|---|---|
| `source.json` | the manifest without hashes: id, name, extensions, grammar, workers, outputs, examples, licence |
| `<name>.tmLanguage.json` | a TextMate grammar |
| worker scripts and their files | your compiler, interpreter or checker, compiled for the browser |
| `examples/` | programs, each with the text its run prints (`.expected`) |

Your own build makes the workers. Then `paidia package` turns the directory into a package (it adds hashes
and sizes), `paidia check` tests it, and `paidia site` puts it on a site (§5, §6). A Nix flake does the same
with `lib.mkLanguage`, `lib.checkLanguage` and `flakeModules.default`.

## 1. Choose a runtime

Your code runs in a Web Worker inside a sandboxed frame: no network, no storage, and
shared memory (`SharedArrayBuffer`, threads) only in some places. A WebAssembly feature that not every browser has (JSPI,
say) needs a variant without it to fall back to (protocol §3). A build that needs threads
declares `requires: ["threads"]` and comes first, before one that runs on one core; that one
says what it does without in `lacks` (`["one core"]`), which the reader sees as you wrote it.
The threaded build checks for shared memory in its first lines (`typeof SharedArrayBuffer`) and
throws where there is none: a host that predates `requires` then takes the next variant.
The first runs in Chromium and on pages isolated whole; elsewhere, and for foreign code, the second.

Put the better build first: a page runs the first variant that fits, so the order is by what the
reader gets (more of the language, more libraries, faster runs), not by size.

- **WebAssembly** if your toolchain compiles to it: Rust (`wasm32-unknown-unknown`,
  wasm-bindgen), OCaml (wasm_of_ocaml), Haskell (GHC's WebAssembly backend), C and C++
  (Emscripten or wasi-sdk).
- **JavaScript** otherwise, or as a fallback: TypeScript, js_of_ocaml, Scala.js.
- **One classic script per worker.** Chromium starts no module worker from the frame's
  `blob:` URL. Bundle to one file (Vite, esbuild) and load more with `importScripts` or
  `import()` of `self.playground.url(path)`.
- **No blocking reads.** Nothing can block the worker's thread waiting for input. A server that
  reads its messages from stdin must instead take them from a function your glue calls, as
  Koka's does (`docs/plan.md` D7). A program that reads its own input waits through JSPI
  instead ("Input during a run", §2).

A ready-made package on the same route as yours, in `paidia-dev/languages`, is the best
example after the templates (its guide lists them by route). Most put the language server and the runner in two workers, so a long run never holds the
editor. The host starts them by role (D113, D178): Run starts the worker that serves `outputs` and
downloads only its files, and the server joins once the reader turns to the editor, so an `outputs` worker must work without the
language server having run; the kit checks it (below).

## 2. Speak the protocol

Each message, both ways, is one JSON-RPC 2.0 message as a string, through `postMessage`.

| You receive | You answer |
|---|---|
| `initialize` | your LSP capabilities, plus `experimental.playground = { version: 1 }` |
| `textDocument/didOpen`, `didChange`, `didClose` | nothing; publish `textDocument/publishDiagnostics` for each version, an empty list too (protocol §4.4) |
| `textDocument/hover`, `completion`, … | as LSP says |
| `playground/produce { output, textDocument, trigger, range?, tests? }` | `{ status, items }`; stream earlier items with `playground/items`, and first of all an empty list of them, which says that the run begins (protocol §4.4) |
| `$/cancelRequest` | stop if you can within a second; after that, Stop restarts you, with what your memory held gone. A threaded build whose runtime polls an interrupt flag gets one (both in protocol §4.4) |

**Optional additions** change nothing for a package that ignores them (protocol §7.1 has the table).
Declare what the language offers: `takes: ["stdin", "argv"]` on an output that reads input
(`produce` then carries `stdin` and `argv`), `options` for a choice the reader makes
(`produce.options`), `follow: "cursor"` for an output that tracks the cursor, `session: true` for an
output that keeps its environment between runs (below), `project` for the files a reader downloads,
`l10n` for translated titles (below). The `initialize` params may name the host's `features` (`input` among
them, below) and carry the page's `locale`; list your own in `features` of your capability once you
implement one. `serve()` does the bookkeeping: `ctx.stdin`, `ctx.argv`, `ctx.options` (a value
for each option), `ctx.after`, `ctx.host.features`,
`ctx.host.kinds` (send a goals, image, formula or file kind only when it is listed) and
`ctx.host.locale`. The kit checks each addition you declare.

**Your titles in other languages** (D205, protocol §2). Ship a JSON file for each language and name it in
the manifest: `"l10n": { "de": { "path": "l10n/de.json" } }`. It holds the titles that a reader sees, by the ids of
the manifest: `{ "outputs": { "run": { "title": "Ausgabe" } }, "examples": { "world": "Welt" } }`. A page in German, Swiss
German too, fetches the file as it loads the package and shows its titles on the tabs, the fields and the
menus. A page in another language fetches nothing. What the file leaves out stays as the manifest has it. A
site may say other titles than yours. The build writes the hash, and the kit fails a file that names what the
manifest does not declare.

**Files beside the code** (D179, protocol §4.2). A page may put files beside the reader's code (a header, a
module, data). If your language can use one, read them where the code runs and in the language server, which
then does not mark the code that uses one, and say `"readsFiles": true` in the manifest. Without that word your language works
on one file, and a page that gives it more tells the site's author so in the console. With `serve()` the document each function gets, a run's too, has
`files` (`{ name, text }`), `firstLine`, `codeStart` and `codeEnd`. By hand, keep the last
`playground/documentContext` of each document and read it when its text comes and when it runs. Say what is wrong in a file at the place that names it, or
at `firstLine`, with the file's name first; answer a definition in a file with the file's URI. The kit asks for
an example with `files`, and for the option `documentContext`.

**Sessions** (D98, protocol §5.2). An output with `session: true` keeps an environment from one
run to the next, as a toplevel or a notebook does. A run that continues one carries
`produce.session`, an opaque name (`[A-Za-z0-9][\w.:-]{0,79}`; one that ends in `:foreign`
holds code from outside the page, apart from the page's own). The open document of a cell of a session
also holds what ran before it and the earlier cells of the session (D201), for hover, completion and
diagnostics. A run that shall leave them out, of an output that keeps a session or not, brings the text
to run as `textDocument.text`: evaluate that one where there is one (`serve()` gives it as
`ctx.document.text`). Make the environment on its first run; a run without a name, and every
`change` run, is fresh. `playground/reset { session? }` (answer `null`) forgets that session, or
every one when none is named or the params are absent; `playground/release { refs, sessions? }`
forgets the sessions no playground names any more. In TypeScript, `serve()` gives the run
`ctx.session` and the `document` text as `ctx.document`, and calls `reset(session?)` and
`release(refs, sessions)`. Keep the environments in a `Map` by name and run a session's runs one
after another. A result that must not depend on what the reader ran before belongs in
`depends-on` cells, which are deterministic and survive a restart; sessions are for exploration.
When a site is built, `paidia pages` runs a page's session once, its cells in the page's order
(D176); at a run whose `status` is `error` it ends, and the later cells get no results.

**Runs at the same time** (D183, protocol §5.2). The playgrounds of a page share your worker. While one
run waits for a timer, an `await` or the reader's line, the next one begins: from another
playground, another output, or a live output that an edit starts. Each must give what it gives alone.
So keep nothing about "the run" in one place for the whole worker: who prints, a patched `console`, an
interpreter's standard output, the reader's line. Either

- **give each run its own state**: an instance of the runtime, a `print` that belongs to the run; or
- **begin a run when the one before has ended**, where the runtime has one of something. `serve()` does
  this by itself (D184). Without it, keep a queue, begin no run that was stopped while it waited, and
  say that a run begins (protocol §4.4) at its turn only: its time counts from then.

Prefer the first: in a queue, one program that waits for its reader holds up every other playground.
Then say so, with the outputs whose runs each have their own state: `serve({ …, sideBySide: ["run"] })`.

| `sideBySide` | At once | In turn |
|---|---|---|
| absent | outputs that an edit or the page asks for (`change`, `demand`) | Run and the items' actions |
| a list | the outputs in it | all others, live ones too: give `[]` where every output uses the one runtime |

The kit sends runs at the same time and compares each with itself alone. It also says when the runs of a
program that waits go in turn.

**Input during a run** (D97, protocol §5.2). A program that reads its standard input while it
runs can ask the reader for each line. Where the host named the feature `input` at
`initialize`, send the request `playground/input { request, prompt? }` while the produce runs,
one at a time: `request` is the produce's id, the prompt at most 1000 characters. The answer is
`{ text }` (at most 65,536 characters) or `{ eof: true }`, the end of input. The host stops the
run's clock while the reader types, for at most ten minutes in all per run. Ask only when
`produce.stdin` is absent or empty: text in it is what the reader typed before Run, and the
program's whole input. In TypeScript, `ctx.input(prompt?)` does all of this: the next line without
its line feed, from `stdin` or the reader, or `null` at the end of input. A blocking read must not
block the worker: wrap it with JSPI (`new WebAssembly.Suspending(() => ctx.input())`, the entry in
`WebAssembly.promising`; Emscripten's `-sJSPI`). Declare `"features": ["input"]` and the probe
`jspi` on that variant, and give a variant without them after it, which reads `produce.stdin`:
the page then asks for the input before Run (for an output that `takes` `stdin`).

**Items** are typed: `text/x-ansi` (what a program prints, on stdout or stderr: pieces of one stream
read as one text, protocol §5.3), `text/plain` (a text of its own), `code` (highlighted by a
grammar), `tree`, `graph`, `table`, `diagnostics`, `verdicts` (each of these six is
`application/vnd.playground.<name>+json`), `image/svg+xml`, and `image/png`, `image/jpeg` and
`image/webp`, `application/mathml+xml`, `text/html`, a file for the reader and the steps of a run (both below). The host draws them in
the page's style. Prefer them to a renderer of your own. Say which part of the code a thing is
about, and the reader finds one from the other: `range` on a tree's or a graph's node, `mappings` on
code, `ranges` beside a table's `rows` (protocol §5.3). A verdict of a comparison has the two values in
`expected` and `got`, not a sentence in `message`: the page names the two in the reader's language. A test that
its author switched off is `{ name, ok: false, skipped: "<reason>" }`; one that a call skipped while it ran is not
(protocol §5.1).

**Images** (D168, protocol §5.3). Send a drawing as SVG: it can take the page's colours and stays
sharp at any size. Send pixels (a photograph, a plot of very many points, what an image library
wrote) as `{ base64, alt, width?, height? }`: the file in base64, never an address, which the page
would not load.

- `alt` says what the image shows, for readers who do not see it and for the page's text copies: take
  it from the program (a plot's title), else name what made it. `""` is for decoration only.
- An SVG says the same in a `<title>`, the first child of its root.
- `width` and `height` are the box in CSS pixels, both or neither. Without them it is the file's own
  size, so give them for an image drawn at twice the density, and for a JPEG that its EXIF data
  turns: the page reads the size before the turn, so the box would change when the image loads.
- A picture wider than its place is drawn as wide as that, with a button for its full size. For an SVG
  that is its root's `width`, else the width of its `viewBox`.
- Give the image a background of its own: dark lines on a transparent one cannot be read on a dark page.
- Send a still image. An animated PNG or WebP plays, and the reader cannot stop it.
- A page draws at most 64 Mi pixels in one image and 128 Mi in one output; the reader gets the `alt`
  of any other. Write a plot at the size it is read at.
- **Give the item a `text`** (D211, protocol §5.3), as any item whose kind is no text: what it says, in
  plain text. A host that does not know the kind shows it, a copy as text and a page without scripts
  have it, and so do kinds of your own where no renderer may run. An output that names an image kind in
  its `kinds` names `text/plain` too, so that an older host still has a kind for it.

**Formulas** (D194, protocol §5.3). A symbolic result reads best as a formula: send MathML as
`application/mathml+xml` with `{ mathml, alt }`. Many libraries write it (SymPy's
`mathml(e, printer="presentation")`, say). `alt` is what a reader who does not see the formula gets,
and a copy as text: the expression as the language prints it. The host takes MathML Core's elements
and shows `alt` for a formula that holds another; the kit says which.

**Web pages** (D202, protocol §5.3). Where the program is a page, or writes one, send it as
`text/html`: the whole document, as it is. It needs no renderer. Scripts in it do not run and nothing is
loaded, so put styles in the text and images in `data:` addresses. The host does the rest: a `<title>`
names it, a viewport tag gives the reader a slider for its width, and what moves gets a Pause button.
For a drawing alone, prefer SVG or an image: those have a text alternative and stand in the page itself.

**Moving pictures** (D203, protocol §5.2.2). A program that moves, such as an animation, a sort shown step by step or a
game, draws on a canvas for as long as it runs. A site turns this on (`sandbox.canvas`); everywhere else
the reader gets the first picture, as an image. Name `application/vnd.playground.canvas+json`, `image/png`
and `text/plain` in the output's `kinds`. In TypeScript:

```ts
const canvas = await ctx.canvas({ width: 400, height: 300, alt: "A pendulum", keys: true });
if (!canvas) return "ok"; // nothing draws here (Node.js): the words of `alt` were sent
canvas.listen((event) => { if (event.type === "key" && event.down) push(event.code); });
await canvas.animate((time) => draw(canvas.context, time)); // `false` from `draw` ends it
```

Bind it to what your language has: CodeWorld's `animationOf`, `big-bang`, a turtle. What to bind:

- **The next picture.** `animate` calls a function for each. A runtime whose program loops by itself wraps
  `canvas.frame()` in a blocking call, as `ctx.input`: it gives the time of the next picture, or `null` where
  no next one comes.
- **The time** is the one you are given, in milliseconds, never a clock of the runtime's: it stands still while the
  reader pauses the canvas or does not see it. A picture may be asked for again at the same time.
- **What to draw with.** `canvas.context` is a 2D context in units; `canvas.surface` is the
  `OffscreenCanvas` for a library. The whole of a picture is best drawn each time: when the reader's window
  changes, the canvas keeps the last one, scaled, and forgets its colours and font. With WebGL too the canvas keeps
  its picture until you clear it.
- **What the reader does.** Ask for `keys` or `pointer` only if the program reads them: the canvas then takes the
  focus. Tab and Escape never come.
- **The words.** `alt` says what the canvas shows and must not be empty: take it from the program (its title), and
  call `canvas.describe(words)` when what matters changes (a score, "sorted").
- **The colours.** `canvas.scheme` is `light` or `dark`, and may change. Draw a background of your own, or
  choose lines that can be read on both.
- **The end.** There is none: the run goes on until the program ends or the reader stops it. A program that
  draws nothing for the output's `timeoutMs` is ended as one that hangs.
- **Without a canvas** `canvas.live` is false and the first picture is the only one: a program that draws bit by bit (a turtle) draws
  all of it at once there.

**Files for the reader** (D194, protocol §5.3). A program that makes something to keep, such as a
data set, a generated source or a certificate, hands it over as a file: a name, its size and a
Download button in the output. In TypeScript, `ctx.file("results.csv", text)` sends one where it is
called (text, an `ArrayBuffer` or a `Uint8Array`, at most 9 MiB). For a program in your language,
offer what its own library has: a file it writes to the working directory, say. Send a small part of
the content as text too, for a reader who only reads. Check `ctx.host.kinds` as for an image.

**The steps of a run** (D198, protocol §5.3). A program that has run can send what it did, for the reader
to go through with a slider: a loop with its variables, a term reduced a rule at a time, the registers of a
program in assembly, a derivation. It is one item of the kind `application/vnd.playground.trace+json`: a list of
steps, each with the items to show (of any kind but a trace and a file), perhaps a `title` of a few words and the `range` of
the reader's code it is about, which the editor marks while the step is shown. Not to be confused with stepping
(`playground/step`, above), which has the language server check a proof sentence by sentence.

- **What to put in a step** is what the reader looks at: a table of the variables or registers (`columns: ["name",
  "value"]`, a row for each), a code item for a term or a stack, or a text. Send the whole state of each step, not
  what changed; a table in each step lets the reader see what moved.
- **Ranges are positions in the reader's document** (the range of the line being run, of the redex): take them from
  the document's text, as a node's range is taken. A step with no range marks nothing.
- **At most 1,000 steps**, 16 items each, 4 MiB of JSON between them. Send the first ones, and set
  `more: true` where the run has others; the page says that more steps were not sent. In TypeScript,
  `traceItem(steps, more?)` of `@paidia/worker` keeps what fits and sets `more` itself when it leaves steps out. Choose which steps to keep: the start of a run, or every
  n-th; a loop of a million rounds is not a trace.
- **A language written in Python, JavaScript or assembly** sends it as any item: the worker puts an item with
  `kind: "application/vnd.playground.trace+json"` and `data: { steps, more? }` among its items, each step
  `{ title?, range?, items }`. A tracing hook (`sys.settrace`, an interpreter's step function, an emulator's
  loop) collects the steps; one table of registers or variables per step, and the range of the line from the
  program's line table, make the usual trace. Check `ctx.host.kinds` as for an image, and send the final output as
  text too.
- **Copies as text** give each step in turn, so a trace reads in full without the slider.
- Declare the kind in the `kinds` of an output, with `text/plain` as for an image. To copy: the `trace`
  output of `templates/typescript/src/server.ts`, which declares it and whose handler collects the steps of a
  reduction and ends with `traceItem(steps, more)`.

**Outputs, parts and groups** (D174, protocol §5.1). None is called `all`, `none` or `shown`, words of the page. A site places each output where it wants, so
declare what you produce as separately as it can be read:

1. **A distinct result is an output of its own:** a verdict, a proof, the generated code. A reader
   may want one without the others, and each has its own title, triggers and state.
2. **What one run mixes is one output with `parts`:** what the program printed, its errors, its
   figures. The program runs once, the whole output keeps the order things happened in, and a page
   can show `run.figures` alone. Name them as the others do: `stdout`, `stderr`, `values`,
   `figures`, `problems`. Every kind the output lists is in one part.
3. **A `group` is an arrangement for convenience.** It shows whole outputs, at least two, and stands
   in the tabs in place of them, where the first of them stood. Declare one only where results of one
   press are read together and tabs would hide all but the first. Most packages need none: a
   program's output is that arrangement already, and alternatives (the output, the JavaScript it
   compiles to) read well as tabs.
   - A reader who sees the group sees all its outputs, so one that is produced on demand is produced
     as soon as the group shows, and again by its Run: leave a costly one out.
   - At most one output of a group has input fields (`takes`, `options`): a page draws the fields of
     one. The build and the kit refuse a second.

**Tests** (D193, protocol §5.1). An output that runs an exercise's tests declares `tests: true`, has the trigger `run`
and answers a verdict for each test, a skipped one too. The reader's Check runs it, Run does not, and the page knows whether the
exercise is passed. Show it with an example that has a `tests` file: the kit runs it as Check does, holds the example to
passing, and an empty program to not passing. Of the templates, the TypeScript one has such an output.

`parts` and `groups` change no message: your worker sends the items it would send without them.

**Stepping and goals** (D95, protocol §5.2.1). A language that checks its document a step at a
time (a sentence, a tactic), as a proof assistant does, answers `playground/step` with where the
checked text ends, says what it is still checking (`playground/checking`), hears the lines the
reader sees (`playground/viewRange`) and gives a tag's detail (`playground/inspect`). Its items
show goals (the kind `application/vnd.playground.goals+json`, each goal with the name the checker
gives it, if any) and `tags` on `text/plain` and `code` items: spans the reader points at, each by
an `id` of its item, which then needs an `id`.
Declare `steps`, `checking` and `inspect` in the `features` of the variants that have them (§3).
In TypeScript, `serve()` takes `step`, `inspect` and `viewRange` handlers and returns a
`Serving`, whose `checking(document, ranges)` sends what is still checked; the page draws the
Step controls (`toolbar="step-back step step-to"`).

A site can have the build write the states of a proof into its pages (D199, `paidia pages`,
[playgrounds.md](playgrounds.md#proof-states)). Nothing in the package changes, but it must
declare `steps` in a variant's `features`, answer `playground/step` for `to: "next"` from `from`
(none: the start), and have an output with `follow: "cursor"` that needs a position, which the build
produces at the end of each step. A proof that does not check must end a step, or that output, with an error:
that fails the build.

**In TypeScript**, `serve()` does all of this: you write the handlers
(`templates/typescript/src/server.ts`). It checks each answer and each emitted item against
the protocol's limits (the `MAX_*` of `@paidia/protocol`) and ends a run that breaks one with an
error that names the bound. Import it from `@paidia/worker`, and the protocol's
types from `@paidia/protocol`: npm packages, installed as
[frameworks.md](frameworks.md#installing-from-the-nix-store) says.

- `diagnose`, `hover` and `completion` answer the editor; `produce` has one function per
  output; `action` and `release` serve items with `ref` and `actions`; `reset` and `release`
  forget sessions (above). An error that `diagnose` throws, or a list of it that does not fit the
  protocol, is shown as one diagnostic, "The checker failed", and the kit fails on it.
- **A check that takes longer than a key** sets `diagnoseAfter: 250`: a changed text is checked once the reader has
  stopped typing for that many ms, and only the last one. A document that opens is checked at once. `diagnose(document, signal)`
  gets a signal that is aborted when a newer text comes: call `signal.throwIfAborted()` once your compiler is
  free, if it does one thing at a time.
- What else the editor asks (inlay hints, signature help, definition, semantic tokens) goes in
  `requests`, by LSP's method: `"textDocument/definition": (params, signal, document) => …`, the
  document as the other functions get it. Parameters and answer are typed, and checked by the table of
  methods: an answer that does not fit is an error on the console that names the place, and the reader sees
  nothing. A handler turns its own capability on. `capabilities` has the rest: trigger characters, the
  legend that semantic tokens need, the schemes of a library's files. A definition in a library opens in the page if you give the
  file's text. A completion may bring the import its name needs, and put the cursor where the reader goes on: a
  function as `` { label: "print", insertText: "print($1)", insertTextFormat: 2 } ``
  (`docs/protocol.md` §4.1.1).
- Positions are LSP's: a line, and a count of UTF-16 units in it. `offsetAt(text, position)` and
  `positionAt(text, offset)` of `@paidia/protocol` go between them and offsets. For a compiler that counts
  bytes, `positionAt(text, offset, { unit: "utf-8" })`.
- A language server that exists already can run in the worker behind an adapter of yours. If it wants names of
  its own for documents, `renameUris(message, rename)` of `@paidia/protocol` puts them in, and takes them out
  of what it answers.
- A produce function gets the `document` (its `text` is what to run), the `trigger`, `range`, `tests` and `args`,
  sends what the program prints with `print(stream, text)`, a file with `file(name, content)` and
  any other item with `emit(items)`, announces steps with `step(name)`, and sees a cancel on
  `signal`. It returns a status, or a status and items.
- **What a program prints goes through `ctx.print("stdout", text)`** (or `"stderr"`), at each
  write, as it comes. Keep no buffer, set no timer, and do not wait for whole lines: the first
  writes are sent at once, so a program that prints and then hangs has shown its last lines, and
  a program that prints much is sent in one message each 40 ms, however fast it writes. The page
  shows one text, wherever the writes were cut. The items a run returns come after those.
- **`print` and `emit` give `false` once the run is over**: after Stop, past the most a run may send, after
  an item that does not fit. They never throw, as a runtime that is left in the middle of a write may not
  run again. End the program at `false`. A system call that writes answers `EPIPE`, as for a closed pipe; a
  callback that may throw throws. A program that prints on has a second, then the worker is restarted,
  and with it whatever another playground runs there (`docs/protocol.md` §4.4).
- Each `emit` is one message, or several for a text too long for one: past 1000 a second for a
  run they wait, and past 16 MiB waiting the run fails. So does a run of more than 20,000
  items, 524,288 lines or 32 Mi characters in all, replaced items counted too (`docs/protocol.md` §4.5). What a program
  prints on one stream is few items; one that writes to stdout and stderr in turn, line by line,
  has an item for each line, and fails after 20,000.

**What `@paidia/protocol` gives** a worker without `serve()`, or a tool that reads what a package says:

| Name | For |
|---|---|
| `METHOD`, `PROTOCOL_VERSION`, `ErrorCodes` | the names of the methods, with their limits; the version to answer at `initialize`; the codes of an error answer |
| `ProduceParams`, `ItemsParams`, `ProgressParams`, `InspectParams`, `StepParams`, `StepResult`, `CheckingParams`, `ViewRangeParams`, … | the types of what each method carries (`docs/protocol.md` §4 and §5.2) |
| `KINDS`, `GOALS_KIND`, `TRACE_KIND`, `CANVAS_KIND` | the kinds of items a page knows, and the names of three: the goals of a proof (`Goals`), the steps of a run (`Trace`), a canvas (`CanvasData`, which the page makes) |
| `checkItem(value)`, `validateItems(list)` | whether an item is one that a page shows, and what is wrong with it |
| `parseAnsi(text)` | a terminal's text as runs with their style, as the page reads it |
| `encodeFrame(message)`, `FrameDecoder` | the framing of LSP over a pipe (`Content-Length: …`), for a server behind an adapter. The decoder throws a `FramingError` for bytes that are none |
| `manifestSchema` with `validate(schema, value)` and `formatIssues(issues)` | whether a manifest is one, and its faults as text |
| `validateIndex(value)` | the `index.json` of a built directory, or an error |

**In another language**, write a function `handle(message: string)` and a JavaScript
glue of a few lines:

```js
self.addEventListener("message", (e) => instance.handle(e.data));
// and from your code: self.postMessage(responseString)
```

- Rust: `templates/rust`. `Worker::handle(&mut self, message: &str) -> Vec<String>`
  returns the messages to post, so the server has no I/O and `cargo test` drives it;
  `glue.js` posts them.
- OCaml: js_of_ocaml's `Worker.set_onmessage` and `Worker.post_message`, so the OCaml code
  handles the messages itself (`languages/ocaml/lsp/lsp.ml` in `paidia-dev/languages`), or
  `Js.export` and a glue.
- Haskell: `foreign export javascript "handleMessage"` with GHC's JSFFI; Koka's server, in
  `paidia-dev/languages`, exports the same name.

What a program prints, sent by hand: a `text/x-ansi` item at each write while a run has made few
(`serve()` counts 500), then the writes gathered into one message each 40 ms. Look at the clock at
each write, since no timer runs in a worker that computes, and set a timer for the rest. Send
what waits before any other item, a question to the reader and the answer.

## 3. Your files

Before your entry runs, the frame's bootstrap gives the worker its world:
- `fetch("path/in/package")` answers your package's files, and only those.
- `self.playground.url(path)` is a `blob:` URL of a file, for a loader that wants a URL.
- `new Worker(url)` and `import(url)` take a `blob:` URL: that one, or one you make with
  `URL.createObjectURL(new Blob([code], { type: "text/javascript" }))`. The type is needed for `import()`. A worker you
  start has no `self.playground`: send it what it needs. A module worker (`{ type: "module" }`) starts only in a
  variant that `requires` `threads`. All of this is the same under Node.js, in the kit and on a remote: write no branch for it.
- `self.playground.starting(promise)` holds readiness, if your loader finishes
  asynchronously. In TypeScript, `serve()` does it for a promise of your server:

  ```ts
  serve(start());
  async function start(): Promise<Server> {
    const { instance } = await WebAssembly.instantiateStreaming(fetch("compiler.wasm"));
    return { name: "toy", diagnose: (document) => check(instance, document.text) };
  }
  ```

`@paidia/worker` declares `self.playground` with its types (`World`), so no cast is needed.

**A large file that few programs need** (a part of the standard library, a macro's compiler) can come
later: list it as `{ "path": "lib/net.pack", "lazy": true }` in `source.json`, and leave the worker's
`fetch("lib/net.pack")` where it is needed. The page downloads it at the first `fetch`, once, and
shows that. Run's label no longer counts it.

- Find out what the program needs before a compiler that reads synchronously starts, from its
  imports, say.
- Keep no promise that was rejected, as in a cache of loaded files: the reader's next run should ask again.
- `importScripts`, `playground.url` and `new Worker` need the file there: `await fetch(path)` first.
- `paidia check` prints what is downloaded at the start and what is lazy, and gives a worker a lazy file only
  when it asks. The echo package (`packages/conformance/fixtures/echo/server.js`) has a small one.

[protocol.md](protocol.md#31-the-workers-world) has the rest (§3.1, "Lazy files").

`self.location` is a `blob:` URL. Never build a file's URL from it.

## 4. A grammar

A TextMate grammar colours your code everywhere: the editor before anything loads, static
pages (Shiki), apps, and VS Code. Use the conventional scope names (`keyword.control`,
`keyword.operator`, `string.quoted`, `comment.line`, `entity.name.function`,
`variable.parameter.function`). A parameter is `variable.parameter.function`: the host colours
that, and not the shorter `variable.parameter`.

**No `markup.*` scopes.** A theme gives `markup.underline`, `markup.italic` and `markup.inserted`
the styles of prose (underline, italics, strings, diff colours). A grammar that borrows them to
get a colour makes parameters look like strings in italics. The kit warns of every `markup.*`
scope.

Regular expressions must work under Shiki's JavaScript engine. The kit checks every rule and
tokenizes every example.

**Compiled grammars.** A page translates each rule's Oniguruma pattern to JavaScript before it
can colour anything, with a 17.8 kB translator. `paidia package` does it once and writes
`<name>.tmLanguage.compiled.json` beside `<name>.tmLanguage.json`: the grammar with its
patterns translated, listed as `grammar.compiled`. A page fetches that file in place of the
grammar, as data, and downloads no translator.
It keeps the file only where the tokens of your examples and sample files equal the
translated grammar's. When it cannot, it prints a line and ships the grammar alone, which still
works:

```
my-language.tmLanguage.json: not compiled, shipped as source only: the pattern "(?:\\G|^)…" needs the translator's own RegExp (strategy: a \G inside an alternative, say), which is not data
```

An `end` or `while` that refers to what `begin` matched (`\1`) compiles. A `\G` inside an
alternative does not: put it first, or in a rule of its own, where the language allows.
`--no-compile-grammar` leaves the form out. `paidia check` fails one that is stale or differs.

### How it is typed

`editor` in the manifest says how the language is typed: `comments` (`{ "line": "#" }`, a pair in `block`),
`brackets` (pairs: `[["(", ")"], ["{", "}"]]`), `quotes` (the characters that close what they open, of ASCII: another,
such as `„`, does nothing; without it `"` alone, so list `'` only where a string has it, and not where it is a type
variable or a list's quote),
`indentAfter` (the ends of a line after which the next one is indented: `[":"]`) and `indentUnit`.

| What the reader does | What the editor does with it |
|---|---|
| Ctrl/⌘+/ | comments the selected lines with `comments.line`, else with `comments.block`, or takes the marks away |
| types an opening bracket or a quote | puts its partner after the cursor, if the bracket is a single character |
| Enter after a line that leaves a bracket open, or ends in a text of `indentAfter` | indents by one `indentUnit` more than that line, however many brackets are open; a bracket or a text that starts with a letter counts as a whole word, and a comment after it is passed over. A bracket in a string or a comment does not count, nor one that is a character (`'('`), which the grammar's scope `constant.character` says |
| Enter after a line that closes a bracket of an earlier line | goes back to where that earlier line starts, or stays a step further in while another bracket of it is open |
| types a closing bracket first on a line | moves the line back to where the line of its opening bracket starts, if the bracket is a single character (`end` moves nothing) |

The plain text field (`editor="plain"`) uses `indentUnit` alone, and Enter keeps the line's indent there.

### Word characters

`editor.wordChars` in the manifest lists the characters a word has besides letters, digits and
`_`: Koka's `-'?`, OCaml's `'`. The word at the cursor, which completion filters by, and word
motions (Ctrl+arrow, double click) then treat `foo-bar` or `x'` as one word. Without it,
completing `foo-ba` offers nothing for `foo-bar`, because the word under the cursor is `ba`.
Give only the characters an identifier really has: letters, digits, `_` and whitespace are not
allowed. The kit's `wordCompletion` option checks it (below).

## 5. Build it and check it

Build the workers as your project builds anything: `templates/typescript/build.ts` bundles
the server into one classic script with Vite, and `templates/rust/build.ts` runs cargo and wasm-bindgen
and collects the licences of the crates.
Put the scripts, the grammar, the examples and `source.json` in one directory, `build/` say. Then:

```sh
paidia package build dist   # dist/ is the package: the files and manifest.json
paidia check dist kit.json
```

`paidia` is the command of the npm package `@paidia/core`
([frameworks.md](frameworks.md#the-npm-packages) says how to install it). `package` checks `source.json`
before it reads a file and names what is wrong: with
`"$schema": "https://paidia-dev.github.io/schemas/source.v1.json"` as its first key, your editor does so as
you type. `dist/` is new or empty, or it holds a package, and then `package` replaces everything in it once
the new package is whole: a build that fails leaves the old one. Any other directory it refuses. A `.git` in
`dist/` stays, for those who keep the package in a repository.
`kit.json` holds the kit's options (below).

### With Nix

`lib.mkLanguage` runs the same code, and gives the same directory. A package references no store path (a copy of the built directory then moves nothing else), and
`lib.mkLanguage` fails the build if one does. Set `resolve: { preserveSymlinks: true }` in a Vite
build, whose module comments name the store path that `node_modules` links to, and pass
`lib.rustRemapFlags { toolchain, cargoVendorDir }` as `CARGO_BUILD_RUSTFLAGS` in a Rust build,
whose panic locations name the toolchain and the vendored crates (D74).
In your project's flake, with this repository as an input `paidia` (a template's `flake.nix` is this in full):

```nix
packages.my-language = inputs.paidia.lib.mkLanguage pkgs {
  src = myWorkers;                       # a derivation with the files source.json lists
  source = lib.importJSON ./playground/source.json;
};
checks.my-language-playground = inputs.paidia.lib.checkLanguage pkgs
  config.packages.my-language {
    diagnostic.text = "an erroneous program";
    invalid.text = "a program that does not parse";
    hover = { text = "a program"; line = 0; character = 4; contains = "its type"; };
    completion = { text = "pre"; line = 0; character = 3; label = "prelude"; };
  };
```

`id` gives the package another id than `source`'s, `partBytes` another size of parts, and
`compileGrammar = false` leaves the compiled grammar out; `nodeModules` is where Shiki, which compiles it,
comes from (by default this flake's own). To offer the package to other flakes as a module, see "From your
project's flake" below (`lib.mkLanguageModule`, `lib.checkFlakeModule`).

### The conformance kit

`checkLanguage` runs the conformance kit under Node.js; `paidia check <package-dir>
[options.json]` runs it on a built package, with the same options as JSON. `lib.checkLanguageRemote`
and `paidia check <package-dir> --engines <dir>` run the same checks with every worker hosted
by a remote (`docs/protocol.md` §8); `--remote <url>` does it against a remote that is running.
An option the kit does not know, or one of the wrong shape, is refused: `checkPackage` throws a
`TypeError` naming it, and `paidia check` exits 2. A key of the manifest that no host reads is a warning,
which names the key it was likely meant to be; in `source.json` it is an error, before any file is read.

The kit and `startPackage` run a package with the rights of whoever starts them. They are no sandbox: do not run them on
a package you do not trust.

It checks:

- the manifest, the files, the `l10n` files and the grammar (a warning for each `markup.*`
  scope);
- `initialize`;
- diagnostics, hover and completion, and with their options inlay hints, signature help,
  definition and word completion;
- the same features again through the host's language-server session, on workers it initializes
  as a page does (the host's features, a locale), which must name the same features as to the
  kit's client (checks named `session …`);
- every output on every example, once for each trigger it declares, with the example's hidden
  parts composed as a host does; the text of the outputs Run produces against the example's
  `expected` text, for all that Run gives or for each output;
- what an output with `tests` answers: every example's tests pass, an empty program does not, and without tests
  there is no verdict;
- each addition an output declares, on the first example: `takes` with a line of input and an
  argument, each value of each option, `session` (two sessions, a reset, a release), `follow` at
  two carets;
- with `invalid`, that each `change` output answers a document it cannot be produced from with
  status `error` and its reason (protocol §5.2);
- Stop: a cancelled run is answered, and the first example runs after it; with `endless`, the same of a
  program that prints and has no end;
- that the worker requested nothing outside its files;
- for a package with a worker that does not serve `outputs`, the workers that do started alone:
  the first example's outputs answer and Run prints what the example expects (`outputs alone`);
- for a package that declares `steps`, `checking`, `inspect` or `viewRange` (D95), as a host that
  renders every kind: the features agree, steps on the first example, `checking`, the lines in
  view, and a tag's detail on the first tagged item of any example, at its end or, for an output
  that needs a place, at the end of its lines (checks named `steps: …`);
- that runs at the same time do not mix (`runs together`, §2): two examples, another output, the example
  that waits longest twice, one that asks for a line twice, a button of an item and a run that is
  stopped, all sent at once, then, where something waits, in the opposite order. Each must give the status, the text of each
  stream and the items it gives alone. The kit types a line only once nothing else moves. A run may wait
  for its turn; the kit's patience is for the time in which no run says anything. Where no example
  waits or asks, the check passes and says `not proved`: give a program that waits as the option `waits`.

It runs these checks once for each variant, by index as `startPackage`'s `variant` counts them,
each named by its workers' runtimes (`server:js`; with its index after a variant of the same
name, `server:js#1`). A variant whose probes this Node.js lacks is skipped, with the probes it
lacks. Every variant that ran after the first must answer as the first did: the same
`serverInfo` at `initialize` (the language and its version) and, on each example, what Run shows
and its statuses (`server:js#1: as server:js`).

| Option | Needs | Passes when |
|---|---|---|
| `diagnostic` | `text` | the server reports at least one diagnostic: the first list it publishes, or, for a variant that declares `checking` (the kit names it), the last one once a `playground/checking` says nothing is left to check |
| `invalid` | `text` | every `change` output answers it with `error` and items. Usually the same text as `diagnostic.text`: a document the package cannot parse. |
| `hover` | `text`, `line`, `character`, `contains` | the hover's **plain text** (fences removed) contains `contains` |
| `completion` | `text`, `line`, `character`, `label` | the completion list has an item `label`, and no snippet in it has a place that never closes. `${1:x}` in an item that is plain text is a warning |
| `inlayHints` | `text`, `range?`, `contains` | a hint's label contains `contains` |
| `signatureHelp` | `text`, `line`, `character`, `contains` | a signature's label contains `contains` |
| `definition` | `text`, `line`, `character`, `target?` | the server gives a place, starting at `target` (`{ line, character? }`) if given |
| `wordCompletion` | `text`, `line`, `character`, `label` | the manifest has `editor.wordChars`, `label` has one of them, and completion offers `label` |
| `documentContext` | `text`, `files` (`{ name, text }[]`), `setup?`, `prelude?` | `text` uses the files, after the hidden parts. The kit tells it three times, the text unchanged: with another file in place of these the server reports an error, with them none, with no file one again, and none in a hidden line. For a language that `readsFiles`: without the option the kit says that it is not proved, and with it the manifest must say the word |
| `input` | a list of lines | each `playground/input` names a running produce and fits the row; the kit names the host feature `input` and answers the lines in turn, then the end of input. Without it a worker reads `stdin`. |
| `waits` | `text` | the program prints, waits (a timer, an `await`) and prints again, and two of it at the same time each give what one gives alone. For a language that can wait and has no example that does |
| `endless` | `text` | the program prints and has no end. The kit stops it once it printed; the first example must then run in the same worker, also after a program so fast that it met the bound on output (§2) first. A worker that computes on is no failure: the kit says that a host restarts it |

An example in the manifest takes `expected` (a file with all that Run prints, or `{ <output id>: path }`,
a file for each output, of any trigger; each as `itemsToText` prints it, protocol §5.3), `status`, the hidden parts `setup`, `prelude` and `tests`, the files
beside its code (`files`, a list of `{ path, source }`: its name there, the package's file), and the
input it runs with: `stdin` (a file's path) and `argv` (a list of strings). A page's menu of examples
offers those that need nothing beside their code, and those with a `stdin` where the page has the
input field; one with files, arguments, hidden parts or tests is for the kit, and for a page that
gives those itself. Name what the example needs: without it the menu offers one that fails. The kit composes the
document (`composeDocument`), tells the workers its files and where its code starts, and sends with each run
its tests, the input an output takes and the default of each option, so an example is checked as a page would run it. It compares
the status with `status` (`ok` if absent) for every example, also one with no expected text.

`paidia check <package-dir> --update <examples-dir>` writes the `expected` files it would compare
into `<examples-dir>`, named relative to their example's
directory, instead of comparing them. Review the diff, then commit. A new example starts so: until its file is
there, the check `expected files` fails and names this command, and everything else is checked. In a flake, run it from an app
(`nix run .#<id>-expected`), never as a check.

### A language's own checks

A behaviour the kit does not check (a limit, an input, a language's own output) gets a check of
its own: a Node.js script, run by a flake check on the built package. `@paidia/core/conformance`
starts the package's workers as a page does, in the world the sandbox frame gives them, and
follows semver:

```ts
import assert from "node:assert/strict";
import { hoverText, startPackage } from "@paidia/core/conformance";

const pkg = await startPackage(process.argv[2]); // the built package's directory
try {
  const { status, stdout } = await pkg.run("print(input())", { stdin: "hi\n" });
  assert.deepEqual([status, stdout], ["ok", "hi\n"]);
  // A run past its limit rejects, with what it printed until then.
  await assert.rejects(pkg.run('print("a")\nwhile True: pass', { timeoutMs: 1000 }), (error) => {
    assert.deepEqual([error.code, error.shown.stdout], ["timeout", "a\n"]);
    return true;
  });
  const uri = pkg.open('print("hi")');
  const hover = (await pkg.request("textDocument/hover", {
    textDocument: { uri },
    position: { line: 0, character: 1 },
  })) as { contents: unknown } | null;
  assert.match(hoverText(hover?.contents), /print/);
} finally {
  await pkg.close();
}
```

A package that runs on a remote is checked through one on this machine, over what `paidia engines` wrote:

```js
import assert from "node:assert/strict";
import { startPackage } from "@paidia/core/conformance";
import { startEngineServer } from "@paidia/remote/testing";

const [dir, engines] = process.argv.slice(2); // the built package, and what `paidia engines` wrote
const server = await startEngineServer({ engines: [engines] });
const pkg = await startPackage(dir, { remote: { url: server.url, ticket: () => server.ticket() } });
try {
  assert.equal((await pkg.run("1\n2")).stdout, "3\n");
} finally {
  await pkg.close();
  await server.close();
}
```

| Name | What |
|---|---|
| `startPackage(dir, { variant?, roles?, locale?, timeoutMs?, remote?, features? })` | starts the workers of the package in `dir` and initializes them; `variant` runs that variant whatever this Node.js lacks, and rejects if it does not start (by default the first whose requirements hold, as in Node's worker threads, where `threads` does, and whose probes pass, with the page's fallback); `remote` (`{ url, ticket? }`, as the kit's) runs every worker through that remote instead (a loopback one over an engines directory: `startEngineServer` of `@paidia/remote/testing`, `{ url, ticket: () => server.ticket() }`); a worker with no browser variant runs only so; `features` names the host features a page would and serves them: `checking: true` (`playground/checking`: `pkg.diagnostics` waits while a variant that declares `checking`, or a remote-only worker whose `remote.features` does, says it has ranges left) and `input: [lines]` (each `playground/input` answered with the next line of the one list, shared by every run, then the end of input); without it the host names none |
| `pkg.run(text, { output?, stdin?, argv?, options?, files?, tests?, session?, firstLine?, timeoutMs?, signal?, … })` | runs a text as a document of its own and closes that; resolves `{ status, stdout, stderr, diagnostics, verdicts, items }`, the two streams as plain text. `output` is by default the first that Run starts, and with `tests` the first that answers tests. `firstLine` says how many lines at the start are the page's own |
| `pkg.open(text, { uri?, context? })` | opens a document and returns its URI; under a URI already open, replaces its text; `context` is what goes with it (`{ files, firstLine, codeStart, afterLength }`) |
| `pkg.produce(params, { timeoutMs?, signal?, onItems?, onStep? })`, `pkg.action(…)` | a run, with the page's limit (the output's `timeoutMs`, for each step the worker names) and its restart after a timeout; resolves `{ status, items }`, the streamed items first. One that fails rejects (a `RunError`), and so does `pkg.run`: `error.shown` has what it showed until then, by the names of `pkg.run`. One that `signal` aborts rejects with the signal's own reason, which has no `shown` |
| `pkg.diagnostics(uri)` | the diagnostics published since the document was opened, or the next; with `features: { checking: true }` and a variant that declares `checking`, those published once the worker said nothing is left to check |
| `pkg.unchecked(uri)` | whether the worker's last `playground/checking` of the document names ranges left: what `diagnostics` waits for there. After a `timeout` it tells a worker that still checks from one that published nothing |
| `pkg.request(method, params, { timeoutMs? })`, `pkg.notify`, `pkg.onNotification` | any other message, by its JSON-RPC method; answers are not checked |
| `pkg.manifest`, `pkg.variant`, `pkg.initialized`, `pkg.close()` | the checked manifest, the variant that runs, the answer to `initialize`; `close()` stops the workers |
| `pkg.restarts` | a number that grows each time the workers stopped by themselves (a run past its limit, a crash): what runs left in a session is gone then |
| `itemsToText(items)`, `hoverText(contents)` | what a run prints, as an example's `expected` has it; a hover's plain text |
| `RpcError` | a worker's error answer (`code`, `message`, `data`), made as `@paidia/worker`'s is, `new RpcError(code, message, data?)`; a run or request past its limit rejects with the page's `PlaygroundError` (`@paidia/protocol`), `code` `timeout`, with `output`, `step` and `ms`; a run that prints too much, `code` `output-too-long` |
| `checkPackage(dir, options)` | the conformance kit itself, as `paidia check` runs it: a list of findings |

### Publish it

A language is published as an npm package. Any site can take it from there, whether it is built with Nix, with
npm or by hand:

```sh
paidia package build npm --npm @me/my-language
npm publish ./npm --access public
```

The name is yours to choose, in your npm scope or a free one. The version is the `version` of
`source.json`; `--npm @me/my-language@1.2.1` says another. The directory holds `package.json` with your
`license`, a README and `cdn/`, which has everything a page fetches. The command writes these three again
over their earlier build, and refuses a directory that holds anything else beside them (a `.git` stays). In
a flake it is `lib.mkLanguageNpm pkgs { package; name; }`. Now a site uses it in one of these ways (§6):

- it installs the package and builds it in: `paidia site public/paidia node_modules/@me/my-language`;
- it has no build, and loads the package from a CDN that mirrors npm, checked by a hash
  ([sites.md](sites.md#from-a-cdn-with-no-build));
- its flake takes your flake's package, or your module.

## 6. Put it on a site

With the command, from built packages and from npm packages, side by side
([building.md](building.md#with-the-paidia-command)):

```sh
paidia site public/paidia --base /paidia/ dist node_modules/@someone/their-language
```

A site whose flake imports `flakeModules.default`:

```nix
perSystem = { inputs', ... }: {
  paidia.languages.my-language.package = inputs'.my-language.packages.my-language;
};
```

The flake that builds the language can also show it, in the same `perSystem`:

```nix
perSystem = { config, pkgs, ... }: {
  packages.my-language = inputs.paidia.lib.mkLanguage pkgs { /* §5 */ };
  paidia.languages.my-language.package = config.packages.my-language;
};
```

On a page:

```html
<paidia-playground language="my-language">your example</paidia-playground>
```

`paidia.languages.<name>` is one language of the directory: `package` (a package from
`lib.mkLanguage` or another flake) or `engine` (an entry of `paidia.engines`, below; by default
the name itself, with its arguments); `enable` is on when either is set. `packages.playgrounds` is the directory and
`checks.playgrounds` checks it: it builds, its index lists a valid manifest for each
package, every blob is there, and no id or alias names two. The directory holds each file as
`blobs/<sha256>.<ext>` and no base; `paidia.site` (a built site) adds
`checks.playgrounds-site`, which verifies the site's headers as its host serves them
(`lib.checkSite`, docs/hosts.md).

### From your project's flake

A project that makes a language, or a library for a built-in one, exports a flake-parts
module; a site imports it beside `flakeModules.default`, and gets the language without
naming its package.

```nix
# The project's flake: the module for a language of its own...
flake.flakeModules.paidia = inputs.paidia.lib.mkLanguageModule {
  id = "my-language";
  package = pkgs: self.packages.${pkgs.stdenv.hostPlatform.system}.my-language;
};
# ...and a check that a site importing it gets a package that passes the kit.
perSystem = { pkgs, ... }: {
  checks.my-language-module = inputs.paidia.lib.checkFlakeModule pkgs {
    module = self.flakeModules.paidia;
    id = "my-language";
  };
};
```

`package` is a package, `pkgs: package` or `{ <system> = package; }`. A module that adds
a library to an engine of `paidia-dev/languages` sets `paidia.languages.ocaml.libraries` itself, from
`withSystem` (the project's own, so the exported module reaches the project's packages from
the site's flake):

```nix
{ withSystem, ... }:
{
  flake.flakeModules.paidia-library = {
    perSystem = { system, ... }: {
      paidia.languages.ocaml.libraries =
        [ (withSystem system ({ config, ... }: config.packages.my-library)) ];
    };
  };
}
```

```nix
# The site's flake.
imports = [
  inputs.paidia.flakeModules.default
  inputs.my-project.flakeModules.paidia
];
perSystem.paidia.languages.ocaml = { enable = true; libraries = [ /* the site's own */ ]; };
```

### Engines

An **engine** is `pkgs: args: package`: the function that builds a package from arguments such as
`id`, `name`, `aliases`, `libraries` and `sources`. A flake that offers languages exports its
engines (`lib.mkEngine` makes one) and sets the registry of the module,
`perSystem.paidia.engines`, which is empty by default; `paidia.languages.<name>` then
builds `engine` (by default the name) from the registry with the arguments given. Several
packages from one engine, each under its own id, name and aliases, are several attributes of
`languages` with the same `engine`. Contributions to one language from several modules merge: a
list concatenates and an attribute set joins by name (two modules that set the same name, or the
same argument that is not a collection, are an error). `lib.renamePackage pkgs package { id;
name ? …; aliases ? [ ]; }` renames any package: it links the files and writes a new manifest,
whose `languageId` keeps the id the language server knows the language by.

`paidia-dev/languages` is such a flake, with its engines and what each takes.

### A site's own npm build

A site built with npm (Astro, say) that takes a commit of the framework which no release has installs
the npm packages of that commit from the store: the core, the framework packages it uses, and the two
scoped packages the core depends on.<!-- unpublished --> Until the first release, that is every site: none of
them is on npm's registry yet.<!-- /unpublished --> They are `"@paidia/core": "file:.paidia-core"`, a framework's package such as
`"@paidia/astro": "file:.paidia-astro"`, `"@paidia/protocol": "file:.paidia-protocol"` and
`"@paidia/worker": "file:.paidia-worker"` in its `package.json`, and in the flake

```nix
nodeModules = inputs.paidia.lib.mkNodeModules pkgs { npmRoot = ./.; };
```

where `npmRoot` holds the site's `package.json` and `package-lock.json`. `lib.npmOverrides
pkgs` is `{ packageSourceOverrides; env; }` for nixpkgs' `importNpmLock`, if the site builds
`node_modules` itself: it replaces the lock's `node_modules/@paidia/core` by the `npm pack`
tarball of `packages.npm-core`, and each other `node_modules/@paidia/<name>` the lock names by
that of `packages.npm-<name>` (D82, D148): the files of `packages.npm-tarballs`, without the documents that
the core and the worker package carry there (D150). The install
unpacks each into `node_modules` (a link into the store would find no `node_modules` for the
package's own imports); `env` is empty, to pass on as `derivationArgs.env`.
`lib.npmWorkerOverrides pkgs` installs `@paidia/protocol` and `@paidia/worker` alone, and so does
`lib.mkNodeModules pkgs { npmRoot; core = false; }`, from a lock that may name `@paidia/core` too: build the
`node_modules` that bundles a language's workers with it and a framework change to the UI leaves the language's derivation,
and its binary-cache entry, as it was (docs/plan.md D77, D82).
`lib.checkLanguageInputs pkgs [ package… ]` is the check that a package reaches no other framework
file. To refresh the lock, link each package the site names to `.paidia-<name>`
(`nix build .#npm-core --out-link .paidia-core`, and so `.#npm-astro`, `.#npm-protocol`,
`.#npm-worker`) and run `npm install --install-links=false`,
then `npm install --install-links=true` (the lock only): the first reads the linked packages
again, which a plain `npm install` does not, and the second writes their entries back as copies,
which `lib.npmOverrides` replaces. The links are build inputs, not source: put them in the
ignore lists of the site's linters, formatters and version control (Biome: `"!!.paidia*"` in
`files.includes`; `tsconfig.json`: `"exclude": [".paidia*"]`).

## 7. A toolchain that runs on a remote

Some toolchains cannot run in a browser or are too big to download: a prover with its libraries,
a native compiler. A site that operates a remote (`docs/remote.md`) can run such a package's
workers there. The page's code, the wire and the outputs are the same; the worker is a process in
a jail. `templates/native/` is the example: the λ-calculus as a command-line tool (`lambda check`, `lambda run`), the Rust template's crate built for the host. It stands for a compiler a site cannot port, and its `flake.nix` is a whole project with the commands below.

A **native package** has no browser variant. Its worker declares `remote` and is started by a command that `lib.mkLanguage`'s
`remote.<worker>` gives, in one of three ways:

- **`exec`** for a compiler or an interpreter: commands that run the code, whose text, errors and pictures the page shows. No worker
  to write.
- **`lsp`** for an existing language server: hover, completion and its diagnostics.
- **`command`** for a worker of your own, where the page should show more: the steps of a run, tables, an answer while the
  reader types, a session.

A package may have a worker of each, such as one with `lsp` that serves `["lsp"]` and one with `exec` that serves `["outputs"]`.

The package holds only a hash of the command, because the command names store paths and a package may not (D74). The command itself
is beside it, in `passthru.native`, and `lib.mkRemoteEngines` gives a remote both.

### Commands: `exec`

```nix
{
  pkgs,
  paidia,
  myTool,
}:
let
  my-language = paidia.lib.mkLanguage pkgs {
    src = ./playground; # source.json, the grammar and the examples
    source = pkgs.lib.importJSON ./playground/source.json;
    remote.exec = {
      exec = {
        file = "main.src"; # the code is saved as this, in a directory of each run's own
        steps = [
          {
            name = "build";
            argv = [
              "${myTool}/bin/mytool"
              "check"
              "{file}"
            ];
            diagnostics = true; # `main.src:3:5: error: …` is drawn on the code
          }
          {
            name = "run";
            argv = [
              "${myTool}/bin/mytool"
              "run"
              "{file}"
            ];
            shows = [ "*.svg" ]; # pictures that the program leaves in its directory
          }
        ];
        check = "build"; # runs while the reader types, so it must not run the program
      };
      limits.memoryMiB = 256;
    };
  };
in
{
  packages = { inherit my-language; };
  checks.my-language = paidia.lib.checkLanguageRemote pkgs my-language {
    diagnostic.text = "1\ntwo";
    documentContext = {
      text = "include lib/two.src";
      files = [
        {
          name = "lib/two.src";
          text = "2";
        }
      ];
    };
    endless.text = "endless";
  };
}
```

In `source.json` the worker is `{ "id": "exec", "serves": ["lsp", "outputs"], "variants": [], "remote": { "startMs": 5000 } }`; `startMs` is
the page's patience with a cold start.

- **A step** is a command, an argument vector without a shell. Each run starts in a new directory that holds the code, saved as `file`, and the files
  beside it (say `readsFiles` in the manifest if your tool reads them), and the directory is removed afterwards. It is `HOME` too, so a tool that
  keeps its settings or a cache there starts afresh in each run. Runs go side by side.
  The jail holds a reader's session, not a run: what a program writes elsewhere under `/work` or `/tmp` lasts as long as the session,
  and other runs of the session can read and change it.
  An output with the name of a step runs the steps up to it, any other runs all of them, and a step that fails ends the
  run. The last step gets the output's `argv` and the reader's `stdin` where the output `takes` them.
  A step is over when its program and what it started in its process group have ended.
- **What a step prints is shown as it comes**, up to 256 KiB in a run (`maxOutput`). It prints into a pipe, and most runtimes hold some
  kilobytes back there, so a program that prints and waits shows nothing. Turn that off in the tool:
  `setvbuf(stdout, NULL, _IOLBF, 0)` in C, `env.PYTHONUNBUFFERED = "1"` beside `exec` for Python, `stdbuf -oL` in front of a C program that
  you cannot change. The kit's option `endless` finds it. A program that prints its own path prints another in each run, since the directory's
  name differs: leave it out of what an example expects.
- **`diagnostics`** draws the step's lines `file:line:column: severity: message` on the code when the step ends; the rest is text. Column
  and severity may be missing (`main.src:3: message` is an error). Columns count bytes, as most compilers count them (gcc with
  `-fdiagnostics-column-unit=byte`); `diagnostics.unit = "utf-16"` is for one that counts as JavaScript does.
- **`check`** names the step that finds errors before Run, for a worker that serves `lsp`; one without the other is refused. The steps up
  to it run whenever the reader pauses, so **none of them may run any code of the text, or of a file beside it**. That rules out an
  interpreter on the code, and also a compiler that runs some of it while it compiles: macros, evaluation at compile time, `#eval` in a prover, shell
  escapes in TeX, a build or configuration file that the tool loads from its directory. Turn that off in the tool, or name no `check`. Each
  pause starts the tool on the site's server and counts for the session's CPU time. One check goes at a time, and none while a run compiles.
- **`shows`** names pictures that the step leaves in its directory: SVG, PNG, JPEG and WebP files, `*` standing for any characters. The output
  names their kinds in `kinds`.
- **A cache** that a tool should keep between runs needs a place outside the run's directory, given through `env` (`env.XDG_CACHE_HOME =
  "/tmp/my-language"`). `/tmp` lasts as long as the reader's session and holds 16 MiB in a jail. `/work/cache` may hold more (`limits.diskMiB`), but
  `/work` is there only in a jail, and the checks below run without one.

### A language server: `lsp`

`remote.<worker>.lsp = [ "${server}/bin/my-language-server" "--stdio" ]` puts a bridge in front of a server that speaks LSP on stdio. It saves each
open document as a file, so that a server which reads imports from disk finds them, and rewrites the addresses of documents and places.
It does not bring the files beside the code, so such a package does not say `readsFiles`.

### A worker of your own: `command`

Any program that speaks the protocol on stdio (protocol §3.2). With `@paidia/worker` it is the `serve()` of §2 on `stdioEndpoint()`. This one
runs a tool that prints as before and also writes each step of the program to the file descriptor 3, and shows the steps (§2):

```js
import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { serve, stdioEndpoint, traceItem } from "@paidia/worker";

const [tool] = process.argv.slice(2);

/** Runs the tool in `cwd`, and gives its exit status and the steps that it wrote to the descriptor 3. */
const run = (ctx, cwd) =>
  new Promise((resolve, reject) => {
    // `detached`: a process group, so that what the program started ends with it.
    const child = spawn(tool, ["steps", "main.src"], {
      cwd,
      detached: true,
      stdio: ["ignore", "pipe", "pipe", "pipe"],
    });
    const stop = () => {
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {} // it has ended
    };
    child.once("error", reject);
    // Stop was pressed, or the run's time is over.
    ctx.signal.addEventListener("abort", stop);
    if (ctx.signal.aborted) stop();
    for (const stream of ["stdout", "stderr"])
      child[stream].setEncoding("utf8").on("data", (text) => {
        // `false`: the run is over, by Stop or because it printed too much.
        if (!ctx.print(stream, text)) stop();
      });
    const steps = [];
    createInterface({ input: child.stdio[3] }).on("line", (json) => {
      if (steps.length > 1000) return; // a trace holds 1,000, and says that there were more
      try {
        const { line, sum } = JSON.parse(json);
        steps.push({
          title: `Line ${line + 1}`,
          range: { start: { line, character: 0 }, end: { line: line + 1, character: 0 } },
          items: [{ kind: "text/plain", data: `sum = ${sum}\n` }],
        });
      } catch {} // no step: a program that the tool starts may write there too
    });
    child.once("close", (code) => {
      stop();
      resolve({ code, steps });
    });
  });

serve(
  {
    name: "my-language",
    // Runs may go side by side, since each has a directory and a process of its own.
    sideBySide: ["run"],
    produce: {
      async run(ctx) {
        // PAIDIA_WORK is one directory for all runs of a reader.
        const cwd = await mkdtemp(join(process.env.PAIDIA_WORK, "run-"));
        try {
          await writeFile(join(cwd, "main.src"), ctx.document.text);
          const { code, steps } = await run(ctx, cwd);
          return {
            status: code === 0 ? "ok" : "error",
            items: steps.length ? [traceItem(steps)] : [],
          };
        } finally {
          // One that the program locked stays until the session ends, and fails no run.
          await rm(cwd, { recursive: true, force: true }).catch(() => {});
        }
      },
    },
  },
  stdioEndpoint(),
);
```

```nix
{
  pkgs,
  paidia,
  myTool,
  nodeModules,
}:
let
  # One file, with the packages that it imports: the jail holds no node_modules.
  worker = pkgs.runCommand "my-language-worker.mjs" { nativeBuildInputs = [ pkgs.esbuild ]; } ''
    cp ${./worker.js} worker.js
    ln -s ${nodeModules}/node_modules .
    esbuild worker.js --bundle --platform=node --format=esm --outfile=$out
  '';
  my-language = paidia.lib.mkLanguage pkgs {
    src = ./playground;
    source = pkgs.lib.importJSON ./playground/source.json // {
      workers = [
        {
          id = "runner";
          serves = [ "outputs" ];
          variants = [ ];
        }
      ];
      readsFiles = false;
      examples = [
        {
          name = "A sum";
          path = "examples/sum.src";
          expected = "examples/steps.expected";
        }
      ];
      outputs = [
        {
          id = "run";
          title = "Output";
          triggers = [ "run" ];
          timeoutMs = 10000;
          kinds = [
            "text/x-ansi"
            "text/plain"
            "application/vnd.playground.trace+json"
          ];
        }
      ];
    };
    remote.runner = {
      command = [
        "${pkgs.nodejs-slim}/bin/node"
        "${worker}"
        "${myTool}/bin/mytool"
      ];
      limits.memoryMiB = 256;
    };
  };
in
{
  packages = { inherit my-language; };
  checks.my-language = paidia.lib.checkLanguageRemote pkgs my-language { endless.text = "endless"; };
}
```

- `command` holds absolute paths, and the worker is one file with its packages in it.
- The world of a browser's worker is not there: no `self`, and no `self.playground`. A file that belongs to the worker is a path in the command.
- `PAIDIA_WORK` is one directory for all runs of a session, so each run makes its own. A program of the reader's ran there: do not
  follow a link or wait at a pipe when you read what it left. The descriptor above leaves nothing to read.

### Limits, and what the jail holds

- Nix finds everything that a command and `env` name, and the jail may read that and nothing else of the host. `closure = [ … ]`
  adds a path that only the program itself knows.
- The jail has no network, and your program cannot see another session ([remote.md](remote.md#what-a-jail-cannot-do-and-what-tests-it)). No program in it
  can watch files (`inotify` fails with `EMFILE`): a server hears of changes from the page. `limits` asks for less than the operator's.
- What bounds one run is its output's `timeoutMs`. `limits.cpuSeconds` is for all runs of a reader's session together: leave it
  out, or a few long runs end the session.

### Without `mkLanguage`

The commands are a file of their own, an object by worker id. `{engine}` stands for the package's directory:

```json
{
  "exec": {
    "command": [
      "/usr/bin/paidia", "worker", "exec", "{engine}", "exec",
      "--file", "main.src",
      "--step", "build=[\"/opt/my-language/mytool\",\"check\",\"{file}\"]",
      "--diagnostics", "build",
      "--check", "build",
      "--step", "run=[\"/opt/my-language/mytool\",\"run\",\"{file}\"]",
      "--shows", "run=[\"*.svg\"]"
    ],
    "limits": { "memoryMiB": 256 }
  }
}
```

```sh
paidia package playground built --native entries.json
paidia engines built engines --native entries.json
paidia check built --engines engines
```

The last starts a remote on this machine that has no jail. In a jail only paths of the Nix store are there: a command for one names
such paths, and `closure` lists each that it needs, as `nix path-info -r` prints them.

### Checks and the site

`checkLanguageRemote` and `paidia check <dir> --engines <engines>` run the kit through such a remote; when a worker does not start, they
say what it wrote to stderr. "A language's own checks" above has a check of your own through one. A package with no browser variant
runs only on a remote, so a site must configure one (D93). `paidia site` and `lib.mkPlaygrounds` take it like any
other, and its page's Run asks the reader before the code goes to the remote.

## Browser tests of your package

`@paidia/core/testing` runs a built directory in a real browser, from any
project: it reads nothing but the directory it serves. The directory is a small site: a page with the
element, and beside it what `packages.playgrounds` builds (or `paidia site`).

```ts
// playwright.config.ts: serve the built directory, with strict headers (`--mode none` or `site`: others)
webServer: { command: "npx paidia test-server dist --port 4310", url: "http://127.0.0.1:4310/paidia/index.json" },
```

`dist` holds your page and, in a folder `paidia`, the playgrounds directory. The server finds that one by its
`index.json` and `headers.json`, and does not start if there is none. Keep your own files out of it: the
next `paidia site` refuses a directory with a file that it did not write.

```ts
import { openPage, playground } from "@paidia/core/testing";

test("runs", async ({ page }) => {
  await openPage(page, "http://127.0.0.1:4310/index.html");
  const p = playground(page); // the page's first <paidia-playground>; or playground(page, "#id")
  await p.ready();
  await p.setCode('print("hi")');
  expect((await p.run("run")).status).toBe("ok");
  // Brings the language server, and waits for what it says of this code.
  expect((await p.diagnostics()).length).toBe(0);
});
```

Open each page with `openPage(page, url)`, the harness page too: `page.goto` can wait for ever in
WebKit on a loaded machine, because the test server's headers isolate the page.

`startTestServer({ dir, mode })` does the same from a test's own setup and returns `{ url,
requests(), close() }`: `requests()` is what the page fetched since the last call (for a test that the sandbox
fetches nothing). The handle calls the element's public members only (docs/elements.md), so a
test written with it survives changes inside the framework.

A package that runs on a remote is tested through one: `startTestServer({ dir, remote: { url,
ticket } })` names it (a loopback remote: `startEngineServer` of `@paidia/remote/testing`, which
must take the test server's origin). The server adds the remote to the page's `connect-src`, and
tells the harness page (`packages.test-harness`, served beside the directory) where it is at
`/__remote`, with a fresh ticket at each `/__ticket`. `window.harness.playground(id, host, {
code, remote: true })` draws a playground of the package into a new `#<host>` that runs there,
every worker on the remote first: its Run names the remote's host, and a press of it is the
reader's consent (D118). The page names the remote from its server, never from its URL.

## In your own repository

A language of your own lives in your project: its workers, grammar and examples, a flake
that builds the package with `lib.mkLanguage` and checks it with `lib.checkLanguage` (§5), and a
flake module a site imports (§6). The ready-made languages are the example, in
`paidia-dev/languages`: its guide says what each one touches. The framework offers what a
language's own checks need as `@paidia/core/conformance` (the kit and `startPackage`, see "A
language's own checks" above), the `paidia` command, and
`@paidia/core/testing` for the browser (above).

## Checking a site's cells and exercises

A site that keeps its code cells and exercises in files can have its flake prove that they
behave, in each worker variant of the built package, under Node:

```nix
checks.cells = inputs.paidia.lib.checkExercises pkgs {
  package = config.packages.my-language; # a built language package
  src = ./cells;
};
```

Under `src`, a file with one of the package's extensions is a **cell**: every output that runs
on Run must answer `ok` with no error or warning item. A directory holding `template.<ext>` and
`solution.<ext>`, and optionally `setup.<ext>`, `prelude.<ext>` and `tests.<ext>`, is an
**exercise**. The `mode` says what is checked, and is never guessed from a file that is
missing:

- `mode = "tests"` (the default): a `tests` file is required. The template must compile and pass
  no verdict, the solution must pass every one (a skipped test counts for neither), by the outputs that declare `tests` (default) or the
  `output` you name (`check` where a package declares none). The tests are the run's `tests`.
- `mode = "gaps"`: no tests file. The template must run (its Run outputs answer `ok`, even with
  warnings), and the solution must run clean, as a cell does.

A page can give the reader the solution too, in `<template data-solution>`
([playgrounds.md](playgrounds.md#exercises)). Write that template from `solution.<ext>`: the text the
reader opens is then the one this check ran. Code that is in the pages and in no file of its own is
checked there, by `paidia pages` ([building.md](building.md#a-built-sites-pages)).

```nix
checks.gaps = inputs.paidia.lib.checkExercises pkgs {
  package = config.packages.my-language;
  src = ./gap-exercises;
  mode = "gaps";      # output = "verdicts" names another output for the tests
};
```

A cell or an exercise may build on other cells, as a page's `depends-on` does (D92): a file
`<cell file>.depends-on` beside a cell, or `depends-on` in an exercise's directory, lists cells
(paths under `src`, separated by white space) whose documents come first, in dependency order,
each once (`composeChain`). A cycle or a path that is no cell fails the check. `precompute` of
a page does the same with the `id`s of its elements, and runs those of one `session` together.

Setup and prelude go at the start of the document as the host composes it (`composeDocument`,
protocol §4.2): each closed by the manifest's `document.terminator`, if it has one, and the
worker is told `firstLine`, the line where the code starts. `paidia compose <package-dir>
--exercise <dir> [--part solution]` prints that document, so a failing exercise can be run by
hand.

Without Nix: `paidia exercises <package-dir> <dir> [--output <id>] [--mode tests|gaps]`, or in a test of your own
`await checkExercises(packageDir, dir, { mode: "gaps" })` of `@paidia/core/exercises`, which resolves with a list of what it
found (`{ check, ok, message? }`). The command names each failing cell or exercise and why, and exits 1. A run
in which no cell and no exercise ran fails too. A native language's cells and exercises run through
a remote, as `paidia check` runs its examples: `--engines <dir>` (a loopback remote over the
engines directory) or `--remote <url>` (with `--ticket-secret-file`).

## Checklist

- [ ] Every worker is one classic script and loads its files through the world.
- [ ] Each output of the manifest has its function in the worker.
- [ ] A run evaluates `textDocument.text` where the request has one (`serve()` sees to it).
- [ ] An output declares at least one trigger, and `needs` only with `demand`.
- [ ] An output that runs an exercise's tests declares `tests`, and an example with `tests` shows it.
- [ ] Distinct results are distinct outputs; what one run mixes has `parts`. The better variant is
      first.
- [ ] A language whose phrases end with a token (OCaml's `;;`) declares it as
      `document.terminator`, so a hidden setup is a closed phrase.
- [ ] Each `run` starts fresh unless it names a session; a runaway program is the host's
      timeout or its bound on output, not a hang of the editor (put the language server in a worker of its own if runs
      can be long).
- [ ] Two runs at the same time do not mix: a run's state is its own, or runs begin one after the other
      (§2). The kit's `runs together` does not say `not proved`, if a program of the language can wait.
- [ ] A worker that runs a program in steps (a toplevel's phrases, a check's properties)
      announces each with `step(name)` (`playground/progress`): the time limit then applies to
      each step, and a timeout names it. One that reads `firstLine` counts its own line numbers
      from the reader's code.
- [ ] Positions are UTF-16 code units, as LSP and the editor count.
- [ ] A language whose code can use a file beside it reads the files where it runs and in the language server, says
      `readsFiles`, has an example with `files`, and gives the kit the option `documentContext`.
- [ ] The grammar passes the kit; examples cover an error (`"status": "error"`).
- [ ] No file in the built package is over 16 MiB: the build stores a larger one as parts
      (`partBytes` changes the size), which the host joins, so the worker sees it whole.
      Cloudflare Workers static assets accept no file over 25 MiB. A worker entry script must stay under the limit.
- [ ] Nothing to do for size on a static host: the build gzips every file whose extension
      hosts do not compress (anything but `.js`, `.mjs`, `.json`, `.wasm`, `.html`, `.css`,
      `.svg`, `.txt`, `.map`) when that saves 10 %, and the host decodes it, so the worker reads
      the original bytes. Data gzip barely shrinks is left alone.
      To keep a file as it is, give it one of those extensions.
- [ ] A file of some MB that most programs do without is `lazy` ("Your files").
- [ ] Every file's licence is compatible with the sites that will serve it, and `license` in
      `source.json` names each licence a file of the package is under.
- [ ] The licence texts, the notices and the word where a source is lie in the package as files, not among the
      examples. A site's `licenses.txt` lists every file that the manifest does not name.
