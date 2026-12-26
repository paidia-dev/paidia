# Wrappers, Astro and the npm packages

For a site's author whose site has a build: the components for React, Preact, Vue, Svelte, Solid
and Angular, the Astro integration and the Markdown plugins, and what the npm packages hold and
how to install them, also from the Nix store. A page with no build needs none of this:
[sites.md](sites.md).

## The wrappers

Each wrapper is the elements as components with typed props and events,
printed from the elements' API ([elements.md](elements.md)). Each framework has a
package of its own, beside `@paidia/core`.

| Framework | Install | Use |
|---|---|---|
| React 19; Next.js, React Router | `npm i @paidia/core @paidia/react` | `import { Playground, PlaygroundOutput } from "@paidia/react"` |
| Preact 11 | `npm i @paidia/core @paidia/preact` | `import { Playground } from "@paidia/preact"`; signals: `@paidia/preact/signals` (`@preact/signals-core`) |
| Solid 2 | `npm i @paidia/core @paidia/solid` | `import { Playground } from "@paidia/solid"` |
| Vue 3.5; Nuxt | `npm i @paidia/core @paidia/vue` | `import { Playground } from "@paidia/vue"` |
| Svelte 5.7 and later; SvelteKit | `npm i @paidia/core @paidia/svelte` | `import { Playground } from "@paidia/svelte"` (components as source: your build compiles them) |
| Angular 22 and later | `npm i @paidia/core @paidia/angular` (`@angular/forms` to match, for `[formField]`) | `import { Playground } from "@paidia/angular"` (standalone, signals, no zone.js) |
| Astro 5 and later | `npm i @paidia/core @paidia/astro` | `import paidia from "@paidia/astro"`, the integration ([below](#astro-and-the-markdown-plugins)) |
| a bundled page with no framework | `npm i @paidia/core` | `import "@paidia/core/element/define"` |
| any HTML (Hugo, MkDocs, Sphinx, Jekyll, Zola, mdBook, Pandoc; Rails, Django, Phoenix, Laravel, ASP.NET Core; htmx, Turbo; Leptos, Blazor, Elm) | the script tag, no package | [sites.md](sites.md) |

```tsx
import { Playground, PlaygroundOutput } from "@paidia/react";

<Playground id="p" language="python" value={code} onChange={setCode} onItems={(d) => …} />
<PlaygroundOutput htmlFor="p" output="run" controls />
```

Each package has four components: `Playground`, `PlaygroundOutput`, `PlaygroundControl` (one button of a playground's, anywhere on
the page: `<PlaygroundControl htmlFor="p" name="run" />`) and `PlaygroundTabs`.

A wrapper renders the element with its attributes and the code as a `<pre><code>` child (the static
view, made once from the first value, so the server's HTML has it). It loads the elements' definition
in the browser, so a page need not import `@paidia/core/element/define`; `defineElements()`, in every
package, does it and resolves once they are defined. It writes no `style` attribute and no HTML of its
own, so a strict page policy holds. The Vite plugin ([building.md](building.md#in-a-vite-site)) and the Astro
integration tell the elements in your bundle where the playgrounds directory is. With another bundler, a page
whose directory is not `/paidia/` calls `configure({ base: "/…/" })` from `@paidia/core/element/define` before
any Run: the frame documents come from that directory, never from an element's `base`, which names packages only.

**Props.** What the elements can do ([elements.md](elements.md)) is a prop:

- An attribute with a fixed set of words has them as its type, so a misspelt `editor` is an error where
  you write it. A control's `name` is a built-in's, or your own, which has a dot.
- A list of words (`toolbar={["run", "reset"]}`, `disable`, `live`, `variant`) is written into the
  attribute, joined with spaces, and is in the server's HTML; an object (a list of `markers`, a
  `storage` of your own) is set by the script, so the server's HTML lacks it.
- What the element alone reads from a `<template>` child is a prop, set by the script: `setup`,
  `prelude`, `tests` (an exercise's; `onItems` gets what they came to as `checks`), `stdin` (the input
  text), `hints` and `solution` (an exercise's), `afterCode` (hidden text after the code; `after` is the
  DOM's own method), `files` (`{ name, text }[]`, beside the code), `noteList` (a build's notes, and your
  own on lines) and `examples`. It wins over the template. The templates `data-after`, `data-file` and
  `data-notes` count only with the attribute `notes`; the props count without it.
- A prop that you take away (`undefined`, `null`, or left out) has its default back. One that you never
  gave leaves the element's own children alone.
- HTML's own props and handlers (`id`, `role`, `onClick`) go to the element, except `style`, which a
  strict policy refuses.
- A named slot (`run-icon`) is a prop (`runIcon`, a node), drawn in a `<span slot>`.

**The code.** `value` with the handler of an edit binds it both ways; `defaultValue` is the uncontrolled
form. Every change that your page did not make by `value` is told, with the text and a detail whose
`by` says who made it:

| `by` | What |
|---|---|
| `reader` | typing, Reset, an example from the menu, Format, Rename, "Use the solution" |
| `site` | a script's `reset()` or `insertText()` |
| `foreign` | a text from a link or the page's storage, and an edit of another person |

`value` is the program as it is, each blank line in it too. A text with a line break at its end shows an
empty last line in the editor, so give it without one.

So the bound value is always the code on the page. Give another text, also one that was there before, and
the element shows it.

In React, Preact, Vue and Solid your page gives each text back with its next rendering. It may do so late,
once a slow store has it: a text that comes back within a second of being told is not written, so what the
reader typed since stays. A page that only listens, and gives no text back, waits that second before it can
set a text that the reader has just passed through (an undo button of its own, pressed while the reader
types). In Svelte and Angular the binding takes each text at once, and whatever your page gives afterwards
is written, as with the framework's own fields: a store that gives an old text back late takes away what
the reader typed since.

`by` does not say whose text it is: Undo reset can bring back a text from a link. If you store the value,
store `provenance` beside it ([sandbox.md](sandbox.md#programs-from-elsewhere)). A handler that alters the
text before it gives it back (it tidies it, say) must not make a stranger's program your site's own. What
your page gives within a second of a change to a foreign document stays foreign, also when it gives the same
text again later; a text that you alter later, give with
`playground.loadText(text, { provenance: "foreign" })`. A text that is your page's own (its Reset button's)
is that again with `playground.loadText(text, { provenance: "site" })`.

| | Each edit | When the reader leaves the editor |
|---|---|---|
| React | `onChange(value, detail)`, as React's own fields | |
| Preact, Solid | `onInput(value, detail)` | `onChange(value, event)` |
| Vue | `v-model`, `@input(value, detail)` | `@change(value, event)` |
| Svelte | `bind:value`, `oninput(value, detail)` | `onchange(value, event)` |
| Angular | `[(value)]`, `(edited)` | `(change)`, the element's own event |

**The other events** are `onState`, `onItems`, `onDiagnostics`, `onLink`, `onAsk`, `onBind` and `onRender`,
typed from the elements' API; a handler gets the detail and then the event, so that of `onAsk` can
`preventDefault()`. Every other event of the model (`playground-input`, a site feature's) reaches the
element, not a prop: listen on the element.

**The model.** `useElementPlayground()` gives an element's model and the `ref` to put on it. The model is
`undefined` until the element has made it and once the element has left the page, and it is the new one
when a change (of `language`, say) makes another. `usePlaygroundState(model, pick?)` reads any model, an
element's, `createPlayground()`'s or `createModel()`'s, and types the part by that model's snapshot (a bare
model's has each feature's keys as optional: present once `use()` installed it). A component that reads one
part renders when the part changes, and `pick` may use the component's own props and state.

```tsx
const [playground, ref] = useElementPlayground();
const running = usePlaygroundState(playground, (s) => s.state.running.length > 0);

<Playground ref={ref} language="python" />
```

In a React Server Component, pass `<StaticCode language code tokens? />` from `@paidia/react/server` as the
children of `<Playground>`: the code reaches the page as spans, none of it as JavaScript (rendered where it
hydrates, it is in the bundle too). The marks for hidden direction characters ([sandbox.md](sandbox.md)) come with the
playground: the server's HTML has none.

**So that nothing moves while a page loads**, link the static view's sheet in its head
(`@paidia/core/static.css`, or `element/static.css` of the playgrounds directory): without it the
server's HTML shows a bare `<pre>`, which grows when the element mounts. A playground with `noteList`
still grows when it mounts, by a box below the line of each note that a build answered (your own on a
line adds a number to it, and no height unless the line then wraps), and one with `files` when its editor
arrives on `basic` and `full`, by a line per file above the code. With `editor="plain"` it keeps its height: a
note takes none, and the row of files has its place from the first paint if the server's HTML holds
each file, as a `<template data-file="lib.py">` child of a playground with the attribute `notes`. The
`files` prop is set by the script, so its row comes with it. Vue takes a `<template>` child apart
while hydrating, so there files come only as the prop.

The others are the same wrapper in their own spelling, and each package exports the
same names for the same things: the components, `defineElements`, the elements' types,
`itemView`, `controlView`, `SiteItemViewHandle` (what `itemView` returns, the core's type) and
`Selectable` (what a model hook takes: any model). Each spells a prop as its
framework spells the attribute: React and Preact the DOM property (`readOnly`, `htmlFor`,
`className`, `runTimeoutMs`), Solid, Vue and Svelte the attribute's name,
camelCased (`readonly`, `storageKey`, `for`, `class`, `runTimeout`), and Angular's inputs the same.

```vue
<script setup lang="ts">
import { ref } from "vue";
import { Playground } from "@paidia/vue";
const code = ref('print("hi")');
</script>
<template>
  <Playground language="python" v-model="code" @items="log" />
</template>
```

```svelte
<script lang="ts">
  import { Playground } from "@paidia/svelte";
  let code = $state('print("hi")');
</script>
<Playground language="python" bind:value={code} onitems={(d) => log(d)} />
```

`<PlaygroundTabs>` is `<paidia-tabs>` ([playgrounds.md](playgrounds.md#several-playgrounds-in-tabs)): the
playgrounds inside it are its tabs, each a component as anywhere else.

```tsx
<PlaygroundTabs label="Language" sync="language">
  <Playground language="python" defaultValue={'print("hi")'} />
  <Playground language="ruby" defaultValue={'puts "hi"'} />
</PlaygroundTabs>
```

In Angular the element's own name is the component's selector: `<paidia-tabs>` with `<paidia-playground>`s
inside. In Astro, write `<paidia-tabs>` around `<Playground>`s.

In Vue, `@state`, `@items`, `@diagnostics`, `@link`, `@ask`, `@bind` and `@render` are the other events, the
default slot is the static view and a named slot is `#run-icon`. `useElementPlayground(ref)` takes the
template ref of a `<Playground>` (or of the bare element) and is a ref of the model, and
`usePlaygroundState(model, pick?)` a computed ref of the part; a component exposes its `element`.

In Svelte the handlers are the props `onstate`, `onitems`, `ondiagnostics`, `onlink`, `onask`, `onbind` and
`onrender`, and a slot is a snippet prop (`runIcon`). `bind:element` is the custom element;
`elementPlayground(() => element)` and `playgroundState(() => model, pick?)` read the model, and `.current`
follows it in an effect or a template:

```svelte
<script lang="ts">
  import { elementPlayground, type PaidiaPlaygroundElement, Playground, playgroundState } from "@paidia/svelte";
  let element = $state<PaidiaPlaygroundElement>();
  const playground = elementPlayground(() => element);
  const engine = playgroundState(() => playground.current, (s) => s.state.engine);
</script>
<Playground language="python" bind:element />
<p>{engine.current}</p>
```

The Svelte components ship as source, as Svelte libraries do; their types are in the package. Server
rendering (Nuxt, SvelteKit) prints the element and its static view, and the client hydrates it with no
warning.

In Solid, `createElementPlayground()` returns `[model, ref]` (give `ref` to `<Playground>`), and
`createPlaygroundState(model, pick?)` is an accessor over a part:

```tsx
const [code, setCode] = createSignal('print("hi")');
const [playground, ref] = createElementPlayground();
const running = createPlaygroundState(playground, (s) => s.state.running.length > 0);

<Playground ref={ref} language="python" value={code()} onInput={setCode} />
<p>{running() ? "It runs" : "It waits"}</p>
```

The wrapper is written without
JSX, so it needs no Solid compiler plugin; the page's own JSX does. Solid's server rendering leaves
its hydration script to the page: a strict policy admits it by hash.

Angular has a standalone component per element (`Playground`, `PlaygroundOutput`, …) with signal
inputs and outputs: `[(value)]` binds the code, `[formField]` binds a field of a signal form
(`FormValueControl<string>`; there is no `ControlValueAccessor`), `(edited)` carries the detail of an
edit, `(touch)` marks the field touched, `(ask)` emits the `CustomEvent` itself (`event.detail`,
`event.preventDefault()`: the page draws its own line and answers through `input-live`), and the static view and a slot (`slot="run-icon"`) are
the element's children. `@paidia/angular` also has `playgroundSignal(source, pick?)` (a `Signal` of
the snapshot or a part, in an injection context), `elementPlayground(source)` and the elements'
types. It needs no zone.js and works with Angular's prerendering and server rendering. The package
is compiled in Angular's partial format, so your build links it.

## The npm packages

The framework is twelve npm packages. A site installs `@paidia/core` and, with a
framework, that framework's package. A framework package has its framework and `@paidia/core` as
peers, so a page holds one copy of the core; `@paidia/core` has no framework among its peers.

| Package | What | Peers |
|---|---|---|
| `@paidia/core` | the elements, the model, the controls, the highlighter, the themes, the loader, the catalogues, the Markdown plugins, the test tools, the Node tools and the `paidia` command (exports below) | CodeMirror and Lezer; `markdown-it` and `vite`, optional |
| `@paidia/react` | the React wrapper; `./server` (`StaticCode`, for a server component) | `react`, `react-dom` 19 or later |
| `@paidia/preact` | the Preact wrapper; `./signals` (signals over the model) | `preact` 11 or later; `@preact/signals-core`, optional |
| `@paidia/vue` | the Vue wrapper; `./types` (the bare elements' types for Vue's templates) | `vue` 3.5 or later |
| `@paidia/svelte` | the Svelte components, as source; `./types` | `svelte` 5.7 or later |
| `@paidia/solid` | the Solid wrapper; `./types` | `solid-js`, `@solidjs/web` 2 or later |
| `@paidia/angular` | the Angular components, in Angular's partial format | `@angular/core` 22 or later; `@angular/forms` 22 or later, optional |
| `@paidia/astro` | the Astro integration; `./Playground.astro` | `astro` 5 or later |
| `@paidia/protocol` | the package protocol's types and validators, what a language's own build imports | |
| `@paidia/worker` | `serve()`, for a language's worker | |
| `@paidia/data` | the names of `@paidia/core/data`, for a program that reads snapshots or checks a catalogue and needs no more of the framework | |
| `@paidia/remote` | the engine server, for operators ([remote.md](remote.md)); AGPL-3.0-or-later | |

Every package but `@paidia/remote` is MIT OR Apache-2.0. `@paidia/core` depends on `@paidia/protocol` and `@paidia/worker`, which are the
names to import for what they hold.

The flake builds each: `packages.npm-core` is `@paidia/core`, `packages.npm-<name>` each other
package (`npm-react`, …, `npm-astro`, `npm-protocol`, `npm-worker`, `npm-data`, `npm-remote`), and
`packages.npm-tarballs` holds all twelve as `npm pack` tarballs. `lib.npmOverrides` installs the same
files, but without the documents of the next paragraph. `packages.cdn` is the core's `cdn/` alone, to self-host,
with the licence texts of what it holds.

The packages carry the documents of their version: `@paidia/core` the pages for a site's author in
`docs/` and their index, `llms.txt`; `@paidia/worker` the procedure for a coding agent that makes a
language playable, `skills/new-language/SKILL.md`. Their links to anything else name the tag of the
release, `v<version>` or `protocol-v<version>`.

`@paidia/core` holds the framework twice, and a page uses one of the two:

- `dist/`, for a bundler: one file for each source, not minified. The exports of the model, the
  elements and the tools point into it, and a deep path into it is no promise. It imports
  CodeMirror and the other packages by name, so the site's bundle holds one copy of each, and one
  of Paidia: `configure()` from `@paidia/core` is the elements' own, and the wrappers import the
  elements from it. The playgrounds directory is `/paidia/` unless the Vite plugin, the Astro integration
  or `configure({ base })` says another.
- `cdn/`, for a page that loads the files as they are, by their address: `cdn/element/` with
  `cdn/chunks/` beside it from its own copy, `cdn/mapped/` from a CDN (`https://cdn.jsdelivr.net/npm/@paidia/core@VERSION/cdn/mapped/`)
  with the page's import map ([cdn.md](cdn.md)). No export names them.

The exports of `@paidia/core`: `.` (the framework-free model); `./themes/<name>.css` (theme
presets) and `./static.css` (the static view); `./static` (`renderStatic`, `itemsToHtml`: a
playground as HTML, no DOM); `./remark`, `./rehype`, `./markdown-it` and `./vite` (Markdown and
Vite plugins, [fences.md](fences.md)); `./element` and `./element/define` (also the elements'
interfaces as types: `PaidiaPlaygroundElement`, …); `./loader` (`defineFrom()`: the elements from
a CDN's `cdn/mapped/`, each file checked by hash, through the page's import map) and `./embed` (the one script for a page with no build); `./embed-frame` (`embedFrame()`: a playground in a frame of the playgrounds' host, [framed-embed.md](framed-embed.md));
`./highlight`; `./items` (also the `schema` builders for `defineItemView`); `./controls`; `./shared`
(`bindShared()`: the code and the outputs in a document that several people edit, [shared.md](shared.md)); `./data`
(pure data, no DOM: the fence notation, output snapshots, items as Markdown and HTML, the message
catalogue and its checks); `./i18n` (`registerLocale`, `registerMessages`,
`createTranslator`, `resolveLanguage`, `watchLanguage`) and `./locales/<language>` (a message catalogue to register); `./headers`;
`./serve` (a built directory with its headers, for a server of yours; both in
[hosts.md](hosts.md#a-server-of-your-own)); `./build` (`packageLanguage`, `assembleSite`,
`verifySite`, `buildPages`, the playgrounds of a built site's pages finished, and
[five for an integration of your own](#an-integration-of-your-own)) and `./exercises`; `./testing` (a server and a handle for browser
tests, [guide.md](guide.md#browser-tests-of-your-package)) and `./testing/node` (under Node only:
an engine with a launcher you inject, and a stand-in for the reader's action in tests);
`./conformance` (under Node only: the conformance kit and `startPackage`, a language's own
checks on its workers); `./html-custom-data.json`, `./web-types.json` and `./custom-elements.json` (editor data).

Each function, class and constant that an export gives is in one of these documents, with what it is for: search them for
its name.

Every export of the packages imports under Node too, also `./element` and `./element/define`, so a module that a
server renders with may import `defineItemView` or `configure` from there: where there is no DOM the
elements' classes are only names, and nothing is defined. Three exports are sources for a framework's own
compiler, and Node alone imports none of them: `@paidia/svelte`, `@paidia/angular` and
`@paidia/astro/Playground.astro`.

`@paidia/core` also installs the `paidia` command as a bin. In a project that installed the
package, `npx paidia …` runs it (or a script of `package.json`, as `paidia …`); with no such
project, `npx @paidia/core …`. A bare `npx paidia` elsewhere asks the registry
for a package named `paidia`, which is not this project's. With Nix the command needs no npm project:
`nix run github:paidia-dev/paidia -- <command>`, or `packages.paidia` of the flake in a development shell.

### Subpaths outside the semver guarantee

Every export of the npm packages follows semver, except these. Any release may change
them, a patch too; the API baseline records each as a subpath, with none of its names. Each is a
tool for a package's own tests, or a name the framework's own packages import. A package of the
framework that imports one depends on that sibling's exact version (`@paidia/core` and
`@paidia/worker` on `@paidia/protocol`, `@paidia/astro` on `@paidia/core`), as Angular's and Vue's
packages pin theirs.

| Subpath | What | Use it for |
|---|---|---|
| `@paidia/core/testing/node` | an engine with an injected launcher, and the reader's token | a test that drives the kernel's engine itself, under Node.js |
| `@paidia/core/fences` | the one transform from a fenced code block to an element | nothing: `@paidia/astro` is built on it; a site uses `/remark`, `/rehype`, `/markdown-it` or `/vite` |
| `@paidia/protocol/internal` | every module of the protocol layer whole | nothing: the framework's own packages import it; a language package imports `@paidia/protocol` |
| `@paidia/remote/testing` | a remote on a loopback port with the unsafe sandbox | a package's own tests, never a public listener |

Each function, class and constant within the guarantee is in a document, and each type that a signature names can be
imported. A name for the framework's own code alone is behind one of these subpaths, or not exported.

Within the guarantee, a minor release may add a member to a union or a record (an item kind, a
trigger, a status, a feature) and change the kernel's policy (`METHOD`'s `limits` and
`admits`): code that reads one keeps a default branch, and reads a limit at run time. The wire's
own limits are fixed for its version 1, raised or lowered ([protocol.md](protocol.md#7-versioning)).

A language package's own checks use `@paidia/core/conformance`, which the guarantee covers
([guide.md](guide.md#a-languages-own-checks)); a test that drives the kernel's engine itself uses
`@paidia/core/testing/node`.

### An integration of your own

For a site generator that has no plugin here, `@paidia/core/build` has what the Astro integration and the Vite plugin
do around a build. In the order of a build:

| Function | Does |
|---|---|
| `checkSandboxRecord(dir, sandbox)` | throws where `dir` is no directory, or was built for another `sandbox` than the site's (left out: the default). Call it first |
| `joinUrlPath(siteBase, base)` | the address of the directory on the site, `/docs/` and `/paidia/` as `/docs/paidia/`: one slash at each end |
| `inlineScriptHashes(scripts)` | the `sha256-…` of each inline script, given as its text or its hash, for the page's `script-src` |
| `copyInto(dir, site, base, headers, { host })` | after the build: copies the directory into the site's output under `base`, and with `headers` true writes its header rules for the host |
| `formatFindings(findings)` | what `verifySite()` found, as the text that `paidia verify` prints |

## Installing from the Nix store

This is for a site that takes a commit of the framework which no release has.<!-- unpublished --> Until the
first release, that is every site: nothing is on npm's registry yet.<!-- /unpublished --> Its flake has the framework as an
input, here `paidia`, and the npm packages come from there (here for a page with React):

1. Link the packages into the site: `@paidia/core`, the framework's package that the site uses, and the two that
   the core depends on. Without those two npm looks for them on its registry, not in this commit.

   ```sh
   nix build paidia#npm-core --out-link .paidia-core
   nix build paidia#npm-react --out-link .paidia-react
   nix build paidia#npm-protocol --out-link .paidia-protocol
   nix build paidia#npm-worker --out-link .paidia-worker
   ```

   ```json
   "dependencies": {
     "@paidia/core": "file:.paidia-core",
     "@paidia/protocol": "file:.paidia-protocol",
     "@paidia/react": "file:.paidia-react",
     "@paidia/worker": "file:.paidia-worker"
   }
   ```

   The links are build inputs, not source: put `.paidia-*` into `.gitignore` and the ignore lists of the site's linters
   and formatters (Biome: `"!!.paidia*"` in `files.includes`; `tsconfig.json`: `"exclude": [".paidia*"]`).
2. Write the lock, now and whenever the input moves:

   ```sh
   npm install --install-links=false
   npm install --install-links=true
   ```

   The first reads the linked packages again, which a plain `npm install` does not. The second writes their
   entries back as copies, which step 3 replaces.
3. Build `node_modules` in the flake, with the tarballs of this commit's packages in place of those entries:

   ```nix
   nodeModules = inputs.paidia.lib.mkNodeModules pkgs { npmRoot = ./.; };
   ```

   `npmRoot` holds the site's `package.json` and `package-lock.json`. A site that calls nixpkgs' `importNpmLock`
   itself passes it what `lib.npmOverrides` gives, which skips a package the lock lacks:

   ```nix
   pkgs.importNpmLock.buildNodeModules {
     npmRoot = ./.;
     nodejs = pkgs.nodejs;
     derivationArgs = {
       npmDeps = pkgs.importNpmLock {
         npmRoot = ./.;
         inherit (inputs.paidia.lib.npmOverrides pkgs) packageSourceOverrides;
       };
     };
   }
   ```

## Astro and the Markdown plugins

In Astro, install `@paidia/astro`, `@paidia/core` and, for `.mdx` pages, `@astrojs/mdx`, and add the
integration. This is a whole configuration, with a [policy](hosts.md#the-pages-policy):

```ts
// astro.config.ts
import mdx from "@astrojs/mdx";
import paidia from "@paidia/astro";
import { defineConfig } from "astro/config";

export default defineConfig({
  integrations: [mdx(), paidia({ dir: "playgrounds", base: "/paidia/" })],
  security: { csp: true },
});
```

`dir` is the playgrounds directory, built before the site by `npx paidia site playgrounds
node_modules/@paidia/lang-python`<!-- unpublished --> once the languages are on npm, and until then with
Nix<!-- /unpublished --> ([building.md](building.md)), and `base` is where your site serves it. Leave out `mdx()` if you have no `.mdx` pages. Then a page, `src/pages/index.md` or
`src/pages/index.mdx`:

````md
# Doubling

```python playground
print(21 * 2)
```
````

`astro build` copies the directory into your site, writes its headers and checks the result.

**Only a build does some of this.** `astro dev` shows every playground and runs it, but computes nothing in
advance: outputs (`precompute`), answers to notes, proof states and the run of every playground come with
`astro build`, and so does the check. `astro preview` shows the built site. Both send the playgrounds' files with
the headers that your host will send (a preview with Vite 6.1 or later); the site's own pages get none of your
host's headers in either.

1. Fences such as ` ```my-language playground ` become playgrounds in `.md` and in `.mdx` pages, with
   Sätteri (Astro 7's default) or the unified processor. In a Solid island
   (Solid 2: `solid-js`, `@solidjs/web` and `@astrojs/solid-js` 8), `<Playground>` of `@paidia/solid`:
   `<Playground client:visible language="my-language" value="…" />`, with the code as `value` (or
   a `<pre><code>` child). Its `base` prop sets where the playgrounds are (default `/paidia/`).
   The element follows its props: another `value` is another text, and another `language` a new playground.
   Without Solid, `<Playground language="my-language" code="…" />` from
   `@paidia/astro/Playground.astro` renders the static view at build time ([below](#the-astro-component)).
   Other Markdown pipelines have a plugin each: `@paidia/core/remark`, `/rehype`,
   `/markdown-it`, and `/vite` serves and copies the built directory; `@paidia/core/static`
   renders a playground as HTML on any server. The fence notation (marked lines and words, ids,
   titles) is in [fences.md](fences.md), and so is what the build says of a
   [mistake](fences.md#mistakes) in a fence. A plugin and `<Playground>` write the element's script
   before a page's first playground; give the integration, or the plugin, `script: false` when the page's
   own bundle imports `@paidia/core/element/define`, since beside the tag that copy fails with
   `two-copies`. A wrapper beside the tag works: it uses the tag's elements
   ([sites.md](sites.md)).
   The integration takes the plugins' options as they are (`allow`, `defaults`, `mistakes`, `otherWords`, …;
   [fences.md](fences.md#allow-and-defaults)).
2. Add `precompute` to a fence (` ```my-language playground precompute `), or `precompute: "all"` to
   the integration's options, and its outputs are computed when the site builds: readers see
   them before any engine downloads, in a static copy of each output (as `@paidia/core/static` writes
   it), so the playground does not grow when it mounts. The playgrounds of one `session` run in one environment, in
   the page's order
   ([playgrounds.md](playgrounds.md#a-notebook-with-its-results-in-the-page)). An image of
   pixels among the outputs is written once to `paidia-images/` at the site's root, named by its
   hash, and the copy links to it relative to the page: a policy with an `img-src` needs `'self'` in
   it for the copy, beside the `blob:` of the playground's own images.
3. With `tabGroups: true` in the integration's options, or `tabGroups: { label: "Language", sync: "language" }`,
   neighbouring fences with the word `tab` (` ```my-language playground tab `) are one group under a row of
   tabs ([fences.md](fences.md#tabs)).
4. With `notes: true` in the integration's options (short for `allow: ["notes"]`), a fence's flag `notes` is read and its
   notes (a hover, completions, hidden lines, files beside the code) are answered by the package's
   workers when the site builds ([fences.md](fences.md#notes)).
5. Every playground of the built pages is run once when the site builds, as a reader's Run would, and one
   that ends with an error fails the build, with its page and its line. A fence that is meant to fail
   says `fails`, one that is not to be run `untested`, and a fence `expected` holds the text a run must
   show ([fences.md](fences.md#words-for-the-build)). `<Playground>` has a prop for each. `runs: false` in the integration's options turns the step off.

**The build runs your pages' code** on your machine, not in a reader's sandbox: 2, 4 and 5 do, and so does a fence with the word
`states`. Build only pages whose authors you would let run a program there. For others, `execute: false` in the integration's
options runs no playground's code, whatever a fence says ([building.md](building.md#the-build-runs-your-pages-code)).

Any other site runs `paidia pages <site> <playgrounds>` after its generator, which does what 2 to 5
say ([building.md](building.md#a-built-sites-pages)).

**The policy.** With Astro's `security.csp` on, the integration adds the sources that playgrounds need
(`frame-src 'self'`, and to a list of your own `connect-src 'self'`, `img-src blob:` and `script-src 'self'`), and
the build's log says which. A site whose policy is written elsewhere adds them itself
([hosts.md](hosts.md#the-pages-policy)). An inline script that Astro does not hash, such as the hydration script
of `@astrojs/solid-js`, goes into the integration's `inlineScripts`, as its text or its `sha256-` hash, and its hash
joins the policy.

**The host.** `host` names the one that serves the site (default `cloudflare`): the integration writes
its header rules for the site's URL base and checks the built site (`verify`, an error by default; a page with no
policy at all is a warning). `host: "none"` is for a host that sends no headers, such as GitHub Pages: it writes no
header file, moves each page's `<meta>` policy to the start of the head, and verifies that and the frames' own
([hosts.md](hosts.md#hosts-without-headers-github-pages)).

The check reads a page's policy where the page's HTML shows a playground. A page whose playgrounds are all in
islands with `client:only` shows none. Name it, by its file's path in the output, and it is checked too:
`page: ["index.html", "play/index.html"]`. A build that finds no page to check warns.

### The Astro component

`<Playground>` of `@paidia/astro/Playground.astro` takes what a fence says with the part fences before it,
and writes the same HTML:

```astro
---
import Playground from "@paidia/astro/Playground.astro";
---

<Playground
  language="python"
  code={"def double(x):\n    return 0"}
  tests={"assert double(2) == 4"}
  hints={["Twice a number is a sum."]}
  solution={"def double(x):\n    return x + x"}
  id="double"
  storage="local"
/>
```

| Props | What |
|---|---|
| `language`, `code` | required; `code` is a text |
| `setup`, `prelude`, `tests`, `stdin`, `solution`, `expected`, `afterCode` | the text of the part fence of that name; `afterCode` is the fence `after`, and needs `shown` |
| `hints` | a list of texts, a hint each |
| `shown` | a list of `"prelude"` and `"after"`, the parts that stand beside the code |
| `markers` | the marks as a fence writes them: `{2} "name"` |
| `id`, `title`, `label`, `argv`, `depends-on`, `tabs`, `editor`, `inputs`, `toolbar`, `keymap`, `live`, `start`, `disable`, `session` | the options of a fence ([fences.md](fences.md#what-reaches-the-element)). The integration's options hold none back, since the page is your own, and each takes what the element's attribute takes ([elements.md](elements.md#attributes)), whatever a fence may write: `tabs="run.figures"` |
| `readonly`, `autorun`, `wrap`, `diff`, `bands`, `precompute`, `notes`, `fails`, `untested`, `states` | true or false, as the word in a fence |
| `share`, `storage` | a button for a link to the reader's code, and where edits are kept ([playgrounds.md](playgrounds.md)): no fence sets these |
| `outputs` | snapshots computed in advance |

Any other prop, and a value it does not take, is an error in the build.

The integration's `defaults` hold for this component too, where a prop does not say (`wrap={false}` and
`inputs="false"` say so), and so does its `precompute: "all"` (`precompute={false}`).

The props are your site's own code, so nothing holds one back. Write each out, and do not spread a
stranger's data into them (`<Playground {...entry.data} />`): that data could then choose `storage`, `share`,
`start` and `session`, which a fence gets only where your `allow` names it, or never. If a prop has to hold such data,
check it yourself first: `title`, `label` and `argv` are not shortened or cleaned here, as a fence's are.
