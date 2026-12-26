# Paidia on a site

For a site's author: how to put playgrounds on a page (from a script tag, from npm or from a CDN),
the elements, buttons and commands, what a playground can do, the wrappers, the look and the
security settings. Then recipes by kind of site: content written by others, forms, pages that
morph their HTML, docs generators, server frameworks and front ends in other languages.

The rest of a site author's pages:

| Page | What it holds |
|---|---|
| [playgrounds.md](playgrounds.md) | what a playground can do: the static view, `upgrade()`, the editor, hidden code, cells, exercises, inputs, web pages, marks, outputs apart, playgrounds in tabs, languages |
| [model.md](model.md) | playgrounds from a script: the model, its features, queries without a view, controls, a site's own item views and features |
| [frameworks.md](frameworks.md) | the wrappers for React, Preact, Vue, Svelte, Solid and Angular, the Astro integration, the npm packages |
| [building.md](building.md) | the playgrounds directory: building it with Nix or `paidia site`, its headers, outputs computed at build time |
| [elements.md](elements.md) | every attribute, property, method, event, part and slot of the elements |
| [styling.md](styling.md) | the look: tokens, theme presets, parts, a stylesheet of your own, languages of the page |
| [fences.md](fences.md) | the notation of a Markdown fence |
| [sandbox.md](sandbox.md) | what the sandbox holds, programs from elsewhere, the `sandbox` setting |
| [hosts.md](hosts.md) | serving the directory with its headers, per host |
| [framed-embed.md](framed-embed.md) | a playground in a frame of the playgrounds' host, for a page that runs no element |
| [shared.md](shared.md) | a playground whose code and outputs several people share, with Yjs |
| [remote.md](remote.md) | running engines on a server of the site's own |
| [accessibility.md](accessibility.md) | what a playground meets of WCAG 2.2 A and AA, criterion by criterion, and what is left to the site |
| [browsers.md](browsers.md) | what degrades in which browser |
| [cli.md](cli.md) | the `paidia` command: every command and option |

## Install

A page needs the elements' script and a **playgrounds directory**: the language packages, the
sandbox frames and the elements, served with its headers ([building.md](building.md) builds it).
The npm package `@paidia/core` holds the elements twice, and a page uses one of the two:

