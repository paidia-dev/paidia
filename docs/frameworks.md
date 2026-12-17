# Wrappers, Astro and the npm package

For a site's author whose site has a build: the components for React, Preact, Vue, Svelte, Solid
and Angular, the Astro integration and the Markdown plugins, and what the npm package `paidia`
holds and how to install it, also from the Nix store. A page with no build needs none of this:
[sites.md](sites.md).

## The wrappers

Each wrapper is the four elements as components with typed props and events,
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
| any HTML (Hugo, MkDocs, Sphinx, Jekyll, Zola, mdBook, Pandoc; Rails, Django, Phoenix, Laravel, ASP.NET Core; htmx, Turbo; Leptos, Blazor, Elm) | the script tag, no package | [sites.md](sites.md) |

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

The others are the same wrapper in their own spelling (D89, D127). Props keep the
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

## The npm package

`packages.npm` is the npm package `paidia`; `packages.npm-tarballs` holds it and its
four companions as `npm pack` tarballs (D82): `@paidia/protocol` (the package
protocol's types and validators) and `@paidia/worker` (`serve()`), both MIT OR
Apache-2.0 and what a language's own build imports; `@paidia/data` (MIT OR Apache-2.0: the
names of `paidia/data`, for a program that reads snapshots or checks a catalogue and needs no
more of the framework); and `@paidia/remote` (AGPL, for
operators). `paidia` depends on the first two, which are the names to import. `packages.cdn` is the
package's `cdn/` alone, to self-host.

`paidia` holds the framework twice, and a page uses one of the two (D135):

- `dist/`, for a bundler: one file for each source, not minified. The exports of the model, the elements, the
  wrappers and the tools point into it, and a deep path into it is no promise. It imports CodeMirror and the other packages by name, so the
  site's bundle holds one copy of each, and one of Paidia: `configure()` from `paidia` is the elements' own. The playgrounds
  directory is `/paidia/` unless `configure({ base })` says another.
- `cdn/`, for a page that loads the files as they are, from its own site or a CDN (`paidia/cdn/*`).

