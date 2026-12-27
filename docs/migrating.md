# Migrating

What each change that breaks something asks of a site, a language package or a remote. Each section uses the names of
its day: if a name under *Now* is not there, search this page for it.

## A store says which version it has (D246)

| Before | Now | `sed` |
|---|---|---|
| `save(key, program, expected)` of a `ProgramStorage` of your own was called without `expected` | `expected` is the version that `load` or `save` gave last, or `null` where the page found no program: reject with a `Conflict` (`@paidia/core`), or an error of that `name`, where the store holds another. A store that gives no `version` is asked before each save | none |
| `load` could give `undefined` for a program it failed to read | it rejects: `undefined` means that there is none, and the next edit is saved | none |
| the server of `httpStorage` got no `If-Match` from a playground | it gets `If-Match` with the version, or `If-None-Match: *` for a new program, and answers 412 where that is not so. The version is the `ETag`, before a `version` in the body | none |
| the edits of a page opened with `?utm_source=…` and the like had a key of their own | they are kept under the page's address without it | none |

## A language's checks see what a page sees (D85)

| Before | Now | `sed` |
|---|---|---|
| `startPackage` and `paidia check` sent `initialize` with no capability but the playground's | they send a page's: a server that reads them may answer with a snippet, Markdown or a `LocationLink`, as it does on a page, and a check of the answer expects that | none |

## No two files beside the code are one place on a disk (D179)

| Before | Now | `sed` |
|---|---|---|
| a manifest whose example, or whose `project`, had the files `a` and `a/b` was taken | it is refused, with both names: no disk holds both | none |
| so was one whose example had `a` and `./a`, or a file named `.` or `a/` | it is refused, with the names | none |
| of a playground's option `files` (or its `<template data-file>`s), a file whose name is no relative path, and the second of two with one name, was left out without a word | a run is refused, and says which name: take the file out or give it another name | none |

## Compressed files are served without being asked for (D68)

| Before | Now | `sed` |
|---|---|---|
| `paidia serve --precompressed`, `serveDirectory(dir, { precompressed: true })` | neither: a directory built with `--precompress` says so in its `headers.json`, and the server follows it | `sed -i -E '/paidia serve/s/ --precompressed//'` |

## What a press says to a screen reader (D172, D185)

| Before | Now | `sed` |
|---|---|---|
| the message key `solutionUsed` | `codeReplaced`: also said after the reader chose an example, so your words name neither | `s/solutionUsed/codeReplaced/g` |
| your button in a `<paidia-control>` was `disabled` whenever the control was, and lost the focus | while it has the focus it is `aria-disabled="true"` and its press does nothing; `disabled` follows once the focus has left. A sheet or a test that looks at `disabled` looks at both | none |

## Commands that run the code on a remote (D248)

For a package whose `remote` has `exec`.

| Before | Now | `sed` |
|---|---|---|
| the column in a step's `file:line:column:` counted UTF-16 units | it counts bytes, as most compilers do; for a tool that counts UTF-16 units: `diagnostics = { unit = "utf-16"; }` | none |
| what a run left in the working directory was there for the next | each run has a new directory; a tool's cache goes to a place that `env` names, such as `/tmp/my-language` | none |
| `serves` with `lsp` beside `outputs` did nothing | it needs `check = "<step>"`, whose errors then show before Run, or the package is refused | none |
| `remote` ignored a name that it did not know, and a worker that the source lacks | both are errors, as in the file of `--native` | none |

## The site's attributes in `renderStatic`

| Before | Now | `sed` |
|---|---|---|
| `renderStatic({ …, attributes: { chrome: "none" } })`: an attribute of the site's own in the first argument was left out of the HTML | a `TypeError`: it goes into the second, `{ attributes: { chrome: "none" } }` | none |

## The options of the Vite plugin and the Astro integration

| Before | Now | `sed` |
|---|---|---|
| an option that `@paidia/core/vite` or `@paidia/astro` does not have (a misspelt `base`) was passed over | a `TypeError` that names the options there are | none |
| a `dir` that is no directory failed at the end of `vite build` | it fails before anything is bundled | none |
| a bundled page of a site whose playgrounds are not at `/paidia/` had to call `configure({ base })` | the plugin and the integration tell it; the call still wins | none |

## The examples are checked by their hashes (D51)

| Before | Now | `sed` |
|---|---|---|
| `examples[].stdin` of a built `manifest.json`: a path | `{ path, hash }`, and `examples[].hash` beside `path`. `source.json` stays as it is | none: a script that reads a manifest takes `stdin.path` |
| a pinned directory built before: its examples and project files loaded unchecked | the page refuses those with no hash in the manifest: build the package again. With no pin they load | none |

## The licences of a built directory (D235)

| Before | Now | `sed` |
|---|---|---|
| `paidia site --element <dir>`, `assembleSite({ element })`: a directory with `element/` and `chunks/` | it also holds `licenses.md`, `LICENSE-MIT.txt` and `LICENSE-APACHE.txt`, as the npm package's `cdn/` does, or the build fails: copy `cdn/` whole | none |

## Each public name is in a document (D150)

What the framework's own code alone used is no longer exported.

| Before | Now | `sed` |
|---|---|---|
| `encodeProgram`, `decodeProgram`, `splitArgv`, `defaultBase`, `noStorage` of `@paidia/core` | gone: a playground's `share` makes and reads the links, `argv` is a list in a script (a shell-like text in the attribute), and the option `storage` left out keeps nothing | none |
| `Cells` of `@paidia/core` could be made with `new` | a type alone: cells of a page find each other by their `id` | none |
| `defineWith(base, table)`, `catalogueOf` of `@paidia/core/loader` | `defineFrom(base, { integrity })` | none |
| `highlighterOf(entry)` of `@paidia/core/highlight` | `highlight(language, code)` and `highlightRanges(language, code)`, or a `Highlighter` of your own | none |
| `clearLocales`, `directionOf`, `ensureLocale`, `formatMessage`, `isMessageKey`, `localeChain`, `onLocales`, `registeredLocales`, `sameLanguage` and the type `KeyOf` of `@paidia/core/i18n` | `createTranslator(language)`: `t(key, values)`, `t.dir`, `t.locale`; `KeyOf<K>` is `MessageKey<K>` | none |
| `ACKNOWLEDGED_MS`, `INDICATOR_DELAY_MS`, `INDICATOR_MINIMUM_MS`, `NO_ACTIVITY`, `controlNamed`, `controlNames`, `controlSnapshot`, `createHold`, `formatBytes`, `formatSeconds`, `isBuiltIn`, `keyOf`, `keyed`, `onKeyed`, `outputActivity`, `playgroundActivity`, `playgroundFailure`, `runningStatus` of `@paidia/core/controls` | `control(pg, name)` and its `state()`; `playgroundStatus(pg)` and `failureText(snapshot)` for the words; a translator's `bytes()` and `duration()` | none |
| `HOSTS`, `SERVER_FILES`, `TRUSTED_TYPES_POLICIES`, `DENY_ALL_FEATURES`, `cdnAdditions`, `headerFiles`, `headersData`, `normaliseBase`, `pageAdditions`, `patternMatches`, `trustedTypesAdditions`, `toApache`, `toCaddy`, `toHeadersFile`, `toJson`, `toNginx` of `@paidia/core/headers` | `renderFor(host, data, options)` writes a host's file, `data.page` has the additions to a page's policy, and `paidia headers` prints the rest (`--cdn`, `--trusted-types`, `--json`) | none |
| `contentType` of `@paidia/core/serve`, `requestsOf` of `/testing`, `titledIn`, `templateJson`, `Declarations` and `Titles` of `/static` | gone; a test server's `requests()` gives what was asked of it | none |
| `importMap` of `@paidia/core/build` | `paidia headers --importmap` | none |
| `discover`, `roleOf`, `judgeCell`, `judgeTemplate`, `judgeGapTemplate`, `judgeSolution` of `@paidia/core/exercises` | `checkExercises(package, directory)` | none |
| of `@paidia/protocol`: the wire to a remote (`REMOTE_PROTOCOL`, `REMOTE_SUBPROTOCOL`, `CloseCodes`, `closeReason`, …), the makers and tests of a JSON-RPC message (`request`, `notification`, `success`, `failure`, `parseMessage`, `isRequest`, …), `is`, `HOST_FEATURES`, `WORKER_FEATURES`, `CHECKER_FAILED` | `@paidia/worker` has a server and an endpoint; a remote of your own reads `docs/protocol.md` §8 and `schemas/`; `is(schema, value)` is `validate(schema, value).ok` | none |
| the types `WorkerDecl`, `RemoteDecl`, `ProjectDecl`, `FileEntry`, `PartEntry`, `Encoding`, `Requirement`, `OutputOption`, `Takes` of `@paidia/protocol` | the part of the type that has it. With `Worker` for `Manifest["workers"][number]` (it was `WorkerDecl`) and `File` for `Variant["files"][number]` (`FileEntry`): `NonNullable<Worker["remote"]>`, `NonNullable<Manifest["project"]>`, `NonNullable<File["parts"]>[number]`, `NonNullable<File["encoding"]>`, `"threads"`, `NonNullable<OutputDecl["options"]>[number]`, `NonNullable<OutputDecl["takes"]>[number]` | none |
| the types `Tag` and `TaggedText` of `@paidia/protocol` | `NonNullable<Item["tags"]>[number]` and `Goal["conclusion"]` | none |
| the types `HostFeature`, `WorkerFeature`, `ClientCapability`, `ServerCapability`, `CompiledGrammar`, `KernelMethod` of `@paidia/protocol` | gone: `docs/protocol.md` §4.1 has the features and the capabilities, `Method` is the type of a method, and `paidia package` writes the compiled grammar | none |
| the types of the messages that went with their makers: `Id`, `Message`, `RequestMessage`, `NotificationMessage`, `ResponseMessage`, `ResponseError`, and `Hello`, `Welcome`, `Queued`, `Info`, `RemoteSpec`, `LimitsDecl` of the wire to a remote, all of `@paidia/protocol` | types of your own: `docs/protocol.md` has the messages, §8 those of a remote | none |
| the types that only those functions took or gave: `Check`, `LoadedSite`, `ImportMap` of `@paidia/core/build`, `Activity`, `Hold`, `KeyedControl` of `/controls`, `Answer`, `Found` of `/exercises`, `CdnOptions`, `DataOptions`, `PageOptions` of `/headers`, `CatalogueSource` of `/i18n`, `Asset`, `ChunkEntry`, `ChunkTable` of `/loader` | gone with them: see the row of the subpath. `verifySite()` gives `Finding`s | none |

## The wrappers follow their frameworks (D219)

| Before | Now | `sed` |
|---|---|---|
| React, Preact: `const ref = useRef(null)`, `const playground = useElementPlayground(ref)` | `const [playground, ref] = useElementPlayground()`: it follows the element when that comes, goes or gets another model | none |
| Preact, Solid: `onChange(value, detail)` at each edit | `onInput(value, detail)`; `onChange(value, event)` is called once the reader leaves the editor. React's `onChange` stays each edit | `onChange=` to `onInput=` on a `<Playground>` |
| Vue: `@change(value, detail)`; Svelte: `onchange(value, detail)` | `@input(value, detail)`, `oninput(value, detail)`; `change` is as above. `v-model` and `bind:value` stay | `@change=` to `@input=`, `onchange=` to `oninput=` |
| Svelte: `let element = $state(null)` for `bind:element` | `let element = $state<PaidiaPlaygroundElement>()`: a bound `null` is `undefined` once the element goes | none |
| only the reader's edits were told | also a script's `reset()` and `insertText()` (`by: "site"`), and a text from a link or a store and another person's edit (`by: "foreign"`) | none: compare `detail.by` where you count the reader's edits alone |
| a prop set back to `undefined` left the last value on the element, `null` cleared it | both give the default back | none |
| `HostProps` of `@paidia/react`, `/preact` and `/solid` | gone: the components' props extend the framework's `HTMLAttributes` | none |
| `editor`, `load`, `chrome`, `start`, `keymap`, `storage`, `preload` and `layout` took any `string` in types | the words they know; a control's `name` a built-in's, or any with a dot | none: type a variable with the prop's type, such as `PlaygroundProps["editor"]` |
| `playground-bind` with `{ playground: null }` | `undefined`; `<paidia-playground>` fires it too, so a listener on an ancestor hears it: look at `event.target` | none |
| `element.value = text` did nothing for one of the last 32 texts that the element had told of | it is applied. A page with no wrapper that writes back what `playground-change` told it, later than the event, writes only a text that the event did not tell | none |

## What the reader asked for is their change (D192)

| Before | Now | `sed` |
|---|---|---|
| `by` of `playground-change` was `"site"` for an example the reader chose, Format, a rename, a fix and `applyChanges(…, { provenance: "reader" })` | `"reader"`, and the element fires `input`. An example that opens a kept program is told too. `"site"` is `insertText()` and a script's `reset()` | none |

## What a page gives an element (D225)

| Before | Now | `sed` |
|---|---|---|
| `value = null` or `undefined` made the code the word or an empty text | it restores the text of the page; anything else that is no string is a `TypeError` | none |
| `<template data-outputs>` with a record from an output's id to its items | a list of snapshots, as `paidia precompute` writes it; the record is ignored: run `precompute` again | none |
| `live` and `storage`, set as properties, wrote their attributes, and `live` read what a script had set on the model since | the attributes stay as the page wrote them, and a property reads what was set on the element: set the attribute where a sheet or a script looks for it (`[storage]`), and read `playground.live` for the model's | none |
| Reset, and `reset()`, after the page changed its `<pre><code>` in place: the text from the start | the page's text as it is now | none |
| A text that the page wrote back into its `<pre><code>` as it heard it (an echo) was what a form's reset brought back, what `defaultValue` read and what `:state(edited)` compared with | the page's own text is: the last one it wrote there that was no echo | none |
| `<template data-outputs>` taken away: its outputs stayed | they go, but one that a run has replaced | none |
| `ExampleItem.label`, always there | `undefined` where the page named none: the menu calls it "Example 2" in the reader's language | none |
| `<template data-after>` or `data-file` without `notes` was left out in silence | left out still, and said once in the console | none |

## A hint is Markdown (D172)

| Before | Now | `sed` |
|---|---|---|
| a hint's text as written, with its line breaks, stars and backticks | Markdown, as a note on a line: an empty line starts a paragraph, code goes between backticks (`Array<T>` outside them is read as HTML), `\*` is a star | none |

## An output has a greatest height (D224)

| Before | Now | `sed` |
|---|---|---|
| an output is as high as what it holds | at most 24 lines, then it scrolls in itself; `paidia-playground, paidia-output { --pg-output-max-height: none }` keeps it as before | none |

## A theme preset for a part of a page (D83)

| Before | Now | `sed` |
|---|---|---|
| `class="pg-theme-nord"` | `data-pg-theme="nord"`, with `themes/all.css` on the page | none |
| a preset's file set its values on the playgrounds and the outputs alone | on the page's root: `<paidia-control>` and `<paidia-tabs>` have them too, and a `data-pg-theme` further in wins | none |

## What did not load is asked for again (D247)

| Before | Now | `sed` |
|---|---|---|
| `error.code === "network"` for a file that the server answered 401, 403, 404 or 410 for, and for a part of the framework that is gone from the server | `file-not-found`; `network` is a file that nothing answered for | none |
| `error.code === "frame-blocked"` where the site itself keeps the frame from opening: a `frame-src` without it, a page isolated whole, files on another origin with no pinned document | `frame-policy`; `frame-blocked` is a frame that did not come for another cause, a content blocker say | none |
| `error.code === "protocol"` for a program that is too long | `code-too-long` | none |
| `no-variant`, or a download that ended in a failed start, in a browser with WebAssembly turned off | `no-webassembly`, before anything is downloaded; a package with a variant in JavaScript runs that one | none |
| a frame `<iframe title="Playground sandbox">` in `<body>` | beside it, in `<html>`: a test or a style that looks for `body > iframe` | none |
| a catalogue of your own, or `messages`, without `pageUpdated`, `pageUpdatedCopy`, `frameBlocked`, `noWebAssembly`, `browserTooOld`, `codeTooLong` and `pressFailed` | those are English until it has them | none |

## What a playground says when something fails (D226)

| Before | Now | `sed` |
|---|---|---|
| `playgroundStatus()`, `playgroundFailure()` and `failureText()` gave the text of the error, and so did the elements: a test that looks for it on the page | a sentence of the catalogue (`networkFailed`, `remoteFailed`, `remoteAgain`, `packageNotLoaded`, `engineFailed`, `serverFailed`, `couldNotRun`); the text is `state.error.message`, and on the console. A worker's own message is shown as before | none |
| a catalogue of your own, or `messages`, without `networkFailed`, `remoteFailed` and `remoteAgain` | those three are English until it has them | none |
| the reader's first agreement sent every playground's text of the language to the site's remote, and the site's `run()` ran in each | a playground's text goes once the reader runs it or goes into its editor (D249); until then your `run()` in it ends with `remote-consent`, and `state.remote.status` is `idle`. `consent: "site"` still sends every text | none: check what your privacy notice says |
| a failed remote with `temporary` on its error | gone: `closeCode` and `retrySeconds` say it, and `state.remote.again` that the page asks again | none |
| `error.code === "worker-failed"` for what the engine itself said: a start that took too long, a remote that closed under a run, a restart (also in `state.error` while the workers restart), an engine that was closed, a worker's answer that does not fit its method, an error that came with no code | the code of what happened: `timeout`, `remote-failed` or `remote-refused`, `engine-restarted`, `cancelled` (the run's status is then `cancelled`, not `failed`), `protocol`. `worker-failed` is only what a worker said | none |

## Run and the outputs that need a place in the code (D157)

| Before | Now | `sed` |
|---|---|---|
| Run produces an output with `"triggers": ["demand"]` and `needs`, where the package has no `run` output | Run says Activate, and the output has its own Refresh in the tabs; `"triggers": ["run", "demand"]` makes it Run's | none |
| `run()` on such a package produces it | `run("<id>")` | none |

## The name of the only output is a caption (D118)

| Before | Now | `sed` |
|---|---|---|
| with one output (or one playground in a `<paidia-tabs>`) its name is a tab: `getByRole("tab")`, `.pg-tab`, `::part(tab)` | a caption: `.pg-caption`, `::part(caption)`; the output is a `group` of that name, not a `tabpanel` | none |

## The input fields are the group "Input"

For a test, or a script, that finds things by their name for a screen reader.

| Before | Now | `sed` |
|---|---|---|
| the group of the input fields had the title of the output that they are for ("Output") | "Input"; the output's title only where several outputs take input. `getByLabel("Input")` finds the group too: `getByRole("textbox", { name: "Input" })` finds the field | none |

## The examples are a menu (D223)

For a test, a sheet or a script that reached into the playground. The page's `examples` property and the
control's name are as before.

| Before | Now | `sed` |
|---|---|---|
| the examples are a `select`: `selectOption(…)` in a Playwright test | a button that opens a menu: press `.pg-examples`, then the `menuitem` of the example's name | none |
| `::part(examples)`, the select | the button; `::part(examples-menu)` the menu, `::part(example)` one example | none |

