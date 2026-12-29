# Playgrounds from a script

For somebody whose page drives playgrounds from its own script: a chat, a REPL, a preview, or a page with
controls and outputs of its own. The object behind a playground is its **model**. It holds the code, runs it
and tells what came out. A `<paidia-playground>` has one too, as `element.playground`.

If attributes are enough for you, stay with [playgrounds.md](playgrounds.md). Every member is in
[elements.md](elements.md).

## A first run

This runs what is in a text field and shows what it printed. No element is on the page:

```html
<textarea id="code">print(6 * 7)</textarea>
<button id="run" type="button">Run</button>
<pre id="result"></pre>
<script type="module" src="./main.ts"></script>
```

```ts
// main.ts, in a bundle
import { configure, createPlayground } from "@paidia/core";
import { itemsToText } from "@paidia/core/items";

configure({ sources: ["/paidia/"] }); // the playgrounds directory that your site serves

const field = document.querySelector<HTMLTextAreaElement>("#code")!;
const result = document.querySelector("#result")!;
const pg = createPlayground({ language: "python", code: field.value });

document.querySelector<HTMLButtonElement>("#run")!.onclick = async () => {
  pg.code = field.value;
  const { outputs } = await pg.run("run");
  result.textContent = itemsToText(outputs.run?.items ?? []);
};
```

- **Call `run()` from the reader's action.** The first call downloads and starts the language.
- **A program that fails is no rejection.** Its result says so in `status`. `run()` rejects where no run
  began: an output that the package lacks, or a stranger's code that the reader has not run.
- **`outputs`** has a member for each output that ran. Which there are, the package says:
  `pg.language.outputs`.
- **For the playground of an element,** wait for it: `const pg = await element.ready`.

## Run, stop and end

**To show what a run prints while it runs,** iterate over it:

```ts
const run = pg.run("run");
for await (const batch of run) draw(batch.items); // all items so far
const { outputs } = await run;
```

A batch holds all the items of its output so far. An iteration that lags or begins late gets only the newest
of each output, and always its final one, so it misses no item. Several iterations of one run are independent.
A call of `run()` that you neither await nor iterate leaves an unhandled rejection if it rejects, as with any
promise.

| To | Call |
|---|---|
| end this run | `run.cancel()`, or the `signal` that you gave to `run()` |
| end every run, as the Stop button does | `pg.stop()`, and `pg.stop("run")` for one output's |
| stop the language and free its memory | `pg.release()`. It stops once every playground that shares it has given it up |
| take the model off the page for good | `pg.dispose()` |

- **After `cancel()` or `stop()`** the language stays for the next run. If its worker has not ended the run a
  second later, or sooner where another run waits for it, the worker is restarted.
- **After `dispose()`,** `ready`, `run()` and the other calls that answer with a promise reject with a
  `PlaygroundError` whose `code` is `cancelled`. Where a model lives as long as a block,
  `using pg = createPlayground({ language: "ocaml", code })` disposes of it at the block's end.
- **To give every run parameters of the page,** set `args` by the output's id:
  `pg.update({ args: { run: { seed: 7 } } })`, and an option's value by its id there. For one run alone, call
  `run(output, { args, options })`. What the package declares is in `pg.outputs`, as `params` and `options`.
- **To give a run its own command line,** `argv` is a list: `run("run", { argv: ["-v"] })`.
- **`await pg.run()`** with no name produces every output that runs on Run, as the Run button does.

**What an earlier run showed** stays until a run has something of its own. `output(id)` says so with
`earlier: true`. Its items, `code` and `documentHash` are then the earlier run's, its `status` and `error` the
last one's, and `isCurrent(id)` is false. The events of a run and its result hold what that run gave alone.
Those of an item's button hold the items that it adds to as well. A run that a later run of its output or a
Reset replaces ends there: its last event (`final`) and its result say `cancelled`.

**With an output in `live`** (`live: ["run"]`), `state.due` lists what runs again at the reader's next pause,
and a run's `by` is `auto`. A `run()` of your own does not begin it. Only a call with the reader's press
(`by`) does.

## Follow what changes

`pg.snapshot` is everything a page can draw: the state, the outputs, the problems, the marks. It never
changes. When something does, there is a new one, and the parts that did not change are the same objects as
before:

```ts
const errors = pg.select((s) => s.diagnostics); // one part, identical until it changes
errors.subscribe(() => show(errors.get()));
```

- **`pg.subscribe(listener)`** tells of every change, at most once per microtask and with no argument.
  `pg.getSnapshot()` gives the snapshot. Each is one function for the model's life, so React's
  `useSyncExternalStore(pg.subscribe, pg.getSnapshot)` works as it is.
- **`snapshot.state`** says where the playground is: `package`, `engine` and `server` each with their own
  steps, `editorReady`, and the outputs that are `running`.
- **`state.waiting`** is there while a run waits for the package, before anything is known of it. `stop()`
  ends that wait, and the run resolves with no output of its own.
- **`state.download`** has the bytes that came and those to come while the language loads, at most ten times a
  second.
- **`state.awaitsEngine`** is true while the engine loads or starts because this playground asked for it. The
  playgrounds of a language share an engine, so `state.engine` says `loading` in all of them. Disable a
  button by `awaitsEngine`: a press in another playground waits for the same start.
- **`state.stuck`** is true once the language did not come to an end of checking this playground's text, or
  crashed at it. It goes on without the text, and checks it again once it changes, or with a run that is not
  an output's own.