| The site | Uses | How |
|---|---|---|
| serves its own playgrounds directory | the directory's `element/` | a script tag for `/paidia/element/define.js` (below) |
| builds its scripts with a bundler (Vite, webpack, esbuild, a framework's own build) | `dist/` of the npm package | `import "@paidia/core/element/define"`, or a wrapper (`@paidia/react`, …, [frameworks.md](frameworks.md)); the exports of the model, the elements and the tools point there, and the wrappers import them |
| loads files as they are, from its own origin | `cdn/` of the npm package: serve `cdn/element/` and `cdn/chunks/` side by side | a script tag for `cdn/element/define.js` of the package |
| loads files as they are, from another origin (a CDN) | `cdn/mapped/` of the npm package, at `https://cdn.jsdelivr.net/npm/@paidia/core@VERSION/cdn/mapped/`, with the page's import map | `embed.js` ([below](#from-a-cdn-with-no-build)), or `defineFrom()` of `@paidia/core/loader` |

```html
<script type="module" src="/paidia/element/define.js"></script>
<paidia-playground language="my-language">
  print("Hello")
</paidia-playground>
```

The elements need no build step and no framework. [hosts.md](hosts.md) has the policy your pages
need ([one line](hosts.md#the-pages-policy)) and each host's recipe for the headers.

- **Never load `dist/` from a CDN.** It has no table of hashes, so nothing checks its files, and a browser
  cannot find the packages it imports by name. `cdn/` holds everything, and the loader checks each
  file of `cdn/mapped/` before it runs. `cdn/element/` is for the page's own origin: its modules
  import each other by relative paths, and the loader refuses it.
- **Not both on one page.** The second copy does not start: its `configure()` and its playgrounds fail
  with the error `two-copies`. The exception is a wrapper (`@paidia/react`, …) beside the script tag: it uses the elements
  the page has, and the console says once that its own copy is not used. Such a page calls
  `configure()` from the script's address (`import { configure } from "/paidia/element/define.js"`).
  A test that loads the modules anew in the same DOM environment (`vi.resetModules()`, say) gets `two-copies` too,
  at the second `configure()`: give each start an environment of its own.
- **A bundled site keeps its playgrounds directory** (frames, packages) on its own origin, at `/paidia/` or
  where the Vite plugin, the Astro integration or `configure({ base })` says.

### From a CDN, with no build

<!-- unpublished -->
Nothing is published yet: this is how it will work, and it works today from a local build of
`@paidia/core`.
<!-- /unpublished -->

A page adds an import map and one script from a CDN that mirrors npm, pinned by its hash, and the
code blocks it names become playgrounds:

```html
<script type="importmap">{"imports":{"@paidia/core/":"https://cdn.jsdelivr.net/npm/@paidia/core@VERSION/"}}</script>
<link rel="stylesheet" crossorigin="anonymous" integrity="sha384-…"
  href="https://cdn.jsdelivr.net/npm/@paidia/core@VERSION/cdn/element/static.css">
<script type="module" crossorigin="anonymous" integrity="sha384-…"
  src="https://cdn.jsdelivr.net/npm/@paidia/core@VERSION/cdn/embed.js"
  data-sources="https://cdn.jsdelivr.net/npm/@scope/language@VERSION/cdn/ sha256-…"
  data-upgrade="pre > code[class*='language-']"></script>
<pre><code class="language-x">…</code></pre>
```

Each release states the SHA-384 of the files a page pins by hand, `cdn/embed.js`,
`cdn/mapped/chunks.json` (`defineFrom`'s `integrity`), `cdn/element/static.css` and
`cdn/embed-frame.js` ([the framed embed's client](framed-embed.md#the-client)), computed from the tarball; `openssl dgst -sha384 -binary <file> | openssl base64 -A` on an installed
`@paidia/core` gives the same, prefixed with `sha384-`.

The import map comes first in `<head>`, before any module script: the modules of `cdn/mapped/`
import each other through it (`@paidia/core/cdn/mapped/<file>`), so each import is the module
the loader checked, whatever a CDN redirects. Without it nothing from the CDN runs, and the console
names the line. The `<link>` draws the code block before any script runs, so the page links it
itself. `data-sources`
is a list: the directory of a language's packages and, after a space, the hash of its `index.json`,
repeated for each language package (a name two have is the first's). A language's npm package has the line in
its README, with the hash of that version; for a directory of your own, `paidia site` prints the hash when it builds.
Without one nothing of the package is read. `data-frames`, `data-lang` (message catalogues) and `data-theme` (a preset) are the
other attributes. The script holds the SHA-384 of every module, so one `integrity` pins the whole graph; a
changed byte anywhere runs nothing. Under a strict page policy, `paidia headers --importmap … --cdn …`
prints the map and the lines to add, the map's hash among them; the sandbox frame is made inline. A page that serves copies
(`paidia frames`) loads the elements with `defineFrom()` and calls `configure({ frames })`, see
[below](#files-from-a-cdn). The script's `data-*` are read only from its one tag in `<head>`. The same loader is `defineFrom(base, { integrity })`
of `@paidia/core/loader`, with the same import map:

```js
import { defineFrom } from "@paidia/core/loader"; // in the site's bundle
const { configure } = await defineFrom("https://cdn.jsdelivr.net/npm/@paidia/core@VERSION/cdn/mapped/", {
  integrity: "sha384-…", // of cdn/mapped/chunks.json
});
```

A file that did not come, or is not the one the table lists, rejects with a `ChunkError`, and nothing of it runs: show the
code without the elements then.

A page that may not load the elements at all frames a page of the playgrounds directory instead,
with an `<iframe>` alone, or with a client of 8 KB: [framed-embed.md](framed-embed.md).

A language's own embed, which names its languages, belongs to the
languages repository.

## The elements

`define.js` defines the elements; each loads its code when it comes within one viewport
of the visible area (`load="idle"`, `"click"` or `"eager"` say otherwise), and answers before
then. One that is not drawn, such as in a closed `<details>`, waits until it is. It also exports `addStyleSheet()`, `setDefaultStyles()` and
`configure()`, for a page without a bundler. Every attribute, property, method, event and state
is in [elements.md](elements.md), the look in [styling.md](styling.md).
`@paidia/core/element` exports the classes without defining them, for a page with its own tag
names, and `@paidia/core` is the model without any element (`createPlayground()`,
[model.md](model.md)). Each class is typed as a constructor of its element's interface
(`new PaidiaPlayground()` is a `PaidiaPlaygroundElement`), so a subclass keeps the typed members:

```ts
import { PaidiaControl, PaidiaOutput, PaidiaPlayground, PaidiaTabs } from "@paidia/core/element";

customElements.define("my-playground", class extends PaidiaPlayground {});
customElements.define("my-control", class extends PaidiaControl {});
customElements.define("my-output", class extends PaidiaOutput {});
customElements.define("my-tabs", class extends PaidiaTabs {});
```

Under its own tag name a playground keeps every attribute, property, method and event, and a view
or control finds it by `for` or `playground`. Three things name `paidia-playground` and do not
follow a renamed tag: a control without `for` finds only a `<paidia-playground>` around it,
`upgrade()` makes `<paidia-playground>` elements, and the static view's sheet (`static.css`)
styles `paidia-playground` before it mounts.

For TypeScript, `@paidia/core/element` exports four types of each element: the element, its events, and what a template of
your framework may write on the tag, as attributes or as properties. `querySelector("paidia-playground")` and
`addEventListener` use the first two by themselves; the others type a tag in a framework that has no wrapper.

| Element | Its interface | Its events | Attributes | Properties |
|---|---|---|---|---|
| `<paidia-playground>` | `PaidiaPlaygroundElement` | `PaidiaPlaygroundEventMap` | `PaidiaPlaygroundAttributes` | `PaidiaPlaygroundProperties` |
| `<paidia-output>` | `PaidiaOutputElement` | `PaidiaOutputEventMap` | `PaidiaOutputAttributes` | `PaidiaOutputProperties` |
| `<paidia-control>` | `PaidiaControlElement` | `PaidiaControlEventMap` | `PaidiaControlAttributes` | `PaidiaControlProperties` |
| `<paidia-tabs>` | `PaidiaTabsElement` | `PaidiaTabsEventMap` | `PaidiaTabsAttributes` | `PaidiaTabsProperties` |

**`<paidia-playground>`** is a playground: the code, its editor, its toolbar and its outputs. The
code can be the element's text, a `<pre><code>` (the static view, [playgrounds.md](playgrounds.md#the-static-view)) or a
`<template data-code>`.

```html
<paidia-playground id="hello" language="python" share storage="local">
  <pre><code>print("Hello")</code></pre>
</paidia-playground>
```

It is a form control: with a `name` it submits its code, `value` and
`defaultValue` are the text as a `<textarea>`'s are, a form reset restores the page's text, a
disabled `<fieldset>` makes it read-only, and a `<label>` focuses the editor. It never changes the
page's markup, survives a framework moving it in the same task, and follows a change of the
page's own text.

**`<paidia-output>`** shows an output of a playground where it is placed, styled on its own.
`output` says which, by the ids the package declares, and `tabs="none"` leaves the playground its
code and toolbar. Every package has outputs; parts of one, and groups, only if the package declares
them. `pg.language` (`pg` is the element's `playground`) lists the names:

```html
<paidia-playground id="p1" language="python" tabs="none">…</paidia-playground>

<!-- One output on its own, with its title and a Run button. -->
<paidia-output for="p1" output="run" controls></paidia-output>

<!-- Parts of one run in two places, of a package that declares them: the program runs once. -->
<paidia-output for="p1" output="run.stdout run.stderr"></paidia-output>
<paidia-output for="p1" output="run.figures"></paidia-output>

<!-- A group: the arrangement a package offers, here a verdict and its proof in one pane. -->
<paidia-playground id="p2" language="logic" tabs="none">…</paidia-playground>
<paidia-output for="p2" output="result" controls></paidia-output>
```

Its property `items`, or `snapshot`, shows what the page has instead, such as a result it stored
([model.md](model.md#a-page-with-its-own-interface)). More in
[playgrounds.md](playgrounds.md#outputs-apart-marks-and-comparisons).

**`<paidia-control>`** is a button of your own for a playground ([below](#buttons-controls-and-commands)):

```html
<paidia-control for="p1" name="run"></paidia-control>
```

**`<paidia-tabs>`** shows one of the playgrounds inside it at a time, under a row of tabs: the same
example in several languages or versions
([playgrounds.md](playgrounds.md#several-playgrounds-in-tabs)).

```html
<paidia-tabs label="Language" sync="language">
  <paidia-playground language="python"><pre><code>print("hi")</code></pre></paidia-playground>
  <paidia-playground language="ruby"><pre><code>puts "hi"</code></pre></paidia-playground>
</paidia-tabs>
```

Editors: `@paidia/core/html-custom-data.json` (VS Code: `"html.customData"`),
`@paidia/core/web-types.json` (JetBrains) and `@paidia/core/custom-elements.json`.

## Defaults for every playground

```js
import { configure } from "/paidia/element/define.js";
configure({ defaults: { editor: "basic", toolbar: "run copy", wrap: true, runTimeoutMs: 20_000 } });
```

- A key is an attribute's property ([elements.md](elements.md)), and a value is what the attribute says:
  `true` or `false` for a flag, a number, else its text. `editor`, `tabs`, `toolbar`, `inputs`, `readOnly`, `autorun`,
  `wrap`, `keymap`, `live`, `start`, `disable`, `preload`, `chrome`, `runTimeoutMs`, `followDelayMs`, `load`, `share` and
  `storage` have one. An unknown key, or a value it does not take, is a `TypeError` that lists what there is.
  [playgrounds.md](playgrounds.md#what-can-be-turned-off) has a table of what each turns off or on.
- **Order:** the playground's own attribute, then the site's default, then the built-in value. `wrap="false"` turns a
  flag off for one playground (`inputs="false"` the fields), and so does `element.wrap = false`. A block of
  `upgrade()` says it with `data-pg-wrap="false"`.
- **`share` and `storage`** hold for a playground with an `id` of its own, and `storage` also for one with a
  `storage-key`: its edits are kept under that name, and its link is read by it. A playground with no `id`, and each
  of those in the page that have the same one, is passed over, and the console says so once. One that a script adds
  later under an `id` that is in use is passed over too, and the one that has the `id` goes on as it is. So a default
  never gives two playgrounds that are in a page together one place for their edits, whoever wrote them. Edits are
  kept by the page's address and the `id`, though: a playground that comes later under that `id`, with a `storage` of
  its own on this visit or by the default on the next, reads them. Where strangers write content for a page, give a
  playground that a script adds a `storage-key`, which content cannot set.
- What belongs to one playground has no default: its `id`, `name`, `label`, `argv`, `session`, `storage-key`, what it
  depends on, its marks and its parts. `base`, `remotes`, `variants` and `sandbox` are settings of
  `configure()` themselves.
- A default gives a program from elsewhere nothing: one from a link still waits for the reader's press
  ([sandbox.md](sandbox.md#programs-from-elsewhere)). It is what the site wishes, not a lock: a fence or a block
  of the page's content may say `false` to `readOnly`, `autorun`, `wrap` and `inputs` for itself.
- **With `autorun` for all, a playground keeps Stop:** one whose `toolbar` attribute leaves Stop out shows it all the
  same, since the attribute may come from the page's content. To show none, write `autorun` on that playground itself.
  A `toolbar` among your defaults is taken as you wrote it.
- Say it at once, in the script that loads the elements, as above. A playground reads a default when it reads the
  attribute: one that has loaded already takes a later default at its next change, or never.
- **A static page has its defaults from the build.** The static view is drawn before any script, so it does
  not know what `configure()` says: with `editor`, `chrome`, `tabs`, `inputs`, `wrap`, `disable` (the colours, the
  line numbers) or a `toolbar` that names `hint` or `solution`, the playground may then change its size or its
  colours when it loads. The Markdown plugins' and the Astro integration's `defaults` take the same keys, but
  `share` and `storage`, and write them as attributes ([fences.md](fences.md#allow-and-defaults)). A fence's
  `wrap=false` turns off the build's default, not one that only `configure()` says: the build cannot know it.

## Buttons, controls and commands

A button of your own is a `<paidia-control>`:

```html
<paidia-playground id="p" language="my-language" editor="none" readonly>…</paidia-playground>
<paidia-control for="p" name="run"></paidia-control>          <!-- the framework's own Run -->
<paidia-control for="p" name="edit"><button>Edit</button></paidia-control>  <!-- yours -->
```

Empty, it draws the toolbar's button (`::part(run)`, the same states); with an element inside, that
element is the control and the element keeps its `disabled`, `aria-busy` and `aria-pressed`. While your button
has the focus it is `aria-disabled` instead of `disabled`, so that the reader does not lose their place.
A Run button of your own names the act: `data-pg-act="run"` on it, or the `<paidia-control
name="run">` around it, or `command="--run"`; give it `type="button"`, its own text and no
`<label>`. A button that names no act, or a press that reaches a button through its label or
through Enter in a field of the form it submits, runs your page's code but no code that came from
a link ([sandbox.md](sandbox.md#programs-from-elsewhere)):

```html
<paidia-control for="p" name="run"><button type="button">Run</button></paidia-control>
<button type="button" commandfor="p" command="--run">Run</button>
```

Either button works at the first press, also while its playground is far below and has loaded nothing:
the press loads it and counts once it is there, if that takes less than 5 s.

`Edit` makes read-only code editable, and from `editor="none"` loads the editor then. `Copy` puts
the code on the clipboard, or an output's text for `<paidia-control name="copy" output="…">` (a
table as CSV), and says "Copied" for about 2 s; `Share`, where the playground has `share`, copies a
link to the page with the reader's code in it, or opens a phone's share sheet; `Download` saves a ZIP
of the code, the files your page put beside it and the package's project files, named after the
element's `title`; `Expand` fills the window with the playground and puts it back; `Vim keys` and
`Wrap lines` (`keymap`, `wrap`) are the reader's settings, which hold for every playground
([playgrounds.md](playgrounds.md)). Name them in `toolbar`, or press them from any button with
`command="--copy"`, `--share`, `--download` or `--expand`: every control is a command,
`command="--<name>"`, and a site's control is one if its definition says `command: true`. One whose
press starts the workers says `starts: true`, as Run does: the pointer or the focus on it fetches the
engine's code first. Download is not there for a package from outside the site's sources.

`<paidia-control for="p" name="download" output="run">` saves what that output holds (or a part or a
group, by its name): a file the program made, a figure, a table as CSV; several of them as one ZIP.
Place it beside an output whose figures or tables readers want to keep. In the CSV, as in a copy, a
text cell that a spreadsheet would run as a formula (it begins with `=`, `+`, `-` or `@`) has an
apostrophe before it; an empty text is `""`, and a cell without a value (SQL's `NULL`) is nothing.

A site that draws its own buttons in script reads the toolbar's logic from `@paidia/core/controls`: Run's
label, its download size, when it is disabled or busy, and what a press does, each one
definition the toolbar uses too. A press passes the reader's event on, and
`isReaderPress(event)` says whether it is the reader's press by the kernel's rule (trusted, seen
as it was dispatched, younger than 5 s; never a script's `click()` or a forged object): Copy, Share,
Download and Expand ask it, and so can a control of the site's own that acts on the page. A press
may say a key back (`{ said: "copied" }`), one its definition lists in `says`: `state` reads it
for about 2 s, and `acknowledgement(pg)` and `onAcknowledgement(pg, listener)` let a live region
say it:

```ts
import { control, defineControl, isReaderPress, loadControl } from "@paidia/core/controls";

const button = document.querySelector("#my-run");  // <button id="my-run" type="button">
const run = control(pg, "run");     // also stop, reset, keymap, edit, examples
// The others load first: copy, share, download, expand, format, rename, code-actions, pin, reset-session,
// rerun-session, undo-reset, undo, redo, wrap.
await loadControl("copy");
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
defineControl({ name: "acme.submit", state: () => ({ label: "Submit" }), press: (pg) => send(pg.code) });
defineControl({
  name: "acme.print",
  state: () => ({ label: "Print" }),
  press: (pg, event) => (isReaderPress(event) ? print() : undefined),
});
```

`pressControl(pg, "copy", event)` presses a control by its name with nothing drawn, for a shortcut or a menu of your own: it
loads the control first where that is needed.

## What a playground can do

Each is an attribute or a child of the element; [playgrounds.md](playgrounds.md) has the details.

- **Static code first.** A `<pre><code>` child is the static view, in the page for a reader, a
  crawler and a browser with scripts off; `upgrade()` turns a page's plain code blocks into
  playgrounds.
- **How much editor.** `editor="none"`, `"plain"`, `"basic"` or `"full"` (the default: the
  language server's diagnostics, hover, completion and the rest); `keymap="vim"`, `readonly`.
- **Hidden code.** `<template data-prelude>` and `<template data-setup>` go before the reader's code, folded
  behind a line that shows them on request; with a setup it says that hidden code runs first. `shown="prelude after"` shows the
  prelude and the text after the code, unfolded and read-only, in one block with it.
- **Notes on lines.** A number at the end of a line opens what you have to say about it, in Markdown
  ([playgrounds.md](playgrounds.md#notes-on-lines)).
- **Cells.** `depends-on="defs helpers"` builds on earlier playgrounds; `session` runs
  playgrounds in one live environment of the worker.
- **Exercises.** `<template data-tests>` holds hidden tests with a verdict for each, which Check runs; a page
  can style and count what is passed;
  `<template data-hint>` and `<template data-solution>` are help the reader opens.
- **Run as the reader types.** `live="run"` runs the program again when they pause, after their first press.
- **Input.** `inputs` shows fields for standard input, arguments and options; a program that
  reads while it runs asks for each line, unless the input field gave it text.
- **Web pages.** A language whose output is a page shows it in a frame, in the site's colour scheme, and
  hidden code puts your page around the reader's part.
- **Marks.** `markers`, `diff` and `bands` mark lines, words and ranges; `<paidia-output
  compare>` shows what changed.
- **In tabs.** `<paidia-tabs>` shows one of several playgrounds; with `sync` the reader's choice
  holds on every page.
- **Kept and shared.** `storage` keeps the reader's edits in this browser, and `share` lets a link
  carry the code. The element's `id` names it for both.
- **Languages of the page.** Every word is a key of a catalogue; a playground speaks its own
  `lang`, else an ancestor's, else `<html lang>`. A site may
  [say any of them in its own words](styling.md#your-own-labels).

From a script, the model does the same with no element ([model.md](model.md)).

## Ready before the reader gets there

A playground downloads its language when the reader presses Run. On a page that teaches first and
lets the reader try afterwards, that download can happen while they read:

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

It makes ready what Run starts. A language server with a worker of its own is not part of that: it
comes once the reader turns to the editor ([playgrounds.md](playgrounds.md#the-editor)).

`configure({ defaults: { preload: "files" } })` says it for every playground of the page, and
`preload="none"` takes one out. A script does it at once with `playground.preload("files")`, for
example when the reader opens an exercise. The setting begins once the page has loaded and is idle, one
playground after the other in document order, however far below, at low priority. A press of Run comes
first and uses what came. Playgrounds of one language fetch it once.

On a page with other people's Markdown, set `preload` on your own playgrounds, not in `defaults`: a
code block in a stranger's text counts as a playground of the page, and its language would be
downloaded or started for every visitor.

**What it costs.** Every visitor pays, also one who never presses Run:

| Language | Download | Memory of an engine that waits | Press to output: none / `files` / `engine` |
|---|---|---|---|
| Lua | 0.1 MB | below 20 MB | 0.4 / 0.3 / 0.2 s |
| Python | 6 MB | 60 to 175 MB | 4 / 3 / 0.1 s |
| Haskell | 52 MB | 0.8 to 2.5 GB | 15 to 26 / 8 to 10 / 0.6 s |

In three browsers at 50 Mbit/s; on a slower connection the download is more of the wait. Run's label
says each language's download. A playground far below the page's text also loads its own code early,
about 200 kB with the full editor.

- **Use `files`** where most readers will run something and the language is small (Lua) or the page is
  about it.
- **Use `engine`** for a page that is a playground with some text, where waiting would lose the reader.
  Not for a language that holds hundreds of megabytes (Haskell): on a phone the browser may close the
  page. It lets the package's code run before the reader acts
  ([sandbox.md](sandbox.md#an-engine-started-ahead)).
- **What `engine` does by itself:** on a device with 4 GB of memory or less, or with a touch screen
  alone, the setting only downloads; `playground.preload("engine")` from your script is not held back.
  One engine waits on a page at a time, and the others get their files. It is given back once the page
  has been hidden for five minutes.
- **Use neither** on a page where a playground is a side remark, on a front page, in a list of posts, or
  for a language of tens of megabytes that few will run. A visitor who asked for less data (Save-Data)
  or whose connection is as slow as 2G gets nothing, but only Chromium's browsers tell a page: an iPhone
  on mobile data downloads it all.
- **Several languages on a page:** at most 128 MiB are kept, unpacked; the first language is kept
  whatever it weighs. Python (13 MiB of a 6 MB download), Haskell (50 MiB) and TypeScript (52 MiB of
  10 MB) fit together; after them there is no room for Go (89 MiB). One that does not fit downloads at
  the press.
- To show a result at once, without the language, compute it when the site builds
  ([playgrounds.md](playgrounds.md)) or mark the playground `autorun`.

## The look

The default look is native to the page (the page's font and text colour); restyle it with
`--pg-*` custom properties, `::part()`, a stylesheet added to every playground with
`addStyleSheet()`, a theme preset, or `unstyled` and your own from nothing; colours follow the
page's `color-scheme`. It fits any width down to 320 px and is sized for touch.
[styling.md](styling.md) has every token and part.

## Wrappers and Astro

Each wrapper is the elements as components with typed props and events, printed from the
elements' API:

| Framework | Install | Use |
|---|---|---|
| React 19; Next.js, React Router | `npm i @paidia/core @paidia/react` | `import { Playground, PlaygroundOutput } from "@paidia/react"` |
| Preact 11 | `npm i @paidia/core @paidia/preact` | `import { Playground } from "@paidia/preact"` |
| Solid 2 | `npm i @paidia/core @paidia/solid` | `import { Playground } from "@paidia/solid"` |
| Vue 3.5; Nuxt | `npm i @paidia/core @paidia/vue` | `import { Playground } from "@paidia/vue"` |
| Svelte 5.7 and later; SvelteKit | `npm i @paidia/core @paidia/svelte` | `import { Playground } from "@paidia/svelte"` |
| Angular 22 and later | `npm i @paidia/core @paidia/angular` | `import { Playground } from "@paidia/angular"` |
| Astro | `npm i @paidia/core @paidia/astro` | the integration `paidia()` from `@paidia/astro`: fences become playgrounds |
| a bundled page with no framework | `npm i @paidia/core` | `import "@paidia/core/element/define"` |
| any HTML (Hugo, MkDocs, Sphinx, Jekyll, Zola, mdBook, Pandoc; Rails, Django, Phoenix, Laravel, ASP.NET Core; htmx, Turbo; Leptos, Blazor, Elm) | the script tag, no package | [below](#content-and-configuration) |

[frameworks.md](frameworks.md) has each wrapper, the Astro integration and the npm packages. A
site on Astro with `security.csp` and an inline script Astro does not hash, such as the hydration
script of `@astrojs/solid-js`, names its text (or its `sha256-` hash) in the integration's
`inlineScripts`, and its hash joins the policy.

## Which variant runs

A language may hold several builds, its variants: one with threads before one without, say. The
page runs the first whose requirements hold. A site may leave variants out:

```ts
configure({ variants: { ocaml: "single" } });
```

- **The values**, by the package's id or an alias: `"auto"` (every variant, the default), `"single"`
  (those that need no threads), `"threads"` (those that do) and a list of indices in the
  package's manifest, in its order (`[0, 2]`). For one playground, the attribute `variant`
  (`variant="single"`, `variant="0 2"`), the element's property (that text, or the list) and
  `createPlayground({ variant })` win over its language's. A version of the package that adds a
  variant moves the indices, so look at a list again when you update the package.
- **It only narrows.** `"threads"` starts none: a directory built with `--threads off`, a host
  that sends no headers, a browser that isolates no frame or foreign code still leaves the
  variant out. Nothing runs in its place then: the reader sees that the language cannot run here,
  unless the site's remote takes it, after its usual question. The error `no-variant` says why of
  each variant, and names the choice that left one out; once one runs, `snapshot.variant` lists the
  better ones that did not ([model.md](model.md)).
- **Mistakes are said once in the console:** an index the package does not have, a choice that
  leaves nothing, an attribute with another value (it is ignored).
- **Engines.** Playgrounds share an engine when their choices leave the same variants, however they
  say so; those that make none follow the site's and share theirs. The outputs of one `session` see
  each other only on one engine.
- **It is no security setting.** To keep threads off the whole site, set `threads: "off"`
  ([sandbox.md](sandbox.md#threads)): that holds whatever a playground names.
- **When it is read.** Only your own script and markup set it, never content. `configure({ variants })`
  counts until the page's first engine starts, also for a playground that is already there, whose Run
  then names the new size; a change after that is `sandbox-frozen`. The attribute may change at any
  time, and makes a new playground.

## Security settings

**The default** ([sandbox.md](sandbox.md#the-default)): code runs in a Web Worker inside an
`<iframe sandbox="allow-scripts">`, never `allow-same-origin`: an opaque origin, no network, no
storage. It runs only when the reader presses Run, and code from a link is never run by the
site's script before that. A playground the page marks `autorun` runs its own text when it comes
near, and `preload="engine"` starts a language with no program. None of it needs configuration.

**Lowering it.** A site lowers a protection only from its own script, with
`configure({ sandbox })`, and builds the directory with the matching flag
(`paidia site --network <origin>`, `--renderers package`, `--autorun off`, `--markup text`, `--threads off`,
`--canvas on`, or `mkPlaygrounds { sandbox = { … }; }`); a page and a build that disagree fail with
`sandbox-mismatch`. The keys: `consent`, `network` (origins your own programs reach),
`renderers` (a package's own renderers), `autorun` (`"off"` refuses every mark), `markup`
(`"text"` shows a language server's Markdown as text), `threads` (`"off"` isolates no frame) and `canvas`
(`"on"` lets your own programs draw on one while they run, [sandbox.md](sandbox.md#canvas)). Markdown, an attribute, a manifest, an
index, a message or the URL never set it ([below](#content-and-configuration)). The setting
freezes at the first admitted start, before the engine's code loads; [sandbox.md](sandbox.md#the-sandbox-setting) has each key.

**Engines and scopes.** Playgrounds of one language share an engine: one download and start of the runtime and one
language server, which sees every document and runs every playground's code in the same
workers. A run is still a fresh program, so definitions do not carry from one run or playground
to another; what code leaves in the workers themselves (a changed prototype, a global) does.
Give playgrounds whose authors do not trust each other different `scope` attributes (any
string), and each scope gets an engine of its own. An engine ends within a minute of its last
playground leaving the page, or once `release()` was called on each of them. One that was opened under a
`sandbox` setting you have since made stricter goes to no new playground
([sandbox.md](sandbox.md#the-sandbox-setting)).

**Trusted Types.** A page may enforce them (`require-trusted-types-for 'script'`). The
framework makes two policies, `paidia` (its one HTML sink) and `paidia-loader` (the loader's
script URLs), and never a `default` policy; `paidia headers --trusted-types` prints the
directives. A site whose own framework writes strings to `innerHTML` cannot enforce Trusted
Types without a `default` policy of its own, which Paidia does not make for it. An inline frame
cannot run under them: serve the frame documents ([sandbox.md](sandbox.md#trusted-types),
[below](#enforcing-trusted-types)).

**Engines on a remote.** A package's workers can run on a remote the site operates instead of in
the reader's browser. A site names its remotes in `configure({ remotes })` and a
playground chooses one with `remote="name"` (never a URL); the reader agrees before their code is
sent, and a playground the page marks `autorun` sends its own text without asking
([sandbox.md](sandbox.md#running-on-a-remote), [remote.md](remote.md)).

## Files from a CDN

A page with no build adds an import map and one script
([above](#from-a-cdn-with-no-build)). The files come from a CDN that mirrors npm, from
the package's `cdn/mapped/`; each is checked by hash.

**The import map.** The modules of `cdn/mapped/` import each other by a bare specifier,
`@paidia/core/cdn/mapped/<file>`, and the page's import map resolves it to the package's address on
the CDN:

```html
<script type="importmap">{"imports":{"@paidia/core/":"https://cdn.jsdelivr.net/npm/@paidia/core@1.0.0/"}}</script>
```

Put it in `<head>`, before the first module script. The loader (`embed.js`, `defineFrom()`) loads
each module as a script with its `integrity` from the pinned table, imports before importers, so a
module's imports are the checked modules whatever address a CDN answered it from: a redirect runs
no other bytes. Without the map, or with a map that sends the prefix or a file elsewhere (a scope
for it included), the loader refuses and names the line to add. `cdn/element/` imports by relative
specifiers, for a page that serves the files from its own origin; the loader refuses its table.

**Never preload or import a chunk URL yourself.** The browser keeps one module per URL and
answers a later request for it without looking at its hash, so a chunk loaded first by a
`<link rel="modulepreload">` or an `import()` of the page's would run unchecked. The loader
refuses to start when it finds a `modulepreload` of a listed chunk that lacks the table's
hash, and writes no preload itself. With a loader on the page, a lazy import of a URL that
no chunk table lists is refused unless it is on the page's own origin. `defineFrom()` loads from
the directory `chunks.json` came from after redirects, and the map must name that directory.

What the page's policy needs:

```sh
paidia headers --importmap https://cdn.jsdelivr.net/npm/@paidia/core@1.0.0/ \
  --cdn https://cdn.jsdelivr.net/npm/@paidia/core@1.0.0/ \
  --cdn https://cdn.jsdelivr.net/npm/@scope/language@1.0.0/
```

prints the import map in one spelling, then the lines the page's policy adds: `script-src` (with the
map's `'sha256-…'`: an inline map is an inline script) and `connect-src` for those prefixes, and
`img-src blob:` for the images a program draws (`connect-src` for `chunks.json` and the languages' files; `--connect` replaces the prefixes in it: give them again with `wss://…`
for a remote the site operates; `--styles` for a theme preset linked from the CDN,
`--served-frames` for `frame-src 'self'`). Copy the map as printed: another spelling has another
hash. It never holds `'unsafe-eval'` or `'wasm-unsafe-eval'`, a `blob:` for scripts, or `worker-src`. Under host mode
`none` put the same in a `<meta>` first in `<head>`.

A page with an import map of its own adds the `@paidia/core/` entry to that map, not a second map
(Firefox before 162 and Safari before 18.4 take only the first), and lists the `'sha256-…'` of the
merged text in `script-src`.

**`Integrity-Policy`** (a response header that blocks scripts loaded without integrity metadata)
is neither needed nor sent: the map closes the redirect case on every host, with headers or none. A
site may send it for its own scripts. Safari 26 blocks a module the import map resolves under it,
even one the map gives `integrity` (WebKit bug 326340, read 2026-12-17).

### Enforcing Trusted Types

```sh
paidia headers --trusted-types
paidia headers --cdn https://cdn.jsdelivr.net/npm/@paidia/core@1.0.0/ --trusted-types
```

adds `require-trusted-types-for 'script'` and `trusted-types paidia paidia-loader` to the page's
policy (the second form with the CDN's lines). Every other script on the page must then pass
typed values to the DOM's sinks, or list its own policy after `paidia-loader`. An inline frame
inherits the page's policy and its worker cannot start under it: serve the frames
(`--served-frames`, `paidia frames`, `configure({ frames })`). The frame documents keep their own
policy, which the directory's headers set; nothing there changes. See
[sandbox.md](sandbox.md#trusted-types).

A page that lists origins for its programs (`sandbox.network`, [sandbox.md](sandbox.md#the-sandbox-setting)) adds them to the
frames' `connect-src`. If the site serves the frames, `paidia site --network <origin>` writes
frames for the list under `frame/network/<kind>/` (the default's stay, for code from links),
with header rules `network/wasm`, `network/eval` and `network/plain`; `paidia verify` checks
that each carries exactly the recorded list and no `*`. If a CDN serves them, pass the list to
`paidia headers --cdn … --network <origin>` and make the inline frames from it. `paidia frames
<dir> --network <origin>` writes just the documents.

**The sandbox frame.** No CDN can be relied on to serve a frame document: jsDelivr serves `.html`
as `text/plain`, and a CDN may add a policy that forbids scripts. So `configure({ frames })`
chooses (`data-frames` on the embed's script takes `inline` or `auto` only):

| `frames` | The frame document | Works when |
|---|---|---|
| `"inline"` | `srcdoc` of `<iframe sandbox="allow-scripts">`, its text fetched from the CDN with its hash | the page's policy does not restrict scripts or `default-src`: an inline frame inherits it |
| a URL | `<url><policy>/<hash>.html`: a copy that the site serves (`paidia frames <dir>`) or a frame host serves as `text/html`; set by the site's own script, never an attribute (with no build: `defineFrom()`, then `configure({ frames })`) | always; the page's policy adds `frame-src 'self'` (or the host) |
| `"auto"` (default) | the URL form when the elements' own directory is on the page's own origin, else inline; with no pinned text, the error `frame-policy` | |

The frame documents are always the elements' own: those of the default base (the built directory
beside the elements, `configure({ base })` or the first of `sources`), the copies `frames` names,
or the text `embed.js` and `defineFrom()` pin. They and the elements are of one release: a base built
by another is not supported, and the page does not compare the two. A language package's
`index.json` never chooses them, so a package from a third party, or from a `base` attribute, runs
in your frames. A page never opens a frame document from another origin by URL unless `frames` names
that host: it cannot check it, since a fetch and the frame's own request are two requests.

**The embed's own tag.** `embed.js` reads its `data-*` only when exactly one script in the
document loads it and that script is in `<head>`. A second tag that loads it, or its tag in
`<body>`, configures nothing and logs why: content placed in a page (Markdown, a comment) can add
a tag to the body, never to the head. `data-sources` resolve against the page's address, never a
`<base>` element's.

A frame is never assumed to work inline: it must say `listening` within two seconds, else it is
removed and the error `frame-policy` names the two fixes and prints this command. `about:srcdoc`
is not blocked by `frame-src`. A frame document opened as a page does nothing: it runs only with
an opaque origin and a parent. A renderer runs in a frame nested in the renderer frame, whose own
policy refuses every navigation of it (a `location` a package's renderer sets, a meta refresh or a
link the reader clicks in `text/html`, at the default and for foreign code alike), so none of these sends
a request, whatever the page's policy ([sandbox.md](sandbox.md), "Residual risks", has what a package's own
renderer can still reach); the page also removes a renderer frame that loads a second
document. The page's `frame-src` (or `child-src` or `default-src`) is a second guard for every
frame on it: keep it.

Frame documents are also sent with a `Permissions-Policy` that denies each browser feature it
names, and the renderer's frame with `Connection-Allowlist: ()`, by which Chrome and Edge open no connection from it
([sandbox.md](sandbox.md));
a host with no headers does without both. The frame reports its own policy in `listening`, and a frame whose policy is not the page's expectation is refused
(`sandbox-mismatch`). What the sandbox holds, and the setting, is in [sandbox.md](sandbox.md).

`paidia site <out> node_modules/@scope/language …` builds a playgrounds directory from npm
language packages (a package's `cdn/` is a one-package built directory; `paidia package --npm`
makes it) with the framework's frames and elements; `paidia frames <dir>` copies the frame
documents alone.

## Licences

A site that serves a playgrounds directory passes on programs that others wrote: the framework, the packages it
bundles, and the compiler or runtime of each language. Most of their licences ask that the notice goes along,
and some, such as the GPL, LGPL and MPL, that the reader learns where the source is.

The directory holds what they ask for. `licenses.txt` at its top lists the framework and each language package,
with its licence and the paths of its texts and sources. Beside it lie the framework's own two texts,
`LICENSE-MIT.txt` and `LICENSE-APACHE.txt`, and `licenses.md`, the notices of what the elements bundle. A theme preset that follows a known colour scheme opens with that scheme's notice.

- **Link the list** where your readers look for such things, in a footer or on an "about" page:
  `<a href="/paidia/licenses.txt">Licences of the playgrounds</a>`.
- **Deploy all of the directory.** `paidia verify` fails for a file that is missing.
- **Read the licence of a language before you add it.** The list shows what a package states; whether its terms suit
  your site is yours to decide.
- **A site that bundles `dist/`** of the npm package has the notices of its own bundle to write, as for any
  other dependency: most bundlers have an option or a plugin for it. Whoever hosts `cdn/` has the texts in it.

## Content and configuration

A page's content may be written by others (Markdown from users, a CMS). So an element takes
its code, its language and a few harmless attributes from the content, and nothing that changes
what may run: `remote`, `base`, `storage`, `share`, `load`, the sandbox and the rest come
from the site's own script (`configure()`) or its own templates, never from Markdown. `upgrade()` enforces it with an allowlist of `data-pg-*` attributes
(`id`, `depends-on`, `markers`, `argv`, `inputs`, `title`, `label`, `tabs`, `editor`, `readonly`,
`autorun`, `wrap`): those whose `content` in `ATTRIBUTES` of `@paidia/core/data` names `upgrade`. A
`session`, which joins the environment of the site's own cells, and `notes`, which hides
code a run evaluates, come from a fence only where the site's build allows it (`allow`),
never from `upgrade()`.

## What stays in the reader's browser

For the page where a site says what it stores. It is all in the storage of the site's own origin, and Paidia
sends none of it anywhere and sets no cookie; a frame, where the code runs, reaches none of it.

| What | Where | When |
|---|---|---|
| the reader's settings, Vim keys and wrapped lines: `{"keymap":"vim","wrap":true}` | `localStorage`, the key `paidia:settings` | once they press one of the two controls, which a site has to name in `toolbar`; never with `configure({ rememberSettings: false })`, which makes a choice hold for its page alone |
| the tabs they chose in groups that share a name, the last 16 | `localStorage`, the key `paidia:tabs:<sync>` | once they press a tab of a `<paidia-tabs sync>`; never with `configure({ rememberSettings: false })` |
| their edited code, input and options, for each playground | where its `storage` says: `localStorage`, `sessionStorage` or the IndexedDB database `paidia`, under the page's address and `#<id>`, or `storage-key` | with `storage`, once they edit; Reset removes it, and so does an edit that gives the page's own code back |
| an edit that IndexedDB had no time to take as the page was left | `localStorage`, a key that starts with `paidia:leaving:` | with `storage="indexeddb"`; until that playground is opened next, or its program saved in another tab |

A page opened with `?pg-storage=off` in its address keeps and reads nothing.

## Forms and events

`<paidia-playground>` is form-associated: give it a `name` and a form submits the code
(`value`), with `reset`, `disabled` and `form` as a `<textarea>` has them. Before its code has
loaded the form gets the page's text. Events (`playground-change`, `input`, `change`, and the
rest in [elements.md](elements.md)) bubble, are composed, have lowercase dashed names and a
JSON detail, so any framework's event syntax can listen to them.

```html
<form method="post" action="/save">
  <paidia-playground name="code" language="python">
    <pre><code>print("hi")</code></pre>
  </paidia-playground>
  <button>Save</button>
</form>
```

## Pages that morph or swap their HTML

A morph (idiomorph, in htmx 4, Turbo 8, Datastar and others) makes the live DOM equal the HTML
the server sent, node by node. The elements keep the guarantees of
[elements.md](elements.md) ("For a page that produces HTML"):

- **Nothing to do for a written element.** Give each playground an `id`, so the morph matches the
  old element with the new one. The same HTML keeps the reader's edits and focus; new text in the
  markup is the site's new text, replaces the reader's, and is what Reset brings back; a new element or a clone starts from
  the page's text.
- **No `upgrade()` on a morphing page.** `upgrade()` wraps a `<pre>` the server did not write,
  so the next morph removes the wrapper, and the reader's edits with it. Write the element in
  the server's HTML instead. With `observe` (below) a morph that restores a plain block is
  upgraded again, from the page's text.
- **Keep an element out of the morph** when its HTML is not the server's to decide:
  `data-turbo-permanent` (Turbo), `hx-preserve` (htmx; needs an `id` in the response too),
  `data-ignore-morph` (Datastar), `wire:ignore` (Livewire), `phx-update="ignore"` (LiveView).

| Framework | Checked | Morph | Notes |
|---|---|---|---|
| htmx | 2.0.11, 4.0.2 (next), 2026-12-06 | htmx 4: `hx-swap="innerMorph"` or `outerMorph`, built in | an element in the new content is a new element: the elements need no extension. `hx-preserve` keeps a playground across a swap |
| Turbo | 8.0.23, 2026-12-06 | `<meta name="turbo-refresh-method" content="morph">` | `data-turbo-permanent` leaves an element unmorphed |
| Datastar | 1.0.5, 2026-12-06 | patching elements morphs | `data-ignore-morph` skips an element and its children |
| Phoenix LiveView | 1.2.15 (Phoenix 1.8.17), 2026-12-06 | the patch is a DOM morph | `phx-update="ignore"` for an element the server should not touch; an element with a hook needs a unique `id` |
| Livewire | 4.4.11, 2026-12-06 | morph | `wire:ignore` skips an element's contents |

Listening to `playground-change` from a server framework: a small script on the page copies the
value into a hidden field or posts it (`fetch`); or use the framework's own event binding where
it has one (`hx-trigger="playground-change"` in htmx, `data-on:playground-change` in Datastar).

## Docs generators

Each generator writes a fenced block as markup of its own. `upgrade()` reads the language from
the block's markup, on the `<code>`, the `<pre>` or the one or two `<div>`s around it, then
wraps the `<pre>`. Colouring the generator added is read as text. A playground needs the
language to be in the site's index.

| Generator | Checked | The block | Selector |
|---|---|---|---|
| Hugo | 0.170.0, 2026-12-06 | `<div class="highlight"><pre><code class="language-go" data-lang="go">` | the default |
| MkDocs | 1.6.1, 2026-12-06 | `<pre><code class="language-python">` | the default |
| MkDocs Material | 9.7.7 (pymdownx 11.0.2), 2026-12-06 | `<div class="language-python highlight"><pre><span></span><code>`, with `pygments_lang_class: true` in `pymdownx.highlight` | `div.highlight > pre` |
| Sphinx, MyST | 9.1.0, 5.1.0, 2026-12-06 | `<div class="highlight-python notranslate"><div class="highlight"><pre>`, no `<code>` | `div[class*='highlight-'] > .highlight > pre` |
| Jekyll | 4.4.1, 2026-12-06 | a fence: `<div class="language-python highlighter-rouge"><div class="highlight"><pre class="highlight"><code>`; a `highlight` tag: `<figure class="highlight"><pre><code class="language-ruby" data-lang="ruby">` | `div.highlighter-rouge pre` and the default |
| Zola | 0.23.6, 2026-12-06 | `<pre class="giallo"><code data-lang="python">` | `pre > code[data-lang]` |
| mdBook | 0.5.4, 2026-12-06 | `<pre><code class="language-python hljs">` | the default |
| Pandoc | 3.11, 2026-12-06 | `<div class="sourceCode"><pre class="sourceCode python"><code class="sourceCode python">` | `pre.sourceCode` |

The language is the first of these, on each node from the `<code>` outward: a class
`language-x`, `lang-x` or `highlight-x`; `data-lang` or `data-language`; the class beside
`sourceCode`. The aliases a language package lists apply.

Limits, from the generators' output:

- Line numbers written into the code's text (Hugo's `linenos=inline`, Sphinx's `:linenos:`, a
  span with a number in front of each line) become part of the code. Use a table layout
  (Hugo `linenos=table`) or CSS line numbers.
- Output with no language (Pandoc with highlighting off, a fence with none, Material without
  `pygments_lang_class`) has nothing to read. Give `upgrade()` the language:
  `upgrade("pre", { language: "python" })`, or write the element.
- A page's `<pre>` moves into the element, and the generator's wrapper `<div>` stays around it.
  Style the chrome (a copy button, a title bar) with the wrapper's own CSS, or hide it with
  `:has(> paidia-playground)`.

Alternatively write the element around the fence in the Markdown, where the generator allows
raw HTML: it works with no `upgrade()` and no selector.

**Instant navigation.** A theme that swaps the page's content without a reload (Material's
`navigation.instant`) adds blocks after the first pass. Pass `observe`: the script's `data-upgrade` does, and
`upgrade(selector, { observe: true, signal })` stops with the signal. Written elements work as
they are.

```js
const stop = new AbortController();
await upgrade("pre > code[class*='language-']", { observe: true, signal: stop.signal });
```

### With a fence's words

`upgrade()` sees the code and its language, and nothing else of the fence: a `solution` stays a block that
every reader sees. `paidia pages <site> <playgrounds>`, run after the generator, reads the fence's words too
where the generator keeps them, and writes what a Markdown plugin would
([fences.md](fences.md#what-a-plugin-writes)): each fence that says `playground` is one, with its `id`,
its marks and its code coloured, and the part fences before it (`setup`, `tests`, `stdin`, `hint`,
`solution`, `expected`) are in it. The other blocks stay the generator's. It then answers notes, computes
outputs and runs every playground ([building.md](building.md#a-built-sites-pages)). That runs the pages' code on your machine:
for pages of other people add `--no-execute` ([building.md](building.md#the-build-runs-your-pages-code)). Say where the site
serves the playgrounds with `--base`, if not at `/paidia/`, and which of the options that need the
site's word a fence may use with `--allow`, once for each, such as `--allow notes --allow toolbar`
([fences.md](fences.md#allow-and-defaults)). `--tab-groups Language` joins neighbouring fences with the word
`tab` into one group ([fences.md](fences.md#tabs)). A page gets the element's script tag, unless it has it; link
`element/static.css` in the generator's `<head>` yourself.

Tried with two generators (`checks.generators` builds a page with each):

**mdBook** (0.5.4) keeps the words of every fence. Write them as in [fences.md](fences.md), with these
differences:

- mdBook reads a comma as a space, in quotes too: write `{1} {3-5}` for `{1,3-5}`, and a title without one.
- `print.html` holds the playgrounds of all chapters: give each `id` once in the book, or turn that
  page off (`[output.html.print]`, `enable = false`).
- The search finds the text of every fence, a solution's too. Take a chapter out of it with
  `"chapter.md" = { enable = false }` under `[output.html.search.chapter]`.
- Around Rust code with no `fn main` mdBook writes one, and the playground shows it: write your own.
- The `<head>` is `theme/head.hbs`.

**Hugo** (0.172.3) drops the words, but gives attributes in braces to a render hook. Save this as
`layouts/_default/_markup/render-codeblock.html`; a fence without a class stays as Hugo draws it:

```go-html-template
{{- if .Attributes.class -}}
  {{- $words := slice -}}
  {{- range $name, $value := .Attributes -}}
    {{- $word := cond (eq $name "class") $value (printf "%s=%q" $name (string $value)) -}}
    {{- $words = $words | append $word -}}
  {{- end -}}
  <pre><code class="language-{{ .Type }}" data-meta="{{ delimit $words " " }}">{{ .Inner }}</code></pre>
{{- else -}}
  {{ (transform.HighlightCodeBlock .).Wrapped }}
{{- end -}}
```

A bare word of a fence is then a class, and the rest is as it was. Marks such as `{2}` cannot be written:

````md
```python {.solution}
print(6 * 7)
```

```python {.playground .precompute id=area title="Area"}
print(0)
```
````

## Server frameworks and headers

The sandbox frames need headers of their own, on their paths. A site on a host with a file
format uses `paidia headers <dir> --base /paidia/ --host <host>` ([hosts.md](hosts.md)). A framework that sets headers in code takes the same rules as data:

```sh
paidia headers dist/paidia --base /paidia/ --json > config/paidia-headers.json
```

The file is a list of `{ "path", "name", "value" }`: a `path` is exact, or ends in `*`
(a prefix). Apply the entries in the order the list gives them (general paths first, the frame
paths last), each one whose path matches the request:

- a string `value` **sets** the header (replaces the value; never appends);
- `"value": null` **removes** the header. A rule's removals come before its sets: the frame
  documents' `Content-Security-Policy` replaces the site's own, and with `--x-frame-options
  detach` an `X-Frame-Options: DENY` the site sends is removed from them.

| Framework | Checked | Where |
|---|---|---|
| Rails | 8.1.4.1, 2026-12-06 | a Rack middleware |
| Django | 6.1.4, 2026-12-06 | a middleware class |
| Phoenix | 1.8.17, 2026-12-06 | a plug in the endpoint |
| Laravel | 13.45.0, 2026-12-06 | a middleware |
| ASP.NET Core | 11.0, 2026-12-06 | a middleware in `Program.cs` |

```ruby
# Rails: config/application.rb, config.middleware.use PaidiaHeaders
class PaidiaHeaders
  RULES = JSON.parse(File.read(Rails.root.join("config/paidia-headers.json")))
  def initialize(app) = @app = app
  def call(env)
    status, headers, body = @app.call(env)
    RULES.each do |r|
      next unless File.fnmatch?(r["path"], env["PATH_INFO"])
      r["value"].nil? ? headers.delete(r["name"]) : headers[r["name"]] = r["value"]
    end
    [status, headers, body]
  end
end
```

```python
# Django: settings.MIDDLEWARE, last entry
import fnmatch, json
RULES = json.load(open(BASE_DIR / "config/paidia-headers.json"))

class PaidiaHeaders:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        for r in RULES:
            if fnmatch.fnmatchcase(request.path, r["path"]):
                if r["value"] is None:
                    response.headers.pop(r["name"], None)
                else:
                    response[r["name"]] = r["value"]
        return response
```

```elixir
# Phoenix: lib/my_app_web/paidia_headers.ex; `plug MyAppWeb.PaidiaHeaders` in the endpoint
defmodule MyAppWeb.PaidiaHeaders do
  import Plug.Conn
  @rules "config/paidia-headers.json" |> File.read!() |> Jason.decode!()

  def init(opts), do: opts

  def call(conn, _opts) do
    register_before_send(conn, fn conn ->
      Enum.reduce(@rules, conn, fn %{"path" => path, "name" => name, "value" => value}, conn ->
        prefix = String.trim_trailing(path, "*")
        matches = conn.request_path == path or (prefix != path and String.starts_with?(conn.request_path, prefix))
        cond do
          not matches -> conn
          is_nil(value) -> delete_resp_header(conn, String.downcase(name))
          true -> put_resp_header(conn, String.downcase(name), value)
        end
      end)
    end)
  end
end
```

```php
// Laravel: a middleware in the global stack
public function handle($request, Closure $next)
{
    $response = $next($request);
    foreach (json_decode(file_get_contents(config_path('paidia-headers.json')), true) as $r) {
        if (fnmatch($r['path'], '/'.ltrim($request->path(), '/'))) {
            if ($r['value'] === null) {
            $response->headers->remove($r['name']);
        } else {
            $response->headers->set($r['name'], $r['value']);
        }
        }
    }
    return $response;
}
```

```csharp
// ASP.NET Core: Program.cs, before the static files
var rules = JsonSerializer.Deserialize<List<Rule>>(File.ReadAllText("paidia-headers.json"))!;
app.Use(async (context, next) =>
{
    context.Response.OnStarting(() =>
    {
        foreach (var r in rules)
            if (Matches(r.Path, context.Request.Path.Value!))
            {
                if (r.Value is null) context.Response.Headers.Remove(r.Name);
                else context.Response.Headers[r.Name] = r.Value;
            }
        return Task.CompletedTask;
    });
    await next();
});
record Rule(string Path, string Name, string? Value);
static bool Matches(string pattern, string path) =>
    pattern.EndsWith('*') ? path.StartsWith(pattern[..^1], StringComparison.Ordinal) : path == pattern;
```

The JSON keys are `path`, `name` and `value`; configure the deserializer to ignore case.
After a deploy, run `paidia verify <site-dir> --base <base> --online <origin>`: it asks the server for
each frame document and checks the headers it answers ([hosts.md](hosts.md#the-live-site)).

## Front ends in other languages

The elements are custom elements: a front end that can write a tag, set an attribute or a
property and listen to an event can use them. Load the script (above) in the page shell, then:

| Front end | Checked | Use |
|---|---|---|
| Leptos | 0.8.23, 2026-12-06 | `view! { <paidia-playground language="python" attr:name="code"> … }`; the event: `ev::Custom::new("playground-change")` with `.on(…)` |
| Dioxus | 0.7.10, 2026-12-06 | `rsx! { paidia-playground { language: "python" } }`; listen with a `web_sys` `EventListener` on the element (`onmounted`), the event is not one of Dioxus's own |
| Yew | 0.23.0, 2026-12-06 | `html! { <paidia-playground language="python" /> }`; listen with `gloo::events::EventListener` on a `NodeRef` |
| Blazor | .NET 11.0 (10.0 LTS), 2026-12-06 | `<paidia-playground language="python" />` in a component; the event: `blazor.registerCustomEventType('playground-change', { createEventArgs: e => ({ value: e.detail.code }) })` in a JavaScript initializer, an `[EventHandler("onplayground-change", typeof(PlaygroundChangeArgs))]` class named `EventHandlers`, and `@onplayground-change="…"` on the element. The event bubbles, which Blazor needs |
| Elm | 0.19, 2026-12-06 | `Html.node "paidia-playground" [ Html.Attributes.attribute "language" "python" ] []`; the event: `Html.Events.on "playground-change" decoder` |

Blazor, Leptos and Yew re-render from their own tree: write the code as the element's text once
and bind later changes through the `value` property. A write of the text that is there changes nothing. A
front end that writes back what the event told it, and later than the event (Blazor on a server), writes
only a text that the event did not tell: an earlier one takes away what the reader typed since.

Dioxus, Yew and Elm are listed with the syntax of their current docs; their event hooks have no
typed support for these events, so a listener on the element is the portable way.