## The examples that are whole (D236)

| Before | Now | `sed` |
|---|---|---|
| the menu, `feature("examples").list()` and `snapshot.language.examples` had every example of the package, with its code alone | those that need no `files`, `argv`, `setup`, `prelude` or `tests`; one with an input has `stdin`, and the menu shows it where the page has the field (`inputs`) | none: write a playground for an example that needs more |

## Buttons (D222)

These hold for a sheet added with `addStyleSheet`, a `::part()` rule, and a test that finds a button by its class or
its part.

| Before | Now | `sed` |
|---|---|---|
| `.pg-reset` was every control's button but Run's and Stop's | `.pg-button` is every button, and `.pg-reset` is Reset's alone; each has its control's name as a class: `.pg-copy`, `.pg-undo` | none: `.pg-button` for all, the control's own class for one |
| `[part="run"]`, a selector for the whole attribute | the attribute is `button run`: `[part~="run"]`. `::part(run)` is unchanged | none |
| `.pg-session-button` | `.pg-session-reset`, `.pg-session-rerun` | none |
| `.pg-file-name`, a file's button above the code | `.pg-file` | none: rename the selector |
| `.pg-solution`, the solution as it is shown below the code | `.pg-solution-shown`; `.pg-solution` is the button | none |
| `.pg-wrap` on code whose long lines wrap | `.pg-wraps`; `.pg-wrap` is the button | none |
| `.pg-segment`, a choice of the input fields | `.pg-choice`, also the Vim keys checkbox | none: rename the selector |
| the buttons of a remote's question, the one that ends a program's input and the input fields had the browser's look | they have the look of the others; `::part(remote-send)` and the rest restyle them | none |
| the button that an empty `<paidia-control>` draws had the size of the page's text | the interface's, `--pg-font-size-ui`, as in a toolbar; `paidia-control { --pg-font-size-ui: 1em }` keeps the page's | none |

## The Astro component's parts are props (D214)

| Before | Now | `sed` |
|---|---|---|
| `parts={{ setup, prelude, tests, stdin, expected }}` of `@paidia/astro/Playground.astro` | a prop each: `setup={setup} tests={tests}` | none |
| `parts={{ after }}` of the same | `afterCode={after}`, as the wrappers have it, with `shown={["after"]}` | none |
| a prop it did not know, or a value it dropped (`id="1a"`, a regular expression in `markers`), passed without a word | a `TypeError` that names it, which fails the build | none |

## An attribute is read by its row (D228)