- **Titles** of outputs, options and examples in `snapshot.language` are in the page's language where the
  package or the site has them ([styling.md](styling.md#titles-of-tabs-options-and-examples)). The language is
  the `lang` around the host that `attach(host)` puts the editor in, or around `page` with
  `attach(host, { page })`, and it is followed. `createPlayground({ locale })` and `pg.update({ locale })` say
  another. Compare ids, never titles.

`pg.attach(host)` puts an editor into an element of yours. `createPlayground({ load })` says when it is made:
`eager` (the default), `visible`, `idle` or `click`.

## Change a playground

```ts
pg.update({ prelude: "import math", readOnly: true });
pg.update({ prelude: undefined }); // takes it away
```

`update()` takes every option but those that count once, at the beginning: `language`, `base`, `scope`,
`remote`, `variant`, `id`, `cells`, `element`, `autorun`, `load`, `editorExtensions` and `features` (the type
is `PlaygroundUpdate`). To change one of these, make a new playground. The parts of the program (`setup`,
`prelude`, `tests`, `afterCode`, `files`, `dependsOn`) are options too.

**There are two ways to set the code:**

| Call | Means |
|---|---|
| `pg.update({ code })` | the page's own text, which Reset brings back |
| `pg.code = text`, `pg.loadText(text, { provenance })` | the code for now |

- **A mistake is a `TypeError`** that names the right options, in `createPlayground()`, `createModel()`,
  `update()`, `run()`, `act()`, `activate()`, `reset()` and `undoReset()`. Nothing of that call counts.
- **The model keeps a copy** of each list (`files`, `hints`, `live`, …) and of the objects in it. Adding to
  your own list afterwards changes nothing. Give it to `update()` again, the same array or a new one. A value
  that says what the option says already changes nothing.
- **Line breaks** in the code are one `\n` each. A text set with `\r\n` or `\r` reads back with `\n`, and the
  offsets of `playground-change` and `applyChanges()` count in that text.
- **`insertText(text)`** puts text into the editor, a step of its own to undo.
  `act({ output, item, action, args, by: event })` presses an item's button.

**Reset.** `reset()` puts the page's text back, which `snapshot.original` holds. `undoReset()` puts back what it replaced, while
`snapshot.canUndoReset`: the text with its `provenance`, the reader's input and the stored entry. Setting the
code (`pg.code = …`) ends that, for a page that several readers share. An output again shows the result that
`seed()` was given for the page's own code.

**The reader's press.** `run()`, `act()`, `reset()`, `undoReset()`, `useSolution()` and `undoSolution()` take
`{ by }`: the event that caused the call, or `"site"`. With the reader's press, the change is told as theirs.

## When something fails

`state.error` is the `PlaygroundError` of a package, an engine or a language server that failed.
`output(id).error` is a run's. Each has a `code` and a `message`:

- **The `message` is for you.** It names files, addresses and headers, in English. The elements write it to
  the console, once.
- **Your reader gets a sentence of the catalogue,** chosen by `code`. `playgroundStatus()` and `failureText()`
  of `@paidia/core/controls` give it to a page of your own. Pass `isKept(pg)` as the third argument of the
  second, so that a reader whose code nothing stores is told to copy it first.
- **Only the message of a program's own worker** (`worker-failed`) is shown as it is: the name and message of
  its error. The stack is in the console, once for each crash.

| `code` | What happened |
|---|---|
| `network` | a file did not come, most often since the reader is offline |
| `file-not-found` | the server answered and does not have the file, most often since a new version of your site was published while the page was open |
| `integrity` | a file came and is not the one that the directory lists |
| `worker-failed` | what a package's worker said, as it would not start, as it crashed or in its error answer to a run, and nothing else |
| `timeout` | a start, an answer of the language server or an output took longer than its limit; `ms` is the limit. Only the run whose limit it was ends with it |
| `engine-restarted` | the workers restart, and `state.error` says why until they run; a run under them that was not sent again ends with it: run it again |
| `cancelled` | the engine was closed under the run; its status is `cancelled` |
| `remote-failed`, `remote-refused` | the site's remote closed the worker, was not reached or refused it; `closeCode` and `retrySeconds` say more |
| `protocol` | something does not fit the protocol: an output the package does not have, an input the output does not declare, a worker's answer that is not what its method gives. An error that came with no code has this one too |
| `no-webassembly` | the browser has WebAssembly turned off, and the package's worker is made of it in every variant; nothing was downloaded |
| `browser-too-old` | the browser lacks what every playground needs ([browsers.md](browsers.md#the-oldest-browsers)); nothing was downloaded |
| `code-too-long` | the code, or the files beside it, fit into no message to the worker |
| `no-variant` | no build of the language suits this page or browser ([below](#the-variant-that-runs)) |

Where your page's own policy refused a file, the message says what to add to which directive.

**What did not load is asked for again,** by itself, at the reader's next turn: when they focus or press
something in the playground, or press Run, and once when the browser says that it is online. A model with no
element hears Run, `activate()` and `online`. That loads files and runs nothing.

- After a package that failed, `ready` is a new promise. Read `pg.ready` again after `state.package` changed.
- `state.editorError` says why the editor is not there. The code shows and runs without it.
- Safari does not ask again for a script that another one imports. The reader then reads that the page should
  be loaded again.

`diagnoseSandbox(url)` of `@paidia/core` is the check that the elements make when a frame does not answer. A
status page of your own can call it. It fetches the frame document at `url` and resolves with a
`PlaygroundError` whose code is the cause:

| `code` | The cause |
|---|---|
| `frame-blocked` | the document did not come |
| `file-not-found` | your server does not have it |
| `frame-policy` | your page is isolated whole |
| `frame-headers` | its headers are wrong |
| `frame-silent` | its headers are right, and it does not answer |

[troubleshooting.md](troubleshooting.md) goes from what a page shows to what to change.

## The variant that runs

A package may come in builds that each need more of the browser than the next, its variants
([protocol.md](protocol.md#3-workers)). Once the engine is ready, `snapshot.variant` (a `VariantState`) says
which one runs:

```ts
const variant = pg.select((s) => s.variant);
variant.subscribe(() => {
  const v = variant.get(); // { index, where, lacks, skipped }
  if (v && v.skipped.length > 0) note(`variant ${v.index}, without ${v.lacks.join(", ")}`);
});
```

| Member | Holds |
|---|---|
| `index` | the variant's place in the manifest. With no variant that runs here, it is the last |
| `where` | `browser` or `remote`: where a run's code goes |
| `lacks` | what the variant does without, in the package's own words. Nothing on the remote |
| `skipped` | each better variant that was passed over, a `SkippedVariant`: its `index`, and why |

`kind` of a skipped variant is one of these:

- `excluded`: the site left it out ([sites.md](sites.md#which-variant-runs));
- `unmet`, with the `requires` that do not hold here and why;
- `missing`, with the `probes` that failed;
- `refused`, with the error.

`state.runtime` is `wasm` or `js`, and `state.fallback` says why the first variant did not run. The choice is
made once, at the engine's first start, and a restart keeps it.

When no variant runs here and the site's remote takes none of the workers, the engine fails before anything is
fetched. `state.error.code` is then `no-variant`, its `message` says why of each variant, and
`state.error.requires` names what is missing. The element says so to the reader in their language. It also
draws the variant's `lacks` above the output, beside the `degradations` feature's `degraded`: the first
variant's features that the one that runs lacks.

## Where edits are kept

`storage` takes `"local"`, `"session"`, `"indexeddb"` or a store of yours. `@paidia/core` makes three:

- **`httpStorage(url, { headers, fetch })`** keeps programs [on your server](#on-your-server).
- **`browserStorage(name)`** keeps them in an IndexedDB database of that name. What is still to be saved as
  the page is left waits in `localStorage`, under `paidia:leaving:<name>:<key>`, until the key is loaded or
  saved next, in any tab.
- **`webStorage({ store, prefix, read, write, renamed })`** keeps them in `localStorage` or another Web
  Storage, under keys and in a format of your own. Take it where your readers' edits are there already. `read`
  and `write` turn a stored text into a program and back, and `renamed` moves an entry from its old key when
  the new one is first read.

**Say whose a program is.** A program that a store gives without `provenance: "reader"` counts as a
stranger's. It runs only when the reader presses Run, and your page's `run()` rejects with `foreign-code`. The
words `"local"`, `"session"` and `"indexeddb"` say it themselves. A store that you pass does not, since the
framework cannot know who writes to it. Where it holds this reader's programs alone, say so as they are read:

```ts
import { browserStorage, type Program, type ProgramStorage, webStorage } from "@paidia/core";

const readers = <P extends Program>(program: P): P => ({ ...program, provenance: program.provenance ?? "reader" });

const inWebStorage = webStorage({
  prefix: "site:",
  // Under the prefix may be a value that is no program: `undefined` leaves it out.
  read: (text) => {
    try {
      const program = JSON.parse(text) as Program | null;
      return Array.isArray(program?.files) ? readers(program) : undefined;
    } catch {
      return undefined;
    }
  },
});

const database = browserStorage("lessons");
const inDatabase: ProgramStorage = {
  ...database,
  load: async (key) => {
    const program = await database.load(key);
    return program && readers(program);
  },
};
```

An edit of a stranger's text is saved with `provenance: "foreign"`. That has to stay, in a format of your own
too.

### On your server

```ts
import { createPlayground, httpStorage } from "@paidia/core";

const storage = httpStorage("/api/", { headers: () => ({ "X-CSRF-Token": token }) });
const pg = createPlayground({ language: "python", code, storage, storageKey: "lesson-3" });
```

`url` ends with a slash. `httpStorage` sends the cookies of the page's own origin, and with each request what
`headers()` returns. Your server answers these requests:

| Request, below the URL | Your server answers |
|---|---|
| `GET programs?prefix=…&cursor=…` | `{ entries, cursor? }`: each entry a `StorageEntry` (`key`, `updated`, `version?`, `meta?`) |
| `GET programs/<key>` | the `Program` as it was saved, its version as `ETag`; 404 for none |
| `POST programs` | saves the program under a key of its own, and answers the `StorageEntry` |
| `PUT programs/<key>` | saves it, and answers the `StorageEntry`, with the new version as `ETag`; 412 where `If-Match` is not the version of what it holds, or where it holds something and the request says `If-None-Match: *` |
| `DELETE programs/<key>` | 204 |
| `POST programs/<key>/share` | `{ url }`, a link that another reader can open, as a whole address (`https://…`) |

- **The version is the `ETag`,** with its quotes (`"7"`). An answer without that header may name the same
  string as `version` in its body, as the entries of the list do. It has to be a strong one: a proxy that
  compresses may turn it into `W/"7"`, which never matches an `If-Match`.
- **On another origin** the server has to allow the request headers `If-Match` and `If-None-Match` and to
  expose `ETag`.
- **A 412** rejects the save with a `Conflict`: somebody saved a newer version, and it stays. A server that
  gives no versions is asked for the program before each save, and two saves at the same moment can still
  write over each other.
- **When the page is left,** a save goes on, unless the programs under way are over 60 kB together.
- **`GET` answers with `provenance: "reader"`** for the reader's own programs, but for one that was saved as
  `"foreign"`.

### A store of your own

It is an object with `list`, `load`, `save` and `delete`, and `share` if it can give a link: a
`ProgramStorage`. It gives each entry a `version`, which `load` and `save` name, and refuses to write over
another one than `expected`. The reader is then asked which to keep:

```ts
import { Conflict, type Program, type ProgramStorage } from "@paidia/core";

const kept = new Map<string, Program & { version: string }>();
const inMemory: ProgramStorage = {
  list: async () => ({ entries: [...kept].map(([key, { version }]) => ({ key, updated: "", version })) }),
  load: async (key) => kept.get(key),
  save: async (key = crypto.randomUUID(), program, expected) => {
    // `null`: the page found no entry. `undefined`: write over whatever is there.
    if (expected !== undefined && (kept.get(key)?.version ?? null) !== expected) throw new Conflict(`${key} is newer`);
    const version = crypto.randomUUID();
    kept.set(key, { ...program, version });
    return { key, updated: new Date().toISOString(), version };
  },
  delete: async (key) => void kept.delete(key),
};
```

- **The refusal** is a `Conflict`, or any error whose `name` is `Conflict`. With another error the reader is
  told that their changes are not being saved.
- **A version names one text for good.** Never use it again for another, also after a delete.
- **A store that gives no version** is asked for the program before each save, and knows the page's own save
  by its text. So it has to give back the code as it was saved, but for line ends and white space at the end,
  and the `input` as it was saved, or none.
- **`load` has to reject where it could not ask,** and to give `undefined` only where there is no program. A
  store that says "none" after an error gets written over.

### When an edit is not kept

Nothing that the reader typed is lost without a word:

| `pg.state` | What happened | What helps |
|---|---|---|
| `notKept: "failed"` | the store refuses, or does not answer: it is full, blocked, or your server is not reached | it is asked again at the next edit, when the page is shown again and when the browser is online |
| `notKept: "conflict"` | the store holds a program that this page never showed, most often another tab's, and the reader changed theirs | `keepThis()` or `showOther()` of `feature("storage")` |
| `linkFailed: true` | the page's address is a share link that is damaged, or holds a program of another language | it is gone once the code changes |
| `linkWaits: true` | the address became a share link while the page was open, and the reader has work here, which stays | a reload opens the link; it is gone once the code or the address changes |
| `exampleFailed: true` | the code belongs to an example of the package whose files, hidden parts, tests or input are not there: the console says why | it is gone with the next program; the store and a link still name the example |
| `exampleLoading: "<name>"` | the files, hidden parts, tests or input of the example that the reader or a link chose are on their way | nothing: they come |

Each is absent while all is well. The elements say it in a line below the code, and the console has the
reason.

Where another tab saved something and nobody changed the code in this one, this one takes the newer program
when it is shown again. Where both changed it, nothing is written until the reader chooses. Buttons of your
own do it so:

```ts
const storage = await pg.feature("storage");
keep.onclick = () => storage.keepThis();
// Puts the other program in the editor. A second press brings the first one back.
show.onclick = (event) => storage.showOther({ by: event });
```

- **Where a `storage` comes only after the reader has typed** and holds another program, the page asks them
  which to keep (`"conflict"`). Until it comes, `state.notKept` is `"failed"`.
- **Fields that the reader filled in** stay as they are where a newer program comes from a store of your own
  that names no `input`.
- **An edit that was not kept may still come back** when the reader leaves the page and presses Back, and in
  Firefox after a reload: the browser gives it to the playground as it does the text of a `<textarea>`. It is
  the reader's edit again, and the store is asked anew.
- **What can still be lost** is an edit of the last second before the page is left. That happens if another
  tab had saved the same program since this one read it (with `"indexeddb"` the console says so once the
  program is loaded or saved next), if your server cannot be reached then, or if the store had not answered
  once by then.

## Ready ahead of the reader

`await pg.preload("files")` downloads now what the next Run would. `"engine"` then starts it and leaves it
waiting, told nothing of the document. Both resolve with whether it is ready, `false` where the page or the
browser does not let it, and never reject. Run works either way. The option `preload` asks for the same behind
the page, once it is idle, one playground after the other. What it costs your visitors and when not to:
[sites.md](sites.md#ready-before-the-reader-gets-there).

## Queries without a view

You can ask the language server without an editor or an element:

```ts
await pg.activate(); // starts the language server; runs nothing
const lsp = await pg.feature("lsp");
const type = await lsp.hover(0);
const problems = await lsp.diagnosticsSettled(); // for the document as it is now
```

The queries are `hover(at)`, `complete(at)`, `signatureHelp(at)`, `definition(at)`, `references(at)`,
`highlights(at)`, `foldingRanges()`, `inlayHints()`, `codeActions(range)`, `format()`, `rename(at, name)` and
`diagnosticsSettled()`. Positions are in the reader's code.

- **The option `editor` has to be `full`,** its default. With `"plain"`, `"basic"` or `"none"` there is no
  session and the queries answer nothing. An editor on the page is a client of the same session.
- **A query asks only what the server offers** (`snapshot.capabilities`, all false until it is ready) and
  answers nothing before the engine runs. After a run, the first query starts a server that waits for the
  reader to turn to the editor, and waits for it. So a page that lists the server's problems after each run
  calls `await lsp.diagnosticsSettled()` then.
- **`format()` changes the reader's code alone,** and leaves out the spaces and line breaks that the server
  would change in the hidden code around it. `format()`, `rename()` and a code action that would change more
  there do nothing.
- **`complete(at)`** gives items to put in with `pg.applyChanges()`. `insertText` is plain text. `changes`
  holds what else is needed, such as the import, if the server gives it with the list. `places` says where the
  reader goes on in the text, such as between the brackets of a call. Each has the `ranges` in `insertText`
  (the cursor goes to the first, the others hold the same text) and the `choices`, if the server gives some.
  They are in the order one goes through them, and the cursor ends at the last. An item with nowhere to go on
  has none.

An element that is never shown answers too: from `snapshot.diagnostics` of the model that `await el.ready`
gives, from its `lsp` feature, and with the event `playground-diagnostics`. `el.focus({ at: "end" })` focuses
its editor, and waits for it (`state.editorReady`). `--pg-tooltip-bg`, `-fg`, `-border`, `-font` and `-radius`
style its tooltips.

## A page with its own interface

A page that draws its own controls and outputs, such as a chat, uses `chrome="none"`: the editor alone, with
`run()`, `stop()` and the events. `<paidia-output for="p1" output="run">` shows what a run prints, buttons
included.

**To keep a result and show it later,** give a `<paidia-output>` its items. No playground need be on the page:

```js
el.addEventListener("playground-items", ({ detail }) => store.save(toStorable(detail)));
// Later, or on another page: the package whose renderers draw it is the snapshot's own.
output.snapshot = await store.load();
output.items = [{ kind: "text/plain", data: "42" }]; // or bare items
```

- **What the event holds** is listed under [Events](playgrounds.md#events-and-the-end-of-a-run). `toStorable()`
  keeps the part that a page may show again.
- **In a playground of yours,** `pg.seed(snapshot)` shows such a result, one or a list. It returns a function
  that takes them back, but those that a run has replaced.
- **Buttons of a result that the page gives** work only while it is what the playground named by `for` shows
  now.
- **As text:** `itemsToText(items)` of `@paidia/core/items` gives what a program printed, and
  `itemsToMarkdown(items)` a readable copy of every kind.

### Buttons drawn by a script

`<paidia-control>` is the simplest button ([playgrounds.md](playgrounds.md#buttons-of-your-own)). A script
that draws its own reads the toolbar's logic from `@paidia/core/controls`: a button's label, the download
size, when it is disabled or busy, and what a press does.

```ts
import { control, isReaderPress, loadControl } from "@paidia/core/controls";
import { createTranslator, resolveLanguage } from "@paidia/core/i18n";

const el = document.querySelector("paidia-playground")!;
const pg = await el.ready; // `createPlayground()` gives a model with no element
const translator = createTranslator(resolveLanguage(el)); // the framework's words, in the page's language
const button = document.querySelector<HTMLButtonElement>("#my-run")!; // <button id="my-run" type="button">
const run = control(pg, "run");
const draw = () => {
  const state = run.state(translator);
  button.textContent = state.label;
  button.disabled = state.disabled ?? false;
  button.setAttribute("aria-busy", String(state.busy ?? false));
  // The act makes the press the reader's Run, also of code from a link.
  if (state.act) button.dataset.pgAct = state.act;
  else delete button.dataset.pgAct;
};
run.subscribe(draw);
draw();
button.onclick = (event) => run.press(event);
```

- **At hand** are `run`, `stop`, `reset`, `keymap`, `edit` and `examples`. The others load first, with
  `await loadControl("copy")`: `copy`, `share`, `download`, `expand`, `format`, `rename`, `code-actions`,
  `pin`, `mark`, `reset-session`, `rerun-session`, `undo-reset`, `undo`, `redo` and `wrap`.
- **`pressControl(pg, "copy", event)`** presses a control by its name with nothing drawn, for a shortcut or a
  menu of your own. It loads the control first where that is needed.
- **A press passes the reader's event on.** `isReaderPress(event)` says whether it is the reader's own:
  trusted, seen as it was dispatched and younger than 5 s, never a script's `click()` or a forged object.
  Copy, Share, Download and Expand ask it.
- **`mark`** needs to know its place: `control(pg, "mark", () => ({ markers: "{2-3}" }))`. Call its `point(true)` when
  the pointer or the focus comes to your button, and `point(false)` when both have left.
- **A press may say a key back** (`{ said: "copied" }`), one that its definition lists in `says`. `state`
  reads it for about 2 s. `acknowledgement(pg)` and `onAcknowledgement(pg, listener)` let a live region say
  it.
- **The words** come from the catalogue. `createTranslator(resolveLanguage(host))` of `@paidia/core/i18n`
  gives them in the language of an element of your page, as its own or the nearest `lang` says it.
  `watchLanguage(host, listener)` calls you when that changes, until you call what it returns.

### A menu of languages

`packageIndex(base)` lists what a playgrounds directory holds. `await packageIndex().index()` has each
package's `id`, `name`, `aliases` and outputs, and `await packageIndex().language("ocaml")` one package's
manifest. It starts no engine. Without `base` it reads the site's own directories.

### Items without a page

`@paidia/core/items` works on items under Node too:

| Function | Gives |
|---|---|
| `checkItem(value)` | the item, or a text that says what is wrong with it |
| `validateItems(list)` | the same for a list |
| `applyItems(shown, batch)` | what is shown after a batch, as `append`, `replace` and `clear` say |
| `graphSvg(item)` | a promise of a graph as an SVG that stands on its own |

### Code in the same colours

`highlight(language, code)` from `@paidia/core/highlight` colours static code as the editor does, with its
marks for characters that turn the letters after them. Link `element/playground.css` and put the result in a
`.pg-code` element.

- **To put the editor where a static block was,** set `--pg-line-height`, `--pg-editor-padding-block`,
  `--pg-editor-padding-inline`, `--pg-editor-bg`, `--pg-editor-border` and `--pg-editor-gutters`.
- **`highlightRanges(language, code)`** gives the same as ranges, for a page's own editor.
- **A build** makes its own from a TextMate grammar, the playgrounds directory's
  ([fences.md](fences.md#static-html-without-a-plugin)) or another. `new Highlighter([grammar])` has
  `toHtml(language, code)` and `tokenize(language, code)`. For `text`, `plaintext`, `txt`, `plain` and an
  empty name both leave the code without colours. Any other language whose grammar it was not given throws.
  `escapeHtml(text)` is for the text beside it.

### Several people in one playground

`bindShared()` binds the code and the outputs to a document of Yjs that several people edit
([shared.md](shared.md)). With a shared document of another kind, listen for `playground-change`,
`playground-items` and `playground-state`, and call `applyChanges()`, `seed()` and `run()`, or set `code`. The
shared document holds `\n` as line break too. The `marks` feature's [`mark()`](#a-smaller-bundle-only-the-features-you-name) keeps ranges marked in the
code and every output, and `playground-link` tells what is linked.

### A button for your remote

Where the code runs on your server ([sandbox.md](sandbox.md#running-on-a-remote)), a Run button of your own
names that server while `state.remote.namesHost` is `true`, that is until the reader's first Run in this
playground. `state.remote.host` is the name to show.

- **`state.remote.status`** is `consent` until the reader agreed for the playgrounds of the language, and
  `idle` while they agreed and nothing of this playground is there. That is so until they run it or go into
  its editor.
- **A question of your own** is drawn while `state.remote.status` is `consent` and `asks` says that a press
  waits. It tells a no with `(await playground.feature("remote")).decline()`. `state.remote.declined` is then
  `true` until there is a reason to ask again. [sandbox.md](sandbox.md#running-on-a-remote) says how long a no
  lasts.
- **Until the reader agrees in this playground,** its text and the input typed into it go to your server only
  as part of one that builds on it (`depends-on`): once they ran that one or went into its editor, also as
  they go on typing in this one. A yes in another playground does not change that.
- **`state.remote.check`** says that the question is about checking the code, and not about running it. A yes
  to it runs nothing, `namesHost` stays until the first Run, and your own `run()` ends with `remote-consent`
  until then.
- **A press of Run through a button that does not name the server** asks again, about running. A no to that
  lasts in this playground until the reader agrees to a run in it.

### Items of your own

What a page gives a `<paidia-output>` counts as foreign. An item of a kind that your own item view draws
([below](#a-sites-own-item-views-controls-and-features)) then gets the built-in drawing, since your view may
trust what it is given. For items that your site made itself, say so with `provenance`, from the script that
sets them:

- **Say `"site"`** where your own code or your build wrote the data: a table of results, a worked example.
- **Do not** where a program printed it, or a reader, another site, a language model or a shared link had a
  hand in it, also when your server stored it in between. If you are not sure, leave it out.

```ts
await customElements.whenDefined("paidia-output");
output.items = [{ kind: "application/vnd.acme.chart+json", data: { points: [1, 4, 9] } }];
output.provenance = "site";                     // after the items, and again for the next ones
```

- **It is said of the items or the snapshot set last,** as the list was then. The next ones are foreign again.
  Said before the element is defined it does not count, and the console says so: nobody can tell then which
  items were there first.
- **All it does** is let your item views draw them. They still get a frozen copy that fits their `schema`,
  HTML stays in its frame, links stay checked and nothing runs.
- **Only a script can say it:** no attribute, Markdown, setting or message can. A wrapper's component takes it
  as a prop, for the `items` or `snapshot` beside it, from the first render on.
- **Items that a playground made from foreign code,** or with a foreign package, say so themselves and stay
  foreign whatever you say, also spread into new objects or as the steps of a trace that you build. So does a
  snapshot that holds one. A copy through JSON keeps that only as the `foreign` of its snapshot: store the
  snapshot (`toStorable`), not its bare items.

## An editor of your own

`playground.editorFactory` of a `<paidia-playground>`, and `pg.attach(host, { editor })` for a model of your
own, take a function that makes the editor in `host` and returns what the model needs of it (`EditorAdapter`).
Set the property before the editor is there, best before the element is defined: it is read when the editor is
made. These members are enough:

```ts
import type { EditorFactory, TextChange } from "@paidia/core";

const editor: EditorFactory = ({ host, doc, readOnly, label, name, onLocalChange, onChange }) => {
  const field = document.createElement("textarea");
  // What a screen reader calls the field: the page's `label`, else the language's name.
  field.ariaLabel = label ?? name ?? null;
  field.value = doc;
  field.readOnly = readOnly ?? false;
  host.append(field);
  let text = doc;
  /** The code is `next`; `changes`, from the code before it, if they were made here. */
  const now = (next: string, changes?: readonly TextChange[], how = { typed: false, history: false }) => {
    text = next;
    if (field.value !== next) field.value = next;
    if (changes) onLocalChange?.({ changes, text, ...how });
    onChange?.({ text, remote: !changes });
  };
  /** The code with `changes`, which are in its order: the last first, so that the offsets hold. */
  const changed = (changes: readonly TextChange[]) =>
    changes.reduceRight((t, c) => t.slice(0, c.from) + c.insert + t.slice(c.to), text);
  const whole = (insert: string) => [{ from: 0, to: text.length, insert }];
  field.addEventListener("input", (event) => {
    const history = (event as InputEvent).inputType.startsWith("history");
    now(field.value, whole(field.value), { typed: !history, history });
  });
  return {
    text: () => text,
    setText: (next) => now(next, whole(next)),
    applyLocal: (changes) => now(changed(changes), changes),
    applyRemote: (changes) => now(changed(changes)),
    insert(insert, at) {
      if (field.readOnly) return false;
      const end = text.length;
      const { selectionStart, selectionEnd } = field;
      const [from, to] = at === "end" ? [end, end] : [selectionStart, selectionEnd];
      now(changed([{ from, to, insert }]), [{ from, to, insert }]);
      return true;
    },
    selection: () => ({ from: field.selectionStart, to: field.selectionEnd }),
    setReadOnly(value) {
      field.readOnly = value;
    },
    focus: () => field.focus(),
    destroy: () => field.remove(),
  };
};
```

The rest is optional, and the model asks before it calls:

- `setKeymap` and `setWrap` follow the attributes of these names;
- `history` gives the page's Undo and Redo buttons something to do;
- `markHistory` tells a step back to foreign text from one of the reader's;
- `clearHistory` leaves nothing to undo, once another program is open (an example or a key of the store). Without it, Undo there
  writes parts of the program before into this one, and the store keeps them;
- the `note` that `applyLocal` and `setText` give goes with the step: say it in `onLocalChange`, and again where that step is
  taken back, with `before` and `after` in each other's place, or made again. Without it, Undo of an example that was opened leaves its files
  and hidden parts beside your code;
- `extend` takes the features' CodeMirror parts;
- `setPrefix` shows the setup and the prelude. Without it, a playground that has either says once on the
  console that its reader does not see it.

What an editor reports decides whose the code is. [sandbox.md](sandbox.md#programs-from-elsewhere) says what
`typed`, `history` and `remote` mean.

## A site's own item views, controls and features

### An item view

An item view draws one kind of result in your way, in your framework ([elements.md](elements.md#extending)):

```ts
import { defineItemView } from "@paidia/core/element";
import { itemView } from "@paidia/react";         // or @paidia/preact, /vue, /svelte, /solid, /angular
import { schema } from "@paidia/core/items";

defineItemView({
  kind: "application/vnd.acme.chart+json",
  schema: schema.object({ points: schema.array(schema.number()) }),
  view: itemView(Chart),                            // Chart({ item, ctx }) is a React component
});
```

The framework checks each item with the `schema` and freezes it before the view sees it. An item that may come
from outside the site is never given to one: what foreign code made, and what the page gives a
`<paidia-output>` without [saying that it is the site's](#items-of-your-own). The console names such a kind
once.

The view gets a `SiteItemCtx`: `language` (the package that produced the item), `translator`, `linker`,
`output`, the item's actions (`act`) and `feature(name)`, a feature's frozen API. So a view of its own tags
kind calls `ctx.feature("steps")?.inspect(ctx.output, item.id, tag)`.

### A control

```ts
import { defineControl, isReaderPress } from "@paidia/core/controls";

// `send` is your own: it gives the program to your server.
defineControl({ name: "acme.submit", state: () => ({ label: "Submit" }), press: (pg) => send(pg.code) });
defineControl({
  name: "acme.print",
  state: () => ({ label: "Print" }),
  press: (pg, event) => (isReaderPress(event) ? print() : undefined),
});
```

Name it in `toolbar`, or in a `<paidia-control name="acme.submit">`. With `command: true` it is a command too
(`command="--acme.submit"`). One whose press starts the workers says `starts: true`, as Run does: the pointer
or the focus on it then fetches the engine's code first. `point(pg, on)` of the definition is called as the
pointer or the keyboard's focus comes to its `<paidia-control>` and as they leave: for a glimpse of what the press does.

A script that a server imports too may call `defineItemView` and `defineControl`.

### A feature

`configure({ features, editorExtensions })` adds a feature or CodeMirror extensions for the whole site. A
feature's `load()` is the site's own import, and its integrity is the site's, as for any script of the page.
It loads where its conditions say, `when: { option, manifest, placement }`. Each is a function of the same
frozen facts that a built-in feature reads: the options as plain data, the playground's attributes, the
manifest, where it sits. `createPlayground({ features: ["acme.mark"] })` loads the ones that a script names.

A `Feature<Api>` has `install(host)`, and the `host` (`FeatureHost`) is what it works with:

- **`host.document.contribute(() => ({ after, files }))`** adds text after the reader's code and files beside
  it, told with the document. A run and the language server read them, and the editor does not show them. A
  part that does not say that the site or the reader wrote it (`provenance: "site"`, `"reader"`) is foreign,
  and needs the reader's press as foreign code does.
- **`host.onOptions((changed) => { if (changed.has("solution")) … })`** follows a change, for a feature that
  keeps something it made from an option. `changed` names the options that an `update()` changed, and
  `host.options()` has their values now.
- **`host.onReset`** is for one that forgets something on a reset. It returns a function that puts it back,
  and nothing where there was nothing to forget: a function says that the Reset can be undone.
- **`host.engine.on(METHOD.checking, …)`** hears the worker. Compare the version that you are told with
  `host.document.told()`, the one that the worker heard last: another one is of a text that is gone. A method
  has one handler. The language server's diagnostics are the client's, and a feature reads them in
  `snapshot.diagnostics`.
- **An editor part's `lines`** marks, numbers, hides and describes lines with `editor="plain"` and `"none"`
  (`CodeLines`). A page with its own static code hands its lines to `attach(host, { lines })`.
- **Types:** declare your snapshot keys on `FeatureSlices`, and your API on `FeatureApis`.

**A feature that fails does not stop the playground.** What one of its functions throws is reported as an
uncaught error is (`window`'s `error` event, and the console) with the feature's name, and the playground goes
on as if the function had given nothing. A `hold` that throws holds the start back. A run does not start
without what a `document.contribute` or a `run.beforeRun` that throws was to give. An `install` that throws
leaves nothing behind: `use()` throws its error, and a feature that the page's options asked for is reported
once. The same holds for a listener and for a control's press.

**The feature interface** (`Feature`, `FeatureHost`) is as stable as the rest of the API from 1.0.0 (semver):
a minor release adds members and removes or changes none.

The Markdown plugins' `allow` says which fence options content may use
([fences.md](fences.md#allow-and-defaults)). `paidia site --modules` and `paidia check --modules` print the
modules that a playground loads and their sizes.

## A smaller bundle: only the features you name

`createPlayground()` loads each built-in feature when a page needs it. `createModel()` is the same model with
no feature in the bundle. You name the ones that you want, and a bundler drops the rest:

```ts
import { createModel, lspFeature, storageFeature } from "@paidia/core";

const pg = createModel({ language: "ocaml", code });
pg.use(lspFeature).hover(0);
pg.use(storageFeature);
```

`use(feature)` is on both. In a playground it installs a feature that you have at hand, in that one, now. For
a feature that each playground of a language or with an option should have, and whose code comes only then,
register it with [`configure({ features })`](#a-feature).

**Types.** `createPlayground()` gives a `PlaygroundModel`, by that name in every package of the framework, and
an element holds one as `playground`. It is a `Model`, what `createModel()` gives, with every built-in
feature's keys in its snapshot from the start. So write a function that takes either with `Model`. A bare
model's snapshot (`ModelSnapshot`, beside a playground's `PlaygroundSnapshot`) has those keys as optional:
`pg.snapshot.diagnostics` is there once `use(lspFeature)` installed `lsp`, and `undefined` before.

**A bare model needs the feature that reads an option** by its first run, activation or attachment. Without
it, that call rejects with a `TypeError` that names the option and the feature. `notes`, `afterCode` and
`files` need `notesFeature`, `dependsOn` `cellsFeature`, `argv` and `stdin` `argvFeature` or `inputFeature`,
`followDelayMs` `followFeature`. `features` (the site's, by name) needs each of them. What `tests` came to
(`snapshot.checks`) is there with `checksFeature`, and what a `session` holds with `sessionFeature`. The model
runs without either.

`@paidia/core` exports these, each with its API type (`LspApi`, …). `await pg.feature("diff")` gives the API
of one, typed:

| Name | Export | What | Loaded for a playground |
|---|---|---|---|
| `abbreviations` | `abbreviationsFeature` | puts a [symbol](playgrounds.md#symbols-by-name) in place of the name that the reader types | whose package has a table of them |
| `argv` | `argvFeature` | sends the page's own `argv` and `stdin` with a run | with either, and no `inputs` |
| `autorun` | `autorunFeature` | runs the page's own code once, near the viewport | marked `autorun` |
| `canvas` | `canvasFeature` | a running program draws, and reads the keys and the pointer | whose package can, where the site allows it |
| `cells` | `cellsFeature` | puts the code of the cells it builds on first | with `dependsOn` |
| `checks` | `checksFeature` | what the page's `tests` came to | with `tests` that an output answers |
| `degradations` | `degradationsFeature` | says what the variant that runs lacks | whose best variant does not run here |
| `diff` | `diffFeature` | what changed between a pinned output and a later one | when the reader pins, or a script asks |
| `examples` | `examplesFeature` | the package's examples, [for a menu](playgrounds.md#the-menu-of-examples), and what an open one brings | when the menu, a script, or a kept or linked program asks |
| `follow` | `followFeature` | makes an output again where the cursor rests | whose package has such an output |
| `hints` | `hintsFeature` | an exercise's hints and solution | with either |
| `input` | `inputFeature` | the fields for input, arguments and options | with `inputs` |
| `input-live` | `inputLiveFeature` | a running program asks for a line | whose package can |
| `linked-files` | `linkedFilesFeature` | gets a file from the playground [that makes it](playgrounds.md#a-file-that-another-playground-makes) | with such a file |
| `lsp` | `lspFeature` | the language server: diagnostics and the [queries](#queries-without-a-view) | with the editor `full` |
| `marks` | `marksFeature` | marked, inserted and linked ranges of the code | with `markers`, `bands` or `diff`, or when a script asks |
| `notes` | `notesFeature` | the page's notes, `files` and `afterCode` | with any of them |
| `preload` | `preloadFeature` | gets the language [ready ahead](#ready-ahead-of-the-reader) | with `preload` |
| `remote` | `remoteFeature` | asks the reader before code goes to a remote | that uses one |
| `session` | `sessionFeature` | runs share what earlier ones defined | with `session` |
| `share` | `shareFeature` | a link that carries the code | with `share` |
| `steps` | `stepsFeature` | checks a program step by step | whose package can |
| `storage` | `storageFeature` | keeps the reader's edits ([below](#where-edits-are-kept)) | with `storage` |

**Marks in a script.** `const marks = await pg.feature("marks")`, then `marks.mark("{2-3}", { scroll: true })` marks
lines 2 and 3 of the page's own text, where the reader's edits have put them, and brings them into view in the editor.
Words (`"total"`) and ranges (`[{ from: 0, to: 5 }]`) work too. The mark stays until the next call, and
`marks.mark(null)` takes it away. `link()` takes the same, in the look of what the reader points at.

- **`scroll: "always"`** is for a press of the reader's. It also scrolls to the code before its editor is there, and with
  `editor="plain"` and `"none"`. A page that does so as it loads jumps.
- **The snapshot** has the ranges, `marked` and `linked`, and the notation, `markedAs` and `linkedAs`.
- **With `editor="plain"`** the first edit takes away what was marked by ranges, since a text field cannot move them
  along.

**An exercise in a script.** `snapshot.hints` has the hints that are open (`shown`), how many are left
(`left`), and `solution`: its `text`, whether it is open (`shown`) and whether it is the code now (`used`).
`feature("hints")` opens them with `next()` and `showSolution(shown)`. `useSolution()` makes the solution the
code, and `undoSolution()` gives back what it replaced while `used`.

`snapshot.checks` is what the tests came to, `{ ok, passed, total }`, without the skipped ones. It is
`undefined` until every output that answers tests has run on the code as it is, and again after an edit.
`snapshot.states` has `passed` while `ok`. `run()` leaves those outputs out: `run("check")`, by its id, is
Check.
