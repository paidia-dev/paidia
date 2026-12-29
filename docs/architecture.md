# Architecture

For a contributor or a coding agent: how the framework is built today. Start with [The picture](#the-picture), then go to what you need:

| You want to | Read |
|---|---|
| add a button, an attribute, an output's kind, a text | [The tables](#the-tables): which file, and what a row is |
| know what a file may import | [The layers](#the-layers), then [The walls](#the-walls) |
| change what reaches a worker | [The kernel's wall](#the-kernels-wall) |
| follow an engine from the press to its end | [An engine's life](#an-engines-life) |
| know which code a page downloads, and when | [How a page loads](#how-a-page-loads) |
| make your first change | [CONTRIBUTING.md](../CONTRIBUTING.md) |

This page states what holds. The decisions keep the history and the reasons at length: each is a file in `docs/decisions/`, listed in
[plan.md](plan.md), and a number such as D111 names one. A file's header comment says what that file holds.

## The picture

A page holds playgrounds. Each is an element (`<paidia-playground>`) over a **model** (the code,
its hidden parts, its outputs, its state). The model reaches a language's **engine** through a
**connection** that the **kernel** hands out. The engine runs the package's **workers** in a
**sandbox frame**: an `<iframe sandbox="allow-scripts">` on an opaque origin, with no network
(D5, D109). The workers speak the Language Server Protocol and the `playground/*` methods
([protocol.md](protocol.md)). One engine serves every playground of a language on the page, per
base, scope, remote, choice of variants and provenance (D63, D105, D111, D160). A site may run some
workers on a remote it operates instead (D71, D93).

```
page script ─ element ─ view ─ model (core) + features
                                  │  connection (kernel/index.ts)
                                  ▼
                               kernel ── frame (sandboxed) ── workers
                                  └── remote (wire) ── jailed workers
```

## An engine's life

A playground that opens a connection holds the engine, and lets it go when it leaves the page. The registry
drops an engine 30 s after the last of them left. It drops it at once when the site has made its sandbox
stricter since: such an engine is given to nobody new (D226). Until the first start there is only a handle, which
keeps the documents and the handlers.

1. **A start.** Admission is asked first, in the same turn as the press. Then the page's settings
   freeze, and the engine's code loads.
2. **Placement.** Each worker goes to the site's remote or stays here; here, the first variant runs whose
   requirements and probes hold.
3. **`loading`:** the files come and are checked. **`starting`:** a frame opens, says its policy, and is
   given the files. **`ready`:** each worker has said that it runs.
4. **A role that comes later** (the language server) joins the running workers; the state stays `ready`.
5. **A fault or a limit** ends the generation, which is the workers of one start, and every wait with it.
   - **The runs under way fail,** and nothing sends them again. One whose worker crashed fails with what the worker said
     (`worker-failed`), one whose remote went away with the remote's error, one that another request's limit ended with
     `engine-restarted`.
   - **The state is `restarting`,** and a new generation gets `initialize` and the open documents. A worker that crashed at a
     document's text is started without that text, and the runs that waited are sent again (D233).
   - **After three faults** with less than two minutes of running between them the state is `failed`, until the next run asks.
   - **The restart keeps the frame if it answers.** A frame whose process ended gets a new one. It is asked before a run goes to
     it, and every few seconds while one is under way (D231).
   - **A run that the reader stopped** ends the generation too, and is no fault.
6. **A remote that takes a worker away for now** (a deploy, no room) is asked for it by the restart of
   step 5, at once. A worker that this did not bring back and that runs only there is asked for once more
   by the page, after the time the remote named last. That attempt runs nothing (D226).
7. **`idle`** again when the page closes it. What was kept for the engine goes with it.

What a package's preload fetched or started before step 1 is not seen outside until then.

## The layers

Each is a directory of `packages/`. "Imports" is what it may import from this repository;
`biome.json` enforces it with `noRestrictedImports` (an error, no exemption), and the next
section lists the narrower walls. A layer with no rule of its own keeps only the walls.

| Layer | What it is | Imports | Decision |
|---|---|---|---|
| `protocol` | the manifest, JSON-RPC, the table of methods, item kinds, the schema library; published as `@paidia/protocol` | nothing | D77, D132, D133 |
| `worker` | `serve()` and `stdioEndpoint()`, for a worker written in TypeScript; `@paidia/worker` | `protocol` | D77 |
| `data` | pure data over the protocol, no DOM: fences, snapshots, items as Markdown and HTML, the catalogue, the attribute table; `@paidia/data` | `protocol` | D132, D139 |
| `sandbox` | the security switches, a directory each, with their rules, page sides and Node sides | `protocol` (`switch.ts` also the types the kernel lends a switch) | D119, D134 |
| `frame` | the sandbox frame's script, the worker's world, the renderer frame | `protocol`, `sandbox/frame/policy.ts`, `sandbox/network/policy.ts` | D5, D6, D13 |
| `kernel` | the page's side of the sandbox: settings, the package index, engines, frames, admission, connections, the one HTML sink | `protocol`, `data`, `frame`, `sandbox`; never the model, the editor, the highlighter or the view | D108, D111 |
| `core` | the model, its features, the editor, the highlighter, the controls as data, translations | `protocol`, `data`, the kernel's entry | D108, D117, D137 |
| `view` | the plain-DOM views: toolbar, panes, items, regions | `protocol`, `data`, the kernel's entry, `core` | D118, D126, D140 |
| `element` | the custom elements (shells and implementations), `upgrade()`, the builds, the loader | `protocol`, `data`, the kernel's entry, `core`, `view` | D69, D110, D135 |
| `adapters/<framework>` | the wrappers for React, Preact, Vue, Svelte, Solid and Angular | its framework, `element/generated/`, its own `generated/` (with a copy of `adapters/shared/`), `@paidia/core/element`, `@paidia/core/element/define`, `@paidia/core/loader` | D87, D89, D127, D219 |
| `remote` | the supervisor that runs a site's engines in jails; AGPL-3.0-or-later | no rule of its own (today `protocol`, `serve` and the command table of `build`) | D71, D73 |
| `build` | the Node-side tools and the `paidia` command | no rule of its own | D68, D82 |

The other directories are tools and integrations on top: `astro`, `markdown` (the remark,
rehype, markdown-it and Vite plugins), `static` (HTML without a DOM, on `data`), `headers`,
`serve`, `themes`, `testing`, `conformance`. Framework code (React, Vue, …) is only in
`packages/adapters/<name>` (D78, D118, D127): no other layer imports a framework.

Why the order:

- A language package depends on `protocol` and `worker` alone, so a change to the UI leaves its build and its cache entry as they
  were (D77).
- `protocol`, `data` and `worker` know no DOM node, so they run anywhere.
- The page sides of `sandbox`, the kernel and the model take the nodes they have to see (whose box is near the viewport, which
  control was pressed), never the custom element.

## The walls

Narrower rules inside the layers, each an error of `biome.json` or of a GritQL rule in
`biome-plugins/`:

- **The kernel's entry.** Code outside `packages/kernel` imports only `kernel/index.ts`; the
  conformance kit and `@paidia/core/testing/node` also `kernel/node.ts`, which no browser chunk
  holds (D111).
- **The model's record.** Outside `packages/core/model`, code imports only its `model.ts`,
  `feature.ts`, `events.ts` and `types.ts`; a feature (`core/features/`) also `core-port.ts`
  (and `cells.ts`, `linked-files.ts` and `needed.ts` also `source.ts`). A feature reaches the model through `FeatureHost` and
  `CorePort`, never its internals (D137).
- **Methods by row.** No `case`, `===` or `switch` on a method's name in `kernel`, `core` or
  `worker`: code compares the row object (`no-method-compare.grit`, D133).
- **One parse.** The kernel parses a worker's message once, in the router
  (`no-message-parse.grit`, D133).
- **Checked files.** `core` and `view` fetch a file of a package with the kernel's `packageFile`, which checks
  its hash (`no-bare-fetch.grit`, D51).
- **Commands by table.** `element` and `view` compare no command string; the control table
  decides what a command presses (`no-command-compare.grit`, D137).
- **One HTML sink.** No `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write` or
  `srcdoc` outside `kernel/html.ts` and the frame (`no-html-sink.grit`, D111, D122).
- **No literal text in the view.** A text a reader meets is a key of the catalogue, never a
  literal or a key built from strings (`no-literal-text.grit`, `no-built-key.grit`, D136).
- **Chunks only from a `load`.** An `import()` is the value of a `load` property with a literal
  path (`import-in-load.grit`, `no-computed-import.grit`, D135).
- **A `Why` in one place.** Only `makeWhy` of `core/model/document.ts` makes one
  (`no-why.grit`, D137).
- **One copy helper.** An object that inherits nothing comes from `own` of
  `protocol/freeze.ts` (`no-second-copy.grit`, D134).
- **Plain imports.** A path climbs only at its start and names its extension
  (`no-crooked-import.grit`); code imports no test (`no-test-import.grit`); an editor part
  changes its own compartment, never the whole configuration (`no-full-reconfigure.grit`, D138).
- **Awaited properties.** A test awaits or returns `fc.assert`, whose failure is a rejection
  (`no-floating-property.grit`, D157). Vitest fails a run on an unhandled rejection.

## The kernel's wall

The kernel decides what reaches a worker. Seven rules hold, each with its test:

1. **A method is its row.** The kernel looks a row up by identity in its own table
   (`protocol/methods.ts`) and refuses anything else, a row made by page code too.
2. **Some rows are the kernel's.** Document sync and `initialize` are refused from `call` and
   `tell`; text reaches a worker only through `sync()`, which admits what it sends.
3. **Admission is inside the call.** It runs in the connection, synchronously, before the first
   `await` (`kernel/admit.ts`). For a foreign document (a share link, another user's text), a
   row that admits a check or a run needs the reader's event (`kernel/reader.ts`) or a recorded
   hash. The admitted hash covers the text a run evaluates: the document, a text the run sends
   in its place, and the files beside the code.
4. **A connection speaks only of its own document.**
5. **A worker's message is checked first.** The peer validates it against its row's schema
   before any handler runs; a host feature is named at `initialize` only if a handler serves it.
6. **Facts are eager.** Direction, role, sender, admission class, limits and schemas are in
   `protocol`, imported by the kernel; a lazy chunk brings handlers only. A row's schema is
   real, or its result is `deferred` (read only through `validate(schema)`). Rows and schemas
   are deep-frozen. `tell` refuses a row whose `admits` is not `"none"`.
7. **One bound, one parse.** A message is bounded and parsed once, in the router
   (`kernel/router.ts`); strings stay at the frame and the socket.

**What a site's feature is not given.** It can do what a built-in one does, but for the members of `CorePort`. That is the second argument of a built-in feature's
`install` (`core/model/core-port.ts`), and no package entry exports it. A new member there is read a second time for security.

| Member | Why it is not a site's |
|---|---|
| `server`, `sync` | They start the language server and send it the document: admission is the kernel's |
| `remote` | It takes the reader's consent to send code to the remote |
| `autorun` | It runs with no press |
| `shows` | A run of what a check has reached goes to the site's remote also where the reader agreed to checks alone: of an output that follows the cursor, without the input fields. Only `steps` and `follow` have such runs |
| `hold` | It gets the press itself; a site's `host.hold` gets what kind of start it is |
| `canvas` | It gets the run's canvas from the kernel |
| `source`, `loadStored`, `fallback`, `replace` | They say who wrote the code, on which admission decides |
| `says` | It says that the reader's work is not kept, or not all there, as `state.notKept`, `state.linkFailed`, `state.linkWaits` and `state.exampleFailed` do, and that an example's files are on their way. Only `storage`, `share` and `examples` know. A site's feature has `host.state` for a word of its own |
| `opened`, `reopen`, `onOpened`, `edit`, `openKept` | They say which program the code is, the playground's own or an example, and with it which hidden parts and files go with it and what a link and the store keep (D263). Only `examples`, `storage` and `share` ask. A site's feature hears each change with `host.document.onCode()` |
| `onNamed` | What an `update()` says of the page's options, also where it changes nothing: an open example may have the same in their place. Only `examples` lays such options; a site's feature has `host.onOptions()` |
| `edited` | Whether the code as it is came from an edit in the editor, and nobody set it since. Only `storage` asks, as it arrives, to keep what the reader typed before; a site's feature hears each change with `host.document.onCode()` |
| `published` | The states that a build wrote for the page's code. Only `steps` reads them; `Model.publish()` gives them |
| `engineId` | Which engine it is, to tell whether two playgrounds share one. Only `session` needs it, and a number that a restart does not change says less than it seems to |
| `onMove` | Before and after the playground goes to another engine. Only `session` has something to say to the engine it leaves; a site's feature hears of a start with `host.engine.onReady()` |
| `onSlept` | The site's remote ended a worker that nobody used, and what it remembered is gone. Only `session` keeps something there; the reader sees it in `state.remote` |
| `mayGo`, `turned` | Whether the playground's text may go where its worker runs, and whether the site's own run of it may: on the site's remote both wait for the reader. Only `session` and `input-live` ask; a site's feature reads `state.remote` |
| `prepare` | `model.preload()` with when to ask again, for the page's own queue |
| `activateFor` | `model.activate()` for a step: the question for the site's remote is about the worker that steps, and its button does the step. Only `steps` needs it |
| `beforeRun`, `runFor`, `asks`, `held` | A run that holds back what runs for it once the reader's press was for another program (D230), and what Reset runs again, or keeps until the reader answers the question for the site's remote (D249). Only `session` and `linked-files` run something first; a site's feature has `host.run.beforeRun` |
| `follow` | What the playground is built on has a new result: an output that `live` names, and that the reader ran here before, runs again (D262). Only `cells` knows of the others; a site's feature calls `model.run()` |
| `ran` | Whether an output's last run was the playground's own, on the code as it is, whatever the output still shows. Only `follow` and `steps` ask, to produce it again; `isCurrent()` says it of a run's event |
| `seedAt` | `model.seed()` for the outputs as they stand at a step of the published states: no result of the page's code as a whole, so a Reset does not bring it back. Only `steps` has such states |
| `renew` | The new result of an output that follows the code, once what it is sent beside the text changed. A site's feature calls `outputs.invalidate()` and `model.run()` |
| `params`, `changeParams` | What the reader set of an output's parameters (D255), which the model weighs with the page's `args`. Only `input` has fields for them; a site's feature sets `args` with `model.update()` |

None of the last fifteen rows is a matter of security. Each can become public once a site needs it, while a
public member is a promise from 1.0.0 on.

A feature's `host.engine.call` makes the `Why` itself and refuses a row that admits a run: a feature runs an
output through `host.model.run()` (D115, D137, D150).

### The settings

`configure()` takes a closed list of keys (`kernel/config.ts`) and throws a `TypeError` for
another. What decides where code runs (`sandbox`, `remotes`, `sources`, `base`, `frames`,
`frameDocument`, `integrity`, `variants`) freezes at the first admitted start, before the engine's code
loads (D105, D141). The default sandbox
is D109's table; a site lowers it only through `configure({ sandbox })` and the matching build
flag ([sandbox.md](sandbox.md), `.claude/rules/switches.md`).

## The tables

**A feature adds rows. It never adds a branch to the code that reads a table.** Read a table's row type and two of its rows before you
add one, and put yours where the table's order says.

| A feature adds | Table | File | Decision |
|---|---|---|---|
| a method between worker and host | `METHOD`, a row with its schemas | `packages/protocol/methods.ts` | D133 |
| a question to a language server | a row of `METHOD`, and one of `QUERIES` with its answer and the capability | `packages/protocol/queries.ts` | D215 |
| a handler for a worker's method | `host.engine.on(row, handler)`, installed before the first start | the feature | D137 |
| an item kind | its schema in `KINDS` | `packages/protocol/outputs.ts` | D126 |
| a feature of the model | a row of `FEATURES`, with `when` and `load` | `packages/core/features/table.ts` | D117, D137 |
| a button or a command | a control in `CONTROLS` (`name`, `key`, `load`); pressed by `command="--<name>"` | `packages/core/controls/builtin.ts` | D116, D137 |
| an option of a playground | a row of `OPTIONS`, with its schema and the features that read it | `packages/core/options.ts` | D220 |
| an attribute | a row of `ATTRIBUTES`, with `content` for what page content may set | `packages/data/attributes.ts` | D139 |
| something drawn beside the code | a row of `REGIONS` | `packages/view/regions.ts` | D140 |
| a view of an item kind | a row of `ITEM_VIEWS` | `packages/view/items/table.ts` | D126, D140 |
| something in the editor | `host.editor.part({ codemirror, lines })` | `packages/core/model/feature.ts` | D138 |
| text in the document a worker sees | `host.document.contribute()` | `packages/core/model/feature.ts` | D137 |
| an event or a state | `host.emit(name, detail)`, `host.state(name, holds)` | `packages/core/model/feature.ts` | D137 |
| a text a reader meets | a key of the English catalogue, with its note | `packages/data/messages.ts`, `messages-base.ts` | D103, D136 |
| a security setting | a switch directory, in `RULES` and `SWITCHES` (the author's approval first) | `packages/sandbox/rules.ts`, `index.ts` | D119, D134 |
| a lazy module | the `load` of its row, and a row of `MODULES` | `packages/element/modules.ts` | D108, D135 |

A site adds the same kinds of things from its own script, through public functions:
`configure({ features, editorExtensions })`, `defineControl()` and `defineItemView()` (D124).

### A switch of the sandbox

Each switch of the `sandbox` setting ([sandbox.md](sandbox.md#the-sandbox-setting)) is a directory of `packages/sandbox/`: its
rules (in `define.js`, so `configure()` throws at the call), its page side, what the build writes and `paidia verify` checks,
and a table of what a hostile program must not reach, run in three browsers (the escape tables of `network` and
`renderers` with full headers and none). The page side is a chunk loaded through the loader's guard, only for a value that needs
it, and an engine does not start if its chunk fails to load:

| Switch | Its page side loads |
|---|---|
| `network`, `renderers` | before an engine |
| `markup` | at the first Markdown answer |
| `autorun`, whose default `"marked"` needs it | at the first playground that carries the mark |
| `canvas` | at the first program that asks for one |

## How a page loads

1. **The first script.** A page loads `define.js`: by a script tag from its built directory, from
   a bundle (`@paidia/core/element/define`), or from a CDN through `embed.js` or `defineFrom()` of
   `@paidia/core/loader`. It defines the elements as small **shells** (`element/shell.ts`) and
   holds `configure()`, the switches' rules and the attribute table. Two copies on one page
   refuse to start (D135).
2. **Phases.** Every module a page can download is a row of `MODULES` with its phase: `parse`
   (with the first script), `near` (its element comes within one viewport of the visible area),
   `mount` (the view draws), `edit` (the editor is made), `active` (Run or Activate), `item` (the
   first item of its kind), `use` (the first call or press that needs it). `load="idle"`,
   `"click"` or `"eager"` move `near` (D110). A page that uses a feature pays for it; one that
   does not loads none of it (D107).
3. **Chunks.** The bundler makes the chunks from the `import()`s of the `load` properties. The
   build runs it twice: the second run puts together the modules that the same rows load, by
   `needs` (`element/groups.ts`, D135). `docs/modules.md` prints the table; `docs/sizes.md` the
   bytes (D131).
4. **The loader.** A built directory's `chunks.json` holds the SHA-384 of every file. From a CDN
   the page loads `cdn/mapped/`, the same chunks written by `element/pinned.ts`: modules import
   each other by `@paidia/core/cdn/mapped/<file>`, which the page's import map resolves, and every
   `import()` is behind a guard that the loader installs. The loader checks the map, then loads
   each module as a script with its hash, imports first, so each chunk is checked before it runs,
   whatever a CDN redirects; the build fails for an `import()` that is not guarded
   (`element/loader.ts`, D88, D151). `cdn/element/`, for a page's own origin, has neither.
   A pack (D251) carries the files of `cdn/mapped/` in one classic script, `cdn/pack.js`, which makes a `blob:`
   module of each and inserts the import map that finds them.
5. **The engine.** The package index (`index.json`, a package's manifest, its grammar as data) loads
   when a playground needs its language (`kernel/package-index.ts`). Until the first start the page
   holds the engine's handle (`kernel/engine/handle.ts`): Run's download, the documents' text,
   the handlers. On the reader's Run or Activate, once admitted, the engine's code loads as one
   chunk (`kernel/engine/start.ts`, D141; the pointer or the focus on Run fetches it a little
   earlier), the kernel opens the frame document of the elements' own release (never a
   package's), and starts the workers by role: `outputs` for a run, `lsp` for the language server
   (D113), which joins once the reader turns to the editor where it has a worker of its own (D178).
   Nothing runs without the reader's action unless the page marks a playground `autorun`
   (D123). Where the site sets `preload`, the handle downloads the package behind the page, or starts
   an engine that waits and is told nothing (`kernel/engine/early.ts`, a chunk of its own, D175).

## A language package

A package is a directory: a manifest, a TextMate grammar and one or more workers with their
files. The build assembles it (`packages/build/assemble.ts`), checks
it with the conformance kit (`packages/conformance`), and puts every package of a site in one
directory with an `index.json`, the frame documents and the files by hash
(`packages/build/site.ts`, D68). [guide.md](guide.md) is the route for a language's author;
[protocol.md](protocol.md) the contract.

## The build and the checks

- **Nix.** The flake (`flake.nix`, `modules/`) builds every package, the npm packages, the
  templates and the checks. The files directly in `modules/` need only nixpkgs and flake-parts;
  `modules/dev/` and `modules/templates/` are the partition with inputs of its own
  (`nix/inputs/`, D70). A template is built from its own `flake.nix`, as a copy of it is (D212).
- **`check`** runs every flake check: lint and types, the unit tests, the browser tests in
  three browsers side by side (D146), the sandbox's goldens, the licences, the sizes report, and
  `doc-paths`, which fails for a path or a link in the documents that leads nowhere (D144).
- **Printed files** come from the code by a command and are never edited by hand
  (`.claude/rules/printed.md` lists them, each with its source and its command).

## Where to go next

- `AGENTS.md`: the hard rules, the layout, the commands.
- `.claude/rules/`: the conventions of each area; `AGENTS.md` lists them ("Rules by area").
- `CONTRIBUTING.md`: a first change with its test, the checks, the licences by part and the sign-off.
