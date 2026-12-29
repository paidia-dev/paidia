# Changes

## 1.2.0

This release lets pages and languages show more, and it closes a security hole. No setting was renamed or removed.

- **A page that needs no server.** `paidia pack` writes Paidia and the languages you choose into a folder that opens from a disk, or into one HTML file ([docs/offline.md](https://github.com/paidia-dev/paidia/blob/v1.2.0/docs/offline.md)).
- **Text and pictures that point at code.** A phrase of your text marks its lines while the reader points at it ([docs/playgrounds.md](https://github.com/paidia-dev/paidia/blob/v1.2.0/docs/playgrounds.md#words-of-the-text-that-point-at-code)). So does a part of a diagram, where the language says what belongs to it ([docs/guide.md](https://github.com/paidia-dev/paidia/blob/v1.2.0/docs/guide.md#images)).
- **Playgrounds that work together.** A page can use the stylesheet of one playground, and a program can read the rows that a query in another one gives ([docs/playgrounds.md](https://github.com/paidia-dev/paidia/blob/v1.2.0/docs/playgrounds.md#a-file-that-another-playground-makes)).
- **New outputs for a language.** A [sound](https://github.com/paidia-dev/paidia/blob/v1.2.0/docs/guide.md#sounds), whose words are marked as they are said, and the [state of a program](https://github.com/paidia-dev/paidia/blob/v1.2.0/docs/guide.md#the-steps-of-a-run) at each step: its registers, stack or variables.
- **Values that the reader sets.** A language declares parameters, such as a seed or a number of runs, and the page shows a field for each ([docs/playgrounds.md](https://github.com/paidia-dev/paidia/blob/v1.2.0/docs/playgrounds.md#parameters-that-stand-in-no-code)).
- **Symbols typed by name.** A language with symbols that no keyboard has lets the reader write `\to` for `→` ([docs/guide.md](https://github.com/paidia-dev/paidia/blob/v1.2.0/docs/guide.md#symbols-by-name)).

**The security hole** concerns you if both are true: your site uses a language package from a directory that is neither the elements' own nor listed in `configure({ sources })`, and one of your playgrounds builds on a playground of that language with `depends-on`. The code of an example from that package could then run in yours as if the site had written it: with `autorun` without a press, and with the network if you had allowed it. Update such a site now.

### Sites

#### Features

- The property `args` of a playground keeps the parameters that the page gives an output, such as a seed: every run has them, also one that the reader starts, and a result of other parameters says that it may be out of date ([docs/playgrounds.md](https://github.com/paidia-dev/paidia/blob/v1.2.0/docs/playgrounds.md#parameters-that-stand-in-no-code)).
- `args` also says which value of an option a playground begins with, such as a dialect, below the reader's own choice. A page without a script gives it as JSON: `<template data-args>{ "run": { "dialect": "british" } }</template>` ([docs/playgrounds.md](https://github.com/paidia-dev/paidia/blob/v1.2.0/docs/playgrounds.md#parameters-that-stand-in-no-code)).
- `paidia site --compact` (Nix: `compact = true`) stores the languages' files compressed, and the page unpacks them. Sixty languages take 350 MB in place of 940 MB. Use it where a host limits the size of a site, such as GitHub Pages with 1 GB, or compresses nothing, such as an object store ([docs/hosts.md](https://github.com/paidia-dev/paidia/blob/v1.2.0/docs/hosts.md#the-size-of-a-site)).
- A control of your own hears that the reader points at its `<paidia-control>`: `point(pg, on)` of its definition ([docs/model.md](https://github.com/paidia-dev/paidia/blob/v1.2.0/docs/model.md#a-control)).
- Vercel and Firebase Hosting are hosts of `paidia headers` and `paidia verify`: `paidia headers dist/paidia --base /paidia/ --host vercel --into vercel.json` joins the header rules into the site's own file, and `verify`, the Astro and Vite integrations and `lib.checkSite` say when that file is out of date ([docs/hosts.md](https://github.com/paidia-dev/paidia/blob/v1.2.0/docs/hosts.md#vercel-and-firebase-hosting)).
- Pointing at an inlay hint shows what the language server says of it, and Ctrl (⌘ on a Mac) with a click goes to the definition of the type or name in it. F12 does so at the name before the hint.
- A file beside the code can be the program of another playground (`<template data-file="card.css" data-from="style">`), or what it shows (`data-output="run"`), such as the rows of a query for a program that reads them ([docs/playgrounds.md](https://github.com/paidia-dev/paidia/blob/v1.2.0/docs/playgrounds.md#a-file-that-another-playground-makes)).
- A playground with `live="run"` also runs again once a playground that it `depends-on` has changed and run. Until now it was only marked as out of date.
- `mark()` and `link()` of `feature("marks")` take the notation of `markers` too (`"{2-3}"`), count the lines of the page's own text whatever the reader has edited, and draw with `editor="plain"` and `"none"` as well. `scroll: "always"` also scrolls where no editor is yet. `snapshot.original` is the page's text ([docs/model.md](https://github.com/paidia-dev/paidia/blob/v1.2.0/docs/model.md#a-smaller-bundle-only-the-features-you-name)).
- A phrase of your text can point at code: `<paidia-control for="p" name="mark" markers="{2-3}"><button type="button">the loop</button></paidia-control>` marks those lines while the reader points at it, and a press goes there and keeps the mark ([docs/playgrounds.md](https://github.com/paidia-dev/paidia/blob/v1.2.0/docs/playgrounds.md#words-of-the-text-that-point-at-code)).
- With `inputs`, an option of eight values or more is a list that opens, in place of several lines of radios. Its part is `option`, as that of the radios.
- `paidia pack` writes Paidia and chosen languages for a page that has no server: as a folder whose one script a page loads from a disk, as a single HTML file with everything in it, or with `--module` as a module for the bundler of a desktop app or a site ([docs/offline.md](https://github.com/paidia-dev/paidia/blob/v1.2.0/docs/offline.md)). `paidia verify` checks the finished page.
- With `inputs`, a playground also shows a field for each parameter that its language declares. The field begins with your page's value (`args`), and what the reader sets there goes before it ([docs/playgrounds.md](https://github.com/paidia-dev/paidia/blob/v1.2.0/docs/playgrounds.md#parameters-that-stand-in-no-code)).
- A source of `configure({ sources })` may give its files itself: `fetch`, a function with the shape of the platform's, is called for every file of that directory. It serves files behind a login, in a cache of yours or in the page, and each is checked by its hash as before ([docs/sandbox.md](https://github.com/paidia-dev/paidia/blob/v1.2.0/docs/sandbox.md#where-packages-come-from)).
- The menu of examples also has those with files, hidden code, tests or arguments, and opens each with all of that; the store and a share link name the example. A menu of your own takes `offered()`, `onOffered()` and `open(id)` of `feature("examples")` ([docs/playgrounds.md](https://github.com/paidia-dev/paidia/blob/v1.2.0/docs/playgrounds.md#the-menu-of-examples)). An editor of your own that has an undo gives back the `note` of a step ([docs/model.md](https://github.com/paidia-dev/paidia/blob/v1.2.0/docs/model.md#an-editor-of-your-own)).

#### Fixes

- A playground whose page chose a variant (`variant="1"`) no longer says "JavaScript fallback" beside Run.
- A problem that both the run and the editor report is shown once, also where the two break its lines differently.
- With `storage`, the browser's Back brings the reader's own program. Before, the text of an example that was open when they left took its place, and was kept as theirs.
- In the row of input fields a checkbox is level with the fields beside it, and at their left edge on a phone.
- The input fields of an output have some space below their names, and radios, lists, numbers and checkboxes take only the width they need, so several stand side by side, also on a phone.
- A playground that builds on another one with `depends-on` now counts as foreign if that one's language package is foreign: one from a directory that is neither the elements' own nor listed in `configure({ sources })`. Before, the code of an example that the reader opened there passed for the reader's own, and your playground ran it like the page's code: also from a script or by `autorun`, without a press for it, and with the network or the other permissions that your `sandbox` setting grants. This concerned only sites that use such a package beside their own.
- A playground with `storage` shows what the store holds when the page is opened again: with Back, and in Firefox with a reload too. Before, the browser put the text in it that was there when the reader left. That hid what they had written since on another computer, and a program that you had corrected on your page meanwhile was kept as the reader's own in its old form.
- A formula is drawn with a mathematical font wherever the reader's system has one, with brackets and sums of the right height, and its letters are as high as the text beside it. The new token `--pg-font-math` names a font of your own ([docs/styling.md](https://github.com/paidia-dev/paidia/blob/v1.2.0/docs/styling.md#a-font-for-formulas)).
- A page that takes away a playground whose output shows a graph no longer gets an error on the console ("Could not resolve relative length").
- The card that opens at the pointer, and the one with a function's parameters, have room between their edge and their text.
- A press on a button inside an output leaves the keyboard's focus in the output, on the same action or the next one. It went to Run ([docs/accessibility.md](https://github.com/paidia-dev/paidia/blob/v1.2.0/docs/accessibility.md#243-focus-order-a)).
- With `live="none"` no output follows the code any more, also one that a `<paidia-output>` shows elsewhere on the page. It says that it may be out of date.
- A package that gives thousands of problems for one place no longer crashes the reader's tab. At most 100 of them are marked over each other in the code; the list of problems has all.
- A new `setup` or `prelude` (`update()`) reaches the editor in place: the reader keeps their Undo, the cursor and where they scrolled to.
- In Vue, Svelte and Solid a change within an object or a list that a component was given (`files[0].text = "…"`) reaches the playground, like a new object.
- What a reader types into the fields of a playground (`inputs`) holds for each output that takes the same, such as Output, Registers and Memory. They had to type an input again under each ([docs/playgrounds.md](https://github.com/paidia-dev/paidia/blob/v1.2.0/docs/playgrounds.md#input)).
- With `session` and `depends-on`, a run first runs the cells that it builds on. Stop, `runTimeoutMs`, Reset and taking the playground off the page now end such a cell's run too. Before, they had no effect until that cell was done. Runs that wait for the same cell share one run of it, which ends with the last of them. When the reader stops the cell itself, these runs end and say so; before, they ran its code all the same.
- Download below a file in a stored result (`<paidia-output>` with `items` or `snapshot`) works on a page that has no playground too. There a press did nothing.
- In Safari a playground runs in a Svelte app that the browser draws with no server behind it. Before, only its code stood there, with no Run button and no word on the console. The same held for a `<paidia-playground>` in a template of Solid, or of another framework that copies its templates with `document.importNode()`.
- With `storage`, Undo stays within the program that is open. Before, Ctrl+Z after another example was chosen, or another key opened (`openKey()`), could write parts of the program before into the new one, and the store kept them. An editor of your own that has an undo needs `clearHistory` for it ([docs/model.md](https://github.com/paidia-dev/paidia/blob/v1.2.0/docs/model.md#an-editor-of-your-own)).

### Language packages

#### Features

- `editor.abbreviations` in a manifest names a table of symbols that the reader types by name: `\to` becomes `→`, with a list of all symbols after the `\` and the way to type one under the pointer ([docs/guide.md](https://github.com/paidia-dev/paidia/blob/v1.2.0/docs/guide.md#symbols-by-name)).
- The parts of a picture can lead to the code: `areas` on an SVG, PNG, JPEG or WebP item says where a node lies in the drawing and which places of the text it shows. The reader points at it, or puts the cursor in the text, and sees the other marked; a press goes there. A package no longer draws its picture again to show where the cursor is ([docs/guide.md](https://github.com/paidia-dev/paidia/blob/v1.2.0/docs/guide.md#images)).
- An example's `fails` names the outputs of Run that end with an error where the others do not, so a program that compiles and then fails can be an example: `"fails": ["run"]` ([docs/guide.md](https://github.com/paidia-dev/paidia/blob/v1.2.0/docs/guide.md#examples)).
- A page's menu opens your examples with their files, hidden parts, tests, input and arguments, once the package is built with this version: `assemble` writes the hashes that a page needs for it. The store and a share link keep the name of such an example, so do not rename one without need. `assemble` refuses two such examples of one name.
- The editor shows the `tooltip` of an inlay hint and of the parts of its label, and goes to a part's `location` ([docs/protocol.md](https://github.com/paidia-dev/paidia/blob/v1.2.0/docs/protocol.md)). Send them with the hint: they are not resolved later.
- An item may say the language of its words with `lang` (`"lang": "fr"`), where it is not the page's. A screen reader then reads its text, cells, labels, messages and buttons in the right voice, in the static copy too ([docs/protocol.md](https://github.com/paidia-dev/paidia/blob/v1.2.0/docs/protocol.md#the-language-of-an-items-words)).
- `editor.wrap: true` in a manifest wraps the long lines of a language that is mostly prose, unless the page or the reader says otherwise ([docs/guide.md](https://github.com/paidia-dev/paidia/blob/v1.2.0/docs/guide.md#long-lines)).
- `editor.lineNumbers: false` in a manifest leaves out the editor's line numbers, for a text that has numbers of its own or that nobody reads by its lines ([docs/guide.md](https://github.com/paidia-dev/paidia/blob/v1.2.0/docs/guide.md#line-numbers)).
- A problem that has to do with a second place, such as the first of two declarations, now leads there: in its tooltip, and in the list of problems (Ctrl/⌘+Shift+M). A language server says it with LSP's `relatedInformation`; the page takes it from 1.2 on ([docs/protocol.md](https://github.com/paidia-dev/paidia/blob/v1.2.0/docs/protocol.md#diagnostics)).
- An output can declare parameters (`params`): a number with its bounds, a switch or a text, each with a default. A page sets them, or the reader in a field. The host checks each value before the worker gets it ([docs/guide.md](https://github.com/paidia-dev/paidia/blob/v1.2.0/docs/guide.md#parameters)).
- A language server can check the code by what the reader chose, such as a dialect. The manifest says `readsSettings: true`, and the document that `serve()` gives to `diagnose` and the others has `settings`, the options and parameters of each output. The code is checked again when one changes ([docs/guide.md](https://github.com/paidia-dev/paidia/blob/v1.2.0/docs/guide.md#the-editor-and-the-readers-choices)).
- An output can hold a sound: a tune that a program made, a recording, spoken words (`audio/wav`). The page draws Play, a slider and the time, and nothing sounds before the reader's press. With cues, the words that are said and the place in the code that is heard are marked while it plays, and a press on either goes there ([docs/guide.md](https://github.com/paidia-dev/paidia/blob/v1.2.0/docs/guide.md#sounds)).
- An output can show the state of a program: registers and a stack, or variables, as named values in groups (`application/vnd.playground.state+json`). What has just changed stands out, with the value before. In the steps of a run the reader sees the whole state at each step ([docs/guide.md](https://github.com/paidia-dev/paidia/blob/v1.2.0/docs/guide.md#the-steps-of-a-run)).
- A table's column of numbers stands at the right, also where each has the same unit (`12.50 EUR`), so its digits line up; it sorts by size. Dates and other short values are no longer broken over two lines, and long texts keep some words to a line where the table scrolls. Packages that pad their numbers with spaces need not.

#### Fixes

- A manifest's `extensions` may have an underscore, as in `.catala_en`. A page on an older Paidia refuses such a package.
- The columns of a table in a formula stand where its `columnalign` puts them, so equations line up at their sign and cases begin at the left. Every cell was centred ([docs/protocol.md](https://github.com/paidia-dev/paidia/blob/v1.2.0/docs/protocol.md)).

### Operators

#### Features

- `paidia engines --compact` (Nix: `lib.compactPackage`) writes the engines for a site that is built with `paidia site --compact`. A remote has to hold the same form of a language as the site ([docs/remote.md](https://github.com/paidia-dev/paidia/blob/v1.2.0/docs/remote.md)).

## 1.1.0

### Sites

#### Features

- `state.awaitsEngine` says that a playground waits for its engine, for buttons of your own ([docs/model.md](https://github.com/paidia-dev/paidia/blob/v1.1.0/docs/model.md)).
- `--pg-tab-height` and `--pg-output-min-height` set the least height of a tab and of an output, before the playground's script and after it. A file beside the code is the part `note-file` ([docs/styling.md](https://github.com/paidia-dev/paidia/blob/v1.1.0/docs/styling.md)).

#### Fixes

- `precompute` also computes an output on demand that the playground's `tabs` name, such as the steps of a MIPS program. One that needs a place in the code still waits for the reader.
- An output that follows the code is computed again when the reader chooses another of its options. Before, the old result stayed until the next edit.
- Less moves while a page loads. The static view shows the output that `tabs` names first, keeps the place of an SVG and of files beside the code, and keeps none for the outputs of `tabs="none"`. A size that your styles give a tab or an output through `::part()` also holds while the language's package loads. The copy of a graph that a build wrote stays until the graph is drawn.
- A press of Run shows activity only in its own playground. Before, every playground of the same language showed the ring and a disabled Run until the engine they share was ready. A press in another one meanwhile waits for the same start.
- In a narrow toolbar a language's name of up to twelve letters is whole or not shown, where it was cut to "Pyth…".

## 1.0.0

Paidia puts code playgrounds on a page: an editor with language-server support, a Run button, and outputs such as what the program prints, a tree or a graph. The code runs in the reader's browser.

**To try it**, with a web server, and Node.js on the machine that builds the site: install the framework and a language, and write the directory that your site serves (`public/` stands for what it serves at `/`).

```sh
npm install @paidia/core @paidia/lang-python
npx paidia site public/paidia --base /paidia/ node_modules/@paidia/lang-python
```

Then, on a page:

```html
<link rel="stylesheet" href="/paidia/element/static.css">
<script type="module" src="/paidia/element/define.js"></script>

<paidia-playground language="python">
  <pre><code>print([n * n for n in range(6)])</code></pre>
</paidia-playground>
```

[docs/sites.md](https://github.com/paidia-dev/paidia/blob/v1.0.0/docs/sites.md#install) goes on from here: the headers your server sends, and the other roads (a course, a framework, Nix, a CDN).

**What there is**

- An element for any page, [wrappers](https://github.com/paidia-dev/paidia/blob/v1.0.0/docs/frameworks.md) for React, Preact, Vue, Svelte, Solid and Angular, an Astro integration, and plugins that make a playground of [a Markdown fence](https://github.com/paidia-dev/paidia/blob/v1.0.0/docs/fences.md).
- More than sixty [languages](https://github.com/paidia-dev/languages#languages), each a package of its own. One of yours is a manifest, a grammar and a worker: [docs/guide.md](https://github.com/paidia-dev/paidia/blob/v1.0.0/docs/guide.md).
- [A sandbox](https://github.com/paidia-dev/paidia/blob/v1.0.0/docs/sandbox.md): by default a program has no network, no storage and no way to the page around it. It starts when the reader presses Run, unless your page marks the playground `autorun`.

**What it does not do**

- It has no server that runs code for you. A language that no browser can run needs [one of your own](https://github.com/paidia-dev/paidia/blob/v1.0.0/docs/remote.md).
- It does not make every language small: an engine can be many megabytes. The button that downloads it says how many.
- It does not run every language in every browser: [docs/browsers.md](https://github.com/paidia-dev/paidia/blob/v1.0.0/docs/browsers.md) says what differs.
- It does not meet every criterion of WCAG 2.2, and no test uses a screen reader: [docs/accessibility.md](https://github.com/paidia-dev/paidia/blob/v1.0.0/docs/accessibility.md) has the list.

The licence is MIT OR Apache-2.0, but AGPL-3.0-or-later for the server, `@paidia/remote`.

**If you used `playgrounds` 0.x:** the packages, the elements and the command have other names now, the old ones no longer work, and the licence is another. [docs/migrating.md](https://github.com/paidia-dev/paidia/blob/v1.0.0-rc.1/docs/migrating.md) leads from the old names to the new, and [the notes of `1.0.0-rc.1`](https://github.com/paidia-dev/paidia/blob/v1.0.0-rc.1/CHANGES.md) list every change since 0.5.0.
