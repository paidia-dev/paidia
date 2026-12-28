# Putting playgrounds on a site

For somebody who has a site and wants code on it that readers can run. The first section ends with a
playground on a page of yours. The sections after it are for looking things up: the elements, the settings of
a whole site, security, what is stored, and licences. [All pages for a site's author](#all-pages) are listed
at the end.

## Install

A page needs two things: a script, and a **playgrounds directory** that your site serves. The directory holds
the languages, the frames that programs run in, and the script itself.

Choose the way that fits your site. The first one is described here, the others on pages of their own.

| Your site | Go to |
|---|---|
| has a web server, and Node.js on the machine that builds it | [the steps below](#with-npm-and-a-web-server) |
| is a course or documentation in Markdown, still to be made, or any new site with Astro | [course.md](course.md) |
| is made by Docusaurus, MkDocs, Hugo, mdBook, Sphinx or another generator | [generators.md](generators.md) |
| is built with Astro, Vite, React, Vue, Svelte, Solid, Angular or a bundler | [frameworks.md](frameworks.md) |
| comes from Rails, Django, Phoenix or another server framework | [server-frameworks.md](server-frameworks.md) |
| is built with Nix | [the template](https://github.com/paidia-dev/languages/blob/main/docs/nix.md#from-the-template) for a new site, [building.md](building.md#with-nix) for a flake that you have |
| has no build, and may load files from a CDN | [cdn.md](cdn.md) |
| allows no script, or only a frame | [framed-embed.md](framed-embed.md) |

### With npm and a web server

1. In your site's project, install the framework and a language. Then write the playgrounds directory.
   `public/` stands for the directory that your web server serves at `/`:

   ```sh
   npm install @paidia/core @paidia/lang-python
   npx paidia site public/paidia --base /paidia/ node_modules/@paidia/lang-python
   ```

   A ready-made language that runs in a browser is a package `@paidia/lang-<id>` ([the
   list](https://github.com/paidia-dev/languages#languages)). To use several, name them all in the one
   command.

2. Put a playground on a page, `public/index.html`:

   ```html
   <!doctype html>
   <html lang="en">
     <head>
       <meta charset="utf-8">
       <title>Squares</title>
       <link rel="stylesheet" href="/paidia/element/static.css">
       <script type="module" src="/paidia/element/define.js"></script>
     </head>
     <body>
       <paidia-playground language="python">
         <pre><code>squares = [n * n for n in range(6)]
   print(squares)</code></pre>
       </paidia-playground>
     </body>
   </html>
   ```

3. Open the page through a web server, not as a file. To try it, any server will do:

   ```sh
   python3 -m http.server -d public
   ```

   Press Run at `http://localhost:8000/`. The first press downloads Python, and the output appears below the
   code. If it does not, [troubleshooting.md](troubleshooting.md) says what to look at.

4. Before the site is public, give your server the headers from `public/paidia/headers/`. They are a second
   wall around the programs. [hosts.md](hosts.md) says how for each host, and what is lost on one that sends
   none, such as GitHub Pages. If your pages have a `Content-Security-Policy`, it needs [one line
   more](hosts.md#the-pages-policy).

<!-- unpublished -->
The npm packages of the framework and of the languages come out with 1.0.0. Until then you
need [Nix](https://nixos.org/download/) in place of Node.js, and no flake of your own. These two commands take
the place of the two in step 1:

```sh
nix build github:paidia-dev/languages#python
nix run github:paidia-dev/paidia -- site public/paidia --base /paidia/ result
```

The first gets the language and links it as `result`, the second writes the directory. Without [the project's
binary cache](https://github.com/paidia-dev/languages/blob/main/docs/nix.md#the-binary-cache) Nix builds the language itself, which
takes much longer. A site that is itself built with Nix sets the directory up in [its flake](building.md#with-nix).
<!-- /unpublished -->

The `<pre><code>` and the stylesheet show the code before any script has run, and to a reader without scripts.
You can leave both out:

```html
<script type="module" src="/paidia/element/define.js"></script>
<paidia-playground language="python">print("Hello")</paidia-playground>
```

Then the code stands on the page as running text, all its lines in one, until the script has run. A reader
without scripts sees only that, and the page moves when the playground takes its place.

### Change what the reader gets

Each of these is an attribute or a child of `<paidia-playground>`:

| You want | Write | More |
|---|---|---|
| only the code, a Run button and the output | `editor="none" toolbar="run"` | [Only a Run button](playgrounds.md#only-a-run-button) |
| fixed code around the part that the reader changes | `<template data-prelude>` with `shown="prelude"` | [Fixed code around the reader's](playgrounds.md#fixed-code-around-the-readers) |
| an exercise that checks itself | `<template data-tests>` | [Exercises](playgrounds.md#exercises) |
| to keep what the reader typed | an `id`, and `storage="local"` | [Keep the reader's code](playgrounds.md#keep-the-readers-code) |
| the output at another place on the page | `<paidia-output for="…">` | [Outputs apart](playgrounds.md#outputs-apart-marks-and-comparisons) |
| the same example in several languages | `<paidia-tabs>` | [Several playgrounds in tabs](playgrounds.md#several-playgrounds-in-tabs) |

[playgrounds.md](playgrounds.md) has everything that a playground can do, and [styling.md](styling.md) has its
look.

### Which files a page loads

The npm package `@paidia/core` holds the elements in more than one form, and a page uses one of them:

| Your site | Uses | How |
|---|---|---|
| serves its own playgrounds directory | the directory's `element/` | a script tag for `/paidia/element/define.js`, as above |
| builds its scripts with a bundler (Vite, webpack, esbuild, a framework's own build) | `dist/` of the npm package | `import "@paidia/core/element/define"`, or [a framework's package](frameworks.md) |
| loads files as they are, from its own origin | `cdn/` of the npm package | serve `cdn/element/` and `cdn/chunks/` side by side, with a script tag for `cdn/element/define.js` |
| loads files as they are, from a CDN | `cdn/mapped/` of the npm package, with the page's import map | `embed.js` or `defineFrom()` ([cdn.md](cdn.md)) |

- **A site with a bundler needs its playgrounds directory too,** on its own origin, for the languages and the
  frames. The elements look for it at `/paidia/`, or where the Vite plugin, the Astro integration or
  `configure({ base })` says.
- **Never load `dist/` from a CDN.** Nothing checks its files there, and a browser cannot find the packages
  that it imports by name. The loader for a CDN refuses `cdn/element/` too, which is for the page's own
  origin.
- **Load the elements once.** A second copy on a page does not start: its `configure()` and its playgrounds
  fail with the error `two-copies`. One exception is a framework's package, such as `@paidia/react`, beside
  the script tag. It uses the elements that the page has, and the console says so once. Such a page calls
  `configure()` from the script's address: `import { configure } from "/paidia/element/define.js"`.
- **In tests,** loading the modules anew in the same DOM environment (`vi.resetModules()`, say) is a second
  copy too, and the second `configure()` fails. Give each start an environment of its own.

## Words on these pages

| Word | Means |
|---|---|
| language package | a language made ready for Paidia: a directory with its compiler or interpreter, its colours and a description, the manifest |
| playgrounds directory | what `paidia site` writes: language packages, frames and the elements' scripts. Your site serves it |
| engine | a language that runs in the reader's browser. The playgrounds of one language share one |
| output | what a language can show for a program: what it printed, a syntax tree, a type. Each has a tab |
| static view | the code as the page's HTML has it, before a script makes a playground of it |
| foreign code | a program that is neither yours nor typed by the reader, such as one from a shared link |

## The elements

The script defines four elements. [elements.md](elements.md) lists every attribute, property, method and
event. The script also exports `configure()`, `addStyleSheet()` and `setDefaultStyles()`, for a page without a
bundler ([styling.md](styling.md#adding-a-stylesheet)).

**`<paidia-playground>`** is the code, its editor, its toolbar and its outputs. The code can be a
`<pre><code>`, plain text or a `<template data-code>`:

```html
<paidia-playground id="hello" language="python" share storage="local">
  <pre><code>print("Hello")</code></pre>
</paidia-playground>
```

**`<paidia-output>`** shows an output of a playground where you place it. `for` names the playground, and
`output` the output. Which names there are, the language package says ([how to see
them](playgrounds.md#outputs-apart-marks-and-comparisons)):

```html
<paidia-playground id="p1" language="python" tabs="none">…</paidia-playground>
<paidia-output for="p1" output="run" controls></paidia-output>
```

**`<paidia-control>`** is a button for a playground, anywhere on the page ([Buttons of your
own](playgrounds.md#buttons-of-your-own)):

```html
<paidia-control for="p1" name="run"></paidia-control>
```

**`<paidia-tabs>`** shows one of the playgrounds inside it at a time ([Several playgrounds in
tabs](playgrounds.md#several-playgrounds-in-tabs)):

```html
<paidia-tabs label="Language" sync="language">
  <paidia-playground language="python"><pre><code>print("hi")</code></pre></paidia-playground>
  <paidia-playground language="ruby"><pre><code>puts "hi"</code></pre></paidia-playground>
</paidia-tabs>
```

**When they load.** An element fetches its own code when it comes within one screen of the visible part of the
page. `load="idle"`, `"click"` or `"eager"` say otherwise. One that is not drawn, such as in a closed
`<details>`, waits until it is. You can call its methods before that.

**What they do to your page.** A playground leaves your markup as it is, but for [a few nodes and
attributes](elements.md#for-a-page-that-produces-html). It survives a framework that moves it, and it follows
a change of the page's own text.

### Names and types of your own

`@paidia/core/element` exports the classes without defining them, for tag names of your own:

```ts
import { PaidiaControl, PaidiaOutput, PaidiaPlayground, PaidiaTabs } from "@paidia/core/element";

customElements.define("my-playground", class extends PaidiaPlayground {});
customElements.define("my-control", class extends PaidiaControl {});
customElements.define("my-output", class extends PaidiaOutput {});
customElements.define("my-tabs", class extends PaidiaTabs {});
```

A playground under its own name keeps every attribute, property, method and event, and an output or a control
finds it by `for` or `playground`. Three things still name `paidia-playground`:

- a control without `for` finds only a `<paidia-playground>` around it;
- `upgrade()` makes `<paidia-playground>` elements;
- the static view's sheet (`static.css`) styles `paidia-playground` before the script has run.

**In TypeScript,** `@paidia/core/element` exports four types for each element.
`querySelector("paidia-playground")` and `addEventListener` use the first two by themselves. The other two
type a tag in the templates of a framework that has no package here. `new PaidiaPlayground()` is a
`PaidiaPlaygroundElement`, so a subclass keeps the typed members.

| Element | Its interface | Its events | Attributes | Properties |
|---|---|---|---|---|
| `<paidia-playground>` | `PaidiaPlaygroundElement` | `PaidiaPlaygroundEventMap` | `PaidiaPlaygroundAttributes` | `PaidiaPlaygroundProperties` |
| `<paidia-output>` | `PaidiaOutputElement` | `PaidiaOutputEventMap` | `PaidiaOutputAttributes` | `PaidiaOutputProperties` |
| `<paidia-control>` | `PaidiaControlElement` | `PaidiaControlEventMap` | `PaidiaControlAttributes` | `PaidiaControlProperties` |
| `<paidia-tabs>` | `PaidiaTabsElement` | `PaidiaTabsEventMap` | `PaidiaTabsAttributes` | `PaidiaTabsProperties` |

**In your code editor,** the tags and attributes complete with `@paidia/core/html-custom-data.json` (VS Code:
`"html.customData"`), `@paidia/core/web-types.json` (JetBrains) or `@paidia/core/custom-elements.json`.

## Defaults for every playground

What you would write on each playground, you can say once for the whole page:

```js
import { configure } from "/paidia/element/define.js";
configure({ defaults: { editor: "basic", toolbar: "run copy", wrap: true, runTimeoutMs: 20_000 } });
```

Say it at once, in the script that loads the elements. A playground reads a default when it reads the
attribute, so one that has loaded already takes a later default at its next change, or never.

- **The names** are those of the element's properties ([elements.md](elements.md)): `editor`, `tabs`,
  `toolbar`, `inputs`, `readOnly`, `autorun`, `wrap`, `keymap`, `live`, `start`, `disable`, `preload`,
  `chrome`, `runTimeoutMs`, `followDelayMs`, `load`, `share` and `storage`. The value is `true` or `false`, a
  number, or the attribute's text. An unknown name, or a value that does not fit, is a `TypeError` that lists
  what there is.
- **What each turns off or on** is in [a table](playgrounds.md#what-can-be-turned-off).
- **A playground's own attribute wins** over the default, and the default over the built-in value.
  `wrap="false"` turns a flag off for one playground, and so does `element.wrap = false`. `inputs="false"`
  turns off the input fields. A block that `upgrade()` turns into a playground says it with
  `data-pg-wrap="false"`.
- **Other names have no default,** because they belong to one playground: its `id`, `name`, `label`, `argv`,
  `session`, `storage-key`, what it depends on, its marks and its parts. `base`, `remotes`, `variants` and
  `sandbox` are settings of `configure()` themselves.

**`share` and `storage` need a name.** They hold only for a playground with an `id` of its own, and `storage`
also for one with a `storage-key`. A playground without an `id` is passed over, and so is each of several with
the same one. The console says so once.

**On a page where strangers write content,** give a playground that a script adds a `storage-key`, which
content cannot set. The reason is that edits are kept by the page's address and the `id`:

- Two playgrounds that are in a page together never share a place by the default. One that a script adds under
  an `id` in use is passed over, and the one that has the `id` goes on as it is.
- A playground that comes later under an `id` that is free again reads the edits kept there. It does so by a
  `storage` of its own on this visit, or by the default on the next.

**A default is a wish, not a lock.** A fence or a block of the page's content may say `false` to `readOnly`,
`autorun`, `wrap` and `inputs` for itself. A default also gives a program from elsewhere nothing: one from a
link still waits for the reader's press ([sandbox.md](sandbox.md#programs-from-elsewhere)).

**With `autorun` for all, a playground keeps its Stop button.** Where its `toolbar` attribute leaves Stop out,
Stop shows all the same, since the attribute may come from the page's content. To show none, write `autorun`
on that playground itself. A `toolbar` among your defaults is taken as you wrote it.

**A page that a build writes needs its defaults in the build.** The static view is drawn before any script, so
it does not know what `configure()` says, and the playground may change its size or colours when it loads.
This concerns `editor`, `chrome`, `tabs`, `inputs`, `wrap`, `disable` (the colours, the line numbers) and a
`toolbar` that names `hint` or `solution`. The Markdown plugins and the Astro integration have an option
`defaults` with the same names, except `share` and `storage`, and write them as attributes
([fences.md](fences.md#allow-and-defaults)). A fence's `wrap=false` turns off the build's default, not one
that only `configure()` says.

## Ready before the reader gets there

A playground downloads its language when the reader presses Run. On a page that teaches first and lets the
reader try afterwards, that download can happen while they read:

```html
<h1>Lists in Python</h1>
<p>Two screens of explanation …</p>
<paidia-playground language="python" preload><pre><code>print([1, 2] + [3])</code></pre></paidia-playground>
```

| `preload` | Behind the page | The press of Run then |
|---|---|---|
| absent, or `none` | nothing | downloads, starts, runs |
| `files`, or alone | downloads the language | starts, runs |
| `engine` | downloads it, starts it, leaves it waiting | runs |

**What it costs.** Every visitor pays, also one who never presses Run:

| Language | Download | Memory of an engine that waits | Press to output: none / `files` / `engine` |
|---|---|---|---|
| Lua | 0.1 MB | below 20 MB | 0.2 / 0.1 / below 0.1 s |
| Python | 5 MB | 90 to 205 MB | 2 / 1 / below 0.1 s |
| Haskell | 36 MB | 0.8 to 2.5 GB | 8 to 13 / 2 to 10 / 0.3 s |

Measured on a laptop in three browsers at 50 Mbit/s. A slow processor doubles the wait, and on a slower
connection the download is more of it. Run's label says each language's download. A playground far below the
page's text also loads its own code early, about 150 kB. Its editor comes when the reader is near.

**Which to choose:**

- **`files`** where most readers will run something, and the language is small (Lua) or the page is about it.
- **`engine`** for a page that is a playground with some text, where waiting would lose the reader. Do not use
  it for a language that holds hundreds of megabytes (Haskell): on a phone the browser may close the page. It
  lets the package's code run before the reader acts ([sandbox.md](sandbox.md#an-engine-started-ahead)).
- **Neither** where a playground is a side remark, on a front page, in a list of posts, or for a language of
  tens of megabytes that few will run.
- **To show a result at once, without the language,** compute it when the site builds
  ([building.md](building.md#a-built-sites-pages)), or mark the playground `autorun`.

**For every playground of the page:** `configure({ defaults: { preload: "files" } })`. `preload="none"` takes
one out. Do not do this on a page with other people's Markdown. A code block in a stranger's text counts as a
playground of the page, and its language would be downloaded or started for every visitor. Set `preload` on
your own playgrounds there.

**From a script:** `playground.preload("files")` does it at once, for example when the reader opens an
exercise.

Details:

- The setting begins once the page has loaded and is idle. It takes one playground after the other in document
  order, however far below, at low priority. A press of Run comes first and uses what came. Playgrounds of one
  language fetch it once.
- It makes ready what Run starts. A language server with a worker of its own is not part of that: it comes
  once the reader turns to the editor ([playgrounds.md](playgrounds.md#when-the-language-server-starts)).
- With `engine`, one engine waits on a page at a time, and the other languages only get their files. It is
  given back once the page has been hidden for five minutes. On a device with 4 GB of memory or less, or with
  a touch screen alone, the setting only downloads. `playground.preload("engine")` from your script is not
  held back.
- A visitor who asked for less data (Save-Data), or whose connection is as slow as 2G, gets nothing ahead.
  Only Chromium's browsers tell a page: an iPhone on mobile data downloads it all.
- At most 128 MiB are kept on a page, counted unpacked, and the first language is kept whatever it weighs.
  Python (20 MiB of a 5 MB download), Haskell (34 MiB) and TypeScript (52 MiB of 10 MB) fit together. After
  them there is no room for Go (85 MiB). One that does not fit downloads at the press.

## Which variant runs

A language package may hold several builds, its **variants**: one with threads before one without, say. The
page runs the first whose requirements hold. You can leave variants out:

```ts
configure({ variants: { ocaml: "single" } });
```

| Value | Leaves |
|---|---|
| `"auto"` (the default) | every variant |
| `"single"` | those that need no threads |
| `"threads"` | those that do |
| a list such as `[0, 2]` | those at these places in the package's manifest, counted from 0, in its order |

The key is the package's id or an alias. For one playground, the attribute `variant` (`variant="single"`,
`variant="0 2"`), the element's property (that text, or the list) or `createPlayground({ variant })` wins over
its language's.

- **It only narrows.** `"threads"` starts none by itself. A directory built with `--threads off`, a host that
  sends no headers, a browser that isolates no frame, or foreign code still leaves that variant out. If none
  is left, the reader sees that the language cannot run here, unless your remote takes it after its usual
  question. The error `no-variant` says why of each variant, and names the choice that left one out. Once one
  runs, `snapshot.variant` lists the better ones that did not ([model.md](model.md#the-variant-that-runs)).
- **It is no security setting.** To keep threads off the whole site, set `threads: "off"`
  ([sandbox.md](sandbox.md#threads)): that holds whatever a playground names.
- **Look at a list again when you update the package.** A version that adds a variant moves the places.
- **Mistakes are said once in the console:** a place that the package does not have, a choice that leaves
  nothing, or an attribute with another value, which is ignored.
- **When it is read.** `configure({ variants })` counts until the page's first engine starts, also for a
  playground that is already there, whose Run then names the new size. A change after that is the error
  `sandbox-frozen`. The attribute may change at any time, and makes a new playground. Only your own script and
  markup set either, never content.
- **Engines.** Playgrounds share an engine when their choices leave the same variants, however they say so.
  Those that make no choice follow the site's and share theirs. The outputs of one `session` see each other
  only on one engine.

## Security settings

You need none of these to be safe. With nothing set, code runs in a Web Worker inside an
`<iframe sandbox="allow-scripts">`, never `allow-same-origin`. It has an origin of its own that is no site's,
no network and no storage. It runs only when the reader presses Run, and code from a link is never run by your
site's script before that. There are two exceptions, both yours to make: a playground that you mark `autorun`
runs its own text when it comes near, and `preload="engine"` starts a language with no program.
[sandbox.md](sandbox.md#the-default) has all of it.

**Playgrounds of authors who do not trust each other** should not share an engine. A run is a fresh program,
so definitions do not carry from one run or playground to another. But the playgrounds of one language share
the download, the runtime, the workers and one language server, which sees every document. What code leaves in
the workers themselves, such as a changed prototype or a global, does carry. Give such playgrounds different
`scope` attributes (any text), and each scope gets an engine of its own.

An engine ends within a minute of its last playground leaving the page, or once `release()` was called on each
of them.

**Lowering a protection** takes two steps that must agree: `configure({ sandbox })` in your own script, and
the directory built with the matching flag. If they disagree, playgrounds fail with `sandbox-mismatch`.

| Key of `sandbox` | Lets you | Flag of `paidia site` |
|---|---|---|
| `network` | name origins that your own programs may reach | `--network <origin>` |
| `renderers` | let a package draw with its own code | `--renderers package` |
| `canvas` | with `"on"`, let your own programs draw while they run ([more](sandbox.md#canvas)) | `--canvas on` |
| `autorun` | with `"off"`, refuse every `autorun` mark | `--autorun off` |
| `markup` | with `"text"`, show a language server's Markdown as text | `--markup text` |
| `threads` | with `"off"`, isolate no frame | `--threads off` |
| `consent` | choose how the reader agrees before code goes to your remote | none |

With Nix the flags are `mkPlaygrounds { sandbox = { … }; }`. Markdown, an attribute, a manifest, an index, a
message or the URL never set any of this. The setting freezes when the first engine is allowed to start,
before its code loads. An engine that was opened under a setting you have since made stricter goes to no new
playground. [sandbox.md](sandbox.md#the-sandbox-setting) has each key.

**Trusted Types.** A page may enforce them (`require-trusted-types-for 'script'`). The framework makes two
policies, `paidia` and `paidia-loader`, and never a `default` one. `paidia headers --trusted-types` prints the
directives. If your own framework writes strings to `innerHTML`, you need a `default` policy of your own to
enforce them. An inline frame cannot run under them, so serve the frame documents
([sandbox.md](sandbox.md#trusted-types)).

**Languages on a server of yours.** `configure({ remotes })` names your servers, and a playground chooses one
with `remote="name"`, never by a URL. The reader agrees before their code is sent. After that, a playground's
text goes there once they turn to it. One that you mark `autorun` sends its own text without asking
([sandbox.md](sandbox.md#running-on-a-remote), [remote.md](remote.md)).

## Content and configuration

Other people may write a page's content: Markdown from users, or a CMS. So content gives a playground its
code, its language and a few harmless attributes, and nothing that changes what may run. `remote`, `base`,
`storage`, `share`, `load`, the sandbox and the rest come from your own script or your own templates.

| Content | May set |
|---|---|
| a fence, through a Markdown plugin | [this list](fences.md#what-reaches-the-element), and what your build's `allow` adds |
| a plain code block, through `upgrade()` | `data-pg-` with `id`, `depends-on`, `markers`, `argv`, `inputs`, `title`, `label`, `tabs`, `editor`, `readonly`, `autorun`, `wrap` |

`session`, which joins the environment of your own cells, and `notes`, which hides code that a run evaluates,
come from a fence only where your build allows it, and never from `upgrade()`. In a script, `ATTRIBUTES` of
`@paidia/core/data` has the same rules as data: an attribute that `upgrade()` takes has `upgrade` in its
`content`.

## What stays in the reader's browser

For the page where your site says what it stores. All of it is in the storage of your site's own origin.
Paidia sends none of it anywhere and sets no cookie, and a frame, where the code runs, reaches none of it.
Without `storage`, and unless the reader presses one of the controls below, nothing is kept.

| What | Where | When |
|---|---|---|
| the reader's settings, Vim keys and wrapped lines: `{"keymap":"vim","wrap":true}` | `localStorage`, the key `paidia:settings` | once they press one of the two controls, which you have to name in `toolbar` |
| the tabs they chose in groups that share a name, the last 16 | `localStorage`, the key `paidia:tabs:<sync>` | once they press a tab of a `<paidia-tabs sync>` |
| their edited code, input and options, for each playground | where its `storage` says: `localStorage`, `sessionStorage` or the IndexedDB database `paidia`, under the page's address and `#<id>`, or `storage-key` | with `storage`, once they edit. Reset removes it, and so does an edit that gives the page's own code back |
| an edit that IndexedDB had no time to take as the page was left | `localStorage`, a key that starts with `paidia:leaving:` | with `storage="indexeddb"`, until that playground is opened next, or its program saved in another tab |

- **To keep no settings and no tabs,** call `configure({ rememberSettings: false })`. A choice then holds for
  its page alone.
- **To keep no code,** leave `storage` out: that is the default. `storage="none"` takes one playground out of
  a default of yours.
- **To look at a page without either,** open it with `?pg-storage=off` in its address: it then keeps and reads
  nothing.

## Licences

A site that serves a playgrounds directory passes on programs that others wrote: the framework, what it
bundles, and the compiler or runtime of each language. Most of their licences ask that the notice goes along.
Some, such as the GPL, LGPL and MPL, ask that the reader learns where the source is.

The directory holds what they ask for:

| File | Holds |
|---|---|
| `licenses.txt` | the framework and each language package, with its licence and the paths of its texts and sources |
| `LICENSE-MIT.txt`, `LICENSE-APACHE.txt` | the framework's own two texts |
| `licenses.md` | the notices of what the elements bundle |

A theme preset that follows a known colour scheme opens with that scheme's notice.

- **Link the list** where your readers look for such things, in a footer or on an "about" page:
  `<a href="/paidia/licenses.txt">Licences of the playgrounds</a>`.
- **Deploy all of the directory.** `paidia verify` fails for a file that is missing.
- **Read the licence of a language before you add it.** The list shows what a package states. Whether its
  terms suit your site is yours to decide.
- **If you bundle `dist/`** of the npm package, you have the notices of your own bundle to write, as for any
  other dependency. Most bundlers have an option or a plugin for it. Whoever hosts `cdn/` has the texts in it.

## All pages

The pages for a site's author, by what you want to do:

| Page | What it holds |
|---|---|
| [examples.md](examples.md) | pages to copy, found by who you are and what you want to show |
| [course.md](course.md) | a course or a documentation site, from an empty directory to its host |
| [playgrounds.md](playgrounds.md) | what a playground can do: editor, hidden code, exercises, input, outputs, tabs, buttons |
| [troubleshooting.md](troubleshooting.md) | what to look at when a playground stays empty or does not run |
| [generators.md](generators.md) | Docusaurus, MkDocs, Hugo, mdBook, Sphinx, Jekyll, Zola and Pandoc |
| [frameworks.md](frameworks.md) | React, Preact, Vue, Svelte, Solid, Angular and Astro, and the npm packages |
| [server-frameworks.md](server-frameworks.md) | Rails, Django, ASP.NET Core, Phoenix, Laravel, htmx and Turbo, and front ends in other languages |
| [model.md](model.md) | playgrounds from a script: running, state, storage, an interface or an editor of your own |
| [styling.md](styling.md) | the look: tokens, theme presets, parts, a stylesheet of your own, languages of the page |
| [building.md](building.md) | building the playgrounds directory, and outputs computed when the site builds |
| [hosts.md](hosts.md) | serving the directory with its headers, per host |
| [cdn.md](cdn.md) | the elements and the languages from a CDN, each file checked by its hash |
| [framed-embed.md](framed-embed.md) | a playground in a frame of the playgrounds' host, for a page that runs no element |
| [shared.md](shared.md) | a playground whose code and outputs several people share, with Yjs |
| [remote.md](remote.md) | running languages on a server of your own |

To look something up, or to know what to expect:

| Page | What it holds |
|---|---|
| [elements.md](elements.md) | every attribute, property, method, event, part and slot of the elements |
| [fences.md](fences.md) | the words of a Markdown fence |
| [cli.md](cli.md) | the `paidia` command: every command and option |
| [sandbox.md](sandbox.md) | what the sandbox holds, programs from elsewhere, the `sandbox` setting |
| [browsers.md](browsers.md) | what differs in which browser |
| [accessibility.md](accessibility.md) | what a playground meets of WCAG 2.2 A and AA, criterion by criterion, and what is left to the site |