The exports: `paidia` (the framework-free model, an alias of `/core`); `paidia/solid`
(the wrapper) and `/preact/signals`; `paidia/themes/<name>.css` (theme presets);
`paidia/astro` (the integration) and `/astro/Playground.astro`; `paidia/static` (`renderStatic`, `itemsToHtml`: a playground as HTML, no DOM); `paidia/remark`, `/rehype`, `/markdown-it` and `/vite` (Markdown and Vite plugins, [fences.md](fences.md)); `paidia/element` and `/element/define` (also the elements' interfaces as types: `PaidiaPlaygroundElement`, …);
`paidia/loader` (`defineFrom()`: the elements from a CDN, each file checked by hash) and
`/embed` (the one script for a page with no build);
`paidia/highlight`; `paidia/items` (also the `schema` builders for `defineItemView`); `paidia/controls`; `paidia/core`;
`paidia/data` (pure data, no DOM: the fence notation, output snapshots, items as Markdown and HTML,
the message catalogue and its checks; D132); `paidia/i18n` (`registerLocale`, `registerMessages`, `createTranslator`) and
`paidia/locales/<language>` (a message catalogue to register); `paidia/headers`; `paidia/serve` (`serveDirectory`, a built
directory with its headers); `paidia/build` (`assembleSite`, `verifySite`),
`/precompute` and `/exercises`; `@paidia/worker` (`serve()`, for a language's worker);
`paidia/testing` (a server and a handle for browser tests, [guide.md](guide.md#browser-tests-of-your-package); under Node also an
engine with a launcher you inject, and a stand-in for the reader's action in tests);
`paidia/conformance` (the engine, its `Launcher` type, client and router a language's own
checks drive);
`paidia/react`, `/react/server`, `/preact`, `/vue`, `/svelte` and `/angular` (wrappers), `/types/solid`, `/types/vue` and
`/types/svelte` (types of the bare elements), `/html-custom-data.json`, `/web-types.json` and
`/custom-elements.json` (editor data). It also
installs the `paidia` command as a bin.

## Installing from the Nix store

For a site's own npm build (an Astro site, say), `lib.npmOverrides pkgs` and
`lib.mkNodeModules pkgs { npmRoot = ./.; }` give `node_modules` that install this flake's npm
package (`packages.npm`) and the two scoped packages it depends on, `@paidia/protocol` and
`@paidia/worker` (`packages.npm-protocol`, `npm-worker`), from the store, as `file:.paidia`,
`file:.paidia-protocol` and `file:.paidia-worker` in the site's lock
([guide.md](guide.md#a-sites-own-npm-build)). They are not on the npm registry: a lock that
names `paidia` alone has npm fetch the two from there, which fails. `lib.npmWorkerOverrides pkgs` installs `@paidia/protocol` and `/worker`
alone, for the builds that make a language's workers (D82).

A site built with nixpkgs' `importNpmLock` by hand installs it from the store so:

1. Link the three packages into the site (git-ignored), add each to its `package.json`, set
   `install-links=true` in its `.npmrc`, and update the lock with
   `npm install --install-links=false`, then `npm install`. The first reads the linked packages
   again (a plain `npm install` keeps the lock's entries from an earlier build); the second
   writes the entries back as copies.

   ```sh
   nix build paidia#npm --out-link .paidia
   nix build paidia#npm-protocol --out-link .paidia-protocol
   nix build paidia#npm-worker --out-link .paidia-worker
   ```

   ```json
   "dependencies": {
     "@paidia/protocol": "file:.paidia-protocol",
     "@paidia/worker": "file:.paidia-worker",
     "paidia": "file:.paidia"
   }
   ```
2. Build `node_modules` with the store paths in place of those entries:

   ```nix
   pkgs.importNpmLock.buildNodeModules {
     npmRoot = ./site;
     nodejs = pkgs.nodejs;
     derivationArgs = {
       npmDeps = pkgs.importNpmLock {
         npmRoot = ./site;
         packageSourceOverrides = {
           "node_modules/paidia" = inputs'.paidia.packages.npm;
           "node_modules/@paidia/protocol" = inputs'.paidia.packages.npm-protocol;
           "node_modules/@paidia/worker" = inputs'.paidia.packages.npm-worker;
         };
       };
       env.npm_config_install_links = "true";
     };
   }
   ```

## Astro and the Markdown plugins

1. In Astro, add `paidia({ dir, base: "/paidia/" })` from `paidia/astro`, with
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
   titles) is in [fences.md](fences.md). A plugin writes the element's script before a page's
   first playground; give it `script: false` (to the integration, or to a plugin) when the page's
   own bundle imports `paidia/element/define`, since beside the tag that copy fails with
   `two-copies`. A wrapper beside the tag works: it uses the tag's elements
   ([sites.md](sites.md)).
2. Add `precompute` to a fence (` ```my-language playground precompute `), or `precompute: "all"` to
   the integration's options, and its outputs are computed when the site builds: readers see
   them before any engine downloads, in a static copy of each output (as `paidia/static` writes
   it), so the playground does not grow when it mounts. Other static sites run
   `paidia precompute <site> <playgrounds>` on `<paidia-playground precompute>`
   elements (D41).

`tests/consumer` is such a site, built by `checks.consumer` and run in three browsers. A site
that uses Astro's `security.csp` and has an inline script Astro does not hash, such as the
hydration script of `@astrojs/solid-js`, names its text (or its `sha256-` hash) in the
integration's `inlineScripts`, and its hash joins the policy. The integration also writes the
headers for the site's URL base and checks the built site (`verify`, an error by default). `host: "none"` is for a host that sends no
headers, such as GitHub Pages: it writes no header file and verifies the pages' and frames'
`<meta>` policies instead ([hosts.md](hosts.md#hosts-without-headers-github-pages)).