| Before | Now | `sed` |
|---|---|---|
| a flag with the value `false` (`wrap="false"`, `readonly="false"`, `unstyled="false"`) was on, as HTML's own flags are | it is off | none: write `wrap`, or leave it out |
| `preload` with a word it does not take meant `none`; `editor`, `keymap`, `start`, `load` and the others read the default in silence | each counts as absent, with one warning in the console | none |
| `follow-delay` took a number below 0, and an empty one was 0 | it counts as absent | write `follow-delay="0"` |
| an exercise with a `toolbar` had no row of Hint and Solution, whatever the list said | the row goes only if the list names `hint` or `solution`, or is `none` | none: where the row is not wanted, add `-hint` to the list |
| `precomputeAll: true` of the Markdown plugins | `precompute: "all"`, as in the Astro integration; `precompute: false` reads the word of no fence | `s/precomputeAll: true/precompute: "all"/g` |
| `defaults: { readonly: true }` of the Markdown plugins | `defaults: { readOnly: true }`: the keys are those of `configure({ defaults })` | none: in that object, `readonly` is `readOnly` |
| `EditorOptions.highlighter` was always there (an editor of the site's own, `attach(host, { editor })`) | it is not there where the playground turns the colours off; `disabled` names what else is off | none: draw the code without colours then |

## One word for each thing in the page's API (D159)

A value or a name means one thing wherever it stands. No old name stays as an alias.

**Who acts, and whose a text is**

| Before | Now | `sed` |
|---|---|---|
| `by: "host"` for the site's own call (`run()`, `activate()`, `act()`, `reset()`, `undoReset()`, a feature's `engine.call()`) | `by: "site"`, still the default. `"host"` is a `TypeError`, as every other word is | `s/by: "host"/by: "site"/g`; also `event ?? "host"` |
| `"host"` in `run.by` of an item's event and of a result, in `by` of `playground-change`, and in what `host.run.beforeRun()`, `host.run.serve()` and `host.hold()` tell a feature | `"site"` | none: `host` stays the protocol's word for the page's side of a worker |
| `provenance: "page"` (`loadText()`, a feature's parts of the document, `playground.provenance`, `snapshot.provenance`) | `provenance: "site"`. `"page"` is a `TypeError` in `loadText()`, and a feature's part that still says it is foreign: its run waits for the reader's press | `s/provenance: "page"/provenance: "site"/g` |
| `by: "remote"` of a feature's `host.document.onCode()`; `by: "host"` of `playground-change` for text that an editor extension brought from elsewhere | `by: "foreign"` for both | none |
| `applyChanges(changes, { as: "reader" })` | `applyChanges(changes, { provenance: "reader" })`; without it the text is foreign, as before (`as: "host"` said that) | `s/{ as: "reader" }/{ provenance: "reader" }/g` |

**Events, listeners and views**

| Before | Now | `sed` |
|---|---|---|
| `detail.value` of the element's `playground-change` | `detail.code`, as on the model: `{ changes, code, by }`. `input` and `change`, a form field's own, are as before, and so is the text a wrapper's `onChange(value, detail)` gets first | none: `event.detail.value` to `event.detail.code` in those listeners |
| `playground.onEvent((name, detail, init) => …)`, where `false` cancelled | `playground.onEvent((event) => …)`: a `CustomEvent`, with `type`, `detail`, `cancelable` and `preventDefault()` | none |
| the types `PlaygroundEventArgs`, `PlaygroundEventInit`, `PlaygroundEventListener`, `PlaygroundEventDetailListener` and `PlaygroundEventForwarder` | gone; `PlaygroundEventMap` types an event by its name, for `addEventListener()` | none |
| `playground.isLive(snapshot)`, which had nothing to do with `live` | `playground.isCurrent(snapshot)` | `s/pg\.isLive(/pg.isCurrent(/g` |
| `playground.shown(output)`, said by a view that shows an output | `playground.showing(output)` | `s/\bpg\.shown(/pg.showing(/g` |
| `ctx.translator` of an item view | `ctx.translator()`, as in a control's view: read it at each draw, since the language can change | `s/\bctx\.translator\b/ctx.translator()/g` |
| a control's snapshot (`ControlSnapshot`) had some of the model's keys | it has all of them, a site's feature's (`ext`) and `checks` too; its `language` is the whole `LanguageInfo`, and the type `ControlLanguage` is gone. `pinned` is still the pinned outputs' ids | none; a snapshot you build by hand in a test needs a cast |
| the option `after` of `createPlayground()`, `createModel()` and `update()` | `afterCode`, as the element and the wrappers have it. A feature's `after` parts and a part fence `after` keep their name | none |
| `el.notes = list`, which turned the notes on and dropped the list | it still does, and the console says to give the list as `noteList` | none |
| `:state(bound)` of `<paidia-output>` | `:state(mounted)`, as the other elements | `s/:state(bound)/:state(mounted)/g` |
| the token `--pg-marked`, the ground of what `mark()` points at | `--pg-pointed`; `--pg-mark` is the ground of the page's `markers` | `s/--pg-marked\b/--pg-pointed/g` |

**The model's state**

| Before | Now | `sed` |
|---|---|---|
| `snapshot.phase`, `playground.phase` and the type `Phase` | gone: `snapshot.state` says it. An `engine` other than `idle` was `active`, `running` with an output in it was `running`, and `mounted` said that a host was attached | none |
| `state.progress`, the engine's files | `state.download`. `snapshot.progress`, the runs' steps, is as before | `s/\bstate\.progress\b/state.download/g` |
| `state.variant.runtime`, `state.variant.fallback` | `state.runtime`, `state.fallback`. `snapshot.variant`, the variant that runs, is as before | `s/\bstate\.variant?*\.runtime\b/state.runtime/g; s/\bstate\.variant?*\.fallback\b/state.fallback/g` |
| `state.editor`, `"ready"` or `"none"` | `state.editorReady`, true or false: `editor="none"` means that there never is one | `s/\bstate\.editor === "ready"/state.editorReady/g` |

**The model's options (D220)**

| Before | Now | `sed` |
|---|---|---|
| `playground.setup = text`, and the setters `prelude`, `tests`, `dependsOn` and `live` of the model | `playground.update({ setup: text })`: `update()` changes every option that can change, and `code` alone has a setter. An assignment is a `TypeError`. An element's properties are as before | `s/\bpg\.(setup\|prelude\|tests\|dependsOn\|live) = ([^;]*);/pg.update({ \1: \2 });/` (with `-E`) |
| a list given as an option (`files`, `hints`, `live`, `markers`, …) was the model's own: a change of it in place counted at once, or never | the model keeps a copy: change your list, then `playground.update({ files })` with it | none |
| `playground.setKeymap("vim")` | `playground.update({ keymap: "vim" })` | `s/\.setKeymap(\([^)]*\))/.update({ keymap: \1 })/g`, not on an editor's own `setKeymap()` |
| an option there is none of (`readonly`, `onChange`) or a wrong word (`editor: "Plain"`) in `createPlayground()`, `createModel()` and `update()` was ignored | a `TypeError` that names the right ones; so is an option in `update()` that counts once (`language`, `remote`, `variant`, …), which changed nothing or half | correct or delete what the error names. An attribute with a wrong word is ignored, as before |
| `createModel({ dependsOn })`, or another option whose feature `use()` did not install, ran without it | the first `run()`, `activate()` or `attach()` rejects with a `TypeError` that names the option and the feature | `playground.use(cellsFeature)` before it |
| `feature("marks")`'s `configure()`, `feature("preload")`'s `follow()`, `feature("storage")`'s `updated()` | gone: `playground.update()` with the options is enough. A feature of your own hears of a change with `host.onOptions((changed) => …)` | none |
| `feature("input").set(output, { kinds })` | `kinds` is the page's: `playground.update({ inputs: ["stdin"] })` | none |
| `update({ storageKey })` with the playground's own key led back from `feature("storage").openKey(other, …)` | it changes nothing, since the option did not change: `openKey(key, fallback)` with the first key leads back | none |

**The model's types**

| Before | Now | `sed` |
|---|---|---|
| the type `Playground` of `@paidia/core` | `PlaygroundModel`, as `@paidia/core/element` and the wrappers call it, whose `Playground` is a component | none: rename it where you import it from `@paidia/core` |
| `PlaygroundCore`, what a control's press gets | `Model`, which is also what `createModel()` gives; it has `use()` and `installed()` | `s/\bPlaygroundCore\b/Model/g` |
| `PlaygroundCoreSnapshot` and `CoreSnapshot`, a `Model`'s snapshot | `ModelSnapshot`. The type that had this name, the core's own keys alone, is no longer exported | `s/\bPlaygroundCoreSnapshot\b/ModelSnapshot/g; s/\bCoreSnapshot\b/ModelSnapshot/g` |
| `Model` as a class, with `session`, `languageId` and `whenInstalled()` | a type: `createModel()` and `createPlayground()` make one. Those three are the framework's own | none |
| `Selection<T>`, what `select()` gives | `Selected<T>`: `Selection` is the browser's, and `playground.selection` the editor's | none |
| `EditorFeature`, a word of `disable`, and the list of them in `@paidia/data`, `EDITOR_FEATURES` | the type `EditorAid` of `@paidia/core`; the list is gone; a `Feature` is a part of the model, from `playground.feature(name)` | `s/\bEditorFeature\b/EditorAid/g` |
| `playground.workerFeatures`, what the package's worker named | gone; a feature reads it, `host.package()?.negotiated.worker` | none |

**Types that had a name of the browser's, or one name for two**

| Before | Now | `sed` |
|---|---|---|
| `Storage` (`@paidia/core`), where a site keeps programs | `ProgramStorage`; `StorageOption` and `StorageEntry` are as they were | none: the browser's `Storage` is still a name |
| `Document` (`@paidia/worker`) | `TextDocument`, as LSP's own libraries call it. Without the import, `Document` is the browser's | `s/\btype Document\b/type TextDocument/; s/: Document\b/: TextDocument/g` |
| `Handler<P, R>` (`@paidia/core`), the answer to a method | `MethodHandler<P, R>`; `Handler` of `@paidia/core/serve` answers a request | none |
| `ComposedDocument` (`@paidia/core/data`, `@paidia/data`), what `composeDocument` gives | `ComposedText`; `ComposedDocument` of `@paidia/core` is what a feature reads | none |
| `RunOptions` (`@paidia/core/conformance`), a test's options of `produce` and `action` | `ProduceOptions`; `RunOptions` of `@paidia/core` is the page's `run()` | none |
| `Loaded` (`@paidia/core/build`), what a check of `verifySite` reads | `LoadedSite`; `Loaded` of `@paidia/core/loader` is what `load()` gives | none |

**Milliseconds**

A number of time has its unit in its name wherever a script or a command says it. The attributes keep their
names (`run-timeout`, `follow-delay`, in milliseconds), and so do the props of the wrappers that spell a prop
as the attribute: Solid, Vue, Svelte and Angular (`runTimeout`, `followDelay`).

| Before | Now | `sed` |
|---|---|---|
| `playground.run(output, { timeout })` | `{ timeoutMs }` | none; the old name is ignored, and TypeScript finds it |
| the option and property `runTimeout`, and the prop of React and Preact, which is the property | `runTimeoutMs` | `s/\brunTimeout\b/runTimeoutMs/g`, not where it is a prop of another wrapper |
| the same with `followDelay` | `followDelayMs` | `s/\bfollowDelay\b/followDelayMs/g` |
| `ready({ timeout })` and `settled(id, { timeout })` of `@paidia/core/testing` | `{ timeoutMs }` | none |
| `createHold(show, { delay, minimum })`, `INDICATOR_DELAY`, `INDICATOR_MINIMUM` of `@paidia/core/controls` | `{ delayMs, minimumMs }`, `INDICATOR_DELAY_MS`, `INDICATOR_MINIMUM_MS` | none |
| `paidia pages --timeout <ms>` | `--timeout-ms <ms>`, as `--diagnostics-ms` | `s/paidia pages\(.*\) --timeout /paidia pages\1 --timeout-ms /` |

**Groups of playgrounds under a row of tabs**

The attribute `tabs` chooses a playground's outputs, and keeps its name; the word `tab` of a fence too.

| Before | Now | `sed` |
|---|---|---|
| the option `tabs` of the Markdown plugins and of the Astro integration | `tabGroups` | none: `defaults: { tabs }` is the attribute, and stays |
| `paidia pages --tabs <label>` | `--tab-groups <label>` | `s/ --tabs / --tab-groups /` |

**The packages**

A catalogue is a language's texts (`Catalogue`), and nothing else.

| Before | Now | `sed` |
|---|---|---|
| `catalog(base)` | `packageIndex(base)`: the packages that a built directory's `index.json` lists | `s/\bcatalog(/packageIndex(/g` |
| `playground.catalog`, and `catalog` of an item view's context | `playground.packages`, `packages` | `s/\.catalog\b/.packages/g` |
| the types `CatalogView` and `CatalogEntry` | `PackageIndex`, `PackageEntry` | `s/\bCatalogView\b/PackageIndex/g; s/\bCatalogEntry\b/PackageEntry/g` |
| the class `Catalog`, exported as a type | the type `PackageIndex`, without `resolve()`, `idOf()` and `layout()`: `find(name)` gives a package's entry with its id | `s/\bCatalog\b/PackageIndex/g` |

**Stop**

| Before | Now | `sed` |
|---|---|---|
| `playground.cancel(output)` | `playground.stop(output)`, which the element has too: it ends the runs and keeps the engine, as the Stop button does. `run.cancel()` of one run is as before | `s/pg\.cancel(/pg.stop(/g` |
| `stop()` of the element and of the model also let the engine go, unless another playground held it | `release()` does, once every playground that shares the engine has been released. After `stop()` the next Run starts at once | none: `release()` where you called `stop()` to free memory, or to end an engine that runs under a `sandbox` setting you have since made stricter ([sandbox.md](sandbox.md#the-sandbox-setting)) |

## The elements' two directories (D218)

The scripts with a hash in their name moved from `element/` to `chunks/` beside it. The addresses a page uses
(`element/define.js`, `element/static.css`) are as they were. Copy the header file anew with the directory: it has a
rule for `chunks/`.

| Before | Now | `sed` |
|---|---|---|
| `--element <package>/cdn/element` of `paidia site` and `paidia check --modules`, `element` of `assembleSite()` | the directory that holds both, `<package>/cdn` | `s#cdn/element\b#cdn#`, on those options alone |

## One expected text for an example (D67)

`paidia check <package-dir> --update <examples-dir>` writes the files in the new form.

| Before | Now | `sed` |
|---|---|---|
| `"expectedOutputs": { "tree": "x.tree" }` in an example | `"expected": { "tree": "x.tree" }` | `s/\bexpectedOutputs\b/expected/g`, where the example has no `expected` |
| `expected` and `expectedOutputs` in one example | `expected` with a file for each output, `run` too | none |
| the file of `expected` held escape sequences, and no table, tree or other kind | it holds what `itemsToText` prints: no escape sequences, every kind | none: `--update` |
| `printedText(items)` of `@paidia/core/conformance` | `itemsToText(items)`, from the same module: escape sequences are gone, and other kinds print too | `s/\bprintedText\b/itemsToText/g` |

## Runs go in turn (D184)

These hold for a worker on `serve()`.

| Before | Now | `sed` |
|---|---|---|
| `inTurn: ["run"]`, where the live outputs share nothing with Run | nothing: it is the default | none: delete it |
| `inTurn` with live outputs too, or with every output | `sideBySide` with the outputs that `inTurn` did not name; `[]` if there are none | none |
| no `inTurn`: runs were under way at the same time | `sideBySide: ["run"]`, if each run has a state of its own | none |

## How a language is typed (D9)

These hold for the `editor` of a manifest.

| Before | Now | `sed` |
|---|---|---|
| a quote among the pairs of `brackets`: `["\"", "\""]` | its character in `quotes`: `"quotes": ["\"", "'"]`. Without `quotes` it is `"` alone | none |
| `module`, which nothing loaded | gone, and refused | none: delete it |
| `createEditor({ indent, wordChars })` of `@paidia/core` | `createEditor({ syntax: { indentUnit, wordChars } })`: the manifest's `editor`, whole | none |

## Names and fields of a package (D2, D99, D174)

| Before | Now | `sed` |
|---|---|---|
| an output, a part or a group could have the id `all`, `none` or `shown` | it is refused: these are words of a page's `tabs` and `live`. Give it another id, with the old one in the output's `replaces` | none |
| `manifest.aliases` was always there | absent, the language has none: `manifest.aliases ?? []` | none |
| `warm` in `mkLanguage`'s `remote`, and in `remote.json` | gone: nothing read it | none: delete it |
| `grammar.embedded` | gone: nothing read it. In `source.json` it is an error | none: delete it |

## Where the reader's code is, in an editor part (D213)

| Before | Now | `sed` |
|---|---|---|
| `codeStart` of an editor part's context (`EditorContext`), a number, and the part called again when it moved | `readersCode(state)`, which gives `{ from, to, numberedFrom }` for any state of the editor; the part is not called again | none: read `context.readersCode(state).from` where you draw |
| `EditorOptions.onPrefix` and `EditorAdapter.prefixLines` | gone; an editor that is CodeMirror and holds more than the code has `readersCode(state)` | none |

## What an editor of your own has (D213)

| Before | Now | `sed` |
|---|---|---|
| `onLocalChange(changes, text, typed, history)` of `EditorOptions` | `onLocalChange({ changes, text, typed, history })` | none: put braces around the arguments, each under its name |
| `onChange(text, remote)` of `EditorOptions` | `onChange({ text, remote })` | the same |
| `setKeymap()` and `setPrefix()` had to be there in an `EditorAdapter` | they are optional: drop empty ones | none |
| `EditorAdapter.setTranslator()` | gone from there: the model never called it. The built-in `Editor` has it | none: drop it |

## Completion in the editor without a language server (D213)

| Before | Now | `sed` |
|---|---|---|
| a site's CodeMirror extension that gave a completion source (`EditorState.languageData.of(() => [{ autocomplete: source }])`) worked by itself | the editor has CodeMirror's completion only while a language server answers | none: put `autocompletion()` of `@codemirror/autocomplete` beside the source |

## Words of a later version (D209)

| Before | Now | `sed` |
|---|---|---|
| a manifest with an output whose `kinds` is empty was accepted | it is refused: list the kinds the output gives | none |

## The outputs once, and what a run runs once (D210, D179)

These hold for a language package. `paidia check` fails a worker that runs the wrong text.

| Before | Now | `sed` |
|---|---|---|
| `serve({ outputs: [ … ] })`, and `outputs` in a worker's answer to `initialize` | neither: the manifest's list is the only one. `serve()` takes a function for each output in `produce` | none: delete the list |
| a worker filled in the default of an option that a run did not name | the host sends every option of an output with its value | none |
| a worker named the feature `documentContext`, or `files` before it | none of them: every worker is told the files beside the code and where the code is | none: delete the name, and `features` with it if it was the only one |
| `ctx.files` | `ctx.document.files` | `s/\bctx\.files\b/ctx.document.files/g` |
| `ctx.firstLine`, `produce.firstLine` | `ctx.document.firstLine`; without `serve()` the `firstLine` of the last `playground/documentContext`, or `textDocument.firstLine` where the run has a text of its own | `s/\bctx\.firstLine\b/ctx.document.firstLine/g` |
| `ctx.context` and `produce.context` with a file of the role `tests` | the text `ctx.tests`, `produce.tests` | none |
| `produce.context` with a file of the role `document` | `produce.textDocument.text`, with `textDocument.firstLine` beside it. `serve()` gives it as `ctx.document`, as before | none |
| a worker put the files of the roles `prelude` and `setup` before the document | the document holds both already (D49) | none: delete it |
| the roles `file` and `after` in `produce.context` | the files are told with the document; the hidden text after the code is the last `afterLength` units of the text, which `serve()` gives as `ctx.after` | none |
| `paidia pages` refused files beside the code for a package that did not name the feature | it tells every package the files | none |
| an example with `files`, or the kit's option `documentContext`, and nothing in the manifest | `"readsFiles": true` in `source.json`, where the runs read the files and the language server marks no code as wrong for using one (D237) | none |

## Titles in the page's language (D205)

These hold on a page in a language that a package ships translations for (`l10n`), or that `configure({ titles })` names.

| Before | Now | `sed` |
|---|---|---|
| `playground.outputs`, `snapshot.language` and the names of `feature("examples")` had the manifest's titles | they have those of the page's language. Compare ids, not titles; an example goes by its place in the list, and `language.examples` has the names | none |
| `createPlayground()` without a `locale` told the package's worker no language | it tells the page's, as the elements do. `createPlayground({ locale: "en" })` keeps the titles and the worker's messages in English | none |

## A worker after the end of a run, and under Node.js (D186)

| Before | Now | `sed` |
|---|---|---|
| `ctx.emit()` and `ctx.print()` of `serve()` threw once the host had cancelled the run | they give `false` once the run is over, and never throw. A worker that relied on the error to end its program reads the value: `if (!ctx.print("stdout", text)) throw new Error("the run is over")`, or `EPIPE` from the system call that writes. Between two parts of the work, `ctx.signal.throwIfAborted()` | none |
| `ctx.step()` threw once the host had cancelled the run | it does nothing then | none: `ctx.signal.throwIfAborted()` before it |
| under `paidia check` and on a remote a worker had `crypto.subtle` and `crypto.randomUUID`, and no `location` | it has neither, as in Chromium's sandboxed frame, and a `location` (`blob:null/worker`): bring a hash function with the package, and set no `location` of your own | none |

## `Worker` and `import()` in a worker under Node.js (D234)

| Before | Now | `sed` |
|---|---|---|
| `self.playground.node.getBuiltinModule("node:vm")` and `"node:fs"`, to import a module that a browser takes from a `blob:` URL | gone: `import(url)` of the `blob:` URL everywhere | none: delete the branch |
| `getBuiltinModule("node:worker_threads")` where there is no `Worker` | `new Worker(url)` everywhere, a classic script | none: delete the branch |
| `playground.url(path)` was a `file:` URL under Node.js, and a module imported its neighbour by a relative path | a `blob:` URL, as in a browser: put the neighbour's `playground.url()` into the text of the module, or bundle the two | none |
| `import("node:fs")` and `SharedArrayBuffer` were there | neither, as in a browser; `SharedArrayBuffer` for a variant that `requires` `threads` | none |

## Check beside Run (D193)

These hold for a package that says which of its outputs answer the page's tests (`tests: true`). One that says nothing
works as before.

| Before | Now | `sed` |
|---|---|---|
| Run, Ctrl+Enter and `run()` produced the verdicts too | they leave them out. Check does it: the button, `command="--check"`, `run("check")` with the output's id | none |
| the tab of the verdicts was there without tests | it is there where the page has tests, or names it in `tabs` | none |
| a page read the verdicts out of `playground-items` to know that all are good | `detail.checks`, `snapshot.checks` and `:state(passed)` | none |
| a toolbar the page writes (`toolbar="run reset"`) had the tests in its Run | name `check` in it: `toolbar="run check reset"` | none |
| a package's own exercises output, `id: "check"` | add `tests: true`, and an example with `tests` that passes them. `paidia exercises` judges by it with no `--output` | none |

## One name for each thing (D191)

| Before | Now | `sed` |
|---|---|---|
| the control `diff`: `toolbar="run diff"`, `<paidia-control name="diff">`, `command="--diff"`, `::part(diff)`, `slot="diff-label"` | `pin` in each. The attribute `diff` and `feature("diff")` keep their name | none |
| the controls `activate` and `refresh`, with their commands, parts and slots | `run`: it says Refresh for an output that is computed on demand alone, and Activate where the language has nothing to run. Their parts and slots are `run`, `run-label`, `run-icon`. `playground.activate()` is as before | none |
| `share="x"` gave the name in the link and in the key of the kept edits | `share` is yes or no, and the element's `id` is the name of both: `id="x" share`. A link made before still opens where the `id` is what `share` was | none |
| `createPlayground({ share: "x" })` | `{ id: "x", share: true }` | none |
| `createPlayground({ storage })` without `storageKey` kept nothing | the edits are kept under the page's address and `#<id>`, as an element's are | none |
| `<pre>…</pre><paidia-playground attach></paidia-playground>` | the `<pre>` goes inside: `<paidia-playground><pre>…</pre></paidia-playground>`. For a `<pre>` that other software writes, `upgrade()` or `data-upgrade` | none |
| `<paidia-items for="p" output="run">`, and `PlaygroundItems` of each wrapper | `<paidia-output for="p" output="run">`, and `PlaygroundOutput`: the same items, with a line where a run failed, "Press Run" before one, and the site's own item views | `sed -i -E 's/\bpaidia-items\b/paidia-output/g; s/\bPlaygroundItems\b/PlaygroundOutput/g; s/\bPaidiaItems/PaidiaOutput/g'` |
| `items`, `snapshot`, `language` and `base` of `<paidia-items>` | the same of `<paidia-output>`. `snapshot` always reads as a snapshot, and `undefined` takes back what was set, so that it follows its playground again | the line above |
| `readonly` of `<paidia-items>` | gone: the buttons work only in what the playground shows now. To hide them: `paidia-output::part(actions) { display: none }` | none |
| `::part(items)`; `:state(live)` | `::part(output)`; `:not(:state(seeded))` | none |
| `ITEMS_ATTRIBUTES` of `@paidia/core/data` | `OUTPUT_ATTRIBUTES` | none |
| the control `keymap` changed its own playground, and was forgotten at the next page | it changes every playground of the page, and is kept in the reader's browser; `configure({ rememberSettings: false })` keeps nothing. `update({ keymap })` changes one playground | none |
| `control(pg, "keymap", () => ({ keymap }))`: `ViewFacts` of `@paidia/core/controls` had `keymap` | gone: the control shows what the playground's snapshot says | none |

## The language server comes with the editor (D178)

| Before | Now | `sed` |
|---|---|---|
| a run started the language server's worker too, so `playground-diagnostics`, `snapshot.diagnostics` and `state.server` told of it without the reader in the code | where the server has a worker of its own, they do once the reader turns to the editor. A page that needs them after a run calls `await playground.activate()`, or `await (await playground.feature("lsp")).diagnosticsSettled()` | none |
| `diagnostics()` of the handle of `@paidia/core/testing` read `snapshot.diagnostics` | it starts the server, if it waits, and waits for its answer about the code as it is now. A test that reads `snapshot.diagnostics` (`get("snapshot")`) after a run finds it empty: call `diagnostics()` | none |
| `language.download` counted both workers once an element was attached | it counts what a press of Run downloads: both once the reader turned to the editor | none |
| `state.progress` was there only while `state.engine` was `loading` | `state.download` is also there while `state.server` is `starting` and its files come | none |
| a query of the `lsp` feature after a run answered with nothing while the server was not there | it starts the server, if the editor's rung is `full`, and waits for it | none |

## Sessions computed at build time (D176)

| Before | Now | `sed` |
|---|---|---|
| `precomputePage(html, compute, problem)` called `compute` for a playground with `session`, alone, without what the cells before it defined | it is `precomputePage(html, { compute, session }, problem)`, and `session(name, cells, say)` computes the playgrounds of one session together; a `Precomputer` has both, so `precomputePage(html, precomputer)` is enough. `paidia precompute`, `precomputeSite` and the Astro integration are called as before | none |
| `partsOf(inner)` and `textOf(html)` of `./precompute` read one element's markup | gone: `precomputePage` reads the page as the element does, and gives `compute` and `session` the parts | none |
| `precomputePage`'s `compute` and `Precomputer.compute` gave `{ "<output>": items }` | they give `OutputSnapshot[]`: `{ snapshot: 1, output, language, items, status, documentHash }` each. `documentHash(text)` of `@paidia/core/data` makes the last, over the whole text that ran, as `composeChain` composes it; without it an edit does not mark the result stale. A result with places in the code also has `firstLine`, the line of the text sent where the code starts. `Outputs` and `outputsTemplate` are gone. A page with the old record in `<template data-outputs>` still loads | none |
| `precompute` sent a playground's `<template data-after>` and `<template data-file>` always | only with the attribute `notes`, as the page does; `renderStatic` and the Markdown plugins write it | none |

## One kind of line break (D38)

| Before | Now | `sed` |
|---|---|---|
| `code` or `value` set to a text with `\r\n` or `\r` read back as it was set until there was an editor, then with `\n` | it always has `\n`. A site that compares it with its own text makes that one's line breaks alike first: `text.replace(/\r\n?/g, "\n")` | none |
| the offsets of `applyChanges()` and `playground-change` counted a `\r\n` as two until there was an editor | they count one `\n`: a shared document holds `\n` | none |
| an editor of the site's own (`attach(host, { editor })`) was given the text's own line breaks | it is given `\n`, and says `\n` in `text()`, its reports and its offsets | none |
| an output kept from a program with `\r\n` (`seed()`) counted as current | it counts as stale until it runs again, as the program's hash is another | none |

## Sites that isolate every page (D109)

| Before | Now | `sed` |
|---|---|---|
| a page with `Cross-Origin-Opener-Policy` and `Cross-Origin-Embedder-Policy` ran ordinary playgrounds, where its frames were inline or had the headers too | only builds that need threads run on a page with both, and no renderer draws: send them only on the pages that need threads; `paidia verify` fails a sandbox frame that has either `Cross-Origin-Embedder-Policy` or `Document-Isolation-Policy` from the site | none |

## Notes (D96)

| Before | Now | `sed` |
|---|---|---|
| a fence's word `notes` was a flag in `Fence.flags` | it is `Fence.notes`, and only where the site's build allows it (`allow: ["notes"]`) the code's notes are read; `twoslash` stays a flag in `Fence.flags` and does nothing | none |
| `./precompute`: `partsOf`, `precomputePage`, `Used.parts` and `Precomputer.compute` took `DocumentParts` | they take `ElementParts`, which adds `after` and `files` to it; code that passes `DocumentParts` still compiles | none |

## The paidia command as a table (D142)

| Before | Now | `sed` |
|---|---|---|
| `node packages/build/site.ts [--precompress] [--base <base>] [--messages <dir>] [--sandbox <json>] <out> <frames-dir> <element-dir> <package-dir>…` | `paidia site <out> <package-dir>… --frames <frames-dir> --element <element-dir>`, with the same options but `--sandbox` ([D217](#the-directory-of-a-sites-build-and-its-checks-d217)) | none |
| `node packages/build/verify.ts <site-dir> <base> [<host>]` | `paidia verify <site-dir> --base <base> [--host <host>]` | none |
| `node packages/conformance/cli.ts <package-dir> [options.json]` | `paidia check <package-dir> [options.json]` | none |
| `node packages/conformance/exercises.ts <package-dir> <dir>`, `node node_modules/@paidia/core/dist/conformance/exercises.js …` | `paidia exercises <package-dir> <dir>` (`node node_modules/@paidia/core/dist/build/cli.js exercises …` from the npm package) | none |
| an option a command does not take exited 1 | it prints the command's usage and exits 2 | none |
| a page with playgrounds whose policies limit no frame passed `paidia verify` and the Astro integration's check | it fails (a page with no policy at all gets a warning, and fails with `--host none`; Astro's `security.csp` gets the sources from the integration): give the page's policy `frame-src` (or `child-src`, `default-src`) without `*`, a scheme alone or a host `*`, as `frame-src 'self'` | none |

## Files from a CDN through the page's import map (D151)

| Before | Now | `sed` |
|---|---|---|
| a page with `embed.js` or `defineFrom()` from a CDN needed no import map | it adds `<script type="importmap">{"imports":{"@paidia/core/":"https://cdn.jsdelivr.net/npm/@paidia/core@VERSION/"}}</script>` in `<head>`, before its first module script, and the map's hash in `script-src` (`paidia headers --importmap <url>` prints both); without it nothing from the CDN runs | none |
| `defineFrom(".../cdn/element/", { integrity })`, with the hash of `cdn/element/chunks.json` | `defineFrom(".../cdn/mapped/", { integrity })`, with the hash of `cdn/mapped/chunks.json` (the release text gives it); the loader refuses the table of `cdn/element/` | none: change the directory and the hash in the `defineFrom` call |
| `cdn/element/` carried the loader's guard and `paidiaModuleUrl` | only `cdn/mapped/` does; `cdn/element/` is for a page's own origin | none |

## The element's small surface (D139)

`<paidia-playground>` keeps a form control's members, its content's, `playground`, `ready` and
`run()`, `activate()`, `stop()`, `reset()`, `focus()`. The rest is the model's, which
`await el.ready` gives (or `el.playground`, once it is there).

| Before | Now | `sed` |
|---|---|---|
| `el.ready`, a promise of nothing | `el.ready` resolves with the model, once the element has made it; it loads the element's code at once. After a change of an attribute that makes a new playground (`language`, `base`, `scope`, `remote`, `variant`, `autorun`, `diff`), read it again | none |
| `el.state` | `el.playground?.state` (undefined before the model; `:state()` and `playground-state` as before) | `s/el\.state\b/el.playground?.state/g` |
| `el.outputs` | `el.playground?.outputs` | `s/el\.outputs\b/el.playground?.outputs/g` |
| `el.diagnostics` | `el.playground?.snapshot.diagnostics` | `s/el\.diagnostics\b/el.playground?.snapshot.diagnostics/g` |
| `el.selection` | `el.playground?.selection` | `s/el\.selection\b/el.playground?.selection/g` |
| `el.marked` | `el.playground?.snapshot.marked` | `s/el\.marked\b/el.playground?.snapshot.marked/g` |
| `el.linked` | `el.playground?.snapshot.linked` | `s/el\.linked\b/el.playground?.snapshot.linked/g` |
| `el.output(id)`, idle before the model | `el.playground?.output(id)`, or `(await el.ready).output(id)` | `s/el\.output(/el.playground?.output(/g` |
| `el.isLive(output)`, false before the model | `(await el.ready).isCurrent(output)` | `s/el\.isLive(/(await el.ready).isCurrent(/g` |
| `el.isStale(snapshot)`, false before the model | `(await el.ready).isStale(snapshot)` | `s/el\.isStale(/(await el.ready).isStale(/g` |
| `el.tokens()`, empty before the model | `(await el.ready).tokens()` | `s/el\.tokens(/(await el.ready).tokens(/g` |
| `el.progressOf(id)` | `(await el.ready).progressOf(id)` | `s/el\.progressOf(/(await el.ready).progressOf(/g` |
| `el.act(output, item, action)` | `(await el.ready).act(output, item, action)`; since D229 one object, below | `s/el\.act(/(await el.ready).act(/g` |
| `el.insertText(text)` | `(await el.ready).insertText(text)` | `s/el\.insertText(/(await el.ready).insertText(/g` |
| `el.seed(snapshot)`, which waited for the model | `(await el.ready).seed(snapshot)` | `s/el\.seed(/(await el.ready).seed(/g` |
| `el.cancel(output)` | `el.stop(output)` | `s/el\.cancel(/el.stop(/g` |
| `el.applyChanges(changes)` | `(await el.ready).applyChanges(changes)`, or `el.playground` once it is there | `s/el\.applyChanges(/(await el.ready).applyChanges(/g` |
| `el.hover(at)` | `(await (await el.ready).feature("lsp")).hover(at)` | none |
| `el.inlayHints(range)` | `(await (await el.ready).feature("lsp")).inlayHints(range)` | none |
| `el.mark(ranges)` | `(await (await el.ready).feature("marks")).mark(ranges)` | none |
| `el.link(ranges)` | `(await (await el.ready).feature("marks")).link(ranges)` | none |
| `el.shareLink()` | `(await (await el.ready).feature("share")).shareLink()` | none |
| `el.flush()` | `(await (await el.ready).feature("storage")).flush()` | none |
| `el.clearStored()` | `(await (await el.ready).feature("storage")).clearStored()` | none |
| `el.openKey(key)` | `(await (await el.ready).feature("storage")).openKey(key, fallback)`: `fallback` is the program where nothing is kept under `key` | none |
| `el.packageExamples()` | `(await (await el.ready).feature("examples")).list()` | none |
| `command="--stop"` stopped the runs and the engine | it presses the Stop control: the run in progress stops and the engine stays, as with `el.stop()`; `el.release()` lets the engine go | none |
| ten commands (`--run`, `--activate`, `--stop`, `--reset`, `--edit` and five more); `--run` on a check-only package ran nothing | every built-in control is a command (`--pin`, `--keymap` too), and a site's control is one if its definition says `command: true`; `--run` presses Run, which activates a check-only package | none |
| the element dispatched four events of the model (`playground-items`, `-state`, `-diagnostics`, `-link`) | it dispatches every event of the model: `playground-input` and each event a site's feature emits too; `preventDefault()` on a cancelable one cancels it for the feature | none |
| `:state()` held the model's states and the element's own | it also holds each state a feature holds (a site's: `:state(acme--graded)`) | none |
| `<paidia-control>` and `<paidia-items>` named the same model again in `playground-bind` when they were made again for it | each view names a model once, as `<paidia-output>` did | none |
| `playground(page).call(name)` and `.get(name)` of `paidia/testing` reached the element | they reach the model (`await el.ready`): `get("code")`, `get("snapshot")`, `call("output", id)`; `code()` and `setCode()` stay the element's `value` | `get("value")` to `code()` |

## The editor's extension point and a control's keys (D138)

| Before | Now | `sed` |
|---|---|---|
| a control's `press(pg, event, snapshot)` got a `Playground` | it gets a `Model` (`paidia/core`): the core's members and `feature()`, which a model from `createModel()` is too. A feature's method is reached through `feature()`; a feature's snapshot key may be missing, and a control's `snapshot.capabilities` is missing on a model without `lsp` | `pg.format()` to `(await pg.feature("lsp")).format()`, `pg.pin(…)` to `(await pg.feature("diff")).pin(…)` |
| `EditorOptions.extensions`, the site's CodeMirror extensions given to `createEditor` | gone: the model extends `editorExtensions` into the editor through `extend()` | none: call `editor.extend(extensions)` after `createEditor` |
| `EditorOptions.onRun(event)`, called on Ctrl/⌘+Enter (an editor of the site's own, `attach(host, { editor })`) | `EditorOptions.onKey(event)`, called with each `keydown`; `true` when the key pressed a control (`keyed()` of `paidia/controls`, Run's `Mod-Enter` among them) | none: call `options.onKey?.(event)` in the editor's `keydown` listener, and `event.preventDefault()` when it returns `true` |
| `defineControl({ key })` took a key with no Ctrl, Alt or Meta (`a`, `Shift-x`, `Escape`, `Tab`) | it throws a `TypeError`: such a key types or moves in the editor, and no control takes it; F1 to F24 stay allowed | none: give the control a key with `Mod`, `Alt` or a function key |

## One host for every feature (D137)

| Before | Now | `sed` |
|---|---|---|
| `model.loadFeature(name)` | `model.feature(name)`; a site's feature by its name is the one `use()` installed | `s/\.loadFeature(/.feature(/g` |
| a feature's `host.document(get)`, which returned the way to remove it | `host.document.contribute(get)`, which returns `{ invalidate(), remove() }`; `get` may return nothing | `s/host\.document(/host.document.contribute(/g` |
| `host.onCode(listener)` | `host.document.onCode(listener)` | `s/host\.onCode(/host.document.onCode(/g` |
| `host.link(methods).request(method, params, { signal })`, and the type `Link` | `host.engine.call(METHOD.hover, params, { signal })` with a row of `METHOD` from `paidia/core`; leave `textDocument.uri` out, the host names the document. The answer of a query is a `Deferred`: `.validate(schema)` reads it | none: name the row |
| a `DocumentPart` without a name | `name` is required: a cell's id or label, what a message calls the part | add `name` |
| the `playground-input` event with no detail | `detail` is `{ output }`, the output whose inputs changed | none |
| an editor of the site's own (`attach(host, { editor })`) offered `setServer`, `link`, `mark`, `decorate`, `diagnostics()` and `onDiagnostics()`, and took the options `disable` and `onHover` | nothing calls them: the language server's session and the marks reach an editor as the features' parts, through `extend()` (D138) | none: drop them, and offer `extend()` for the session and the marks |
| `setServer((start, disable) => sessionExtensions(s, start, disable))` on the built-in editor | `editor.extend(sessionExtensions(s, start, disable))`; the `lsp` feature does this for each editor itself | none |
| `pg.hover(at)`, `inlayHints`, `diagnosticsSettled`, `complete`, `signatureHelp`, `definition`, `references`, `highlights`, `foldingRanges`, `codeActions`, `applyCodeAction`, `format`, `rename`, `command` on a `Playground` | the `lsp` feature's: `(await pg.feature("lsp")).hover(at)` | `s/\bpg\.(hover\|complete\|format\|rename)\(/(await pg.feature("lsp")).\1(/g` (with `-E`; the same for each name) |
| `pg.mark(ranges)`, `pg.link(ranges)` | `(await pg.feature("marks")).mark(ranges)`; a call once it is in is synchronous | none |
| `pg.diff(a, b)`, `pg.pin(output)` | `(await pg.feature("diff")).diff(a, b)`, `.pin(output)` | none |
| `pg.examples()` | `(await pg.feature("examples")).list()` | none |
| `pg.flush()`, `pg.clearStored()`, `pg.openKey(key, fallback)` | the `storage` feature's: `(await pg.feature("storage")).flush()` | none |
| `pg.shareLink()` | `(await pg.feature("share")).shareLink()` | none |
| `pg.nameRemoteHost(element, options)` | `(await pg.feature("remote")).nameRemoteHost(element, options)`; the feature is there only with a remote | none |
| `model.hasFeature(name)` | `model.installed(name) !== undefined`, which does not load it either | `s/\.hasFeature(\([^)]*\))/.installed(\1) !== undefined/g` |
| `host.run.beforeRun((by) => …)` and `host.hold(({ by }) => …)` gave a site's feature the reader's event or autorun's token | `beforeRun((kind) => …)` and `hold(({ kind, check }) => …)`: `"reader"`, `"site"` or `"auto"`, as the kernel judged the start; the event stays with the kernel (D123, D137) | none: compare `kind` where you compared `by` |
| `pg.diagnostics`, `pg.capabilities`, `pg.marked`, `pg.linked`, `pg.hovered`, `pg.uses` | the snapshot's keys: `pg.snapshot.diagnostics`; reading one no longer loads the `marks` feature | `s/\bpg\.(diagnostics\|capabilities\|marked\|linked\|hovered\|uses)\b/pg.snapshot.\1/g` (with `-E`) |

## The npm package in two trees (D135)

| Before | Now | `sed` |
|---|---|---|
| `paidia/element`, `/element/define`, `/highlight`, `/items`, `/controls` and `/loader` were the built files of `cdn/element/`, with a CodeMirror and a kernel inside | the modules of `dist/`, with CodeMirror and the other packages imported by name; the site's bundler makes the chunks. The names are the same | none: build the site again |
| a file of the package by its path: `node_modules/paidia/testing/serve.js`, `node_modules/paidia/conformance/exercises.js`, `node_modules/paidia/build/cli.js` | below `dist/`: `node_modules/paidia/dist/testing/serve.js`; use an export or the command `paidia` where there is one | `s#node_modules/paidia/(testing\|conformance\|build\|core)/#node_modules/paidia/dist/\1/#` (with `-E`) |
| the default playgrounds directory of elements in a site's bundle was the directory above the bundle's chunk | `/paidia/`, as for `paidia` | none: if yours is elsewhere, `configure({ base: "/…/" })` before any Run |
| two copies of Paidia on a page (a script tag for `define.js`, and a bundle that imports `paidia`) each had settings of their own | the second one's `configure()` and playgrounds fail with `PlaygroundError` code `two-copies`; a wrapper from npm beside the script tag works | none: load one of them. With a script tag, import `configure` from the script's own address |
| an export of the elements as the address of a file that a page loads as it is (`import.meta.resolve("paidia/element")`) | `paidia/cdn/element/index.js`, by the export `./cdn/*`; since D148 no export (below) | none |

## Wrappers native to their frameworks (D127)

| Before | Now | `sed` |
|---|---|---|
| React, Preact: `code`, `defaultCode`, `onCodeChange(code)` | `value`, `defaultValue`, `onChange(value, detail)` (since D219 `onInput` in Preact); `detail.by` says who wrote | `code=` to `value=`, `defaultCode=` to `defaultValue=`, `onCodeChange` to `onChange` |
| Vue: `v-model:code`, `@code-change` | `v-model` (`modelValue`), `defaultValue`, `@input(value, detail)` | `v-model:code` to `v-model` |
| Svelte: `bind:code`, `defaultCode`, `oncodechange` | `bind:value`, `defaultValue`, `oninput(value, detail)` | `bind:code` to `bind:value` |
| Angular: an attribute-only component with a `code` input | one standalone component per element: `[(value)]` (a `model()`) or `[formField]` of a signal form (`FormValueControl<string>`, no `ControlValueAccessor`), `(edited)` for the detail, `(touch)`, typed outputs; no zone.js; `@angular/core` 19 or later, `@angular/forms` 21.1 or later for `[formField]` only | `[code]` to `[(value)]` |
| `<template>` children of the element (setup, prelude, tests, examples) | props, set as properties of the element: `setup`, `prelude`, `tests`, `examples` | pass them as props |
| A slot as a child with a `slot` attribute | a prop (`runIcon`, `stopLabel`; a slot named like an attribute, `toolbar`, is `toolbarSlot`), a Svelte snippet, a Vue named slot, an Angular `slot="…"` child; each is drawn in a `<span slot>` | rename the prop |
| `StaticCode`'s `html` prop (`paidia/react/server`) | `tokens` (`{ from, to, classes }`, from `highlightRanges` or `Highlighter.tokenize`): spans, no HTML | pass tokens |
| `playgroundStore(pg)` (Svelte) | `playgroundState(() => pg, (s) => s.state).current`: a slice of `select()` | pass a pick |
| `paidia/solid`: `Playground`, `PlaygroundOutput`, `PlaygroundItems` (Solid components that drew the views), the item components (`ItemView`, `CodeItem`, `TreeItem`, `TableItem`, `DiagnosticsItem`, `VerdictsItem`, `GraphItem`, `SvgItem`, `CustomItem`, `TextItem`, `AnsiItem`) and `RemoteNotice` (D126) | the same three names, generated wrappers of the elements, and `PlaygroundControl`; an item's view is plain DOM in the element, one chunk each; `Playground` takes `value`, `defaultValue` and `onInput(value, detail)` | none |
| `paidia/solid`: `createPlayground`, `trackPlayground`, `untracked` | `createModel` from `paidia/core`; `createPlaygroundState(model, pick)` is an accessor over a slice, and `const [model, ref] = createElementPlayground()` gives the model of an element (pass `ref` to `Playground`) | `createPlayground(` to `createModel(` |
| `paidia/solid`: `configure` | `configure` from `paidia/element/define` | change the import |
| `paidia/solid`: `createTranslator`, `registerLocale`, `createMessages`, `MessagesContext`, `useMessages`, `Catalogue`, `MessageKey`, `Translator` | `createTranslator`, `registerLocale` and the types from `paidia/i18n`; an element takes `messages`, so the context is gone | change the import |
| `paidia/solid`: `failureText`, `formatBytes`, `formatSeconds`, `playgroundStatus` | `paidia/controls` | change the import |
| `paidia/solid`: `addStyleSheet`, `setDefaultStyles`, `linkerFor`, the item components and the toolbar parts | `configure({ defaults })` and the element's parts and slots (D106); `linkerFor` and `wrapMappings` are gone with the item components (D126) | none |
| `paidia/solid`: the types `PlaygroundOptions`, `PlaygroundState`, `RunResult`, `Diagnostic`, … | `paidia/core` and `paidia/element`; `PlaygroundModel` and `PlaygroundSnapshot` also from `paidia/solid` | change the import |
| `paidia/solid/playground.css` | no export: the element adopts its default sheet; `paidia/static.css` styles the static view and the themes (`paidia/themes/*.css`) give a look | delete the import (or take a preset) |
| `solid-js` and `@solidjs/web` as required peers of `paidia` | optional peers (`>=2`), needed only by `paidia/solid`; `packages/solid` and its build plugin are gone | none |
| a rule of your own on `.pg-item-frame > .pg-item` (an item's element was the frame's child) | an item's view sits in `div.pg-item-body` (`display: contents`) inside the frame, so the item is its grandchild | `s/\.pg-item-frame > \.pg-item/.pg-item-frame .pg-item/` |

## The editor ladder, one language-server client, read-only in place (D114)

| Before | Now | `sed` |
|---|---|---|
| `configure({ lsp: "client" })`, `configure({ lsp: "session" })`, the playground option `lsp`, `settings().lsp` | gone: the model's language-server session is the only client | delete the key |
| `core/lsp.ts` (`languageClient`), `core/flush.ts`, the `lsp` chunk, `@codemirror/lsp-client` | gone; `Connection.transport()` and `withLocale()` of the kernel with them | none: the session sends `didOpen`, `didChange` and `didClose` itself, and `session.flush()` takes the place of `flush(client)` |
| a headless model's queries on the default client answered only `hover` and `inlayHints` | all the session's queries (`complete`, `signatureHelp`, `definition`, …) work with no editor, on the default rung | none |
| `Editor.setLanguageServer(extension)`, `Editor.setSession(session)` | `Editor.setServer(extensions)`, given the extensions of `core/editor-lsp.ts` (`sessionExtensions`); since D137 `editor.extend(sessionExtensions(…))` (above) | `setSession(s)` becomes `setServer((start, disable) => sessionExtensions(s, start, disable))` |
| `Editor.hover(position)`, `Editor.inlayHints(range)`, `HoverInfo`, `HintInfo` | gone: ask the model (`pg.hover(at)`, `pg.inlayHints(range)`; since D137 the `lsp` feature's, above) | none |
| the rename key (F2) and the references list of the library client; the phrases `New name`, `rename` and `Reference list` | gone with it; format (Shift+Alt+F) and definition (F12) stay. The model's `rename()` and `references()` work | none: they are back (docs/plan.md D94): F2 asks for the new name, Shift+F12 lists the references, Ctrl+. the code actions; `format`, `rename` and `code-actions` are toolbar names |
| a playground always had the editor, CodeMirror and the language server together | `editor="none"` keeps the page's `<pre>` and downloads no editor (read-only is implied), `editor="basic"` is CodeMirror alone, `editor="full"` (the default) adds the server's diagnostics, hover, completion and the rest in the chunk `editor-lsp`; the attribute, the property `editor` and `pg.update({ editor })` are live | none: nothing changes at the default |
| changing `readonly` (or `readOnly`) at run time made the editor again | it reconfigures the editor in place: the selection, scroll position and history stay; a read-only editor refuses edits, format, rename and code actions | none |
| module names `editor` and `lsp` in `modules.ts` and `docs/modules.md` | `editor-basic` and `editor-lsp`; `lsp` is gone (D117 gave the name to the `lsp` feature's module), `markdown` loads at first use | none |

## Loading near the viewport (D110)

| Before | Now |
|---|---|
| Each element loaded its code (the model, the view, the editor) when it was connected, on or off screen | when it comes within one viewport of the visible area; `load="eager"` on the element gives the old behaviour, `load="idle"` and `load="click"` load later still |
| A test or script that waited for an element below the fold to mount (`:state(mounted)`, `.pg-toolbar`) | scroll it near first, or ask for `ready` (`await el.ready`), which loads it at once; the editor still waits until the element is seen, as before |
| `@codemirror/lsp-client` rendered a server's Markdown with `marked` from the editor's chunk | `marked` is a chunk of its own, fetched when a server's Markdown first needs it (a hover, a completion's documentation, `inspect`): a Markdown answer waits for it, and a page that never shows one never downloads it (D114) |

## Workers by role (D113)

| Before | Now |
|---|---|
| A package's workers all started at the first Run or the first editor | by role: the `outputs` workers when the code runs, the `lsp` worker when an editor with a server (or a query) needs it; a page that only runs code downloads and starts the `outputs` workers alone |
| An `outputs` worker could lean on the `lsp` worker having started (a file only the server lists, a message only it sent) | it must work alone: list every file it reads in its own variant (a file two workers list is fetched once); `paidia check` runs the workers that serve `outputs` alone and fails what does not answer (`outputs alone`) |
| Run's size label summed every worker's files, a shared file once per worker | the label is the role's download, each file once; `paidia site` writes `variants[].roles` (`{ outputs?, lsp? }`) and a variant's `bytes` and `runBytes` count a shared file once |
| `Connection.start(role, why)` started every worker; `Engine.activate()` was one call for all | `start(role, why, { roles })` and `activate(roles)` start the workers of the roles named (`run` and `action` mean `outputs`, `lsp` means `lsp`); with no roles `activate()` starts all; `Connection.package.downloadOf(roles)` says a role's download |

## The name Paidia (D104)

The project, its packages, elements, command and Nix names are Paidia's now. Nothing keeps the
old names working: change them all at once, then rebuild the built directory (its `index.json`
changed too).

| Before | Now |
|---|---|
| `github:playgroundkit/code-playgrounds`, `github.com/playgroundkit/…` | `github:paidia-dev/paidia`, `github.com/paidia-dev/…` |
| `playgroundkit/languages`, `playgroundkit.github.io` | `paidia-dev/languages`, `paidia-dev.github.io` |
| the Cachix cache `playgroundkit` | `paidia`, key `paidia.cachix.org-1:8nN9nLJeh2GZU7xmBZT16aSqcBaI2wGMNZHVew72TIM=` |
| the npm package `code-playgrounds`, imports `code-playgrounds/…` | `paidia`, `paidia/…` |
| `@code-playgrounds/protocol`, `/worker`, `/remote` | `@paidia/protocol`, `/worker`, `/remote` |
| `lib.mkLanguageNpm`'s default name `@playgroundkit/<id>` | none: `name` is required |
| `<code-playground>`, `<code-playground-output>`, `<code-playground-items>` (and in CSS selectors) | `<paidia-playground>`, `<paidia-output>`, `<paidia-items>` |
| `CodePlayground`, `CodePlaygroundOutput`, `CodePlaygroundItems`, `CodePlaygroundElement`, … | `PaidiaPlayground`, `PaidiaOutput`, `PaidiaItems`, `PaidiaPlaygroundElement`, … |
| the command `playgrounds` (`playgrounds check`, `site`, `serve`, …) | `paidia` (`paidia check`, …) |
| the cascade layer `code-playgrounds` (`.static`, `.themes`) | `paidia` (`paidia.static`, `paidia.themes`) |
| `virtual:code-playgrounds` (Astro) | `virtual:paidia` |
| the default base `/playgrounds/` | `/paidia/` |
| the link directory `.playgrounds` (`file:.playgrounds`, `.playgrounds-protocol`, `.playgrounds-worker`) | `.paidia` (`file:.paidia`, …) |
| the flake input `playgrounds` in the docs, `inputs.playgrounds` | `paidia`, `inputs.paidia` |
| `perSystem.playgrounds.languages`, `.engines`, `.base`, `.site`, … | `perSystem.paidia.…` |
| `services.playgrounds-remote`, the unit `playgrounds-remote.service`, `bin/playgrounds-remote` | `services.paidia-remote`, `paidia-remote.service`, `bin/paidia-remote` |
| `PLAYGROUNDS_SECCOMP`, `PLAYGROUNDS_BWRAP` | `PAIDIA_SECCOMP`, `PAIDIA_BWRAP` |
| `index.json`'s `"playgrounds": 2`; the wire's `playgrounds: 1`, `playgrounds-remote.1`, `"playgrounds-remote"` | `"paidia": 2`; `paidia: 1`, `paidia-remote.1`, `"paidia-remote"` (rebuild; a remote and its pages move together) |
| the store's database `playgrounds` and key prefix `playgrounds:` | `paidia`, `paidia:`; edits saved under the old names are not read |
| the root `package.json`'s `playgrounds.version` | `paidia.version` |

The rewrite, in a project's root (GNU sed; review the diff):

```sh
sed -i -E \
  -e 's#github(:|\.com/)playgroundkit/code-playgrounds#github\1paidia-dev/paidia#g' \
  -e 's#playgroundkit/languages#paidia-dev/languages#g' \
  -e 's#playgroundkit\.github\.io#paidia-dev.github.io#g' \
  -e 's#playgroundkit\.cachix\.org-1:[A-Za-z0-9+/=]+#paidia.cachix.org-1:8nN9nLJeh2GZU7xmBZT16aSqcBaI2wGMNZHVew72TIM=#g' \
  -e 's#playgroundkit\.cachix\.org#paidia.cachix.org#g' \
  -e 's#@playgroundkit/#@paidia/lang-#g' \
  -e 's#@code-playgrounds/#@paidia/#g' \
  -e 's#code-playgrounds([/@"]|\.(static|themes))#paidia\1#g' \
  -e 's#(virtual:|@layer )code-playgrounds#\1paidia#g' \
  -e 's#code-playground-output#paidia-output#g; s#code-playground-items#paidia-items#g' \
  -e 's#code-playground([^-s.]|$)#paidia-playground\1#g' \
  -e 's#CodePlaygroundOutput#PaidiaOutput#g; s#CodePlaygroundItems#PaidiaItems#g' \
  -e 's#CodePlayground#PaidiaPlayground#g' \
  -e 's#(file:|/)\.playgrounds#\1.paidia#g' \
  -e 's#(inputs\.|perSystem\.)playgrounds\b#\1paidia#g' \
  -e 's#\bplaygrounds\.(languages|engines|base|precompress|site|host|custom|languagePackages)#paidia.\1#g' \
  -e 's#playgrounds-remote#paidia-remote#g; s#PLAYGROUNDS_(SECCOMP|BWRAP)#PAIDIA_\1#g' \
  -e 's#\bplaygrounds (check|exercises|precompute|compose|engines|worker|headers|verify|serve|theme|frames|site)\b#paidia \1#g' \
  -e 's#/playgrounds/#/paidia/#g' \
  $(rg -l -i 'playgroundkit|code-playground|playgrounds')
```

By hand: the flake's `outputs = { playgrounds, … }` argument and a link directory named in
ignore lists (`.playgrounds` in `.gitignore`, Biome, treefmt, `tsconfig.json`); re-link
`nix build .#npm` to `.paidia`, run `npm install --install-links=false`, then
`npm install --install-links=true` (the lock only), and remove the link
([`guide.md`](guide.md) says why).

## The licence (D73)

The framework is MIT OR Apache-2.0 (2026-12-05), where it was GPL-3.0-or-later. `packages/remote`
stays AGPL-3.0-or-later and `templates/` 0BSD.

| Before | Now |
|---|---|
| the `paidia` npm package `GPL-3.0-or-later AND (MIT OR Apache-2.0)`; a root `LICENSE` with the GPL | `MIT OR Apache-2.0`; `LICENSE-MIT` and `LICENSE-APACHE` |
| a language package or site that bundled the elements under the GPL's terms | no copyleft duty: keep the copyright notice (MIT) or the licence and notices (Apache-2.0) |
| `GPL-3.0-or-later` in a `source.json` or `package.json` of a package that copies the framework's files | `MIT OR Apache-2.0` |

## Status in the toolbar (D106)

| Before | Now |
|---|---|
| The line `part="status"` above the code: the download, the start, the language server | an indicator beside Run (`part="indicator"`, with `indicator-track`, `-arc`, `-cross`); `status` is one line below the code, only for a failure of the package, the engine or the language server that no output shows (a run's failure is in its output only) |
| The running line (`pg-status-running`) in an output | the indicator (in the toolbar, or the pane's own with `controls`) |
| `::part(status)` styled to place or hide the download line | `::part(indicator)` |
| The message keys `runSized` and `activateSized` ("Run ({name}, {size})") | `downloadSize` ("({size})": the language is not in the visible words), in its own part `run-size`; Run's label is `run`, `refresh` or `activate`; its name and tooltip are `downloadWords` ("Run: downloads Echo, 2.8 MB") |
| Run's, Stop's and Reset's text as one text node | `<part>-label` and, for Run, `<part>-size`; slots `run-icon`, `run-label`, `stop-icon`, `stop-label`, `reset-icon`, `reset-label` (`refresh-…` of an output) |
| A page's text children of the element that fill a slot were part of plain-text code | children with a `slot` attribute are not code |
| Run's label turned into "Loading…" while the package loaded; the message key `loading` | Run keeps its label, is disabled and `aria-busy`; the indicator carries the words; `loading` is gone and `loadingLanguage` is speech only |
| `pg-run`, `pg-stop`, `pg-reset` as `inline-block` buttons | the same classes, `inline-flex` with a 4px gap |
| `playgroundStatus(pg, t)` for the status line | still the words; `playgroundActivity`, `outputActivity` and `playgroundFailure` give what the indicator shows |
| states: `loading`, `activating`, `running`, `failed` | the same, plus `busy` and `problem` (what the indicator shows) |

## The new elements

Nothing keeps an old name working (2026-12-05): the attributes and methods below are read no
more and warn nothing.

| Before | Now |
|---|---|
| `outputs="…"` on `<paidia-playground>` | `tabs="…"` |
| `storage="browser"` | `storage="indexeddb"` |
| `id="x"`, which made a share link | `id="x" share`: `id` names the playground, `share` allows the link |
| the storage key `<pathname>#<id>` moved to `<pathname><search>#<id>` on first read | not moved: set `storage-key` to the old value, or keep the reader's edits under it |
| `el.seed(output, items)` | `el.seed(snapshot)`, a snapshot from `output(id)` or a build; since D139 `(await el.ready).seed(snapshot)` |
| `el.run(output, args)` | `el.run(output, { args })` (a second argument is the options object) |
| `PlaygroundOptions.legacyStorageKeys` | removed |

Removed without a replacement of the same name:

| Before | Now |
|---|---|
| `<script src=".../element/code-playground.js">`, the one file with every entry's exports | `.../element/define.js` registers the elements; import from `index.js`, `highlight.js` or `items.js` beside it |
| `playground-ready` event | `state.editorReady` (the `playground-state` event, or `playground(page).ready()` in tests) |
| `data-status`, `data-output` on the host | the same attributes on the pane inside the shadow root; CSS states `:state(running)`, `:state(stale)`, … on the host |
| `el.items()`, `el.status()`, `el.declaredOutputs()` | `el.output(id)` (a snapshot with `items` and `status`), `el.outputs`; since D139 `el.playground?.output(id)`, `el.playground?.outputs` |
| `run` event detail `trigger: "user"` | `run.by` and `run.trigger` in the detail of `playground-items` |
| the former blue-and-GitHub colours | the default look changed (D76): transparent frame, hairlines mixed from the text colour, calmer syntax colours, quiet buttons. Keywords, strings and the like use other hues now (`--pg-red` is errors and deletions only). To keep a former colour, set its token (`--pg-accent: #0969da`, `--pg-token-keyword: #cf222e`, `--pg-bg: #fff`, `--pg-code-bg: #f6f8fa`, `--pg-border: #d0d7de`); [styling.md](styling.md) lists them all |
| `data-theme` on an ancestor | `color-scheme` (`light dark` follows the system); see [styling.md](styling.md) |
| `import … from "paidia/protocol"` and `"paidia/worker"` (the exports `./protocol` and `./worker`) | `@paidia/protocol` and `@paidia/worker` (D82; add the packages to the project's `package.json`) |
| `packages.npm-workers`, `lib.npmWorkersOverrides` | `lib.npmWorkerOverrides` (the scoped packages alone) |
| `lib.mkPlaygrounds { pkgs; … }` | `lib.mkPlaygrounds pkgs { … }` |
| `perSystem.paidia.custom.<id> = package` | `perSystem.paidia.languages.<id>.package = package` |
| a deep import of `paidia/element/…` files | `paidia/element`, `/element/define`; a page that loads the files as they are takes `paidia/cdn/element/…` (D135) |
| `playgrounds/core/*` imports | `paidia/core`, `paidia/element`, `paidia/highlight`, `paidia/items` |
| imports from `playgrounds/*` (the npm package's former name) | `paidia/*` |
| graph SVG in item events | `graphSvg(item)` from `paidia/items` |
| `remarkPlaygrounds`, `satteriPlaygrounds`, `copyInto`, `joinBase` from `paidia/astro` | `remarkPlaygrounds` from `paidia/remark` (the integration adds it itself); `copyInto` and `joinBase` are in `paidia/build`'s source (`build/copy-site.ts`), not exported (since D148 exported, below); Sätteri's plugin is the integration's alone |
| `RemarkOptions`, `playgroundHtml`, `partOf`, `PartsByLanguage` of the Astro plugin | `MarkdownOptions` (`paidia/remark`); `renderStatic` from `paidia/static` writes the element |
| a fence's `label="…"` with its spaces and a trailing space kept | the value is trimmed and cleaned like every fence attribute (docs/fences.md) |

The import rewrite, in a project's root:

```sh
sed -i -e 's#"paidia/protocol#"@paidia/protocol#' \
  -e 's#"paidia/worker#"@paidia/worker#' $(rg -l 'paidia/(protocol|worker)')
```

What a page does before the element's code has loaded is unchanged in kind: attributes and
properties work at once, and a method (`run()`, `stop()`, …) loads the code and returns a promise
that waits for it. [elements.md](elements.md) lists every member.

## The languages moved to their own repository

Every ready-made language, `packages.site` and the demo site are in
[`paidia-dev/languages`](https://github.com/paidia-dev/languages). This repository is the
framework and holds no real language. A flake that used a language from here changes its input:

| Before | Now |
|---|---|
| `inputs.paidia.url = "github:paidia-dev/paidia"`, used for its languages | `github:paidia-dev/languages`, whose `flakeModules.default` imports the framework's module and fills its registry; the framework is its input `paidia` |
| `packages.<lang>` (`.#ocaml`, `.#haskell`, …) | the same names in `languages` |
| `engines.<id>` (`inputs.paidia.engines.ocaml pkgs { … }`) | `inputs.languages.engines.<id>`, with the same arguments |
| `lib.ocamlCheck`; `lib.mk<Lang>Engine` (`mkOcamlEngine`, …) | `lib.ocamlCheck` of `languages`; its `engines.<lang>` |
| the flake module's built-in engines, `paidia.languages.<id>.enable` of a language | the same option, once `languages`' module is imported; with only this repository's module, `paidia.engines` is empty and a language needs `package` or an engine registered there |
| `packages.site` (the repository's site) | `packages.site` in `languages` |

A site that only makes a language (`lib.mkLanguage`, `lib.checkLanguage`) or builds the
directory from packages (`lib.mkPlaygrounds`) needs no change. A language's checks that drive
the engine import `paidia/conformance`.

## The next API (D78)

Each work package adds its rows here as it lands: a `sed` line a site or a language can run.

| Before | Now | `sed` |
|---|---|---|
| `sanitize` imported from `core/lsp.ts` or `core/sanitize.ts` (internal) | gone: markup from a server becomes nodes only through the kernel's `toNodes` (`kernel/html.ts`, internal), which returns the cleaned nodes, never a string to parse again (D111) | none: show text with `textContent` |
| `assemble` stores a file over 25 MiB as parts of 24 MiB | a file over 16 MiB, as parts of at most 16 MiB; `--part-bytes <size>` or `mkLanguage { partBytes }` says another size, so a package with a file between 16 and 25 MiB gets a new manifest | |
| `fallbackChain(tag)` in `core/i18n.ts` (`pt-BR`, then `pt`) | `localeChain(tag)`: CLDR's order, script found by `maximize()` (`pt-BR` is `pt-Latn-BR`, `pt-Latn`, `pt-BR`, `pt`; `zh-TW` reads a `zh-Hant` catalogue; `no` reads `nb`) | none |
| `checkCatalogue(c, { complete: true })` | the option is gone; `catalogueWarnings(c)` lists missing keys, texts equal to English's and a missing `@name`; `checkCatalogue(c, { maxLength })` also refuses markup, a text over its limit and a plural family without every category its language uses (a catalogue with `graphLabel_one` and `graphLabel_other` only fails for Arabic) | none |
| `packages/locales/<tag>.json` for a shipped catalogue | `locales/<tag>.json` at the repository root, beside the generated `en.json`, `en.notes.json` and `en.po`; `*.notes.json` is never a catalogue | `git mv packages/locales locales` |
| `Translator.locale` the asked tag, `Translator.dir` the asked language's direction | `locale` is the tag every `Intl` formatter takes: the asked tag when a catalogue speaks that language, else the texts' (English: `fr` without a catalogue formats as `en`); `dir` is the catalogue's `@dir`, else CLDR's for the texts' language; `lang` is new | none |
| `MessageOverrides` of an element, `$lang` only left out | `@name` and `@dir` are left out too | none |
| `?pg-lsp=session` in the page URL (chose the language-server client for a visit) | no setting is read from the URL (D105); there is one client (D114) | none |
| `consent: "site"` as a top-level setting (named for the remote, D78; not read by any code yet) | `configure({ sandbox: { consent: "site" } })`: every setting that lowers a protection sits under `sandbox` (D105) | none |
| sandbox consent for a remote read by no code (D105) | `sandbox.consent` is read: `"ask"` holds a press of Run back and shows the notice until the reader agrees; `"site"` skips it (D93); the default is now `"notice"` (below) | set `consent: "site"` only where your readers were told; otherwise nothing |
| the site's `run()` of code from a share link, another user's program or a remote change, before the reader ran it (it ran) | rejects with `PlaygroundError` code `foreign-code`; the reader's Run lifts it for that code; `code = …` with a text of the site's own is refused only if a link held that text too (`loadText(text, { provenance: "site" })` says it is the site's) (D105, D115) | none: run it from the reader's control, or set `code` |
| a package directory's `index.json` named the frame documents its packages ran in (`frames`, `sandbox.frames`) | only the elements' own directory's are read: the default base (the built directory beside the elements, `configure({ base })` or the first source), the copies `configure({ frames })` names, or the text `embed.js` and `defineFrom()` pin; a third party's package runs in your frames (D68) | none |
| a bundled page that named its playgrounds directory only with `base` on each element ran in that directory's frames | the frames come from the default base, `/paidia/` in a bundle (D68, D135) | none: if the directory is elsewhere, call `configure({ base: "/…/" })` (from `paidia/element/define`) before any Run |
| `frames: "auto"` with no pinned document served the frame by URL from any origin | only from the page's own origin; from another the frame is inline from a pinned document (`embed.js`, `defineFrom()`), else `PlaygroundError` code `frame-policy` (D88, D247) | none: serve the directory from the page's origin, or copy the documents (`paidia frames`) and call `configure({ frames: "<their URL>" })` |
| an `index.json` whose `blobs`, package `path` or catalogue `path` was absolute or left its directory | refused with `package-invalid`; `paidia site` refuses such an npm package (D51) | none: rebuild with `paidia site` |
| `paidia verify` read a frame document's policy only | it also fails a frame document that is not the framework's: not named by its content, another script or element, another kind's policy (D68) | none: rebuild the directory with `paidia site` |
| `embed.js` read the `data-*` of the first tag in the document with its `src` | only of its one tag in `<head>`; a second tag with its `src`, or its tag in `<body>`, configures nothing and logs why (D88) | none: keep one tag, in `<head>` |
| `data-frames="<url>"` on `embed.js`'s tag served the copied frame documents | refused and logged: `data-frames` takes `inline` or `auto`; the site's own script calls `defineFrom()`, then `configure({ frames: "<url>" })` (D88) | none |
| `data-sources` resolved against `document.baseURI` (a `<base>` element moved it) | against `location.href`, the page's own address (D88) | none |
| `configure({ sources, base, frames, frameDocument, integrity })` could change after playgrounds ran | they freeze when the first engine starts; a change throws `PlaygroundError` code `sandbox-frozen`, the same value passes (D105) | none: configure them once, before any playground runs |
| the settings `configure` held could be changed through what the page read back | the page reads frozen snapshots; `configure` copies its argument (D105) | none |
| with a loader on the page, a lazy import of a URL no chunk table listed went ahead unchecked | refused (`ChunkError`, code `integrity`) unless the URL is on the page's own origin (D88) | none |
| a `<link rel="modulepreload">` of a CDN chunk beside `embed.js` or `defineFrom()` | the loader refuses to start unless the link carries the table's `integrity`; never preload a chunk yourself (D88) | none: remove the link |
| `entry.highlighter` of a `CatalogEntry` (now `PackageEntry`, from `packageIndex(base).language(name)`) | `highlighterOf(entry)` from `paidia/highlight`: the entry holds a call that fetches the grammar (`entry.grammarSource()`, D121), the highlighter is made on first use (D111); a promise since D121 (below) | `sed -i -E 's/([A-Za-z_$][A-Za-z0-9_$]*)\.highlighter\b/highlighterOf(\1)/g'` |
| `Registry`, `registry()`, `Language` from `paidia/core`; `Registry`, `registry()` from `paidia/solid` | gone: engines stay in the kernel (D111); `packageIndex(base)` reads packages, a playground runs code | none |
| `createPlayground({ registry })`, `pg.registry` | the option is gone (`base`, `scope` and `remote` choose the engine); `pg.packages` is the index of packages | `sed -i 's/\.registry\b/.packages/g'` (then remove a `registry` option by hand) |
| the item views' `registry` prop (`ItemView`, `CodeItem`, `CustomItem` of `paidia/solid`) | `packages`; the components are gone since D126 (above) | `sed -i 's/registry={/packages={/g'` |
| `run(output, { by: "reader" })`, `activate({ by: "reader" })`, `act(…, { by: "reader" })` | a `TypeError`: pass the event that caused the call, `{ by: event }` (or `"site"` for the site's own call). Only a trusted, recent, unused click, Enter, Space or Mod+Enter on a control that names the act counts (D115) | `sed -i 's/by: "reader"/by: event/g'` (then make sure `event` is the handler's) |
| `{ remote: true }` in `run()` as the reader's consent to a remote | a `TypeError`: the notice's own button agrees, and `remote.allow(by)` takes the press (D115) | none: remove it |
| a script's `element.click()`, `dispatchEvent(new MouseEvent("click"))` or a framework's test click on Run admitted a link's program | does not: only the browser's own press counts (D115) | none: drive the page with `paidia/testing` (`playground(page).run()`, or Playwright's `locator.click()`, which the browser makes trusted) |
| a foreign document admitted by Run stayed admitted for any later `run()` | admitted by hash and class; the reader's typing after their first press carries it; `code = …` with a foreign text that a playground of the page holds, or held before, stays foreign: a site that sets a text of its own which a link may hold too, an example say, writes `loadText(text, { provenance: "site" })`; a document is as foreign as its most foreign part (D115) | none |
| a host `activate()` of a foreign document opened it in the language server | no worker receives a foreign document before the reader presses Run or Activate (D115) | none |
| `sandbox: { renderers: "default" }`, `paidia site --renderers default` | `"default"` is refused: package renderers do not run unless you say `"package"` or list ids, in the build (`--renderers package`) and in `configure` (D115) | `sed -i 's/renderers: "default"/renderers: "built-in"/'` for the same behaviour; `"package"` for the old |
| a package from a source `configure({ sources })` did not list, or with no `integrity` where the site requires it, ran as the site's | foreign: an empty grammar, no renderer, never remote, in an engine of its own; where `integrity` is required, error `integrity-required` (D115) | none: list the source, or pin the package |
| a link in server or package Markup showed only its words | shows `(host)` after them; a link whose query and fragment exceed 64 characters is its text only (D115) | none |
| `import type { Launcher } from "paidia/core"` | from `paidia/conformance`, beside `Engine` (D111) | `sed -i 's#type { Launcher } from "paidia/core"#type { Launcher } from "paidia/conformance"#'` |
| `Highlighter`, `highlighterOf`, `Grammar`, `escapeHtml` from `paidia/core` | from `paidia/highlight` (`Token` stays a type of `paidia/core`) (D112) | `sed -i -E 's#(Highlighter\|highlighterOf\|escapeHtml\|Grammar)(.*) from "paidia/core"#\1\2 from "paidia/highlight"#'` (a mixed import by hand) |
| `pg.tokens()` right after `await pg.ready` | empty until the highlighter's chunk has loaded; the first call starts it and `subscribe` listeners hear when it is there (D112) | call it again after the next notification, or use `highlightRanges()` of `paidia/highlight` |
| `configure({ sandbox: { level: "frame" } })` (the only value the key took) | the key is gone: any `level` is an unknown key and throws a `TypeError` (D119) | delete the key |
| a `configure({ sandbox })` after the first engine started was `sandbox-frozen` whatever it changed | a call may still make a switch stricter (a shorter `network` list, fewer `renderers`, `consent: "ask"`), and only a wider or changed one is `sandbox-frozen`; build the directory with the same stricter value, else the next engine is a `sandbox-mismatch` (D119) | none |
| a package's grammar was translated on every page | `assemble` also writes `<name>.compiled.json` (manifest `grammar.compiled`: the grammar with its patterns translated, which a page reads in place of the grammar file) where it gives the same tokens; `lib.mkLanguage` does it too, unless `compileGrammar = false`; a package without it is translated as before (D121) | none |
| `highlighterOf(entry)` from `paidia/highlight`, used as a value | returns a promise: the grammar is fetched when it is first asked for, not when the package index makes the entry; `entry.grammar` is the grammar's scope name (D121) | `(await highlighterOf(entry))` |
| the element's `code` property (D118) | `value` (and `defaultValue`, the page's own text); the detail of `playground-change` keeps `code`: `{ changes, code, by }`. The wrappers kept their `code` prop until D127 gave them `value` (above) | `sed -i 's/\.code\b/.value/g'` on the element's properties; `[code]` becomes `[value]` |
| `sandbox.consent` defaulted to `"ask"` (D109, D118) | `"notice"`: the Run the framework draws reads "Run on *host*" and its press sends; your own button and `run()` still ask | set `consent: "ask"` to keep the question on every press |
| the playground's toolbar and panes drawn by Solid; `paidia/solid`'s `<Playground>` inside the element (D118) | plain DOM in `packages/view`, all of it, rich views included (D126); `<Playground>` of `paidia/solid` is now the generated wrapper (D127) | none |
| `packages/solid/playground.css` | `packages/view/playground.css`, adopted by the element; no npm export of it | none |
| `configure({ sandbox: { autorun: false } })` (the only value the key took) | `"marked"` (default) or `"off"`; `false` throws a `TypeError`. A playground carrying `autorun` (attribute, fence flag, `data-pg-autorun`, `defaults.autorun`) now runs its own text near the viewport. `upgrade()` accepts `data-pg-autorun`: a site that wraps untrusted Markdown sets `"off"` and builds with `--autorun off` (D123) | delete the key, or set `"off"` |
| the core's option `autorun: { near, hash }`, `hash` the `documentHash()` of the page's text; `autorun.hash` in what a feature's condition reads | `autorun: { near, code }`: the text itself (D123); a mark without `code` never runs | none: give the text |
| the modules `chain`, `diff-fence`, `fence`, `items-html`, `markdown`, `messages`, `messages-base`, `prefix` and `snapshot` of `@paidia/protocol`, from the package or a subpath (`@paidia/protocol/fence`): `composeDocument`, `parseFence`, `resolveMarkers`, `itemsToHtml`, `itemsToMarkdown`, `validateSnapshot`, `checkCatalogue`, `Messages` and the rest of their names | `paidia/data`, one entry, the same names (D132), for a site or a build that installs `paidia` (`@paidia/data` alone for a program that needs no more). A language package's worker is built with `@paidia/protocol` and `@paidia/worker` only and no longer has them. `@paidia/protocol` keeps the manifest, JSON-RPC, the methods, the items (`itemsToText`, `validateItems`, `parseAnsi`), the validators and `PlaygroundError` | none: split a mixed import by hand |
| `PlaygroundError`, `ERROR_CODES` and the types `PlaygroundErrorCode` and `PlaygroundErrorDetails` from `paidia/data` | the class and the types from `@paidia/protocol`, which `paidia` depends on (D132); `paidia` itself still exports the class. `ERROR_CODES` is gone: the type `PlaygroundErrorCode` names each code | split the import by hand: `import { PlaygroundError } from "@paidia/protocol"` |
| `tokens()` gave a new `Token[]` at each call | the same `readonly Token[]` until the code changes (D137) | copy it before changing it: `[...pg.tokens()]` |
| `EditorOptions.unavailable()` returned an English sentence, and `EditorOptions.label` was always there (an editor of the site's own, `attach(host, { editor })`) | `unavailable()` returns a message's key, and `label` is there only when the playground has one, beside `name`, the language's name (D137) | say the key: `createTranslator(lang)(options.unavailable())` from `paidia/i18n`; `options.label ?? t("editorLabelNamed", { name: options.name })` |
| a worker's answer to `playground/produce` or `playground/action` with a `status` other than `ok` and `error`, or with `items` that is no list, was shown as a result (D133) | the run fails with the reason; `initialize`, `playground/reset` and the parameters of a server's own requests and diagnostics are checked the same way; a server's message before its answer to `initialize`, or of a role its worker does not serve, is refused or dropped (`docs/protocol.md` §4.5) | none: answer as `docs/protocol.md` §5.2 says; `paidia check` finds it |
| a key that `configure()` does not know, at the top or inside a value (`sanbox`, `sources[0].integrty`), was ignored | throws a `TypeError` that names it and, at the top, lists the keys (D134); so does one whose value is `undefined`. A key that is not enumerable is still ignored | correct or delete the key |
| `configure()` and `configure(null)` did nothing | throw a `TypeError` (D134) | `configure({})`, or no call |
| an instance of a class given to `configure()`, or inside its argument, or a plain object of another window (an `<iframe>`'s) | throws a `TypeError`: the settings are a plain object of the page, and a `URL` is taken as its text (D134) | `{ ...settings }`, with the accessors of the class written out |
| an `integrity` of `configure()` that is no Subresource Integrity value (empty, a bare hash, a part of one) passed for a pin, and the browser checked nothing | throws a `TypeError` (D134) | the value that `paidia site` prints, or no `integrity` |
| a `base` on another origin beside `sources` passed with no pin | throws `integrity-required` (D109, D134) | `configure({ integrity })`, or list the directory in `sources` with its own |
| a wrong `configure({ features })` or `configure({ editorExtensions })` was a console error, and a feature registered twice too | throws a `TypeError` at the call; the same `when` and `load` under an id again are a repeat, other functions throw (D134) | correct the value; call it from a module that runs once, since a module that runs twice makes new functions |
| an unknown key in the `sandbox` option of `paidia/astro` or `paidia/vite` was ignored | fails the build (D134) | correct or delete the key |
| a feature's `host.link(methods, notifications)`, and `Link.notify("$/cancelRequest", { id })` to cancel a query (`paidia/core`) | `link(methods)`; `request(method, params, { signal })`, and aborting the signal cancels the query; a query about another document than the playground's is a `TypeError` (D133); since D137 `host.engine.call` (above) | none: drop the second argument, pass an `AbortSignal` |
| `define.js` (the script tag) took `data-upgrade` from any script on the page that loaded it, also a second one or one in the body | only from the one script in `<head>` that loads it; another upgrades nothing and says so in the console (D88) | none: move the tag into `<head>`, once; or call `upgrade()` from a script of yours |
| `serve()` of `@paidia/worker` called a handler with whatever parameters came | a request whose parameters do not fit the method's schema is answered `InvalidParams` before the handler, and such a notification is dropped (D133) | none |
| the remote's limits: a key it did not know was ignored, a number was used as written | a key it does not know, a value that is not a whole number, or one out of its range stops the start, naming the file and the key; with the NixOS module it fails the build (D142) | none: correct or delete what the error names |
| `matches` and `headersAt` of `paidia/serve`; a `headers.json` rule served by `paidia serve` matched only exactly or by a prefix before a final `*` | `headersAt` and `patternMatches` of `paidia/headers`; `paidia verify` reads `*` anywhere and `:name` in a site's `_headers` as Cloudflare and Netlify do; `paidia serve` serves `headers.json`, whose patterns hold neither (D142, D75) | none: import `headersAt` from `paidia/headers` |
| `BUILT_IN` of `paidia/controls`, the eager built-in definitions | gone: every built-in control is a row of one internal table; `isBuiltIn(name)` says whether a name is one, `loadControl(name)` gives its definition, lazy or not (D116) | none: `await loadControl(name)` for each name you read |
| `defineControl()` checked the name alone, kept the object it was given, and a site's control could name the act `run` or `activate` in its state | it throws a `TypeError` that names the member: a name without a dot or taken, no `state` function, a `press` or `view` that is no function, a `key` that is not one stroke in CodeMirror's notation, that names no key the browser gives (`Mod-ENTER`), that another control has, or that is Enter with Ctrl or Meta (the reader's chord to run), a `command` other than `true`, `messages` or `needs` that are no list of strings, a member `Control` does not have, or no plain object. It keeps a frozen copy of the definition's own members and lists, and `control()` drops a site's control's `act` (D116, D137) | correct what the error names. A control of yours that runs for the reader: `data-pg-act="run"` on its own button or in its `view`, or a button with `command="--run"`. Set every member before the call: later changes to the object are ignored |
| `defineItemView()` kept any spec and said what was wrong in the console when the first item was drawn | it throws a `TypeError` that names the member: a kind the framework draws (`text/html` too), a name that is not `application/vnd.<package>.<name>+json`, a second view of one kind, a missing `schema`, a `view` that is no function, a member it does not have, or no plain object. It keeps a frozen copy of the spec's own members (D140) | correct what the error names. Set every member before the call: later changes to the object are ignored |
| `solidHydrationHash()` of `paidia/astro`; the integration added the hash of Solid's hydration script to every site with `security.csp` | `paidia({ inlineScripts })`: each inline script Astro does not hash, as its text or its `sha256-` hash, named in the site's configuration; nothing is added without it (D139) | none: pass the text between the tags of `generateHydrationScript()` of `@solidjs/web` in `inlineScripts` |
| `paidia/react` took React 18; its components were made with `forwardRef` | React 19 or later: each component is a function that takes `ref` as a prop (D139) | none: upgrade to React 19 |
| `paidia` took `@codemirror/commands` `^6.11.1`, `@codemirror/search` `^6.7.2`, `@codemirror/view` `^6.43.15` as peers, and depended on `marked` 15 | `^6.11.2`, `^6.7.3`, `^6.44.3`; `marked` 18 and `w3c-keyname` 2 | none: update those CodeMirror packages |
| `schema.json()` of a schema of `@paidia/protocol/schema`; `document(id, schema, defs)` of that module | `json(schema)` and `document(id, schema, defs)` of `@paidia/protocol/schema-json`, which print from the schema's `kind` and `args` (D133) | none: write `json(s)` for `s.json()`, and import `json` and `document` from `@paidia/protocol/schema-json` |
| `named(name, schema, description)` of `@paidia/protocol/schema`, a schema printed with a `title` | gone: put the schema in `document()`'s `defs` under its name and refer to it with `lazy(name, () => schema)`, or add `title` to what `json()` prints (D133) | none |
| a schema of `@paidia/protocol/schema` was `{ kind, check, json }` | `{ kind, check, args }`, frozen with its arguments; `make(kind, check, ...args)` makes a schema of a kind of your own, which `schema-json` prints only if it knows the kind (D133) | none |
| the types of the bare elements: `paidia/types/vue` | `@paidia/vue/types` (D148) | `sed -i -E 's#(^\|[^-./@[:alnum:]_])paidia/types/vue#\1@paidia/vue/types#g'` |
| `paidia/types/svelte` | `@paidia/svelte/types` (D148) | `sed -i -E 's#(^\|[^-./@[:alnum:]_])paidia/types/svelte#\1@paidia/svelte/types#g'` |
| `paidia/types/solid` | `@paidia/solid/types` (D148) | `sed -i -E 's#(^\|[^-./@[:alnum:]_])paidia/types/solid#\1@paidia/solid/types#g'` |
| `Engine` and `readerToken()` of `paidia/testing` under Node | `@paidia/core/testing/node`, which resolves under Node and for types only, never in a browser build; `@paidia/core/testing` keeps `playground()` and the test server (D148) | `sed -i -E 's#\{ (Engine\|readerToken)(, (Engine\|readerToken))? \} from "paidia/testing"#{ \1\2 } from "@paidia/core/testing/node"#'` (a mixed import by hand) |
| `paidia/react/server` | `@paidia/react/server` (D148) | `sed -i -E 's#(^\|[^-./@[:alnum:]_])paidia/react/server#\1@paidia/react/server#g'` |
| `paidia/react` | `@paidia/react`, a package of its own (D148) | `sed -i -E 's#(^\|[^-./@[:alnum:]_])paidia/react#\1@paidia/react#g'` |
| `paidia/preact/signals` | `@paidia/preact/signals` (D148) | `sed -i -E 's#(^\|[^-./@[:alnum:]_])paidia/preact/signals#\1@paidia/preact/signals#g'` |
| `paidia/preact` | `@paidia/preact` (D148) | `sed -i -E 's#(^\|[^-./@[:alnum:]_])paidia/preact#\1@paidia/preact#g'` |
| `paidia/vue` | `@paidia/vue` (D148) | `sed -i -E 's#(^\|[^-./@[:alnum:]_])paidia/vue#\1@paidia/vue#g'` |
| `paidia/svelte` | `@paidia/svelte` (D148) | `sed -i -E 's#(^\|[^-./@[:alnum:]_])paidia/svelte#\1@paidia/svelte#g'` |
| `paidia/solid` | `@paidia/solid` (D148) | `sed -i -E 's#(^\|[^-./@[:alnum:]_])paidia/solid#\1@paidia/solid#g'` |
| `paidia/angular` | `@paidia/angular` (D148) | `sed -i -E 's#(^\|[^-./@[:alnum:]_])paidia/angular#\1@paidia/angular#g'` |
| `paidia/astro/Playground.astro` | `@paidia/astro/Playground.astro` (D148) | `sed -i -E 's#(^\|[^-./@[:alnum:]_])paidia/astro/Playground\.astro#\1@paidia/astro/Playground.astro#g'` |
| `paidia/astro`, the integration | `@paidia/astro` (D148) | `sed -i -E 's#(^\|[^-./@[:alnum:]_])paidia/astro#\1@paidia/astro#g'` |
| `paidia/core`, the model | `@paidia/core` (D148) | `sed -i -E 's#(^\|[^-./@[:alnum:]_])paidia/core#\1@paidia/core#g'` |
| `paidia/cdn/…` as a module, by the export `./cdn/*` (`import.meta.resolve("paidia/cdn/element/index.js")`) | no export: the files stay in the package's `cdn/` and load by their address, from the site's own copy or `https://cdn.jsdelivr.net/npm/@paidia/core@VERSION/cdn/…` (D148). The next row's `sed` leaves such a line alone | none: `rg 'paidia/cdn/'` finds them; give each file's address |
| `copyInto` and `joinBase`, in the source of `paidia/build` and not exported | `copyInto` and `joinUrlPath` of `@paidia/core/build`, beside `checkSandboxRecord`, `formatFindings` (the failed checks of `verifySite` as text) and `inlineScriptHashes`: what the Astro integration builds on (D148) | `sed -i -E 's#\bjoinBase\b#joinUrlPath#g'` |
| every other subpath of `paidia`: `paidia/element`, `/element/define`, `/highlight`, `/i18n`, `/locales/<tag>`, `/themes/<name>.css`, `/static.css`, `/build`, `/testing`, `/conformance`, … | the same subpath of `@paidia/core` (D148) | `sed -i -E '/paidia\/cdn\//!s#(^\|[^-./@[:alnum:]_])paidia/#\1@paidia/core/#g'` |
| the specifier `paidia`, the model (`import … from "paidia"`) | `@paidia/core` (D148) | `sed -i -E "s#(from \|import\(? ?)([\"'])paidia([\"'])#\1\2@paidia/core\3#g"` |
| a path into the package, `node_modules/paidia/dist/…` | `node_modules/@paidia/core/dist/…` (D148) | `sed -i -E 's#node_modules/paidia([/"])#node_modules/@paidia/core\1#g'` |
| a CDN address, `https://cdn.jsdelivr.net/npm/paidia@VERSION/cdn/…` | `https://cdn.jsdelivr.net/npm/@paidia/core@VERSION/cdn/…` (D148) | `sed -i 's#/npm/paidia@#/npm/@paidia/core@#g'` |
| `packages.npm`, `nix build paidia#npm` | `packages.npm-core`; each framework's package is `packages.npm-<framework>` (`npm-react`, …, `npm-astro`) (D148) | `sed -i -E 's,(packages\.\|paidia#)npm([^-[:alnum:]_]\|$),\1npm-core\2,g'` |
| the link `.paidia` and `"paidia": "file:.paidia"` in a site's `package.json` | `.paidia-core` and `"@paidia/core": "file:.paidia-core"`; a framework's package is linked as `.paidia-<framework>` too (`nix build paidia#npm-react --out-link .paidia-react`, `"@paidia/react": "file:.paidia-react"`), then the lock is refreshed as [frameworks.md](frameworks.md#installing-from-the-nix-store) says (D148) | `sed -i -E 's,file:\.paidia",file:.paidia-core",g; s,--out-link \.paidia$,--out-link .paidia-core,'` |
| the dependency `"paidia"` in a site's `package.json` | `"@paidia/core"`, and the framework's package beside it: `npm install @paidia/core @paidia/react` (D148) | `sed -i 's#"paidia": "#"@paidia/core": "#' package.json` |
| a framework (`react`, `vue`, …) as an optional peer of `paidia` | a peer of its own package alone (`react` and `react-dom` of `@paidia/react`); `@paidia/core` has no framework among its peers, and each framework package has `@paidia/core` as a peer, so a page holds one copy of it (D148) | none: install `@paidia/<framework>` beside `@paidia/core` |
| `host.outputs.produce(id, { range })` in a site's feature | `host.model.run(id, { range })`, which returns a promise (D117, D150) | `sed -i 's/host\.outputs\.produce(/host.model.run(/'` |
| a site's feature declared `install(host, core)`, and `(Feature \| CoreFeature)[]` as `needs` | a site's feature is `install(host)` alone, `needs` is `Feature[]`; the core's own features are `Feature<Api>` (D117, D150) | none: remove the second parameter |
| `disable` took 5 of its words (`rename`, `folding`, `definition`, `format`, `references`, `highlight`, `code-actions` were ignored) | each of the twelve words of `EDITOR_FEATURES` (`@paidia/data`) is honoured (D150) | none |
| `@paidia/solid` props `readOnly` and `htmlFor` | `readonly` and `for`, as Solid's JSX spells the attributes (D127, D150) | `sed -i -E 's/\bhtmlFor=/for=/g; s/\breadOnly=/readonly=/g'` on Solid sources only |
| `(ask)` of `@paidia/angular` emitted the detail | the `CustomEvent`: `event.detail`, `event.preventDefault()` (D127, D150) | none: write `$event.detail.prompt` for `$event.prompt` |
| `@angular/core` `>=19`, `@angular/forms` `>=21.1` and `svelte` `>=5` as peers | `>=22`, `>=22` and `>=5.7` (D148, D150) | none: upgrade the framework |
| `itemView` and `controlView` typed their context and control `unknown` by default; Vue's took any component | `SiteItemCtx`, `BoundControl` and `ControlViewContext` by default; Vue's read the props from the component (D127, D150) | none |
| `@paidia/protocol/<module>` (`/schema`, `/text`, `/outputs`, …), and a root name not in its list | the root's names (`packages/protocol/public.ts`); the rest from `@paidia/protocol/internal`, outside semver (D150) | none |
| `WORKER_FEATURES`, `WorkerFeature`; `HOST_FEATURES` with names nothing built | gone; `HOST_FEATURES` is `["input"]` (D150) | none |
| a root name of `@paidia/remote` beyond `serveEngines`, `listen`, `bubblewrap`, `unsafeProcess`, `readSettingsFile`, `listenOptions`, `readSecretFile`, their types, `SOURCE` and `VERSION` | not exported; the test helpers are `@paidia/remote/testing` (D150) | none |
| `Fences`, `fencesFor`, `load`, `normaliseBase` and `Languages` of `@paidia/core/remark` | `@paidia/core/fences`, outside semver (D150) | none |
| `ATTRIBUTES` rows with `live`, `property` and `option` (`@paidia/data`, `@paidia/core/data`) | rows of `type`, `values` and `content` (D150) | none |
| these names of `@paidia/data` and `@paidia/core/data`: `AttributeRow`, `AttributeTable`, `AttributeValue`, `CamelCase`, `categoriesOf`, `classToken`, `cleanFenceAttribute`, `codeHtml`, `contentNames`, `CONTROL_ATTRIBUTES`, `DependencyFailure`, `dependencyOrder`, `escapeAttribute`, `escapeText`, `ExtraCategory`, `FENCE_LIMITS`, `FENCE_ROLES`, `GLOBAL_CONTENT`, `isMetaKey`, `ITEMS_ATTRIBUTES`, `KeyOf`, `MARK_TYPES`, `messageKeys`, `optionOf`, `OptionOf`, `OUTPUT_ATTRIBUTES`, `OUTPUT_STATUSES`, `parseAttribute`, `placeholdersOf`, `pluralKeys`, `Prefix`, `prefixLayout`, `PrefixLayout`, `printMarker`, `propertyOf`, `PropertyOf`, `RESOLVE_LIMITS`, `textLines`, `usedDocuments`, `withPrefix` | not exported: each was a part of the framework's own code (D150) | none: use what the reference documents (`docs/fences.md`, `docs/elements.md`) |
| `StaticInput.attributes`, any record | `StaticAttributes`: the attributes a static view writes (D150) | none |
| `node node_modules/@paidia/core/dist/testing/serve.js dist 4310 full` | `npx paidia test-server dist --port 4310 --mode full` (D150, D212) | `sed -i -E 's#(node node_modules/@paidia/core/dist/testing/serve\.js\|(node_modules/\.bin/)?paidia-test-server) ([^ "]+) ([0-9]+) (full\|none\|site)#npx paidia test-server \3 --port \4 --mode \5#'` |
| a browser build that resolved `/serve`, `/build`, `/vite`, `/remark`, `/rehype`, `/markdown-it`, `/precompute`, `/exercises`, `/testing` of `@paidia/core`, or `@paidia/astro` | the `node` condition alone, no `default` (D150) | none |
| the schemas' `$id` under the old base | `https://paidia-dev.github.io/schemas/<file>` (D104, D150) | none |
| `run()` of `<paidia-playground>` typed `Promise<RunInfo>`; `snapshot` of `<paidia-output>` and `<paidia-items>` typed `RunInfo`; `setup`, `prelude`, `tests` typed `string`; a view's `playground` read as `Playground \| Element` | `Promise<RunResult>`; `OutputSnapshot` (and `ItemsDetail \| undefined` for `<paidia-items>`); `string \| undefined`; read as `Playground \| undefined` (D150) | none: read `result.run` for what `RunInfo` held |
| a property or method argument of the wrong type was kept or ignored | a `TypeError` naming the element and the member (`<paidia-playground>.examples: …`): thrown by a setter, `stop()` and `focus()`; the rejection of `run()`, `activate()` and `reset()` (D118, D150) | none |
| `stop()` and `focus()` returned a promise before the element's code loaded | nothing, before and after (D118, D150) | none |
| `Fence.twoslash` | gone; the word is a flag in `Fence.flags` (D150) | none |
| `snapshot.ext[name]`, an `object` for any name | typed by name through `FeatureSlices`: site code that reads a name declares its keys, `declare module "@paidia/core" { interface FeatureSlices { "acme.counter": { n: number } } }`; a name nothing declares is a type error (D152) | none |
| `configure({ features: { id: { when: (declarations) => …, load } } })` | `when: { option: (declarations) => … }`, beside `manifest(manifest, declarations)` and `placement(placement, declarations)`, a built-in feature's conditions; `declarations.options` holds the playground's options; `when` may be left out (D153) | none: wrap the function, `when: { option: … }` |
| `Client`, `Router`, `startNodeWorker` and `NodeWorker` of `@paidia/core/conformance` | `startPackage(dir, { variant?, roles? })`: `pkg.open` and `pkg.diagnostics` for a document, `pkg.produce` and `pkg.action` for a run (the streamed items included), `pkg.request`, `pkg.notify` and `pkg.onNotification` for any other message; `roles: ["outputs"]` starts the workers of Run alone (D155) | none |
| `Engine`, `Launcher` and `Launched` of `@paidia/core/conformance` | `startPackage`, whose runs have the page's limits and restarts; a test that drives the engine itself imports them from `@paidia/core/testing/node`, outside the semver guarantee (D155) | none |
| `Timeout` of `@paidia/core/conformance`, a run's or request's limit (`error instanceof Timeout`) | the page's `PlaygroundError` (`@paidia/protocol`): `error.code === "timeout"`, with `error.output`, `error.step` and `error.ms` (D155) | none |
| the message key `theLanguage` ("the language"), filled into `{name}` of `downloading`, `downloadingPercent`, `starting`, `restarting` before the language's name is known | gone: those sentences, and `loadingLanguage`, have whole forms of their own for that case, `downloadingUnnamed`, `downloadingPercentUnnamed`, `startingUnnamed`, `restartingUnnamed`, `loadingLanguageUnnamed` (D103); a site's catalogue drops `theLanguage` (`checkCatalogue` names it as unknown) and translates the five | none |
| `createPlayground({ notes })`, `update({ notes })`: `readonly unknown[]` | `readonly Note[]` of `@paidia/core/data`; a list from JSON needs a cast, `JSON.parse(json) as Note[]`; one the schema refuses gives no notes (D159) | none |
| `new RpcError({ code, message, data })` of `@paidia/core/conformance` | `new RpcError(code, message, data)`, as `@paidia/worker`'s, which now carries `data` too and sends it from `serve()` (D159) | none |
| `METHOD.<row>.limits.<limit>` and a request's `METHOD.<row>.admits` typed as their values (`30000`, `"check"`) | typed `number` and `"none" \| "check"` (a run's row keeps `"run"`); code that needs a value reads it at run time (D159) | none |
| a kit option `checkPackage` does not know (a misspelt probe), ignored | refused: a `TypeError` naming it; `paidia check` exits 2 (D159) | none: fix the option's name |
| `pg.follow(output)` (a view keeps an output current) | `pg.showing(output)`; `follow` is the feature for `follow: "cursor"` alone (D159) | none |
| `el.followDelay = "100"`, `el.runTimeout = "5000"` (a string, written to the attribute) | a number (`el.followDelayMs = 100`), or the attribute; anything else is a `TypeError`. `follow-delay=""` is absent, no longer 0 (D159) | none |
| `.pg-note`, the class of the toolbar's note, in a sheet added with `addStyleSheet` | `.pg-toolbar-note`; `::part(note)` is unchanged, and `pg-note` is a note's box in the code alone (D159) | none: rename the selector |
| a `headers.json` rule whose pattern holds `:name`, `%` or a `*` before its end, or matches a path another matches, a header name other than letters, digits and `-`, a value other than printable ASCII and tabs, a frame's or embed page's rule elsewhere than the build puts it, with no `Content-Security-Policy` or with `frame-ancestors`, or a `page` other than the build's, read by `paidia headers`, `serve`, `verify` or an integration; `--host nginx` with a value holding `$`, `--host caddy` with `{`, `}` or a backslash before a quote or at the end | refused, naming the rule and the field, or the header and the path: `headers.json` holds what the build writes (D75) | none for a directory the build wrote |
| `INPUT_TEXT_MAX` of `@paidia/protocol/internal` | `MAX_INPUT_TEXT_LENGTH`, also in `@paidia/protocol` (D163) | `sed -i 's/\bINPUT_TEXT_MAX\b/MAX_INPUT_TEXT_LENGTH/g'` |
| `INPUT_PROMPT_MAX` of `@paidia/protocol/internal` | `MAX_INPUT_PROMPT_LENGTH`, also in `@paidia/protocol` (D163) | `sed -i 's/\bINPUT_PROMPT_MAX\b/MAX_INPUT_PROMPT_LENGTH/g'` |
| `VENDOR_KIND_MAX` of `@paidia/protocol/internal` | `MAX_VENDOR_KIND_LENGTH`, also in `@paidia/protocol` (D163) | `sed -i 's/\bVENDOR_KIND_MAX\b/MAX_VENDOR_KIND_LENGTH/g'` |
| a run's item from `serve()`, returned or emitted, that the host leaves out (one past `MAX_GOALS`, say): the rest was shown | the run ends with an `InternalError` that names the item, the field and the bound; the items before the misfit are sent, nothing from it on (D163) | none: keep the item within the limits |
| `emit()`, or a run's answer, of a message longer than `MAX_MESSAGE_LENGTH`: the host dropped it, or refused the answer | a text or ANSI item is sent in pieces; any other item ends the run with an `InternalError` (D163) | none |
| `serve({ features })` with a name not of a feature's form (a letter, then letters and digits, at most 32), or more than 64 names: the host read none | a `TypeError` of `serve()` (D163) | none |
| `bubblewrap({ pids })`, the processes and threads of every jail of the remote | `limits.caps.pids` and `limits.defaults.pids` (the settings file, `serveEngines({ limits })`); an engine states its own in `remote.json` (D71) | none: move the number into the limits |
| `jails`, lowered where the memory or the tasks of the service hold fewer; `totalMemoryMiB`, by default `jails` times `defaults.memoryMiB` | three budgets, each counted by what an engine asks for: `jails` (twice the CPUs), `totalMemoryMiB` and `totalPids` (the unit's `MemoryMax=` and `TasksMax=`, less what the remote needs itself); a jail takes 12 MiB beside its own memory (D71, D238) | none: to keep memory for other services, lower `memoryMax` or set `totalMemoryMiB` |
| `@codemirror/lint` in `editorExtensions` found the language server's problems on `full` (`lintGutter()`, `forEachDiagnostic()`, `nextDiagnostic()`, `openLintPanel()`) | it finds none: the editor keeps its problems itself (D169). They are `snapshot.diagnostics`, the server's, and an output's items of the kind `application/vnd.playground.diagnostics+json`, a run's; F8 and Ctrl/⌘+Shift+M go through both. A site's own `linter(source)` is drawn beside them | none |
| `@codemirror/lint`, a dependency of `@paidia/core` | gone (D169): a site that imports it names it in its own `package.json` | none: `npm install @codemirror/lint` |
| F8, Shift+F8, Ctrl/⌘+Shift+M and Ctrl/⌘+F with the focus in the code: a site's `keymap.of()` in `editorExtensions`, else the browser | the editor's: the problems and the search in the code (D169); a control's `key` wins, and a site's keymap with `Prec.high` | none: `Prec.high(keymap.of([…]))` |
| `--pg-highlight-read` and `--pg-highlight-write` were the ground of the other places of the name at the cursor | they are the colour of a ring around them (D185). A value with little opacity can hardly be seen: set a full colour, or leave the token out for the accent | none |
| Run had the attribute `disabled` during a run | it is `aria-disabled` and keeps the focus (D185); `disabled` is there when the whole playground is disabled. A test that presses Run waits for `:not([aria-disabled="true"])` | `s/::part(run):disabled/:state(running)::part(run)/g` |
| selected code kept the colours of its syntax | it is black, or white on a dark page: they were too faint there (D185). `--pg-selection-fg` sets the colour; a share of `currentColor` is black in Chromium | none |
| the tints of marks, bands and linked code were strong enough to be the only sign | they are 6 or 8 % of a colour, and a bar, a line or a number tells each (D185). A sheet that hides the sign brings the stronger tint back with its token (`--pg-mark`, `--pg-ins`, `--pg-del`, `--pg-band-1`, …) and checks the contrast | none |
| an output's pane had its padding alone above the items | with items it is 10 px taller, for the line that says the output may be out of date (D185); `::part(outdated) { display: none }` takes line and place away | none |
| `itemsToHtml` wrote a program's error stream and a problem without a word for what it is | it writes one before each ("Error output:", "Warning:") as a `<span class="pg-sr">`, which `static.css` hides from sight and not from a screen reader (D185). A page without that sheet hides the class itself, or shows the words | none |
| `::part(outdated) { display: none }` took the line above an output's items away | the line is also there during a run, and says what a run does that takes over 3 seconds as `::part(running)` (D188) | none: hide `::part(outdated)` and `::part(running)` |
| a long word in an output's text scrolled sideways | it wraps (D185); `::part(item-text), ::part(item-ansi) { overflow-wrap: normal }` brings the scrolling back | none |

## What a program prints is one item (D177)

The `text/x-ansi` items a run sends one after another on one stream are one item, which grows. A
listener that draws only the items it has not seen misses what is added to the last one:

```js
el.addEventListener("playground-items", ({ detail }) => {
  for (const item of detail.items.slice(seen)) out.append(draw(item)); // misses what an item gains
  seen = detail.items.length;
});
```

`detail.items` is always the whole output. Draw it whole, or let the framework do it
(`<paidia-output>`, `itemsToText(items)`):

```js
el.addEventListener("playground-items", ({ detail }) => {
  out.replaceChildren(...detail.items.map(draw));
});
```

| Before | Now | `sed` |
|---|---|---|
| `playground-items`, `Run` and the snapshot had an item for each piece of text a program printed | they have one item for the text of one stream that nothing interrupts; its `data.text` grows | none: draw the whole list, not what is past the last index |
| an iteration of a `Run` got every batch, however late | one that lags or begins late gets the newest of each output, which holds all the items so far, and always the final one | none: to hear of each batch, listen to `playground-items` |
| on `change`, the items of a run's answer took the place of what the run had streamed | they follow it, as on any trigger | none: answer with what was not streamed, or with no items |
| `applyItems()` kept each `text/x-ansi` item | it joins the ones that only print, on the same stream | none: give an item an `id` to keep it apart |
| `paidia check` compared the status of an example only where the example has `expected` | it compares every example's | none: an example whose Run answers `error` says so, `"status": "error"`. It has one `status` for all the outputs Run produces, so a program for which they answer differently cannot be an example |

## What fails says so (D229)

| Before | Now | `sed` |
|---|---|---|
| an error of a feature's function came out of `pg.code = …`, `run()`, `reset()`, `undoReset()` or `dispose()` | it is reported with the feature's name (`window`'s `error` event), and the call goes on. A run still fails with what `run.beforeRun` throws and does not start without what `document.contribute` was to give | none: listen for `error` on the window in place of a `catch` around the call |
| a second `use()` of a feature whose `install` threw said that something of it was there already | it installs anew, and throws the feature's own error if that fails again | none |
| the console said `the feature acme.x did not load:`, or nothing if it loaded and its `install` threw | an uncaught error, `the feature "acme.x" did not load: …`, or `was not installed: …` where its `install` threw | none |
| `pg.act(output, item, action, args, { by: event })` | `pg.act({ output, item, action, args, by: event })` | none: the five move into one object |
| an option that `run()`, `activate()`, `reset()` or `undoReset()` does not take was ignored (`run("run", { timeout: 9 })`), and a string for a list was read letter by letter (`{ argv: "-v 3" }`) | a `TypeError` that names the option and what it takes | none: `timeoutMs`; `argv: ["-v", "3"]` |
| `reset()`, `undoReset()` and the hints' `useSolution()` read every word in `by` as the site's own call | a `TypeError` for any but `"site"`, as in `run()` | none: pass the event, or nothing |
| `el.stop(null)` threw while the playground was made, and it was never drawn; `run(output, null)` counted as no options | `null` is no argument: a `TypeError` at the call, of the element and of the model | none: leave the argument out |
| after `dispose()` a call failed with whatever was missing first (a `TypeError`, an `Error`), and `ready` resolved | a `PlaygroundError`, `cancelled`: "the playground was disposed" | none |
| a run emptied the output when it started, and one that failed left it empty | what an earlier run showed stays until the run has something of its own; `output(id)` has `earlier: true` then, and `::part(outdated)` says so. The run's events and result are as before | none: a check that waits for an output's text waits for the run's `status` too |
| on `change`, and with `live`, `playground-items` held the last run's items until the new one's first | it holds the run's own alone | none: `output(id)` is what shows |
| a run that a later run of its output replaced had no last `playground-items`, and its result held what the output showed by then; an output the run did not come to had what an earlier run gave | the run ends with a last event (`final`, `cancelled`) before the later one begins, and its result holds what it gave alone | none |
| a `run()` that rejected and that nobody awaited was silent | an unhandled rejection of the page | none: await it, or `.catch()` where the refusal does not matter |

## Whose an edit in the editor is (D192)

| Before | Now | `sed` |
|---|---|---|
| every edit that a CodeMirror extension of the site's made was the reader's, unless marked `Transaction.remote` | it is the reader's if it names a `userEvent` or is made while the reader's key or press in the editor is handled. Any other makes the code foreign, which runs after the reader's press only | none: give an edit that an extension makes for the reader later, or by itself, a `userEvent` (`view.dispatch({ changes, userEvent: "input.format" })`) |
| an edit marked `Transaction.remote`, or that an editor of the site's own reported as `remote`, left `provenance` as it was, and no event told of it | it makes the code foreign, and `playground-change` tells of it with `by: "foreign"` | none |

## One command for a built site's pages (D195)

| Before | Now | `sed` |
|---|---|---|
| `paidia annotate <site> <playgrounds>`, then `paidia precompute <site> <playgrounds>` | `paidia pages <site> <playgrounds>` does both, in that order, and starts each language once; `--only notes` or `--only outputs` does one | none |
| `annotateSite(site, options)` and `precomputeSite(site, options)` of `@paidia/core/build` | `buildPages(site, options)`, with `only: ["notes"]` or `only: ["outputs"]` for one; it gives a `PagesReport` | none |
| `@paidia/core/precompute` (`precomputePage`, `Precomputer`) | gone: `buildPages` of `@paidia/core/build` computes a site's pages | none |
| the Astro integration's `annotate: true` | `notes: true` | none |
| `--engines` and `--remote` ran every package through the remote, so a site with both kinds of language was computed twice | the packages the remote holds run through it, the others in this process, in one run | none |
| a page with an error stopped `annotate` there, with the pages before it written | every page is read, every problem said, and then no file is changed | none |
| `precompute` said "no package for x" for each language it met | the build says once how many playgrounds a missing package leaves out, and for each fence in a language the playgrounds do not have, that it stays a code block ([fences.md](fences.md#mistakes)) | none |
| no build ran a playground without `precompute`; the Astro integration built a site with a broken one | `paidia pages` and the Astro integration run every playground, and one that ends with an error fails the build | none: write `fails` in the fence of one that is meant to fail and `untested` in one that is not to be run (`data-build="fails"`, `data-build="untested"` in HTML), or turn the step off (`--only notes,outputs`; `runs: false` in Astro) |
| a catalogue of the site's own took the place of the shipped one of its tag, by `configure({ messages })`, `registerLocale()` or `paidia site --messages`, and a second one the place of the first: a key it lacked was English | it lies over it, key by key (D204): a key it lacks is the shipped translation, or the first one's | none; copies of the shipped texts may go: `{ ...de, run: "Los" }` is `{ run: "Los" }` |
| an `en.json` among the files of `--messages` was written and never read | an error when it says other words than the built-in ones | give them with `configure({ messages: { en: { … } } })` |

## How a host serves the built directory (D68)

| Before | Now | `sed` |
|---|---|---|
| `paidia headers <dir> --base <base> --for <host>` | `--host <host>`, as `paidia verify` (D68) | `sed -i -E '/paidia headers/s/--for (cloudflare\|netlify\|nginx\|caddy)/--host \1/'` |
| `paidia headers … --for json`; `FORMATS` of `@paidia/core/headers` | `paidia headers … --json`; `HOSTS`, the hosts alone | `sed -i '/paidia headers/s/--for json/--json/'` |
| `paidia headers` ignored an option that did nothing in the form given (`--styles` with a directory, `--base` with `--cdn`) | an error that names the option | none: leave the option out |
| `renderFor(host, rules)` of `@paidia/core/headers` | `renderFor(host, data, options)`: it renders the rules of `headers.json` itself and puts the policy a page needs before them; `toHeadersFile`, `toNginx`, `toCaddy` and `toApache` take rules | none: `renderFor(host, rulesFor(data, options))` is `renderFor(host, data, options)` |
| a rendered `headers/nginx.conf` or `headers/Caddyfile` held the rules alone | it begins with the page's policy as a comment, so `paidia verify` finds a file of the version before other than it should be | none: render it again |
| `mergeCsp` took the last of two equal directives, compared names by case, limited scripts, images and connections that the policy left open, and wrote a `frame-src` over a `child-src` | it reads a policy as a browser does, and adds a limit only for frames; a comma (two policies) is a `TypeError` | none |
| `paidia serve <dir>` listened on every network | on `127.0.0.1` alone | `--listen 0.0.0.0:8080` where other machines are to reach it |
| `serveDirectory` served a directory whose `headers.json` it could not read, without its headers, and failed at each request for one it refused | it throws at the call, for a missing directory too; a directory without the file has no rules | none |
| a package's files went to a built directory whatever their names, and a built package from npm to the path its index gave | a file whose name begins with a dot is left out, with a note, and the build fails where the manifest names it; a built package is taken only under its manifest's id, at `packages/<id>.<hash>/` as its files name it, and with blobs and titles that are the files their hashes say, else the build fails | rename a file that the manifest names with a dot; build a language's npm package again with this version |
| message catalogues at `messages/<tag>.js` of a built directory | `blobs/<sha256>.js`, where `index.json` says; a script that copies `messages/` leaves that out | none |
| a blob of a `.mjs` file at `blobs/<sha256>.mjs` | `blobs/<sha256>.js`, a name every server knows the type of | none: build the directory again, and the npm language packages it takes |
| the nginx rules of a precompressed directory held `brotli_static on;`, which a plain nginx refuses | they send the `.gz` with `gzip_static on;` | none: with ngx_brotli, put `brotli_static on;` in the `server` block |

## What an operator writes and reads (D142)

These hold for whoever runs a remote (`@paidia/remote`, `services.paidia-remote`), signs its tickets or speaks its wire. A remote and its pages move together.

| Before | Now | `sed` |
|---|---|---|
| `signRemoteToken`, `verifyRemoteToken`, `TokenClaims`, `TokenResult` of `@paidia/protocol` | `signRemoteTicket`, `verifyRemoteTicket`, `TicketClaims`, `TicketResult` | `sed -i -E 's/\b(sign\|verify)RemoteToken\b/\1RemoteTicket/g; s/\bToken(Claims\|Result)\b/Ticket\1/g'` |
| the hello's `token` | `ticket` | none |
| `token` of `serveEngines()` and `listen()` | `tickets` | none |
| `remote: { url, token }` of the kit (`checkPackage`, `checkExercises`, `startPackage`) and of `startTestServer()` | `remote: { url, ticket }` | none |
| `--secret-file` of `paidia check`, `exercises` and `pages` | `--ticket-secret-file` | `s/--secret-file\b/--ticket-secret-file/g` |
| `queued` before the welcome was the places ahead, from 0, in the document, and the page added one | the place in the line, 1 for the next one in, as remotes always sent it. The page shows it as it comes; `state.remote.queued` is the same number | none |
| a native worker's directory was in `PLAYGROUND_WORK` | `PAIDIA_WORK` | `s/\bPLAYGROUND_WORK\b/PAIDIA_WORK/g` |
| `paidia serve --engines <dir>…` and its options (`--origin`, `--sandbox`, `--listen` and the rest) | `paidia-remote <dir>…` of `@paidia/remote`, with the same options but for the names below; with a built site beside it, to try engines, `paidia-remote --site <dir>`: open the address it prints, whose key lets that browser fetch tickets | none |
| `--listen` with any host name | an IP address or `localhost`, and the port (`127.0.0.1:8081`, `[::1]:8081`) | none |
| `paidia remote status`, `drain`, `resume` | `paidia-remote status`, `maintenance on`, `maintenance off`; `drain` now waits until the last session has ended | `sed -i -E 's/\bpaidia remote status\b/paidia-remote status/g; s/\bpaidia remote drain\b/paidia-remote maintenance on/g; s/\bpaidia remote resume\b/paidia-remote maintenance off/g'` |
| `--sandbox`, `--control` of `paidia-remote` | `--jail` (the default is `bubblewrap`), `--control-socket` | `s/--sandbox (bubblewrap\|unsafe-process)/--jail \1/g; s/--control([ =])/--control-socket\1/g` (with `-E`) |
| `--limits-file <file>` | `--config <file>`: the whole settings of the remote, with the limits under `limits` | none |
| a remote with no ticket secret started, open to anyone | it does not start until you say `tickets: "off"` (`--tickets off`) or name a secret | none |
| `services.paidia-remote.enable`, `engines`, `origins`, `listen`, `publicUrl`, `trustedProxies`, `mounts`, `limits`, `maintenance` | the same keys in `services.paidia-remote.instances.<name>.settings`, which is the settings file | none |
| `services.paidia-remote.ticketSecretFile`, `memoryMax`, `tasksMax` (a string), `cpuWeight`, `allowFrom`, `nginx` | the same in `services.paidia-remote.instances.<name>`; `tasksMax` is a number | none |
| `services.paidia-remote.extraInstances`, `extraArgs` | another `instances.<name>`, whole: it takes nothing from the first | none |
| the unit `paidia-remote.service`, the socket `/run/paidia-remote/control.sock` | `paidia-remote-<name>.service`, `/run/paidia-remote/<name>/control.sock` | none |
| the limits `perClient`, `perMinute`, `queueMax`, `queueMs` | `sessionsPerClient`, `startsPerMinute`, `queuePlaces`, `queueSeconds` (seconds) | none |
| `sessionsPerClient`, 8 by default on every machine | 8, or one less than the jails of the default size that run at once, where that is less; at least 2 (D238) | none: set `sessionsPerClient: 8` to keep it |
| a jail's `busyMs`, also in an engine's `remote.json` | `busySeconds` (seconds). An old `busyMs` in `remote.json` has no effect, so the default holds: the remote's log has a `warning` for it at the start | none |
| the limits `idleMs` and `sessionMs` | gone: a jail's `idleSeconds` and `wallSeconds` are the only clocks | none |
| the limits `up`, `down`, `helloMs`, `pingMs`, `framesPerSecond`, `preauthPerAddress`, `preauthTotal`, `backlogBytes`, `outputPerSecond`, `outputSeconds`, `outputBurstBytes`, `monitorMs` | gone: they are fixed, and `docs/remote.md` states them | none |
| the welcome's `limits`: `up`, `down`, `idleMs`, `sessionMs`, `resumeMs` | `upBytes`, `downBytes`, `idleSeconds`, `wallSeconds`, `resumeSeconds` | none |
| `serveEngines({ audience })`, `tickets: { secret, required: false }` | `publicUrl`; an open remote says `tickets: "off"` | none |
| `serveEngines({ warn })`, a `log` that took one line a session | `log(event)` takes every event: `start`, `refused`, `session`, `warning`, `stop`, each with `event` and `time` | none |
| the log line of a session held what the engine wrote to stderr | only of a worker that did not start; `logStderr` keeps the rest | none |
| `remote.sessions()`, `remote.maintenance()`, `remote.drain(ms)` | `remote.status()` (`sessions`, `maintenance` and more), `remote.drain({ waitSeconds })`, which says whether all ended by themselves | none |
| `readLimits(file)` of `@paidia/remote` | `readSettingsFile(file)`, and `listenOptions(settings)` for what `listen()` takes | none |
| `bubblewrap({ warn, workMiB, tmpMiB, fileMiB, openFiles })` | a jail's `diskMiB` is its `/work` and its largest file; the rest is fixed | none |

## A language package's source is checked

| Before | Now | `sed` |
|---|---|---|
| a key of `source.json` that the manifest does not have was a warning of `mkLanguage` and `assemble` | an error, which names the key it was likely meant to be (D190) | none: correct or delete the key |
| `manifest`, or a `hash`, in `source.json` was overwritten | an error: the build writes them | delete the key |

## The stored files of a built language package (D19)

| Before | Now | `sed` |
|---|---|---|
| a file of a manifest had `encoding: "gzip"` or none | also `"brotli"`, in a large package: a program of yours that reads a package's files itself unpacks both (`brotliDecompress` of Node's `node:zlib`) | none |

## One command from a language's source to a package (D212)

| Before | Now | `sed` |
|---|---|---|
| `node packages/build/assemble.ts <dir> <source.json>`, on a copy of the files | `paidia package <source-dir> <out-dir>`, which copies them; `source.json` stays behind | none |
| `assemble(dir, source)` of `@paidia/core/build`, in place | `packageLanguage(from, out)`, which reads `source.json` in `from`; `{ source }` gives another | none |
| its option `compile: false`; `--no-compile` | `compileGrammar: false`; `--no-compile-grammar` | none |
| `lib.mkLanguage` compiled the grammar only when given `nodeModules` | it does by default, with this flake's; `compileGrammar = false` turns it off | none: `nodeModules = inputs.paidia.packages.${system}.node-modules` may go, and so may an `id` that `source` has |
| `packages.lambda-template-rust-wasm`, `-worker`; `modules/templates/lambda-template-rust.nix` as the build to copy | the template builds by itself: its `flake.nix` and `build.ts` (`nix flake init -t github:paidia-dev/paidia#rust`) | none |
| `lib.mkLanguageNpm` named a package `@paidia/lang-<id>` without a `name`, in a scope that is not its author's | `name` is required | none: give one in your scope |
| the bin `paidia-test-server <dir> <port> <mode> [base]` | `paidia test-server <dir> --port <port> --mode <mode> --base <base>`: `@paidia/core` has one command, so `npx @paidia/core <command>` runs it | the line for `serve.js` under "The next API (D78)" does both |
| `startTestServer({ dir })` of a site whose playgrounds are at `/paidia/` served them with no headers | it finds them by `index.json` and `headers.json`; with none, or with several and no `base`, it rejects | none: a `base` that is right may go |

## A language server in TypeScript (D215)

| Before | Now | `sed` |
|---|---|---|
| `requests` of `serve()` took any method and any answer; the handler's parameters were `unknown` | a handler for each question the page asks, its parameters and its answer typed and checked; any other name is a `TypeError` | none: the casts of `params` go. An optional member that is `null` is refused, as LSP has none |
| a handler of `requests` needed its capability in `capabilities` | it turns the capability on; `capabilities` has what it cannot say (trigger characters, a legend, schemes) | none: delete `definitionProvider: true` and the like |
| the type `CompletionItem` of `@paidia/worker` had `deprecated` | gone: nothing read it | none |
| `textEdit` of a `CompletionItem` was one range and its text | that, or a range to insert at and one to replace, as LSP has it: code that reads the `range` of its own items looks first which it is | none |
| `requests` could answer `completionItem/resolve`, `codeAction/resolve` or `textDocument/prepareRename` alone | a `TypeError`: each needs the handler of the question it goes on from (a completion, a code action, a rename) | none |
| the type `Diagnostic` of `@paidia/protocol` had a `severity` that was any `number` | `1 \| 2 \| 3 \| 4`, as that of `@paidia/worker` had it; the two are one type | none: a severity that is computed gets that type |
| `METHODS` of `@paidia/protocol`: the methods' names | gone: `METHOD.<key>.name`, of the table itself | `s/\bMETHODS\.\([A-Za-z]*\)/METHOD.\1.name/g`, and the import |
| `serve()` answered a run that met the bound on output with the error -32603 (`InternalError`) | -32010 (`ErrorCodes.OutputTooLong`) | none |
| `self.playground` had no type, so a worker cast it | `@paidia/worker` declares it (`World`) | none: the casts go, and a package's own `declare global` of it |

## The framed embed's client (D101)

These hold for a handle of `embedFrame()`.

| Before | Now | `sed` |
|---|---|---|
| `destroy()` | `dispose()` | none: other handles have a `destroy()` of their own |
| `EmbedError.code` was a `string` | it is an `EmbedErrorCode`: a `PlaygroundError`'s code, `closed`, `origin`, `version` or `error` | none |
| the frame's height was the page's CSS | it follows what the frame shows; `autoHeight: false` leaves it to the CSS | none |

## The directory of a site's build, and its checks (D217)

| Before | Now | `sed` |
|---|---|---|
| `paidia site <out>` and `assembleSite({ out })` wrote over what `<out>` held: the files of an earlier build stayed, and those of anything else | an earlier build's directory is replaced as a whole. One that holds a file no build wrote, or one changed since, is refused, and so is a directory built before there was `files.json`, the build's list of its files | none: put files of your own beside the directory, not in it, and remove a directory of an older version once |
| `lib.checkPlaygrounds` had checks and messages of its own | it runs `paidia verify <directory>` | none |
| `paidia verify` had a finding `blob <name>` for each file of `blobs/` that was missing or changed | the finding `files` names what is missing or changed anywhere in the directory, by `files.json` | none |
| `paidia verify` had a finding `messages <tag>` and `titles of <id> <tag>` for each translation | one finding `messages` and one `titles` when all are well; one for each that fails | none |
| `paidia pages --only notes,outputs`, `--allow notes,toolbar`, `paidia site --renderers a,b` | the option repeated, as every other option of the command that takes several: `--only notes --only outputs` | none: the command says which option to repeat |
| `paidia site --sandbox <json>` | `--settings <file.json>`, whose `sandbox` is that object, or a flag for each switch | none |
| `paidia.languages.<name>.packages`, for a Haskell engine | `libraries`: names, packages, or a function of the package set | none |
| `paidia.languages.<name>.modules` | `sources` | none |
| `error instanceof NotationError`, of `@paidia/core/data` or `@paidia/data` | `error.name === "NotationError"`; `line` stays | none |
