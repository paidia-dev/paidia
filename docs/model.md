# Playgrounds from a script

For a site's author whose page drives playgrounds from its own script: the model with no element,
its features, queries to the language server without a view, a page that draws its own
interface, and a site's own item views, controls and features. The element itself is in
[sites.md](sites.md); every member is in [elements.md](elements.md).

## The model

The model alone is enough for a chat, a REPL or a Markdown preview, and any framework can bind
it:

```ts
import { configure, createPlayground } from "@paidia/core";

configure({ sources: ["/paidia/"] });
const pg = createPlayground({ language: "python", code });
button.onclick = async () => {                       // the reader's action
  const run = pg.run("run");
  for await (const batch of run) draw(batch.items);  // all items so far; `run.cancel()` ends it
  const { outputs } = await run;                     // as before
};
const errors = pg.select((s) => s.diagnostics);      // one part, identical until it changes
errors.subscribe(() => show(errors.get()));
```

`pg.dispose()` takes the model off the page for good: `ready`, `run()` and the other calls that answer with a promise
reject from then on with a `PlaygroundError` whose `code` is `cancelled`. Where it lives as long as a block, `using pg =
createPlayground({ language: "ocaml", code })` does it at the block's end.

`run.cancel()` and the `signal` given to `run()` end that run at once, and `pg.stop()` every run, as the Stop
button does (`pg.stop("run")` one output's). If its worker has not ended it a second later, or
sooner where another run waits for it, the worker is restarted. The engine stays for the next run.
`pg.release()` gives it up: the engine stops, and frees its memory, once every playground that shares it
has given it up.

`state.stuck` is true once the language did not come to an end of checking this playground's text, or crashed at it: it
goes on without it, and checks it again once the text changes, or with a run that is not an output's own.

A batch holds all the items of its output so far. An iteration that lags or begins late gets only
the newest of each output, and always its final one, so it misses no item. Several iterations of one run are
independent. `run()` rejects where no run began (an output the package lacks, a stranger's code that the reader has not run); a call
that neither awaits nor iterates it leaves an unhandled rejection, as with any promise. A program that fails is no
rejection: its snapshot says so (`status`).

`pg.snapshot` (also `pg.getSnapshot()`) is immutable and the same object until something changes
(`Object.is`; parts that did not change keep their identity). `pg.subscribe(listener)` and
`pg.getSnapshot()` are each one function bound to the model for its life; the listener gets no argument and runs at most once per microtask, so
`useSyncExternalStore(pg.subscribe, pg.getSnapshot)` works as it is. `snapshot.state`
says where the playground is: `package`, `engine` and `server` each with their own steps, `editorReady`, and the
outputs that are `running`. `createPlayground({ load })` says when
`attach()` makes the editor: `eager` (default), `visible`, `idle` or `click`.

The titles of outputs, options and examples in `snapshot.language` are in the page's language where the package
or the site has them ([styling.md](styling.md#titles-of-tabs-options-and-examples)): the `lang` around the host that
`attach(host)` puts the editor in, or around `page` with `attach(host, { page })`, and it is followed.
`createPlayground({ locale })` and `pg.update({ locale })` say another. Compare ids, never titles.

## Changing a playground

`pg.update({ prelude, readOnly: true })` changes options of a live playground, and `undefined` takes one away.
It takes every option but those that count once, at the beginning (`PlaygroundUpdate`): `language`, `base`, `scope`,
`remote`, `variant`, `id`, `cells`, `element`, `autorun`, `load`, `editorExtensions` and `features`. For another of
these, make a new playground. The parts of the program (`setup`, `prelude`, `tests`, `afterCode`, `files`, `dependsOn`) are options
too. So is `code`, the page's own text: `pg.update({ code })` gives the code and what Reset brings back, while
`pg.code = text` and `pg.loadText(text, { provenance })` give the code for now.

An option there is none of, and a value that does not fit, is a `TypeError` that names the right ones, in
`createPlayground()`, `createModel()` and `update()`; then nothing of the call counts. So it is in `run()`, `act()`,
`activate()`, `reset()` and `undoReset()`: `argv` is a list there (`run("run", { argv: ["-v"] })`), and `by` is the event that
caused the call, or `"site"`. `act({ output, item, action, args, by: event })` presses an item's button.

The model keeps a copy of each list (`files`, `hints`, `live`, …) and of the objects in it. Adding to your own list
afterwards changes nothing: give it to `update()` again, the same array or a new one. A value that says what the
option says already changes nothing.

## The variant that runs

A package may come in variants, each needing more of the browser than the next ([protocol.md](protocol.md#3-workers)).
Once the engine is ready, `snapshot.variant` (a `VariantState`) says which runs:

```ts
const variant = pg.select((s) => s.variant);
variant.subscribe(() => {
  const v = variant.get(); // { index, where, lacks, skipped }
  if (v && v.skipped.length > 0) note(`variant ${v.index}, without ${v.lacks.join(", ")}`);
});
```

`index` is the variant's place in the manifest, `where` `browser` or `remote` (where a run's
code goes; with no variant that runs here, `index` is the last), `lacks` what it does without in the
package's own words (nothing on the remote), and `skipped` each better variant passed over (a `SkippedVariant`: its `index`, and `kind`
`excluded` when the site left it out ([sites.md](sites.md#which-variant-runs)), `unmet` with the
`requires` that do not hold here and why, `missing` with the failed `probes`,
or `refused` with the error). `state.runtime` is `wasm` or `js`, and `state.fallback` says
why the first variant did not run. The choice is made once, at the engine's first
start; a restart keeps it. When no variant runs here and the site's remote takes none of the
workers, the engine fails before anything is fetched: `state.error.code` is `no-variant`, its
`message` says why of each variant, `state.error.requires` names what is missing, and the element
says so to the reader in their language. The element draws the variant's `lacks` above the output,
beside the `degradations` feature's `degraded` (the first variant's features the one that runs lacks).

## When something fails

`state.error` is the `PlaygroundError` of a package, an engine or a language server that failed, and
`output(id).error` a run's. Their `message` is for you: it names files, addresses and headers, in English. The
elements show their reader a sentence of the catalogue instead, chosen by `code` (`playgroundStatus()` and
`failureText()` of `@paidia/core/controls` give it to a page of your own; pass `isKept(pg)` as the third argument of
the second, so that a reader whose code nothing stores is told to copy it first), and write the message to the console, once.
Only the message of a program's own worker (`worker-failed`) is shown as it is: the name and message of its error. The
stack is in the console, once for each crash.

`diagnoseSandbox(url)` of `@paidia/core` is the check that the elements make when a frame does not answer: it fetches the frame
document at `url` and resolves with a `PlaygroundError` whose code is the cause, `frame-blocked` (it did not come), `file-not-found` (your server does not have it), `frame-policy` (your page is isolated whole),
`frame-headers` (its headers are wrong) or `frame-silent` (they are right). A status page of your own can call it.

`worker-failed` is what a package's worker said, as it would not start, as it crashed or in its error answer to
a run, and nothing else. What the engine itself reports has the code of what happened:

| `code` | What happened |
|---|---|
| `timeout` | a start, an answer of the language server or an output took longer than its limit; `ms` is the limit. Only the run whose limit it was ends with it |
| `engine-restarted` | the workers restart, and `state.error` says why until they run; a run under them that was not sent again ends with it: run it again |
| `cancelled` | the engine was closed under the run; its status is `cancelled` |
| `remote-failed`, `remote-refused` | the site's remote closed the worker, was not reached or refused it; `closeCode` and `retrySeconds` say more |
| `protocol` | something does not fit the protocol: an output the package does not have, an input the output does not declare, a worker's answer that is not what its method gives. An error that came with no code has this one too |
| `no-webassembly` | the browser has WebAssembly turned off, and the package's worker is made of it in every variant; nothing was downloaded |
| `browser-too-old` | the browser lacks what every playground needs ([browsers.md](browsers.md#the-oldest-browsers)); nothing was downloaded |
| `code-too-long` | the code, or the files beside it, fit into no message to the worker |

`network` is a file that did not come, most often since the reader is offline; `file-not-found` one that the server
answered for and does not have, most often since a new version of your site was published while the page was open; `integrity` one that
came and is not the file the directory lists. Where your page's own policy refused it, the message says what to
add to which directive.

What did not load is asked for again, by itself, at the reader's next turn: when they focus or press something in the
playground, or press Run; and once when the browser says that it is online. A model with no element hears Run, `activate()` and `online`. That loads files and runs nothing.
Where a `storage` comes only after the reader has typed, and holds another program, the page asks them which to keep (`state.notKept` is `"conflict"`). Until it comes, `state.notKept` is `"failed"`. Safari does not ask again for a script that another one imports: the reader then reads that the page should be loaded again. After
a package that failed, `ready` is a new promise, so read `pg.ready` again after `state.package` changed. `state.editorError`
says why the editor is not there; the code shows and runs without it.

`state.waiting` is there while a run waits for the package, before anything is known of it; `stop()` ends that wait, and the
run resolves with no output of its own. While the engine loads, `state.download` has the bytes that came and those to come, told at most ten times a second.

## Features

`createModel()` is the same model with no feature in the bundle: the language server's
queries, storage, share links, marks, examples, the remote's consent and cells that build on
cells are features. `createPlayground()` loads each when a page needs it; a bundle of
`createModel()` names the ones it wants, and a bundler drops the rest:

```ts
import { createModel, lspFeature, storageFeature } from "@paidia/core";

const pg = createModel({ language: "ocaml", code });
pg.use(lspFeature).hover(0);
pg.use(storageFeature);
```

What `createPlayground()` gives, and an element holds as `playground`, is a `PlaygroundModel`, by that name in
every package of the framework. It is a `Model`, what `createModel()` gives, with every built-in feature's keys
in its snapshot from the start. So write a function that takes either with `Model`.

`use(feature)` is on both. In a playground it installs a feature you have at hand, in that one, now. For a
feature that each playground of a language or with an option should have, and whose code comes only then, register
it with [`configure({ features })`](#a-sites-own-item-views-controls-and-features).

The features `@paidia/core` exports, each with its API type (`LspApi`, …). `createPlayground()` loads one where the
last column says:

| Name | Export | What | Loaded for a playground |
|---|---|---|---|
| `argv` | `argvFeature` | sends the page's own `argv` and `stdin` with a run | with either, and no `inputs` |
| `autorun` | `autorunFeature` | runs the page's own code once, near the viewport | marked `autorun` |
| `canvas` | `canvasFeature` | a running program draws, and reads the keys and the pointer | whose package can, where the site allows it |
| `cells` | `cellsFeature` | puts the code of the cells it builds on first | with `dependsOn` |
| `checks` | `checksFeature` | what the page's `tests` came to | with `tests` that an output answers |
| `degradations` | `degradationsFeature` | says what the variant that runs lacks | whose best variant does not run here |
| `diff` | `diffFeature` | what changed between a pinned output and a later one | when the reader pins, or a script asks |
| `examples` | `examplesFeature` | the package's examples, for the menu | when the menu or a script asks |
| `follow` | `followFeature` | makes an output again where the cursor rests | whose package has such an output |
| `hints` | `hintsFeature` | an exercise's hints and solution | with either |
| `input` | `inputFeature` | the fields for input, arguments and options | with `inputs` |
| `input-live` | `inputLiveFeature` | a running program asks for a line | whose package can |
| `lsp` | `lspFeature` | the language server: diagnostics and the [queries](#queries-without-a-view) | with the editor `full` |
| `marks` | `marksFeature` | marked, inserted and linked ranges of the code | with `markers`, `bands` or `diff`, or when a script asks |
| `notes` | `notesFeature` | the page's notes, `files` and `afterCode` | with any of them |
| `preload` | `preloadFeature` | gets the language [ready ahead](#ready-ahead-of-the-reader) | with `preload` |
| `remote` | `remoteFeature` | asks the reader before code goes to a remote | that uses one |
| `session` | `sessionFeature` | runs share what earlier ones defined | with `session` |
| `share` | `shareFeature` | a link that carries the code | with `share` |
| `steps` | `stepsFeature` | checks a program step by step | whose package can |
| `storage` | `storageFeature` | keeps the reader's edits ([below](#where-edits-are-kept)) | with `storage` |

They are all of `FeatureApis`, so `await pg.feature("diff")` and `await pg.feature("session")`
type-check. A bare model needs the feature that reads an option by its first run, activation or
attachment: without it, that call rejects with a `TypeError` that names the option and the feature.
`notes`, `afterCode` and `files` need `notesFeature`, `dependsOn` `cellsFeature`, `argv` and `stdin` `argvFeature` or
`inputFeature`, `followDelayMs` `followFeature`; `features` (the site's, by name) needs each of them. What `tests`
came to (`snapshot.checks`) is there with `checksFeature`, and what a `session` holds with `sessionFeature`: the model runs
without either. A bare model's snapshot type has every
built-in feature's keys as optional (`ModelSnapshot`, beside a playground's `PlaygroundSnapshot`):
`pg.snapshot.diagnostics` is there once `use(lspFeature)` installed `lsp`, `undefined` before.
Each is a `Feature<Api>`:
`use()` takes a feature with `install(host)` alone, and the core's own gets what only it may have
from the model, never from a type of this package.

The feature interface (`Feature`, `FeatureHost`) is as stable as the rest of the API from 1.0.0
(semver): a minor release adds members and removes or changes none. Each `FeatureHost` member has
a user among the features above, a site's feature, or a built-in power it gives a site, named in
its comment.

A site's feature may add text after the reader's code, which a run and the language server read
and the editor does not show, and files beside it, told with the document
(`host.document.contribute(() => ({ after, files }))`); a part that does not say that the site or
the reader wrote it (`provenance: "site"`, `"reader"`) is
foreign, and a foreign one needs the reader's press as foreign code does. An editor part's `lines`
marks, numbers, hides and describes lines on the `plain` and `none` rungs (`CodeLines`); a page with its own
static code hands its lines to `attach(host, { lines })`. A feature's snapshot keys are typed by
declaring them on `FeatureSlices`, as its API on `FeatureApis`. The built-in item views read a
feature's frozen API with `ctx.feature(name)`, and name their item to it by `ctx.output`
and the item's `id`. A site's item view (`defineItemView`, below) gets the same but the
package index (`packages`) and `foreign`, a `SiteItemCtx`: `language` (the package that produced the item),
`translator`, `linker`, `output`, the item's actions (`act`) and `feature(name)`, so a view of its
own tags kind calls `ctx.feature("steps")?.inspect(ctx.output, item.id, tag)`.

A feature that hears the worker (`host.engine.on(METHOD.checking, …)`) compares the version it is told with
`host.document.told()`, the one the worker heard last: another one is of a text that is gone. A method has one
handler: the language server's diagnostics are the client's, and a feature reads them in `snapshot.diagnostics`.

An exercise's hints and solution are in `snapshot.hints`: the hints that are open (`shown`), how
many are left (`left`), and `solution`: its `text`, whether it is open (`shown`) and whether it is the
code now (`used`). `feature("hints")` opens them: `next()` and `showSolution(shown)`. `useSolution()`
makes the solution the code, and `undoSolution()` gives back what it replaced while `used`.

What an exercise's tests came to is `snapshot.checks`, `{ ok, passed, total }`, without the skipped ones: `undefined` until every
output that answers tests has run on the code as it is, and again after an edit. `snapshot.states` has `passed`
while `ok`. `run()` leaves those outputs out; `run("check")`, by its id, is Check.

With an output of Run in `live` (`live: ["run"]`), `state.due` lists what runs again at the reader's next pause, and a
run's `by` is `auto`. `await pg.run()` of your own does not begin it: only a call with the reader's press (`by`) does.

`reset()` puts the page's text back, and `undoReset()` what it replaced, while
`snapshot.canUndoReset`: the text with its `provenance`, the reader's input and the stored entry. Setting the code
(`pg.code = …`) ends that, for a page that several readers share. The page's text is the option `code`;
`pg.update({ code })` gives another, for the code and for later resets. `reset()`,
`undoReset()`, `useSolution()` and `undoSolution()` take `{ by }`, the event that caused the call, as
`run()` does: with the reader's press the change is told as theirs. A feature that forgets something
on a reset (`host.onReset`) returns a function that puts it back, and nothing where there was nothing
to forget: a function says that the Reset can be undone. An output shows the result that `seed()` was given for the
page's own code again.

What an earlier run showed stays until a run has something of its own. `output(id)` says so with `earlier: true`:
its items, `code` and `documentHash` are the earlier run's, its `status` and `error` the last one's, and
`isCurrent(id)` is false. The events of a run and its result hold what that run gave alone; those of an item's
button hold the items it adds to as well. A run that a later run
of its output or a Reset replaces ends there: its last event (`final`) and its result say `cancelled`.

A feature that keeps something it made from an option follows a change with
`host.onOptions((changed) => { if (changed.has("solution")) … })`: `changed` names the options that an `update()`
changed, and `host.options()` has their values now.

`state.notKept` and `state.linkFailed` say what becomes of the reader's work: see [below](#when-an-edit-is-not-kept).

## Where edits are kept

`storage` takes `"local"`, `"session"`, `"indexeddb"` or a `ProgramStorage`: an object with `list`, `load`, `save` and
`delete`, and `share` if it can give a link. `@paidia/core` makes three:

- **`browserStorage(name)`** keeps programs in an IndexedDB database of that name. What is still to be saved as the page is
  left waits in `localStorage`, under `paidia:leaving:<name>:<key>`, until the key is loaded or saved next, in any tab.
- **`webStorage({ store, prefix, read, write, renamed })`** keeps them in `localStorage` or another Web Storage, under
  keys and in a format of your own. Take it where your readers' edits are there already: `read` and `write` turn a stored
  text into a program and back, and `renamed` moves an entry from its old key when the new one is first read.
- **`httpStorage(url, { headers, fetch })`** keeps them on your server, by the requests below. `url` ends with a slash. It
  sends the cookies of the page's own origin, and with each request what `headers()` returns.

**Say whose a program is.** A program that a store gives without `provenance: "reader"` counts as a stranger's: it runs
only when the reader presses Run, and your page's `run()` rejects with `foreign-code`. The words `"local"`, `"session"` and
`"indexeddb"` say it themselves; a store that you pass does not, since the framework cannot know who writes to it. Where it
holds this reader's programs alone, say so as they are read. An edit of a stranger's text is saved with
`provenance: "foreign"`, which has to stay, in a format of your own too:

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

**A store of your own** gives each entry a `version`, which `load` and `save` name, and refuses to write over another one than
`expected`. The reader is then asked which to keep. The refusal is a `Conflict`, or any error whose `name` is `Conflict`;
with another error they are told that their changes are not being saved:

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

A version names one text for good: never use it again for another, also after a delete. A store that gives none is asked for
the program before each save, and knows the page's own save by its text. So it has to give back the code as it was saved, but for
line ends and white space at the end, and the `input` as it was saved, or none.

With `httpStorage` your server says it:

```ts
import { createPlayground, httpStorage } from "@paidia/core";

const storage = httpStorage("/api/", { headers: () => ({ "X-CSRF-Token": token }) });
const pg = createPlayground({ language: "python", code, storage, storageKey: "lesson-3" });
```

| Request, below the URL | Your server answers |
|---|---|
| `GET programs?prefix=…&cursor=…` | `{ entries, cursor? }`: each entry a `StorageEntry` (`key`, `updated`, `version?`, `meta?`) |
| `GET programs/<key>` | the `Program` as it was saved, its version as `ETag`; 404 for none |
| `POST programs` | saves the program under a key of its own, and answers the `StorageEntry` |
| `PUT programs/<key>` | saves it, and answers the `StorageEntry`, with the new version as `ETag`; 412 where `If-Match` is not the version of what it holds, or where it holds something and the request says `If-None-Match: *` |
| `DELETE programs/<key>` | 204 |
| `POST programs/<key>/share` | `{ url }`, a link that another reader can open, as a whole address (`https://…`) |

The version is the `ETag`, with its quotes (`"7"`). An answer without that header may name the same string as `version` in
its body, as the entries of the list do. It has to be a strong one: a proxy that compresses may turn it into `W/"7"`, which never
matches an `If-Match`. A server on another origin has to allow the request headers `If-Match` and `If-None-Match` and to
expose `ETag`.

A 412 rejects the save with a `Conflict`: somebody saved a newer version, and it stays. A server that gives no versions is
asked for the program before each save, and two saves at the same moment can still write over each other. A save goes on
when the page is left, unless the programs under way are over 60 kB together. `GET` answers with `provenance: "reader"` for the
reader's own programs, but for one that was saved as `"foreign"`.

### When an edit is not kept

Nothing that the reader typed is lost without a word:

| `pg.state` | What happened | What helps |
|---|---|---|
| `notKept: "failed"` | the store refuses, or does not answer: it is full, blocked, or your server is not reached | it is asked again at the next edit, when the page is shown again and when the browser is online |
| `notKept: "conflict"` | the store holds a program that this page never showed, most often another tab's, and the reader changed theirs | `keepThis()` or `showOther()` of `feature("storage")` |
| `linkFailed: true` | the page was opened by a share link that is damaged, or holds a program of another language | it is gone once the code changes |

Each is absent while all is well. The elements say it in a line below the code; the console has the reason. `load` has to
reject where it could not ask, and to give `undefined` only where there is no program: a store that says "none" after an error
gets written over.

Where another tab saved something and nobody changed the code in this one, this one takes the newer program when it is shown
again. Where both changed it, nothing is written until the reader chooses. Buttons of your own do it so:

```ts
const storage = await pg.feature("storage");
keep.onclick = () => storage.keepThis();
// Puts the other program in the editor. A second press brings the first one back.
show.onclick = (event) => storage.showOther({ by: event });
```

Fields that the reader filled in stay as they are where a newer program comes from a store of your own that names no `input`.

What can still be lost is an edit of the last second before the page is left: if another tab had saved the same program
since this one read it (with `"indexeddb"` the console says so once the program is loaded or saved next), if your server cannot
be reached then, or if the store had not answered once by then.

## Ready ahead of the reader

`await pg.preload("files")` downloads what the next Run would, now; `"engine"` then starts it and
leaves it waiting, told nothing of the document. Both resolve with whether it is ready, `false` where
the page or the browser does not let it, and never reject; Run works either way. The option
`preload` asks for the same behind the page, once it is idle, one playground after the other. What it
costs your visitors and when not to: [sites.md](sites.md#ready-before-the-reader-gets-there).

## Queries without a view

The model keeps the document open on the language server itself (the `editor` option's default
rung, `full`), so no editor or element is needed: `await pg.activate()`
and `const lsp = await pg.feature("lsp")`, then `lsp.hover(at)`, `lsp.complete(at)`,
`lsp.signatureHelp(at)`, `lsp.definition(at)`, `lsp.references(at)`, `lsp.highlights(at)`,
`lsp.foldingRanges()`, `lsp.inlayHints()`, `lsp.codeActions(range)`, `lsp.format()`, `lsp.rename(at, name)`
and `await lsp.diagnosticsSettled()` (the server's diagnostics for the document as it is now).
Positions are in the reader's code. `lsp.format()` changes that code alone, and leaves out the spaces and line breaks
the server would change in the hidden code around it; `lsp.format()`, `lsp.rename()` and a code action that would change
more there do nothing. An item of
`lsp.complete(at)` has `changes`, such as the import its name needs, if the server gives them with the
list: `pg.applyChanges()` makes them with the name.
Its `insertText` is plain text, ready to put in. Where the reader goes on in it, such as between the
brackets of a call, is in `places`: for each the `ranges` in `insertText` (the cursor goes to the
first, the others hold the same text) and the `choices`, if the server gives some. They are in the
order one goes through them, the cursor ends at the last, and an item with nowhere to go on has none. A query asks
only what the server offers (`snapshot.capabilities`, all false until it is ready) and
answers nothing before the engine runs. After a run, the first query starts a server that waits for the
reader to turn to the editor, and waits for it; so a page that lists the server's problems after each run calls
`await lsp.diagnosticsSettled()` then. The editor is a client of the same session; with `editor: "plain"`, `"basic"`
or `"none"` there is no session and the queries answer nothing.

An element that is never shown still answers from its language server
(`snapshot.diagnostics` of the model `await el.ready` gives, `hover(position)` and
`inlayHints()` of its `lsp` feature, the `playground-diagnostics` event); the model's
`insertText(text)` puts text into the editor, a step of its own to undo, and `el.focus({ at: "end" })` focuses it, waiting for
the editor (`state.editorReady`); `--pg-tooltip-bg`, `-fg`, `-border`,
`-font` and `-radius` style its tooltips.

## A page with its own interface

A page that draws its own controls and outputs (a chat, say) uses `chrome="none"`, the editor
alone, with `run()`, `stop()` and the events; `<paidia-output for="p1" output="run">` shows what a
run prints, buttons included. To draw what the page itself holds, give a `<paidia-output>` its items;
no playground need be on the page:

```js
el.addEventListener("playground-items", ({ detail }) => store.save(toStorable(detail)));
// Later, or on another page: the package whose renderers draw it is the snapshot's own.
output.snapshot = await store.load();
output.items = [{ kind: "text/plain", data: "42" }]; // or bare items
```

A playground of yours shows such a result with `pg.seed(snapshot)`, one or a list. It returns a function that takes
them back, but those that a run has replaced.

Buttons of a result that the page gives work only while it is what the playground named by `for` shows now.
`itemsToText(items)` of `@paidia/core/items` gives what a program printed as plain text, and `itemsToMarkdown(items)` a
readable copy of every kind.
Its buttons read the toolbar's logic from `@paidia/core/controls` ([sites.md](sites.md#buttons-controls-and-commands)).

The words around them come from the catalogue: `createTranslator(resolveLanguage(host))` of
`@paidia/core/i18n` gives them in the language of an element of your page, as its own or the nearest `lang` says it, and
`watchLanguage(host, listener)` calls you when that changes, until you call what it returns.

`packageIndex(base)` lists what a playgrounds directory holds, for a menu of languages: `await packageIndex().index()` has each package's
`id`, `name`, `aliases` and outputs, and `await packageIndex().language("ocaml")` one package's manifest. It starts no engine. Without
`base` it reads the site's own directories.

`@paidia/core/items` works on items with no page, under Node too. `checkItem(value)` gives the item, or a text that says what is
wrong with it, and `validateItems(list)` does so for a list; `applyItems(shown, batch)` gives what is shown after a batch, as
`append`, `replace` and `clear` say; `graphSvg(item)` resolves with a graph as an SVG that stands on its own.

`highlight(language, code)` from `@paidia/core/highlight` colours static code as the editor does, with its marks for characters
that turn the letters after them
(link `element/playground.css` and put it in a `.pg-code` element), and `--pg-line-height`,
`--pg-editor-padding-block`, `--pg-editor-padding-inline`, `--pg-editor-bg`,
`--pg-editor-border` and `--pg-editor-gutters` make the editor sit where a static block was.
`highlightRanges(language, code)` gives the same as ranges, for a page's
own editor. A build makes its own from a TextMate grammar, the playgrounds directory's
([fences.md](fences.md#static-html-without-a-plugin)) or another: `new Highlighter([grammar])`
has `toHtml(language, code)` and `tokenize(language, code)`. For `text`, `plaintext`, `txt`, `plain` and an empty name both leave the
code without colours; any other language whose grammar it was not given throws. `escapeHtml(text)` is for the text beside it.

`bindShared()` binds the code and the outputs to a document of Yjs that several people edit
([shared.md](shared.md)). A host with a shared document of another kind listens for `playground-change`,
`playground-items` and `playground-state`, and calls `applyChanges()`, `seed()` and `run()`
(which, as the Run button, produces every output that runs on Run) or sets `code`. The code holds each line break as
one `\n`: a text set with `\r\n` or `\r` reads back with
`\n`, and the offsets of `playground-change` and `applyChanges()` count in that text, so the shared
document holds `\n` too. A page can start the language server on a reader's action
without running anything (`activate()`), pass a run its own parameters
(`run(output, { args })`), keep ranges marked in the editor and every output (the `marks` feature's `mark(ranges)`), and
follow what is linked through `playground-link`.

A Run button of your own, where the code runs on your server ([sandbox.md](sandbox.md#running-on-a-remote)), names that
server while `state.remote.namesHost` is `true`: until the reader's first Run in this playground. `state.remote.host` is the name to
show. `state.remote.status` is `consent` until the reader agreed for the playgrounds of the language, and `idle` while they
agreed and nothing of this playground is there, which is so until they run it or go into its editor.

A question of your own, drawn while `state.remote.status` is `consent` and `asks` says that a press waits, tells a no with
`(await playground.feature("remote")).decline()`. `state.remote.declined` is then `true` until there is a reason to ask again. Until
the reader agrees in this playground, its text and the input typed into it go to your server only as part of one that builds on it (`depends-on`): once they
ran that one or went into its editor, also as they go on typing in this one. A yes in another playground does not change that. How
long a no lasts is in [sandbox.md](sandbox.md#running-on-a-remote). `state.remote.check` says that the question is about checking
the code, and not about running it: a yes to it runs nothing, `namesHost` stays until the first Run, and your own `run()` ends with `remote-consent` until then. A
press of Run through a button that does not name the server asks again, about running; a no to that lasts in this playground until the reader agrees to a run in it.

### Items of your own

What a page gives a `<paidia-output>` counts as foreign: an item of a kind that your own item view draws
([below](#a-sites-own-item-views-controls-and-features)) gets the built-in drawing, since your view may trust what it
is given. For items your site made itself, say so with `provenance`, from the script that sets them:

- **Say `"site"`** where your own code or your build wrote the data: a table of results, a worked example.
- **Do not** where a program printed it, or a reader, another site, a language model or a shared link had a hand in
  it, also when your server stored it in between. If you are not sure, leave it out.

```ts
await customElements.whenDefined("paidia-output");
output.items = [{ kind: "application/vnd.acme.chart+json", data: { points: [1, 4, 9] } }];
output.provenance = "site";                     // after the items, and again for the next ones
```

It is said of the items or the snapshot set last, as the list was then; the next ones are foreign again. Said before the element is defined
it does not count, and the console says so: nobody can tell then which items were there first. All it does is let your item
views draw them: they still get a frozen copy that fits their `schema`, HTML stays in its frame, links stay checked
and nothing runs. No attribute, Markdown, setting or message can say it. A wrapper's component takes it as a prop, for the
`items` or `snapshot` beside it, from the first render on.

Items that a playground made from foreign code, or with a foreign package, say so themselves and stay
foreign whatever you say, also spread into new objects or as the steps of a trace you build, and so does a snapshot that holds one. A copy through JSON keeps that only as the `foreign` of its snapshot: store the
snapshot (`toStorable`), not its bare items.

## An editor of your own

`playground.editorFactory` of a `<paidia-playground>`, and `pg.attach(host, { editor })` for a model of your own, take
a function that makes the editor in `host` and returns what the model needs of it
(`EditorAdapter`). Set the property before the editor is there, best before the element is defined; it is
read when the editor is made. These members are enough:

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

The rest is optional, and the model asks before it calls. `setKeymap` and `setWrap` follow the attributes of these names,
`history` gives the page's Undo and Redo buttons something to do, `markHistory` tells a step back to foreign text from one
of the reader's, and `extend` takes the features' CodeMirror parts. `setPrefix` shows the setup and the prelude; without it a playground
that has either says once on the console that its reader does not see it. What an editor reports decides whose the code
is: [sandbox.md](sandbox.md#programs-from-elsewhere) says what `typed`, `history` and `remote` mean.

## A site's own item views, controls and features

A site adds its own item views, controls and features from its own script, and draws them in
its framework ([elements.md](elements.md#extending)):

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

The framework checks each item with the `schema` and freezes it before the view sees it; an item
that may come from outside the site is never given to one: what foreign code made, and what the page gives a
`<paidia-output>` without [saying that it is the site's](#items-of-your-own). The console names such a kind
once. A script that a server imports too may call `defineItemView` and `defineControl`.
`configure({ features, editorExtensions })` adds a
feature or CodeMirror extensions; a feature's `load()` is the site's own import, and its integrity
is the site's, as for any script of the page. A feature loads where its conditions say:
`when: { option, manifest, placement }`, each a function of the same frozen facts a built-in
feature reads (the options as plain data, the playground's attributes, the manifest, where it
sits), and `createPlayground({ features: ["acme.mark"] })` loads the ones a script names.

A feature that fails does not stop the playground. What one of its functions throws is reported as an uncaught
error is (`window`'s `error` event, and the console) with the feature's name, and the playground goes on as if the
function had given nothing. A `hold` that throws holds the start back, and a run does not start without what a
`document.contribute` or a `run.beforeRun` that throws was to give. An `install` that throws leaves
nothing behind: `use()` throws its error, and a feature that the page's options asked for is reported once. The same
holds for a listener and for a control's press.

A control of the site's own is `defineControl()` of
`@paidia/core/controls`. The Markdown plugins' `allow` says which
fence options content may use ([fences.md](fences.md)). `paidia site --modules` and `paidia check --modules`
print the modules a playground loads and their sizes.
