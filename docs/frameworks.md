# Wrappers, Astro and the npm packages

For somebody whose site has a build. This page shows the components for React, Preact, Vue, Svelte, Solid and
Angular, the Astro integration, and what is in the npm packages. A page with no build needs none of it
([sites.md](sites.md)).

| You use | Go to |
|---|---|
| React, Next.js, React Router | [A lesson in React](#a-lesson-in-react) |
| Vue, Svelte, Solid, Angular, Preact | [The same in the others](#the-same-in-the-others) |
| Astro | [Astro and the Markdown plugins](#astro-and-the-markdown-plugins) |
| Docusaurus, VitePress or another generator | [generators.md](generators.md) |
| a bundler and no framework | `import "@paidia/core/element/define"`, then write the elements in your HTML ([sites.md](sites.md#the-elements)) |

## A lesson in React

1. Install the framework, its React components and a language. Then write the playgrounds directory, which
   holds the languages and the frames that programs run in. `public/` stands for your project's directory of
   static files:

   ```sh
   npm install @paidia/core @paidia/react @paidia/lang-python
   npx paidia site public/paidia --base /paidia/ node_modules/@paidia/lang-python
   ```

2. Write a component. This one holds the code in its state, has a button of its own that runs it, and shows
   the result in the app:

   ```tsx
   import { itemsToText } from "@paidia/core/items";
   import { Playground, PlaygroundControl } from "@paidia/react";
   import { useState } from "react";

   const start = "print(6 * 7)";

   export function Lesson() {
     const [code, setCode] = useState(start);
     const [result, setResult] = useState("");
     return (
       <>
         <Playground
           id="lesson"
           language="python"
           toolbar="none"
           value={code}
           onChange={setCode}
           onItems={(detail) => {
             if (detail.output === "run" && detail.final) setResult(itemsToText(detail.items));
           }}
         />
         <PlaygroundControl htmlFor="lesson" name="run">
           <button type="button">Run my program</button>
         </PlaygroundControl>
         <button type="button" onClick={() => setCode(start)}>Start again</button>
         <p>It printed: {result}</p>
       </>
     );
   }
   ```

3. If the directory is not at `/paidia/`, say where it is once, before any Run: `configure({ base: "/…/" })`
   from `@paidia/core/element/define`. The Vite plugin ([building.md](building.md#in-a-vite-site)) and the
   Astro integration say it for you. The frames always come from this directory. An element's own `base` says
   only where its language is.

What the example uses:

- **`value` and `onChange`** keep your state and the editor the same. Set another text, and the editor shows
  it. `defaultValue` gives the code once and leaves it to the reader.
- **`onItems`** tells what a run gives. The last call for an output has `final`, and then the run is over.
  [What the detail holds](playgrounds.md#events-and-the-end-of-a-run) is listed, with an example that reads a
  table.
- **`<PlaygroundControl name="run">`** makes your button the reader's Run, also at its first press, when
  nothing has loaded yet. A plain button that calls the model works too ([below](#the-model)).
- **For the outputs in another place,** leave them where they are with `tabs="none"`, and put
  `<PlaygroundOutput htmlFor="lesson" output="run" controls />` there.

**So that nothing moves while a page loads,** link the sheet of the static view in its head:
`@paidia/core/static.css`, or `element/static.css` of the playgrounds directory. [More on
this](#the-servers-html).

## The wrappers

Each framework has a package beside `@paidia/core`, with the elements as components and typed props and
events:

| Framework | Install | Use |
|---|---|---|
| React 19; Next.js, React Router | `npm i @paidia/core @paidia/react` | `import { Playground, PlaygroundOutput } from "@paidia/react"` |
| Preact 11 | `npm i @paidia/core @paidia/preact` | `import { Playground } from "@paidia/preact"`; signals: `@paidia/preact/signals` (`@preact/signals-core`) |
| Solid 2 | `npm i @paidia/core @paidia/solid` | `import { Playground } from "@paidia/solid"` |
| Vue 3.5; Nuxt | `npm i @paidia/core @paidia/vue` | `import { Playground } from "@paidia/vue"` |
| Svelte 5.7 and later; SvelteKit | `npm i @paidia/core @paidia/svelte` | `import { Playground } from "@paidia/svelte"` (components as source: your build compiles them) |
| Angular 22 and later | `npm i @paidia/core @paidia/angular` (`@angular/forms` to match, for `[formField]`) | `import { Playground } from "@paidia/angular"` (standalone, signals, no zone.js) |
| Astro 5 and later | `npm i @paidia/core @paidia/astro` | `import paidia from "@paidia/astro"`, the integration ([below](#astro-and-the-markdown-plugins)) |

There are four components: `Playground`, `PlaygroundOutput`, `PlaygroundControl` (one button of a
playground's, anywhere on the page) and `PlaygroundTabs`, whose children are its tabs
([playgrounds.md](playgrounds.md#several-playgrounds-in-tabs)):

```tsx
<PlaygroundTabs label="Language" sync="language">
  <Playground language="python" defaultValue={'print("hi")'} />
  <Playground language="ruby" defaultValue={'puts "hi"'} />
</PlaygroundTabs>
```

### Props

What the elements can do ([elements.md](elements.md)) is a prop.

- **Its name** is spelled as the framework spells the attribute. React and Preact take the DOM property
  (`readOnly`, `htmlFor`, `className`, `runTimeoutMs`). Solid, Vue and Svelte take the attribute's name,
  camelCased (`readonly`, `storageKey`, `for`, `class`, `runTimeout`), and Angular's inputs are the same.
- **A fixed set of words** is the prop's type, so a misspelt `editor` is an error where you write it. A
  control's `name` is a built-in's, or your own, which has a dot.
- **A list of words** (`toolbar={["run", "reset"]}`, `disable`, `live`, `variant`) is written into the
  attribute and is in the server's HTML. An object (a list of `markers`, a `storage` of your own) is set by
  the script, so the server's HTML lacks it.
- **What the element reads from a `<template>`** is a prop too, set by the script: `setup`, `prelude`, `tests`
  (`onItems` gets what they came to as `checks`), `stdin`, `hints`, `solution`, `afterCode` (hidden text after
  the code; `after` is the DOM's own method), `files` (`{ name, text }[]`, with `from` and `output` where [another
  playground makes the file](playgrounds.md#a-file-that-another-playground-makes)), `noteList` (a build's notes, and
  your own on lines) and `examples`. The prop wins over the template. The templates `data-after`, `data-file`
  and `data-notes` count only with the attribute `notes`. The props count without it.
- **A change within an object or a list** (`files[0].text = "…"`) reaches the element in Vue, Svelte and Solid, whose
  state tells of it. React, Preact and Angular need a new object, as for any component there.
- **A prop that you take away** (`undefined`, `null`, or left out) has its default back. One that you never
  gave leaves the element's own children alone.
- **HTML's own props and handlers** (`id`, `role`, `onClick`) go to the element, except `style`, which a
  strict policy refuses.
- **A named slot** (`run-icon`) is a prop (`runIcon`, a node), drawn in a `<span slot>`.

### The code

| | Each edit | When the reader leaves the editor |
|---|---|---|
| React | `onChange(value, detail)`, as React's own fields | |
| Preact, Solid | `onInput(value, detail)` | `onChange(value, event)` |
| Vue | `v-model`, `@input(value, detail)` | `@change(value, event)` |
| Svelte | `bind:value`, `oninput(value, detail)` | `onchange(value, event)` |
| Angular | `[(value)]`, `(edited)` | `(change)`, the element's own event |

The bound value is always the code on the page. Every change that your page did not make by `value` is told,
with the text and a detail whose `by` says who made it:

| `by` | What |
|---|---|
| `reader` | typing, Reset, an example from the menu, Format, Rename, "Use the solution" |
| `site` | a script's `reset()` or `insertText()` |
| `foreign` | a text from a link or the page's storage, and an edit of another person |

- **Blank lines** are kept as they are. A text with a line break at its end shows an empty last line in the
  editor, so give it without one.
- **When your page gives a text back late.** In React, Preact, Vue and Solid your page gives each text back
  with its next rendering, perhaps once a slow store has it. A text that comes back within a second of being
  told is not written, so what the reader typed since stays. A page that only listens, and gives no text back,
  waits that second before it can set a text that the reader has just passed through (an undo button of its
  own, pressed while the reader types).
- **In Svelte and Angular** the binding takes each text at once, and whatever your page gives afterwards is
  written, as with the framework's own fields. A store that gives an old text back late takes away what the
  reader typed since.

**If you store the value, store `provenance` beside it** ([sandbox.md](sandbox.md#programs-from-elsewhere)).
`by` does not say whose text it is: Undo reset can bring back a text from a link.

- A handler that alters the text before it gives it back (it tidies it, say) must not make a stranger's
  program your site's own. What your page gives within a second of a change to a foreign document stays
  foreign, also when it gives the same text again later. A text that you alter later, give with
  `playground.loadText(text, { provenance: "foreign" })`.
- A text that is your page's own (its Reset button's) is that again with
  `playground.loadText(text, { provenance: "site" })`.

### The other events

They are `onState`, `onItems`, `onDiagnostics`, `onLink`, `onAsk`, `onBind` and `onRender`, typed from the
elements' API. A handler gets the detail and then the event, so that of `onAsk` can `preventDefault()`. Every
other event of the model (`playground-input`, a site feature's) reaches the element, not a prop: listen on the
element.

### The model

The model is the object behind a playground, for what no prop does ([model.md](model.md)).
`useElementPlayground()` gives it, and the `ref` to put on the element. `usePlaygroundState(model, pick?)`
reads a part of its state:

```tsx
const [playground, ref] = useElementPlayground();
const running = usePlaygroundState(playground, (s) => s.state.running.length > 0);

<Playground ref={ref} language="python" />
```

- The model is `undefined` until the element has made it and once the element has left the page. It is a new
  one when a change (of `language`, say) makes another.
- `usePlaygroundState` reads any model, an element's, `createPlayground()`'s or `createModel()`'s, and types
  the part by that model's snapshot. A bare model's has each feature's keys as optional: present once `use()`
  installed it.
- A component that reads one part renders when the part changes, and `pick` may use the component's own props
  and state.

### The server's HTML

A component renders the element with its attributes, and the code as a `<pre><code>` child, made once from the
first value. So a reader has the code before any script. It writes no `style` attribute and no HTML of its
own, so a strict page policy holds. It loads the elements' definition in the browser, so a page need not
import `@paidia/core/element/define`. `defineElements()`, in every package, does it and resolves once they are
defined.

**What still grows when the playground loads,** with the sheet of the static view:

- one with `noteList`, by a box below the line of each note that a build answered. Your own note on a line
  adds a number to it, and no height unless the line then wraps;
- one with `files`, when its editor arrives on `basic` and `full`, by a line per file above the code.

With `editor="plain"` it keeps its height: a note takes none, and the row of files has its place from the
first paint if the server's HTML holds each file, as a `<template data-file="lib.py">` child of a playground
with the attribute `notes`. The `files` prop is set by the script, so its row comes with it. Vue takes a
`<template>` child apart while hydrating, so there files come only as the prop.

**In a React Server Component,** pass `<StaticCode language code tokens? />` from `@paidia/react/server` as
the children of `<Playground>`. The code then reaches the page as spans, none of it as JavaScript. Rendered
where it hydrates, it is in the bundle too. The marks for hidden direction characters
([sandbox.md](sandbox.md)) come with the playground: the server's HTML has none.

## The same in the others

Each package exports the same names for the same things: the components, `defineElements`, the elements'
types, `itemView`, `controlView`, `SiteItemViewHandle` (what `itemView` returns, the core's type) and
`Selectable` (what a model hook takes: any model).

### Vue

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

`@state`, `@items`, `@diagnostics`, `@link`, `@ask`, `@bind` and `@render` are the other events. The default
slot is the static view, and a named slot is `#run-icon`. `useElementPlayground(ref)` takes the template ref
of a `<Playground>` (or of the bare element) and is a ref of the model. `usePlaygroundState(model, pick?)` is
a computed ref of the part. A component exposes its `element`.

### Svelte

```svelte
<script lang="ts">
  import { Playground } from "@paidia/svelte";
  let code = $state('print("hi")');
</script>
<Playground language="python" bind:value={code} onitems={(d) => log(d)} />
```

The handlers are the props `onstate`, `onitems`, `ondiagnostics`, `onlink`, `onask`, `onbind` and `onrender`,
and a slot is a snippet prop (`runIcon`). `bind:element` is the custom element.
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

The Svelte components ship as source, as Svelte libraries do, with their types in the package. Server
rendering (Nuxt for Vue, SvelteKit) prints the element and its static view, and the client hydrates it with no
warning.

### Solid

`createElementPlayground()` returns `[model, ref]`, and `createPlaygroundState(model, pick?)` is an accessor
over a part:

```tsx
const [code, setCode] = createSignal('print("hi")');
const [playground, ref] = createElementPlayground();
const running = createPlaygroundState(playground, (s) => s.state.running.length > 0);

<Playground ref={ref} language="python" value={code()} onInput={setCode} />
<p>{running() ? "It runs" : "It waits"}</p>
```

The wrapper is written without JSX, so it needs no Solid compiler plugin. The page's own JSX does. Solid's
server rendering leaves its hydration script to the page: a strict policy admits it by hash.

### Angular

There is a standalone component per element (`Playground`, `PlaygroundOutput`, …), with signal inputs and
outputs. Its selector is the element's own name:

```ts
import { Component, signal } from "@angular/core";
import { Playground } from "@paidia/angular";

@Component({
  selector: "app-lesson",
  imports: [Playground],
  template: `<paidia-playground language="python" [(value)]="code" (items)="log($event)" />`,
})
export class Lesson {
  readonly code = signal('print("hi")');
  log(detail: unknown) {
    console.log(detail);
  }
}
```

- **The code:** `[(value)]` binds it. `[formField]` binds a field of a signal form
  (`FormValueControl<string>`; there is no `ControlValueAccessor`). `(edited)` carries the detail of an edit,
  and `(touch)` marks the field touched.
- **`(ask)`** emits the `CustomEvent` itself (`event.detail`, `event.preventDefault()`): the page draws its
  own line and answers through `input-live`.
- **Children:** the static view and a slot (`slot="run-icon"`) are the element's children, and `<paidia-tabs>`
  has `<paidia-playground>`s inside.
- **The model:** `elementPlayground(source)`, and `playgroundSignal(source, pick?)`, a `Signal` of the
  snapshot or a part, in an injection context.
- **The build:** it needs no zone.js, and works with Angular's prerendering and server rendering. The package
  is compiled in Angular's partial format, so your build links it.

### Preact

As in React, with `onInput` for each edit. `@paidia/preact/signals` has signals over the model
(`@preact/signals-core`).

## Astro and the Markdown plugins

Install `@paidia/astro`, `@paidia/core` and, for `.mdx` pages, `@astrojs/mdx`, and add the integration.
[course.md](course.md) goes through a whole site step by step, up to a host such as GitHub Pages. It is the best
start for any new Astro site. This is a whole configuration, with a [policy](hosts.md#the-pages-policy):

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

`dir` is the playgrounds directory, built before the site by
`npx paidia site playgrounds node_modules/@paidia/lang-python` ([building.md](building.md)). `base` is where your site
serves it. Leave out `mdx()` if you have no `.mdx` pages. Then a page, `src/pages/index.md` or
`src/pages/index.mdx`:

````md
# Doubling

```python playground
print(21 * 2)
```
````

`astro build` copies the directory into your site, writes its headers and checks the result. Sätteri (Astro
7's default) and the unified processor both work.

**Options that you may want:**

| Option | Does |
|---|---|
| `precompute: "all"`, or the word `precompute` in a fence | computes outputs when the site builds. Readers see them before any language downloads, and the playground does not grow when it loads ([Outputs computed in the build](#outputs-computed-in-the-build)) |
| `tabGroups: true`, or `{ label: "Language", sync: "language" }` | makes neighbouring fences with the word `tab` one group under a row of tabs ([fences.md](fences.md#tabs)) |
| `notes: true`, short for `allow: ["notes"]` | reads the word `notes`, and has the language answer hovers and completions when the site builds ([fences.md](fences.md#notes)) |
| `runs: false` | does not run every playground when the site builds. Otherwise one that ends with an error fails the build, with its page and its line. `fails`, `untested` and `expected` say what you mean ([fences.md](fences.md#words-for-the-build)) |
| `execute: false` | runs no playground's code in the build, whatever a fence says |
| `script: false` | leaves out the script tag, for a page whose own bundle imports `@paidia/core/element/define`. A wrapper beside the tag works, since it uses the tag's elements ([sites.md](sites.md#which-files-a-page-loads)) |
| `host` | names who serves the site, for its header file ([below](#the-host)) |
| `allow`, `defaults`, `mistakes`, `otherWords`, … | as the Markdown plugins take them ([fences.md](fences.md#allow-and-defaults)) |

**The build runs your pages' code** on your machine, not in a reader's sandbox. The outputs, the notes, the
runs and the word `states` all do. Build only pages whose authors you would let run a program there. For
others, set `execute: false` ([building.md](building.md#the-build-runs-your-pages-code)).

**Only a build does some of this.** `astro dev` shows every playground and runs it, but computes nothing in
advance: outputs, answers to notes, proof states and the run of every playground come with `astro build`, and
so does the check. `astro preview` shows the built site. Both send the playgrounds' files with the headers
that your host will send (a preview with Vite 6.1 or later). The site's own pages get none of your host's
headers in either.

**In an island.** In a Solid island (Solid 2: `solid-js`, `@solidjs/web` and `@astrojs/solid-js` 8), use
`<Playground>` of `@paidia/solid`: `<Playground client:visible language="my-language" value="…" />`, with the
code as `value` or a `<pre><code>` child. Its `base` prop sets where the languages are (default `/paidia/`).
The element follows its props: another `value` is another text, and another `language` a new playground.

**With another Markdown pipeline** there is a plugin for each: `@paidia/core/remark`, `/rehype` and
`/markdown-it` ([fences.md](fences.md#the-plugins)). `/vite` serves and copies the built directory. A site
with none of them runs `paidia pages <site> <playgrounds>` after its generator
([building.md](building.md#a-built-sites-pages)).

### Outputs computed in the build

The page gets a static copy of each output, as `@paidia/core/static` writes it. The playgrounds of one
`session` run in one environment, in the page's order
([playgrounds.md](playgrounds.md#a-notebook-with-its-results-in-the-page)).

An image of pixels among the outputs is written once to `paidia-images/` at the site's root, named by its
hash, and the copy links to it relative to the page. A policy with an `img-src` needs `'self'` in it for the
copy, beside the `blob:` of the playground's own images.

### The policy

With Astro's `security.csp` on, the integration adds the sources that playgrounds need: `frame-src 'self'`,
and to a list of your own `connect-src 'self'`, `img-src blob:` and `script-src 'self'`. The build's log says
which. A site whose policy is written elsewhere adds them itself ([hosts.md](hosts.md#the-pages-policy)). An
inline script that Astro does not hash, such as the hydration script of `@astrojs/solid-js`, goes into the
integration's `inlineScripts`, as its text or its `sha256-` hash, and its hash joins the policy.

### The host

`host` names the one that serves the site (default `cloudflare`). The integration writes its header rules for
the site's URL base and checks the built site (`verify`, an error by default; a page with no policy at all is
a warning). `host: "none"` is for a host that sends no headers, such as GitHub Pages. It writes no header
file, moves each page's `<meta>` policy to the start of the head, and verifies that and the frames' own
([hosts.md](hosts.md#hosts-without-headers-github-pages)). For `vercel` and `firebase` it writes none either: it checks that
your `vercel.json` or `firebase.json` (`hostFile`) holds the rules, and names the command that joins them
([hosts.md](hosts.md#vercel-and-firebase-hosting)).

The check reads a page's policy where the page's HTML shows a playground. A page whose playgrounds are all in
islands with `client:only` shows none. Name it, by its file's path in the output, and it is checked too:
`page: ["index.html", "play/index.html"]`. A build that finds no page to check warns.

### The Astro component

`<Playground>` of `@paidia/astro/Playground.astro` takes what a fence says with the part fences before it, and
writes the same HTML:

```astro
---
import Playground from "@paidia/astro/Playground.astro";
---

<Playground
  language="python"
  code={"def double(x):\n    return 0"}
  tests={"def test_double():\n    assert double(2) == 4"}
  hints={["Twice a number is a sum."]}
  solution={"def double(x):\n    return x + x"}
  id="double"
  storage="local"
/>
```

**Write each prop out, and do not spread a stranger's data into them** (`<Playground {...entry.data} />`). The props are
your site's own code, so nothing holds one back, and that data could choose what no fence may:

- `remote`: the code goes to a server of yours, once the reader agrees;
- `storage-key`: which of the reader's saved texts opens here, and which one an edit replaces;
- `variant`: which build of the language runs;
- `args`: what the program is told.

The same goes for `start`, `session` and `share`. If a prop has to hold such data, check it yourself first. `title`, `label` and
`argv` are not shortened or cleaned here, as a fence's are.

| Props | What |
|---|---|
| `language`, `code` | required; `code` is a text |
| `setup`, `prelude`, `tests`, `stdin`, `solution`, `expected`, `afterCode` | the text of the part fence of that name; `afterCode` is the fence `after`, and needs `shown` |
| `hints` | a list of texts, a hint each |
| `shown` | a list of `"prelude"` and `"after"`, the parts that stand beside the code |
| `markers` | the marks as a fence writes them: `{2} "name"` |
| `id`, `title`, `label`, `argv`, `depends-on`, `tabs`, `editor`, `inputs`, `toolbar`, `keymap`, `live`, `start`, `disable`, `session` | the options of a fence ([fences.md](fences.md#what-reaches-the-element)). The integration's options hold none back, since the page is your own, and each takes what the element's attribute takes ([elements.md](elements.md#attributes)), whatever a fence may write: `tabs="run.figures"`. `inputs` alone shows every field, and `inputs={false}` none |
| `readonly`, `autorun`, `wrap`, `diff`, `bands`, `precompute`, `notes`, `fails`, `untested`, `states` | true or false, as the word in a fence |
| `share`, `storage` | a button for a link to the reader's code, and where edits are kept ([playgrounds.md](playgrounds.md)): no fence sets these, nor the ones in the next three rows |
| `args` | the settings of the outputs' runs, by the output's id: `args={{ run: { seed: 7 } }}` ([playgrounds.md](playgrounds.md#parameters-that-stand-in-no-code)). The build checks them against what the language declares |
| `files` | the files beside the code, a list of `{ name, text }`, or of `{ name, from, output }` for one that another playground makes ([playgrounds.md](playgrounds.md#files-beside-the-code)) |
| `variant`, `remote`, `scope`, `name`, `storage-key`, `chrome`, `unstyled`, `load`, `preload`, `run-timeout`, `follow-delay` | the element's other attributes ([elements.md](elements.md#attributes)), all but `base`, which the integration gives. `unstyled` is true or false, `run-timeout={5000}` and `follow-delay` are numbers of milliseconds, the others texts |
| `outputs` | snapshots computed in advance |

Any other prop, and a value it does not take, is an error in the build.

For [tabs](playgrounds.md#several-playgrounds-in-tabs), write `<paidia-tabs>` around several `<Playground>`s.

The integration's `defaults` hold for this component too, where a prop does not say (`wrap={false}` and
`inputs="false"` say so), and so does its `precompute: "all"` (`precompute={false}`).

## The npm packages

A site installs `@paidia/core` and, with a framework, that framework's package. There are twelve in all:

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

A framework package has its framework and `@paidia/core` as peers, so a page holds one copy of the core.
`@paidia/core` has no framework among its peers. It depends on `@paidia/protocol` and `@paidia/worker`, which
are the names to import for what they hold. Every package but `@paidia/remote` is MIT OR Apache-2.0.

**The command.** `@paidia/core` installs `paidia`. In a project that installed the package, `npx paidia …`
runs it (or a script of `package.json`, as `paidia …`). With no such project, `npx @paidia/core …` does. A
bare `npx paidia` elsewhere asks the registry for a package named `paidia`, which is not this project's. With
Nix the command needs no npm project: `nix run github:paidia-dev/paidia -- <command>`, or `packages.paidia` of
the flake in a development shell.

**The documents.** The packages carry those of their version: `@paidia/core` the pages for a site's author in
`docs/` and their index, `llms.txt`, and `@paidia/worker` the procedure for a coding agent that makes a
language playable, `skills/new-language/SKILL.md`. Their links to anything else name the tag of the release,
`v<version>` or `protocol-v<version>`.

### What `@paidia/core` exports

| Export | What |
|---|---|
| `.` | the model, with no framework ([model.md](model.md)) |
| `./element`, `./element/define` | the elements' classes and types (`PaidiaPlaygroundElement`, …), and the module that defines them |
| `./static.css`, `./themes/<name>.css` | the sheet of the static view, and the theme presets |
| `./remark`, `./rehype`, `./markdown-it`, `./vite` | the Markdown and Vite plugins ([fences.md](fences.md#the-plugins)) |
| `./static` | `renderStatic`, `itemsToHtml`: a playground as HTML, with no DOM |
| `./controls` | the toolbar's logic, for buttons of your own |
| `./items` | functions on results, and the `schema` builders for `defineItemView` |
| `./highlight` | the highlighter |
| `./shared` | `bindShared()`: the code and the outputs in a document that several people edit ([shared.md](shared.md)) |
| `./i18n`, `./locales/<language>` | `registerLocale`, `registerMessages`, `createTranslator`, `resolveLanguage`, `watchLanguage`, and a message catalogue to register |
| `./loader`, `./embed` | `defineFrom()`: the elements from a CDN's `cdn/mapped/`, each file checked by hash, through the page's import map; and the one script for a page with no build ([cdn.md](cdn.md)) |
| `./embed-frame` | `embedFrame()`: a playground in a frame of the playgrounds' host ([framed-embed.md](framed-embed.md)) |
| `./data` | pure data, no DOM: the fence notation, output snapshots, items as Markdown and HTML, the message catalogue and its checks |
| `./headers`, `./serve` | the headers as data, and a built directory with its headers, for a server of yours ([hosts.md](hosts.md#a-server-of-your-own)) |
| `./build`, `./exercises` | `packageLanguage`, `assembleSite`, `verifySite`, `buildPages` (the playgrounds of a built site's pages finished), and [five for an integration of your own](#an-integration-of-your-own); and the check of exercises |
| `./testing` | a server and a handle for browser tests ([guide.md](guide.md#browser-tests-of-your-package)) |
| `./testing/node` | under Node only: an engine with a launcher that you inject, and a stand-in for the reader's action in tests |
| `./conformance` | under Node only: the conformance kit and `startPackage`, a language's own checks on its workers |
| `./html-custom-data.json`, `./web-types.json`, `./custom-elements.json` | data for code editors |

Each function, class and constant that an export gives is in one of these documents, with what it is for:
search them for its name.

**Under Node** every export can be imported, also `./element` and `./element/define`. So a module that a
server renders with may import `defineItemView` or `configure` from there: where there is no DOM the elements'
classes are only names, and nothing is defined. Three exports are sources for a framework's own compiler, and
Node alone imports none of them: `@paidia/svelte`, `@paidia/angular` and `@paidia/astro/Playground.astro`.

**The framework is in the package twice,** and a page uses one of the two:

- `dist/`, for a bundler: one file for each source, not minified. The exports point into it, and a deep path
  into it is no promise. It imports CodeMirror and the other packages by name, so the site's bundle holds one
  copy of each, and one of Paidia: `configure()` from `@paidia/core` is the elements' own, and the wrappers
  import the elements from it. The playgrounds directory is `/paidia/` unless the Vite plugin, the Astro
  integration or `configure({ base })` says another.
- `cdn/`, for a page that loads the files as they are, by their address: `cdn/element/` with `cdn/chunks/`
  beside it from its own copy, `cdn/mapped/` from a CDN
  (`https://cdn.jsdelivr.net/npm/@paidia/core@VERSION/cdn/mapped/`) with the page's import map
  ([cdn.md](cdn.md)). No export names them.

**From the flake:** `packages.npm-core` is `@paidia/core`, `packages.npm-<name>` each other package
(`npm-react`, …, `npm-astro`, `npm-protocol`, `npm-worker`, `npm-data`, `npm-remote`), and
`packages.npm-tarballs` holds all twelve as `npm pack` tarballs. `lib.npmOverrides` installs the same files,
but without the documents. `packages.cdn` is the core's `cdn/` alone, to self-host, with the licence texts of
what it holds.

### Subpaths outside the semver guarantee

Every export of the npm packages follows semver, except these. Any release may change them, a patch too; the
API baseline records each as a subpath, with none of its names. Each is a tool for a package's own tests, or a
name the framework's own packages import. A package of the framework that imports one depends on that
sibling's exact version (`@paidia/core` and `@paidia/worker` on `@paidia/protocol`, `@paidia/astro` on
`@paidia/core`), as Angular's and Vue's packages pin theirs.

| Subpath | What | Use it for |
|---|---|---|
| `@paidia/core/testing/node` | an engine with an injected launcher, and the reader's token | a test that drives the kernel's engine itself, under Node.js |
| `@paidia/core/fences` | the one transform from a fenced code block to an element | nothing: `@paidia/astro` is built on it; a site uses `/remark`, `/rehype`, `/markdown-it` or `/vite` |
| `@paidia/protocol/internal` | every module of the protocol layer whole | nothing: the framework's own packages import it; a language package imports `@paidia/protocol` |
| `@paidia/remote/testing` | a remote on a loopback port with the unsafe sandbox | a package's own tests, never a public listener |

Each function, class and constant within the guarantee is in a document, and each type that a signature names
can be imported. A name for the framework's own code alone is behind one of these subpaths, or not exported.

Within the guarantee, a minor release may add a member to a union or a record (an item kind, a trigger, a
status, a feature) and change the kernel's policy (`METHOD`'s `limits` and `admits`): code that reads one
keeps a default branch, and reads a limit at run time. The wire's own limits are fixed for its version 1,
raised or lowered ([protocol.md](protocol.md#7-versioning)).

A language package's own checks use `@paidia/core/conformance`, which the guarantee covers
([guide.md](guide.md#a-languages-own-checks)); a test that drives the kernel's engine itself uses
`@paidia/core/testing/node`.

### An integration of your own

For a site generator that has no plugin here, `@paidia/core/build` has what the Astro integration and the Vite
plugin do around a build. In the order of a build:

| Function | Does |
|---|---|
| `checkSandboxRecord(dir, sandbox)` | throws where `dir` is no directory, or was built for another `sandbox` than the site's (left out: the default). Call it first |
| `joinUrlPath(siteBase, base)` | the address of the directory on the site, `/docs/` and `/paidia/` as `/docs/paidia/`: one slash at each end |
| `inlineScriptHashes(scripts)` | the `sha256-…` of each inline script, given as its text or its hash, for the page's `script-src` |
| `copyInto(dir, site, base, headers, { host })` | after the build: copies the directory into the site's output under `base`, and with `headers` true writes its header rules for the host (none for `vercel` and `firebase`, whose file is the site's own) |
| `formatFindings(findings)` | what `verifySite()` found, as the text that `paidia verify` prints |

## Installing from the Nix store

This is for a site that takes a commit of the framework which no release has. With the released packages the way is
shorter: [building.md](building.md#with-components-from-npm).

The site's flake has the framework as an input, here `paidia`, and the npm packages come from there (here for a
page with React):

1. Link the packages into the site: `@paidia/core`, the framework's package that the site uses, and the two
   that the core depends on. Without those two npm looks for them on its registry, not in this commit.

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

   The links are build inputs, not source: put `.paidia-*` into `.gitignore` and the ignore lists of the
   site's linters and formatters (Biome: `"!!.paidia*"` in `files.includes`; `tsconfig.json`:
   `"exclude": [".paidia*"]`).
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

   `npmRoot` holds the site's `package.json` and `package-lock.json`. A site that calls nixpkgs'
   `importNpmLock` itself passes it what `lib.npmOverrides` gives, which skips a package the lock lacks:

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
