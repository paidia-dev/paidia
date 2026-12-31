# The language-package protocol, version 1

This page is the reference for what a language package holds, and for how a web page talks to it. Read it if you
write a worker without the library `@paidia/worker`, or to look up an exact shape. To make a language playable,
start with [guide.md](guide.md).

The words that it uses:

- A **package** is a language as a directory of files. The **manifest** describes it.
- A **worker** is a program of the package: a script that runs in the reader's browser, in the background.
- The **host** is Paidia on the page. It starts the workers in a sandboxed **frame**, and sends them messages.
- An **output** is one result that a reader can look at. A **run** is one request for it, and an **item** is one thing
  that it shows.
- The **engine** is a package's workers as they run for one page. On a remote (§8) it is also what the remote holds of the
  package: its files and the commands that start its workers.
- Code or a package is **foreign** if the site did not write it, such as the code of a link that somebody shared.

| You want to know | Read |
|---|---|
| what a worker must do, and what is optional | [What every worker needs](#what-every-worker-needs) |
| what goes over the wire, from the start to a run | [A whole exchange](#a-whole-exchange) |
| what stands in the manifest | [§2](#2-the-manifest), [§3](#3-workers) for workers, [§5.1](#51-declarations) for outputs |
| what a worker can use, and how it reads its files | [§3.1](#31-the-workers-world) |
| what `lazy` means | [§3.1, "Lazy files"](#lazy-files) |
| what the page asks of a language server | [§4.1.1](#411-what-the-editor-asks-of-a-language-server) |
| how the page tells the code, hidden code and files beside it | [§4.2](#42-documents) |
| when a run or a worker is stopped | [§4.4](#44-timeouts-and-restarts) |
| how much a worker may send | [§4.5](#45-what-the-host-checks) |
| what a run gets, and what it answers | [§5.2](#52-methods) |
| how to ask the reader for a line | [§5.2, "A line from the reader"](#a-line-from-the-reader) |
| what an output can show | [§5.3](#53-items) |
| what may change within version 1 | [§7](#7-versioning) |

The same as code: the TypeScript types and validators are in `packages/protocol`, published as `@paidia/protocol`. The
JSON Schemas generated from them are in `schemas/`. These and `@paidia/worker` are under MIT OR Apache-2.0, so an
implementer of any licence may link them. The conformance kit, `paidia check` or `lib.checkLanguage` in Nix, checks a
package against this document.

## What every worker needs

| Message | What the worker does | Where |
|---|---|---|
| any | is one JSON-RPC 2.0 message as a string, both ways. Answer every request; one that you do not know with `MethodNotFound` | [§4](#4-the-connection) |
| `initialize` | answers what it can do | [§4.1](#41-initialisation) |
| `textDocument/didOpen`, `didChange`, `didClose` | keeps the text of each document | [§4.2](#42-documents) |
| `shutdown` | answers `null` | |

A worker that serves the editor (`lsp`) also publishes the diagnostics of each version of a document, an empty
list too ([§4.4](#a-text-that-you-do-not-come-out-of)).

A worker that runs programs (`outputs`) also answers `playground/produce` ([§5.2](#52-methods)). For each run it

1. says that the run begins, with an empty list of items;
2. runs `textDocument.text` where the request has one, else the open document;
3. starts from a fresh state, and keeps apart from other runs that are under way;
4. answers with a status, `ok` or `error`.

All else is optional. The sections and methods that only some packages need say so in their first line. These are the
largest:

| Only for a package that | Section |
|---|---|
| runs on a server of the site | [§3.2](#32-a-worker-on-a-remote), [§8](#8-the-wire-to-a-remote) |
| needs threads, or has a second build | [§3](#variants) |
| uses files beside the code | [§4.2](#the-files-beside-the-code) |
| checks the code by what the reader chose | [§4.2](#what-the-outputs-are-set-to) |
| has a runtime that can be interrupted | [§4.4](#the-interrupt-word) |
| asks the reader for input, keeps sessions, has buttons in its results | [§5.2](#52-methods) |
| checks a proof step by step | [§5.2.1](#521-stepping-checking-the-lines-in-view-and-a-tags-detail) |
| draws on a canvas | [§5.2.2](#522-a-canvas-that-a-program-draws-on) |
| draws a kind of result of its own | [§5.4](#54-renderers-of-your-own) |

## A whole exchange

The language Sums: each line is a sum of numbers, and a run prints the results. This is its worker, `server.js`,
with no library. Its `source.json`, its grammar and its examples are in the
[guide](guide.md#a-small-language-whole), with the same worker in TypeScript. With these files beside it in a
directory `build`, this is a whole package that needs no bundler: `paidia package build dist` builds it, and
`paidia check dist` checks it.

```js
/** The value of a line such as `1 + 2`. */
function sum(line) {
  if (!/^\s*\d+(\s*\+\s*\d+)*\s*$/.test(line)) throw new Error("This line is no sum.");
  return line.split("+").reduce((total, number) => total + Number(number), 0);
}

/** What is wrong with a text, as LSP's diagnostics. */
function check(text) {
  return text.split("\n").flatMap((line, i) => {
    if (line.trim() === "") return [];
    try {
      sum(line);
      return [];
    } catch (error) {
      const range = { start: { line: i, character: 0 }, end: { line: i, character: line.length } };
      return [{ range, severity: 1, message: error.message }];
    }
  });
}

const documents = new Map();
const send = (message) => self.postMessage(JSON.stringify({ jsonrpc: "2.0", ...message }));

/** Keeps a document's text, and says what is wrong with it: an empty list where nothing is. */
function told({ uri, version }, text) {
  documents.set(uri, text);
  const params = { uri, version, diagnostics: check(text) };
  send({ method: "textDocument/publishDiagnostics", params });
}

function produce({ textDocument }, request) {
  // An empty list first: the run begins.
  send({ method: "playground/items", params: { request, items: [] } });
  const text = textDocument.text ?? documents.get(textDocument.uri);
  const problems = check(text);
  if (problems.length > 0) {
    const kind = "application/vnd.playground.diagnostics+json";
    return { status: "error", items: [{ kind, data: problems }] };
  }
  for (const line of text.split("\n").filter((line) => line.trim() !== "")) {
    const data = { stream: "stdout", text: `${sum(line)}\n` };
    send({ method: "playground/items", params: { request, items: [{ kind: "text/x-ansi", data }] } });
  }
  return { status: "ok" };
}

/** The requests that this worker answers. */
const requests = {
  initialize: () => ({
    capabilities: { textDocumentSync: 1, experimental: { playground: { version: 1 } } },
    serverInfo: { name: "sums" },
  }),
  shutdown: () => null,
  "playground/produce": produce,
};

self.addEventListener("message", ({ data }) => {
  const { id, method, params } = JSON.parse(data);
  if (method === "textDocument/didOpen") told(params.textDocument, params.textDocument.text);
  if (method === "textDocument/didChange") told(params.textDocument, params.contentChanges.at(-1).text);
  if (method === "textDocument/didClose") documents.delete(params.textDocument.uri);
  if (id === undefined || method === undefined) return; // no request: nothing to answer
  const answer = requests[method];
  if (answer) send({ id, result: answer(params, id) });
  else send({ id, error: { code: -32601, message: `No method ${method}` } });
});
```

A page shows `1 + 2` and `40 + x`. The reader presses Run, corrects the second line to `40 + 2`, and presses Run
again. These are all the messages; `→` goes to the worker, `←` comes from it. Only the `initialize` of a real
page is longer: it has LSP's client capabilities, and names every kind of item that the page shows.

The start:

```
→ {"jsonrpc":"2.0","id":1,"method":"initialize","params":{"processId":null,"rootUri":null,"locale":"en","capabilities":{"experimental":{"playground":{"version":1,"kinds":["text/plain","text/x-ansi"],"features":[]}}}}}
← {"jsonrpc":"2.0","id":1,"result":{"capabilities":{"textDocumentSync":1,"experimental":{"playground":{"version":1}}},"serverInfo":{"name":"sums"}}}
→ {"jsonrpc":"2.0","method":"initialized","params":{}}
→ {"jsonrpc":"2.0","method":"textDocument/didOpen","params":{"textDocument":{"uri":"playground:///1/main.sums","languageId":"sums","version":1,"text":"1 + 2\n40 + x"}}}
← {"jsonrpc":"2.0","method":"textDocument/publishDiagnostics","params":{"uri":"playground:///1/main.sums","version":1,"diagnostics":[{"range":{"start":{"line":1,"character":0},"end":{"line":1,"character":6}},"severity":1,"message":"This line is no sum."}]}}
```

The first run, of a program with an error:

```
→ {"jsonrpc":"2.0","id":2,"method":"playground/produce","params":{"output":"run","textDocument":{"uri":"playground:///1/main.sums"},"trigger":"run"}}
← {"jsonrpc":"2.0","method":"playground/items","params":{"request":2,"items":[]}}
← {"jsonrpc":"2.0","id":2,"result":{"status":"error","items":[{"kind":"application/vnd.playground.diagnostics+json","data":[{"range":{"start":{"line":1,"character":0},"end":{"line":1,"character":6}},"severity":1,"message":"This line is no sum."}]}]}}
```

The reader's correction, and the second run:

```
→ {"jsonrpc":"2.0","method":"textDocument/didChange","params":{"textDocument":{"uri":"playground:///1/main.sums","version":2},"contentChanges":[{"text":"1 + 2\n40 + 2"}]}}
← {"jsonrpc":"2.0","method":"textDocument/publishDiagnostics","params":{"uri":"playground:///1/main.sums","version":2,"diagnostics":[]}}
→ {"jsonrpc":"2.0","id":3,"method":"playground/produce","params":{"output":"run","textDocument":{"uri":"playground:///1/main.sums"},"trigger":"run"}}
← {"jsonrpc":"2.0","method":"playground/items","params":{"request":3,"items":[]}}
← {"jsonrpc":"2.0","method":"playground/items","params":{"request":3,"items":[{"kind":"text/x-ansi","data":{"stream":"stdout","text":"3\n"}}]}}
← {"jsonrpc":"2.0","method":"playground/items","params":{"request":3,"items":[{"kind":"text/x-ansi","data":{"stream":"stdout","text":"42\n"}}]}}
← {"jsonrpc":"2.0","id":3,"result":{"status":"ok"}}
```

This worker computes without a pause, so a `$/cancelRequest` always comes after its answer, and it may ignore it. If a
program did not end, the page would restart the worker (§4.4).

## 1. A package

A package is a directory:

```
manifest.json           written by the build (`paidia package`) from what you give it
<grammar>.tmLanguage.json
<worker files>          scripts, .wasm modules, data: anything the workers read
<examples>
```

`manifest.json` lists every file with its sha256 and sizes. The host fetches the manifest and the grammar on its
own origin before the reader activates anything. It fetches the worker files only on activation, then checks
their hashes and hands them to the sandbox frame.

The rest of this section is what the build writes and the host reads. You need it only if you write a host or a build
tool of your own, or want to know how a large file travels.

### The directory of a site

`paidia site` puts packages into one directory with an `index.json`, which lists the packages, `frames` and `blobs`.

- **The worker files** are not under the package's path. Each is `blobs/<sha256>.<ext>` beside `index.json`,
  named by the hash of the stored bytes, and the host fetches it from there. A part has its own hash. A `.mjs`
  file ends in `.js`, whose type every server knows.
- **A package's path** holds its other files (the manifest, grammar and examples), which are named by their
  content too.
- **A file whose name begins with a dot** is left out of the directory, because a web server may read it as its
  settings. So a manifest names no such file: the build fails if one does.
- **Every path in `index.json`** is relative and stays inside its directory: no scheme, no leading `/`, no `.` or `..`
  segment. A host refuses an index with another.
- **Frames:** a host opens only its own elements' frame documents, never the `frames` of a package's index.
  `isolatedFrames` lists the documents for variants that need threads, when a package of the directory has one, and
  `rendererFrames` the one for renderers that compile WebAssembly (§5.4), when the site lets such a package draw.

A package's entry in `index.json` may carry:

- **`hash`**, the sha256 (hex) of the package's `manifest.json`. A host that checked the index (`configure({
  integrity })`, `data-sources` of the embed) then checks each manifest against it, and the manifest checks
  every file. `paidia site` and `paidia package --npm` write it.
- **`l10n`**, from a language tag to `{ path, hash }`, `path` relative to `index.json`: the package's titles
  with the site's own over them (`paidia site --titles`), files in the shape of the manifest's `l10n` (§2). A
  host reads these in place of the manifest's. The first tag it looks for that is listed has all that the
  directory holds for the language.

Each of a package's `variants` there also names its download: `bytes` (the compressed size of
every file, a file two workers list counted once: it is one `blobs/<sha256>` file), `runBytes`
(the part of it not marked `lazy`) and `roles`: `{ outputs?, lsp? }`, the compressed size
of the files not marked `lazy` of the workers that role needs, each file once, for the roles some worker serves.
A host may show a size before it has the manifest; one built before `roles` has none.

`index.json` may also list **`messages`**, the catalogues of the host's own words. They are the site's and not
part of a package: an object from a language tag (`de`, `pt-BR`) to `{ path, hash }`. `path` is relative to
`index.json` (`blobs/<sha256>.js`), and `hash` is the sha256 of that file. The file is `export default` followed
by one JSON object and `;`. The object is a flat record from a key to a text, with `$lang` its language and
optionally `@name` and `@dir` (`Messages` in `packages/data/messages.ts`); a key that it lacks is English. The
host reads the file as text, checks the hash, parses the JSON and never runs it.

### Large files are stored as parts

**No file in the built package is larger than 16 MiB** unless `--part-bytes` (or `mkLanguage`'s
`partBytes`) says another size; none a site serves is larger than 25 MiB (26 214 400 bytes).
Why: Cloudflare Workers static assets refuse a file over 25 MiB, and CDNs that mirror npm
limit files too. `paidia package` (`assemble`, which `mkLanguage` runs too) stores a larger file as parts:
`<path>.part0`, `<path>.part1`, … of at most that size each, and removes the original. A file
of exactly the part size stays whole. The worker is not affected: the host joins the parts, so `fetch(path)` and
`self.playground.url(path)` give the whole file under its own path. A script's embedded data
takes more room than the data (js_of_ocaml's `--file` about 2.5 times).

A file's manifest entry then carries `parts`: `{ path, hash, bytes, compressed }` for
each piece, in order. The entry's own `hash` and `bytes` are the whole file's, and `compressed`
is the pieces' added up. The host fetches each part, checks its sha256, and hands the worker
one file made of them, without a joined copy in memory; the whole file's sha256 is checked at
build time (the conformance kit), since the parts' hashes come from the same manifest. A
worker's entry script is never stored in parts.

### Files a host does not compress

**The build stores them compressed.** A static host compresses a response
only for some content types (Cloudflare: JavaScript, WebAssembly, JSON, HTML, CSS, SVG, plain
text, source maps). A file with another extension (`.bin`, `.so`, `.zip`, …) goes out at full
size. `assemble` therefore compresses every file whose extension is not `.js`,
`.mjs`, `.json`, `.wasm`, `.html`, `.css`, `.svg`, `.txt` or `.map`, if that makes it at least
10 % smaller. It does so before splitting, so parts are pieces of the compressed stream. The entry
then carries `encoding` and `decoded`, the size after decoding. Its `hash`, `bytes`
and its parts' are the stored bytes' (the stream's), and `compressed` is `bytes`: the stored
file is what a reader downloads. A worker's entry script is never encoded. The encodings:

- **`gzip`**, at its maximum level, for any file.
- **`brotli`** (RFC 7932), at level 11. Every variant that lists the file must have `runtime: "wasm"` and a `policy` other
  than `plain`, since a page unpacks brotli with a decoder in WebAssembly. Anywhere else it is an error of the manifest.
  The stream needs a window of at most 16 MiB, the standard's limit, and the host refuses one that needs more.
  `assemble` takes brotli for a file that it makes at least 32 KiB smaller than gzip does, where that saves at least
  512 KiB in what a page fetches at a time: all the files of a start together, a `lazy` one by itself.

The host checks each part's or the file's sha256 on the stored bytes. Then it decodes the stream piece by piece, with no copy
of the whole file in memory, and hands the worker the decoded file under its own path. The worker is not affected:
`fetch(path)` and `self.playground.url(path)` give the original bytes.

- A gzip stream goes through the browser's own `DecompressionStream`.
- Not every browser unpacks brotli for a page's script, and a page's policy lets the page compile no WebAssembly. So a sandbox
  frame that runs nothing else does it, with the framework's own decoder. An engine has one such frame at most. It opens before
  the files are asked for, and goes once the last of them is unpacked, or with the engine. The host takes from it only a file of
  the size `decoded`.

A site may store the other files so too. `paidia site --compact` writes the package anew: by the same rules it compresses each file that is not
encoded yet, whatever its extension, but for the workers' entry scripts. The worker gets the same bytes as before.

The conformance kit decodes the same way and checks that the decoded size equals `decoded`. Like the host it unpacks no further
than that.

## 2. The manifest

You write `source.json`, and the build writes `manifest.json` from it. The two have the same fields.
`source.json` has no `manifest`, `hash` or sizes, and names each file of a variant as its path (`"server.js"`,
or `"assets/*.wasm"` for every file that matches) or as `{ path, lazy }`. The
[guide](guide.md#a-small-language-whole) has a whole one.

- **The schemas** are `schemas/source.v1.json` and `schemas/manifest.v1.json`. With `"$schema":
  "https://paidia-dev.github.io/schemas/source.v1.json"` as the first key of `source.json`, an editor completes
  and checks it as it is written. The schemas also hold the limits that this text does not name, such as 8
  workers, 8 variants of each, 32 outputs and 64 characters for an output's title.
- **An unknown key** is an error in `source.json`, and a package is held to the schema word by word, so that its
  author hears of a mistake. A host may be older than a package. So it ignores a key that it does not know, and
  leaves out what names a word it does not know, with only what depends on it (§7).

A package needs these:

| Field | Meaning |
|---|---|
| `manifest` | `1`; the build writes it |
| `id` | the package's name, and what code fences say: `[a-z][a-z0-9-]*`, at most 64 characters |
| `name`, `version` | for people |
| `license` | an SPDX expression of at most 1024 characters (`MAX_LICENSE_LENGTH`), or `NOASSERTION` for a package that states none |
| `extensions` | file extensions, with the dot: up to 16 letters, digits and `_ . + -` |
| `grammar` | the TextMate grammar: `{ scopeName, path, hash?, compiled? }` ([below](#grammar)) |
| `workers` | one or more workers (§3) |
| `outputs` | what the package can produce: the tabs that the page shows before activation (§5.1) |
| `examples` | programs, which the kit runs and a page may offer ([below](#examples)) |

These are optional:

| Field | Meaning |
|---|---|
| `description?` | for people |
| `aliases?` | more code-fence labels (`ml` for OCaml) |
| `languageId?` | what `textDocument/didOpen` says as `languageId`, and what the package's own `code` items may name; default `id`. So a package published under another id stays the same language to its server |
| `editor?` | how the language is typed ([below](#editor)) |
| `document?` | `{ terminator? }`: text that closes a phrase, such as OCaml's `;;`. The host puts it on a line of its own after a hidden setup and after a prelude, where they are not empty (§4.2) |
| `readsFiles?` | `true`: the language can use the files beside the code ([below](#readsfiles)) |
| `readsSettings?` | `true`: the language server looks at what the outputs' options and parameters are set to, which the host then tells it with the document ([§4.2](#what-the-outputs-are-set-to)) |
| `groups?` | outputs that a page shows together under one name, one below the other: `{ id, title, shows }[]`, at most 8 (§5.1). A group's `id` is no output's, and no id in `replaces` or `retired` |
| `retired?` | ids of outputs that are gone: a host that holds stored results drops those of these outputs (§5.1, `replaces`) |
| `renderers?` | `{ kind, module, policy?, hash? }` for each kind of your own (§5.4) |
| `project?` | what a reader downloads as the project ([below](#project)) |
| `l10n?` | the package's titles in other languages ([below](#l10n)) |

`assemble`, the build, writes each `hash`: the sha256 (hex) of the file beside it. A host checks it before it uses the
file.

#### `grammar`

`path` is the grammar's file. `compiled` is `{ path, hash? }`: the grammar with its patterns translated to
JavaScript at build time, which a page reads in place of `path` (§6).

#### `examples`

`{ name, path, hash?, expected?, status?, fails?, setup?, prelude?, tests?, files?, hashes?, stdin?, argv? }`

The conformance kit runs each example. It composes the document as a host does (§4.2), and sends the files, the
tests and the input as a page would.

- **`expected`** is the text to compare with, as `itemsToText` prints it (§5.3). One file is for all that Run
  gives, in the order of `outputs` and without the verdicts of `tests`. `{ <output id>: path }` is a file for
  each output, whatever its triggers. One for an output that is not there is refused.
- **`status`** is `ok` by default, and `error` for an example that shows an error. The kit compares it with the
  status of each output of Run, whether or not the example has an expected text.
- **`fails`** is a list of outputs of Run, by their ids, that end with `error` where the rest end with `ok`: a program
  that compiles and then fails has `["run"]`.
- **`setup`, `prelude`, `tests`** are hidden parts, as a page gives its own. The program of an example with
  `tests` must pass them, and no code at all must not.
- **`files`** is a list of `{ path, source }`: a file of the package that is beside the example's code under
  `path` (§4.2).
- **`stdin`** (a file, `{ path, hash? }` or its path alone) and **`argv`** (a list of strings) are the input and the
  arguments. They are sent to each output that `takes` them (§5.2), and refused where no output does.
- **`hashes`** is the sha256 (hex) of each file that `setup`, `prelude`, `tests` and `files` name, by its path in the
  package. `assemble` writes it.

A page's menu opens an example with all of this. Without `hashes` it leaves out one that has hidden parts, tests or files.
One with any of this, or an input, needs a `name` that no other example has, as the store and a link keep that name.

#### `editor`

`{ comments?, brackets?, quotes?, indentAfter?, indentUnit?, wordChars?, lineNumbers?, wrap?, abbreviations? }`

| Key | Meaning | Absent |
|---|---|---|
| `comments` | `{ line?, block?: [open, close] }`, each mark at most 8 characters | |
| `brackets` | pairs of an opening and a closing bracket | `()`, `[]` and `{}` |
| `quotes` | the characters that close what they open, each one character of ASCII (`["\"", "'"]`; another is taken and closes nothing); `[]` for none | `"` alone |
| `indentAfter` | texts after which, at the end of a line, the next line is one `indentUnit` further in, as after a line that leaves a bracket open (`[":"]`). Plain texts, never patterns | |
| `indentUnit` | one step of an indent: one to eight spaces, or a tab. A formatting request names it in its `options` | two spaces |
| `wordChars` | the characters a word has besides letters, digits and `_` (Koka's `-'?`, OCaml's `'`): completion filters by the word at the cursor | |
| `lineNumbers` | `false` for a text that nobody reads by its lines, or that has numbers of its own, such as a chess game: the editor then shows none | `true` |
| `wrap` | `true` for a text of long lines, such as prose: they wrap, unless the page or the reader says otherwise | `false` |
| `abbreviations` | `{ path, hash?, leader? }`: symbols that the reader types by a name, such as `→` by `\to`. `path` is a JSON file of the package, `leader` the character that begins a name: no letter, digit or white space | none; the leader, `\` |

The file of `abbreviations` has the schema `schemas/abbreviations.v1.json`. It is an object from each name, without
the leader, to its symbol:

```json
{ "to": "→", "bN": "ℕ", "<>": "⟨$0⟩", "r": { "symbol": "↑", "title": "Take, Prefixes" } }
```

- **A name** has 1 to 64 characters, none of them white space, or it is one space alone. There are at most 8192.
- **A symbol** is one line of 1 to 64 characters. `$0` in it, at most once, is where the reader types on; without it,
  that is after the symbol. No character in it turns the direction of the text (U+202A to U+202E, U+2066 to U+2069).
- **A title** says what the symbol is called, where its name does not: a line of 1 to 100 characters, with the same
  characters left out. A host shows it beside the name, and can find the symbol by it.

A host reads the file when it makes the editor, and puts a symbol in place of its name as the reader types it. The
worker sees the text as it is then: the symbol, or the name until it is whole.

#### `readsFiles`

`true` says two things. The runs read the files beside the code (§4.2). And the language server marks no code as
wrong for using one: it reads them too, or does not look at what a file would bring.

Without it the language works on one file, and a page that gives it others tells the site's author so in the
console. An example with `files` needs it, and the kit asks for such an example.

#### `project`

`{ main?, files? }`. `main` names the file that the reader's code is saved as (default: `main` and the first
extension). Each of `files` is `{ path, source, hash? }`: a file of the package, saved under `path`, such as a
`Cargo.toml` beside the code. There are at most 256, no path twice, none equal to `main`, and none that is the
directory of another. A project never holds `setup` or `tests`: the page's author hid them.

#### `l10n`

`{ <language tag>: { path, hash? } }`: one JSON file of the package for each language, at most 64. The file has
the schema `schemas/l10n.v1.json`:

```ts
{
  name?: string; description?: string;
  outputs?: { [outputId]: {
    title?: string;
    options?: { [optionId]: { title?: string; values?: { [valueId]: string } } };
    params?: { [paramId]: string };
    parts?: { [partId]: string };
  } };
  groups?: { [groupId]: string };
  examples?: { [exampleName]: string };
}
```

A host reads the file for its page's language before it shows the package, and no other. It takes the closest
tag first (`de-AT`, then `de`), and looks up each string by itself. A missing or empty string stays the
manifest's. An id or an example's name that the manifest lacks fails the kit.

Ids are never translated: a host stores and compares them. Nor is what a program or a compiler prints. A site
may lay its own strings over the file's (§1, `l10n` of `index.json`).

## 3. Workers

```ts
{
  id: "server",
  serves: ["lsp", "outputs"],
  variants: [wasmVariant, jsVariant],
  remote?: { build, startMs?, features? },
}
```

**`serves`** says which messages go to the worker (§4.3): `lsp` for the editor's questions, `outputs` for runs.
One worker that serves both is the usual case. A package whose language server and runner are separate programs
(Merlin and the OCaml toplevel, say) declares two.

- The host starts workers by role, and downloads only the files of those that it starts. The `outputs` workers
  start when the reader runs the code (or presses an item's button). The `lsp` worker starts after them, once
  the reader turns to an editor with a language server, or a query needs it.
- So a worker that serves `outputs` must work without the `lsp` worker having run. A file that both list is
  fetched once.
- At most one worker serves `lsp`; without one, the first worker is asked. A package with outputs has a worker
  that serves `outputs`.

### Variants

A **variant** is one build of a worker, such as one in WebAssembly and one in JavaScript. Most workers need one.

| Field | Meaning |
|---|---|
| `runtime` | `wasm` or `js` |
| `entry` | the worker script |
| `files` | everything that the worker may read, the entry included. With `lazy: true`, one that few programs need ([Lazy files](#lazy-files)); never the entry |
| `policy` | `wasm` if it compiles WebAssembly; `eval` if it also evaluates JavaScript at run time (a js_of_ocaml toplevel, a compiler whose output is JavaScript); `plain` if it does neither, and its frame then allows neither |
| `module?` | a module worker, instead of classic ([below](#modules-and-features)) |
| `features?` | the features of §4.1 that it uses ([below](#modules-and-features)) |
| `probes?` | the WebAssembly features that it needs: `gc`, `exceptions`, `exnref`, `tail-calls`, `jspi`, `simd`, `memory64`, `multi-memory`, `js-string` (JavaScript's string builtins) |
| `requires?` | what else it needs of the page: `threads` ([below](#threads-requires-and-lacks)) |
| `lacks?` | what it does without, in your own words, for the reader ([below](#threads-requires-and-lacks)) |

#### Which variant runs

The host takes the first whose `requires` all hold and whose `probes` all validate in the reader's browser. So
list the better one first.

- **Variants are tried in order** by their place in the list, and for all workers together: the first of every
  worker, then the second of every worker, where one with fewer keeps its last. What is said of a variant is
  said of all that share a place. A site may leave some out ([sites.md](sites.md#which-variant-runs)), and what
  follows holds for the rest.
- **A requirement** is judged once, when the engine first starts, by feature and never by the browser's name. A
  variant whose requirement does not hold is never tried.
- **When no variant's probes pass,** the last whose requirements hold is tried.
- **When no variant's requirements hold,** the site's remote takes the workers that it runs, at the reader's consent
  (§3.2). Without a remote the engine does not start. It fails with the `PlaygroundError` `no-variant`, its `requires`
  naming what is missing, before anything is fetched.
- **If a worker fails to start as the engine first starts,** the host takes the next variant for the rest of the
  page's life. A file or a frame that did not come is no reason to. A worker that starts later, as the `lsp`
  worker usually does, fails alone, and what runs goes on. One that fails once it runs restarts on the same
  variant (§4.4).
- **A word that the host does not know** (a probe, a requirement, a runtime, a policy, an encoding) passes the
  variant over (§7). It never runs at another policy.

The host reports the variant that it runs, where, and each better one that it passed over with the reason (the
snapshot's `variant`, [model.md](model.md)).

Every variant answers as the first does, and the kit checks it: the same `serverInfo` at `initialize` and, on each
example, the same text and statuses of Run.

#### Modules and features

**`module`.** Chromium does not start a module worker from the frame's `blob:` URL; Firefox and WebKit do. So prefer a
classic script: bundle to one file and load asynchronously. The world keeps early messages until you listen.

**`features`** says what the variant does with the features that the host names, at most 16 of them. The host
still chooses by `requires` and `probes`, and a host that does not know the list ignores it.

| Name | The variant |
|---|---|
| `input` | asks the reader for a line while it runs (§5.2) |
| `steps`, `checking`, `inspect`, `viewRange` | checks in steps (§5.2.1) |
| `interrupt` | reads an interrupt word (§4.4) |

- A host that finds `input` loads what answers `playground/input` before the first start, so that it names `input` at
  `initialize`. One that finds `steps`, `checking` or `inspect` loads stepping the same way, and names `checking`.
- A worker still names its own features at `initialize`. The kit checks that the two agree.
- When the host runs a variant after the first, it says once, in the output's pane below the code, which
  features the first declares that this one lacks.

#### Threads: `requires` and `lacks`

*Only for a build that needs threads, and for the one that takes its place.*

**`requires`** lists what the variant needs of the page beyond WebAssembly, each word at most once, at most 8.
The list of words grows with this protocol. Now there is one, `threads`: SharedArrayBuffer, and workers that
share it. Only a frame that is cross-origin isolated has them.

- `threads` holds in a browser only for the site's own packages, where the frame can be isolated
  ([sandbox.md](sandbox.md#threads)), and never for foreign code. So list a variant without it after the one
  that needs it.
- In such a frame `new Worker(url, { type: "module" })` starts a module of the package, and `new URL(path,
  import.meta.url)` names a file beside the module. An Emscripten `-pthread` build that is an ES module
  (`-sEXPORT_ES6`) expects both. A classic one is given its own file, `mainScriptUrlOrBlob:
  playground.url("lib/x.js")`.
- A host that is older than `requires` tries the variant anyway, and moves on only if it fails while it starts.
  So a variant that needs shared memory checks for it in its first lines, or before it answers `initialize`, and
  throws where there is none.

**`lacks`** says what the variant does without, in the package's own words ("one core", "no Domain.spawn"). The
output's pane shows the running variant's `lacks` (the first's too, if it lists any) as a list after a sentence
of its own. They are not translated.

There are at most 8 texts of at most 64 characters, each on one line. Each has something visible, not only
spaces, format characters, combining marks, fillers or the blank Braille pattern. None has a control character,
a line or paragraph separator, a bidirectional embedding, override or isolate, or a tag character.

### `remote`: a program of its own on a server

*Only for a worker that a site can run on its own server with another program than in the browser (§3.2).*

`{ build, startMs?, features? }`. With it, `variants` may be empty. A worker with no `remote` needs at least one
variant.

- **`build`** is the sha256 (hex) of the worker's entry in `remote.json` (§8.2).
- **`startMs`** (from 1000 to 600,000) is how long a host waits for the remote's `welcome` (§8.1) from when it
  opens the socket, in place of its default of 30 s: for an engine that is slow to start. A wait in the remote's
  queue does not count. It does not change how long a variant in the browser may take to start (§3.1).
- **`features`** (at most 16) are the features of §4.1 that the worker uses there, as a variant's are. A worker
  with no variant declares them here. The host and the kit read a worker's features from its variants and its
  `remote` together.

### 3.1 The worker's world

A worker runs in a dedicated Web Worker, which the sandbox frame starts from a `blob:` URL. The frame's origin
is opaque, and its policy allows no request.

#### What is not there

- **No network.** `fetch` answers only the package's own files. `XMLHttpRequest`, `WebSocket` and `EventSource` fail.
- **No storage.** IndexedDB, caches and cookies are unavailable.
- **No secure context.** In Chromium the worker has no `crypto.subtle`, no `crypto.randomUUID` and no WebGPU (`navigator.gpu`). The kit's world has
  none of them.

One addition: a site may list origins for its own programs (`sandbox.network`, [sandbox.md](sandbox.md)). The
frame's policy then has `connect-src` with the list, and `fetch` of a listed origin goes to the browser's
`fetch` with `credentials: "omit"` and no referrer. `XMLHttpRequest`, `WebSocket` and `EventSource` reach the
listed origins too. Code from a link never gets the list. A package works without it.

#### Your files

Before your entry runs, the frame's bootstrap installs:

| Name | What |
|---|---|
| `fetch(path)` | any path in your variant's `files`, relative to the package's root (`fetch("stdlib/prims.cmi")`). WebAssembly is served as `application/wasm`, so `WebAssembly.instantiateStreaming(fetch("x.wasm"))` works |
| `importScripts(path)` | any of your scripts, in a classic worker |
| `self.playground.url(path)` | a `blob:` URL of a file, for a loader that wants URLs |
| `self.playground.files` | the paths you have |
| `self.playground.starting(promise)` | says that your worker is not ready yet ([Ready, or failed](#ready-or-failed)) |
| `self.playground.interrupt` | your interrupt word (§4.4); only in an isolated frame and for a variant whose `features` name `interrupt` |
| `self.playground.canvas(request)` | in a browser: a promise of the `OffscreenCanvas` that the page handed over for that `playground/produce` request (§5.2.2), once for each |
| `self.playground.picture(request, bitmap)` | there too: hands over the last picture of that canvas, an `ImageBitmap`, once, before you answer the request (§5.2.2) |

`self.location` and `import.meta.url` are `blob:` URLs. Never build a file's URL from them; use `fetch(path)` or
`playground.url(path)`.

**Modules and workers of your own.** `import(url)` and `new Worker(url)` take a `blob:` URL:
`playground.url(path)`, or one that you made of a text or of a file's Blob. A module needs a Blob of the type
`text/javascript`. A worker that you start is a classic script, with none of this world: hand it what it needs
in a message. A module worker starts only in an isolated frame ([`requires`](#threads-requires-and-lacks)).

#### Messages

Every message that you receive is one JSON-RPC 2.0 message as a string. Every message that you send must be one
too, sent with `self.postMessage(string)`. Anything else that you post is dropped, the kit fails on it, and more
than three stop the worker (§4.5). Messages that arrive before your entry has added its `message` listener are
kept, and delivered when it does.

#### Ready, or failed

Your worker is ready when its entry returned. If it still has a runtime to load, such as a WebAssembly module,
give the promise to `self.playground.starting`. The worker is then not ready until every promise given to it
resolves. Without it the host would call the worker ready too soon, and a module that does not compile could not
fall back to the next variant.

The worker is **unavailable** if, before it is ready,

- its entry throws;
- a promise given to `starting` rejects, or an unhandled rejection happens;
- 5 minutes pass after the host started it. This is a backstop against a worker that never says so, and not a budget;
  nothing in a package changes it.

At the engine's first start the host then tries the next variant (§3). Later failures restart the worker (§4.4).

The reader is shown what your error says, its name and message (at most 65,536 characters), so word it for them.
Its stack goes to the console, once.

An error in a callback, or a rejection, that nothing catches is no failure if your listener for its event
(`error`, `unhandledrejection`) calls `event.preventDefault()`. A runtime for JavaScript prints the program's
error there and goes on.

#### Lazy files

*Only for a package with a large file that few programs need.*

A file that your variant marks `lazy` is not downloaded at the start. `fetch(path)` of it resolves once the page has
fetched and checked it. A second `fetch` finds it there, also after a restart. While you wait, the run's limit and the
language server's stand still (§4.4), and the page shows the download.

- **For a function that cannot wait it is no file.** `importScripts(path)`, `playground.url(path)` and `new
  Worker(path)` throw until a `fetch` of it resolved. A compiler that reads files synchronously needs it fetched
  before the compilation starts. `playground.files` names it from the start.
- **One that does not come** rejects with a `TypeError` that names it. Let the run fail with that message, and
  keep no rejected promise: the next run's `fetch` tries again. Within a run, and for 30 s without one, the same
  failure is the answer.
- **Mark none that every program needs,** or that your worker asks for as it starts: the reader is told a size
  without it.
- **A foreign package's** are all fetched at the start. A host that does not know `lazy` loads every file at the
  start too, and the worker sees no difference.
- **Nothing else is fetched for you.** Any other path, an address or another worker's file is answered as if it
  were not marked.

#### WebAssembly is compiled once

Where the frame's policy allows WebAssembly, the frame compiles each of your files once and keeps the Module for
as long as it lives. A worker that is restarted (§4.4), and another worker of your package, compile it no more.
You get it from `WebAssembly.compile`, `instantiate`, `compileStreaming` and `instantiateStreaming`.

- The fastest is a Response that `fetch` gave for the file, or one made of its `blob()`: your worker never reads
  it. Bytes go to the frame, which hashes them.
- Any other bytes compile in your worker. So does `new WebAssembly.Module`, which cannot wait for the frame.
- A file compiled with other options (`builtins`, `importedStringConstants`) compiles again.

#### The same world under Node.js

The conformance kit, and a remote that runs your worker in Node.js (§3.2), give your worker all of this section,
`import()` and `Worker` included, and no `process`. So write for the browser alone. What your workers print on
the `console` goes to stderr there. A program cannot draw there, and nothing interrupts it (`canvas`, `picture`,
`interrupt`).

#### With `serve()`

You need no library for this. In TypeScript, `serve({ … })` of `@paidia/worker` gives you the loop. A server
that loads first is given as a promise, `serve(start())`, and `serve()` calls `playground.starting` for you. The
package declares `self.playground` with its types (`World`).

- Each handler that you give for one of the editor's questions (§4.1.1) turns its capability on.
- A request whose parameters do not fit the method's schema is answered with `InvalidParams` (-32602) before
  your handler sees it. Such a notification is dropped.
- An answer of yours that does not fit is answered with an error that names the place
  (`[1].detail: expected a string, got null`), the editor's questions (§4.1.1) included.
- The page shows no error of an editor's question. So `serve()` writes it to the console too, as it does an
  error that a handler throws.

By hand in Rust it is `templates/rust`. In the languages repository (`github.com/paidia-dev/languages`),
`languages/koka` and `languages/rocq` drive an existing server from a worker of their own.

### 3.2 A worker on a remote

*Only for a package that also runs on a server.*

A site may run a package's workers on a machine that it operates, a **remote** (§8). It decides which, in its own
configuration, never the package. A worker runs there in one of two ways:

| Way | The manifest says | The remote runs |
|---|---|---|
| hosted | nothing: the worker has variants | the first variant that starts, of those whose `requires` and `probes` the remote's Node.js meets, in the kit's world: `fetch` answers only the package's files, read from disk; no `process`, no network. The command is `paidia worker world <package-dir> <worker>` |
| native | `remote` | the program named by the worker's entry in `remote.json`: any program that speaks this protocol on stdio, or one of the two that the `paidia` command brings (below) |

Either way the remote starts one process per connection, and the worker is that process:

- **stdin and stdout** carry JSON-RPC 2.0 with LSP's base-protocol framing: `Content-Length: <bytes>\r\n\r\n`
  and the body, UTF-8. The remote turns each message into one WebSocket text frame and back (§8). stdout carries
  frames and nothing else; stderr is the operator's log. `FrameDecoder` and `encodeFrame` of `@paidia/protocol`
  do the framing.
- **In TypeScript**, `serve(server, stdioEndpoint())` of `@paidia/worker` gives the same handlers as in a
  browser worker. A program in any language that speaks the framing needs no library.
- **Its world** is an empty working directory (`PAIDIA_WORK`) and its own files. It has no network and sees no other
  session.
- **Ready** is when the process runs. To exit before its first message is a failed start. The exit status 3 says
  "nothing here can run this worker" (`worker world` gives it when no variant's probes pass), and the remote
  reports it as 4404.
- **Fresh state** per run stays the worker's duty, as in a browser (§5.2).

#### Ready-made native workers

For a toolchain that is a program, the entry's command is one of these (`packages/build/native-cli.ts`,
[guide.md §7](guide.md#7-a-toolchain-that-runs-on-a-remote)). Neither adds a method to the protocol.

**`paidia worker exec <package-dir> <worker> --file <name> --step <name>=<JSON array>…`** runs commands on the
document. It saves the document as `<name>` and the files beside it (§4.2) under theirs, and runs the steps one
after the other.

- Each run has a new, empty directory in the working directory, removed after it, so runs go side by side.
- It serves the package's own outputs. An output named for a step runs the steps up to it, any other runs all. A
  step that fails stops the run with status `error`.
- What a step prints is shown as it comes (`text/x-ansi`). Its two streams are two pipes, so writes to both at
  the same moment may come in either order.
- `--diagnostics <step>` also gives the step's `file:line:column: severity: message` lines as diagnostics. Columns are
  counted in bytes, or in the unit that it names (`--diagnostics <step>=utf-16`).
- `--shows <step>=<JSON array of names>` makes items of the pictures that the step left in the run's directory
  (SVG, PNG, JPEG, WebP), each once, at most 20 and 12 Mi characters in a run.
- `--check <step>`, for a worker that serves `lsp` too, runs the steps up to that one at a pause in typing, for their
  diagnostics (§4.4).
- A run that prints more than `--max-output`, 262,144 bytes by default, is stopped.

**`paidia worker lsp <package-dir> <worker> -- <server command…>`** is a bridge to a native language server. It
keeps each open document as a file in the working directory, and rewrites the URIs of documents and places:
`playground:///…` to `file:///…` and back ([D99](decisions/D99.md) lists the fields). A place outside that
directory comes back as `playground://outside/`, never as its path.

## 4. The connection

There is one JSON-RPC 2.0 connection per page and language, with LSP's conventions:

- **Answer every request,** one of a method that you do not know with `MethodNotFound`. Errors use LSP's codes
  (`RequestCancelled` -32800, `MethodNotFound` -32601, and so on).
- **Request ids** are numbers or strings. The host sends integers, as LSP's clients do, since a server may take
  no other.
- **`$/cancelRequest`** cancels a request. The editor sends one for each question about the code (a hover, a
  signature, the highlights, the tokens) that a newer one of its kind replaced. Answer as usual or as cancelled:
  the answer is dropped. A worker sends one too, for a request of its own.

These are the methods of the connection and of the language server that version 1 knows, printed from
`packages/protocol/methods.ts`; their schemas are in `schemas/methods.v1.json`. "Worker" is the role of the
worker that a method concerns (§3). A method that needs a feature is sent only once the side named it (§4.1).
Paidia's page sends no `textDocument/declaration`, `typeDefinition` or `implementation`; §4.1.1 lists what it
asks.

<!-- lsp-methods:begin -->
| Method | Sent by | Kind | Worker | Feature |
|---|---|---|---|---|
| `initialize` | host | request | every worker | none |
| `initialized` | host | notification | every worker | none |
| `shutdown` | host | request | every worker | none |
| `exit` | host | notification | every worker | none |
| `$/cancelRequest` | host | notification | every worker | none |
| `textDocument/didOpen` | host | notification | every worker | none |
| `textDocument/didChange` | host | notification | every worker | none |
| `textDocument/didClose` | host | notification | every worker | none |
| `playground/documentContext` | host | notification | every worker | none |
| `textDocument/hover` | host | request | `lsp` | none |
| `textDocument/completion` | host | request | `lsp` | none |
| `completionItem/resolve` | host | request | `lsp` | none |
| `textDocument/signatureHelp` | host | request | `lsp` | none |
| `textDocument/definition` | host | request | `lsp` | none |
| `textDocument/declaration` | host | request | `lsp` | none |
| `textDocument/typeDefinition` | host | request | `lsp` | none |
| `textDocument/implementation` | host | request | `lsp` | none |
| `textDocument/references` | host | request | `lsp` | none |
| `textDocument/documentHighlight` | host | request | `lsp` | none |
| `textDocument/foldingRange` | host | request | `lsp` | none |
| `textDocument/inlayHint` | host | request | `lsp` | none |
| `textDocument/semanticTokens/full` | host | request | `lsp` | none |
| `textDocument/codeAction` | host | request | `lsp` | none |
| `codeAction/resolve` | host | request | `lsp` | none |
| `textDocument/formatting` | host | request | `lsp` | none |
| `textDocument/rangeFormatting` | host | request | `lsp` | none |
| `workspace/textDocumentContent` | host | request | `lsp` | none |
| `textDocument/prepareRename` | host | request | `lsp` | none |
| `textDocument/rename` | host | request | `lsp` | none |
| `textDocument/publishDiagnostics` | worker | notification | `lsp` | none |
| `window/workDoneProgress/create` | worker | request | `lsp` | none |
| `client/registerCapability` | worker | request | `lsp` | none |
| `client/unregisterCapability` | worker | request | `lsp` | none |
| `window/showMessageRequest` | worker | request | `lsp` | none |
| `workspace/workspaceFolders` | worker | request | `lsp` | none |
| `workspace/configuration` | worker | request | `lsp` | none |
| `workspace/applyEdit` | worker | request | `lsp` | none |
<!-- lsp-methods:end -->

### 4.1 Initialisation

The host sends `initialize`. Its `capabilities` are LSP's, plus the kinds of items that it can show (§5.3):

```json
"experimental": { "playground": { "version": 1, "kinds": ["text/plain", "text/x-ansi", …] } }
```

Answer with your LSP capabilities. The worker that serves `outputs` adds:

```json
"experimental": { "playground": { "version": 1 } }
```

The outputs are not named here: they are written once, in the manifest (§5.1). The capabilities of both sides have the
schema `schemas/capabilities.v1.json`.

**The page's language.** The params also carry LSP's own `locale` (an IETF tag such as `de` or `pt-BR`): the
language in which the page shows its interface. The element takes it from its `lang`, else an ancestor's, else
`<html lang>`, else `en`. A tag that is not a language tag is not sent. A worker that has messages in several
languages may answer in it, and may ignore it. One connection serves every playground of the language on the
page, so the playground that starts it decides. What a program prints is not translated.

#### Features

*Only for an addition that needs the other side's help, such as a question to the reader (§7.1).*

Each side may list the additions that it understands:

```json
// the host, in the params
"experimental": { "playground": { "version": 1, "kinds": [ … ], "features": ["input"] } }
// the worker, in the result
"experimental": { "playground": { "version": 1, "features": ["steps"] } }
```

**A side sends nothing whose feature the other did not name.** So an old host names none and gets version 1 as
it was, and an old worker names none and is asked nothing new. A feature is named only once the side implements
it.

| Feature | Named by | Means |
|---|---|---|
| `input` | the host | the page answers `playground/input` (§5.2) |
| `checking` | the host | it takes `playground/checking` (§5.2.1) |
| `canvas` | the host | it gives a canvas on `playground/canvas` (§5.2.2) |
| `steps`, `inspect`, `viewRange` | the worker | it serves these methods of §5.2.1 |
| `interrupt` | the worker | it reads its interrupt word (§4.4); what gives it one is the same name in its variant's `features` |
| `snapshots` | the worker | reserved, for an addition that no method of version 1 carries yet |

- The host names a feature only while it serves the method that needs it. It reads the features of the methods
  for `outputs` from the worker that serves them.
- A name is a letter, then letters and digits, at most 32 (`viewRange`). A list holds each name once and at most 64
  (`MAX_FEATURES`). A name that a side does not know is ignored, and a list that is not valid counts as none.
- What a package or an output declares in the manifest (`takes`, `options`, `params`, `follow`, `session`, `project`,
  `l10n`) needs no feature: the declaration is the offer.

### 4.1.1 What the editor asks of a language server

*For a worker that serves `lsp`.*

The editor and the model ask only what the server's `initialize` result offers, in LSP's own terms. They
announce what they can take, and the kit and `startPackage` announce the same, so a check gets the answers that
a page gets.

| Asked | Announced with it |
|---|---|
| `textDocument/hover`, `signatureHelp`, `definition`, `references`, `documentHighlight`, `foldingRange`, `inlayHint`, `semanticTokens/full` | |
| `completion`, `completionItem/resolve` | `snippetSupport`, `insertTextModeSupport`; `resolveSupport` for `documentation` and `additionalTextEdits` |
| `formatting`, `rangeFormatting` | |
| `prepareRename`, `rename` | `prepareSupport` |
| `codeAction`, `codeAction/resolve` | `resolveSupport` for `edit` |
| `workspace/textDocumentContent` | [below](#a-definition-in-a-library) |

Of an inlay hint the page shows the `label`. Over it, it shows the `tooltip` of the part under the pointer and of the
hint, then the hover at the part's `location`. Where a hint has none of these, it shows the hover at the hint's place.
Ctrl/⌘ and a click on a part, or F12 at the hint's place, go to the definition of the name at that `location`, or to
the `location` itself where the server gives none. Send them with the hint: `inlayHint/resolve` is not asked, and
`textEdits` and `command` are not read.

A server may also ask for an edit itself: `workspace.applyEdit` is announced. Positions are UTF-16. Of a list
the page reads the first 10,000 entries; of semantic tokens, five numbers each, the first 2,000.

#### Edits

What counts is what the edits make of the document together, so one for the whole text is as good as many small ones.

- **They leave the hidden text** around the reader's code (§4.2) as it was. Formatting alone may change its
  spaces and line breaks, and the host leaves those as they were. Any other change there, an edit in another
  document or a file operation refuses the whole answer.
- **A server's edit is the reader's edit in the undo history.** It is not typing: it does not change who wrote
  the code.
- **Read-only code** refuses format, rename, code actions and the server's own `workspace/applyEdit`, which is
  answered `applied: false`.
- **A code action that only runs a `command`** is not offered.

#### Completion

The editor lists the items by how well `filterText` matches the word typed, then by `sortText`; the label stands
in for either. `detail` stays in the list: it is not resolved. `commitCharacters` and an item's `command` are
not read.

**An import that the name needs** goes in the item's `additionalTextEdits`. The editor makes them with the name,
as one step of the undo history.

- If they cost too much for a whole list, offer `completionProvider.resolveProvider: true`. Give them, and the
  documentation, in the answer to `completionItem/resolve`: the editor asks for the item chosen in the list. It
  makes edits that come after the reader took the item as a second step. Such an edit must lie before the name,
  as LSP does not say which text its place counts from.
- When an edit reaches hidden code, text that changed since, or the name itself, the name goes in without any of them.

**Where the reader goes on.** An item with `insertTextFormat: 2` is a snippet, in LSP's grammar.
`print(${1:text}, $2)` puts in `print(text, )` with `text` selected. Tab goes on between the comma and the
bracket, then behind the call.

- Without `$0` the cursor ends at the end of the text. A number that comes twice (`<$1></$1>`) is typed once.
- `${1|fast,slow|}` opens a list of its texts. A `$`, `}` or `\` that is text has a `\` before it.
- A closing bracket or quote that the snippet brought is typed over while the cursor is in the snippet, so
  `print("hi")` typed out in full has one of each. A page's `disable="closing-brackets"` does not change that.
- No variable is set: one that LSP defines is its default or empty, any other is a place with its name. A
  transform inserts nothing.
- A snippet with more than 100 places, or whose repeated texts add more than 10,000 characters, goes in as its
  text. The kit fails a snippet with a place that never closes.
- If the text before the first place ends with one of your `signatureHelpProvider.triggerCharacters`, the editor
  asks for the signature, and again at each place.

**The further lines of any item** are indented as the line that it goes into, a tab at their start as one step of the
manifest's `editor.indentUnit`. `insertTextMode: 1` leaves them as you wrote them.

#### A definition in a library

Give the place a URI of your own, and offer LSP 3.18's `workspace.textDocumentContent: { schemes: [...] }` with
its scheme. For a definition there the editor asks `workspace/textDocumentContent` with that `uri`. It shows the
`text` of your answer below the code, read-only, with the definition in sight.

- The URI's path is the name that the reader sees: `playground://outside/std/list.mod`, with the scheme
  `playground`, is called `std/list.mod`. A URI that starts with `playground:///` is a document's and is not
  asked for.
- The answer is a message like any other, with its limit (§4.5). An answer that is `null` or an error shows nothing.
- Without the capability, a definition outside the code does nothing.

### 4.2 Documents

Each playground on a page is one document, `playground:///<id>/<name><extension>`. Many may be open at once:
they are separate playgrounds that share your worker. The host sends `textDocument/didOpen`, `didChange` and
`didClose` to every worker. `languageId` is the manifest's `languageId`, or else its `id`.

- **A change** holds the whole text (`TextDocumentSyncKind.Full`), unless your `initialize` result asks for
  incremental. Each worker is told changes as its own result asks. One that asked for ranges may still get the
  whole text, as a change without a `range`.
- **A document may be closed and opened again** with the same text while a run of it goes on, when the language
  server joins (§4.3). The run keeps the text that it began with.
- **On a site's remote** a worker is told a playground's document, and asked about it, only once the reader has
  turned to that playground. Expect fewer documents there than the page shows.

#### Hidden code around the reader's

A page may put hidden code around the reader's: a setup and a prelude before it, a suffix after it. You see one
ordinary document, made so:

```
setup, a line break, [terminator, a line break],
prelude, a line break, [terminator, a line break],
the reader's code
```

- **A hidden part** is there only if it is not empty. A trailing line break of a part is not significant.
- **The terminator** is there only if the manifest declares `document.terminator`. Without one, a hidden
  definition and the reader's first expression can read as one phrase: in OCaml `let f x = x + 1` followed by
  `print_int 1` is one definition. With one, the language server and the run both see closed phrases.
- **A playground that builds on earlier ones** (`depends-on`) has their documents first, each made as above, in
  dependency order, each once, and each followed by the terminator if there is one.
- **A hidden suffix** (`afterCode`) follows the code after a line break, and after the terminator on a line of
  its own if the manifest declares one. So the reader's last phrase and the suffix are never one phrase. A
  trailing line break of the suffix is not significant. Positions in it are not the reader's, and the editor
  does not show it. A cell that others build on carries none there yet.

`firstLine`, below, says on which line the reader's code starts; it counts the terminators' lines.

One function makes the document for the editor, the build, the kit and the exercises, so that their line numbers
agree: `composeDocument` in `packages/data`, and the command `paidia compose`. [Its
types](#the-functions-that-compose-a-document) are at the end of this section.

#### The files beside the code

*Only for a language that can use them, or that counts lines from the reader's code.*

A playground may have files beside the reader's code, which the code uses by name. Every worker is told them,
and where the reader's code is, with the notification `playground/documentContext`. They hold for the checks of
the document and for its runs: a run (§5.2) carries no file. A language that can use them says so in its
manifest (`readsFiles`, §2); any other ignores `files`.

```ts
params: {
  textDocument: { uri: string; version: number };
  firstLine: number;      // the line (from 0) where the reader's code starts, after the hidden parts
  codeStart: number;      // the offset where it starts
  afterLength: number;    // the length of the hidden text after it
  files: { name: string; text: string }[];
  settings?: Record<string, { options?: Record<string, string>; args?: unknown }>; // below
}
```

**When it comes.**

- It comes right before the `didOpen` or `didChange` of the same `version`: before a `didOpen` if there is
  anything to tell, and before a `didChange` if it differs from the last one.
- It holds until the next one or `didClose`, and is always whole: a file that is no longer listed is gone. A
  document that you were told none for has no files and is all the reader's.
- When a file changes and the text does not, a `didChange` with the same whole text follows: check the document
  again, as for any change.

**What to do with it.**

- **For a run,** keep the last one of each `uri`. The run's files are its `files`, earlier first, and the
  document is the last file. A run with a text of its own (`textDocument.text`, §5.2) has the same files.
- **A problem in a file** is yours to report in the document: at the place where the code names the file, else
  at the start of the reader's code, with a message that starts with the file's name. The host shows no
  diagnostic of another URI.
- **A definition in a file** has the document's URI with its last segment replaced by the file's name, each
  segment percent-encoded: `playground:///<id>/lib/x.h` beside `playground:///<id>/main.c`. The editor opens
  that file above the code.
- **`firstLine`:** a package whose own messages carry line numbers (a compiler's, an exception's) may count from
  this line, so that they match the editor's numbers. Positions in items stay the document's.

**Details.**

- **Offsets** are in UTF-16 code units. The reader's code ends at the text's length minus `afterLength`, which
  stays true while they type. The hidden text after the code is the last `afterLength` units of a run's own text
  too; a run that evaluates it apart cuts it there.
- **A file's `name`** is a relative path. Resolve it inside your own directory, never outside it. A name that is
  absolute, ends as a directory's (`.`, `a/`) or holds `..`, a backslash or NUL is none. No two names are one
  file (`a` beside `./a`), and none is another's directory (`a` beside `a/b`). The host leaves such a file out
  here, and refuses a run of the document. A name comes as it was written: `./a` is `a`.
- **Foreign code:** the host tells a document's files and its text together, or neither. A foreign document's
  wait for the reader's press, as its text does. That press covers each file by its path and text: a run of the
  document while a worker holds a file that was changed or renamed since is refused.

`serve()` gives your functions a document with `files`, `firstLine`, `codeStart` and `codeEnd`. A run's is
`ctx.document`, and the text after the code is `ctx.after` too.

#### What the outputs are set to

*Only for a language server that checks the code by it.*

A dialect that the reader chose for a run changes what is wrong with the code. A package whose manifest says
`readsSettings: true` is told it in `playground/documentContext`, as `settings`: for each output with `options` or
`params`, by the output's id, the `options` and `args` that a run of it would carry (§5.2), defaults included.

```json
{ "run": { "options": { "dialect": "british" }, "args": { "depth": 5 } } }
```

- When the reader or the page changes a value, the context comes again and a `didChange` with the same text after it, as
  for a file.
- A run has its own `options` and `args`. They count for it, also where they differ.
- A worker on a remote is told no `settings`, nor is one on a page older than 1.2. Take your defaults then.

`serve()` gives them as `document.settings`.

#### The functions that compose a document

*For a tool that makes the same document as the page.*

- `composeDocument(parts, rules)` takes `DocumentParts` (`setup`, `prelude`, `code`) and `DocumentRules` (the
  manifest's `document.terminator`), and gives a `ComposedText`: the `text`, `firstLine` and `codeStart`.
- `composeChain(parts, rules)` is for cells that build on each other. It takes `ChainPart`s (`DocumentParts` and
  an `after` text) and gives a `ChainDocument`. That adds `usesEnd` and `usesLines`, where the dependencies'
  documents end, and `codeEnd`, where the cell's code ends and its suffix starts. Each cell's suffix follows its
  own code.
- `documentHash(text, files)` is the `documentHash` of an `OutputSnapshot`: a hash for telling documents apart, not
  cryptographic, and never a proof of anything. `files` are those that other playgrounds make
  ([`MadeFile`s](playgrounds.md#a-file-that-another-playground-makes)); without one the hash is the text's.

### 4.3 The router

*Only for a package with several workers.*

The host routes each message as follows, so a worker never needs to know about the others:

- `initialize`, `shutdown` and document sync, `playground/documentContext` with it, go to all workers;
- every other LSP method goes to the worker that serves `lsp`;
- every other `playground/*` method goes to the worker that serves `outputs`.

The host takes the LSP capabilities and `serverInfo` from the worker that serves `lsp`, and
`experimental.playground` from the one that serves `outputs`. Of any other part of an answer it hears only how
that worker takes a document's changes (§4.2). Requests that a worker sends the host are renumbered, so ids
never collide.

**A worker may start after the others** (§3). It then gets the same `initialize` (and `initialized`) that the
page sent, each open document as `didOpen`, and every later broadcast. It is never initialized twice, and a
client that initializes later is answered from what each worker said.

### 4.4 Timeouts and restarts

The host limits how long a run may take. When a worker does not end a run in time, the host stops the worker and
starts it again. So keep nothing in a worker's memory that a reader would miss, beyond what the replay below
restores.

Two things that you do make this work well for the reader:

- **Say that a run begins,** before it computes: a `playground/items` with an empty list.
- **Answer a cancel within 250 ms** where you can. A worker that computes without yielding cannot see one, and
  that is fine: the restart is the cancel, unless it reads an [interrupt word](#the-interrupt-word).

#### The limit of a run

The host times every `playground/produce` and `playground/action` request. The limit is the output's
`timeoutMs`, and without one 5 s for `run` and `demand`, and 2 s for `change`.

| Case | The time |
|---|---|
| the run waits for its turn behind others | has not begun |
| the worker announces its steps (`playground/progress`, §5.2) | starts again with every notice, so the limit is for each step |
| the host answers a request that the worker sent during the run (`playground/input`) | stands still, for at most ten minutes in all across the run's requests |
| the worker waits for a lazy file (§3.1) | stands still, unless the run was cancelled |
| a canvas stands still because the page asked it to (§5.2.2) | stands still |
| a program draws on a canvas, and so has no end of its own | counts from when it last said that it draws or waits for its next picture (`playground/canvasState`) |

- **A run's time begins with its turn.** A package's worker serves every playground of the page that shares its
  engine, and takes their runs in the order in which they were sent. So a run is not timed until each run before
  it is answered or waits for the reader's line, or until the worker says something of it: items, an empty list
  too, progress, a request.
- **A site's ceiling** on the whole run (`runTimeoutMs`, the attribute `run-timeout`) stops for none of these.
  It can end a run sooner. It never extends `timeoutMs`, which only the `timeoutMs` that the page gives one
  `run()` replaces.
- **A page that stood still** past a limit (a long script, a computer that slept) listens for a second before it
  ends a run: the answer may be waiting for it.

#### When the time is up

The host

1. sends `$/cancelRequest`;
2. waits 250 ms;
3. if there is still no answer, terminates the package's workers and starts them again;
4. replays `initialize` and every open document, but for a [text that the worker did not come out
   of](#a-text-that-you-do-not-come-out-of).

A run that prints too much (§4.5) gets `$/cancelRequest` too, and its worker has one second to end it. A worker
that sends more items of that run is restarted at once. The sandbox frame counts the same, and stops such a
worker itself.

#### When a run is cancelled

The run is over for the reader at once, and its worker gets `$/cancelRequest`. Its steps start the time no more.
How long the worker has to end it depends on who cancelled:

| Cancelled by | The worker has |
|---|---|
| Stop, `stop()`, `run.cancel()`, a `signal` the page aborts, a Run the reader presses for the same output, the site's ceiling | one second, from the run's turn on; less while another run waits for the worker (below) |
| an edit, a newer run the page starts, the cursor | the rest of the run's time |

A worker that is still at it then is restarted as above, from step 3. After a run that was ended on purpose (the
first row) that is no failure of the worker.

**A run that waits shortens that second.** This is where the reader, or the page with `run()`, asks for a run
while the worker is still at one that was ended on purpose. The worker then has 250 ms from that end, and at
least one second in all from the turn of the ended run, because a program or a compiler that had just begun may
be about to finish. If that time is over already, the restart comes at once. These shorten nothing:

- an output that follows the code, an edit and `autorun`;
- a run that would not be sent again after a restart (below), or that the worker takes up meanwhile;
- a run on a remote, where a cancel is longer on its way.

#### The runs behind it

When the host restarts the workers because one run did not end, it sends the other runs that waited again after
the replay, with the same parameters and their time from the start. It does not send again

- a run that the worker had taken up: it said something of it, or said something of one sent after it or
  answered that one;
- a run that names a `session`, an item's action, or a run whose document changed since;
- any run on a page whose programs may reach a network.

Those fail with `engine-restarted`, and the reader is told to run them again.

This is why a worker says that a run begins. A run that says nothing counts as not begun, also where it waits
(for a timer, say) while your worker computes another. The reader then cannot stop that other one before the
first one's time is up, and the first one may start twice. `serve()` says it for you.

#### The editor's questions

Hover, completion, semantic tokens and the rest are timed too. One left unanswered for 60 s, not counting the
wait for a lazy file, restarts the workers the same way, so a check that never ends cannot hold the editor.

#### A text that you do not come out of

*For a worker that serves `lsp`.*

Some checkers compute the program in order to check it. A text without an end then holds the worker, and the
other playgrounds with it. The host finds that text and holds it back, so that the others go on. To let it find
the right one:

- **Publish the diagnostics of each version** of a document, an empty list too, with its `version`.
- **If the check itself broke,** an empty list would say that the code is fine. Publish one diagnostic with the `code`
  `checker-failed`, on the first line of the reader's code, that says why.
- **Say that a run begins** (above).

`serve()` does all three. An error that `diagnose` throws goes to the console and into that diagnostic, and so
does a list of it that does not fit the protocol. A check that was cancelled says nothing. A server that answers
the editor and has no `diagnose` says an empty list for each version. The kit fails on a diagnostic with that
code.

Better than any restart is a limit of your own on what a check computes: you can say where it stopped, and
nobody waits 30 s.

How the host finds the text:

- **When a request passes its limit,** the host looks at what it gave the language server's worker and what of
  it is not finished, in order. If that begins with a document's text, or with a question about it, and the
  worker said nothing for 30 s, the restarted worker is not told that document.
- **When a text's check ends your worker,** it is treated the same, at the first crash: the text is held back if
  the messages that are not finished begin with it, or with a question about it. A crash while a run is under
  way is the program's.
- **A text counts as finished** once its diagnostics are there. Some diagnostics come later though you answered
  something since, because you check once the reader pauses, or beside your other work. Such a text comes last:
  it is held back where nothing else is unfinished but runs that have not begun.
- **The text is told again,** with a `didOpen` of the whole text, once the text or what goes with it
  (`playground/documentContext`) changes, or when the reader runs it. Where the text changed before the restart,
  the worker is told the new one at once, and a run of the new one that waited is sent again.
- **A run of that document** ends with what the worker said. The other runs that waited are sent again.
- **Such a restart is no failure of the worker** (below), unless the worker that crashed had asked for an edit
  (`workspace/applyEdit`), or the worker that checks the texts got through no text and no run of its own since
  the engine started.

#### A worker that fails

A worker that fails once it runs, and not at a document's text, is restarted at once, also during a replay. It
fails when

- an error or a rejection is handled by nothing (§3.1), or its process ends;
- it leaves a request past its limit: an editor's question after 60 s, an output that does not end at its limit;
- it prints too much (§4.5).

When that happens three times with no two minutes of running between, the host does not restart the workers. It
stops them and says the failure, with the code of the last fault: `worker-failed` with a worker's own words,
`timeout` for a limit, a remote's own code for a worker that it closed. The next run or activation starts them
again.

- **A run that such a restart ends** is told what its worker or the remote said. One that the limit of another
  request ended is told `engine-restarted`, not that it was too slow.
- **Until the replay is done,** nothing else reaches the new workers. A request that the page asks meanwhile
  waits for it within its own limit, and fails with `ContentModified` (-32801) if its document changed
  meanwhile. The replayed `initialize` has the limit that the page gave the first, else 120 s.

#### The interrupt word

*Only for a runtime that can look at shared memory while it computes, as Pyodide (`setInterruptBuffer`) and
coq-lsp can.*

It spares the worker the restart. A variant in an isolated frame (`requires: ["threads"]`) that lists
`interrupt` in its `features` finds `self.playground.interrupt`, an `Int32Array` of two elements over a
`SharedArrayBuffer`. No other worker has that word. In any other frame, on a remote and for foreign code it is
undefined, and nothing changes: check for it before you use it.

- **You store the run that you compute** at index 1: the `id` of its request when you begin it, and when you go
  on with it after it waited (its line of input came). Store 0 when it waits and you may read other messages,
  and before you answer it.
- **Use `Atomics.store`, each time in this order:** 0 at index 1, 0 at index 0 (an interrupt left there was for
  another run), then the id at index 1. With the id first you could clear the interrupt of the run that you
  begin.
- **The host stores 2** at index 0, and wakes who waits there (`Atomics.notify`). It does so once for a run
  (`playground/produce`, `playground/action`) that is cancelled or whose time is up, while index 1 holds its id.
  Until then it looks again, so a run that was stopped before you came to it is interrupted when you do.
- **You store 0** at index 0 when you take the interrupt (Pyodide does so itself).
- **Answer the request as cancelled** (-32800), and be ready for the next. Its `$/cancelRequest`, which goes out
  as for any request, is still waiting in your queue. A run whose time is up has the 250 ms above for this
  answer; after them your workers are restarted.
- **A run that index 1 does not name is not interrupted.** It ends as it would without a word, so a worker that
  stores nothing there is restarted as before. A request that is no run gets `$/cancelRequest` alone.

With `serve()` the word is `interrupt` of what it returns, and `serve()` stores both for you, but for the 0 when
your runtime takes the interrupt. It names a run until its handler first awaits, and after that only while the
worker has begun nothing else: with two begun, it cannot tell which one goes on. A run that waits in `ctx.input`
counts again once its line came.

### 4.5 What the host checks

The host judges each message of a worker by the method's schema (`packages/protocol/methods.ts`) before it uses it.

**How much a worker may send:**

| A worker sends | The host |
|---|---|
| for one `produce` or `action`, its answer included, more than 20,000 items, 524,288 lines or 33,554,432 characters of JSON (twice `MAX_MESSAGE_LENGTH`) | fails the run (`output-too-long`; a cancelled one stays cancelled), and keeps what it showed ([below](#too-much-output)) |
| a message longer than 16,777,216 characters of JSON (`MAX_MESSAGE_LENGTH`) | does not read it, and ends the request that it belongs to ([below](#a-message-that-is-too-long)) |
| more than 1000 `playground/items` a second for one run | holds the rest and hands them on together in the next second, or before the run's answer; past 16 MiB held, ends the run as too much output does |
| more than 100 `playground/progress` a second for one run, or 30 `textDocument/publishDiagnostics` for one document | keeps the newest for the next second and drops the rest |
| more requests of one method waiting at once than it may have: 16 of each of a language server's own, 4 `workspace/applyEdit`, 1 `playground/input`, 1 `playground/canvas` | answers `InvalidRequest` (-32600) |

**What stops a worker,** as one that failed (§4.4):

| A worker sends | The host |
|---|---|
| more than 5000 messages in a second that hold no item of a run (a `playground/items` with none counts too, but for a run's first) | stops the worker |
| more than 3 values that are no string, but for those of `self.playground.picture`, as long as the worker lives | stops the worker: send JSON, as text |
| more characters than 20,971,520 at once, and 4,194,304 more each second for all your workers together, in messages that are neither a run's items nor its answer | reads none of them any more and stops the worker: the runs that wait for it end with `output-too-long` |

**What does not fit:**

| A worker sends | The host |
|---|---|
| a request the host does not have, or that needs a feature the host did not name (§4.1) | answers `MethodNotFound` (-32601) |
| a request whose parameters do not fit | answers `InvalidParams` (-32602) |
| a notification the host does not have, or whose parameters do not fit | drops it |
| anything but its answer to `initialize`, before that answer | answers a request with `InvalidRequest` (-32600), drops a notification |
| a method of a role it does not serve: diagnostics from a worker that serves only `outputs`, items from one that serves only `lsp` | answers a request with `MethodNotFound` (-32601), drops a notification |
| `playground/items` or `playground/progress` with a `request` that does not run: settled, cancelled, sent to another worker, or never sent | drops it. A cancelled run's items still count toward the limit above. One whose `request` is no number is also reported: every id a worker is sent is an integer |
| an answer to `initialize`, `produce`, `action` or `reset` that does not fit | fails the request, with the reason; of several workers' answers to `initialize`, each is judged |
| an item that does not fit its kind (§5.3) | leaves out that item and keeps the others |
| a message that is no JSON-RPC message (an `id` is a string of at most 256 characters, or an integer from −(2^53 − 1) to 2^53 − 1) | drops it |
| what `postMessage` is to hand over beside a message (its `transfer`: ports, streams, buffers) | none of it leaves the worker: the message goes alone |

A request gets one answer. Members that the schemas do not name are ignored, as everywhere in version 1.

#### Too much output

Lines are the line breaks in the texts of `text/plain`, `text/x-ansi` and code items, and in the `text` of an
item of any kind.

The message that went past the limit is not shown. Unless it was the answer, the worker has a second to end the
run (§4.4). A worker that counts for itself ends it with the error -32010 (`OutputTooLong`), as `serve()` does.
It first sends what still fits of a text, cut between lines, so that the reader sees the output up to the limit.

The sandbox frame gathers a run's items for 40 ms before it hands them to the page together, and longer the more
there are (240 ms after 20,000). The first ones, the answer and every other message go at once.

#### A message that is too long

The host reports its length. What ends depends on how the message begins:

- **It begins as an answer,** with `id` before `result` or `error` (`{"jsonrpc":"2.0","id":7,"result":`): that
  request is over, a run with `output-too-long`.
- **Any other,** where the worker had one request alone to answer, ends that request for the page in the same
  way, and the worker is sent `$/cancelRequest` for it. It is restarted if it has not answered a run within a
  second, or another request within 60 s, whatever else it answers meanwhile (§4.4).

#### The limits by name

`@paidia/protocol` exports each limit that a worker keeps, as a number named `MAX_*`: a count (`MAX_GOALS`), or
with `_LENGTH` a string's length in UTF-16 code units, as JavaScript's `length` counts it
(`MAX_INSPECT_CONTENTS_LENGTH`). `schemas/` holds the same limits.

`serve()` checks what it sends by its method's schema, a run's items each as the host does, and keeps each
message within `MAX_MESSAGE_LENGTH`.

- A text or ANSI item too long for one message is sent in pieces, cut between code points and never inside an
  escape sequence. An ANSI piece starts with the style in force at its cut. A run's answer too long for one
  message sends its items so, before it.
- Anything else that does not fit ends the request. Its answer is an `InternalError` (-32603) whose message
  names the method, the field and the limit. The items before the misfit are sent, nothing from it on. Returned
  and emitted items are judged alike.
- For a worker without `serve()` the host's own rule above holds: it leaves out the one item.

#### A language server's own requests

They get the answers of a client that has nothing to give, whether a document is open or not, until the last
playground that spoke to the server closes. After that they get `MethodNotFound` (-32601).

| Request | Answer |
|---|---|
| `workspace/configuration` | a `null` for each item |
| `window/workDoneProgress/create`, `client/registerCapability`, `client/unregisterCapability` | `null` |
| `window/showMessageRequest` | `null`: no action chosen |
| `workspace/workspaceFolders` | `null`: no workspace |
| `workspace/applyEdit` | applies an edit of documents whose current text the server holds, whole or not at all. For any other it answers `applied: false`: a document with a change not yet sent, or a foreign change held back until the reader's press, is not one |

## 5. Outputs

### 5.1 Declarations

An output is one result of the package, whole on its own. The manifest declares each:

```ts
{ id: "run", title: "Output", triggers: ["run"], kinds: ["text/x-ansi"] }
```

| Field | Meaning |
|---|---|
| `id` | `[a-z][a-z0-9-]*`, at most 64 characters. By convention `run` is the program's output, and `check` the verdicts of an exercise |
| `title` | the tab's label |
| `triggers` | when the host asks for it, at least one: `run`, `change`, `demand` ([below](#what-runs-when)) |
| `kinds` | the kinds of items it may produce (§5.3) |
| `timeoutMs?` | the host's limit (§4.4), from 100 to 600,000 ms |
| `takes?` | `["stdin"]`, `["argv"]` or both: the output reads the reader's input text, and the program's arguments (§5.2) |
| `options?` | the reader's choices for this output, at most 8 ([below](#options)) |
| `params?` | what else a run can be told, a number, a switch or a text, at most 8 ([below](#parameters)) |
| `needs?` | `selection` or `position`, for `demand`: the reader's selection or cursor, which is then sent as `range` ([below](#the-place-of-the-cursor)) |
| `follow?` | `"cursor"`, for an output with `needs`: produce it again when the cursor rests ([below](#the-place-of-the-cursor)) |
| `session?` | `true`: the output keeps an environment from one run to the next while the page names it, as a notebook's cells or a toplevel do ([§5.2](#sessions)) |
| `tests?` | `true`: the output answers the tests of an exercise ([below](#tests)) |
| `parts?` | `{ id, title, kinds, stream?, view? }[]`: the output cut into parts that a page can show apart, at most 16 ([below](#parts-and-groups)) |
| `replaces?` | ids that this output had before. A host that holds results stored under one of them maps them to this output, and drops those of ids that the manifest lists as `retired`. No id in either is a declared one |

No output, part or group has the id `all`, `none` or `shown`: a page's `tabs` and `live` say these in place of an id.

#### What runs when

An output is **live** when a tab shows it, when a pane or a bound items element shows it, or when the page's
`live` setting names it. (`live="all"` is every `change` and `demand` output; the default is those shown. With
`live="none"` none follows an edit, also one that is shown; a `demand` output is still produced when it is first shown.)
Nothing is produced before the engine is ready, and no row below starts it.

| Triggers | The host produces the output |
|---|---|
| `run` | on Run (the button, Ctrl/⌘+Enter, a command, `run()`): all such outputs, in the manifest's order. Never produced before: "Press Run". One with `tests`: on Check in the same way, and not on Run |
| `change` | while live: 500 ms after the reader's edit (not the host's write), and once when it becomes live or the engine becomes ready while it is empty or stale |
| `demand` | once when it becomes live or the engine becomes ready while it is empty or stale; on its own Run, which says Refresh; on `run(id)`; on Run when no output of the package has `run`, but for one with `needs`. After an edit it turns stale and waits: it may be costly |
| `run` with `change` or `demand` | both rows |

Items from older code stay shown, marked stale, until replaced.

**`run` and `change` both:** declare them only for an output that is bounded (nothing that can loop or run
long), that has no side effect a reader would mind, and that answers well within the `change` limit (§4.4).
Running the reader's own program on each pause does not qualify.

**A program that runs again as the reader types** is the site's choice, by `live` with the output's id (not
`all`), and needs nothing of the package. The host then produces the output (`trigger: "run"`) when the reader
pauses, after their first Run of it on that playground. It cancels a run whose text is gone (`$/cancelRequest`).
It waits 500 ms and the time that the last run took. It never does so for foreign code or in a session.

#### Options

*Only for an output that gives the reader a choice.*

`{ id, title, values: { id, title }[], default? }[]`. `values` has two to sixteen entries, their ids
`[a-z][a-z0-9-]*` (at most 32 characters), none twice. `default` is one of them; without it, the first. The host
shows each option as a choice, and sends its value, chosen or not, as `produce.options[id]` (§5.2).

The page may name another value to begin with, by the option's id in the output's `args`, as it sets a
[parameter](#parameters). The worker still finds it in `produce.options` alone. So no parameter of the output has the id of
an option.

Outputs that declare an option alike (the same id, values and default) share the reader's choice. With another default it
is another option: each output has a choice of its own.

#### Parameters

*Only for an output that a run can tell a number, a switch or a text: a bound, a seed, a term.*

```ts
params: [
  { id: "depth", title: "Depth", type: "integer", default: 5, minimum: 1, maximum: 50 },
  { id: "trace", title: "Show each step", type: "boolean", default: false },
]
```

| Key | Meaning |
|---|---|
| `id` | `[a-z][A-Za-z0-9_-]*`, at most 32 characters, none twice |
| `title` | the label of its field, at most 64 characters |
| `type` | `integer`, `number`, `boolean` or `string`, as in JSON Schema. For a choice from a list, declare an [option](#options) |
| `default` | a value of that type, within the bounds: what the output does when nobody sets it |
| `minimum?`, `maximum?` | the bounds of a number, both allowed values |
| `maxLength?` | the most characters of a text, up to 4,096; without it 1,024 |

The page sets a parameter by its id in the output's `args`. Where the page shows the fields of the options, the reader
gets one for each parameter too, which begins with the page's value. What they set there goes before the page's. Outputs
that declare a parameter alike share what the reader sets.

The worker finds each one in `produce.args[id]`, with a value of its type and within its bounds: the host checks it, and
sends the default where nobody set one. Take the default too where `args` or the id is missing, since a host that does not
know `params` sends none. The kit runs the output at both bounds of each number and with each switch turned, and compares a run
without `args` with a run at the defaults.

#### The place of the cursor

*Only for an output about the reader's cursor or selection, such as the syntax tree of a selection.*

- **`needs`** goes with the trigger `demand`: a manifest without that trigger is refused. Without `run` among
  its triggers the output is no answer to the Run button, and its pane has a button of its own.
- **`follow: "cursor"`:** while the output is live, the host produces it again when the cursor rests, as for a
  demand output that moves. An output with `follow` and no `needs` is refused.

#### Tests

*Only for a package that can check an exercise.*

An output with `tests: true` answers the page's tests (`produce.tests`, §5.2) with items of the verdicts kind
(§5.3), which it lists in `kinds`. It has the trigger `run`. The host's Run leaves it out, and its Check
produces every such output and nothing else.

**An exercise is passed** when every output with `tests` ended with the status `ok` and at least one verdict,
and all its verdicts have `ok: true`. The rest is not passed: a run with no verdict (a program that ended before
its tests, tests that hold none) as much as one with a verdict that is not `ok`. A verdict that is `skipped`
counts for nothing, neither as passed nor among the tests, so an output with skipped tests alone has not passed.
So:

- Answer one verdict for each test, also for those that a failure kept from running.
- A test that the reader has still to do something for is `ok: false` with a `message`. One that the test's
  author switched off (Go's `t.Skip`, JUnit's `@Disabled`) is `skipped`, with the reason. One that does not
  apply to their code is left out.
- A skip that the code under test caused (`pytest.skip()` or a failed JUnit assumption while the test ran) is
  `ok: false` with a `message`, not `skipped`. A reader's program could otherwise take a test out of the count.
- A program that does not compile, or that ends with an error before the tests, answers the status `error`.
- A warning is a diagnostic, and changes no verdict.
- Without `tests` in the request, answer no verdict. The host does not ask such an output then, except by name.
- Several outputs with `tests` are several demands, such as the result and the style.

The build refuses `tests` on an output without the trigger `run` or the verdicts kind. It also refuses it on the
first output where there are others: that one is what a playground shows, with tests or without.

#### Parts and groups

*Optional. Neither changes a message, and the worker does nothing for them: they let a page arrange what the
outputs hold.*

```ts
outputs: [
  { id: "check", title: "Verdict", triggers: ["run"], kinds: ["text/plain"] },
  { id: "run", title: "Output", triggers: ["run"], kinds: ["text/x-ansi", "image/svg+xml"],
    parts: [
      { id: "stdout", title: "Printed", kinds: ["text/x-ansi"], stream: "stdout" },
      { id: "stderr", title: "Errors", kinds: ["text/x-ansi"], stream: "stderr" },
      { id: "figures", title: "Figures", kinds: ["image/svg+xml"] },
    ] },
],
groups: [{ id: "result", title: "Result", shows: ["check", "run"] }],
```

**A part** is the output's items of its `kinds`; `stream` takes only that stream of `text/x-ansi`. Its `id` is
as an output's, unique in the output, and a page names it `run.figures`. The parts are the output cut up: each
kind that the output lists, and each stream of `text/x-ansi`, is in exactly one part. So a page that shows them
all loses no item and shows none twice. By convention they are `stdout`, `stderr`, `values`, `figures` and
`problems` (diagnostics).

**A part with a `view`** shows its items in another way than the output does. It is a second look at them and no cut, so its
kinds are in the other parts all the same, and an output may have such parts alone. The view draws one of its kinds at least.
Any other is drawn as usual, such as the diagnostics of a program that does not compile:

```ts
{ id: "tune", title: "Sound", triggers: ["run"], kinds: ["audio/wav"],
  parts: [{ id: "wave", title: "Waveform", kinds: ["audio/wav"], view: "wave" }] }
```

| `view` | Kinds | What the page draws |
|---|---|---|
| `wave` | `audio/wav` | the wave of the sound, or of each of its `tracks`, with a slider over it, Play and the time. It is one player with that of the whole output |
| `cells` | `application/vnd.playground.state+json`, also in the steps of an `…trace+json` | [the state as memory cells](#a-state-as-memory-cells): registers as boxes, a vector as boxes that touch, a stack as places on each other |

**A group** `shows` two to 16 outputs by their ids, in the order in which they are drawn, and among them parts with a
`view` by their names, such as `tune.wave`. It is one arrangement of what the package has already, never the only
way to an output. In the tabs of a playground that names none, a group takes the place of the outputs that it shows
whole. One of which it shows a view alone keeps its tab. Declare one only where it is the best first
view: results that belong together and that tabs would hide from each other, such as a verdict and its proof.
Every output of a group that shows is live, and the Run beside it produces them all.

A group may also show a single part with a `view`. It is then a tab for this view, before that of its output:

```ts
groups: [{ id: "diagram", title: "Diagram", shows: ["steps.diagram"] }],
```

The build and the kit refuse

- a part that no item can fill, a kind in no part or in two, and a `view` that draws no kind of its part;
- a group of one output alone, of a name that is not declared, of a part without a `view`, whose items would be in two
  tabs, or of two outputs with input fields (`takes`, `options`, `params`);
- a part or a group whose id is taken.

A host leaves out a part or a group with a key, a `stream` or a `view` that it does not know, and shows the rest of the package.

### 5.2 Methods

A run is the request `playground/produce`, and most workers need only that and `playground/items`. The table is
printed from `packages/protocol/methods.ts`. Each method has its schema in `schemas/`: `produce.v1.json`,
`action.v1.json`, `items.v1.json`, `progress.v1.json`; the others are in `methods.v1.json`.

<!-- output-methods:begin -->
| Method | Sent by | Kind | Worker | Feature |
|---|---|---|---|---|
| `playground/produce` | host | request | `outputs` | none |
| `playground/action` | host | request | `outputs` | none |
| `playground/reset` | host | request | `outputs` | none |
| `playground/release` | host | notification | `outputs` | none |
| `playground/items` | worker | notification | `outputs` | none |
| `playground/progress` | worker | notification | `outputs` | none |
| `playground/input` | worker | request | `outputs` | `input`, named by the host |
| `playground/canvas` | worker | request | `outputs` | `canvas`, named by the host |
| `playground/canvasState` | worker | notification | `outputs` | `canvas`, named by the host |
| `playground/canvasEvents` | host | notification | `outputs` | `canvas`, named by the host |
| `playground/step` | host | request | `outputs` | `steps`, named by the worker |
| `playground/inspect` | host | request | `outputs` | `inspect`, named by the worker |
| `playground/viewRange` | host | notification | `outputs` | `viewRange`, named by the worker |
| `playground/checking` | worker | notification | `outputs` | `checking`, named by the host |
<!-- output-methods:end -->

#### A run

**`playground/produce`** (request, host → worker)

<!-- produce-params:begin -->
```ts
params: {
  output: string;                        // a declared id
  textDocument: {                        // the open document, and the text to run where that is another
    uri: string;
    text?: string;                       // the text to run, where it is not the open document's
    firstLine?: number;                  // with `text`: its line (from 0) where the reader's code starts
  };
  trigger: "run" | "change" | "demand";  // what asks for it (§5.1)
  range?: Range;                         // when the output needs one
  tests?: string;                        // the page's tests for its exercise
  args?: unknown;                        // the page's parameters for this run (a seed, a count)
  stdin?: string;                        // the reader's input text, at most 1 MiB; the output `takes` it
  argv?: string[];                       // the program's arguments, at most 64 of 4 KiB each; the output `takes` it
  options?: { [id: string]: string };    // option id → value id, each option that the output declares
  session?: string;                      // the session the run continues; the output declares `session`
}
result: { status: "ok" | "error"; items?: Item[] }
```
<!-- produce-params:end -->

- **The text to run.** Evaluate `textDocument.text` where the request has one, else the open document. The host
  sends it where the two differ: without what the session has run already, and without the earlier cells of the
  page's session, which the document holds for reading only ([Sessions](#sessions)). `textDocument.firstLine`
  then says at which line of it the reader's code starts, in place of the document's `firstLine` (§4.2), and
  `range` and the positions in items are counted in it. The kit sends a text that is not the document's, and
  checks which of the two ran.
- **Status.** `status: "error"` means that the program failed, through a compile error or an exception, and the
  items say how. A JSON-RPC error means that the worker failed to produce at all.
- **Fresh state.** Each `run` starts from a fresh environment. Nothing of an earlier run or of another document
  is visible, unless it names a session.
- **Runs at the same time.** The host sends a `produce` or an `action` while others are under way, because a
  package's worker serves every playground of the page. Each gives the items, the text of each stream and the
  status that it gives alone, also when another one is stopped. A worker may begin a run only when the one
  before has ended, and says so (§4.4) only then. The kit checks it.
- **An output that cannot be produced from this text.** The host reruns `change` outputs while the reader types,
  and keeps the last run's items on screen until the next one's first. So a `change` output whose document does
  not parse, or does not check, for what that output shows, answers `status: "error"` with the reason
  (diagnostics or text). It never answers `ok` with an error message as its items, and never `ok` with no items,
  which means that the document has nothing to show (no headings, no term). Declare
  `application/vnd.playground.diagnostics+json` or `text/plain` among the output's kinds for the reason. The kit
  checks it for a document that the package names (`invalid`).

What the page or the reader adds, where the output declared it:

- **`stdin`, `argv` and `options`.** The host sends `stdin` only to an output that takes `stdin`, and `argv`
  only to one that takes `argv`: already split into arguments, so the worker never parses a shell line. In
  `options` it sends every declared id with one of its values, the default where the reader chose none. It
  checks all this before it sends, and a remote before it hands a run to a worker (§8.1), so a worker need not
  know what the manifest declares. Sizes are in UTF-8 bytes. `stdin` is data: the program reads it as its
  standard input, and it is never a command.
- **`tests`** is the text of the page's tests for its exercise, for an output that answers them (§5.1). It is
  hidden from the reader.
- **`args`** are the parameters of this run. For an output that declares `params`, it is an object that holds each of
  them ([§5.1](#parameters)), and beside them whatever else the page gave. For any other output it is what the page gave
  (the element's `args`, or `el.run(output, { args })`), any JSON, and nothing checked it: read what your output understands, and
  ignore the rest.

A page's setup and prelude, and the files beside the code, are not here. They are in the document and told with
it (§4.2), so the language server sees them too.

**`playground/items`** (notification, worker → host)

```ts
params: { request: number | string; items: Item[] }   // request: the produce's id
```

Stream items while the request runs, then answer it. Any items in the answer come after the streamed ones, on
every trigger: a run's items are one list, and an answer never repeats what was streamed. What an earlier run
showed stays until the first items of this one, streamed or answered. An answer to a run that has none leaves
the output empty.

**`$/cancelRequest`** applies to `produce`, `action`, `step` and `inspect`. Answer a cancelled request with the
error -32800, or at least stop streaming. The host uses nothing more of it, and waits for its end only as long
as §4.4 says.

#### The steps of a long run

*Only for a runner that goes through a program part by part.*

**`playground/progress`** (notification, worker → host)

```ts
params: { request: number | string; step: string }   // step: "the phrase at line 3", at most 200 characters
```

A step of the request begins. Once a worker sends one, the host's limit (§4.4) applies to each step instead of
the whole request, and a timeout names the step that ran too long. A toplevel that runs phrases one by one sends
one per phrase.

#### A line from the reader

*Only for a runtime that can wait for input while it runs.*

**`playground/input`** (request, worker → host, during a produce; host feature `input`)

```ts
// request: the produce's id; prompt: at most 1000 characters, `MAX_INPUT_PROMPT_LENGTH`
params: { request: number | string; prompt?: string }
// text: at most 65,536 characters, `MAX_INPUT_TEXT_LENGTH`
result: { text: string } | { eof: true }
```

The program reads its standard input while it runs, and the host asks the reader. `eof` means that the reader
closed the input.

- **`produce.stdin` comes first.** Where it holds text, that text is the program's whole input. Read it to its
  end and send no request, whatever the host named, or what the reader typed before Run is lost.
- **Where it is absent or empty,** send `playground/input` to a host that named `input` (§4.1). With any other
  host the input is empty.
- **One at a time,** and only while the produce that it names runs. The host answers another with
  `InvalidRequest` (-32600). An answer is at most 80 KiB of JSON.
- **The produce's clock stops** while the host waits, for at most ten minutes in all across the run's requests.
  Then the clock runs on with the produce's own limit (§4.4), and the request may still be answered.
- **When the run ends** or is stopped, or the worker cancels the request (`$/cancelRequest`), the host answers
  `RequestCancelled` (-32800).

In `serve()`, `ctx.input(prompt?)` does this: it gives the next line of `stdin`, or the reader's, and `null` at
the end. The kit's option `input` (a list of lines) names `input` and answers each request with the next line,
then `eof`.

#### Buttons and state in results

*Only for items with `actions` or a `ref` (§5.3).*

**`playground/action`** (request, host → worker)

```ts
params: { output: string; textDocument: { uri }; item: string; action: string; args?: unknown }
result: same as produce
```

This is a button that an item offered (`item.actions`), pressed by the reader. Its items update the output,
usually by `replace` of the item's `id`.

A reader who works with the keyboard goes on from the button that they pressed. If it is gone, the focus moves to the
nearest action with the same `id`, else to the nearest one: of the same item, of those after it, of those before it. So
give the actions that lead on, such as the choices in a story, one `id` and tell them apart by `args`, and send them
with the first items of the answer.

**`playground/release`** (notification, host → worker)

```ts
params: { refs: string[]; sessions?: string[] }   // sessions: at most 64
```

The host no longer shows items carrying these `ref`s, so forget the state that they stood for. No playground
names these sessions any more, so forget them.

#### Sessions

*Only for an output that declares `session` (§5.1).*

`produce.session` names an environment that the worker keeps from one run to the next. The worker makes it on
its first run. A run without a session, and every `change` run, is fresh.

- **A name** is `[A-Za-z0-9][\w.:-]{0,79}`. One that ends in `:foreign` holds code from outside the page (a
  link's), kept apart from the page's own session.
- **The text to run** (`textDocument.text`) comes with the run, with the parts that did not run in that session yet.
- **The document** that the server holds for a cell also has the earlier cells of its session on the page,
  before the cell's own text, so that hover, completion and diagnostics know their names. No run evaluates them:
  a run of any output, with a session or without, is sent a text without them.
- **`reset` and `release`** forget sessions, and a restart of the worker (§4.4) loses them. The host's next run
  starts a new one.

**`playground/reset`** (request, host → worker, result `null`)

```ts
params?: { session?: string }
```

Forget the session named, or every session and environment when none is, also when the params are absent. The
reader pressed Reset. The host names the session of the playground that was reset. A playground without one
sends no request, since its runs are fresh.

In `serve()`, a run gets `ctx.session`, and the text to run as `ctx.document.text`, wherever it came from. The
server's `reset(session?)` and `release(refs, sessions)` get the names.

### 5.2.1 Stepping, checking, the lines in view and a tag's detail

*Only for a worker that checks its document in steps of its own (a sentence, a tactic), as a proof assistant does.*

All four methods are optional: a side sends none until the other named its feature (§4.1). Declare the features
in the manifest as well, in the variants that use them or in `remote.features` for a worker that runs only on a
remote (§3), so that a page loads stepping before the first start. Their schemas are in `methods.v1.json`.

**`playground/step`** (request, host → worker; worker feature `steps`)

```ts
params: { textDocument: { uri: string }; from?: Position; to: "next" | "previous" | Position }
result: { position: Position }
```

This moves the end of the checked text, which is everything before a position of the document.

- **`from`** is where the host holds it; absent, nothing is checked yet. The first step begins at the reader's code, so
  behind a setup, a prelude or the cells before it `from` is where these end.
- **`to`** is one step on or back, or the place to check up to (the last step that ends at or before it).
- **The result** is where the checked text ends now: the start of the document when nothing is checked.

A step checks the document, so the host sends one about foreign code only after the reader's own press. It waits
30 seconds. The host asks for one step at a time. When the reader presses the same step again meanwhile, it asks for that one
after the answer. Any other step supersedes the one that waits, which the host cancels. An edit before the end of the
checked text moves the end back to where the edit starts, and the next step's `from` says so.

**`playground/checking`** (notification, worker → host; host feature `checking`)

```ts
params: { textDocument: { uri: string; version?: number }; ranges: Range[] }   // at most 100
```

These are the ranges that the worker has not finished checking, in the document as of `version`; none when all
is checked. Each message replaces the last. The host shows the ranges of the reader's code, never of hidden
text.

- A message with more than 100 ranges is refused whole. Join ranges that touch or overlap, and what is past the
  hundredth into it (`serve()` does both).
- The host takes at most 30 a second and keeps the newest past that, so the last one, often "none left", always
  arrives.
- A message whose `version` is not the one that the host last sent is of other text, and is dropped.

**`playground/viewRange`** (notification, host → worker; worker feature `viewRange`)

```ts
params: { textDocument: { uri: string }; range: Range }
```

The lines that the reader sees, 200 ms after a scroll comes to rest. A worker may check them first.

**`playground/inspect`** (request, host → worker; worker feature `inspect`)

```ts
params: { output: string; textDocument: { uri: string }; item: string; tag: string }
// contents: Markdown, at most 65,536 characters, `MAX_INSPECT_CONTENTS_LENGTH`
result: { contents: string; definition?: Range }
```

The detail of one tag (§5.3) of an item that the worker gave (the item's `id`, the tag's `id`). `definition` is
the range of the document that the tag stands for.

`contents` is shown as a hover's is: as text where the page or the code asks for text (a foreign package, a
foreign document, the site's `markup` setting), else as Markdown made safe. Empty contents mean nothing to say.
The host waits five seconds, and cancels a request that the reader no longer waits for.

### 5.2.2 A canvas that a program draws on

*Only for a program that moves: a pendulum, a sort shown step by step, a game.*

The page gives the worker of a run a canvas, and the program draws on it for as long as it runs. What a worker
draws goes to the page's frame alone. Nothing of it comes back to the page as data. `serve()` does all that this
section says (`ctx.canvas()`, [guide.md](guide.md#moving-pictures)).

**A site turns this on** (`sandbox.canvas`, [sandbox.md](sandbox.md)). It is off by default, and never on for
code from a link, for a foreign package or on a remote. So the host names the feature `canvas` only where it
gives one, and a package draws a still picture (`image/png`, §5.3) for every other. Declare both `image/png` and
`application/vnd.playground.canvas+json` in the output's `kinds`: a page loads what shows a canvas only for an
output that names it.

**`playground/canvas`** (request, worker → host, during a produce; host feature `canvas`)

```ts
params: { request: id; width: number; height: number; alt: string; keys?: boolean; pointer?: boolean }
result: { ratio: number; scheme: "light" | "dark"; held: boolean }
```

- **`request`** is the id of the `playground/produce` that draws. There is one canvas for each: a second
  request, or one from an action, is refused.
- **`width` and `height`** are its size in units, each from 1 to 4000 (`MAX_CANVAS_SIDE`). A unit is a CSS pixel
  where the page is wide enough.
- **`alt`** says in words what the canvas shows, 1 to 1000 characters (`MAX_CANVAS_ALT_LENGTH`). A reader who
  does not see the canvas gets it, and it stands in the canvas's place where no program draws on it (a stored
  result, a printed one, a static page).
- **`keys` and `pointer`** say that the program reads them.
- **`ratio`** is how many pixels of the screen a unit has, and **`scheme`** the colour scheme around the canvas.
- **`held`:** while it is true no picture is wanted, because the reader paused it, prefers reduced motion, or
  does not see it. Draw the first picture all the same, then stand still, and let the program's own time stand
  still too.

**The canvas itself is in no message.** The page hands it over beside the answer, and the worker takes it with
`await self.playground.canvas(request)` (§3.1). It is an `OffscreenCanvas`, `1 × 1` until you size it: set
`width` and `height` to the size in units times `ratio`, and scale what you draw by the same. That is at most
16,777,216 pixels in all (`MAX_CANVAS_PIXELS`).

**The last picture** stays when the run ends if you hand it over before you answer, however the run ended:
`self.playground.picture(request, bitmap)` with an `ImageBitmap` of at most `MAX_CANVAS_PIXELS`. A larger one is
refused.

- It takes the canvas's place at once, and what is drawn from then on is not seen. One for each run counts, and
  none that comes after the answer. Without one, `alt` takes the canvas's place.
- Copy it from your canvas with `drawImage` onto another `OffscreenCanvas`, scaled down where you made your
  canvas larger than that, and `transferToImageBitmap()`. A canvas of WebGL has it only with
  `preserveDrawingBuffer`, one of WebGPU only until your code gives up its turn.
- Where the worker had to be ended with its run, a browser may take the picture away, so the page shows `alt`
  under it.

**`playground/canvasState`** (notification, worker → host, during a produce)

```ts
params: { request: id; alt: string; held: boolean }
```

Send it when `alt` changes and when the canvas begins to stand still (`held: true`). Send it with `held: false`
after a picture and while the program waits for the next one, at most ten a second: a busy browser may give no
picture for seconds.

- Each one with `held: false` starts the run's time again (§4.4). A program that neither draws nor waits for a
  picture for as long as its output's `timeoutMs` is stuck and is ended.
- From `held: true` on the time stands still, until the next `held: false` of either side.
- The host says a changed `alt` to a screen reader every few seconds at most, the newest one.

**`playground/canvasEvents`** (notification, host → worker, during a produce)

```ts
params: { request: id; events: Event[] }     // at most 64, in order
type Event =
  | { type: "view"; ratio: number; scheme: "light" | "dark"; held: boolean }
  | { type: "key"; key: string; code: string; down: boolean; repeat: boolean;
      shift: boolean; ctrl: boolean; alt: boolean; meta: boolean }
  | { type: "pointer"; x: number; y: number; buttons: number }
```

- **`view`** says how the canvas is shown now, whenever that changes.
- **Keys and the pointer** come only for a canvas that asked for them, and only while it has the focus, which is
  the reader's to give. `key`, `code` and `buttons` are those of the browser's events; `x` and `y` are in units,
  inside the canvas.
- **Tab and Escape** never come: they leave the canvas. When it loses the focus, a key that is down comes up and
  the buttons are let go.
- **How often:** at most one message for each picture of the host's own, with the pointer's last place. Only a
  press that waited for the focus comes with what followed it, in several messages at once where they are more
  than 64 events.

### 5.3 Items

An item is one thing that an output shows:

```ts
interface Item {
  kind: string;            // what it is, below
  data: unknown;           // shape fixed by kind
  text?: string;           // what stands for the item where its kind is not drawn or copied; beside a picture for a screen reader
  lang?: string;           // the language of its words, where it is not the page's: "ja", "pt-BR"
  id?: string;             // a later item with the same id replaces it; at most 256 characters, as `ref`
  // default append; clear removes the item with this id, and has kind and data too
  op?: "append" | "replace" | "clear";
  ref?: string;            // server-side state this item stands for (§5.2 release)
  // at most 64 buttons; the item needs an `id`, not empty
  actions?: { id: string; title: string; args?: unknown }[];
  source?: Range;          // the part of the document it came from
  tags?: { id: string; from: number; to: number }[];   // text/plain and code items: "Tags", below
  // pictures (`image/…`): "Areas of a picture", below
  areas?: { box: [number, number, number, number]; ranges: Range[]; label: string }[];
}
```

The host validates every item, and treats every string as text, never as markup.

| Kind | `data` | The host shows |
|---|---|---|
| `text/plain` | `string` | a text of its own |
| `text/x-ansi` | `{ stream: "stdout" \| "stderr", text }` | [what a program prints](#what-a-program-prints), with colours |
| `application/vnd.playground.code+json` | `{ language, text, mappings? }` | [code](#code), highlighted |
| `application/vnd.playground.tree+json` | `{ label, kind?, range?, children? }` | [a collapsible tree](#trees-and-graphs) |
| `application/vnd.playground.graph+json` | `{ nodes: { id, label, kind?, range?, strong? }[], edges: { from, to, label?, strong? }[], layout?, directed? }` | [a graph](#trees-and-graphs) that the host lays out (`layered`, `tree` or `force`) |
| `application/vnd.playground.table+json` | `{ columns: string[], rows: (string \| number \| boolean \| null)[][], ranges?: (Range \| null)[], null?: string }` | [a table](#tables) |
| `application/vnd.playground.diagnostics+json` | LSP `Diagnostic[]` | [errors and warnings](#diagnostics), linked to the editor |
| `application/vnd.playground.verdicts+json` | `{ name, ok, skipped?, message?, expected?, got? }[]` | [the results of tests](#verdicts) |
| `application/vnd.playground.goals+json` | `{ goals: { name?, hypotheses, conclusion }[] }` | [the goals of a proof](#goals) |
| `application/vnd.playground.state+json` | `{ groups: { title?, layout?, cells, room? }[] }` | [the state of a program](#the-state-of-a-program): registers and a stack, variables |
| `image/svg+xml` | `string` | [a drawing](#svg) |
| `image/png`, `image/jpeg`, `image/webp` | `{ base64, alt, width?, height? }` | [an image of pixels](#images-of-pixels) |
| `application/mathml+xml` | `{ mathml, alt }` | [a formula](#formulas) |
| `audio/wav` | `{ base64, alt, cues? }` | [a sound](#sounds) that the reader plays, with what is said in it |
| `application/vnd.playground.file+json` | `{ name, base64 }` | [a file](#files-for-the-reader) that the reader can save |
| `application/vnd.playground.trace+json` | `{ steps: { title?, range?, items }[], more?, start? }` | [the steps of a run](#the-steps-of-a-run), under a slider |
| `application/vnd.playground.canvas+json` | `{ width, height, alt }` | the canvas of a run (§5.2.2), which the host makes itself. Where no program draws on it, as in a stored result, its words. A worker sends one only where nothing can draw, as under Node.js: its words |
| `text/html` | `string` | [a web page](#a-web-page), in a sandboxed frame |
| `application/vnd.<package>.<name>+json` (at most 128 characters, `MAX_VENDOR_KIND_LENGTH`) | anything | only through a renderer that you declare (§5.4) |

#### Links between an output and the code

An item's `source`, a mapping's `to`, the `range` of a tree or graph node, of a state's cell or of a sound's cue, and the `ranges` of a table or of
a picture's area link the output to the document. While the pointer is on that part of the output (or it has focus), the editor marks the range, and
a click scrolls to it.

Where the ranges of several mappings, nodes, rows or areas hold the same position, each of them links: a position in
the document marks them all, and pointing at one also marks every other whose range overlaps its own, such as the nodes
around it. In the editor, pointing at a node marks its own range alone; pointing at text that several mappings hold
marks the range of each.

#### A text in place of a kind

Any item may carry `text`: plain text with what the item says. The host shows it where it does not draw the
kind: a kind of your own with no renderer that may run, HTML and SVG in a page that has no script, a copy as
text, a page as Markdown.

An item of a kind that the host does not know, a media type of at most 128 characters that a later version adds,
is refused without `text` and shown as its `text` with it. Where the host draws the kind, or prints it as text
itself (a table), it does not show `text`. So say in it nothing that the item does not.

**A picture's `text`,** of SVG or of pixels, also in a step of a run, reaches who does not see it: a screen reader finds
it right after the picture's name, a line at a time. A line that only says the name again is left out. It is not
announced as the picture comes, nor on the screen, nor in what the reader selects and copies. A host up to version 1.2
gives a drawn picture's `text` to nobody.

#### The language of an item's words

`lang` is a language tag (`ja`, `pt-BR`; BCP 47, at most 35 characters). Send it where you know that the item speaks another language than the page, as
a story does, or a compiler whose messages are English. The page's language is `locale` in `initialize`.

It counts for all words that the item brings: its text, cells, labels and messages, `alt` and `text`, and the titles of its
buttons. The host marks these, not its own words beside them, so a screen reader reads each in the right voice. A web page
(`text/html`) says its language itself.

#### What a program prints

A program's text may be sent in pieces cut anywhere, inside an escape sequence or between the halves of a
surrogate pair too. It reads as if sent at once, on the page, in a stored result and in every text form below.
Send the first writes as they come, so that a program that hangs has shown them, and gather later ones, within
the limits of §4.5 (`print()` of `serve()` does).

- **When pieces join:** a `text/x-ansi` item joins the item right before it when both have the same `stream` and
  neither has a member beside `kind`, `data` and `op: "append"`. An `id` keeps an item apart. Text that an
  action of an item prints joins what it follows too, unless it has an `id`.
- **When they stay apart:** while another item stands between them, one of the other stream among them. When
  `clear` removes that item, they join.
- **`text/plain` never joins,** since it names no stream: each such item is a text of its own.
- **Colours** are those of SGR, for the text and for the ground behind it. The page has 16, which follow its theme: a colour of the
  256, or one given by its red, green and blue, is the nearest of them. Words on a coloured ground have the page's own colour. Other escape
  sequences are left out, and one of more than 4096 characters is text.

A host that is older than this rule shows each piece as a block of its own.

#### Code

`language` is a package's id or alias, whose grammar highlights the code, or `text`. `mappings: { from, to }[]`
pairs a range of `text` (`from`) with the document's range that it came from (`to`); hovering one highlights the
other.

#### Trees and graphs

A node's `range` highlights the document. A node's `kind` is a class hook for styling (`pg-kind-<kind>`), not a
colour. Colours are the host's.

**A tree:** a host draws the first 128 levels and says so; the text form has them all. Past 5,000 levels the
item is refused. `JSON.stringify` in a worker in Chromium fails past about 1,000.

**A graph:**

- Self-loops are drawn. A line feed in a `label` starts a new line. Several lines start at the left and keep
  their spaces, and at most 50 are drawn. Begin the first with the node's name, by which an edge names it in
  words.
- `strong: true` on a node or an edge makes it stand out: the path that was found, the state that a machine is
  in. A host draws it with a wider line and bold words.
- `directed: false` is for edges that join two nodes and lead from neither to the other: they have no arrows.
- In a graph that is a tree, the nodes below a node stand from left to right in the order of its edges. So send the
  edges of a syntax tree in the order of the text. In any other graph the host chooses an order in which few lines cross.
- A host draws a graph while its nodes, its edges and the levels that its edges cross are at most 5000, all
  together. A tree of 1000 nodes counts about 3000, whatever its shape. It shows a larger one as a list of its
  nodes and what their edges go to, so send the part that matters.

#### Tables

A host draws 100 rows at a time and lets the reader sort by a column. So send the rows in the order that means
something, and a number as a number. A column of nothing else stands at the right, so that its digits line up, and
sorts by size. So does one of texts that are numbers with one and the same unit (`12.50 EUR`, `8%`). Do not pad a
cell with spaces.

`ranges` holds the part of the document that each row is about, in the rows' order, `null` for a row about none; that
row highlights it.

**A cell without a value** is `null`, and drawn empty, as an empty text is. Where the two differ in your
language, send its word with the table: `null: "NULL"` for SQL.

- The word stands in the cell, muted and in italics, in a copy as text and in a screen reader's reading. A text
  that is the same word is then in quotes, `"NULL"`, and an empty text stays empty.
- It is 1 to 32 characters without a quote, a tab or a line break, and without a space at its ends.
- In CSV a cell without a value is nothing and an empty text is `""`, with a word or without.
- A host that does not know the member draws the cell empty.

#### Diagnostics

A list linked to the editor, which underlines them; a `code` follows the message. Diagnostics while the reader
types still go by `textDocument/publishDiagnostics`. What follows holds in both places. Of more than 100 that lie over each
other in the code, 100 are underlined, and the list has all.

The page writes a word for the `severity` before the message, in its own language. It leaves the word out where the
message begins with the same one, whatever its case.

- **A page about the code.** A diagnostic with a `code` may name the page that describes it, LSP's
  `codeDescription: { href }`. The host makes the code a link and shows the link's host. It does so where `href`
  is an `http(s)` URL with no user name and at most 64 characters of query and fragment, and the code at most 64
  characters on one line, none of them a control or an invisible character. The code of a package or a program
  that the site did not write is text. A `codeDescription` of any other shape is left aside, never the
  diagnostic.
- **Tags.** LSP's `tags` say what the code is: `1` unnecessary, which the editor draws faint, and `2`
  deprecated, which it strikes out. A hint (`severity` 4) with one of them has no line below it too. Any other
  number is ignored.

Of a language server's the host also shows **other places**, LSP's
`relatedInformation: { location: { uri, range }, message }[]`: where the name was declared first, say. The first 8 are
shown, each with its line and at most 300 characters, below the problem's message and in the list of problems. One in the
document, in a file beside the code or in a file that you give the text of (§4.1.1) leads there, as a definition does; any
other is text. A diagnostic of a run shows none.

#### Verdicts

One entry for each test (§5.1).

- **`expected` and `got`** are the two values of a comparison, as plain text the way the language writes them.
  The host sets them apart and names them in its reader's language, so do not write "expected 4, got 0" in
  `message`.
- **`message`** is what the test's author or the runtime says. One, both or neither may be there.
- **`skipped`** says that the test did not run since its author switched it off, and holds the reason (`""` for
  none). `ok` is `false` then.

#### Goals

*Only for a proof assistant.*

```ts
{
  goals: {
    name?: string;              // such as a case of an induction
    hypotheses: { names: string[]; type: { text: string; tags?: Tag[] } }[];
    conclusion: { text: string; tags?: Tag[] };
  }[];
}
```

The hypotheses stand over the conclusion, each text with its [tags](#tags). The goal's name is text above them,
where the checker gives one. There are at most 200 goals, 1000 hypotheses each and 64 names each, and a goal's
name has 1 to 256 characters (`MAX_GOALS`, `MAX_HYPOTHESES`, `MAX_HYPOTHESIS_NAMES`,
`MAX_HYPOTHESIS_NAME_LENGTH` and `MAX_GOAL_NAME_LENGTH` in `@paidia/protocol`).

#### SVG

The drawing is an image: its scripts never run, and its address opens as no page.

- **Its text alternative** is a `<title>` that is a child of the root, at most 300 characters of the first
  65,536 of the file. What takes more words goes into the item's [`text`](#a-text-in-place-of-a-kind): no host reads a `<desc>`.
- **Its colours** can be the page's: `var(--pg-<name>)` (with an optional fallback) and `currentColor` take the
  page's values, so `fill="var(--pg-fg)"` follows the site's theme. The names are `fg`, `bg`, `muted`, `border`,
  `code-bg`, `accent`, `error`, `warning`, `ok`, `info`, `token-*` and `ansi-0`–`ansi-15`.

#### Images of pixels

Prefer SVG for what is drawn from shapes and text (a plot, a diagram): it is sharp at any size and follows the
page's colours.

- **`base64`** is the image file: the standard alphabet with its padding, no line breaks, at most 12,582,912
  characters (`MAX_IMAGE_DATA_LENGTH`), which is 9 MiB of image. A run holds about two that long (§4.5). It
  begins with the signature of the item's kind.
- **It is never an address.** A host decodes it, and ignores a `src`, `url` or `href` beside the file; the kit
  reports one as a mistake.
- **`alt`** says what the image shows, in a sentence, for a reader who does not see it. It is required, and
  empty (`""`) only when the image is decoration. What takes more words goes into the item's [`text`](#a-text-in-place-of-a-kind).
- **`width` and `height`**, whole CSS pixels from 1 to 65,535 (`MAX_IMAGE_BOX_SIDE`), are the box that the host
  keeps for the image before it is decoded. Send both or neither, in the image's own proportions, so that
  nothing moves. An image drawn at twice the density has half its pixels as its box.
- **A page draws** at most 64 Mi pixels in one image and 128 Mi in one output, and shows the `alt` of any other.
- **For a host that does not list the kind** in `kinds` (§4.1), give the item a `text`, or send that host
  `text/plain`.

#### Areas of a picture

A picture, SVG or pixels, is an image to the host, which reads none of its shapes. Its item can say which part of it
shows what of the document, such as the nodes of a diagram:

```ts
areas?: {
  box: [x: number, y: number, width: number, height: number];
  ranges: Range[];   // the places in the document that it shows, at least one
  label: string;     // what is there, in a few words
}[];
```

The host marks the `ranges` in the editor while the reader is on the area, and a press goes to the first. It marks the
area while the pointer or the cursor in the editor is in one of its ranges, or while another item links to one, such as
a sound at a cue. So a package need not draw its picture again to show where the cursor is. After an edit the cursor marks
no area until the next run.

- **`box`** is in the units that the picture is drawn in, with `y` downwards. In an SVG these are the units of its
  `viewBox`, whose first two numbers are its left and its top. Without a `viewBox` they are CSS pixels, and the root needs
  a `width` and a `height`. Where these have other proportions than the `viewBox`, the drawing has to stand in the middle,
  as it does without a `preserveAspectRatio`: with another there are no areas. In an image of pixels they are the units of
  the item's `width` and `height`, else the pixels of the file.
- **Outside the picture** an area is cut off, and one that lies nowhere in it is not there. The kit reports that as a
  mistake, and a picture whose areas have no place.
- **Where two overlap,** the smaller is on top.
- **`ranges`** hold every place that speaks of the part: a node's own line and each edge that names it. An area is marked
  with whatever overlaps them, so give a group the range of its name, not of all that is in it.
- **`label`,** not empty, says to every reader what is there: the browser shows it as a tooltip at the pointer, and a
  screen reader reads it as the name of the area. At most its first 300 characters are used. The kit reports one of
  spaces and marks alone.
- **The order** of the list is the one in which the arrow keys go from area to area.
- **At most 5,000 areas,** each with at most 5,000 ranges (`MAX_AREAS`), and 20,000 ranges in all (`MAX_AREA_RANGES`).

A copy, a static page and an older host show the picture without them. A later version may add members, such as another
shape than the box, and a host ignores those that it does not know.

#### Formulas

`mathml` is one `<math>` in MathML Core, well-formed XML of at most 65,536 characters (`MAX_FORMULA_LENGTH`),
its elements at most 48 deep. A page draws at most 131,072 characters of formulas in one output, and the words
of any other. The host draws the formula on a line of its own, whatever `display` says; `displaystyle="true"`
draws its sums and fractions large.

`alt`, required, is the formula in words or as its source (`x^2 + 1`). It names the formula to a screen reader
and is its form in a copy as text.

It takes these elements, with an XML prefix or without:

`math`, `mrow`, `mi`, `mn`, `mo`, `ms`, `mtext`, `mspace`, `mfrac`, `msqrt`, `mroot`, `mstyle`, `merror`,
`mpadded`, `mphantom`, `msub`, `msup`, `msubsup`, `munder`, `mover`, `munderover`, `mmultiscripts`,
`mprescripts`, `mtable`, `mtr`, `mtd`; of `semantics` the first child, and no `annotation`.

**Any other element, `maction` and `mglyph` too, and what is not well-formed refuses the whole formula:** the
host shows `alt` in its place, and the kit reports it.

- **References** are XML's own, those by number, and the names of the invisible operators (`&ApplyFunction;`,
  `&InvisibleTimes;`, `&InvisibleComma;`, `&nbsp;`).
- **Attributes** are those of MathML Core that lay out: `dir`, `displaystyle` and `scriptlevel` on any element,
  and `mathvariant`, the operators' (`form`, `lspace`, `rspace`, `minsize`, `maxsize`, `stretchy`, `symmetric`,
  `largeop`, `movablelimits`), `width`, `height`, `depth`, `voffset`, `linethickness`, `accent`, `accentunder`,
  `columnspan` and `rowspan` where they belong. A length is a number below 1000 with its unit.
- **`columnalign`** too, which MathML Core left out, on `mtable`, `mtr` and `mtd`: `left`, `center` or `right` for each
  column, the last for those that follow (`columnalign="right left"` for equations one below the other). A cell without
  one is centred.
- **The host leaves out any other:** a link, a style, a class, a colour, a size of text.

#### Files for the reader

`base64` is the file, as an image's is: at most 12,582,912 characters (`MAX_FILE_DATA_LENGTH`), 9 MiB of file.
The host shows the name, the size and a button, and saves the file at the reader's press alone. It never opens
or draws it.

The name, 1 to 255 characters, says what the file is, so end it as such files end (`.csv`, `.svg`): there is no
media type beside it. A host cleans the name. It takes the last part of a path, drops control, direction and
invisible characters, replaces what a file system refuses, and cuts at 80 characters. The kit reports a name
that a host would change.

#### Sounds

A tune, a recording, words that are read aloud. It plays when the reader presses Play, and never by itself.

```ts
{
  base64: string;     // a WAV file, in the standard alphabet with its padding
  alt: string;        // what is heard, in words; not empty
  cues?: {            // in the order in which they begin
    startMs: number;  // from the start of the sound
    endMs?: number;   // without it, the cue lasts until the next one begins, and the last one to the end
    range?: Range;    // the part of the document that is heard then
    text?: string;    // what is said or sung then
  }[];
  tracks?: {          // what the file has mixed: instruments, voices, the two ears
    title?: string;   // the track's name, if it has one, in the document's language; not empty
    wave: number[];   // how loud it is along the whole sound, at even steps, from 0 to 1
  }[];
}
```

- **The file** holds PCM of 8, 16, 24 or 32 bits or floating point of 32 or 64, in one or two channels, at 8,000 to
  96,000 samples a second. The host shows another one as its words alone, and the kit reports it. No compressed kind
  is taken: decode a recording in the worker, and send its samples.
- **`alt`** is shown above the sound and names it. Say what is heard, not that something is.
- **`cues`** tie the sound to the document and to words. While the sound plays, the host marks the `range` and the
  `text` of each cue that is heard, and a press on either goes there. Cues that have an `endMs` may overlap, as the
  notes of a chord do. They only mark: nothing in them changes what is heard.
- **The transcript** is the texts of all cues, one after the other as they are. So a text brings its own space or line
  break: `"Good "`, `"morning.\n"`. Send one with every recording of speech, for who cannot hear it.
- **`tracks`** are for a page that shows the wave of the sound (§5.1, "A part with a `view`"): it can draw one for each
  track, which nobody can find in the mixed file. Each height is a share of the loudest place of all tracks, so a quiet
  track looks quiet. Only the heights are sent, and no page plays a track alone. A host that does not know `tracks` shows
  the sound without them.

`base64` has at most 12,582,912 characters (`MAX_SOUND_DATA_LENGTH`), which is 9 MiB of file: 98 seconds of 16 bits
in one channel at 48,000 samples a second, or seven minutes at 11,025. There are at most 10,000 cues
(`MAX_SOUND_CUES`), whose texts have at most 1,000 characters each (`MAX_CUE_TEXT_LENGTH`). There are at most 16 tracks,
with 1,000 heights and a name of 100 characters each.

`wavFile(samples, rate)` of `@paidia/worker` makes a file of samples, and `soundItem(wav, alt, cues)` or
`soundItem(wav, alt, { cues, tracks })` the item. It finds the `wave` of each track in its samples. In TypeScript a track of
the item is a `SoundTrack` of `@paidia/protocol`.

#### The state of a program

Named values in groups: the registers of a processor and its stack, the environment and the store of an abstract
machine, the variables of a loop.

```ts
{
  groups: {
    title?: string;
    layout?: "grid" | "stack";  // in columns, the default; or one on the other, the first on top
    cells: {
      name?: string;            // a register, a variable, an address
      value: string;            // as it is to be read: `6`, `0x401023`, `<closure>`
      was?: string | null;      // it has just changed: the value before, null where there was none
      note?: string;            // what the value is, in a few words: `fact+15`, `0x6`
      range?: Range;            // the part of the document that it is about
      // For the drawing as memory cells, below:
      count?: number;           // `value` and `was` hold so many values: the lanes of a vector, an array
      size?: number;            // how large it is beside the others of its group
      to?: { name: string; index?: number };  // it points at the cell of this name
      flags?: string[];         // the flags that `value` may name
      unused?: true;            // the program does not use it, or has not written it yet
      section?: string;         // a section of this name begins here: a function's places
    }[];
    room?: number;              // the most places that a stack has in the whole run
  }[];
}
```

In TypeScript a group is a `StateGroup` and a cell a `StateCell`, both of `@paidia/protocol`.

The host draws the groups beside each other where there is room. A cell with `was` stands out, with the value before
struck out after it. A cell with a `range` is a [link](#links-between-an-output-and-the-code) to the document.

An item holds at most 32 groups and a group 1,000 cells (`MAX_STATE_GROUPS`, `MAX_STATE_CELLS`). A title, a name and a
note have at most 256 characters (`MAX_STATE_NAME_LENGTH`), a value 4,096 (`MAX_STATE_VALUE_LENGTH`). Show the top of a
deep stack, and say in a last cell how many places are left out. A `count`, a `room` and the list `flags` go up to 1,000 too.

In a [trace](#the-steps-of-a-run) each step holds the whole state. `stateChanges(groups, before)` of `@paidia/worker`
fills in `was`, from the groups of the step before.

##### A state as memory cells

A part of the output with the view `cells` (§5.1) draws the same items as boxes. Declare it beside the output's list, since the
drawing leaves out what the reader seldom needs, and the list has it. Any state can be drawn. These members make it say more:

| Member | What it is | In the drawing |
|---|---|---|
| `count` | `value` holds this many values, the first one first: with one space between each two, `1.5 2.0 0.5 4.0`, or as a list in brackets, `[5, 2, 8, 1]`. `was` is written in the same way | a row of boxes that touch, each with its number from 0 |
| `first` | the number of the first of these values, `1` in a language that counts from 1. `null` where they have none: a set `{1, 2}`, a dictionary `{'Ada': 36}`, an object `Point(x=1, y=0)` | that number; with `null` the key or the field in its place |
| `size` | how large it is beside the others of its group, in any unit, such as 16 and 32 bytes | a row as long as that, so that the half of a register is half as long |
| `to` | it points at the first cell of this `name` in the state, and with `index` at one value there, from 0 | an arrow before the value, and the name of this cell with an arrow at the other |
| `flags` | the flags that `value` may name, such as `["ZF", "CF"]`; it names those that are on, with one space between each two | every flag, and those that are on stand out |
| `unused` | the program does not use it, or has not written it yet | left out of a grid, which says how many there are, unless a cell points at it; pale in a stack |
| `section` | a section of the group begins with this cell and ends where the next one begins | the name, with a line along the section |
| `room` of a stack | the most places that it has in the whole run | room above the stack, so that its floor stands still from step to step |

- **An address is short.** A name that is a hexadecimal number of six digits or more shows the last four, `…fe60`, and so
  does the value of a cell with `to`. The words after the number in a name, `0x402000 numbers`, are the name to read.
- **An address with a `note` is its note:** `numbers+4`, `return to fact+31`. A shorter number in hexadecimal is an address where the cell has `to`.
  Only a pointer in a stack shows both. A note that
  is the same number in hexadecimal, `0xfffffffc` beside `-4`, is left out.
- **A pointer is called by the first word of its name:** `t0` for `t0 (x5)`.
- **A row or a box:** in a group with a value that is split, or with sizes that differ, the cells that have a `count` or a `size` are
  rows, and so is one whose name begins with an address, as memory. Every other cell is a box, as in a group without rows.
- **A list is written as its language has it,** in `[ ]`, `( )` or `{ }` with a comma between each two values. A comma in
  a value counts only outside brackets and quotes. Give a list its `count` also where that is 1 or 0, so that it stays a row.
- **An object may have the name of its kind before the bracket:** `Point(x=1, y=0)`, `Point { x: 1, y: 0 }`, or Ruby's
  `#<Point @x=1, @y=0>`. The drawing shows it paler beside the cell's name. Between a key and its value stands `: `, `=` or `=>`.
  A list may be inside such a name, `deque([1, 2])`, and may have spaces between its values as in Lisp, `(1 2)`.
- **What a step takes out of a list is seen once more,** crossed out in a box of its own: a value that `was` has and `value` has not.
- **What does not fit is drawn whole:** a `value` that does not hold `count` values is one box, and a pointer at a name or an
  `index` that is not there marks nothing.

A host that does not know these members draws the list without them.

#### The steps of a run

A program that has run can send what it did, step by step: a loop's variables, a term reduced a rule at a time,
a program's registers, a derivation. The reader goes through the steps with a slider. (This is not stepping,
`playground/step` of §5.2.1, which asks the language server to check a proof one sentence at a time.)

`steps` holds at least one and at most 1,000 (`MAX_TRACE_STEPS`). A step is `{ title?, range?, items }`:

- **`title`**, 1 to 100 characters (`MAX_STEP_TITLE_LENGTH`), names the step in a few words, as text.
- **`range`** is the part of the reader's code that the step is about. The editor marks it while the step is
  shown, as it marks an item's `source`, and no longer once the code is edited. Where the editor cannot mark
  (`editor="plain"`, which is a text field, and `"none"`), the range is not shown.
- **`items`** are at most 16 (`MAX_STEP_ITEMS`) items of any kind but a trace and a file, a package's own kind
  too. Each has `kind`, `data` and perhaps `text`, `lang`, `source` and `areas`, and none of `id`, `op`, `ref`, `actions` or
  `tags`. Each is held to the checks that it has alone, a table to its limits, a formula to its list: a step
  with one that breaks them refuses the whole item.

Every step is sent whole: no difference from the step before is sent. All the steps together are at most
4,194,304 characters of JSON (`MAX_TRACE_LENGTH`). The host leaves out a trace over a limit, as any item that
does not fit (§4.5); `serve()` fails the run and names the limit.

**A run that has more steps** than the item holds sets `more: true`. The page then says "The run has more steps
than these." under the slider, and the copies as text say so. There is no count, as a tracer that stops at a
limit does not know how many are left, and a loop has no end. `traceItem(steps, more?)` of `@paidia/worker`
keeps the first steps that fit, and sets `more` itself when it leaves steps out or when it is told so.

**`start`** is the step that the page shows first, counted from 0. Without it that is the first. A search whose steps
are its solutions sets the last, the best that it found. A trace that comes in the place of another moves the page on
to its own `start`, until the reader has chosen a step.

An output that lists the kind in `kinds` lists `text/plain` too, for a host that does not know the kind.

#### A web page

`text/html` is a whole document or a fragment, which is what a `<body>` holds. The host draws it in a frame with
no network, and its scripts never run. A document keeps the attributes of `<html>` and `<body>` and the styles
in its head.

What a page's author gives it:

- **Styles and images in the text.** Nothing is loaded but `data:` addresses of images and fonts.
- **`<title>`** names the frame to a screen reader; without one, the output's title does. Give the document its
  `lang`: one that names none gets the page's around it.
- **`<meta name="viewport">`** says that the page follows the width of its window. The host then lets the reader
  change that width.
- **Colours:** the page has the scheme of the site, so `light-dark()` and the system colours are right, and so
  are the site's tokens (`var(--pg-fg)`). One that names a `color-scheme`, by a style or a meta, has its own.
- **Height:** as high as the document, up to 4000 px. One that follows the window's height (`100vh`) gets 400 px
  and scrolls.
- **Motion:** what moves by itself for more than five seconds gets a Pause button. The host cannot pause an
  animated image: send none. Honour `prefers-reduced-motion`, as on any page.

What the host takes out or changes:

- **Dropped:** `<script>`, `<link>`, `<meta>`, `<base>`, the document in an `<iframe srcdoc>` and the address of
  an `<iframe>`, `<object>` or `<embed>`.
- **What does nothing** when the reader presses it: handlers (`onclick`), links and forms. A link to a part of
  the page (`#id`) goes there. What works without a script does: `<summary>`, a label, a field, a button that
  opens a popover.
- **Links** lose their address and show it as their tooltip (`title`), unless they have one or hold a file
  (`data:`). `:link` and `[href]` match in the page's styles; `[href="…"]` with an address does not, and
  `attr(href)` is `javascript:`. An SVG animation cannot set an `href`.
- **A new page takes the place of the last one in the same frame**, changed where its text did, so the scroll
  position and an animation stay. That holds for an output that runs as the reader types.

#### Tags

*Only for a worker that answers `playground/inspect` (§5.2.1).*

`tags` on a `text/plain` or code item, and on each text of a goal, mark spans of that text that the reader can
point at, whose detail `playground/inspect` gives. A tag is `{ id, from, to }`: UTF-16 offsets into the text,
`to` past `from`, `id` at most 256 characters.

Tags nest or stand apart, never cross. An `id` is used once in its item, an item holds at most 5000, and an item
with tags has an `id`, not empty. The host checks them with the item, at once: an item whose tags break a rule
is refused whole, as one that does not fit its kind is.

#### How items print

`itemsToText(items)` of `@paidia/protocol` is the one text form: what the conformance kit compares with an
example's `expected`, and what a server may keep for search. It needs no DOM. The items' ops are applied first.
Then:

| Kind | Printed as |
|---|---|
| `text/plain` | its text, as given |
| `text/x-ansi` | its text without escapes, as given |
| code | its text as a block of its own: a line break ends it |
| table | tab-separated rows, the columns first; a cell without a value as the table's `null`, or empty |
| formula | its `alt`, as a line |
| sound | its `alt`, as a line, then the texts of its cues, one after the other |
| trace | for each step a line `Step n of N: title` (the line `Step n of N` without a title), then its items as they print alone; at the end `The run has more steps than these.` where there is `more` |
| tree | one label a line, indented two spaces a level, for the first 64 levels; a deeper label is indented as they are |
| graph | `a -> b label` for each edge, `a -- b label` where they are not directed (the first line of the nodes' labels, or ids; the edge's label on one line), then the label of each node that no edge touches or whose label has several lines |
| verdicts | `ok name`, `FAIL name: message: expected 4, got 0` and `SKIP name: reason`, without what the verdict has not |
| diagnostics | `line:col severity: message`, from 1, severity `error`, `warning`, `info` or `hint` |
| state | for each group its title on a line, then a line `name: value (note), was before` for each cell, or `, new` at its end, without what the cell has not |
| goals | for each goal, its name on a line if it has one, a line `names : type` for each hypothesis, `====`, the conclusion; a blank line between goals. Tags print as nothing. |
| an image, a file, a canvas, a web page, a kind of your own or one the host does not know | its `text` as a line or lines, or nothing without one |

Text and ANSI carry their own line breaks; every other form is whole lines.

#### Functions and types for items

*For a tool that stores or converts results.* They are in `@paidia/core/data`, or `@paidia/data` alone
(`packages/data`); `validateItems` and `itemsToText` are in `@paidia/protocol`.

| Name | What |
|---|---|
| `itemsToMarkdown` | items as Markdown for a host's own document. Not for an `.mdx` page, where braces in a program's text are code. A bare address in a text may become a link |
| `OutputSnapshot` | one output's items and status (`OutputStatus`), with `foreign: true` where foreign code or a foreign package gave the items and, in the page of the run alone, `ms`, how long the run took |
| `validateSnapshot`, `toStorable` | the first gives a `SnapshotCheck`; the second drops what a stored snapshot may not hold |
| `RunResult` | the run's `RunInfo` and its snapshots by output |
| `CodeRange`, `RangeInput` | a range of the reader's code, or of a `HiddenPart`, `setup` or `prelude`, with offsets and positions; one with either |
| `Fallback` | why a package's first variant did not run: the site left it out (`excluded`), a requirement does not hold (`unmet`, with `requires` and the reason), its probes fail (`missing`), or the frame refused it (`refused`) |
| `SkippedVariant` | one variant passed over, a `Fallback` with its `index` |

### 5.4 Renderers of your own

*Only for a kind that the host does not know.* Prefer a built-in kind where one fits: a tree or a graph from
your language looks like everyone else's, and follows the page's theme with no work from you.

Declare `renderers: [{ kind, module }]`. The `kind` is your own: a manifest whose renderer names one under
`application/vnd.playground.`, the framework's namespace, is refused. The module exports:

```ts
export function render(data: unknown, element: HTMLElement, host: {
  // The page's --pg-bg, --pg-fg, --pg-muted, --pg-border, --pg-code-bg, --pg-accent, --pg-error,
  // --pg-warning, --pg-ok, --pg-font, --pg-font-mono and --pg-radius, resolved.
  tokens: Record<string, string>;
  action(id: string, args?: unknown): void;   // as an item action; an id of at most 64 characters
  resize(): void;                   // after a change of height
  // Links document ranges as hovering a part of an output does (null: none); the editor and
  // every output mark them. At most 64 ranges, 30 calls a second.
  link(ranges: Range[] | null, options?: { scroll?: boolean }): void;
  // What is linked and marked now (a part hovered anywhere, the page's marks), at once and on
  // every change, the first 64 ranges of each: mark your own parts that overlap.
  onLinks(handler: (links: { linked: Range[]; marked: Range[] }) => void): void;
}): void | Promise<void>;
```

- **Where it runs:** in a sandboxed frame of its own, separate from your workers. That frame has no network, no
  eval and no workers, and allows inline styles. Nothing needs clearing up: the frame goes as a whole.
- **Its colours:** the document is light or dark as the page is where the output stands, and the page shows behind it. Text and
  controls that you give no colour can be read on both. For your own colours take the `tokens`, or `light-dark()`.
- **When it runs:** only on a site that lets your package draw ([sandbox.md](sandbox.md#renderers)). Give each item a `text`, which
  every other site shows in its place.
- **WebAssembly:** declare `policy: "wasm"` beside the `module`, and your module may compile it. The frame has no network, so the
  module holds the bytes itself, for example as base64.
- **Its size:** as wide as the output and as high as your document, up to 4000 px. A document whose height
  follows the window's (`100vh`) gets 400 px and scrolls.

## 6. The grammar

A TextMate grammar (JSON) with your `scopeName`; `name` is optional. It colours the editor before activation,
static code blocks at build time (Shiki), code blocks in apps without a build step, your code items, and VS
Code, if you like. [The guide](guide.md#4-a-grammar) says how to write one.

- **Scope names.** Use the conventional ones: `keyword.control`, `entity.name.function`,
  `variable.parameter.function`, `string.quoted`, `comment.line`, `constant.numeric`, … The host maps scopes to
  its classes by prefix, so these get colours with no work. Parameters are `variable.parameter.function` (the
  shorter `variable.parameter` has no colour), operators `keyword.operator`.
- **Not `markup.*`.** A theme gives `markup.underline`, `markup.italic`, `markup.inserted` and the like the
  styles of prose: underline, italics, strings, diff colours. A scope list that borrows them to get a colour
  makes code look wrong. The kit warns of every `markup.*` scope.
- **Regular expressions** must work under Shiki's JavaScript engine, which translates Oniguruma syntax to
  JavaScript's. The kit runs your grammar through it on your examples and fails on any rule that it cannot
  translate.
- **Semantic tokens** (`textDocument/semanticTokens/full`) refine the colours after activation, if your server
  offers them. For a name (a type, a function, a variable) the server's colour takes the place of the grammar's. Of
  keywords, strings, numbers, comments and operators the grammar's stays, and the server colours only what has none.

### The compiled form

*Written by the build; you need this only for a host or a build tool of your own.*

`assemble` translates every pattern once, at build time, and writes the grammar with the result as
`<name>.compiled.json` (manifest `grammar.compiled`). A page fetches that file in place of the grammar and needs
no translator. It is data, with the schema `schemas/compiled-grammar.v1.json`:

```json
{ "compiled": 1, "grammar": "<sha256 of the grammar file>", "definition": { "…": "the grammar file's JSON" },
  "patterns": { "<pattern as the tokenizer asks for it>": { "source": "…", "flags": "dgv" } },
  "templates": [ { "segments": ["\\]", "\\]"], "refs": [1], "parts": ["\\]", "\\]"], "flags": "dgv" } ] }
```

- **`patterns`:** a page builds each with `new RegExp(source, flags)`. The flags are from `dgimsuvy`, each once,
  with `d` and `g` or `y`.
- **`templates`:** an `end` or `while` pattern that refers to the begin match (`\1`). The tokenizer writes the
  captured text into the pattern at run time, and the page writes it, escaped, between the template's `parts`.
- **A form is ignored** (one console note) if it fails the schema, names another grammar file (`grammar` is the
  manifest's `grammar.hash`), fails its `hash` or lacks `definition`. The page then fetches the grammar file and
  translates its patterns. A pattern that does not build leaves the form's grammar to the translator.
- **`assemble` keeps the form only** if the tokens of your examples and sample files equal the translated
  grammar's, and says why when not: a `\G` inside an alternative cannot be compiled (the translator wraps it in
  a search of its own). That is not an error: the package ships its grammar alone. The kit checks the same.
  Build-time highlighting reads the grammar file.

## 7. Versioning

This is version 1. Optional fields and new words may be added within it.

**What this means for your worker and its package:**

- **A worker is sent nothing that it did not declare.** A new part of a message changes what a program means, so
  a worker that skipped it would run another program. The host sends one only to a package that names it, in its
  manifest or in its `features` (§4.1).
- **Every union and record is open.** A list of words (an item kind, a trigger, a status, a probe, a policy, a
  role, an error code, a feature) or of keys may gain a member in version 1, and in a minor release of
  `@paidia/protocol` and `@paidia/worker`: their TypeScript unions name the members there are now. Code that
  reads one keeps a default branch: a `switch` has a `default`, a reader skips a key or a kind that it does not
  know.
- **The limits of the wire are fixed for version 1.** The limits that the schemas set (a message's length, a
  field's size, a list's length) are part of the wire, raised or lowered. Lowering one refuses what an older
  sender sends, raising one lets a newer sender send what an older receiver refuses. Changing one is version 2,
  or a negotiated feature (§4.1).
- **The kernel's own policy is not fixed:** a method's rate, timeout and waiting answers, and whether a request
  needs a check (`METHOD`'s `limits` and `admits`), may change in a minor release. Their published types are
  `number` and `"none" | "check"`, not the values; a request that runs the document stays `"run"`.
- **A breaking change** becomes version 2: `manifest: 2`, `experimental.playground.version: 2` and methods under
  `playground/v2/`. A host may speak both.
- **The packages count apart.** The wire's version is these three alone. The major of `@paidia/protocol` and
  `@paidia/worker` counts breaks of their TypeScript names. So a wire version 2 is a new major of both, and a
  new major of both is not a new wire. A language package pins `^1` of them for the names that it imports, and
  its manifest says `manifest: 1` for the wire.

### A host leaves out what it does not know

It leaves out only that, and what depends on it. It ignores a key that it does not know. For a word of a manifest:

- **in a list** (`triggers`, `kinds`, `takes`, `serves`), the word leaves the list. An output with no trigger or
  no kind left is left out, and so is a worker that serves nothing that the host knows;
- **what a variant needs** (a probe, a requirement, its runtime, its policy, a file's encoding): the variant is
  passed over, as one whose requirement is not met, and the report names the word (`policy "wasm-gpu"`; of many,
  the first eight). It keeps its place in the list, since a site names variants by their place, and never runs
  at a policy that the host knows;
- **any other** (`needs`, `follow`, `session`, `tests`, an example's `status`): what has the key is left out,
  the output or the example;
- **in a part or a group** a key too, which may cut by more than this version knows: the part or the group is
  left out.

A package with nothing left that runs, and one with a later `manifest`, "needs a newer Paidia": the page's error
says so. A value that is no word (a number for a title) is a mistake, and the manifest is refused. If it is in
what is left out, it is not: a new word may come with keys of another form (a runtime with no `entry`).
`index.json` is read the same way.

### What was added within version 1

Each is optional. The table of §7.1 has the later ones.

- **The first ones:** the `plain` policy (§3); `outputs[].replaces` and `retired` (§5.1); `languageId`;
  `document.terminator` (§4.2); `examples[].expected` for each output and the examples' `setup`, `prelude`,
  `tests`, `stdin` and `argv`; `files[].lazy`. An older host runs a package with them except for what they add:
  it keeps no mapping of stored snapshots, sends no terminator and loads a lazy file at start.
- **What the validator refuses** that it accepted by mistake at first: an output with no `triggers`, and `needs`
  without `demand`.
- **`workers[].remote` (§3) and the wire (§8).** An older host ignores `remote` and refuses a worker with no
  variants, rightly: it cannot run one. The wire has a version of its own in the subprotocol's name:
  `paidia-remote.1`, and `.2` (§8.4), which a page offers beside `.1` and a remote that knows only `.1` answers
  with `.1`.
- **`grammar.compiled` (§2, §6).** A host that does not know it ignores it, fetches the grammar and translates it.
- **`parts` (§1) is such an addition.** A host that does not know it fetches the file's own
  path, which a package with parts does not have, and fails with `HTTP 404` for it. It never
  loads part of a file.
- **`encoding` and `decoded` (§1) are such an addition, with a catch.** A host that does not
  know them hands the worker the stored gzip bytes, so the worker fails on reading the file;
  there is no clean refusal as with `parts`. `manifest` stays 1: `assemble` and the host come
  from one release and serve a package together (`mkPlaygrounds`), and a host older than
  this change cannot run a package built after it.
- **`encoding: "brotli"` (§1) is a new value of that field.** A host that knows the field and not the value leaves out the
  variant whose files have it, as it does for any word it does not know. Where no variant is left, the reader reads that the
  language needs a newer Paidia. A third encoding would be added the same way. A change to what the existing fields mean is
  version 2.

### 7.1 Additions to version 1

Every addition is optional and stays inside version 1 (`manifest` is still `1`). One that
needs the other side's help is named in a `features` list (§4.1); one a package declares needs
none. Each later addition adds its row.

| Addition | Shape | Negotiated by | An old host | An old package |
|---|---|---|---|---|
| features lists | `features?: string[]` in `experimental.playground`, both sides (§4.1) | itself | names none, gets version 1 | names none, is asked nothing new |
| page language | LSP's `initialize.locale` | standard | does not send it | ignores it |
| input up front | `outputs[].takes?: ("stdin" \| "argv")[]`; `produce.stdin`, `produce.argv` (§5.1, §5.2) | declared | sends none | ignores them |
| output options | `outputs[].options?`; `produce.options` (§5.1, §5.2) | declared | shows none, sends none | ignores `options` |
| output parameters | `outputs[].params?`; `produce.args` (§5.1, §5.2) | declared | shows none, sends only the page's `args` | ignores `args` |
| follow the cursor | `outputs[].follow?: "cursor"` (§5.1) | declared | produces on demand, as before | ignores it |
| project | manifest `project?` (§2) | declared | offers no project files | ignores it |
| example hashes | `examples[].hash?`, `examples[].stdin` as `{ path, hash? }` beside a path alone (§2) | declared | does not check the examples | has none: the host reads the examples unchecked, or under a pin not at all |
| the hashes of an example's other files | `examples[].hashes?` (§2) | declared | its menu leaves out an example with hidden parts, tests or files | has none: the menu leaves them out |
| translations | manifest `l10n?` and its files (§2) | declared | shows English | ignores it |
| a site's titles | `index.json` entries' `l10n?` (§1) | declared | shows the package's own | not involved |
| variant features | `variants[].features?` (§3) | declared | ignores it | ignores it |
| wire `.2` | the subprotocol `paidia-remote.2`; `hello.limits?`, `welcome.limits.memoryMiB?`, `cpuSeconds?`; close 4503 `maintenance` (§8.4) | the subprotocol, offered beside `.1` | speaks `.1` | speaks `.1` |
| manifest hash | `index.json` entries' `hash?`, the sha256 of `manifest.json` (§1) | declared | does not check the manifest | has none: the host reads the manifest unchecked, as before |
| sessions | `outputs[].session?: true`; `produce.session`, `produce.textDocument.text` and `firstLine`, `reset { session? }`, `release { sessions? }` (§5.1, §5.2) | declared | sends no session: every run is fresh, and its `reset` (no parameters) forgets every session | declares none, is sent none |
| interactive input | the request `playground/input` (worker to host, during a produce; §5.2); `input` in `variants[].features` or `remote.features` (§3) | host feature `input` | names none: the worker reads its `stdin` | never asks |
| compiled grammar | manifest `grammar.compiled` (§2, §6) | declared | ignores it, fetches the grammar and translates it | has none: the host translates the grammar |
| stepping | the request `playground/step` (§5.2.1); `steps` in `variants[].features` or `remote.features` (§3) | worker feature `steps` | sends no step | is asked none |
| checking | the notification `playground/checking`, worker to host (§5.2.1); `checking` in `variants[].features` or `remote.features` | host feature `checking` | names none: the worker says nothing | sends none |
| lines in view | the notification `playground/viewRange`, host to worker (§5.2.1) | worker feature `viewRange` | tells nothing | is told nothing |
| tags and goals | `tags` on `text/plain` and code items, the goals kind (§5.3); the request `playground/inspect` (§5.2.1); `inspect` in `variants[].features` or `remote.features` | the kind by `kinds` (§4.1); `inspect` by worker feature `inspect` | lists no goals kind, so is sent none; shows a tagged text without its tags | sends no goals and no tags |
| goal names | `name?` on a goal of the goals kind (§5.3) | the goals kind by `kinds` (§4.1) | shows the goal without its name | names none |
| files beside the code | the notification `playground/documentContext`, host to worker (§4.2), for checks and runs | none: every worker is told it | tells nothing: the worker sees the one document | ignores it |
| what the outputs are set to | manifest `readsSettings?` (§2); `settings?` of `playground/documentContext` (§4.2) | declared | tells none: the server takes its defaults | declares none, and is told none |
| a language that reads files | manifest `readsFiles?` (§2) | declared | says nothing to the site's author | declares none: a page that gives it files says that it works on one |
| symbols typed by name | manifest `editor.abbreviations?` and its file (§2) | declared | leaves the names as they are typed | declares none |
| a symbol whose name is a space, or that has a title | the name `" "`, the value `{ symbol, title }`, in the file of `editor.abbreviations` (§2) | declared | takes no name of that file | has none |
| a language without line numbers | manifest `editor.lineNumbers?` (§2) | declared | numbers the lines | says nothing: the lines have numbers |
| an extension with `_` | manifest `extensions` (§2) | declared | refuses the package | has none |
| a language whose long lines wrap | manifest `editor.wrap?` (§2) | declared | scrolls them | says nothing: they scroll |
| an example of which one output fails | manifest `examples[].fails?` (§2) | declared | knows no such key | says one `status` for all |
| an example's files | manifest `examples[].files?` (§2) | declared | shows and runs the example's code alone | has none |
| interrupt word | `self.playground.interrupt` (§4.4); `interrupt` in `variants[].features` (§3), beside `requires: ["threads"]` | declared, and only in an isolated frame; the worker feature `interrupt` says it too | gives no word: a computation that yields to nothing ends with a restart | declares none, gets none, is restarted as before |
| parts and groups | `outputs[].parts?`, manifest `groups?`; their titles in the `l10n` files (§2, §5.1) | declared | ignores them: each output in its tab | declares none: each output is shown whole |
| a part shown in another way | `outputs[].parts[].view?` (§5.1) | declared | leaves the part out | declares none |
| such a part in a group | its name in `groups[].shows`, alone too (§5.1) | declared | leaves the group out: each output in its tab | names outputs alone |
| the tracks of a sound | `tracks?` of an `audio/wav` item (§5.3) | nothing | shows the sound without them | sends none |
| tests | `outputs[].tests?: true` (§5.1); `produce.tests` (§5.2) | declared | ignores it: Run produces the output with the others, and a page hears of no result | declares none: no Check, and no result |
| a jail's process count | `remote.json` `workers[].limits.pids?` (§8.2) | declared | gives the jail its default count | states none: the jail gets the remote's default |
| a page for a diagnostic's code | `codeDescription?: { href }` of a diagnostic, in `publishDiagnostics` and the diagnostics kind (§5.3) | LSP's capability `publishDiagnostics.codeDescriptionSupport`; in the kind, declared | shows the diagnostic without it | sends none |
| the other places of a diagnostic | `relatedInformation?` of a diagnostic, in `publishDiagnostics` (§5.3) | LSP's capability `publishDiagnostics.relatedInformation` | shows the diagnostic without them | sends none |
| what a diagnostic says of its code | `tags?` of a diagnostic, in `publishDiagnostics` and the diagnostics kind (§5.3) | LSP's capability `publishDiagnostics.tagSupport`; in the kind, declared | underlines the code alone | sends none |
| images of pixels | the kinds `image/png`, `image/jpeg` and `image/webp` (§5.3) | the kinds by `kinds` (§4.1) | lists none of them, so is sent none | sends none |
| formulas | the kind `application/mathml+xml` (§5.3) | the kind by `kinds` (§4.1) | as for the images of pixels | sends none |
| files for the reader | the kind `application/vnd.playground.file+json` (§5.3) | the kind by `kinds` (§4.1) | as for the images of pixels | sends none |
| sounds | the kind `audio/wav` (§5.3) | the kind by `kinds` (§4.1) | as for the images of pixels | sends none |
| areas of a picture | `areas?` on an SVG, PNG, JPEG or WebP item, a step's too (§5.3) | declared | shows the picture without them | sends none |
| the state of a program | the kind `application/vnd.playground.state+json` (§5.3) | the kind by `kinds` (§4.1) | as for the images of pixels | sends none |
| a state as memory cells | `count?`, `size?`, `to?`, `flags?`, `unused?` and `section?` of a state's cell, `room?` of its group (§5.3) | none | draws the list without them | sends none: the drawing shows what the list does |
| the steps of a run | the kind `application/vnd.playground.trace+json` (§5.3) | the kind by `kinds` (§4.1) | as for the images of pixels | sends none |
| the step that is shown first | `start?` of the trace kind (§5.3) | declared | shows the first step | sends none |
| edges without arrows, and what stands out | `directed?` of the graph kind, `strong?` of its nodes and edges (§5.3) | declared | draws every edge as an arrow, and all alike | sends none |
| a canvas | the request `playground/canvas` and the notification `playground/canvasState`, worker to host, the notification `playground/canvasEvents`, host to worker, all during a produce (§5.2.2); `self.playground.canvas(request)` and `self.playground.picture(request, bitmap)` (§3.1); the kind `application/vnd.playground.canvas+json` (§5.3) | host feature `canvas`; the kind by `kinds` (§4.1) | names none: the package draws a still picture. Lists no such kind, so is sent none | asks for none |
| WebAssembly in a renderer | `renderers[].policy?: "wasm"` of the manifest; `rendererFrames?` of `index.json` (§5.4) | declared | gives the renderer the frame without it: compiling fails, and the item says that it could not be drawn | declares none: its renderer compiles none |
| places of a table's rows | `ranges?` of the table kind (§5.3) | declared | shows the table without links | sends none |
| a library's text | LSP's `workspace/textDocumentContent`, host to worker, for a definition's URI (§4.1.1) | LSP's server capability `workspace.textDocumentContent.schemes` | asks for none: a definition in a library does nothing | names no scheme, is not asked |
| the values of a verdict | `expected?` and `got?` of the verdicts kind (§5.3) | declared | shows the name and the message alone | sends none: the page shows its `message` |
| a skipped test | `skipped?` of the verdicts kind (§5.3) | declared | shows the test as failed, without the reason, and the exercise as not passed | says none |
| a text for an item | `text?` of an item and of a step's item (§5.3) | none | shows the item as before, and refuses one of a kind it does not know | sends none |
| the language of an item | `lang?` of an item and of a step's item (§5.3) | none | shows the item without it | sends none |
| variant requirements | `variants[].requires?` and `lacks?`, `remote.features?` (§3) | declared | ignores them: tries a variant whose requirement is missing, and takes the next if it fails while starting (a variant checks for what it requires in its first lines); shows no `lacks`; reads no `remote.features` | declares none, as before |

## 8. The wire to a remote

*For somebody who writes a remote, or a client other than Paidia's page. To run one, read [remote.md](remote.md).*

A **remote** is a machine that a site operates, on which a package's workers run (§3.2). The schema is
`schemas/remote.v1.json`; the types and validators are `packages/protocol/remote.ts`. Schemas check the shapes;
this section says what each side does with them.

### 8.1 One WebSocket, one worker

A host opens a WebSocket for each worker. The socket's life is the worker's: opening starts a process, closing
ends it. There are text frames only, and no compression.

The host offers the subprotocols `paidia-remote.2` and `paidia-remote.1`, in that order. The remote picks the
newest that it knows, and a client that offers neither fails the handshake. `paidia` in the hello, `queued` and
the welcome is the version that the handshake settled (§8.4 says what `.2` adds).

1. **`Hello`** is the client's first frame, within 5 s of the open and of at most 16 KiB:
   `{ paidia, package, build, worker, ticket?, resume?, limits? }`. Any other key is refused.
   - `package` is the package's id, `build` the sha256 (hex) of the `manifest.json` that the client holds, and
     `worker` a worker's id.
   - `ticket` is the site's ticket (§8.3), which the client has before it opens the socket.
   - `resume` is reserved. `limits` is version 2's (§8.4).
   - A hello whose `paidia` is not the handshake's version, or with `limits` on version 1, is 4400 `bad-hello`.
2. **`queued`** comes zero or more times while the remote has no room: `{ paidia, queued: n }`. `n` is the
   worker's place in the line, 1 for the next one in; it is sent again as it changes. The remote ends a wait
   that is too long (4503 `queue-timeout`). A client's own limit on the start does not count the wait. Paidia's
   gives up on a remote that says nothing for 10 minutes after a `queued`.
3. **`welcome`** comes once: `{ paidia, session, resumed, received, limits: { upBytes, downBytes, wallSeconds,
   idleSeconds, resumeSeconds, memoryMiB?, cpuSeconds? }, features, source? }`.
   - `upBytes` and `downBytes` are the largest frame each way.
   - `features` lists what the remote adds within version 1. A side sends only what the other announced.
   - `source` says where the remote's source is (an AGPL service owes it to its users).
4. **After the welcome,** every text frame either way is one JSON-RPC message (§4, §5), as to a frame's worker.

**What the remote holds a client to.** The sender may be any client. So the remote holds a run to the manifest
as a host does (§5.2: `stdin`, `argv`, `options`, `session`). The worker does not get one that brings what its
output does not declare, and the client gets InvalidParams (-32602), with a text of at most 200 characters.

| A client | Ends with |
|---|---|
| does not read such answers, and 256 KiB of them wait | 4429 `rate` |
| sends messages that wait for a worker that does not read, once they are 4 MiB | 4429 `rate` |
| sends more than 100 frames a second, its pings and pongs among them | 4429 `rate` |
| sends messages that take too long to read ([remote.md](remote.md#limits), "One reader's share") | 4429 `rate` |
| sends a frame that is no JSON-RPC message, or a frame between the hello and the welcome | 4400 `protocol` |
| sends a binary frame | 1003 |
| sends a frame over the limit | 1009 |
| sends a message in more than 256 frames or 4,096 pieces of the network | 1008 |

Before the welcome a client sends 16 KiB in all.

**Close codes:**

| Close code | Means | Reason words |
|---|---|---|
| 1000 | the client ended the worker | |
| 1001, 4001 | the page went away, or is hidden | |
| 4002 | the page ended the worker: the remote sent a binary frame, spoke out of turn or chose a protocol the page did not offer, or a message of the page's was over the welcome's `upBytes` | |
| 1002, 1007, 1009 | no WebSocket frame; text that is no UTF-8; a frame over the size | |
| 1003 | a binary frame | `protocol` |
| 1008 | a message in too many frames; in too many pieces | none; `protocol` |
| 1011 | the remote's own program failed over a message of the client or of its worker; its log says why | |
| 4400 | a bad or late hello, a message out of turn | `bad-hello`, `late-hello`, `protocol` |
| 4401 | the ticket is missing, expired or wrong | `ticket` |
| 4403 | the page's `Origin` is not allowed | `origin` |
| 4404 | the remote holds no such build or worker, or nothing runnable | `unknown-build`, `unknown-worker`, `no-runtime` |
| 4429 | this client's caps; `busy-sockets` also where the remote has no place for one more connection without a hello | `client-limit`, `rate`, `busy-sockets` |
| 4500 | the process could not start, or exited | `start`, `exited` |
| 4503 | the queue is full, the wait passed its limit, or the remote is in maintenance | `queue-full`, `queue-timeout`, `maintenance` |
| 4507 | a limit ended the process | `memory`, `cpu`, `processes`, `output`, `time`, `idle` |
| 4512 | the remote is ending its sessions for a deploy or a shutdown | `draining` |

A close reason is a word from this list, or `<word>; retry=<seconds>`. It never holds a program's text, a path
or a ticket.

The remote accepts the handshake of a page whose origin is not listed and closes at once with 4403, having read
nothing. The reason: a page cannot read a failed handshake's status, and a wrong origin is the commonest setup
error. A client that sends no `Origin` (not a browser) is not refused for it.

**When a session ends by itself.** The remote pings every 25 s and closes a socket that missed two pongs. By
default a session ends

- after 10 minutes with no frame either way (4507 `idle`);
- after 30 minutes in all, and after 60 s of more than half a CPU with no frame sent (`busySeconds`; both 4507
  `time`);
- when its worker writes a frame over `downBytes`, breaks the framing, or writes too much (4507 `output`). One
  that writes faster than its share of the remote allows is made to wait.

Limits that an engine asks for in `remote.json` are held to the operator's caps, except `pids`: a need above the
cap is refused (4507 `processes`). The limits of the disk and of open files end no session: a write or an open
past them fails inside the jail, and the session goes on ([remote.md](remote.md#limits)).

### 8.2 What a remote holds: `remote.json`

An engines directory holds `<id>.<build>/` for each build of a package: the package's own files, as a site
serves them, and `remote.json`. `paidia engines <package-dir> <engines-dir>` writes this directory for a package
whose workers are hosted.

```json
{ "remote": 1, "id": "echo", "build": "<sha256 of manifest.json>",
  "workers": { "server": { "command": ["node", "cli.ts", "worker", "world", "{engine}", "server"],
                           "closure": [], "env": {}, "limits": {} } } }
```

- **`build`** is the sha256 of the directory's `manifest.json`, and the directory's name says it. A client's
  `Hello.build` must equal it, or the remote closes 4404.
- **`command`** is an argv; `{engine}` in an argument stands for the build's directory. No argument holds a NUL.
- **`closure`** lists the store paths that a sandbox binds read-only, each `/nix/store/<hash>-<name>`.
- **`env`** has names that match `[A-Za-z_][A-Za-z0-9_]*`, and no value holds a NUL.
- **`limits`** (`memoryMiB`, `cpuSeconds`, `wallSeconds`, `idleSeconds`, `busySeconds`, `pids`, `diskMiB`) is
  what the worker asks for. `pids`, 8 to 2^22, is the processes and threads that it needs; a remote whose cap is
  lower closes 4507 `processes` before a jail starts.

**`workers[].remote.build`** in the manifest is the sha256 of the worker's own entry in this file (its JSON with
sorted keys and no whitespace), not of the file. So the manifest's hash, which holds it, and `remote.json`'s
`build`, which is the manifest's, are not circular. `assemble`, the remote's loader and the kit check both.

**For operators,** `GET <url>info` answers `{ "paidia-remote": 1, version, engines: [{ id, build }], source?,
maintenance? }` (`maintenance: true` while new sessions are refused). A client never asks.

### 8.3 Tickets

A site with accounts can require a ticket in the hello. It is `v1.<base64url claims>.<base64url mac>`:

- the claims are `{ exp, aud, sub? }`: unix seconds, at most 300 s ahead; the remote's own URL; an opaque
  subject that the remote's limits count by;
- the mac is HMAC-SHA-256 over `v1.<base64url claims>` with the site's secret.

There is one algorithm and no `alg` field, so there is nothing for a forger to choose. The remote compares the
mac in constant time and checks `aud` and `exp`. The ticket goes in the hello, never in a URL, and never in a
close reason.

[remote.md](remote.md#tickets) has a signer in Node and in Python, and a ticket to check another against.
`signRemoteTicket` and `verifyRemoteTicket` of `@paidia/protocol` do both.

### 8.4 Version 2: lowered limits and maintenance

A page may ask for less than the engine would get, never for more, and a remote may be taken out of service
without ending what runs. Both are version 2's. A page offers `.2` beside `.1`, and a remote that knows only
`.1` answers `.1`, whose frames are exactly as before.

- **`hello.limits`**, strict, each optional: `{ memoryMiB (at least 16), cpuSeconds, wallSeconds, idleSeconds
  }`. Each limit of the jail is `max(floor, min(page, engine, cap))`: the page's request, the engine's own
  (`remote.json`'s `limits`, else the operator's default), the operator's cap above, the operator's floor below.
  A request above the engine's or the cap changes nothing; one below the floor is raised to it. The operator's
  configuration fails at start when a floor is above its cap.
- **`welcome.limits`** says what applies: `memoryMiB` and `cpuSeconds` of the jail (version 2 only), and, as
  before, `wallSeconds` and `idleSeconds`. A page reads them and shows what a run may use.
- **Maintenance.** While the remote is in maintenance ([remote.md](remote.md#paidia-remote-maintenance)), a new
  connection is closed 4503 `maintenance; retry=<seconds>` and `GET info` says `maintenance: true`; sessions
  that run finish. A page tells the reader and, where a browser variant fits, uses it. This is not a deploy's
  end: `4512 draining` closes the sessions that remain when the remote stops.
- **The control socket** is the remote's own, not the wire's: a Unix socket in the service's runtime directory,
  mode 0600, owned by the service's user ([remote.md](remote.md#watching-and-stopping)).

### 8.5 Checking a remote

`paidia check <package-dir> --remote <url> [--ticket-secret-file <file>]` runs the kit's checks of a worker's
behaviour with every worker through the remote. First come two refusals that every remote owes: a hello that is
not one (4400) and a build that it does not hold (4404).

`--engines <dir>` starts a remote of its own on loopback over an engines directory and does the same. It starts
`paidia-remote` of `@paidia/remote` (AGPL-3.0-or-later, and not in `@paidia/core`; [remote.md](remote.md)) with
the jail that holds nothing, `unsafe-process`, which listens on loopback alone.
