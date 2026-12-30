# Changes

## 1.3.0

This release draws what programs do: a processor's registers and stack at each step, and the waves of a sound. No setting was renamed or removed.

- **Registers and memory you can see.** The steps of a program can be a drawing: registers as boxes, a vector or an array as a row of them, the stack as places on each other, and arrows to what is pointed at ([docs/playgrounds.md](https://github.com/paidia-dev/paidia/blob/v1.3.0/docs/playgrounds.md#the-steps-of-a-run)). For a language of your own it is one line of the package's description ([docs/guide.md](https://github.com/paidia-dev/paidia/blob/v1.3.0/docs/guide.md#the-steps-of-a-run)).
- **Sounds you can see.** A sound shows its wave, with a line that glides along it, and one wave for each instrument or speaker ([docs/playgrounds.md](https://github.com/paidia-dev/paidia/blob/v1.3.0/docs/playgrounds.md#sounds)).
- **Links that change a playground.** A link in your text puts another program into a playground of the page. What the reader has written stays ([docs/playgrounds.md](https://github.com/paidia-dev/paidia/blob/v1.3.0/docs/playgrounds.md#share-the-readers-code)).
- **Pages that stay still.** What is below a playground no longer moves when it loads and runs, because a page keeps the room of its tabs, input fields and outputs from the start ([docs/styling.md](https://github.com/paidia-dev/paidia/blob/v1.3.0/docs/styling.md#a-place-for-the-input-fields)).
- **Clearer graphs.** Edges are round and keep clear of their labels, a path or a state can stand out, edges may have no arrows, and a tree keeps the order of its branches ([docs/protocol.md](https://github.com/paidia-dev/paidia/blob/v1.3.0/docs/protocol.md#trees-and-graphs)).
- **Symbols found by what they do.** Type `take` to find `↑`: the list says what each symbol is called ([docs/guide.md](https://github.com/paidia-dev/paidia/blob/v1.3.0/docs/guide.md#symbols-by-name)).

### Sites

#### Features

- `<Playground>` of `@paidia/astro` takes the outputs' settings (`args={{ run: { seed: 7 } }}`) and all attributes of the element but `base`, such as `variant`, `name`, `load` and `run-timeout`. `inputs` needs no value there, as in HTML ([docs/frameworks.md](https://github.com/paidia-dev/paidia/blob/v1.3.0/docs/frameworks.md#the-astro-component)).
- The framed embed can be light or dark as your page is, whatever the reader's system says: give the iframe the CSS property `color-scheme`, and the frame follows it, now in Safari too, also when it changes. Where a platform takes no CSS, write `&color-scheme=light` in the address (`docs/framed-embed.md`).
- `<Playground>` of `@paidia/astro` and `renderStatic` take the files beside the code (`files`), each a text or what another playground of the page makes ([docs/playgrounds.md](https://github.com/paidia-dev/paidia/blob/v1.3.0/docs/playgrounds.md#files-beside-the-code)).
- `--pg-input-min-height` keeps the place of the input fields (`inputs`) from the first paint, so that nothing below them moves when they come. Set it to the height that they have on your page ([docs/styling.md](https://github.com/paidia-dev/paidia/blob/v1.3.0/docs/styling.md#a-place-for-the-input-fields)). The fields also come sooner: their code loads beside the package, not after it.
- A share link on the page itself opens at once: with `<a href="#pg.lesson-1=…">Try it with a loop</a>` your text can put another program into the playground `lesson-1`, which has `share`. As with every link, it runs only when the reader presses Run. What the reader wrote stays, and a line below the code says that the link opens once they reload the page (`state.linkWaits`). Before, such a link did nothing until the page was reloaded ([docs/playgrounds.md](https://github.com/paidia-dev/paidia/blob/v1.3.0/docs/playgrounds.md#share-the-readers-code)).
- `view="wave"` on a `<paidia-output>` shows sounds as their waves, also those that your page gives it (`items`, a stored `snapshot`) and those of a language that offers no waveform by itself. `view="cells"` draws the state of a program as memory cells in the same way ([docs/playgrounds.md](https://github.com/paidia-dev/paidia/blob/v1.3.0/docs/playgrounds.md#sounds)).
- `configure({ remotes })` takes paths of your own site: `{ url: "/remote/", ticket: "/ticket" }`. The page asks for a ticket there before each connection, and the console says what was wrong with the answer. A function for `ticket` works as before, and is still the way to a backend on another origin ([docs/sandbox.md](https://github.com/paidia-dev/paidia/blob/v1.3.0/docs/sandbox.md#running-on-a-remote)).
- The edges of a graph are round at their corners, and their labels stand beside them instead of on them.
- The wave of a sound can be one for each of its tracks, where the package tells them: the instruments of a tune, or two speakers. They stand in rows with their names, or in layers on top of each other with `--pg-wave-tracks: layers`. The colours follow your theme (`docs/styling.md`).
- A sound can show its wave, beside its player or alone: Play, the wave with the place gliding along it, and the time. Name it where a package declares it, `output="tune tune.wave"`. Tokens set its height, its shape (a smooth curve, bars or steps), its fill and outline, the line and an axis of time (`docs/styling.md`).
- A package can offer the steps of a program as a drawing beside the list: registers and variables as boxes, a vector or an array as a row of boxes, the stack as places on each other, with arrows at what is pointed at. It is a part of the output, which a page places by its name, `<paidia-output for="p1" output="steps.diagram">`, or gets as a tab where the package makes it one. Two views of the same steps, such as this one and the list, now always show the same step (`docs/playgrounds.md`, "The steps of a run"). The words beside what the drawing leaves out are the message `stateUnused`, and the word of that name for `itemsToHtml`, which draws the cells with `view: "cells"`.

#### Fixes

- An output on demand that only a `<paidia-output for>` names is computed when the site is built, like one that the playground's `tabs` name ([docs/building.md](https://github.com/paidia-dev/paidia/blob/v1.3.0/docs/building.md)).
- `paidia pages` and the Astro integration run a playground with the attribute `variant` by the variants that it leaves. Before, an output computed in the build could come from another variant than the reader's ([docs/building.md](https://github.com/paidia-dev/paidia/blob/v1.3.0/docs/building.md#when-something-is-wrong)).
- A page no longer moves when the playground draws the state of a program, or code whose parts lead to a source, over the copy that a build wrote: the copy has the same columns and lines.
- A program whose `fetch` is refused reads that it has no network. The message said that a worker fetches only its own files, which tells a reader nothing.
- What the reader typed and chose in the input fields (`inputs`) stays when a change of the page makes a new playground in the same element, such as another `variant` or more than 30 seconds out of the page. Before, the fields were empty again, and with `storage` the page then asked the reader which of two versions of their program to keep.
- The size and the button of a file that a program offers are as large as the other words and buttons around an output. They were an eighth smaller.
- The button that saves a graph as an SVG file stands beside a graph that leaves room for it, no longer in a row of its own. A graph wider than the screen opens at its first node and not at a corner that may be empty.
- `--pg-output-min-height` also holds the place of several outputs that a playground or a `<paidia-output>` shows together. The first result of a run took the place away, and what is below moved up and down as the others came ([docs/styling.md](https://github.com/paidia-dev/paidia/blob/v1.3.0/docs/styling.md)).
- What belongs to an item of an output stands as far from its neighbours as the items do: a note below a picture or a tree, the line after the steps of a run, an item's buttons, the detail of a term. Below the last of them there is no more space than below any other output; there was twice as much under goals and under a graph.
- A program that prints a line at a time takes about a fifth less time to draw. Since 1.2.0 the page made the box of the buttons for each line, which has none.
- A `<paidia-output for="…">` has its place from the first paint, with its toolbar where it has `controls`, if the page links `static.css`. It took none before its script had loaded, and then pushed down what is below it ([docs/playgrounds.md](https://github.com/paidia-dev/paidia/blob/v1.3.0/docs/playgrounds.md)).
- On a page that reads from right to left, a value of a program stands as the program wrote it: `-5` was drawn as `5-` and `[1, 2, 3]` as `[3 ,2 ,1]` in tables, trees, the state of a program, and the names and messages of tests, steps and problems. A table begins at the edge of its output there, as everything else does.
- A pane without padding (`chrome="none"`) no longer scrolls by one pixel when a graph comes last in it.
- Every colour that a program prints is drawn: a colour of the 256 or of red, green and blue as the nearest of the 16 that the theme has, and the ground behind a text, also when it is inverse. Words on a coloured ground keep the page's own colour, so that they can be read. Before, only letters in one of the 16 had a colour ([docs/protocol.md](https://github.com/paidia-dev/paidia/blob/v1.3.0/docs/protocol.md)).
- Several quick presses of Step, or of Step back, are as many steps. Until now a press while the prover still worked on the one before it was lost.
- On a phone the page no longer moves by a line when a playground with a long table or a file for the reader has loaded: the copy that a build wrote keeps the room of their buttons. If you give `renderStatic` or `itemsToHtml` its `words` in your page's language, add `tablePrevious`, `tableNext` and `download`, as in the catalogues.
- A name has the colour that the language server gives it, also where the language's grammar has one for it. So a type looks the same where it is declared and where it is used.
- A problem whose message begins with its severity, such as OCaml's "Warning 8: …", is no longer shown as "Warning: Warning 8: …".
- The slider of a sound glides while it plays. Before, it went on in steps, of some 6 pixels in a wide column.
- The state of a program (registers, memory) gives long names, such as an address with its label, wider columns, so that a value beside one is no longer broken in the middle. Its headings have the font of your page.
- The items of a step of a run look as they do in any output: as large and as far apart. They were an eighth smaller, and a drawing touched the words below it when the steps came last in their output. The buttons and words around a step have the font of your page, no longer that of code.
- The first press of Step in a proof that has hidden lines or earlier cells before it goes to the first sentence on show. Before, that press changed nothing the reader could see, and `paidia pages` recorded only the start of such a proof.
- A symbol typed by its name right after a number, such as `2\to`, now takes the name's place.
- On a phone the page no longer moves by a line when the tabs of a playground with many outputs take a second row: a page made by the Markdown plugins, the Astro integration or `renderStatic` with `declared` keeps that room from the start.
- `data-pg-wrap="false"` on a block that `upgrade()` turns into a playground also holds against a language that wraps its long lines of its own accord. Until now such a block wrapped all the same ([docs/playgrounds.md](https://github.com/paidia-dev/paidia/blob/v1.3.0/docs/playgrounds.md)).
- An arrow such as `->` in coloured code stays whole where a long line wraps. Browsers put its `-` at the end of a row and its `>` on the next one.
- The words and buttons around code have one size and the font of your page. An item's buttons were too large. "No goals.", the time of a sound, the rows above a drawing and the line of the hidden code were an eighth smaller than the rest, some of them in the font of code.

### Language packages

#### Features

- The `label` of a picture's area shows as a tooltip when the reader points at the area. Until now only a screen reader read it, so look whether yours say something to a reader who sees the picture ([docs/guide.md](https://github.com/paidia-dev/paidia/blob/v1.3.0/docs/guide.md#images)).
- A graph can be one whose edges have no arrows (`directed: false`), and a node or an edge can stand out (`strong: true`): a map of neighbours, the shortest path in a network, the state that a machine is in.
- A group of outputs can show a part with a `view`, so that the wave of a sound is there before a page names it: `"shows": ["tune", "tune.wave"]` (`docs/guide.md`, "Outputs, parts and groups"). A page with an older version leaves such a group out and gives each output its tab.
- The name at a resting cursor is marked wherever the document says it, also for a language server that answers `textDocument/references` and has no `documentHighlight`.
- A part of an output can have a `view`, which draws its items in another way: `view: "wave"` shows a sound as its wave (`docs/guide.md`, "Sounds"). The worker sends nothing for it. An older page leaves such a part out.
- A package's own renderer may compile WebAssembly: it declares `policy: "wasm"` beside its `module`. It runs only on a site that lets the package draw (`sandbox.renderers`), in a frame of its own that allows this and nothing else. The default sandbox is unchanged ([docs/protocol.md](https://github.com/paidia-dev/paidia/blob/v1.3.0/docs/protocol.md#54-renderers-of-your-own), [docs/sandbox.md](https://github.com/paidia-dev/paidia/blob/v1.3.0/docs/sandbox.md#renderers)).
- A sound can tell the tracks that it mixes, and a page draws a wave for each. Give `soundItem` of `@paidia/worker` their samples, and a name for each that has one: `soundItem(wav, alt, { cues, tracks })` (`docs/guide.md`, "Sounds"). A list of cues alone works as before, and an older page plays the sound without the tracks.
- A table of symbols (`editor.abbreviations`) can now serve the keys of an array language. It may have the space alone as a name, `{ " ": "‿" }`, and a symbol may say what it is called, `{ "r": { "symbol": "↑", "title": "Take, Prefixes" } }`: the list shows that, and Ctrl+Space after `take` finds the symbol. An older version refuses such a table as a whole, so a package with one needs this version ([docs/guide.md](https://github.com/paidia-dev/paidia/blob/v1.3.0/docs/guide.md#symbols-by-name)).
- `startPackage(dir, { kinds: ["text/plain", "text/x-ansi"] })` runs a package as on an older page, one that can show only those kinds of items. A run then rejects once it gives an item of another kind that has no `text`, since such a page refuses it ([docs/guide.md](https://github.com/paidia-dev/paidia/blob/v1.3.0/docs/guide.md#a-languages-own-checks)).
- A program's state can be drawn as memory cells: registers as boxes, a vector register, an array or a list such as `[5, 2, 8]` as a row of boxes that touch, a dictionary or an object with its keys above them, and the stack as places on each other. Declare a part of the output with `view: "cells"`; it works for a state alone and for the steps of a trace. Eight optional members make the drawing say more: what a cell holds (`count`, `first`, `size`, `flags`), where it points (`to`), and what is not used yet (`docs/guide.md`, "The steps of a run"). An older page leaves the part out and draws the list as before.
- The steps of a run may open at another step than the first: `traceItem(steps, { start })`, or `start` in the trace's data. A search whose steps are its solutions opens at the best one ([docs/protocol.md](https://github.com/paidia-dev/paidia/blob/v1.3.0/docs/protocol.md#the-steps-of-a-run)).
- A group may show one part with a `view` alone, `"shows": ["steps.diagram"]`, which gives that view a tab of its own before its output's (`docs/guide.md`, "Outputs, parts and groups"). And such a part may list kinds that its view does not draw, which are then drawn as usual.
- A picture's `text`, of SVG or of pixels, is there for a screen reader right after the picture's name, line by line, also in a step of a run, and without the lines that the name or the picture's areas have said. A package need no longer print beside a drawing what the drawing shows ([docs/guide.md](https://github.com/paidia-dev/paidia/blob/v1.3.0/docs/guide.md#images)).

#### Fixes

- A program that draws with WebGL and loses the graphics card ends as its worker says, also on a page that gives it no canvas. The picture's words stand in its place, and no longer an error of the browser's ([docs/protocol.md](https://github.com/paidia-dev/paidia/blob/v1.3.0/docs/protocol.md#522-a-canvas-that-a-program-draws-on)).
- A graph that is a tree is drawn in the order of its edges, so a syntax tree of `f x` no longer comes out as `x f`.
- `paidia check <dir> --update <examples-dir>` exits with 0 when the first example is new or prints something new. It wrote the files, but failed at the check of the outputs alone.

### Operators

#### Features

- Where AppArmor keeps the remote from starting a jail, as on Ubuntu 24.04 and later, the error at the start names AppArmor's rule and the command that lifts it. Before, it gave only bubblewrap's own words, such as `setting up uid map: Permission denied` ([docs/remote.md](https://github.com/paidia-dev/paidia/blob/v1.3.0/docs/remote.md#what-the-machine-needs)).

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
