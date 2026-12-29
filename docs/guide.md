# Adding a language

This page is for you if you make a language, or want an existing one, playable on a web page: with an editor that
shows errors, hover and completion, a Run button, and outputs such as a syntax tree. The next section takes you from
nothing to a playground of your own on one page. The rest is for looking things up while you put your language in.

"Protocol §n" is a section of [protocol.md](protocol.md), the exact reference.

| You want to | Read |
|---|---|
| have a first playground on your machine | [From a template to a playground](#from-a-template-to-a-playground) |
| let the readers of a paper try its language | [A language from research](#a-language-from-research) |
| see all the parts of a language on one screen | [What you build](#what-you-build) |
| know what runs in a browser, and what does not | [§1](#1-choose-a-runtime) |
| answer the editor, run programs, show results | [§2](#2-speak-the-protocol) |
| ask the reader for a line, keep a session, draw a picture, go through a proof | [§2, "What only some languages need"](#what-only-some-languages-need) |
| load files, or a large one only when it is needed | [§3](#3-your-files) |
| colour the code, and say how it is typed | [§4](#4-a-grammar) |
| build, check and publish the package | [§5](#5-build-it-and-check-it) |
| put it on a site | [§6](#6-put-it-on-a-site) |
| run a tool that cannot run in a browser | [§7](#7-a-toolchain-that-runs-on-a-remote) |
| test it in a real browser | [Browser tests](#browser-tests-of-your-package) |
| see whether you forgot something | [Checklist](#checklist) |

## From a template to a playground

A template is a small language, the λ-calculus, as a complete project that you copy. Take the one nearest to your
language:

| Your compiler or interpreter | Template | What it holds | Builds with |
|---|---|---|---|
| is JavaScript, or a WebAssembly module that JavaScript calls (C and C++ through Emscripten, say) | `templates/typescript/` | about 500 lines of TypeScript on the library `@paidia/worker` | npm, or Nix |
| is Rust, or anything else that compiles to WebAssembly and answers the page itself | `templates/rust/` | about 900 lines of Rust and 20 of JavaScript, with `cargo test` | npm and cargo, or Nix |
| cannot run in a browser | `templates/native/` | a command-line tool that runs on a server which the site operates, a **remote** ([§7](#7-a-toolchain-that-runs-on-a-remote)) | Nix |

With the TypeScript one:

1. **Copy it.** Its `README.md` says what each file holds.

   ```sh
   mkdir my-language && cd my-language
   nix flake init -t github:paidia-dev/paidia#typescript   # or #rust, #native
   ```

   Without Nix, copy the directory out of the repository.

   In a git repository, `git add` the folder before you use Nix: it sees only the files that git knows.
2. **Build it and check it,** before you change anything. `dist/` is then the language package.

   ```sh
   npm install
   npm run build
   npm run check
   ```

   With Nix, `nix build` makes the package, as `result/`, and `nix flake check` checks it.
3. **Put it on a page.** This writes the directory that the page loads the language from:

   ```sh
   npx paidia site public/paidia --base /paidia/ dist
   ```

   Save the page as `public/index.html`:

   ```html
   <!doctype html>
   <meta charset="utf-8">
   <title>λ-calculus</title>
   <link rel="stylesheet" href="/paidia/element/static.css">
   <script type="module" src="/paidia/element/define.js"></script>
   <paidia-playground language="lambda-template">
   <pre><code>id = \x. x;
   id y</code></pre>
   </paidia-playground>
   ```

   Open it through any web server (`python3 -m http.server -d public`) and press Run. Then delete the dot in the
   code: the editor underlines the error as you type.
4. **Make it yours,** in this order:

   1. `source.json`: your language's `id`, name and file extensions. The `id` is also what the page says in
      `language="…"`, and what `src/server.ts` names in the results that it shows as code. Do step 2 again: the check
      still passes.
   2. These belong together, so the check can fail until all of them are your language's. Do step 2 again after the last:

      - `src/lambda.ts`: your compiler or interpreter takes its place.
      - `src/server.ts`: what the editor and Run ask of it ([§2](#2-speak-the-protocol)), with a function for each output
        that `source.json` lists.
      - `examples/`: your programs, each with the text that its run prints. `source.json` lists them.
      - `kit.json`: the programs that the check tries the editor on ([§5](#options)).
   3. `lambda-template.tmLanguage.json`: the grammar, for the colours ([§4](#4-a-grammar)).
   4. `package.json`: the project's `name`, and the name in its script `npm`, under which you
      [publish](#publish-it).

   If your compiler is a WebAssembly module, let `build.ts` copy it beside the other files, name it in `files` in
   `source.json`, and load it as [§3](#3-your-files) shows.

The templates are under 0BSD: a copy owes nothing, not even a notice. Set the copy's `license` (in `source.json`) to
its own. A copy that imports `@paidia/worker` or `@paidia/protocol` (MIT OR Apache-2.0) takes that licence for that
dependency.

The ready-made languages in [`paidia-dev/languages`](https://github.com/paidia-dev/languages) are larger examples.
The `docs/guide.md` there lists them by the way that each reached the browser.

## A language from research

You have a prototype, and want the readers of a paper or the listeners of a talk to try it in their browser. A first demo
needs little:

1. **Get the prototype into the browser.** The build depends on what it is written in:

   | Written in | Way to the browser | Template |
   |---|---|---|
   | TypeScript or JavaScript | as it is | `templates/typescript/` |
   | OCaml | wasm_of_ocaml or js_of_ocaml | `templates/typescript/`, which calls the result |
   | Haskell | GHC's WebAssembly backend | the same |
   | Scala | Scala.js | the same |
   | C or C++ | Emscripten | the same |
   | Rust | `wasm32-unknown-unknown` | `templates/rust/` |
   | anything else, or a prototype that starts other programs, such as a solver | a server of yours runs the command-line tool ([§7](#7-a-toolchain-that-runs-on-a-remote)) | `templates/native/` |

2. **Begin with Run and the errors.** One function that runs a program and one that lists its errors make a playground.
   [A small language, whole](#a-small-language-whole) is fifty lines of TypeScript and a short grammar. Hover, completion and
   the rest can come later, or never.
3. **Show what the paper is about.** Readers can run programs anywhere. What your language does with them is new:

   | The paper is about | Show it as |
   |---|---|
   | what is inferred | types written between the code (inlay hints) and under the pointer (hover), [from the server](#answer-the-editor) |
   | what is rejected, and why | [errors](#answer-the-editor) at their place in the code |
   | a derivation, a syntax tree | a [tree](#what-an-output-can-show) whose nodes point into the code |
   | a core language, a translation | [code](#what-an-output-can-show) in its own colours, each part tied to the one that it came from |
   | an evaluation | [the steps of a run](#the-steps-of-a-run), forward and back |
   | proof obligations, open goals | [goals](#stepping-and-goals) |
   | a search with a bound or a seed | [a parameter](#parameters), which your page or the reader sets |

4. **Take the programs of the paper as the package's examples.** The word `examples` in a playground's `toolbar` makes a menu
   of them. `paidia check` runs each and compares what it prints, so the demo and the paper stay in step.
5. **Hand it out.** Any static host serves the page, GitHub Pages too ([hosts.md](hosts.md)). For a paper's supplementary material
   or its artifact, `paidia pack` writes page, language and Paidia into [one HTML file](offline.md#one-html-file), which opens
   with a double click. It needs no installation and no server that somebody has to keep running. This does not work for a
   language on a server.

[A demo of a language from a paper](examples.md#a-demo-of-a-language-from-a-paper) is a page to copy.

**For a blind review,** look for your name before you submit: in the page, in `source.json` (`name`, `description`,
`license`), in the examples and in the licence texts that you ship. The packed file also names the authors of Paidia and of
the tools in it, but not you.

## What you build

You build a **language package**, a directory:

| File | What |
|---|---|
| `source.json` | the description of the package: its name, workers, outputs and examples |
| `<name>.tmLanguage.json` | a TextMate grammar, for the colours |
| worker scripts and their files | your compiler, interpreter or checker, built for the browser |
| `examples/` | programs, each with the text its run prints (`.expected`) |

A **worker** is a script that the page starts in the background, as a Web Worker. It answers the editor and runs
the programs. An **output** is one result that a reader can look at, such as what the program printed.

Your own build makes the workers. Then `paidia package` turns the directory into a package (it adds hashes and
sizes), `paidia check` tests it, and `paidia site` puts it on a site ([§5](#5-build-it-and-check-it),
[§6](#6-put-it-on-a-site)). A Nix flake does the same with `lib.mkLanguage`, `lib.checkLanguage` and
`flakeModules.default`.

### A small language, whole

In the language Sums each line is a sum of numbers, and a run prints the results. Its `source.json`:

```json
{
  "$schema": "https://paidia-dev.github.io/schemas/source.v1.json",
  "id": "sums",
  "name": "Sums",
  "version": "1.0.0",
  "license": "0BSD",
  "extensions": [".sums"],
  "grammar": { "scopeName": "source.sums", "path": "sums.tmLanguage.json" },
  "workers": [
    {
      "id": "server",
      "serves": ["lsp", "outputs"],
      "variants": [
        { "runtime": "js", "entry": "server.js", "files": ["server.js"], "policy": "plain" }
      ]
    }
  ],
  "outputs": [
    {
      "id": "run",
      "title": "Output",
      "triggers": ["run"],
      "kinds": ["text/x-ansi", "application/vnd.playground.diagnostics+json"]
    }
  ],
  "examples": [
    { "name": "Two sums", "path": "examples/two.sums", "expected": "examples/two.expected" },
    { "name": "An error", "path": "examples/error.sums", "status": "error" }
  ]
}
```

- The one worker answers the editor (`lsp`) and runs programs (`outputs`). It is plain JavaScript; a package with
  WebAssembly says `"policy": "wasm"`.
- The one output appears when the reader presses Run. `kinds` lists what it may show: printed text, and errors with
  their places.

Its server, `server.ts`, which a bundler makes into the one script `server.js`:

```ts
import type { Diagnostic } from "@paidia/protocol";
import { serve } from "@paidia/worker";

/** The value of a line such as `1 + 2`. */
function sum(line: string): number {
  if (!/^\s*\d+(\s*\+\s*\d+)*\s*$/.test(line)) throw new Error("This line is no sum.");
  return line.split("+").reduce((total, number) => total + Number(number), 0);
}

/** What is wrong with a text, and where. */
function check(text: string): Diagnostic[] {
  return text.split("\n").flatMap((line, i) => {
    if (line.trim() === "") return [];
    try {
      sum(line);
      return [];
    } catch (error) {
      const range = { start: { line: i, character: 0 }, end: { line: i, character: line.length } };
      return [{ range, severity: 1, message: (error as Error).message }];
    }
  });
}

serve({
  name: "sums",
  // The editor underlines what this returns, as the reader types.
  diagnose: (document) => check(document.text),
  produce: {
    // The output with the id `run`: the reader pressed Run.
    run({ document, print }) {
      const problems = check(document.text);
      if (problems.length > 0)
        return {
          status: "error",
          items: [{ kind: "application/vnd.playground.diagnostics+json", data: problems }],
        };
      for (const line of document.text.split("\n"))
        if (line.trim() !== "") print("stdout", `${sum(line)}\n`);
      return "ok";
    },
  },
});
```

The grammar, in the file that `source.json` names:

```json
{
  "scopeName": "source.sums",
  "patterns": [
    { "match": "\\d+", "name": "constant.numeric" },
    { "match": "\\+", "name": "keyword.operator" }
  ]
}
```

**To build it,** put the files into a directory like this. Of `build/`, the bundler writes `server.js`, and the commands
below write the examples:

```
sums/
  server.ts
  build/
    source.json
    sums.tmLanguage.json
    server.js
    examples/
      two.sums
      two.expected
      error.sums
```

The examples:

```sh
mkdir -p build/examples
printf '1 + 2\n40 + 1 + 1\n' > build/examples/two.sums
printf '3\n42\n' > build/examples/two.expected
printf '1 + 2\n3 + x\n' > build/examples/error.sums
```

Then bundle the server, build the package and check it:

```sh
npm install @paidia/core @paidia/worker @paidia/protocol esbuild
npx esbuild server.ts --bundle --format=iife --outfile=build/server.js
npx paidia package build dist
npx paidia check dist
```

`dist/` is the package, and step 3 [above](#from-a-template-to-a-playground) puts it on a page, with
`language="sums"`.

The same language without the library, with every message between the page and its worker, is in
[protocol.md](protocol.md#a-whole-exchange).

## 1. Choose a runtime

Your code runs in a Web Worker inside a sandboxed frame. It has no network and no storage. Shared memory
(`SharedArrayBuffer`, threads) is there only in some places.

- **WebAssembly,** if your toolchain compiles to it: Rust (`wasm32-unknown-unknown`, wasm-bindgen), OCaml
  (wasm_of_ocaml), Haskell (GHC's WebAssembly backend), C and C++ (Emscripten or wasi-sdk).
- **JavaScript** otherwise, or as a fallback: TypeScript, js_of_ocaml, Scala.js.

Two rules hold for both:

- **One classic script per worker.** Chromium starts no module worker from the frame's `blob:` URL. Bundle to one file
  (Vite, esbuild), and load more with `importScripts` or with `import()` of `self.playground.url(path)`.
- **No blocking reads.** Nothing can block the worker's thread to wait for input. A server that reads its messages from
  stdin must take them from a function that your glue calls instead. A program that reads its own input waits through
  JSPI ([Input during a run](#input-during-a-run)).

After the templates, the best example is a ready-made package that took the same way as yours. The guide of
`paidia-dev/languages` lists them so.

### One worker or two

Most ready-made packages put the language server and the runner in two workers, so that a long run never holds up the
editor. The page starts each when it is needed:

- Before the reader's first press no worker runs, unless the site says `start="focus"`.
- Run starts the worker that serves `outputs`, and downloads only its files.
- With one worker for both, the language server is there then too. One in a worker of its own joins once the reader
  turns to the editor.

So an `outputs` worker must work without the language server having run. The kit that checks a package tests this.

### Two builds of one worker

A build may need something that not every browser or page has. Give the worker a second **variant** without it, and list
the better one first. The page runs the first variant that fits. So order them by what the reader gets (more of the
language, more libraries, faster runs), not by size.

- **A WebAssembly feature** that not every browser has, such as JSPI: name it in the variant's `probes` (protocol §3).
- **Threads:** the variant declares `requires: ["threads"]`. It runs in Chromium, and on pages that are isolated whole.
  Everywhere else, and for code from elsewhere, the page takes the second, which runs on one core. That one says in
  `lacks` what it does without (`["one core"]`), and the reader sees the words as you wrote them.

The threaded build also checks for shared memory in its first lines (`typeof SharedArrayBuffer`) and throws where there
is none. A page that is older than `requires` then takes the next variant.

## 2. Speak the protocol

The page and your worker send each other messages: JSON-RPC 2.0, each one a string through `postMessage`. The questions
of the editor are those of the Language Server Protocol (LSP). A run is a request of Paidia's own,
`playground/produce`.

In TypeScript or JavaScript the library `@paidia/worker` does this for you: you write functions, and `serve()` calls
them. In any other language you answer the messages yourself ([In another language](#in-another-language)).

### With `serve()`

`serve()` takes one object. [What you build](#a-small-language-whole) has a whole one, and
`templates/typescript/src/server.ts` a larger one.

| Function | Answers |
|---|---|
| `diagnose(document, signal)` | what is wrong with the code, after each change |
| `hover(document, position)`, `completion(document, position)` | the editor's two commonest questions |
| `requests` | the editor's other questions: definitions, inlay hints, signatures, semantic tokens |
| `produce` | one function for each output: this is where programs run |
| `action`, `release` | the buttons of an item, and what is no longer shown (`actions` and `ref`, protocol §5.3) |
| `reset`, `release` | the end of a [session](#sessions) |
| `step`, `inspect`, `viewRange` | a proof checked step by step ([Stepping and goals](#stepping-and-goals)) |

`serve()` checks each answer and each item against the protocol's limits (the `MAX_*` of `@paidia/protocol`). A run that
breaks one ends with an error that names the limit.

A server that has to load first, such as a WebAssembly module, is given as a promise: [Your files](#3-your-files) shows
it. Both npm packages, `@paidia/worker` and `@paidia/protocol` (the types), are installed as
[frameworks.md](frameworks.md#installing-from-the-nix-store) says.

### Answer the editor

**Errors.** `diagnose` returns LSP's diagnostics: a range, a severity and a message each. An empty list says that the
code is fine. A mistake that has to do with another place, such as the first of two declarations, can name it in LSP's
`relatedInformation`: `[{ location: { uri: document.uri, range }, message: "first declared here" }]`. The reader goes there
from the problem. The page writes "Error:" or "Warning:" before the message in its own language, so the message need not
say so. If it does begin with that word, as some compilers' do, the page leaves its own out. If `diagnose` throws, or
returns a list that does not fit the protocol, the reader sees one diagnostic, "The checker failed", and the kit fails on it.

**A slow check.** If a check takes longer than a key press, set `diagnoseAfter: 250`. A changed text is then checked
once the reader has stopped typing for that many milliseconds, and only the last text is. A document that opens is
checked at once. The `signal` that `diagnose` gets is aborted when a newer text comes. If your compiler does one thing
at a time, call `signal.throwIfAborted()` once it is free.

**Positions** are LSP's: a line, and a count of UTF-16 units in it, both from 0. `offsetAt(text, position)` and
`positionAt(text, offset)` of `@paidia/protocol` convert between them and offsets. For a compiler that counts bytes, use
`positionAt(text, offset, { unit: "utf-8" })`.

**Other questions** go in `requests`, by the name of LSP's method:
`"textDocument/definition": (params, signal, document) => …`. The document is the one that the other functions get.

- Each function switches its own capability on. `capabilities` holds what no function says: trigger characters, the
  legend that semantic tokens need, the schemes of a library's files.
- Parameters and answers have types, and are checked. An answer that does not fit is an error on the console, which
  names the place; the reader sees nothing.
- A definition in a library opens in the page if you give that file's text (protocol §4.1.1).
- A completion may bring the import that its name needs, and may put the cursor where the reader goes on. A function,
  say: `` { label: "print", insertText: "print($1)", insertTextFormat: 2 } `` (protocol §4.1.1).

A server that finds definitions, for a language whose lines are `name = value`:

```ts
import { offsetAt, positionAt } from "@paidia/protocol";
import { serve } from "@paidia/worker";

serve({
  name: "names",
  requests: {
    "textDocument/definition"({ position }, _signal, { uri, text }) {
      // The name at the cursor, and the line that begins with it.
      const at = offsetAt(text, position);
      const name = [...text.matchAll(/\w+/g)].find((m) => m.index <= at && at <= m.index + m[0].length);
      const line = name && new RegExp(`^${name[0]} = `, "m").exec(text);
      if (!line) return null;
      const range = {
        start: positionAt(text, line.index),
        end: positionAt(text, line.index + name[0].length),
      };
      return { uri, range };
    },
  },
  produce: {
    run({ document, print }) {
      print("stdout", document.text);
      return "ok";
    },
  },
});
```

**A language server that exists already** can run in the worker behind an adapter of yours. If it wants names of its own
for documents, `renameUris(message, rename)` of `@paidia/protocol` puts them in, and takes them out of its answers.

### Run a program

A function of `produce` gets one object, `ctx`, and returns a status: `"ok"`, or `"error"` where the program failed. It
may return items with it: `{ status, items }`.

| `ctx` has | What |
|---|---|
| `document` | the code: `document.text` is always the text to run |
| `print(stream, text)` | sends what the program prints, on `"stdout"` or `"stderr"` |
| `emit(items)`, `file(name, content)` | sends any other item, or a file for the reader |
| `signal` | is aborted when the reader presses Stop |
| `step(name)` | says that a new step begins: the time limit then counts for each step, and a timeout names it |
| `trigger`, `range` | what asked for the output, and the reader's cursor or selection where the output `needs` one |
| `stdin`, `argv`, `options`, `input()` | the reader's input ([Input and options before Run](#input-and-options-before-run), [Input during a run](#input-during-a-run)) |
| `tests`, `after`, `session` | the tests of an exercise, hidden text after the code, the [session](#sessions) |
| `args` | the [parameters](#parameters) of this run: those that the output declares, and what else the page gave |
| `host.features`, `host.kinds`, `host.locale` | what this page can do and show, and the language it is in |

**Print each write as it comes.** Keep no buffer, set no timer, and do not wait for whole lines. The first writes are
sent at once, so a program that prints and then hangs has shown its last lines. A program that prints much is sent in
one message each 40 ms, however fast it writes. The page shows one text, wherever the writes were cut. The items that a
run returns come after what it printed.

**End the program when `print` or `emit` gives `false`.** The run is then over: the reader pressed Stop, it sent more
than a run may, or an item did not fit. They never throw, because a runtime that is left in the middle of a write may
not run again. So a system call that writes answers `EPIPE`, as for a closed pipe, and a callback that may throw throws.
A program that prints on has a second at most. Then the worker is restarted, and with it whatever another playground
runs there (protocol §4.4).

**What a run may send** (protocol §4.5):

- 20,000 items, 524,288 lines and 32 Mi characters in all, replaced items counted too. A run that sends more fails.
- What a program prints on one stream is few items. One that writes to stdout and stderr in turn, line by line, has an
  item for each line, and fails after 20,000.
- Each `emit` is one message, or several for a text too long for one. Past 1000 messages a second they wait, and past
  16 MiB waiting the run fails.

### In another language

Write a function that takes a message and gives the messages to send, and a few lines of JavaScript around it:

```js
self.addEventListener("message", (event) => {
  for (const message of instance.handle(event.data)) self.postMessage(message);
});
```

These are the messages that every server answers. [protocol.md](protocol.md#a-whole-exchange) has a whole server in 70
lines, and an exchange from the start to a run.

| You receive | You answer |
|---|---|
| `initialize` | your LSP capabilities, plus `experimental.playground = { version: 1 }` |
| `textDocument/didOpen`, `didChange`, `didClose` | nothing. Publish `textDocument/publishDiagnostics` for each version, an empty list too (protocol §4.4) |
| `textDocument/hover`, `completion`, … | as LSP says |
| `playground/produce { output, textDocument, trigger, range?, tests? }` | `{ status, items }`. First send `playground/items` with an empty list, which says that the run begins (protocol §4.4). Send items that come earlier the same way |
| `$/cancelRequest` | stop if you can, best within 250 ms. A second after Stop, or sooner where another run waits for you, the page restarts you, and what your memory held is gone. A threaded build whose runtime polls an interrupt flag gets one (protocol §4.4) |
| `shutdown` | `null` |

How the languages do it:

- **Rust:** `templates/rust`. `Worker::handle(&mut self, message: &str) -> Vec<String>` returns the messages to post, so
  the server has no input or output of its own, and `cargo test` drives it. `glue.js` posts them.
- **OCaml:** js_of_ocaml's `Worker.set_onmessage` and `Worker.post_message`, so that the OCaml code handles the messages
  itself (`languages/ocaml/lsp/lsp.ml` in `paidia-dev/languages`); or `Js.export` and a glue.
- **Haskell:** `foreign export javascript "handleMessage"` with GHC's JSFFI. Koka's server, in `paidia-dev/languages`,
  exports the same name.

**What a program prints, sent by hand.** Send a `text/x-ansi` item at each write while a run has made few (`serve()`
counts 500). After that, gather the writes into one message each 40 ms. Look at the clock at each write, since no timer
runs in a worker that computes, and set a timer for the rest. Send what waits before any other item, before a question
to the reader and before the answer.

**`@paidia/protocol`** helps a worker in JavaScript without `serve()`, and a tool that reads what a package says:

| Name | For |
|---|---|
| `METHOD`, `PROTOCOL_VERSION`, `ErrorCodes` | the names of the methods, with their limits; the version to answer at `initialize`; the codes of an error answer |
| `ProduceParams`, `ItemsParams`, `ProgressParams`, `InspectParams`, `StepParams`, `StepResult`, `CheckingParams`, `ViewRangeParams`, … | the types of what each method carries (protocol §4, §5.2) |
| `KINDS`, `GOALS_KIND`, `STATE_KIND`, `TRACE_KIND`, `SOUND_KIND`, `CANVAS_KIND` | the kinds of items a page knows, and the names of five: the goals of a proof (`Goals`), the state of a program (`State`), the steps of a run (`Trace`), a sound (`Sound`), a canvas (`CanvasData`, which the page makes) |
| `checkItem(value)`, `validateItems(list)` | whether an item is one that a page shows, and what is wrong with it |
| `parseAnsi(text)` | a terminal's text as runs with their style, as the page reads it |
| `encodeFrame(message)`, `FrameDecoder` | LSP's framing over a pipe (`Content-Length: …`), for a server behind an adapter. The decoder throws a `FramingError` for bytes that are none |
| `manifestSchema` with `validate(schema, value)` and `formatIssues(issues)` | whether a manifest is one, and its faults as text |
| `validateIndex(value)` | the `index.json` of a built directory, or an error |

### Outputs, parts and groups

A site places each output where it wants. So declare what you produce as separately as it can be read (protocol §5.1).

1. **A distinct result is an output of its own:** a verdict, a proof, the generated code. A reader may want one without
   the others, and each has its own title, state and **trigger**: `run` (the reader presses Run), `change` (they pause
   in typing) or `demand` (they open its tab).
2. **What one run mixes is one output with `parts`:** what the program printed, its errors, its figures. The program
   runs once, and the whole output keeps the order in which things happened. A page can still show `run.figures` alone.
   Name the parts as the others do: `stdout`, `stderr`, `values`, `figures`, `problems`. Every kind that the output
   lists is in one part. A part with a `view` is a second look at items, beside these:
   [a sound as its wave](#sounds), or [a state as memory cells](#the-steps-of-a-run).
3. **A `group` shows whole outputs together,** at least two, one below the other. It stands in the tabs in place of
   them, where the first of them stood. Declare one only where results of one press are read together and tabs would
   hide all but the first. Most packages need none. A part with a `view` can be in one too, below its output, say:
   `"shows": ["tune", "tune.wave"]`. No other part can. Such a part alone, `"shows": ["steps.diagram"]`, gets a tab of its
   own, before its output's.

A reader who sees a group sees all its outputs. So one that is produced on demand is produced as soon as the group
shows, and again by the group's Run: leave a costly one out. At most one output of a group has input fields (`takes`,
`options`), because a page draws the fields of one. The build and the kit refuse a second.

`parts` and `groups` change no message: your worker sends the items that it would send without them. No output is called
`all`, `none` or `shown`, because these are words of the page.

### What an output can show

A result is a list of **items**, each of a **kind**. The page draws them in its own style, so prefer them to a renderer
of your own. Protocol §5.3 has the exact shape of each.

| To show | Send the kind |
|---|---|
| what the program prints | `text/x-ansi`: `print` does it. The pieces of one stream read as one text |
| a text of its own | `text/plain` |
| code, coloured by a grammar | `application/vnd.playground.code+json` |
| a tree, a graph or a table | `application/vnd.playground.tree+json`, `…graph+json`, `…table+json` |
| errors with their places | `application/vnd.playground.diagnostics+json` |
| the results of tests | `application/vnd.playground.verdicts+json` ([Tests](#tests)) |
| a picture | `image/svg+xml`, `image/png`, `image/jpeg`, `image/webp` ([Images](#images)) |
| a formula | `application/mathml+xml` ([Formulas](#formulas)) |
| a tune, a recording, spoken words | `audio/wav` ([Sounds](#sounds)) |
| a web page | `text/html` ([Web pages](#web-pages)) |
| a file to save | `application/vnd.playground.file+json` ([Files for the reader](#files-for-the-reader)) |
| registers, a stack, variables | `application/vnd.playground.state+json` ([The steps of a run](#the-steps-of-a-run)) |
| what a program did, step by step | `application/vnd.playground.trace+json` ([The steps of a run](#the-steps-of-a-run)) |
| the goals of a proof | `application/vnd.playground.goals+json` ([Stepping and goals](#stepping-and-goals)) |

- **Name each kind in the output's `kinds`** in `source.json`. Send a goals, state, image, sound, formula, file or trace
  kind only where `ctx.host.kinds` lists it: an older page may not know it. A check of your own plays such a page with
  `startPackage(dir, { kinds: ["text/plain", "text/x-ansi"] })`.
- **Say which part of the code a thing is about,** and the reader finds one from the other: `range` on a node of a tree
  or a graph, `mappings` on code, `ranges` beside a table's `rows`.
- **Give an item whose kind is no text a `text`:** what it says, in plain text. A page that does not know the kind shows
  it. A copy as text and a page without scripts have it too, and so do kinds of your own where no renderer may run. Beside
  a [picture](#images) a screen reader reads it.

#### Items to copy

Each of these is a list of items, as a run returns it in `items` or sends it with `emit`. The places belong to a
program whose first line is `1 + 2 * x`.

**A tree,** here the syntax tree. The reader finds each node's `range` in the code:

```json
[
  {
    "kind": "application/vnd.playground.tree+json",
    "data": {
      "label": "+",
      "range": { "start": { "line": 0, "character": 0 }, "end": { "line": 0, "character": 9 } },
      "children": [
        { "label": "1" },
        { "label": "*", "children": [{ "label": "2" }, { "label": "x" }] }
      ]
    }
  }
]
```

**A graph,** such as an automaton or a call graph. The page lays it out:

```json
[
  {
    "kind": "application/vnd.playground.graph+json",
    "data": {
      "nodes": [
        { "id": "start", "label": "start" },
        { "id": "digit", "label": "digit" }
      ],
      "edges": [
        { "from": "start", "to": "digit", "label": "0-9" },
        { "from": "digit", "to": "digit", "label": "0-9" }
      ],
      "layout": "layered"
    }
  }
]
```

**A table,** such as the rows of a query. `null` is a cell without a value, and `"NULL"` the word for it:

```json
[
  {
    "kind": "application/vnd.playground.table+json",
    "data": {
      "columns": ["name", "born"],
      "rows": [
        ["Ada", 1815],
        ["Zoe", null]
      ],
      "null": "NULL"
    }
  }
]
```

**Code,** such as what your compiler generates. `language` is the id of a package, or `text`. Each of `mappings` joins a
place of this text (`from`) to one of the reader's code (`to`):

```json
[
  {
    "kind": "application/vnd.playground.code+json",
    "data": {
      "language": "text",
      "text": "push 1\npush 2\n",
      "mappings": [
        {
          "from": { "start": { "line": 1, "character": 0 }, "end": { "line": 1, "character": 6 } },
          "to": { "start": { "line": 0, "character": 4 }, "end": { "line": 0, "character": 5 } }
        }
      ]
    }
  }
]
```

**An error with its place,** beside a text of its own:

```json
[
  {
    "kind": "application/vnd.playground.diagnostics+json",
    "data": [
      {
        "range": { "start": { "line": 0, "character": 8 }, "end": { "line": 0, "character": 9 } },
        "severity": 1,
        "message": "x is not defined."
      }
    ]
  },
  { "kind": "text/plain", "data": "Nothing ran.\n" }
]
```

**The results of tests,** one that passed, one that failed and one that was switched off:

```json
[
  {
    "kind": "application/vnd.playground.verdicts+json",
    "data": [
      { "name": "adds", "ok": true },
      { "name": "multiplies", "ok": false, "expected": "6", "got": "5" },
      { "name": "divides", "ok": false, "skipped": "not before chapter 3" }
    ]
  }
]
```

**A file to save.** `base64` holds its bytes; `ctx.file` writes this item for you:

```json
[
  {
    "kind": "application/vnd.playground.file+json",
    "data": { "name": "results.csv", "base64": "YSxiCjEsMgo=" }
  }
]
```

Other sections have an example of a [picture](#images), a [formula](#formulas), a [web page](#web-pages) and the
[goals of a proof](#stepping-and-goals).

### Runs at the same time

The playgrounds of a page share your worker. While one run waits for a timer, an `await` or the reader's line, the next
one begins: from another playground, another output, or an output that an edit starts. Each must give what it gives alone
(protocol §5.2). So keep nothing about "the run" in one place for the whole worker: not who prints, a patched `console`,
an interpreter's standard output or the reader's line. You have two ways:

- **Give each run its own state:** an instance of the runtime, a `print` that belongs to the run. Prefer this.
- **Begin a run when the one before has ended,** where the runtime has one of something. In such a queue, one program
  that waits for its reader holds up every other playground.

**With `serve()`** the queue is there already: Run and the buttons of items go in turn. Once each run has a state of its
own, name those outputs, and their runs go side by side: `serve({ …, sideBySide: ["run"] })`.

| `sideBySide` | At once | In turn |
|---|---|---|
| absent | outputs that an edit or the page asks for (`change`, `demand`) | Run and the items' actions |
| a list | the outputs in it | all others, live ones too: give `[]` where every output uses the one runtime |

A run that was stopped answers first, if it does within a tenth of a second.

**Without `serve()`** keep a queue, and begin no run that was stopped while it waited. Say that a run begins (protocol
§4.4) at its turn only: its time counts from then.

The kit sends runs at the same time and compares each with itself alone. It also says when the runs of a program that
waits go in turn.

### What only some languages need

Each of these is optional, and changes nothing for a package that ignores it. You declare what your language offers in
`source.json`, and the kit then checks it. Protocol §7.1 lists them all.

The examples below are whole servers for toy languages. Beside each stand the keys of its `source.json` that matter;
the others are as in [Sums](#a-small-language-whole).

| Your language | Declare | Read |
|---|---|---|
| reads input or arguments that the reader gives before Run | `takes` on the output | [Input and options before Run](#input-and-options-before-run) |
| gives the reader a choice, such as an optimisation level | `options` on the output | the same |
| takes a number, a switch or a text, such as a bound or a seed | `params` on the output | [Parameters](#parameters) |
| asks for a line while the program runs | `features: ["input"]` on the variant | [Input during a run](#input-during-a-run) |
| is written with symbols that no keyboard has | `editor.abbreviations` | [Symbols by name](#symbols-by-name) |
| checks the code by what the reader chose, such as a dialect | `readsSettings` | [The editor and the reader's choices](#the-editor-and-the-readers-choices) |
| uses files beside the code | `readsFiles` | [Files beside the code](#files-beside-the-code) |
| keeps what earlier runs defined | `session` on the output | [Sessions](#sessions) |
| can check an exercise | `tests` on the output | [Tests](#tests) |
| shows something about the place of the cursor | `needs` and `follow: "cursor"` on the output | protocol §5.1 |
| draws, or makes files | the kinds of the output | [Images](#images) and what follows it |
| draws what the text says, such as a diagram | `areas` on the item, so that a press on a part leads to its line | [Images](#images) |
| checks a proof sentence by sentence | `features: ["steps", …]` on the variant | [Stepping and goals](#stepping-and-goals) |
| lets the reader download a whole project | `project` | protocol §2 |
| has titles in other languages | `l10n` | [Your titles in other languages](#your-titles-in-other-languages) |

If you write without `serve()` and implement an addition that needs a feature, list it in the `features` of the
capability that you answer at `initialize` (protocol §4.1).

### Input and options before Run

An output that reads input declares `takes: ["stdin", "argv"]`, or one of them. The run gets `ctx.stdin` (a text) and
`ctx.argv` (a list of strings).

A choice for the reader is an entry of the output's `options`, with its values and its default (protocol §5.1). The page
shows up to seven values as radios, more as a list.
`ctx.options` holds one value for each option, also where the reader chose none. A page can begin with another value than
your default, as it sets a [parameter](#parameters).

A site shows fields for all three on a playground that has the attribute `inputs`. It may also set the input and the
arguments itself.

```json
{
  "outputs": [
    {
      "id": "run",
      "title": "Output",
      "triggers": ["run"],
      "kinds": ["text/x-ansi"],
      "takes": ["stdin", "argv"],
      "options": [
        {
          "id": "letters",
          "title": "Letters",
          "values": [
            { "id": "as-written", "title": "As written" },
            { "id": "capitals", "title": "Capitals" }
          ],
          "default": "as-written"
        }
      ]
    }
  ],
  "examples": [
    {
      "name": "A greeting",
      "path": "examples/greeting.txt",
      "expected": "examples/greeting.expected",
      "stdin": "examples/greeting.in",
      "argv": ["Ada"]
    }
  ]
}
```

In this language a program is a text, in which `$1` stands for the first argument and `$input` for the input:

```ts
import { serve } from "@paidia/worker";

serve({
  name: "greeting",
  produce: {
    run({ document, stdin = "", argv = [], options, print }) {
      const text = document.text
        .replaceAll("$1", () => argv[0] ?? "")
        .replaceAll("$input", () => stdin);
      print("stdout", options.letters === "capitals" ? text.toUpperCase() : text);
      return "ok";
    },
  },
});
```

A program in WebAssembly gets the same `stdin` through its own read function: the
[next section](#a-program-in-webassembly) has one.

### Parameters

A bound for a search, a seed, a switch that shows every step: a value that is no choice from a list is an entry of the
output's `params`.

```json
{
  "outputs": [
    {
      "id": "run",
      "title": "Output",
      "triggers": ["run"],
      "kinds": ["text/x-ansi"],
      "params": [
        { "id": "depth", "title": "Depth", "type": "integer", "default": 5, "minimum": 1, "maximum": 50 },
        { "id": "trace", "title": "Show each step", "type": "boolean", "default": false }
      ]
    }
  ]
}
```

The types are `integer`, `number`, `boolean` and `string` (protocol §5.1); in TypeScript an entry is an `OutputParam` of
`@paidia/protocol`. The run finds the values in `ctx.args`:

```ts
run({ document, args, print }) {
  const { depth = 5, trace = false } = (args ?? {}) as { depth?: number; trace?: boolean };
  // …
}
```

A value that arrives has its type and is within its bounds, because the page checks it first. The defaults stand in the code
too for a site whose Paidia is older than 1.2: it sends none. The kit checks that both say the same.

Whoever uses your package now has two ways to set them, and you write nothing for either:

- **The page** sets them with the element's property `args`, `{ run: { depth: 10 } }`, from a slider or once for all.
- **The reader** gets a field for each, by its type, on a playground that has the attribute `inputs`.

**Do several outputs show one run?** Declare the parameter alike on each. The reader then sets it once, under any of
them, as they give a standard input once.

The TypeScript and the Rust template declare one, the most steps that a reduction may take.

### The editor and the reader's choices

A choice may decide what is right: a word that one dialect knows is a mistake in the other. Say `"readsSettings": true` in
`source.json`, beside `outputs`. The document that `diagnose`, `hover` and the other functions get then has `settings`: for
each output, by its id, the `options` and `args` that a run of it would get. The code is checked again when one changes.

```ts
serve({
  name: "spelling",
  diagnose({ text, settings }) {
    const dialect = settings?.run?.options?.dialect ?? "american";
    return misspelled(text, dialect);
  },
  // …
});
```

`settings` is missing on a site whose Paidia is older than 1.2, and in a language server that runs on the site's remote.

### Input during a run

A program that reads its standard input while it runs can ask the reader for each line. In TypeScript,
`await ctx.input(prompt?)` gives the next line without its line feed, or `null` at the end of input. Where there is a text
in `stdin`, given before Run, that text is the program's whole input, and nobody is asked.

**Declare `"features": ["input"]` on each variant that asks.** Without it the page offers no field, and `ctx.input()`
gives `null` at once: the program is told that its input has ended.

**The time limit stands still** while the reader types, for at most ten minutes in all in one run.

#### An interpreter in JavaScript

It awaits the line, and needs no more than the declaration:

```json
{
  "workers": [
    {
      "id": "server",
      "serves": ["lsp", "outputs"],
      "variants": [
        {
          "runtime": "js",
          "entry": "server.js",
          "files": ["server.js"],
          "policy": "plain",
          "features": ["input"]
        }
      ]
    }
  ],
  "examples": [
    { "name": "A question", "path": "examples/name.txt", "expected": "examples/name.expected" }
  ]
}
```

In this language each line of a program is a question:

```ts
import { serve } from "@paidia/worker";

serve({
  name: "questions",
  // Each run has a state of its own, so one that waits for its reader holds up no other.
  sideBySide: ["run"],
  produce: {
    async run(ctx) {
      for (const question of ctx.document.text.split("\n")) {
        if (question === "") continue;
        const answer = await ctx.input(question);
        if (answer === null) break; // the end of input
        ctx.print("stdout", `${question} ${answer}\n`);
      }
      return "ok" as const;
    },
  },
});
```

The kit types the lines of its option `input`: `"input": ["Ada"]` in `kit.json`.

#### A program in WebAssembly

Its blocking read must not block the worker. JSPI, a feature of WebAssembly, lets the program wait: wrap the read in
`WebAssembly.Suspending`, and the program's entry in `WebAssembly.promising`. In Emscripten the option `-sJSPI` does it.

Not every browser has JSPI. So give two variants. The first names the probe `jspi` and the feature `input`. The second
names neither, and reads what was given before Run, for an output that `takes` `stdin`:

```json
{
  "workers": [
    {
      "id": "server",
      "serves": ["lsp", "outputs"],
      "variants": [
        {
          "runtime": "wasm",
          "entry": "server.js",
          "files": ["server.js", "program.wasm"],
          "policy": "wasm",
          "probes": ["jspi"],
          "features": ["input"]
        },
        {
          "runtime": "wasm",
          "entry": "server.js",
          "files": ["server.js", "program.wasm"],
          "policy": "wasm"
        }
      ]
    }
  ],
  "outputs": [
    {
      "id": "run",
      "title": "Output",
      "triggers": ["run"],
      "kinds": ["text/x-ansi"],
      "takes": ["stdin"]
    }
  ],
  "examples": [
    {
      "name": "Echo",
      "path": "examples/echo.txt",
      "expected": "examples/echo.expected",
      "stdin": "examples/echo.in"
    }
  ]
}
```

The module `program.wasm` here exports `main` and its `memory`. It imports `read_line(at, size)`, which writes a line into
the memory and returns its length, or -1 at the end of input, and `write(at, length)`:

```ts
import { type ProduceContext, type Server, serve } from "@paidia/worker";

// TypeScript's own types do not have JSPI.
declare global {
  namespace WebAssembly {
    const Suspending: new (read: (at: number, size: number) => Promise<number>) => ImportValue;
    function promising(main: () => void): () => Promise<void>;
  }
}

serve(start());

async function start(): Promise<Server> {
  const module = await WebAssembly.compileStreaming(fetch("program.wasm"));
  return { name: "program", sideBySide: ["run"], produce: { run: (ctx) => run(module, ctx) } };
}

async function run(module: WebAssembly.Module, ctx: ProduceContext) {
  const jspi = "Suspending" in WebAssembly;
  const decoder = new TextDecoder();
  // The lines given before Run, for a browser without JSPI.
  const given = ctx.stdin ? ctx.stdin.replace(/\n$/, "").split("\n") : [];

  /** Writes a line into the program's memory. */
  const put = (line: string | null, at: number, size: number) =>
    line === null
      ? -1
      : new TextEncoder().encodeInto(line, new Uint8Array(memory.buffer, at, size)).written;

  const read_line = jspi
    ? new WebAssembly.Suspending(async (at: number, size: number) =>
        put(await ctx.input(), at, size),
      )
    : (at: number, size: number) => put(given.shift() ?? null, at, size);

  const write = (at: number, length: number) => {
    const bytes = new Uint8Array(memory.buffer, at, length);
    // `false`: the run is over, and this ends the program.
    if (!ctx.print("stdout", decoder.decode(bytes, { stream: true }))) throw new Error("stopped");
  };

  // An instance for each run: its state is its own.
  const { exports } = await WebAssembly.instantiate(module, { env: { read_line, write } });
  const memory = exports.memory as WebAssembly.Memory;
  const main = exports.main as () => void;
  await (jspi ? WebAssembly.promising(main) : main)();
  return "ok" as const;
}
```

#### By hand

Without `serve()`, send the request `playground/input` (protocol §5.2).

### Files beside the code

A page may put files beside the reader's code: a header, a module, data (protocol §4.2). If your language can use one:

1. Read the files where the code runs. With `serve()`, `document.files` lists them (`{ name, text }`), in a run too.
2. Make sure that the language server marks no code as wrong for using one. Either it reads the files as well, or it
   never complains of what a file would bring.
3. Say `"readsFiles": true` in the manifest. Without it your language works on one file, and a page that gives it more
   says so to the site's author, on the console.
4. Give an example with `files`, which the kit then asks for. If your server reads the files, give the kit the option
   `documentContext` too.

```json
{
  "readsFiles": true,
  "examples": [
    {
      "name": "An include",
      "path": "examples/letter.txt",
      "expected": "examples/letter.expected",
      "files": [{ "path": "parts/greeting.txt", "source": "examples/greeting.txt" }]
    }
  ]
}
```

In this language a line `include <file>` stands for the text of that file:

```ts
import { serve, type TextDocument } from "@paidia/worker";

/** What a line prints, or undefined where it includes a file that is not there. */
function printed(line: string, { files }: TextDocument): string | undefined {
  if (!line.startsWith("include ")) return `${line}\n`;
  return files.find(({ name }) => name === line.slice("include ".length))?.text;
}

serve({
  name: "letters",
  diagnose: (document) =>
    document.text.split("\n").flatMap((line, i) => {
      if (printed(line, document) !== undefined) return [];
      const range = { start: { line: i, character: 0 }, end: { line: i, character: line.length } };
      return [{ range, severity: 1, message: "There is no such file beside the code." }];
    }),
  produce: {
    run({ document, print }) {
      for (const line of document.text.trimEnd().split("\n")) {
        const text = printed(line, document);
        if (text === undefined) {
          print("stderr", `${line}: no such file\n`);
          return "error";
        }
        print("stdout", text);
      }
      return "ok";
    },
  },
});
```

The options for the kit, in `kit.json`:

```json
{
  "documentContext": {
    "text": "include parts/greeting.txt",
    "files": [{ "name": "parts/greeting.txt", "text": "Hello!\n" }]
  }
}
```

Say what is wrong in a file at the place that names it, or at the document's `firstLine`, with the file's name first.
Answer a definition in a file with the file's URI.

The document also says where the reader's own code is, as a page may put hidden code around it: `firstLine`, `codeStart`
and `codeEnd`. By hand, keep the last `playground/documentContext` of each document, and read it when its text comes and
when it runs.

### Sessions

An output with `session: true` keeps an environment from one run to the next, as a toplevel or a notebook does (protocol
§5.2). Use one for exploring. A result that must not depend on what the reader ran before belongs in cells joined by
`depends-on`: they always give the same result, and survive a restart.

With `serve()`:

- A run that continues a session has its name in `ctx.session`. Keep the environments in a `Map` by that name, and make
  one at its first run. A run without a name is fresh, and so is every run that an edit starts.
- Run the runs of one session one after another.
- `reset(session?)` forgets that session, or every one when none is named. `release(refs, sessions)` forgets the
  sessions that no playground names any more.

```json
{
  "outputs": [
    {
      "id": "run",
      "title": "Output",
      "triggers": ["run"],
      "kinds": ["text/x-ansi"],
      "session": true
    }
  ],
  "examples": [
    { "name": "A name", "path": "examples/name.txt", "expected": "examples/name.expected" }
  ]
}
```

In this language `x = 2` defines a name, and `x` prints what it stands for:

```ts
import { serve } from "@paidia/worker";

/** The names that each session has defined. */
const sessions = new Map<string, Map<string, string>>();

serve({
  name: "names",
  produce: {
    run({ document, session, print }) {
      // A run without a session begins with no names.
      const names = (session && sessions.get(session)) || new Map<string, string>();
      if (session) sessions.set(session, names);
      for (const line of document.text.split("\n")) {
        const [name = "", value] = line.split(" = ");
        if (value !== undefined) names.set(name, value);
        else if (name !== "") print("stdout", `${names.get(name) ?? `${name} is not defined`}\n`);
      }
      return "ok";
    },
  },
  reset(session) {
    if (session === undefined) sessions.clear();
    else sessions.delete(session);
  },
  release(_refs, ended) {
    for (const session of ended) sessions.delete(session);
  },
});
```

The name means nothing to you. One that ends in `:foreign` holds code from outside the page, apart from the page's own.

**The document and the run differ here.** The open document of a cell also holds what ran before it and the earlier
cells, for hover, completion and diagnostics. A run leaves them out: it brings its own text, `textDocument.text`.
Evaluate that one wherever there is one, in an output that keeps a session or not. `ctx.document.text` is always the
right text.

When a site is built, `paidia pages` runs a page's session once, its cells in the page's order. At a run whose `status`
is `error` it ends, and the later cells get no results.

### Tests

An output that checks an exercise declares `tests: true` and has the trigger `run` (protocol §5.1). The reader's Check
runs it, Run does not. `ctx.tests` holds the text that the page's author wrote as tests.

- **Answer one verdict for each test,** a skipped one too. So the page knows whether the exercise is passed.
- **A comparison** has its two values in `expected` and `got`, not a sentence in `message`: the page names the two in
  the reader's language.
- **A test that its author switched off,** also from within (Go's `t.Skip`), is
  `{ name, ok: false, skipped: "<reason>" }`. One that the code under test skipped is not.
- **Show it with an example** that has a `tests` file. The kit runs it as Check does. The example must pass, and an empty
  program must not.

```json
{
  "outputs": [
    { "id": "run", "title": "Output", "triggers": ["run"], "kinds": ["text/x-ansi"] },
    {
      "id": "check",
      "title": "Tests",
      "triggers": ["run"],
      "tests": true,
      "kinds": ["application/vnd.playground.verdicts+json"]
    }
  ],
  "examples": [
    { "name": "An answer", "path": "examples/answer.txt", "tests": "examples/answer.tests" }
  ]
}
```

A program here has lines such as `x = 2`, and so has the text of the tests: each line says what a name must stand for.

```ts
import { serve } from "@paidia/worker";

const lines = (text: string) => text.split("\n").filter((line) => line.trim() !== "");

serve({
  name: "answers",
  produce: {
    run({ document, print }) {
      print("stdout", document.text);
      return "ok";
    },
    check({ document, tests = "" }) {
      const values = new Map(lines(document.text).map((line) => line.split(" = ") as [string, string]));
      const verdicts = lines(tests).map((test) => {
        const [name = "", expected] = test.split(" = ");
        const got = values.get(name);
        return got === undefined
          ? { name: test, ok: false, message: `${name} is not defined.` }
          : { name: test, ok: got === expected, expected, got };
      });
      // Without tests, no verdict.
      if (verdicts.length === 0) return "ok";
      return {
        status: "ok",
        items: [{ kind: "application/vnd.playground.verdicts+json", data: verdicts }],
      };
    },
  },
});
```

The status is `ok` also where a test failed: it says that the tests ran. The TypeScript template has a larger such output.

### Words in another language

Where the words of an item are not in the page's language, say which it is with `lang`, a language tag (protocol §5.3).
A screen reader then reads them in the right voice. This holds for an item of any kind, and for the titles of its buttons:

```json
[{ "kind": "text/plain", "data": "Il était une fois une princesse.", "lang": "fr" }]
```

### Images

Send a drawing as SVG: it can take the page's colours, and stays sharp at any size. Send pixels (a photograph, a plot of
very many points, what an image library wrote) as `{ base64, alt, width?, height? }`. `base64` is the file itself, never
an address, which the page would not load (protocol §5.3).

- **`alt` says what the image shows,** for readers who do not see it and for the page's text copies. Take it from the
  program (a plot's title), else name what made it. `""` is for decoration only. An SVG says the same in a `<title>`, the
  first child of its root.
- **Give the image a background of its own.** Dark lines on a transparent one cannot be read on a dark page.
- **Send a still image.** An animated PNG or WebP plays, and the reader cannot stop it.
- **`width` and `height`** are the box in CSS pixels, both or neither. Without them it is the file's own size. Give them
  for an image drawn at twice the density. Give them also for a JPEG that its EXIF data turns: the page reads the size
  before the turn, so the box would change when the image loads.
- **A picture wider than its place** is drawn as wide as that, with a button for its full size. For an SVG that is its
  root's `width`, else the width of its `viewBox`.
- **The limit:** a page draws at most 64 Mi pixels in one image and 128 Mi in one output. Of any other the reader gets
  the `alt`. Write a plot at the size it is read at.
- **Give the item a `text`:** all that the picture shows, in plain lines, such as each line of a proof or each move of a
  board. A screen reader reads it after the title or the `alt`, line by line, without what the title or an area has said. A copy as text has it, and so has a page
  without scripts.
- **Print no item beside a picture that says what the picture shows:** who sees it reads everything twice. That belongs in
  the `text`. Print what the picture does not show, such as what was taken from the board.
- **Name `text/plain`** beside the image's kind in the output's `kinds`, so that an older page still has a kind for it.

**A drawing that you make yourself,** as SVG. This program is a list of numbers, and its output a bar for each:

```json
{
  "outputs": [
    {
      "id": "run",
      "title": "Chart",
      "triggers": ["run"],
      "kinds": ["image/svg+xml", "text/plain"]
    }
  ],
  "examples": [{ "name": "Three bars", "path": "examples/bars.txt" }]
}
```

```ts
import { serve } from "@paidia/worker";

serve({
  name: "bars",
  produce: {
    run({ document }) {
      const numbers = document.text.trim().split(/\s+/).map(Number);
      const words = `Bars of the heights ${numbers.join(", ")}`;
      const bars = numbers.map(
        (n, i) => `<rect x="${20 * i + 4}" y="${100 - n}" width="16" height="${n}" fill="var(--pg-accent)"/>`,
      );
      const width = 20 * numbers.length + 4;
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="100">
        <title>${words}</title>
        <rect width="100%" height="100%" fill="var(--pg-bg)"/>
        ${bars.join("")}
      </svg>`;
      return { status: "ok", items: [{ kind: "image/svg+xml", data: svg, text: words }] };
    },
  },
});
```

A text of the program's own that goes into an SVG needs its `&` and `<` escaped.

**A picture that a library wrote,** such as the PNG of a plot. This makes the item from its bytes:

```ts
import type { Item } from "@paidia/protocol";

function png(bytes: Uint8Array, title: string): Item {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return { kind: "image/png", data: { base64: btoa(binary), alt: title }, text: title };
}
```

**A picture whose parts lead to the code.** Give the item `areas`, one for each part that shows a part of the text:
where it is in the drawing, its places in the text, and a few words that say what it is. The reader points at a bar and
sees its number marked in the code, or puts the cursor on a number and sees its bar. A press on a bar goes to the number.
The words show as a tooltip at the pointer, and a screen reader reads them. So say what the drawing alone does not, such as
the number that a bar stands for.
The page marks the areas itself, so the output needs no `follow: "cursor"`. For the bars:

```ts
import { type PictureArea, positionAt } from "@paidia/protocol";

// In `run` above, in place of its last line:
const { text } = document;
const areas = [...text.matchAll(/\S+/g)].map(({ 0: word, index }, i): PictureArea => {
  const height = Math.max(0, Number(word) || 0);
  return {
    // The bar's left, top, width and height, in the units of the drawing.
    box: [20 * i + 4, 100 - height, 16, height],
    ranges: [{ start: positionAt(text, index), end: positionAt(text, index + word.length) }],
    label: `Bar ${i + 1}: ${word}`,
  };
});
return { status: "ok", items: [{ kind: "image/svg+xml", data: svg, text: words, areas }] };
```

It works the same over a PNG. What a library has laid out it can also tell: Graphviz writes the place of each node as
JSON: in `pos` its centre `x,y` in points, with `y` upwards, and its `width` and `height` in inches. Its SVG has a margin
of 4 points around that, so where `H` is the height of the `viewBox`, the `box` is
`[x + 4 - 36 * width, H - 4 - y - 36 * height, 72 * width, 72 * height]`
([protocol.md](protocol.md#areas-of-a-picture)).

### Formulas

A symbolic result reads best as a formula. Send MathML as `application/mathml+xml` with `{ mathml, alt }` (protocol
§5.3). Many libraries write it, such as SymPy's `mathml(e, printer="presentation")`.

`alt` is the expression as the language prints it: a reader who does not see the formula gets it, and so does a copy as
text. The page takes MathML Core's elements. For a formula that holds another it shows `alt`, and the kit says which.

```json
[
  {
    "kind": "application/mathml+xml",
    "data": {
      "mathml": "<math><mfrac><msup><mi>x</mi><mn>2</mn></msup><mn>2</mn></mfrac></math>",
      "alt": "x**2/2"
    }
  }
]
```

### Web pages

Where the program is a web page, or writes one, send the whole document as `text/html`, as it is (protocol §5.3). It
needs no renderer.

Scripts in it do not run and nothing is loaded, so put styles in the text and images in `data:` addresses. A `<title>`
names the page. A viewport tag gives the reader a slider for its width. What moves gets a Pause button.

```json
[
  {
    "kind": "text/html",
    "data": "<!doctype html><html lang=\"en\"><title>A greeting</title><style>h1 { color: teal }</style><h1>Hello</h1></html>"
  }
]
```

For a drawing alone, prefer SVG or an image: those have a text alternative and stand in the page itself.

### Moving pictures

A program that moves, such as an animation, a sort shown step by step or a game, draws on a canvas for as long as it
runs (protocol §5.2.2). A site switches this on (`sandbox.canvas`). Everywhere else the reader gets the first picture, as
an image. So name `application/vnd.playground.canvas+json`, `image/png` and `text/plain` in the output's `kinds`. In
TypeScript:

```ts
const canvas = await ctx.canvas({ width: 400, height: 300, alt: "A pendulum", keys: true });
if (!canvas) return "ok"; // nothing draws here (Node.js): the words of `alt` were sent
canvas.listen((event) => { if (event.type === "key" && event.down) push(event.code); });
await canvas.animate((time) => draw(canvas.context, time)); // `false` from `draw` ends it
```

Bind it to what your language has: CodeWorld's `animationOf`, `big-bang`, a turtle. What to bind:

- **The next picture.** `animate` calls a function for each. A runtime whose program loops by itself wraps
  `canvas.frame()` in a blocking call, as `ctx.input`. It gives the time of the next picture, or `null` where no next one
  comes.
- **The time** is the one you are given, in milliseconds, never a clock of the runtime's. It stands still while the
  reader pauses the canvas or does not see it. A picture may be asked for again at the same time.
- **What to draw with.** `canvas.context` is a 2D context in units; `canvas.surface` is the `OffscreenCanvas` for a
  library. Draw the whole picture each time: when the reader's window changes, the canvas keeps the last one, scaled, and
  forgets its colours and font. With WebGL too the canvas keeps its picture until you clear it.
- **What the reader does.** Ask for `keys` or `pointer` only if the program reads them, because the canvas then takes the
  focus. Tab and Escape never come.
- **The words.** `alt` says what the canvas shows, and must not be empty. Take it from the program (its title), and call
  `canvas.describe(words)` when what matters changes (a score, "sorted").
- **The colours.** `canvas.scheme` is `light` or `dark`, and may change. Draw a background of your own, or choose lines
  that can be read on both.
- **The end.** There is none: the run goes on until the program ends or the reader stops it. A program that draws nothing
  for the output's `timeoutMs` is ended as one that hangs.
- **Without a canvas** `canvas.live` is false, and the first picture is the only one. A program that draws bit by bit (a
  turtle) draws all of it at once there.

### Files for the reader

A program that makes something to keep, such as a data set, a generated source or a certificate, hands it over as a file.
The output shows its name, its size and a Download button (protocol §5.3).

`ctx.file("results.csv", text)` sends one: text, an `ArrayBuffer` or a `Uint8Array`, at most 9 MiB. For a program in your
language, offer what its own library has, such as a file that it writes to the working directory. Send a small part of the
content as text too, for a reader who only reads. Check `ctx.host.kinds` as for an image.

### Sounds

A program that computes a tone, a score that is played, a word and how it is said: send it as a WAV file with words for
what is heard (protocol §5.3). The page draws Play, a slider and the time, and nothing sounds before the reader's press.

**Cues** tie the sound to the code and to words. This run plays a note for each letter from c to g that stands alone in
the document, and the page marks the letter while its note sounds:

```ts
import { positionAt } from "@paidia/protocol";
import { soundItem, wavFile } from "@paidia/worker";

const RATE = 22_050; // samples a second
const NOTE = 0.4; // seconds
const HERTZ: Record<string, number> = { c: 261.6, d: 293.7, e: 329.6, f: 349.2, g: 392 };

// In `produce` of `serve()`, for an output with "audio/wav" and "text/plain" in its `kinds`:
tune({ document: { text } }) {
  const notes = [...text.matchAll(/\b[c-g]\b/g)];
  if (notes.length === 0) return "ok";
  const samples = Float32Array.from({ length: notes.length * NOTE * RATE }, (_, i) => {
    const at = i / RATE / NOTE;
    const hertz = HERTZ[notes[Math.floor(at)]?.[0] ?? ""] ?? 0;
    return 0.5 * Math.sin((2 * Math.PI * hertz * i) / RATE) * (1 - (at % 1));
  });
  const cues = notes.map((note, i) => ({
    startMs: i * NOTE * 1000,
    range: { start: positionAt(text, note.index), end: positionAt(text, note.index + 1) },
  }));
  const item = soundItem(wavFile(samples, RATE), `A tune of ${notes.length} notes`, cues);
  return { status: "ok", items: [item] };
},
```

- **A reader who does not hear it** has `alt` and the texts of the cues. For speech give each cue the words said in it
  (`text`), with their spaces and line breaks: together they are the transcript. For a tune say in `alt` which one it is.
- **What sounds together** is several cues at once: give them an `endMs`.
- **A recording that is compressed** (MP3, Ogg) is for your worker to decode, with a library in it. The page takes
  samples alone, up to 9 MiB: `soundItem` throws a `RangeError` for more, as `wavFile` does for a rate that no page
  plays. Speech is well understood at 16,000 samples a second in one channel: that is almost five
  minutes.
- **A sound is made before it is heard.** There is no live sound from a program that runs. For another tempo make another
  sound, from a [parameter](#parameters) of the output, say.
- **The wave of the sound** is there for a page that wants it, once the output declares it as a part in `source.json`. Your worker
  does nothing for it:

  ```json
  "parts": [{ "id": "wave", "title": "Waveform", "kinds": ["audio/wav"], "view": "wave" }]
  ```

  For an output `tune` a page names it `tune.wave`, and it is one player with the whole output. To show it without
  being asked, put that name in a [group](#outputs-parts-and-groups).
- **Tracks:** if your worker mixes the sound itself, it can tell what is in it: instruments, the speakers of a
  dialogue, the left and the right ear. The part with the wave then draws one for each. Nothing else shows them, so
  declare that part. Give the samples of each as they are in the mix, and its name, if it has one, in the document's
  language:

  ```ts
  const mix = piano.map((sample, i) => sample + (bass[i] ?? 0));
  const item = soundItem(wavFile(mix, RATE), "A tune for two", {
    cues,
    tracks: [
      { title: "Piano", samples: piano },
      { title: "Bass", samples: bass },
    ],
  });
  ```

  Only how loud each is along the sound is sent, some 6 KiB a track, and not the track itself.
- **An older page** plays none: check `ctx.host.kinds` as for an image.

### The steps of a run

A program that has run can send what it did, and the reader goes through it with a slider: a loop with its variables, a
term reduced a rule at a time, the registers of a program in assembly, a derivation. It is one item of the kind
`application/vnd.playground.trace+json` (protocol §5.3). Its data is `{ steps, more?, start? }`, and each step is
`{ title?, range?, items }`: a title of a few words, the part of the code that the step is about, and what to show.

To copy: the output `trace` of `templates/typescript/src/server.ts`. It collects the steps of a reduction and ends with
`traceItem(steps, more)`.

- **What to put in a step** is what the reader looks at: the variables, or the registers and the stack, as a state item
  (below), a code item for a term, or a text. Send the whole of it in each step, not only what changed. The items are of
  any kind but a trace and a file.
- **`range`** is a position in the reader's document, such as the line being run. The editor marks it while the step is
  shown. A step without one marks nothing.
- **At most 1,000 steps,** 16 items each, 4 MiB of JSON between them. Choose which to keep: the start of a run, or every
  n-th. Set `more: true` where the run has others, and the page says that more steps were not sent.
  `traceItem(steps, more?)` of `@paidia/worker` keeps what fits, and sets `more` itself when it leaves steps out.
- **The page opens at the first step.** Where the last is what the reader came for, such as the best solution of a
  search, set `start`: `traceItem(steps, { start: steps.length - 1 })`.
- **Where the steps come from:** a tracing hook (`sys.settrace`, an interpreter's step function, an emulator's loop).
  One state per step, and the range of the line from the program's line table, make the usual trace.
- **Beside it,** send the final output as text too, name `text/plain` in the output's `kinds`, and check
  `ctx.host.kinds` as for an image. A copy as text gives each step in turn, so a trace reads in full without the slider.

**A state** (`application/vnd.playground.state+json`, protocol §5.3) is named values in groups. The page draws a group in
columns, or as a stack with its top above. What the last step changed stands out, with the value before.
`stateChanges(groups, before)` of `@paidia/worker` finds that:

```ts
import { STATE_KIND, type StateGroup } from "@paidia/protocol";
import { stateChanges, type TraceStep, traceItem } from "@paidia/worker";

const steps: TraceStep[] = [];
let before: StateGroup[] | undefined;
for (const { line, registers, stack } of run(program)) {
  const groups: StateGroup[] = [
    { title: "Registers", cells: registers.map(([name, value]) => ({ name, value: `${value}` })) },
    { title: "Stack", layout: "stack", cells: stack.map((value) => ({ value: `${value}` })) },
  ];
  const data = { groups: stateChanges(groups, before) };
  steps.push({ range: rangeOf(line), items: [{ kind: STATE_KIND, data }] });
  before = groups;
}
return { status: "ok", items: [traceItem(steps)] };
```

A cell can also say what its value is (`note`), such as the function that an address lies in, and link to the code
(`range`).

**The same state as memory cells:** registers as boxes, a vector as a row of boxes, the stack as places that lie on each
other. The worker sends nothing twice. Declare a part of the output with the view `cells`, and a group if it is to have a tab
without being asked:

```json
{
  "outputs": [
    {
      "id": "steps",
      "title": "Steps",
      "triggers": ["run"],
      "kinds": ["application/vnd.playground.trace+json", "text/plain"],
      "parts": [
        {
          "id": "diagram",
          "title": "Diagram",
          "kinds": ["application/vnd.playground.trace+json", "text/plain"],
          "view": "cells"
        }
      ]
    }
  ],
  "groups": [{ "id": "diagram", "title": "Diagram", "shows": ["steps.diagram"] }]
}
```

List each kind of the output in the part, so that the message of a program that does not run stands there too. The state
above can be drawn as it is. Eight optional members make it say more (protocol §5.3, "A state as memory cells"):

```ts
const cells: StateCell[] = [
  // It points at a place of the stack, by the name of that cell.
  { name: "rsp", value: "0x7ffe50", to: { name: "0x7ffe50" } },
  // Four numbers side by side, and half as large as a register of 32 bytes.
  { name: "xmm0", value: "1.5 2.0 0.5 4.0", count: 4, size: 16 },
  // A list as its language writes it.
  { name: "numbers", value: "[5, 2, 8]", count: 3 },
  // Its values have no numbers, so the fields stand in their place.
  { name: "p", value: "Point(x=1, y=0)", count: 2, first: null },
  // The flags that there are, and the one that is on.
  { name: "flags", value: "ZF", flags: ["ZF", "CF"] },
  // Left out of the drawing, which says how many are.
  { name: "r15", value: "0", unused: true },
];
const stack: StateGroup = {
  title: "Stack",
  layout: "stack",
  // The most places that the run will have: the floor of the stack then stands still.
  room: 16,
  cells: [
    { name: "0x7ffe50", value: "3", note: "from rdi", section: "fact" },
    { name: "0x7ffe58", value: "0x401032", note: "return to main+31" },
  ],
};
```

This is not stepping (`playground/step`, below), which has the language server check a proof sentence by sentence.

### Stepping and goals

A proof assistant checks its document a step at a time: a sentence, a tactic (protocol §5.2.1). With `serve()`:

- `step` checks a step on or back, or up to a place, and answers where the checked text ends;
- `inspect` gives the detail of a tag, and `viewRange` hears which lines the reader sees;
- `serve()` returns a `Serving`, whose `checking(document, ranges)` says what is still being checked.

Declare `steps`, `checking` and `inspect` in the `features` of the variants that have them (protocol §3). The page draws
the Step controls (`toolbar="step-back step step-to"`).

Its items show goals: the kind `application/vnd.playground.goals+json`, each goal with the name that the checker gives
it, if any. `tags` on `text/plain` and `code` items are spans that the reader points at, each by an `id` of its item,
which then needs an `id`.

```json
{
  "workers": [
    {
      "id": "server",
      "serves": ["lsp", "outputs"],
      "variants": [
        {
          "runtime": "js",
          "entry": "server.js",
          "files": ["server.js"],
          "policy": "plain",
          "features": ["steps"]
        }
      ]
    }
  ],
  "outputs": [
    {
      "id": "goals",
      "title": "Goals",
      "triggers": ["demand"],
      "needs": "position",
      "follow": "cursor",
      "kinds": ["application/vnd.playground.goals+json", "text/plain"]
    }
  ],
  "examples": [
    {
      "name": "A proof",
      "path": "examples/proof.txt",
      "expected": { "goals": "examples/proof.expected" }
    }
  ]
}
```

In this toy a proof is sentences such as `assume h : A.` and `show A.`, and each full stop ends a step. A real checker
checks the sentences that `step` passes, and throws where one is wrong:

```ts
import { offsetAt, positionAt } from "@paidia/protocol";
import { serve } from "@paidia/worker";

serve({
  name: "proofs",
  step({ document: { text }, from, to }) {
    const at = from ? offsetAt(text, from) : 0;
    // Where the checked text may end: at the start, and after each full stop.
    const ends = [0, ...[...text.matchAll(/\./g)].map((stop) => stop.index + 1)];
    const end =
      to === "next"
        ? ends.find((end) => end > at)
        : to === "previous"
          ? ends.findLast((end) => end < at)
          : ends.findLast((end) => end <= offsetAt(text, to));
    return positionAt(text, end ?? at);
  },
  produce: {
    goals({ document: { text }, range }) {
      const checked = text.slice(0, range ? offsetAt(text, range.start) : 0);
      const hypotheses = [...checked.matchAll(/assume (\w+) : (\w+)\./g)].map(
        ([, name = "", type = ""]) => ({ names: [name], type: { text: type } }),
      );
      const goal = /show (\w+)\./.exec(text)?.[1];
      if (!goal || checked.includes(`show ${goal}.`))
        return { status: "ok", items: [{ kind: "text/plain", data: "No goals.\n" }] };
      const goals = [{ hypotheses, conclusion: { text: goal } }];
      return {
        status: "ok",
        items: [
          {
            kind: "application/vnd.playground.goals+json",
            data: { goals },
            text: `${goal} is left to show.`,
          },
        ],
      };
    },
  },
});
```

**Proof states in a built site.** A site can have the build write the states of a proof into its pages (`paidia pages`,
[playgrounds.md](playgrounds.md#proof-states)). The package needs nothing new for it, but it must

- declare `steps` in a variant's `features`;
- answer `playground/step` for `to: "next"` from `from` (none: the start);
- have an output with `follow: "cursor"` that needs a position, which the build produces at the end of each step.

A proof that does not check must end a step, or that output, with an error: that fails the build.

### Your titles in other languages

The titles that you give outputs, options and examples can be shown in the reader's language. Ship a JSON file for each
language and name it in the manifest: `"l10n": { "de": { "path": "l10n/de.json" } }`. It holds the titles by the ids of
the manifest:

```json
{ "outputs": { "run": { "title": "Ausgabe" } }, "examples": { "world": "Welt" } }
```

A page in German, Swiss German too, fetches the file as it loads the package, and shows its titles on the tabs, the
fields and the menus. A page in another language fetches nothing. What the file leaves out stays as the manifest has it,
and a site may say other titles than yours. The build writes the hash. The kit fails a file that names what the manifest
does not declare.

## 3. Your files

A worker reads the files of its own package with `fetch`, and nothing else. List each in the `files` of its variant in
`source.json`. With `serve()`, a server that loads a WebAssembly module first is a promise:

```ts
serve(start());

async function start(): Promise<Server> {
  const { instance } = await WebAssembly.instantiateStreaming(fetch("compiler.wasm"));
  return { name: "toy", diagnose: (document) => check(instance, document.text) };
}
```

This is what a worker finds when it starts. It is the same under Node.js, in the kit and on a remote, so write no branch
for it. `@paidia/worker` declares `self.playground` with its types (`World`), so no cast is needed.

- `fetch("path/in/package")` answers your package's files, and only those.
- `self.playground.url(path)` is a `blob:` URL of a file, for a loader that wants a URL.
- `self.playground.starting(promise)` says that the worker is not ready before the promise resolves. `serve()` calls it
  for the promise of a server.
- `new Worker(url)` and `import(url)` take a `blob:` URL: that one, or one you make with
  `URL.createObjectURL(new Blob([code], { type: "text/javascript" }))`. The type is needed for `import()`.
- A worker that you start has no `self.playground`: send it what it needs. A module worker (`{ type: "module" }`) starts
  only in a variant that `requires` `threads`.

`self.location` is a `blob:` URL. Never build a file's URL from it.

### A large file that few programs need

A part of the standard library or a macro's compiler can come later. List it as `lazy` in `source.json`:

```json
{ "path": "lib/net.pack", "lazy": true }
```

Leave the worker's `fetch("lib/net.pack")` where it is needed. The page downloads the file at the first `fetch`, once,
and shows that. Run's label no longer counts it.

- Find out what the program needs, from its imports, say, before a compiler that reads synchronously starts.
- Keep no promise that was rejected, as in a cache of loaded files: the reader's next run should ask again.
- `importScripts`, `playground.url` and `new Worker` need the file there: `await fetch(path)` first.
- `paidia check` prints what is downloaded at the start and what is lazy. It gives a worker a lazy file only when the
  worker asks. The echo package (`packages/conformance/fixtures/echo/server.js`) has a small one.

[protocol.md](protocol.md#31-the-workers-world) has the rest (§3.1, "Lazy files").

## 4. A grammar

A TextMate grammar colours your code everywhere: in the editor before anything loads, in static pages (Shiki), in apps
and in VS Code. Use the conventional scope names: `keyword.control`, `keyword.operator`, `string.quoted`,
`comment.line`, `entity.name.function`, `variable.parameter.function`.

- **A parameter** is `variable.parameter.function`. The page colours that, and not the shorter `variable.parameter`.
- **No `markup.*` scopes.** A theme gives `markup.underline`, `markup.italic` and `markup.inserted` the styles of prose
  (underline, italics, strings, diff colours). A grammar that borrows them to get a colour makes parameters look like
  strings in italics. The kit warns of each.
- **Regular expressions** must work under Shiki's JavaScript engine. The kit checks every rule and tokenizes every
  example.

### Compiled grammars

A page translates each rule's Oniguruma pattern to JavaScript before it can colour anything, with a 17.8 kB translator.
`paidia package` does this once, and writes `<name>.tmLanguage.compiled.json` beside `<name>.tmLanguage.json`: the
grammar with its patterns translated, listed as `grammar.compiled`. A page fetches that file in place of the grammar, as
data, and downloads no translator.

The command keeps the file only where it gives the tokens of your examples and sample files as the translated grammar
does. When it cannot, it prints a line and ships the grammar alone, which still works:

```
my-language.tmLanguage.json: not compiled, shipped as source only: the pattern "(?:\\G|^)…" needs the translator's own RegExp (strategy: a \G inside an alternative, say), which is not data
```

An `end` or `while` that refers to what `begin` matched (`\1`) compiles. A `\G` inside an alternative does not: put it
first, or in a rule of its own, where the language allows. `--no-compile-grammar` leaves the file out. `paidia check`
fails one that is stale or differs.

### How it is typed

`editor` in `source.json` says how the language is typed:

```json
"editor": {
  "comments": { "line": "#", "block": ["/*", "*/"] },
  "brackets": [["(", ")"], ["{", "}"]],
  "quotes": ["\"", "'"],
  "indentAfter": [":"],
  "indentUnit": "    "
}
```

`quotes` are the characters that close what they open. Without the key it is `"` alone. List `'` only where a string
has it, and not where it is a type variable or a list's quote. Only characters of ASCII count: another, such as `„`,
does nothing. `indentAfter` lists the ends of a line after which the next one is indented.

| What the reader does | What the editor does with it |
|---|---|
| Ctrl/⌘+/ | comments the selected lines with `comments.line`, else with `comments.block`, or takes the marks away |
| types an opening bracket or a quote | puts its partner after the cursor, if the bracket is a single character |
| Enter after a line that leaves a bracket open, or ends in a text of `indentAfter` | indents by one `indentUnit` more than that line, however many brackets are open |
| Enter after a line that closes a bracket of an earlier line | goes back to where that earlier line starts, or stays a step further in while another bracket of it is open |
| types a closing bracket first on a line | moves the line back to where the line of its opening bracket starts, if the bracket is a single character (`end` moves nothing) |

What counts as a bracket or an end:

- A bracket or a text of `indentAfter` that starts with a letter counts as a whole word. A comment after it is passed
  over.
- A bracket in a string or a comment does not count.
- Nor does a bracket that is a character (`'('`). The grammar's scope `constant.character` says so.
- Nor does a bracket or a text of `indentAfter` in a symbol (`:do`), by the scope `constant.other.symbol` or
  `constant.language.symbol`. The brackets of a list of symbols count: they have `punctuation` too.

The plain text field (`editor="plain"`) uses `indentUnit` alone, and Enter keeps the line's indent there.

### Word characters

`editor.wordChars` lists the characters that a word has besides letters, digits and `_`: Koka's `-'?`, OCaml's `'`. The
word at the cursor, which completion filters by, and word motions (Ctrl+arrow, double click) then treat `foo-bar` or
`x'` as one word. Without it, completing `foo-ba` offers nothing for `foo-bar`, because the word under the cursor is
`ba`.

Give only the characters that an identifier really has. Letters, digits, `_` and whitespace are not allowed. The kit's
option `wordCompletion` checks it.

### Line numbers

The editor numbers the lines. Set `editor.lineNumbers` to `false` where those numbers would mislead: in a text with
numbers of its own, such as the moves of a chess game, or in one that nobody reads by its lines. Keep them where a
message names a line, as a compiler's do. The Markdown plugins write it into the page, so that the code without scripts
stands at the same place.

### Long lines

A long line scrolls inside the editor's box. Set `editor.wrap` to `true` for a text that is mostly prose, such as a
document with code between its paragraphs: its long lines then wrap. A page says otherwise with `wrap="false"`, and the
reader with the button Wrap lines. The Markdown plugins write the choice into the page, so that the code without scripts
has the same lines.

### Symbols by name

If your language is written with symbols that no keyboard has, let the reader type them by name. Name a table in
`source.json`, and put it beside the grammar:

```json
"editor": { "abbreviations": { "path": "symbols.json" } }
```

```json
{ "to": "→", "r": "→", "bN": "ℕ", "<>": "⟨$0⟩" }
```

The reader now types `\to` and gets `→`. `$0` is where they type on: `\<>` puts the cursor between the two brackets.
The editor shows them the names, so nobody needs to know one: a `\` opens a list of all symbols, in the order of your
table, and the pointer on a symbol says how it is typed. [playgrounds.md](playgrounds.md#symbols-by-name) describes
what the reader sees.

- **Take the names that your readers know**, from the language's other editors (Lean's extension, Agda's input
  method). Put the most useful symbols first. Several names may give one symbol.
- **`leader`** is another character than `\` where that one is often used in your language: ``"leader": "`"``.
- **Names may be as short as one character**, so a table serves for the keys of a language like APL too. The space alone
  may be a name as well (`" ": "‿"`), but no other name has white space.
- **Say what a symbol is called** where its name does not: `"r": { "symbol": "↑", "title": "Take, Prefixes" }`. The list
  then shows the title too, and a reader who writes `take` and presses Ctrl+Space finds the symbol.
- A name that begins a longer one (`to` and `top`) is replaced when the reader types a character that ends it, such as
  a space. The space stays.
- In a string nothing is replaced, since `\n` is the language's own there. The grammar says what a string is.
- In a program from a shared link, outputs that follow the typing stop at a symbol until the reader presses Run again, as
  they do at any completion that is taken.

The symbols that a completion of your language server offers after a `\` would be there twice: leave them out.
`paidia check` reads the table. Its form is in protocol §2, `editor`.

## 5. Build it and check it

Build the workers as your project builds anything. `templates/typescript/build.ts` bundles the server into one classic
script with Vite. `templates/rust/build.ts` runs cargo and wasm-bindgen, and collects the licences of the crates. Put
the scripts, the grammar, the examples and `source.json` in one directory, `build/` say. Then:

```sh
paidia package build dist   # dist/ is the package: the files and manifest.json
paidia check dist kit.json
```

`paidia` is the command of the npm package `@paidia/core` ([frameworks.md](frameworks.md#the-npm-packages) says how to
install it). `kit.json` holds options for the check ([below](#the-conformance-kit)).

- **A mistake in `source.json`** is named before any file is read. With
  `"$schema": "https://paidia-dev.github.io/schemas/source.v1.json"` as its first key, your editor names it as you type.
- **`dist/` is new or empty, or it holds a package.** Then `package` replaces everything in it once the new package is
  whole, so a build that fails leaves the old one. Any other directory it refuses. A `.git` in `dist/` stays, for those
  who keep the package in a repository.

### With Nix

`lib.mkLanguage` runs the same code, and gives the same directory. In your project's flake, with this repository as an
input `paidia` (a template's `flake.nix` is this in full):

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

- **`mkLanguage` also takes** `id` (another id than `source`'s), `partBytes` (another size of parts),
  `compileGrammar = false` (leaves the compiled grammar out) and `nodeModules` (where Shiki, which compiles the grammar,
  comes from; by default this flake's own).
- **A package names no store path,** so that a copy of the built directory moves nothing else. `mkLanguage` fails the
  build if one does. In a Vite build, set `resolve: { preserveSymlinks: true }`, because its module comments name the
  store path that `node_modules` links to. In a Rust build, pass
  `lib.rustRemapFlags { toolchain, cargoVendorDir }` as `CARGO_BUILD_RUSTFLAGS`, because its panic locations name the
  toolchain and the vendored crates.

To offer the package to other flakes as a module, see [From your project's flake](#from-your-projects-flake).

### The conformance kit

The kit starts your workers under Node.js, sends them what a page sends, and names each failure.

```sh
paidia check dist                  # on a built package
paidia check dist kit.json         # with options
paidia check dist --engines engines   # the same with every worker on a remote of this machine (protocol §8)
paidia check dist --remote <url>   # or on a remote that is running
```

In a flake it is `lib.checkLanguage`, and `lib.checkLanguageRemote` for a remote, with the same options.

**The kit is no sandbox.** It and `startPackage` run a package with the rights of whoever starts them. Do not run them on
a package that you do not trust.

#### Options

Give the kit at least `diagnostic` and `invalid`, and one option for each thing that your server answers. `kit.json` of
the TypeScript template:

```json
{
  "invalid": { "text": "\\x x" },
  "diagnostic": { "text": "\\x x" },
  "hover": { "text": "(\\x. x) y", "line": 0, "character": 8, "contains": "y" },
  "completion": { "text": "id = \\x. x;\nid", "line": 1, "character": 0, "label": "id" }
}
```

| Option | Needs | Passes when |
|---|---|---|
| `diagnostic` | `text` | the server reports at least one diagnostic |
| `invalid` | `text` | every `change` output answers it with `error` and items. Usually the same text as `diagnostic.text`: a document the package cannot parse |
| `hover` | `text`, `line`, `character`, `contains` | the hover's **plain text** (fences removed) contains `contains` |
| `completion` | `text`, `line`, `character`, `label` | the completion list has an item `label`, and no snippet in it has a place that never closes. `${1:x}` in an item that is plain text is a warning |
| `inlayHints` | `text`, `range?`, `contains` | a hint's label contains `contains` |
| `signatureHelp` | `text`, `line`, `character`, `contains` | a signature's label contains `contains` |
| `definition` | `text`, `line`, `character`, `target?` | the server gives a place, starting at `target` (`{ line, character? }`) if given |
| `wordCompletion` | `text`, `line`, `character`, `label` | the manifest has `editor.wordChars`, `label` has one of them, and completion offers `label` |
| `documentContext` | `text`, `files` (`{ name, text }[]`), `setup?`, `prelude?` | `text` uses the files: an error without them, none with them (below) |
| `input` | a list of lines | each `playground/input` names a running produce and fits the protocol. The kit answers the lines in turn, then the end of input. Without the option a worker reads `stdin` |
| `waits` | `text` | the program prints, waits (a timer, an `await`) and prints again, and two of it at the same time each give what one gives alone. For a language that can wait and has no example that does |
| `endless` | `text` | the program prints and has no end, and the kit can stop it (below) |

- **`diagnostic`** counts the first list that the server publishes. For a variant that declares `checking` (the kit
  names it) it counts the last one, once a `playground/checking` says that nothing is left to check.
- **`documentContext`** puts the files after the hidden parts, and tells them three times with the text unchanged. With
  another file in place of these the server reports an error, with them none, with no file one again, and none in a
  hidden line. It is for a language that `readsFiles`. Without the option the kit says that this is not proved, and with
  it the manifest must say the word.
- **`endless`** is stopped once it printed. The first example must then run in the same worker. The kit does it again
  after a program so fast that it met the limit on output first. A worker that computes on is no failure: the kit says
  that a page restarts it.
- **An option that the kit does not know,** or one of the wrong shape, is refused: `checkPackage` throws a `TypeError`
  that names it, and `paidia check` exits 2.
- **A key of the manifest that no page reads** is a warning, which names the key that it was likely meant to be. In
  `source.json` it is an error.

#### Examples

An entry of `examples` in `source.json` has a `name` and a `path`, and may say:

| Key | What |
|---|---|
| `expected` | a file with all that Run prints, or `{ <output id>: path }`, a file for each output, of any trigger; as `itemsToText` prints it (protocol §5.3) |
| `status` | `error` for an example that shows an error; without it `ok` |
| `fails` | the outputs of Run that show an error where the others do not: `["run"]` for a program that compiles and then fails |
| `setup`, `prelude`, `tests` | the hidden parts, as a page gives its own |
| `files` | the files beside its code, a list of `{ path, source }`: its name there, the package's file |
| `stdin`, `argv` | the input it runs with: a file's path, a list of strings |

The kit runs each example as a page would. It composes the document (`composeDocument`), and tells the workers its files
and where its code starts. With each run it sends the tests, the input that an output takes and the default of each
option. It compares the status for every example, also for one with no expected text.

Name what an example needs: a page's menu of examples opens it with all of that. Without the word, the menu offers an
example that fails. The name is what the store and a share link keep of an example with files, arguments, hidden parts or
tests, so do not change it without need: a program of a reader's that names the old one is then its code alone.

**Write the expected files with the kit:** `paidia check <package-dir> --update <examples-dir>` writes the `expected`
files that it would compare into `<examples-dir>`, each named relative to its example's directory. Review the diff, then
commit. A new example starts so: until its file is there, the check `expected files` fails and names this command, and
everything else is checked. In a flake, run it from an app (`nix run .#<id>-expected`), never as a check.

#### What it checks

For every package:

- the manifest, the files, the `l10n` files and the grammar;
- `initialize`, and the editor's questions for which you gave an option;
- the same questions again through the page's own session, on workers that it initializes as a page does, with its
  features and a locale (the checks named `session …`). They must name the same features there as to the kit's client;
- every output on every example, once for each trigger that it declares, with the example's hidden parts composed as a
  page does. It compares the text with the example's `expected`;
- Stop: a cancelled run is answered, and the first example runs after it;
- that runs at the same time do not mix (`runs together`, below);
- that the worker requested nothing outside its files;
- that no worker ends by itself (below).

Where the package declares it:

- each addition of an output, on the first example: `takes` with a line of input and an argument, each value of each
  option, `session` (two sessions, a reset, a release), `follow` at two carets;
- `tests`: every example's tests pass, an empty program does not pass, and without tests there is no verdict;
- `steps`, `checking`, `inspect` or `viewRange`, as a page that draws every kind (the checks named `steps: …`): the
  features agree, steps on the first example, `checking`, the lines in view, and a tag's detail. That is on the first
  tagged item of any example, at its end or, for an output that needs a place, at the end of its lines;
- a worker that does not serve `outputs`: the other workers started alone answer the first example's outputs, and Run
  prints what the example expects (`outputs alone`);
- a worker that asks for incremental sync: a text put together by a change with a range gives what the same text gives as
  a whole. That is the runs and, with `diagnostic`, the places of its diagnostics, in any order. Without an example that
  prints something, or without `diagnostic`, the check passes and says `not proved`.

With `invalid`: each `change` output answers a document that it cannot be produced from with the status `error` and its
reason (protocol §5.2).

**`runs together`** sends at once two examples, another output, the example that waits longest twice, one that asks for
a line twice, a button of an item and a run that is stopped. Where something waits, it sends them again in the opposite
order. Each must give the status, the text of each stream and the items that it gives alone.

- The kit types a line only once nothing else moves. A run may wait for its turn: the kit's patience is for the time in
  which no run says anything.
- Where no example waits or asks, the check passes and says `not proved`. Give a program that waits as the option
  `waits`.

**No worker ends by itself:** it does not throw, and does not close itself before `shutdown`. On a remote, every end
before the kit's own is a failure, also one after `shutdown`. What the worker would have answered fails at once, with its
words, and so does a check named `… worker <id>`. While runs are under way at the same time, the check `runs together`
fails instead. What the other workers answer is still checked.

**Variants.** The kit runs these checks once for each variant, by index as `startPackage`'s `variant` counts them. Each
is named by its workers' runtimes: `server:js`, or `server:js#1` with its index after a variant of the same name. A
variant whose probes this Node.js lacks is skipped, with the probes that it lacks. Every later variant must answer as the
first did (`server:js#1: as server:js`): the same `serverInfo` at `initialize` (the language and its version) and, on
each example, what Run shows and its statuses.

### A language's own checks

A behaviour that the kit does not check, such as a limit, an input or an output of your own, gets a check of its own: a
script for Node.js on the built package, which a flake check can run. `@paidia/core/conformance` starts the package's
workers as a page does, in the world that the sandbox frame gives them. It follows semver.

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

**`startPackage(dir, options?)`** starts the workers of the package in `dir` and initializes them.

| Option | What |
|---|---|
| `variant` | runs that variant, whatever this Node.js lacks, and rejects if it does not start. By default the first runs whose requirements hold and whose probes pass, with the page's fallback. (`threads` holds in Node.js) |
| `remote` | `{ url, ticket? }`: runs every worker through that remote. A worker with no browser variant runs only so |
| `features` | the features of a page to name and to serve (below); without it, none |
| `kinds` | the kinds of items that the page can show, by default all of this version. With fewer the package runs as on an older page, and a run rejects once it gives an item of another kind without a `text` (`code` `protocol`) |
| `roles`, `locale`, `timeoutMs` | the roles whose workers start; the page's language; how long `initialize` may take |

- `features: { input: [lines] }` answers each `playground/input` with the next line of the one list, which every run
  shares, and then with the end of input.
- `features: { checking: true }` takes `playground/checking`. `pkg.diagnostics` then waits while the worker says that it
  has ranges left. That holds for a variant that declares `checking`, and for a remote-only worker whose
  `remote.features` does.

**The package that it gives:**

| Member | What |
|---|---|
| `run(text, options?)` | runs a text as a document of its own and closes that: `{ status, stdout, stderr, diagnostics, verdicts, items }`, the two streams as plain text |
| `open(text, { uri?, context? })` | opens a document and returns its URI; under a URI already open, replaces its text. `context` is what goes with it (`{ files, firstLine, codeStart, afterLength }`) |
| `produce(params, options?)`, `action(…)` | one run of an output or of an item's button, as `{ status, items }`, the streamed items first |
| `diagnostics(uri)` | the diagnostics published since the document was opened, or the next |
| `unchecked(uri)` | whether the worker's last `playground/checking` of the document names ranges left. After a `timeout` it tells a worker that still checks from one that published nothing |
| `request(method, params, { timeoutMs? })`, `notify`, `onNotification` | any other message, by its JSON-RPC method; answers are not checked |
| `manifest`, `variant`, `initialized` | the checked manifest, the variant that runs, the answer to `initialize` |
| `restarts` | grows each time the workers stopped by themselves (a run past its limit, a crash): what runs left in a session is gone then |
| `close()` | stops the workers |

- **`run` takes** `output`, `stdin`, `argv`, `options`, `files`, `tests`, `session` and `firstLine`, and what `produce`
  takes. `output` is by default the first that Run starts, and with `tests` the first that answers tests. `firstLine`
  says how many lines at the start are the page's own.
- **`run` and `produce` take** `timeoutMs`, `signal`, `onItems` and `onStep`. The limit is the page's: the output's
  `timeoutMs`, for each step that the worker names. After a timeout the workers restart as on a page.
- **A run that fails rejects** with a `RunError`, whose `shown` has what it showed until then, by the names of `run`. A
  run or request past its limit is the page's `PlaygroundError` (`@paidia/protocol`): `code` `timeout`, with `output`,
  `step` and `ms`. A run that prints too much has the `code` `output-too-long`. A worker's own error is an `RpcError`
  (`code`, `message`, `data`), made as that of `@paidia/worker`: `new RpcError(code, message, data?)`.
- **A run that `signal` aborts** rejects with the signal's own reason, which has no `shown`.

Beside it the module has `itemsToText(items)`, what a run prints as an example's `expected` has it;
`hoverText(contents)`, a hover's plain text; and `checkPackage(dir, options)`, the conformance kit itself, as a list of
findings.

### Publish it

A language is published as an npm package. Any site can take it from there, whether it is built with Nix, with npm or
by hand:

```sh
paidia package build npm --npm @me/my-language
npm publish ./npm --access public
```

- **The name** is yours to choose, in your npm scope or a free one. A template's `package.json` has these commands as its
  script `npm`, with the template's name after `--npm`: put yours there first.
- **The version** is the `version` of `source.json`; `--npm @me/my-language@1.2.1` says another.
- **The new directory** holds `package.json` with your `license`, a README and `cdn/`, which has everything that a page
  fetches. The command writes these three again over their earlier build. It refuses a directory that holds anything else
  beside them (a `.git` stays).
- **In a flake** it is `lib.mkLanguageNpm pkgs { package; name; }`.

A site then uses it in one of these ways:

- it installs the package and builds it in: `paidia site public/paidia node_modules/@me/my-language`;
- it has no build, and loads the package from a CDN that mirrors npm, checked by a hash ([cdn.md](cdn.md));
- its flake takes your flake's package, or your module ([§6](#6-put-it-on-a-site)).

## 6. Put it on a site

With the command, from built packages and from npm packages, side by side
([building.md](building.md#with-the-paidia-command)):

```sh
paidia site public/paidia --base /paidia/ dist node_modules/@someone/their-language
```

On a page:

```html
<paidia-playground language="my-language">your example</paidia-playground>
```

[sites.md](sites.md) is the site author's page: installing, the headers, and what a playground can do.

### With Nix, in a site's flake

A site whose flake imports `flakeModules.default` names your package:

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

- **`paidia.languages.<name>`** is one language of the directory: `package` (from `lib.mkLanguage` or another flake), or
  `engine` ([below](#engines); by default the name itself, with its arguments). `enable` is on when either is set.
- **`packages.playgrounds`** is the directory. It holds each file as `blobs/<sha256>.<ext>`, and no base.
- **`checks.playgrounds`** checks it: it builds, its index lists a valid manifest for each package, every blob is there,
  and no id or alias names two.
- **`paidia.site`** (a built site) adds `checks.playgrounds-site`, which verifies the site's headers as its host serves
  them (`lib.checkSite`, [hosts.md](hosts.md#what-verify-checks)).

### From your project's flake

A project that makes a language, or a library for a ready-made one, can export a flake-parts module. A site imports it
beside `flakeModules.default`, and gets the language without naming its package.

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

`package` is a package, `pkgs: package` or `{ <system> = package; }`.

A module that adds a library to an engine of `paidia-dev/languages` sets `paidia.languages.ocaml.libraries` itself. It
takes the library from `withSystem`, the project's own, so that the exported module reaches the project's packages from
the site's flake:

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

An **engine** here is a function that builds a package from arguments, `pkgs: args: package`. The arguments are such as
`id`, `name`, `aliases`, `libraries` and `sources`. `paidia-dev/languages` is a flake that offers its languages so, and
says what each takes.

- **To offer engines,** a flake exports them (`lib.mkEngine` makes one) and sets the registry of the module,
  `perSystem.paidia.engines`, which is empty by default.
- **To use one,** `paidia.languages.<name>` builds `engine` (by default the name) from the registry with the arguments
  given. Several packages from one engine, each under its own id, name and aliases, are several attributes of
  `languages` with the same `engine`.
- **Several modules may add to one language.** A list concatenates and an attribute set joins by name. Two modules that
  set the same name, or the same argument that is not a collection, are an error.
- **To rename any package,** use
  `lib.renamePackage pkgs package { id; name ? …; aliases ? [ ]; }`. It links the files and writes a new manifest, whose
  `languageId` keeps the id by which the language server knows the language.

### The packages that bundle your workers

This is for a project that takes a commit of the framework from its flake input, not from npm. It installs
`@paidia/protocol` and `@paidia/worker` from there, as a site does
([frameworks.md](frameworks.md#installing-from-the-nix-store)) but alone:

```nix
nodeModules = inputs.paidia.lib.mkNodeModules pkgs { npmRoot = ./.; core = false; };
```

`npmRoot` holds the project's `package.json` and `package-lock.json`, whose lock may name `@paidia/core` too, for its
command. With `core = false` a change to the framework's UI leaves the language's derivation, and its entry in a binary
cache, as it was.

- `lib.npmWorkerOverrides pkgs` is the same for a project that calls nixpkgs' `importNpmLock` itself.
- `lib.checkLanguageInputs pkgs [ package… ]` checks that a package reaches no other file of the framework.

## 7. A toolchain that runs on a remote

Some toolchains cannot run in a browser or are too big to download: a prover with its libraries, a native compiler. A
site can run such a package's workers on a machine that it operates, a **remote** ([remote.md](remote.md)). The page's
code, the messages and the outputs are the same. The worker is a process in a **jail**, which has no network and sees
only what you name.

Start from `templates/native/`: the λ-calculus as a command-line tool (`lambda check`, `lambda run`), the Rust template's
crate built for the host. It stands for a compiler that a site cannot port. Its `flake.nix` is a whole project with the
commands below.

Such a **native package** has no browser variant. Its worker declares `remote` in `source.json`, and
`lib.mkLanguage`'s `remote.<worker>` gives the command that starts it, in one of three ways:

| Way | For | Shows |
|---|---|---|
| [`exec`](#commands-exec) | a compiler or an interpreter: commands that run the code. You write no worker | the program's text, errors and pictures |
| [`lsp`](#a-language-server-lsp) | an existing language server | hover, completion and its diagnostics |
| [`command`](#a-worker-of-your-own-command) | a worker of your own | more: the steps of a run, tables, an answer while the reader types, a session |

A package may have a worker of each, such as one with `lsp` that serves `["lsp"]` and one with `exec` that serves
`["outputs"]`.

The package holds only a hash of the command, because the command names store paths and a package may not. The command
itself is beside it, in `passthru.native`, and `lib.mkRemoteEngines` gives a remote both.

### Try the native template on a page

`nix flake check` runs the template's programs through a remote on your machine. To see them on a page:

1. Copy the template, and build the package and what the remote runs, each with a link of its own.

   ```sh
   mkdir my-language && cd my-language
   nix flake init -t github:paidia-dev/paidia#native
   nix build --out-link package
   nix build .#engines --out-link engines
   ```

   In a git repository, `git add` the folder before the builds.
2. Put the package into the directory of a site.

   ```sh
   paidia site public/paidia --base /paidia/ package
   ```

3. Save the page as `public/index.html`. `remote="run"` names the remote; without it Run says that the language cannot run
   here.

   ```html
   <!doctype html>
   <meta charset="utf-8">
   <title>λ-calculus</title>
   <link rel="stylesheet" href="/paidia/element/static.css">
   <script type="module" src="page.js"></script>
   <paidia-playground language="native-template" remote="run">
   <pre><code>id = \x. x;
   id y</code></pre>
   </paidia-playground>
   ```

   Save its script beside it, under the name in `src`. It tells the page where the remote `run` is, and where to get a ticket for it:

   ```js
   import { configure } from "/paidia/element/define.js";

   configure({ remotes: { run: { url: "/remote/", ticket: "/remote/ticket" } } });
   ```

4. Start a remote that also serves the site, and open the address that it prints after `site`.

   ```sh
   paidia-remote engines --site public --jail unsafe-process
   ```

Press Run. The button names the machine that the remote runs on, and your press agrees that the code goes there. The page
then shows `y`. `--jail unsafe-process` holds nothing back: a
program runs with your rights. Use it only on your own machine, and with code that you trust.
[remote.md](remote.md) has the rest: a jail, a site of your own, tickets.

`paidia` is the command of `@paidia/core`, and `paidia-remote` that of `@paidia/remote`.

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

In `source.json` the worker is
`{ "id": "exec", "serves": ["lsp", "outputs"], "variants": [], "remote": { "startMs": 5000 } }`. `startMs` is the page's
patience with a cold start.

**A step** is a command, an argument vector without a shell. An output with the name of a step runs the steps up to it,
any other runs all of them, and a step that fails ends the run. The last step gets the output's `argv` and the reader's
`stdin` where the output `takes` them. A step is over when its program and what it started in its process group have
ended.

**Each run starts in a new directory** that holds the code, saved as `file`, and the files beside it. (Say `readsFiles` in
the manifest if your tool reads them.) The directory is removed afterwards. It is `HOME` too, so a tool that keeps its
settings or a cache there starts afresh in each run. Runs go side by side. The jail holds a reader's session, not a run:
what a program writes elsewhere under `/work` or `/tmp` lasts as long as the session, and other runs of the session can
read and change it.

**`check` must not run the program.** It names the step that finds errors before Run, for a worker that serves `lsp`; one
without the other is refused. The steps up to it run whenever the reader pauses, so **none of them may run any code of the
text, or of a file beside it**.

- That rules out an interpreter on the code.
- It also rules out a compiler that runs some of the code while it compiles: macros, evaluation at compile time, `#eval`
  in a prover, shell escapes in TeX, a build or configuration file that the tool loads from its directory. Turn that off
  in the tool, or name no `check`.
- Each pause starts the tool on the site's server and counts for the session's CPU time. One check goes at a time, and
  none while a run compiles.

**`diagnostics`** draws the step's lines `file:line:column: severity: message` on the code when the step ends; the rest is
text. Column and severity may be missing (`main.src:3: message` is an error). Columns count bytes, as most compilers count
them (gcc with `-fdiagnostics-column-unit=byte`); `diagnostics.unit = "utf-16"` is for one that counts as JavaScript does.

**What a step prints is shown as it comes**, up to 256 KiB in a run (`maxOutput`).

- It prints into a pipe, and most runtimes hold some kilobytes back there. So a program that prints and waits shows
  nothing. Turn that off in the tool: `setvbuf(stdout, NULL, _IOLBF, 0)` in C, `env.PYTHONUNBUFFERED = "1"` beside `exec`
  for Python, `stdbuf -oL` in front of a C program that you cannot change. The kit's option `endless` finds it.
- A program that prints its own path prints another in each run, since the directory's name differs. Leave it out of what
  an example expects.

**`shows`** names pictures that the step leaves in its directory: SVG, PNG, JPEG and WebP files, `*` standing for any
characters. The output names their kinds in `kinds`.

**A cache** that a tool should keep between runs needs a place outside the run's directory, given through `env`
(`env.XDG_CACHE_HOME = "/tmp/my-language"`). `/tmp` lasts as long as the reader's session and holds 16 MiB in a jail.
`/work/cache` may hold more (`limits.diskMiB`), but `/work` is there only in a jail, and the checks below run without one.

### A language server: `lsp`

`remote.<worker>.lsp = [ "${server}/bin/my-language-server" "--stdio" ]` puts a bridge in front of a server that speaks LSP
on stdio. It saves each open document as a file, so that a server which reads imports from disk finds them, and rewrites
the addresses of documents and places. It does not bring the files beside the code, so such a package does not say
`readsFiles`.

### A worker of your own: `command`

Any program that speaks the protocol on stdio (protocol §3.2). With `@paidia/worker` it is the `serve()` of §2 on
`stdioEndpoint()`. This one runs a tool that prints as before and also writes each step of the program to the file
descriptor 3, and shows the steps ([The steps of a run](#the-steps-of-a-run)):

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
- The world of a browser's worker is not there: no `self`, and no `self.playground`. A file that belongs to the worker is
  a path in the command.
- `PAIDIA_WORK` is one directory for all runs of a session, so each run makes its own. A program of the reader's ran
  there: do not follow a link or wait at a pipe when you read what it left. The descriptor above leaves nothing to read.

### Limits, and what the jail holds

- **Files.** Nix finds everything that a command and `env` name, and the jail may read that and nothing else of the host.
  `closure = [ … ]` adds a path that only the program itself knows.
- **No network,** and your program cannot see another session
  ([remote.md](remote.md#what-a-jail-cannot-do-and-what-tests-it)). No program in it can watch files (`inotify` fails with
  `EMFILE`): a server hears of changes from the page.
- **Time.** What bounds one run is its output's `timeoutMs`. `limits.cpuSeconds` is for all runs of a reader's session
  together: leave it out, or a few long runs end the session.
- **`limits`** asks for less than the operator's.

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

The last starts a remote on this machine that has no jail. In a jail only paths of the Nix store are there: a command for
one names such paths, and `closure` lists each that it needs, as `nix path-info -r` prints them.

### Checks and the site

`checkLanguageRemote` and `paidia check <dir> --engines <engines>` run the kit through such a remote. When a worker does
not start, they say what it wrote to stderr. [A language's own checks](#a-languages-own-checks) has a check of your own
through one.

A package with no browser variant runs only on a remote, so a site must configure one. `paidia site` and
`lib.mkPlaygrounds` take it like any other, and its page's Run asks the reader before the code goes to the remote.
The playground names the remote: `remote="<name>"` ([above](#try-the-native-template-on-a-page)).

## Browser tests of your package

`@paidia/core/testing` runs a built directory in a real browser, from any project: it reads nothing but the directory
that it serves. The directory is a small site: a page with the element, and beside it what `packages.playgrounds` builds
(or `paidia site`).

```ts
// playwright.config.ts: serve the built directory, with strict headers (`--mode none` or `site`: others)
webServer: { command: "npx paidia test-server dist --port 4310", url: "http://127.0.0.1:4310/paidia/index.json" },
```

`dist` holds your page and, in a folder `paidia`, the playgrounds directory. The server finds that one by its `index.json`
and `headers.json`, and does not start if there is none. Keep your own files out of it: the next `paidia site` refuses a
directory with a file that it did not write.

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

- **Open each page with `openPage(page, url)`,** the harness page too. `page.goto` can wait for ever in WebKit on a loaded
  machine, because the test server's headers isolate the page.
- **The handle calls the element's public members only** ([elements.md](elements.md)), so a test written with it survives
  changes inside the framework.
- **`startTestServer({ dir, mode })`** does the same from a test's own setup, and returns `{ url, requests(), close() }`.
  `requests()` is what the page fetched since the last call, for a test that the sandbox fetches nothing.

### A package that runs on a remote

Name the remote to the test server: `startTestServer({ dir, remote: { url, ticket } })`. For a test it is one on loopback,
`startEngineServer` of `@paidia/remote/testing`, which must take the test server's origin. The page gets the remote from
its server, never from its URL.

The server adds the remote to the page's `connect-src`. It tells the harness page (`packages.test-harness`, served beside
the directory) where the remote is at `/__remote`, with a fresh ticket at each `/__ticket`.

On that page, `window.harness.playground(id, host, { code, remote: true })` draws a playground of the package into a new
`#<host>`, every worker on the remote first. Its Run names the remote's host, and a press of it is the reader's consent. Of
a second playground the worker there hears nothing until your test presses Run or a key in it.

## Checklist

The files and the server:

- [ ] Every worker is one classic script and loads its files through `fetch` and `self.playground`.
- [ ] Each output of the manifest has its function in the worker.
- [ ] A run evaluates `textDocument.text` where the request has one (`serve()` sees to it).
- [ ] Positions are UTF-16 code units, as LSP and the editor count.
- [ ] The grammar passes the kit; examples cover an error (`"status": "error"`).

The outputs:

- [ ] An output declares at least one trigger, and `needs` only with `demand`.
- [ ] Distinct results are distinct outputs; what one run mixes has `parts`. The better variant is first.
- [ ] An output that runs an exercise's tests declares `tests`, and an example with `tests` shows it.
- [ ] A language whose phrases end with a token (OCaml's `;;`) declares it as `document.terminator`, so that a hidden setup
      is a closed phrase.
- [ ] A language whose code can use a file beside it reads the files where it runs, marks no code as wrong for using one,
      says `readsFiles` and has an example with `files`. If its language server reads them, the kit has the option
      `documentContext`.

Runs:

- [ ] Each `run` starts fresh unless it names a session.
- [ ] A runaway program meets the page's time limit or its limit on output, and does not hang the editor. Put the language
      server in a worker of its own if runs can be long.
- [ ] Two runs at the same time do not mix: a run's state is its own, or runs begin one after the other
      ([Runs at the same time](#runs-at-the-same-time)). The kit's `runs together` does not say `not proved`, if a program
      of the language can wait.
- [ ] A worker that runs a program in steps (a toplevel's phrases, a check's properties) announces each with `step(name)`
      (`playground/progress`): the time limit then applies to each step, and a timeout names it.
- [ ] A worker that reads `firstLine` counts its own line numbers from the reader's code.

Size:

- [ ] No file in the built package is over 16 MiB: the build stores a larger one as parts
      (`partBytes` changes the size), which the page joins, so the worker sees it whole.
      Cloudflare Workers static assets accept no file over 25 MiB. A worker entry script must stay under the limit.
- [ ] Nothing to do for size on a static host: the build compresses every file whose extension
      hosts do not compress (anything but `.js`, `.mjs`, `.json`, `.wasm`, `.html`, `.css`,
      `.svg`, `.txt`, `.map`) when that saves 10 %, and the host decodes it, so the worker reads
      the original bytes. It takes gzip, or brotli where every variant with the file runs WebAssembly and that saves
      much more: 32 KiB in the file, and 512 KiB in all that a start fetches, or in a `lazy` file by itself. Data that barely shrinks is left alone.
      To keep a file as it is, give it one of those extensions.
- [ ] A file of some MB that most programs do without is `lazy`
      ([A large file that few programs need](#a-large-file-that-few-programs-need)).

Licences:

- [ ] Every file's licence is compatible with the sites that will serve it, and `license` in
      `source.json` names each licence a file of the package is under.
- [ ] The licence texts, the notices and the word where a source is lie in the package as files, not among the
      examples. A site's `licenses.txt` lists every file that the manifest does not name.
