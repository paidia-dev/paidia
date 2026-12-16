<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/logo/paidia-horizontal-dark.svg">
    <img src="docs/logo/paidia-horizontal.svg" alt="Paidia" height="64">
  </picture>
</h1>

Code playgrounds that run in the reader's browser: an editor with language-server support,
a Run button, and outputs such as the program's output, an intermediate form, a tree or a
graph. Any language can plug in through one interface.

**Status:** the protocol, the sandbox, the editor and the `<paidia-playground>` element work,
tested in Chromium, Firefox and WebKit (`docs/plan.md` §6).

**Languages.** This repository is the framework and holds no real language. The ready-made
ones (OCaml, OxCaml, Koka, Effekt, Haskell, Python, Rust, Rocq, Agda, SQL, Typst, the logics
of deduxit and more) are in
[`paidia-dev/languages`](https://github.com/paidia-dev/languages), built on this
framework, with the flake module that puts them on a site (`docs/plan.md` D72,
`docs/migrating.md`).

## How it works

- **Language packages.** A language is a directory: a manifest, a TextMate grammar, and one
  or more workers (WebAssembly, with a JavaScript fallback). Workers speak the Language
  Server Protocol for the editor, and a few `playground/*` methods for running code.
- **Sandboxed.** Code runs in a Web Worker inside an `<iframe sandbox="allow-scripts">`: an
  opaque origin, no network, no storage. It runs only when the reader presses Run, and code
  from a link is never run by the site's script before that. A site may list origins its own
  programs reach, or turn package renderers off (docs/sandbox.md). A playground the page marks
  `autorun` runs its own text when it comes near; a site turns every mark off with `sandbox.autorun`.
- **Nothing large loads early.** Highlighting works at once. The engine downloads when the
  reader activates a playground, on a button that says how much.
- **One engine per language per page,** shared by every playground on it.
- **Any site.** A `<paidia-playground>` element for any page; wrappers for React, Preact, Vue, Svelte, Solid and Angular sites;
  an Astro integration; response headers for Cloudflare, Netlify, nginx and Caddy, and a
  mode for hosts that send none, such as GitHub Pages (docs/hosts.md).

## Using it on a site

In a flake built with flake-parts, import the module and choose languages:

```nix
{
  imports = [ inputs.paidia.flakeModules.default ];
  perSystem.paidia = {
    # A language from any flake: a package from `lib.mkLanguage`.
    languages.my-language.package = inputs'.my-language.packages.default;
    # An engine of a flake of ready-made languages, which fills `engines`
    # (`paidia-dev/languages` does):
    engines = inputs'.languages.engines;
    languages.ocaml.enable = true;
  };
}
```

`engines` is a registry of `pkgs: args: package`, empty by default; `languages.<name>.engine`
(by default the name itself) picks one, with its arguments (`id`, `name`, `aliases` and
whatever the engine takes). `package` needs no registry.

`packages.playgrounds` is then a directory to serve under any path, and `checks.playgrounds`
checks it. It contains `index.json`, the files of every package as `blobs/<sha256>.<ext>`, the
sandbox frames (`frame/<policy>/`), the element and `headers.json`: the response headers as
data, which hold no base, so one build serves anywhere. The headers for a host come from the
`paidia` command, for where the directory is served:

```sh
paidia headers result --base /paidia/ --for cloudflare   # or netlify, nginx, caddy
paidia verify site --base /paidia/ --host cloudflare     # a built site, as the host serves it
paidia verify site --base /paidia/ --host none           # a host that sends no headers
paidia serve result --base /paidia/                      # the directory with its headers
```

Set `base` (and `host`) to have the directory carry `headers/` for that place, and set `site`
to a built site to get `checks.playgrounds-site`, which runs `verify` on it
(`lib.checkSite pkgs { site; base; host; }` without flake-parts). With `precompress = true`, each
file a host would compress gets a brotli `<file>.br`, and the nginx (with ngx_brotli) and Caddy
headers serve them. docs/hosts.md has each host's recipe. Your pages' CSP needs `frame-src
'self'` and `connect-src 'self'`. Without flake-parts, call
`inputs.paidia.lib.mkPlaygrounds pkgs { packages = [ … ]; }`.

The flake keeps a consumer's lock small: its own inputs are `nixpkgs` and `flake-parts`, so a
site that follows both locks one more node, `paidia`. The inputs of development (the
formatter, the Rust toolchain for the template) belong to a partition with a lock of its own
(`nix/inputs/`), which Nix reads only for this repository's own checks and dev shell.

For a site's own npm build (an Astro site, say), `lib.npmOverrides pkgs` and
`lib.mkNodeModules pkgs { npmRoot = ./.; }` give `node_modules` that install this flake's npm
package (`packages.npm`) from the store, as `file:.paidia` in the site's lock
(docs/guide.md §6). `lib.npmWorkerOverrides pkgs` installs `@paidia/protocol` and `/worker`
alone, for the builds that make a language's workers (D82).

On a page:

```html
<script type="module" src="/paidia/element/define.js"></script>
<paidia-playground language="my-language">
  print("Hello")
</paidia-playground>
```

The code can be a `<pre><code>`, the static view: the text is in the page for a reader, a crawler
and a browser with scripts off, and `element/static.css` (link it before the script) draws it in
the box the playground will have, with the toolbar's place reserved, so mounting the toolbar and
the editor moves nothing. The element reads it and never changes it; it drops the one line feed
after the code that a generator writes (the wrappers, `paidia/static` and the Markdown plugins
write it). Plain-text code and a `<template data-code>` have no static view: plain text shows
collapsed until the element mounts, and a template shows nothing (the element dedents plain text,
which CSS cannot do).

```html
<link rel="stylesheet" href="/paidia/element/static.css">
<paidia-playground language="my-language"><pre><code>print("Hello")</code></pre></paidia-playground>

<pre><code>print("Hello")</code></pre>      <!-- attach: the <pre> just before the element -->
<paidia-playground attach language="my-language"></paidia-playground>
```

A page of plain Markdown output needs no markup: `upgrade("pre > code[class*='language-']")`
(from `paidia/element`), or `data-upgrade` on the one script tag of `define.js` in `<head>`, wraps each
block whose markup names a language of the index (`language-x`, `lang-x`, `highlight-x`, `data-lang`,
Pandoc's `sourceCode x`, on the `<code>`, the `<pre>` or its wrappers: the output of Hugo, MkDocs,
Sphinx, Jekyll, Zola, mdBook and Pandoc). With `observe: true` (the script tag does) it also
wraps blocks a later swap brings. A block gives the element only its
text, its class and the `data-pg-*` attributes `id`, `depends-on`, `markers` (line and plain-text
marks), `bands`, `diff`, `argv`, `title`, `label`, `tabs`, `editor`, `readonly` and `autorun`; never a `src`, `remote`, `base`, `scope`, `storage`,
`share` or `load` (text that Markdown authors write must not choose what the page fetches or runs).
The wrap itself adds the toolbar's height once, when it runs.

`define.js` defines the four elements; each loads its code when it comes within one viewport
of the visible area (`load="idle"`, `"click"` or `"eager"` say otherwise), and answers before
then. It also exports `addStyleSheet()`, `setDefaultStyles()` and
`configure()`, for a page without a bundler. Every attribute, property, method, event and state
is in [docs/elements.md](docs/elements.md), the look in [docs/styling.md](docs/styling.md).
`paidia/element` exports the classes without defining them, for a page with its own tag
names, and `paidia/core` is the model without any element (`createPlayground()`).

`<paidia-playground>` is a form control: with a `name` it submits its code, `value` and
`defaultValue` are the text as a `<textarea>`'s are, a form reset restores the page's text, a
disabled `<fieldset>` makes it read-only, and a `<label>` focuses the editor. It never changes the
page's markup, survives a framework moving it in the same task, and follows a change of the
page's own text. A button of your own is a `<paidia-control>`:

```html
<paidia-playground id="p" language="my-language" editor="none" readonly>…</paidia-playground>
<paidia-control for="p" name="run"></paidia-control>          <!-- the framework's own Run -->
<paidia-control for="p" name="edit"><button>Edit</button></paidia-control>  <!-- yours -->
```

Empty, it draws the toolbar's button (`::part(run)`, the same states); with an element inside, that
element is the control and the element keeps its `disabled`, `aria-busy` and `aria-pressed`.
`Edit` makes read-only code editable, and from `editor="none"` loads the editor then. `Copy` puts the
code on the clipboard, or an output's text for `<paidia-control name="copy" output="…">`, and says
"Copied" for about 2 s; `Download` saves a ZIP of the
code and the package's project files, named after the element's `title`; name them in `toolbar`,
or press them from any button with `command="--copy"` or `--download`: every control is a
command, `command="--<name>"`, and a site's control is one if its definition says `command: true`. Download is not there for
a package from outside the site's sources.

A page that wants fields adds `inputs` to the element (or a list of `stdin`, `argv`, `options`; a
fence's `inputs` flag does the same): an output whose package declares `takes` or `options` then
shows fields below the code for its standard input, its arguments and its options, and sends them
with every run. Without `inputs` a playground has none and keeps its height. `argv="--fast"` on
the element is the arguments sent to an output that takes them, and the first text of the
arguments' field; the reader's input is kept and shared with the code, the arguments never are
(docs/plan.md D91).

A program that reads its input while it runs asks for each line, where its package declares the
feature `input`: a line below the output shows its prompt, Enter sends the line, Ctrl+D or "End
of input" ends the input. What the reader types there goes to the program only. A page with its
own interface cancels `playground-ask` and answers with
`playground.feature("input-live").answer({ text })` (docs/plan.md D97).

The model alone is enough for a chat, a REPL or a Markdown preview, and any framework can bind
it (docs/plan.md D79):

```ts
import { configure, createPlayground } from "paidia/core";

configure({ sources: ["/paidia/"] });
const pg = createPlayground({ language: "python", code });
button.onclick = async () => {                       // the reader's action
  const run = pg.run("run");
  for await (const batch of run) draw(batch.items);  // streamed; `run.cancel()` ends it
  const { outputs } = await run;                     // as before
};
const errors = pg.select((s) => s.diagnostics);      // one part, identical until it changes
errors.subscribe(() => show(errors.get()));
```

`createModel()` is the same model with no feature in the bundle: the language server's
queries, storage, share links, marks, examples, the remote's consent and cells that build on
cells are features. `createPlayground()` loads each when a page needs it; a bundle of
`createModel()` names the ones it wants, and a bundler drops the rest:

```ts
import { createModel, lspFeature, storageFeature } from "paidia/core";

const pg = createModel({ language: "ocaml", code });
pg.use(lspFeature).hover(0);
pg.use(storageFeature);
```

The names are `lspFeature`, `storageFeature`, `shareFeature`, `examplesFeature`, `marksFeature`,
`remoteFeature` and `cellsFeature`. A share link or a stored program never replaces the code of
a read-only playground (`readOnly`, or `editor="none"`, which implies it). The feature interface
is unstable until 1.0.0 (docs/plan.md D117).

A site that draws its own buttons reads the toolbar's logic from `paidia/controls`: Run's
label, its download size, when it is disabled or busy, and what a press does, each one
definition the toolbar uses too (docs/plan.md D116). A press passes the reader's event on. A press
may say a key back (`{ said: "copied" }`), one its definition lists in `says`: `state` reads it
for about 2 s, and
`acknowledgement(pg)` and `onAcknowledgement(pg, listener)` let a live region say it (D143):

```ts
import { control, defineControl } from "paidia/controls";

const run = control(pg, "run");                      // also stop, reset, activate, refresh, keymap, edit, format, rename, code-actions; copy and download after `await loadControl("copy")`
const draw = () => { button.textContent = run.state(translator).label; };
run.subscribe(draw);
button.onclick = (event) => run.press(event);
defineControl({ name: "acme.submit", state: () => ({ label: "Submit" }), press: (pg) => send(pg.code) });
```

A site adds its own item views, controls and features from its own script, and draws them in
its framework (docs/elements.md, "Extending"; docs/plan.md D124):

```ts
import { defineItemView } from "paidia/element";
import { itemView } from "paidia/react";           // or /preact, /vue, /svelte, /solid, /angular
import { schema } from "paidia/items";

defineItemView({
  kind: "application/vnd.acme.chart+json",
  schema: schema.object({ points: schema.array(schema.number()) }),
  view: itemView(Chart),                            // Chart({ item, ctx }) is a React component
});
```

The framework checks each item with the `schema` and freezes it before the view sees it; an item
from foreign code is never given to one. `configure({ features, editorExtensions })` adds a
feature or CodeMirror extensions; a feature's `load()` is the site's own import, and its integrity
is the site's, as for any script of the page. The Markdown plugins' `allow` and `defaults` say which
fence options content may use (docs/fences.md). `paidia site --modules` and `paidia check --modules`
print the modules a playground loads and their sizes.

`pg.snapshot` (also `pg.getSnapshot()`) is immutable and the same object until something changes
(`Object.is`; parts that did not change keep their identity). `pg.subscribe(listener)` is one
stable function; the listener gets no argument and runs at most once per microtask, so
`useSyncExternalStore(pg.subscribe, pg.getSnapshot)` works as it is. `snapshot.phase` is
`static`, `mounted`, `active`, `running` or `ended`. `createPlayground({ load })` says when
`attach()` makes the editor: `eager` (default), `visible`, `idle` or `click`.

**Queries without a view.** The model keeps the document open on the language server itself (the
`editor` option's default rung, `full`), so no editor or element is needed: `await pg.activate()`
and `const lsp = await pg.feature("lsp")`, then `lsp.hover(at)`, `lsp.complete(at)`,
`lsp.signatureHelp(at)`, `lsp.definition(at)`, `lsp.references(at)`, `lsp.highlights(at)`,
`lsp.foldingRanges()`, `lsp.inlayHints()`, `lsp.codeActions(range)`, `lsp.format()`, `lsp.rename(at, name)`
and `await lsp.diagnosticsSettled()` (the server's diagnostics for the document as it is now).
Positions are in the reader's code; an edit that reaches hidden code is refused. A query asks only
what the server offers (`snapshot.capabilities`, all false until it is ready) and
answers nothing before the engine runs. The editor is a client of the same session (docs/plan.md
D85, D114); with `editor: "plain"`, `"basic"` or `"none"` there is no session and the queries answer nothing.

**What the server's requests look like in the editor** (docs/plan.md D94): the cursor's name has its
other places marked (`--pg-highlight-read`, `--pg-highlight-write`), Ctrl-Shift-[ and ] fold and unfold by
the server's ranges, F2 asks for a new name, Shift-F12 lists the references, Ctrl-. the code actions and
Shift-Alt-F formats (the selection, when the server formats a range). The toolbar names `format`,
`rename` and `code-actions` draw the same as buttons (`toolbar="run format rename"`): they are not
there when the package has no server or the server cannot do it, cannot be pressed until the server has
answered, and refuse in a read-only editor; either way the toolbar keeps its line. `disable="rename folding"`
turns requests off. When this browser runs a fallback variant that lacks features the package's first one
declares, the output says so. [docs/browsers.md](docs/browsers.md) lists what degrades where.

**How much editor.** `editor` (an option, and the attribute on `<paidia-playground>`) is `none`
(the page's own code stays, read-only, and no editor is downloaded), `plain` (the browser's own
text field: no colours while typing, no server, a chunk of about 3 kB), `basic` (CodeMirror without
the language server) or `full` (the default: the server's diagnostics, hover, completion and the
rest, as a chunk of its own). It is live: `pg.update({ editor: "full" })` raises the rung and
loads what it needs then, lowering it keeps the text. `readOnly` is live too: it changes the editor
in place, so the selection, the scroll position and the undo history stay.

**Frameworks.** Each wrapper is the four elements as components with typed props and events,
printed from the elements' API (`packages/element/api.ts`, D87, D89). The framework is an optional
peer dependency of `paidia`.

| Framework | Install | Use |
|---|---|---|
| React 19; Next.js, React Router | `npm i paidia react` | `import { Playground, PlaygroundOutput } from "paidia/react"` |
| Preact 11 | `npm i paidia preact` | `import { Playground } from "paidia/preact"`; signals: `paidia/preact/signals` (`@preact/signals-core`) |
| Solid 2 | `npm i paidia solid-js @solidjs/web` | `import { Playground } from "paidia/solid"` |
| Vue 3.5; Nuxt | `npm i paidia vue` | `import { Playground } from "paidia/vue"` |
| Svelte 5; SvelteKit | `npm i paidia svelte` | `import { Playground } from "paidia/svelte"` (components as source: your build compiles them) |
| Angular 19 and later | `npm i paidia @angular/core` (`@angular/forms` 21.1 or later for `[formField]`) | `import { Playground } from "paidia/angular"` (standalone, signals, no zone.js) |
| any HTML (Hugo, MkDocs, Sphinx, Jekyll, Zola, mdBook, Pandoc; Rails, Django, Phoenix, Laravel, ASP.NET Core; htmx, Turbo; Leptos, Blazor, Elm) | the script tag, no package | [docs/sites.md](docs/sites.md) |

```tsx
import { Playground, PlaygroundOutput } from "paidia/react";

<Playground id="p" language="python" value={code} onChange={setCode} onItems={(d) => …} />
<PlaygroundOutput htmlFor="p" output="run" controls />
```

A wrapper renders the element with its attributes and the code as a `<pre><code>` child (the static
view, made once from the first value, so the server's HTML has it). It sets the properties that are
not text (`messages`, `setup`, `prelude`, `tests`, `examples`) and listens to the events in an
effect, so it works while hydrating and before the element is defined; it loads the elements'
definition in the browser, so a page need not import `paidia/element/define`. `value` with
`onChange` binds the code both ways: the wrapper writes the element only when the prop changed,
a write of the page's own does not come back as an edit, and the reader's text stays (the element
ignores an echo of a text it reported); `defaultValue` is the uncontrolled form. Handlers are
`onChange(value, detail)`, `onState`, `onItems`, `onDiagnostics`, `onLink`, `onBind` and `onRender`,
typed from the element's API. Every other event of the model (`playground-input`, a site feature's) reaches
the element, not a prop: listen on `element`. A named slot (`run-icon`) is a prop (`runIcon`, a node) drawn in a
`<span slot>`. A bundled page whose playgrounds directory is not `/paidia/` calls
`configure({ base: "/…/" })` from `paidia/element/define` before any Run: the frame documents
come from that directory, never from an element's `base`, which names packages only.
`usePlaygroundState(model, pick?)` and `useElementPlayground(ref)` read the model, and a component
that reads one slice renders when the slice changes. In a React Server Component, pass
`<StaticCode language code tokens? />` from `paidia/react/server` as the children of `<Playground>`:
the code reaches the page as spans, none of it as JavaScript. A wrapper renders no `style`
attribute and no HTML of its own, so a strict page policy holds.

The others are the same wrapper in their own spelling (docs/plan.md D89, D127). Props keep the
attributes' names, camelCased (`readonly`, `storageKey`, `for`), as a template spells them.

```vue
<script setup lang="ts">
import { ref } from "vue";
import { Playground } from "paidia/vue";
const code = ref('print("hi")');
</script>
<template>
  <Playground language="python" v-model="code" @items="log" />
</template>
```

```svelte
<script lang="ts">
  import { Playground } from "paidia/svelte";
  let code = $state('print("hi")');
</script>
<Playground language="python" bind:value={code} onitems={(d) => log(d)} />
```

In Vue, `v-model` with `@change(value, detail)` is the same binding, `@state`, `@items`,
`@diagnostics`, `@link`, `@bind` and `@render` are the other events, the default slot is the static
view, a named slot is `#run-icon`, and `usePlaygroundState(model, pick?)` (a `ShallowRef`) and
`useElementPlayground(ref)` read the model; a component exposes its `element`. In Svelte the
handlers are the props `onchange(value, detail)`, `onstate`, `onitems`, `ondiagnostics`, `onlink`,
`onbind` and `onrender`, a slot is a snippet prop (`runIcon`), `bind:element` is the custom element,
and `playgroundState(() => model, pick?)` (`.current` follows the slice in an effect or a template)
and `elementPlayground(() => element)` read the model. The Svelte components ship as source, as
Svelte libraries do; their types are in the package. Server rendering (Nuxt, SvelteKit) prints
the element and its static view, and the client hydrates it with no warning.

In Solid, `createElementPlayground()` returns `[model, ref]` (give `ref` to `<Playground>`), and
`createPlaygroundState(model, pick?)` is an accessor over a slice. The wrapper is written without
JSX, so it needs no Solid compiler plugin; the page's own JSX does. Solid's server rendering leaves
its hydration script to the page: a strict policy admits it by hash.

Angular has a standalone component per element (`Playground`, `PlaygroundOutput`, …) with signal
inputs and outputs: `[(value)]` binds the code, `[formField]` binds a field of a signal form
(`FormValueControl<string>`; there is no `ControlValueAccessor`), `(edited)` carries the detail of a
change, `(touch)` marks the field touched, and the static view and a slot (`slot="run-icon"`) are
the element's children. `paidia/angular` also has `playgroundSignal(source, pick?)` (a `Signal` of
the snapshot or a part, in an injection context), `elementPlayground(source)` and the elements'
types. It needs no zone.js and works with Angular's prerendering and server rendering. The package
is compiled in Angular's partial format, so your build links it.

Editors: `paidia/html-custom-data.json` (VS Code: `"html.customData"`),
`paidia/web-types.json` (JetBrains) and `paidia/custom-elements.json`.

**Other languages.** Every word of the controls and messages is a key of a catalogue; English
is built in. A playground speaks its own `lang`, else an ancestor's, else `<html lang>` (watched;
never the browser's language). `registerLocale(catalogue)` from `paidia/i18n` adds a
language for the page, `el.messages = { run: "Go" }` overrides texts for one element, and
`paidia site --messages <dir>` puts catalogues in the built directory for the elements to
fetch. `registerMessages()` adds the words of your own controls and views, in each language you have. The catalogue is found by CLDR's rules (`zh-TW` reads `zh-Hant`, `es-MX` reads `es-419`).
The format, the keys, right-to-left, the files a translator starts from (`locales/`) and how to
contribute a translation are in [docs/styling.md](docs/styling.md#strings-and-languages).

A page that draws its own controls and outputs (a chat, say) uses `chrome="none"`, the editor
alone, with `run()`, `stop()` and the events; `<paidia-items for="p1" output="run">`
draws the items it keeps, buttons included; `itemsToMarkdown(items)` gives a readable copy.
`highlight(language, code)` from `paidia/highlight` colours static code as the editor does
(link `element/playground.css` and put it in a `.pg-code` element), and `--pg-line-height`,
`--pg-editor-padding-block`, `--pg-editor-padding-inline`, `--pg-editor-bg`,
`--pg-editor-border` and `--pg-editor-gutters` make the editor sit where a static block was
(docs/plan.md D65). `highlightRanges(language, code)` gives the same as ranges, for a page's
own editor. An element that is never shown still answers from its language server
(`snapshot.diagnostics` of the model `await el.ready` gives, `hover(position)` and
`inlayHints()` of its `lsp` feature, the `playground-diagnostics` event); the model's
`insertText(text)` and `el.focus({ at: "end" })` type and focus as the reader would, waiting for
the editor (`state.editor` is `ready`); `--pg-tooltip-bg`, `-fg`, `-border`,
`-font` and `-radius` style its tooltips (D66).

Playgrounds of one language share an engine: one download and start of the runtime and one
language server, which sees every document and runs every playground's code in the same
workers. A run is still a fresh program, so definitions do not carry from one run or playground
to another; what code leaves in the workers themselves (a changed prototype, a global) does.
Give playgrounds whose authors do not trust each other different `scope` attributes (any
string), and each scope gets an engine of its own (docs/plan.md D63). An engine ends 30 s after
its last playground leaves the page.

It fits any width down to 320 px and is sized for touch. Add `keymap="vim"` for Vim's key
bindings, `readonly`, `editor="none"`, `"plain"`, `"basic"` or `"full"` (how much editor to download; `none`
keeps your `<pre>` and ships none), `label` (the editor's accessible name), `start="edit"` or
`start="focus"` to start the language server on the reader's first edit or focus, not only on
Run, or `storage="indexeddb"` or `storage="local"` (localStorage) to keep the reader's edits
in this browser (`storage-key` names them; by default the page and the `share` name); `share`
also names the element in share links. Its default look is native to the page (the page's font and text
colour); restyle it with `--pg-*` custom properties, `::part()`, a stylesheet added to every
playground with `addStyleSheet()`, or `unstyled` and your own from nothing; colours follow the
page's `color-scheme` (docs/styling.md). In the editor, Escape then Tab
leaves it, and Ctrl/⌘+I reads the type at the cursor.

Hidden code before the reader's, such as imports or a running example's definitions, goes
in a child `<template data-prelude>` (folded, shown on request) or `<template data-setup>`
(never shown); the editor knows what it defines (docs/plan.md D49). In Markdown, a fence
marked `prelude` or `setup` before a playground fence does the same.

A playground can build on earlier ones: `depends-on="defs helpers"` names the `id`s of
playgrounds in the same root and language, and its document is theirs (each with its own setup,
prelude and what it depends on, in order, each once), then its own. Run runs that one document;
the editor shows theirs folded and read-only with the prelude, the toolbar links to them
("Uses:" and each one's `label`, else its `id`), and a change in one marks this one's outputs stale. A cycle, another
language or an id with no playground fails a run with `dependency-cycle`, `dependency-language`
or `dependency-missing`. In the model, `createPlayground({ id, dependsOn })` and `createModel` take ids or models;
`precompute` follows the same chain, and a Markdown fence takes `depends-on=defs`
(docs/fences.md, docs/plan.md D92).

An exercise adds hidden tests in `<template data-tests>`: the package's `check` output runs
them after the reader's code and shows a verdict for each. In OCaml (a package of
`paidia-dev/languages`):

```html
<paidia-playground language="ocaml" share="double" storage="local" start="edit">
  <template data-setup>let square x = x * x</template>
  <template data-tests>let () = Check.equal "double 2" ~expected:4 (fun () -> double 2)</template>
  let double x = (* your code *) 0
</paidia-playground>
```

In Solid, the same are `<Playground setup="…" prelude="…" context={[{ name: "tests", text,
role: "tests" }]}>`. `lib.checkExercises` checks a site's own exercises in its build
(docs/guide.md).

Outputs can live anywhere on the page, each styled on its own: `tabs="none"` (or a list of
ids) on `<paidia-playground>` limits its tabs, and `<paidia-output for="p1"
output="run" controls>` shows one output where it is placed (docs/plan.md D40).

Marks (docs/fences.md): `markers="{2} ins={3} &quot;word&quot;"` marks lines and words in the editor and
the static view alike, and they follow the text as it is edited; a `diff` fence runs its after
text; `bands` colours the source ranges an output links to, the same number in the gutter and in
the output. `<paidia-output compare="pinned">` shows what changed against the pinned result
(the `diff` feature's `pin()`, or the Pin control), `compare="<output id>"` against another output; `layout="split"`
sets the sides apart. Pages that use none of these load none of this code (docs/plan.md D90).

A host that keeps code and outputs in a shared document listens for `playground-change`,
`playground-items` and `playground-state`, and calls `applyChanges()`, `seed()` and `run()`
(which, as the Run button, produces every output that runs on Run, D56) or sets `code`
(docs/plan.md D38). A page can start the language server on a reader's action
without running anything (`activate()`, D54), pass a run its own parameters
(`run(output, { args })`), keep ranges marked in the editor and every output (the `marks` feature's `mark(ranges)`), and
follow what is linked through `playground-link` (D52).

### In an npm build (the wrappers, Astro)

`packages.npm` is the npm package `paidia`; `packages.npm-tarballs` holds it and its
four companions as `npm pack` tarballs (D82): `@paidia/protocol` (the package
protocol's types and validators) and `@paidia/worker` (`serve()`), both MIT OR
Apache-2.0 and what a language's own build imports; `@paidia/data` (MIT OR Apache-2.0: the
names of `paidia/data`, for a program that reads snapshots or checks a catalogue and needs no
more of the framework); and `@paidia/remote` (AGPL, for
operators). `paidia` depends on the first two, which are the names to import. `packages.cdn` is the
package's `cdn/` alone, to self-host.

`paidia` holds the framework twice, and a page uses one of the two (docs/plan.md D135):

- `dist/`, for a bundler: one file for each source, not minified. The exports of the model, the elements, the
  wrappers and the tools point into it, and a deep path into it is no promise. It imports CodeMirror and the other packages by name, so the
  site's bundle holds one copy of each, and one of Paidia: `configure()` from `paidia` is the elements' own. The playgrounds
  directory is `/paidia/` unless `configure({ base })` says another.
- `cdn/`, for a page that loads the files as they are, from its own site or a CDN (`paidia/cdn/*`).

The exports: `paidia` (the framework-free model, an alias of `/core`); `paidia/solid`
(the wrapper) and `/preact/signals`; `paidia/themes/<name>.css` (theme presets);
`paidia/astro` (the integration) and `/astro/Playground.astro`; `paidia/static` (`renderStatic`, `itemsToHtml`: a playground as HTML, no DOM); `paidia/remark`, `/rehype`, `/markdown-it` and `/vite` (Markdown and Vite plugins, docs/fences.md); `paidia/element` and `/element/define`;
`paidia/loader` (`defineFrom()`: the elements from a CDN, each file checked by hash) and
`/embed` (the one script for a page with no build);
`paidia/highlight`; `paidia/items` (also the `schema` builders for `defineItemView`); `paidia/controls`; `paidia/core`;
`paidia/data` (pure data, no DOM: the fence notation, output snapshots, items as Markdown and HTML,
the message catalogue and its checks; docs/plan.md D132); `paidia/i18n` (`registerLocale`, `registerMessages`, `createTranslator`) and
`paidia/locales/<language>` (a message catalogue to register); `paidia/headers`; `paidia/serve` (`serveDirectory`, a built
directory with its headers); `paidia/build` (`assembleSite`, `verifySite`),
`/precompute` and `/exercises`; `@paidia/worker` (`serve()`, for a language's worker);
`paidia/testing` (a server and a handle for browser tests, docs/guide.md; under Node also an
engine with a launcher you inject, and a stand-in for the reader's action in tests);
`paidia/conformance` (the engine, its `Launcher` type, client and router a language's own
checks drive);
`paidia/react`, `/react/server`, `/preact`, `/vue`, `/svelte` and `/angular` (wrappers), `/types/solid`, `/types/vue` and
`/types/svelte` (types of the bare elements), `/html-custom-data.json`, `/web-types.json` and
`/custom-elements.json` (editor data). It also
installs the `paidia` command as a bin. A site built with nixpkgs' `importNpmLock`
installs it from the store:

1. Link `nix build .#npm` to `.paidia` in the site (git-ignored), add
   `"paidia": "file:.paidia"` to its `package.json`, set `install-links=true` in its
   `.npmrc`, and update the lock with `npm install --install-links=false`, then
   `npm install`. The first reads the linked package again (a plain `npm install` keeps the
   lock's entry from an earlier build); the second writes the entry back as a copy.
2. Build `node_modules` with the store path in place of that entry:

   ```nix
   pkgs.importNpmLock.buildNodeModules {
     npmRoot = ./site;
     nodejs = pkgs.nodejs;
     derivationArgs = {
       npmDeps = pkgs.importNpmLock {
         npmRoot = ./site;
         packageSourceOverrides."node_modules/paidia" = inputs'.paidia.packages.npm;
       };
       env.npm_config_install_links = "true";
     };
   }
   ```

3. In Astro, add `paidia({ dir, base: "/paidia/" })` from `paidia/astro`, with
   `dir` the built playgrounds directory. Fences such as ` ```my-language playground ` become
   playgrounds, with Sätteri (Astro 7's default) or the unified processor. In a Solid island
   (Solid 2: `solid-js`, `@solidjs/web` and `@astrojs/solid-js` 8):
   `<Playground client:visible language="my-language" code="…" />`. Its `base` prop sets where
   the playgrounds are (default `/paidia/`). The props that make the playground
   (language, code, files) are read once.
   Without Solid, `<Playground language="my-language" code="…" />` from
   `paidia/astro/Playground.astro` renders the static view at build time.
   Other Markdown pipelines have a plugin each: `paidia/remark`, `/rehype`,
   `/markdown-it`, and `/vite` serves and copies the built directory; `paidia/static`
   renders a playground as HTML on any server. The fence notation (marked lines and words, ids,
   titles) is in `docs/fences.md`.
4. Add `precompute` to a fence (` ```my-language playground precompute `), or `precompute: "all"` to
   the integration's options, and its outputs are computed when the site builds: readers see
   them before any engine downloads, in a static copy of each output (as `paidia/static` writes
   it), so the playground does not grow when it mounts. Other static sites run
   `node packages/build/precompute.ts <site> <playgrounds>` on `<paidia-playground precompute>`
   elements (docs/plan.md D41).

`tests/consumer` is such a site, built by `checks.consumer` and run in three browsers. A site
that uses Astro's `security.csp` and has an inline script Astro does not hash, such as the
hydration script of `@astrojs/solid-js`, names its text (or its `sha256-` hash) in the
integration's `inlineScripts`, and its hash joins the policy. The integration also writes the
headers for the site's URL base and checks the built site (`verify`, an error by default). `host: "none"` is for a host that sends no
headers, such as GitHub Pages: it writes no header file and verifies the pages' and frames'
`<meta>` policies instead (docs/hosts.md).

### A page with no build

Nothing is published yet: this is how it will work, and it works today from a local build of
the npm package. A page adds one script from a CDN that mirrors npm, pinned by its hash, and
the code blocks it names become playgrounds:

```html
<link rel="stylesheet" crossorigin="anonymous" integrity="sha384-…"
  href="https://cdn.jsdelivr.net/npm/paidia@VERSION/cdn/element/static.css">
<script type="module" crossorigin="anonymous" integrity="sha384-…"
  src="https://cdn.jsdelivr.net/npm/paidia@VERSION/cdn/embed.js"
  data-sources="https://cdn.jsdelivr.net/npm/@scope/language@VERSION/cdn/ sha256-…"
  data-upgrade="pre > code[class*='language-']"></script>
<pre><code class="language-x">…</code></pre>
```

The `<link>` draws the code block before any script runs, so the page links it itself. `data-sources`
is a list: the directory of a language's packages and, after a space, the hash of its `index.json`,
repeated for each language package (a name two have is the first's); `data-frames`, `data-lang` (message catalogues) and `data-theme` (a preset) are the
others. The script holds the SHA-384 of every module, so one `integrity` pins the whole graph; a
changed byte anywhere runs nothing, but for one case `docs/sandbox.md` lists (a CDN that redirects
only the script's request). Under a strict page policy, `paidia headers --cdn …`
prints the lines to add; the sandbox frame is made inline. A page that serves copies
(`paidia frames`) loads the elements with `defineFrom()` and calls `configure({ frames })`, see
`docs/hosts.md`. The script's `data-*` are read only from its one tag in `<head>`. The same loader is `defineFrom(base, { integrity })`
of `paidia/loader`. A language's own embed, which names its languages, belongs to the
languages repository.

## Adding a language

Read `docs/guide.md`, then copy a template: `templates/typescript/` or `templates/rust/` (the
λ-calculus, a complete package each), or `templates/native/` (the same language as a native tool, checked and run on a
remote you operate). The guide names the ready-made package on each route (C
by Emscripten, Rust by wasm-bindgen, GHC, JavaScript, OCaml), all in
[`paidia-dev/languages`](https://github.com/paidia-dev/languages).
`docs/protocol.md` is the full protocol. Check a package with the conformance kit, with the
`paidia` command (the dev shell has it; the npm package installs it as a bin):

```bash
paidia check path/to/package [options.json]
```

A site's own cells and exercises are checked against a built package with
`lib.checkExercises` or `paidia exercises <package> <dir> [--mode gaps]` (`docs/guide.md`,
"Checking a site's cells and exercises"). `paidia compose` prints the document a host sends
for a playground's hidden parts, and `paidia precompute` fills a built site's
`<paidia-playground precompute>` elements.

A package's workers can run on a remote the site operates instead of in the reader's browser
(`docs/protocol.md` §3.2, §8; `docs/plan.md` D71). `paidia engines <package> <dir>` writes
what a remote serves, and `paidia check <package> --engines <dir>` runs the kit through a
remote of its own on loopback (`--remote <url>` through one that runs). A site names its remotes in `configure({ remotes })`
and a playground chooses one with `remote="name"` (never a URL); the reader agrees before the
code is sent (`docs/sandbox.md`, `docs/remote.md`).

## Development

Needs Nix with flakes. `direnv allow` (or `nix develop`) enters the dev shell; `menu` lists
the commands.

```bash
tests        # unit tests
lint         # Biome and TypeScript
e2e [file]   # Playwright: Chromium runs every test, Firefox and WebKit the @cross-browser ones
mutate [f…]  # StrykerJS: which faults the unit tests of those files miss (slow)
check        # every check, side by side: the gate before a commit
```

`check` runs the browser tests as checks of their own, side by side: Chromium in shards,
Firefox, WebKit, the specs on the consuming sites and those on a remote (`modules/dev/e2e.nix`);
a change runs again only the checks whose files it touches. `e2e` runs them in one go, and
`e2e --shard=<i>/<n>` one part of them.

A browser test runs in Chromium; it also runs in Firefox and WebKit only where the browser
decides the outcome (frames, the sandbox, events, layout, hydration) and carries
`{ tag: "@cross-browser" }` (`.claude/rules/tests.md`).

To try a site with engines on a remote, build a package, write its engines directory and serve both
from the repository (the engine server is AGPL-3.0-or-later and not in the `paidia` npm
package; `unsafe-process` contains nothing, so it listens on loopback only; `--sandbox
bubblewrap` is the jail, for a machine set up as `docs/remote.md` says):

```bash
paidia engines <package-dir> engines                    # a built language package
paidia serve result --engines engines --sandbox unsafe-process --listen 127.0.0.1:8080
```

It serves the directory with its headers, answers the wire and `GET /info` on the same port, and
prints a ticket secret once (`secret <hex>`). Without the directory it is the engine server alone.
To run one for a site, with jails and limits, as a NixOS service: `docs/remote.md`.

The flake has two locks: `flake.lock` (nixpkgs and flake-parts) and `nix/inputs/flake.lock`
(every other input, the partition's). `nix flake update --flake ./nix/inputs` moves the
second; `up` updates both and commits them. `checks.partition-pins` fails when the partition's
nixpkgs or flake-parts is not the root's revision.

A language package depends on this repository's protocol layer (`packages/protocol`,
`packages/worker`) and the builder, and on nothing else: a change to the element, the wrappers
or the stylesheet leaves its derivation, and its entry in a binary cache, as it was.
A language's workers are built in a `node_modules` that holds only `@paidia/protocol`
and `@paidia/worker` (`lib.npmWorkerOverrides`); `lib.checkLanguageInputs`
fails a build that reaches further, and `checks.language-inputs` runs it on two of the three templates
(docs/plan.md D77). The third, `templates/native/`, runs on a remote only, and its derivation also
names the worker files the remote starts (D99).

Version control is Jujutsu. Every decision, with its reasons, is a file in `docs/decisions/`;
`docs/plan.md` lists them. `AGENTS.md` is for coding agents.

## Licence

MIT OR Apache-2.0, at your option (`LICENSE-MIT`, `LICENSE-APACHE`), for the framework: the
core, the frame, the front ends, the elements and their wrappers, the protocol layer, the
build tools, the Nix library and the documentation. Two parts differ (REUSE 3.3: each file's
SPDX header or `REUSE.toml` says which; the texts are in `LICENSES/`):

| Part | Licence |
|---|---|
| everything else | MIT OR Apache-2.0 |
| `templates/`, the conformance kit's echo fixture: made to be copied | 0BSD |
| `packages/remote`: the engine server | AGPL-3.0-or-later |

The theme presets' palettes follow public colour schemes under the MIT licence, whose notice
stays in `REUSE.toml`. A copy of a template owes nothing at all, but a copy that depends on the
protocol package takes its licence for that dependency. The `paidia` npm package, `@paidia/protocol`,
`@paidia/data` and `@paidia/worker` are MIT OR Apache-2.0 (D82). See `CONTRIBUTING.md` to contribute.

`packages/remote`, the supervisor that runs a site's engines on a machine the site operates, is
AGPL-3.0-or-later (`packages/remote/LICENSE`): a network service owes its source to its
users, which the permissive licences' duties on distribution do not give. It combines with the
rest by section 13 of the AGPL. The wire it speaks, `stdioEndpoint()`, the token signer and the
ready-made workers are in the permissive layer, so a client, another remote or a worker in any
language owes nothing to it. The `paidia` npm package does not contain it. An operator who changes it sets
`source`, the URL its welcome gives to its users.
