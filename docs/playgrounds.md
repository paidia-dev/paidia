# What a playground can do

For somebody who has a playground on a page ([sites.md](sites.md)) and wants more of it, or less. Each section
shows one thing that an attribute or a child of `<paidia-playground>` does. A page loads the code only of what
it uses.

| You want | Section |
|---|---|
| only a Run button, only an editor, only an output | [Show less](#show-less) |
| another editor, other keys, a full window | [The editor](#the-editor) |
| edits that are still there after a reload, or a link that carries them | [Keep the reader's code](#keep-the-readers-code), [Share](#share-the-readers-code) |
| imports or a frame around the reader's part | [Hidden code](#hidden-code), [Fixed code around the reader's](#fixed-code-around-the-readers) |
| exercises with tests, hints and a solution | [Exercises](#exercises) |
| standard input, arguments, options | [Input](#input) |
| the language's own examples, to choose from | [The menu of examples](#the-menu-of-examples) |
| a result that follows the typing, or a slider of yours | [Run again as the reader types](#run-again-as-the-reader-types) |
| a module, a header or a data file | [Files beside the code](#files-beside-the-code) |
| an explanation at a line | [Notes on lines](#notes-on-lines) |
| a phrase of your text that marks its lines | [Words of the text that point at code](#words-of-the-text-that-point-at-code) |
| symbols that no keyboard has | [Symbols by name](#symbols-by-name) |
| programs that build on each other | [Cells](#cells-that-build-on-earlier-cells), [a notebook](#a-notebook-with-its-results-in-the-page) |
| outputs in another place, marked lines, a comparison | [Outputs apart, marks and comparisons](#outputs-apart-marks-and-comparisons) |
| the same example in several languages | [Several playgrounds in tabs](#several-playgrounds-in-tabs) |
| your own button, or the code in a form | [Buttons of your own](#buttons-of-your-own), [Code in a form](#code-in-a-form) |
| a script that hears an edit, or the end of a run | [Events](#events-and-the-end-of-a-run) |
| animations, web pages, the steps of a run, sounds, proofs | [Special outputs](#a-program-that-moves) |
| what stands on the page before the script | [The static view](#the-static-view) |
| to turn something off | [What can be turned off](#what-can-be-turned-off) |

[elements.md](elements.md) lists every attribute. Many of them are words of a Markdown fence too
([fences.md](fences.md)). From a script, see [model.md](model.md).

## Show less

### Only a Run button

The code as text, coloured by the page, with Run and the outputs. No editor is downloaded:

```html
<paidia-playground language="python" editor="none" toolbar="run">
  <pre><code>print(6 * 7)</code></pre>
</paidia-playground>
```

With a button that brings the editor, for the reader who wants to change the code:

```html
<paidia-playground id="example" language="python" editor="none">
  <pre><code>print(6 * 7)</code></pre>
</paidia-playground>
<paidia-control for="example" name="edit"></paidia-control>
```

Such a page loads about half the script of one with the full editor, and the rest when the reader presses Edit
(the rows `readonly-none` and `full` of [sizes.md](sizes.md#tested-configurations)).
`toolbar="run reset edit"` puts the button into the toolbar. It goes once the code can be edited.

### Only an editor

No bar, no buttons and no outputs. `chrome="none" editor="basic"` leaves out the language server too:

```html
<paidia-playground language="python" chrome="none">
  <pre><code>print(6 * 7)</code></pre>
</paidia-playground>
```

### Only an output

The program is in the page and not shown. The output has a Run button of its own (`controls`):

```html
<div hidden>
  <paidia-playground id="answer" language="python" editor="none" chrome="none" load="eager">
    print(6 * 7)
  </paidia-playground>
</div>
<paidia-output for="answer" controls></paidia-output>
```

A result that was computed before needs no program: give a `<paidia-output>` its items
([model.md](model.md#a-page-with-its-own-interface)).

### Only a listing

A code block that nobody should run or change is a plain `<pre>`. Leave it out of the playgrounds, and it
takes no script. To give it the colours of the playgrounds beside it, have a build write it:

```ts
renderStatic(
  { language: "python", code, attributes: { editor: "none", readonly: true } },
  { highlight, attributes: { chrome: "none" } },
);
```

This is the code alone. `chrome` is an attribute that only the site may set, so it goes into the second
argument. A page that links `static.css` and not `define.js` shows it as it is
([fences.md](fences.md#static-html-without-a-plugin)). On a page with the script, the same element draws the
same code and starts no engine.

## The editor

`editor` says how much of an editor the reader gets:

| `editor` | The reader gets | It downloads |
|---|---|---|
| `none` | the page's own code, read-only | no editor |
| `plain` | the browser's own text field: no colours while typing, no language server | about 4 kB |
| `basic` | an editor with colours, line numbers and search (CodeMirror), without the language server | the editor |
| `full`, the default | also problems, hover, completion and the rest of the language server | the editor, and a part more |

You can change it while the page is open: `pg.update({ editor: "full" })` in a script loads what it needs
then. Lowering it keeps the text.

**Read-only code.** `readonly` keeps the reader from typing. From a script, `readOnly` can change at any time,
and the selection, the scroll position and the undo history stay.

**Long lines** scroll inside the box on `basic` and `full`. With `wrap` they break, also in the static view,
at the same places. `none` and `plain` always wrap. In Markdown, write the word `wrap` in the fence. For
`upgrade()`, write `data-pg-wrap` on the block. A few languages of long lines wrap of their own accord:
`wrap="false"` makes theirs scroll, in a fence `wrap=false`, and on a block for `upgrade()` `data-pg-wrap="false"`. In
HTML written by hand, give a playground of such a language `wrap`, so that its static view wraps too.

**The name** of the editor for screen readers is the attribute `label`.

### The editor's keys

On `basic` and `full`, beside the usual ones for editing:

| Key | Does |
|---|---|
| Escape, then Tab | leaves the editor |
| Ctrl/⌘+I | reads the problem at the cursor to a screen reader, or the type there, and how a [symbol](#symbols-by-name) is typed |
| F8, Shift+F8 | goes to the next or the previous problem, the language server's or a run's |
| Ctrl/⌘+Shift+M | lists the problems, each with the other places it names, such as the first of two declarations; the arrows, Page Up, Page Down, Home and End choose one, Enter goes to it, the same key or Escape closes the list |
| Ctrl/⌘+F | searches the code; pressed again in the search field, the browser searches the page |

A key that a control of yours has wins over the editor's. `keymap="vim"` gives Vim's keys. Ctrl+I and Ctrl+F
are Vim's own then, and the others work as above.

### What the language server gives

With `editor="full"` and a language that has a server, the reader has these beside problems, hover and
completion:

| The reader | Gets |
|---|---|
| puts the cursor on a name | its other places in a ring, a thicker one where the name is written (`--pg-highlight-read`, `--pg-highlight-write`) |
| presses F12, or clicks with Ctrl (⌘ on a Mac) held | the definition. A name that has one is underlined while the key is held. In a type that stands between the code a click goes to that type's definition, and so does F12 at the name before it |
| points at a type or a name that the server writes between the code | what the server says of it, and with Ctrl or ⌘ held the way to where that type or name is written, if the server says where |
| presses F2 | a box for a new name |
| presses Shift+F12 | the list of references |
| presses Ctrl+. | fixes and other code actions |
| presses Shift+Alt+F | the code formatted, or the selection, if the server formats a range |
| types a call | its signature. Ctrl/⌘+Shift+Space shows it again, and Ctrl/⌘+Shift+Down and Up go through several |
| presses Ctrl+Shift+[ or ] | a part folded or unfolded |

- **Buttons for three of them:** `toolbar="run format rename"` draws `format`, `rename` and `code-actions` as
  buttons. One is not there if the package has no server or the server cannot do it. It cannot be pressed
  until the language runs, and it refuses in a read-only editor. A press starts a server that waits for the
  reader.
- **Code that the reader cannot edit stays as it is,** such as a prelude. Format changes the rest. A rename
  that would change such code does nothing and says so, and so does a format that would change more than
  spaces and line breaks in it. So write a prelude as the language's formatter leaves it.
- **A definition in a library** opens the library's file below the code, read-only, if the language gives its
  text. Escape closes it.
- **A name taken from the completion list** brings the import that it needs, where the server says so, and one
  undo takes both back. The cursor goes to where the reader goes on, such as between the brackets of a call.
  Tab goes to the next such place and Shift+Tab back. A name that comes twice is typed once. After the last
  place, or after Escape, Tab is the editor's again.
- **The box for a new name** stays open, and says so, if the server does not take the name.
- **If the build of the language that runs here lacks a feature** that the package's first one has, the output
  says so. [browsers.md](browsers.md) lists what is missing where.

### When the language server starts

Before the reader's first press nothing starts, also when they click into the code and type. The press of Run
starts what runs the program, and the button names the download. When the language server comes then depends
on the language:

- **Where one worker does both,** the server is there after Run too.
- **Where the server has a worker of its own,** it comes once the reader has turned to the editor: they
  clicked into the code, tabbed to it, pressed Edit, or rest the pointer on it after their own Run. If they
  did so before their first Run, that press brings both, and the button names both downloads. After it, the
  indicator shows the server's.

For problems and completion before any Run, write `start="focus"`: the language and its server start when the
reader enters the code. `start="edit"` waits for their first change. A script calls `activate()`
([model.md](model.md#queries-without-a-view)).

### Reset, and Undo

**Reset** puts the page's code back, empties the input fields and the outputs, and forgets what `storage`
kept, unless another tab saved it. An output whose result came with the page shows that again.

As long as that can be undone, the button says "Undo" (its name is "Undo reset"). It brings back the reader's
code, their input and the stored entry, and runs nothing. It is Reset again once the reader edits, a run
starts or the page sets the code. For half a second after a press the button takes no other, so a double click
is one press.

A button of your own with `command="--reset"` always resets. `command="--undo-reset"` and
`<paidia-control name="undo-reset">` are the way back for a page that draws its own.

**Undo and Redo** as buttons, for readers on a touch screen or without the keys, come with
`toolbar="default undo redo"`. The keys are Ctrl/⌘+Z and Ctrl+Y, on a Mac ⌘+Shift+Z. The buttons work with
`editor="full"` and `"basic"`, and are not there with the other two. A press leaves the focus, and a phone's
keyboard, as they are; a button of your own in `<paidia-control>` takes the focus as any button does. Undo
right after a Reset brings back the code but not the input. Undo reset brings back both.

### Settings for the reader

`toolbar="default keymap wrap"` adds a checkbox for Vim's keys and a button, Wrap lines, that wraps long lines
or lets them scroll. A choice changes every playground of the page at once, whatever `keymap` and `wrap` say
on it, and holds on the site's other pages and at the next visit.
[sites.md](sites.md#what-stays-in-the-readers-browser) says what is kept, and how to keep nothing. Wrap lines
is not there with `editor="plain"` and `"none"`, which always wrap.

### The full window

`toolbar="default expand"` adds a button, Expand, that fills the window with the playground: the code and the
selected output side by side, or one above the other in a narrow window. Nothing restarts. A run goes on, and
the code, the selection and the output stay. The page behind cannot be clicked or focused meanwhile, and is
where it was afterwards.

**The way back** is the same button, now "Leave full window", a phone's Back where the browser lets a page
hear it, or Escape. Inside the editor the first Escape is the editor's own, so it takes two in a row. With
Vim's keys all of them are the editor's, and so are those inside the frame of a
[renderer](sandbox.md#renderers). The page also comes back by itself when the playground is hidden, such as
when a dialog around it closes.

- `<paidia-control name="expand">` and a button with `command="--expand"` do the same from elsewhere on the
  page, for the reader's press and not for a script's.
- It is not the browser's full screen, asks no permission and works in a phone's browser. There is no such
  button with `chrome="none"`, or in a browser that has no popovers.
- An output that the page draws elsewhere (`<paidia-output for>`) stays in the page, behind the window. With
  `tabs="none"` the reader sees no result there, so leave `expand` out.
- A page that limits the code's height lifts the limit for the window ([styling.md](styling.md)).

### Symbols by name

Some languages are written with symbols that no keyboard has, such as Agda's `→` and `ℕ`. Where the language's package
brings a table of names, the reader types a leader, mostly `\`, and the name: `\to` becomes `→`. You set nothing for it.

- **The list.** After the leader stand all symbols with their names. It gets shorter as the reader types, and Tab,
  Enter or a press takes the chosen one. After the leader alone none is chosen until the reader moves in the list with
  the arrow keys.
- **When.** The name is replaced once no other name goes on from it, or else with the next character that ends it, such
  as a space. One undo gives back what was typed, and Escape leaves it.
- **How to type a symbol** says the pointer on it, and Ctrl/⌘+I to a screen reader.
- **By what it is called.** For some languages the list also says what a symbol does, such as "Take, Prefixes" for BQN's
  `↑`. The reader can then write `take` and press Ctrl+Space.
- **Not in a string**, where a `\` is mostly the language's own. Ctrl+Space after a name offers its symbols there too.
- `disable="completion"` takes the list away and `disable="hover"` what the pointer says. The names stay.
- `plain` and `none` go without all of it, and so does an editor of your own.

### What the editor leaves out

`disable="rename folding"` turns parts of the editor off by their names, which [elements.md](elements.md)
lists. They are what the server is asked, and the editor's own `search`, `closing-brackets`, `active-line`,
`line-numbers` and `problems`. A few languages, such as chess games, have no line numbers of their own accord.

- **Without `search`,** Ctrl/⌘+F is the browser's, which searches the page.
- **`syntax-highlighting`** turns the code's colours off, with every `editor`. The highlighter, about 20 kB,
  is then not downloaded for the code. An output that shows code still has colours, and fetches the
  highlighter when it is drawn.

## Keep the reader's code

```html
<paidia-playground id="lesson-1" language="python" storage="local">
  <pre><code>print("Hello")</code></pre>
</paidia-playground>
```

The reader's edits are now there after a reload. They stay in this browser and go nowhere else.

| `storage` | Keeps the edits |
|---|---|
| `none`, the default | not at all |
| `session` | in this tab, until it is closed (`sessionStorage`) |
| `local` | in this browser (`localStorage`) |
| `indexeddb` | in this browser, in a database |

- **Give each playground an `id`.** The edits are kept under the page's address and `#<id>`.
  `configure({ defaults: { storage, share } })`, for every playground of the site, holds only for those that
  have an `id` of their own ([sites.md](sites.md#defaults-for-every-playground)).
- **To keep nothing,** leave `storage` out. `storage="none"` takes one playground out of a default of yours.
- **`storage-key`** names the place yourself. It is for a site that has to keep the keys it has, and for one
  whose pages differ only in the fragment of their address (`#/lesson-2`). The address in the key leaves the
  fragment out, as it does what only traces a visitor (`utm_source`, `fbclid`).
- **The reader is told** in a line below the code when the browser does not keep the edits. If they changed
  the same code in two tabs, two buttons there let them keep one or look at the other.
- **Read-only code is never replaced** by a stored program or a share link. That is code with `readonly`, or
  with `editor="none"`, which implies it.

[sites.md](sites.md#what-stays-in-the-readers-browser) has the text for your privacy page. A place of your
own, such as your server, is in [model.md](model.md).

## Share the reader's code

```html
<paidia-playground id="lesson-1" language="python" share toolbar="default share">…</paidia-playground>
```

`share` lets a link carry the code, and the `share` control gives the reader that link. Its end is
`#pg.<id>=…`, so the playground needs an `id`.

- The link holds the code, the standard input and the options that the reader chose. It does not hold the
  arguments or the files beside the code. An [example of the language](#the-menu-of-examples) brings its own.
- One longer than 8000 characters is not given ("Link too long"), since mail and chat programs cut it.
- **A link on the page itself opens in place,** so a line of your text can put another program into a playground
  ("Try it with a loop"). What the reader wrote, chose or typed into the fields stays: a line below the code then says
  that the link opens once they reload the page. So does a program that `storage` kept.
- A line below the code says when a link is damaged.
- A program from a link waits for the reader's own Run ([sandbox.md](sandbox.md#programs-from-elsewhere)).

## Hidden code

Code that every program needs but the reader need not see, such as imports or the definitions of a running
example:

```html
<paidia-playground language="python">
  <template data-prelude>import math</template>
  <pre><code>print(math.pi)</code></pre>
</paidia-playground>
```

`<template data-prelude>` and `<template data-setup>` both go before the reader's code, and the editor knows
what they define. The reader sees them folded behind one line above the code, which a press opens: "Prelude (3
lines)", and with a setup "Hidden code runs first (3 lines)". Every `editor` has that line, and so does a page
without scripts. Only `chrome="none"` with `plain` or `none` has none.

In Markdown, a fence marked `prelude` or `setup` before a playground's fence does the same. `paidia compose`
prints the whole program, the hidden parts and the code.

### Fixed code around the reader's

To show the fixed part, add `shown`. It then stands in one block with the reader's code, unfolded and
read-only:

```html
<paidia-playground language="python" shown="prelude after" notes>
  <template data-prelude>def area(r):</template>
  <pre><code>    return 3.14 * r ** 2</code></pre>
  <template data-after>print(area(2))</template>
</paidia-playground>
```

`<template data-after>` is the text after the code. It needs the attribute `notes`. `shown` is an attribute
that only the site may set. The flag `data-shown` on the two templates says the same, and in Markdown a fence
marked `prelude shown` or `after shown` before a playground.

- **The document is the reader's text alone.** Storage, the share link, `code`, Reset, hints and the solution
  never hold a fixed part. Copy copies the reader's code, and a selection with the keys copies what is
  selected.
- **On `basic` and `full`** the fixed parts are lines of the editor, numbered through. Typing, paste,
  completion, Format and Rename cannot change them. The language server's errors, hover and definitions are
  there as in any line, and the list of problems (Ctrl/⌘+Shift+M) names the line that the reader sees.
  Ctrl+End goes to the end of the code, and Select all selects the code.
- **On `plain` and `none`,** and without a script or in print, each part is a block of the code's own look
  above or below it. A screen reader finds each as a group, "Fixed code before yours" and "Fixed code after
  yours". The blocks of a page without a script have no name.
- **A run's error in a fixed part** is listed with the line that the reader sees. Hovering it does not mark
  the place in the text after the code.

## Exercises

An exercise has tests that the reader does not see. The playground then has a Check button beside Run. Run
runs the reader's program. Check runs the tests after it and shows a verdict for each.

```html
<paidia-playground id="double" language="python" storage="local">
  <pre><code>def double(x):
    return 0</code></pre>
  <template data-tests>
def test_double():
    assert double(2) == 4
  </template>
  <template data-hint>Twice a number is a sum.</template>
  <template data-hint>Add x to itself.</template>
  <template data-solution>
def double(x):
    return x + x
  </template>
</paidia-playground>
```

Each language has its own way to write a test ([the
list](https://github.com/paidia-dev/languages/blob/main/docs/languages.md#tests)). This is one in OCaml, with a definition in the
setup that the exercise builds on:

```html
<paidia-playground id="double" language="ocaml" share storage="local" start="edit">
  <template data-setup>let square x = x * x</template>
  <template data-tests>let () = Check.equal "double 2" ~expected:4 (fun () -> double 2)</template>
  let double x = (* your code *) 0
  <template data-hint>Twice a number is a sum.</template>
  <template data-hint>Add x to itself.</template>
  <template data-solution>let double x = x + x</template>
</paidia-playground>
```

In Markdown, each template is a fence ([fences.md](fences.md#hints-and-a-solution)).

**Passed.** Once Check has run, the page knows what came out, for CSS and for a script:

```css
paidia-playground:state(passed)::part(check) { color: green }
```

```js
el.addEventListener("playground-items", ({ detail }) => {
  if (detail.checks?.ok) next.hidden = false; // detail.checks is { ok, passed, total }
});
```

- **Passed** means that every test has its verdict, each is good, and the program ended without an error. A
  run that gave no verdict has not passed. A test that its author switched off is shown as skipped, with the
  reason, and does not count: `total` is without it. An exercise with skipped tests alone is not passed.
- **An edit takes it back.** `:state(passed)` goes, and `playground.snapshot.checks` is `undefined` until the
  next Check. Keep what your page needs to remember, such as a list of the exercises done.
- **It proves nothing to a server.** The tests run in the reader's browser and are in the page's source, and
  whoever controls the browser can report what they like. For a grade, send the code to your server and run
  the tests there.
- **A screen reader** hears "Tests passed: 2 of 3.", or "Finished." where no test ran. The verdicts have a tab
  of their own.
- **The Check button** stands beside Run in the stock toolbar, and with `toolbar="default copy"` too. If you
  name every control yourself, name `check` as well. Or press it from elsewhere with
  `<paidia-control for="double" name="check">` or `command="--check"`. From a script it is
  `playground.run("check")`, with the output's id.
- **It is there if the package says which of its outputs answer tests** (`tests`,
  [protocol.md](protocol.md#51-declarations)). With one that does not, Run produces them all, and nothing is
  passed.

### Hints and a solution

Each `<template data-hint>` is one hint, in the order you write them. One `<template data-solution>` holds the
solution's code. Their common indentation is taken off.

- **A row with two buttons** stands below the code. Hint opens the next hint and says how many are left.
  Solution opens the solution as the lines that it changes in the reader's code, at any time and not only
  after the hints. "Use the solution" puts it in the editor. The same button, "Undo" then, takes it back until
  the code changes again.
- **To have them elsewhere,** name them in the toolbar: `toolbar="default hint solution"`. A list that names
  one of the two, or `none`, has no row. Or leave them out with `-hint`, and press them from elsewhere with
  `<paidia-control for="p" name="hint">` or `command="--hint"`.
- **They are your words to the reader, never part of the program.** Hints are Markdown, and the solution is
  code. No run, share link or stored entry holds them. Once the reader puts the solution in the editor, it is
  their code: a run and a share link have it at once, but the stored entry only after they edit it. So a
  reload finds their own attempt. What a reader opened is not kept or reported. Reset closes them.
- **The solution is that of the code.** With files beside the code (`data-file`) it says nothing of them.
- **Give only a text of your own as the solution.** Another reader's program is
  `loadText(text, { provenance: "foreign" })` ([sandbox.md](sandbox.md#programs-from-elsewhere)).
- **The solution is in the page's source.** A reader who looks there finds it. For graded work, keep it off
  the page.
- **From a script** they are the options `hints` (a list) and `solution`, the element's properties and each
  component's props of the same names. In Solid, for example: `<Playground setup="…" prelude="…" tests="…">`.
  `chrome="none"` draws neither: read `snapshot.hints` and call `feature("hints")`.

**The solution only after a try.** Leave Solution out of the toolbar, and place a hidden button for it. A script
shows the button once the reader has pressed Check:

```html
<paidia-playground id="triple" language="python" toolbar="default hint">
  <pre><code>def triple(x):
    return 0</code></pre>
  <template data-tests>
def test_triple():
    assert triple(2) == 6
  </template>
  <template data-hint>Three times a number is a sum.</template>
  <template data-solution>
def triple(x):
    return x + x + x
  </template>
</paidia-playground>
<paidia-control id="triple-solution" for="triple" name="solution" hidden></paidia-control>
<script type="module" src="/solution.js"></script>
```

```js
// solution.js
document.querySelector("#triple").addEventListener("playground-items", ({ detail }) => {
  // Set once a Check has ended, passed or not. For a pass alone: detail.checks?.ok
  if (detail.checks) document.querySelector("#triple-solution").hidden = false;
});
```

**Check your exercises when the site builds.** `paidia pages` runs those that are in the pages: the code that
the reader starts from must run, or its fence says `fails`, and the solution must pass every hidden test
([building.md](building.md#a-built-sites-pages)). For exercises in files, there are
`paidia exercises <package> <dir> [--mode gaps]` and `lib.checkExercises`
([building.md](building.md#cells-and-exercises-that-are-files)). Both run the solution, so write the same text
in the page: one that passes there passes for the reader.

## Input

`inputs` shows fields below the code for a program's standard input, its arguments, and its options and parameters:

```html
<paidia-playground language="python" inputs="stdin" argv="--fast">
  <pre><code>print("Hello,", input())</code></pre>
  <template data-stdin>Ada</template>
</paidia-playground>
```

- **`inputs`** alone shows every field that the language takes. A list of `stdin`, `argv` and `options`
  chooses, and `options` stands for the parameters too. Without `inputs` a playground has no field and keeps its
  height. An output has fields if its package declares `takes`, `options` or `params`.
- **The fields move what is below them** when they come, since only the package says which there are. Set `--pg-input-min-height` to the
  height they have on your page, and they have their place from the first paint ([how to find it](styling.md#a-place-for-the-input-fields)).
- **`argv`** is the arguments, and the text of their field until the reader types in it.
- **`<template data-stdin>`** is the standard input, and the text of its field. In Markdown it is a fence
  marked `stdin`. A script's option, the element's property and each component's prop have the name `stdin`.
- **What several outputs take alike, the reader gives once.** An input typed under Output is there under Registers and
  Memory too.
- **A value that the page changes later** reaches a field that the reader left alone. The reader's input is
  kept and shared with the code. The arguments never are.
- **From a script,** `element.inputs` is `true` for the attribute alone, `false` for none, and else the list
  as text. An empty text set to it is none, as with HTML's `hidden`. A component's prop `inputs` takes `true`,
  `false` or the list (`<Playground inputs />`).

### A program that asks while it runs

If its language can wait for a line (the package declares `input`), a program that has no standard input given
asks the reader. A line below the output shows its prompt, Enter sends the line, and Ctrl+D or "End of input"
ends the input. The line stays until the run is over. What the reader sends before the program asks again
waits for it, as in a terminal. What they type there goes to the program only.

- **A page with its own interface** cancels the event `playground-ask` and answers with
  `playground.feature("input-live").answer({ text })`.
- **A playground marked `autorun` on your remote** asks nobody until the reader has agreed to send code there
  and has turned to that playground. Its program reads the end of input.

## The menu of examples

```html
<paidia-playground language="python" toolbar="default examples">print("hello")</paidia-playground>
```

`examples` in the `toolbar` is a menu of the package's own examples. Choosing one opens it with all that belongs to
it: files beside the code, hidden code that runs first, tests (with the Check button), its input and its arguments,
in fields that the reader can change. Undo, Reset and the next example take all of it away again.

- **A playground with parts of its own** (a `setup`, a `prelude`, files, tests, hints, a solution, or cells that it builds
  on) offers only the examples that are whole with their code and an input it has the field for.
- **With `storage`** each example is a program of its own, with the reader's edits, and Undo stays within it. The next
  visit begins with the playground's own program.
- **A share link** names the example, and the package gives the rest. If the package no longer has it, the reader gets the
  code, and a line below says that something is missing.
- **Your own menu** in a script:

  ```js
  const menu = document.querySelector("select");
  const element = document.querySelector("paidia-playground");
  const examples = await (await element.ready).feature("examples");
  for (const { id, name } of await examples.offered()) menu.add(new Option(name, id));
  menu.addEventListener("change", () => examples.open(menu.value));
  ```

  `open` does all that the menu does. An example keeps its `id`. The list changes when your page gives the playground parts of its own, or fields for the
  input: `examples.onOffered(listener)` tells you.

The templates `<template data-example>` put programs of yours in the menu, in the place of the package's.

## Run again as the reader types

```html
<paidia-playground language="python" live="run">print(2 + 2)</paidia-playground>
```

`live` with an output's name runs it again when the reader pauses in typing, for a page that teaches by small
changes. It starts with their first press of Run on this playground, and after Reset with the next one. Do not
use it for a program that should not run twice, such as one that asks for input.

- An edit during a run stops that run. Stop ends it until the next edit.
- The pause is half a second and the time of the last run, so a slow language runs when the reader rests.
- The last result stays until the new one has something to show. A screen reader is told of the runs that the
  reader pressed, not of these.
- The code of a share link, or anyone else's, runs on a press alone, and so does a cell of a `session`. On
  your remote, these runs send code only once the reader has agreed to it and turned to that playground ([when
  code goes there](sandbox.md#running-on-a-remote)).
- A text that your page sets is no typing. The last result stays, under "This output may be out of date.",
  until a run. Your page calls that run itself, as below.
- A change of another playground that this one [builds on](#cells-that-build-on-earlier-cells) or has
  [a file of](#a-file-that-another-playground-makes) counts once that one has run, or at once where the file is its program.
- `live="all"` and `live="shown"` are for the outputs that follow the code by themselves. They do not run a
  program.
- With `live="none"` no output follows the code, wherever on the page it is shown. Each stays as the last run left it,
  under "This output may be out of date." after an edit.

### A slider beside the program

A field of your page changes a number in the program, runs it and shows what it printed:

```html
<label>n <input id="n" type="range" min="1" max="20" value="5"></label>
<output id="sum" for="n"></output>
<paidia-playground id="triangle" language="python">
  <pre><code>n = 5
print(n * (n + 1) // 2)</code></pre>
</paidia-playground>
<script type="module" src="/slider.js"></script>
```

```js
// slider.js. In a bundle: "@paidia/core/items"
import { itemsToText } from "/paidia/element/items.js";

const program = document.querySelector("#triangle");
document.querySelector("#n").addEventListener("input", async (event) => {
  program.value = `n = ${event.target.value}\nprint(n * (n + 1) // 2)`;
  const { outputs } = await program.run("run", { live: true });
  // The next step of the slider ends this run: then it has nothing to show.
  if (outputs.run?.status === "ok")
    document.querySelector("#sum").textContent = itemsToText(outputs.run.items);
});
```

`live: true` says that the run follows a field of yours. The playground then draws the result in the place of the last
one, so a picture does not blink and nothing moves. Stop appears once such a run has taken a second. A screen reader is not told
of these runs: the `<output>` above says the result. Leave the option out for a button of yours that runs the program
once.

Such a call before the reader's first press of Run starts the language's download. So say beside the field how
much that is, or turn the field on after the first run (`playground-items` tells of it). The call is refused,
with the error `foreign-code`, while the playground holds code from a link or another person
([sandbox.md](sandbox.md#what-foreign-code-cannot-do)). A text that your page sets, as here, is your page's
own.

### Parameters that stand in no code

Some outputs take parameters: a seed, a number of samples, the most steps of a search. Some give a choice, such as a
dialect. The language says which, and one of your own can declare any ([guide.md](guide.md#parameters)). Set them by the
output's id, as JSON in a `<template data-args>`:

```html
<paidia-playground id="sample" language="my-language">
  <pre><code>the program</code></pre>
  <template data-args>{ "run": { "seed": 7, "dialect": "british" } }</template>
</paidia-playground>
```

A choice is set to the id of one of its values. If your page changes a value later, a script sets the property `args`:

```js
const program = document.querySelector("#sample");
document.querySelector("#seed").addEventListener("input", (event) => {
  program.args = { run: { seed: Number(event.target.value) } };
  program.run("run", { live: true });
});
```

- **Every run of that output has them,** also one that the reader starts with Run. So the result always belongs to what
  the slider shows.
- **A new value makes the last result out of date.** An output that follows the code is then produced again by itself.
  For a program your page calls `run()`, as above.
- **For one run only,** give them to the call: `program.run("run", { args: { seed: 7 } })`. There a choice goes into
  `options`: `{ options: { dialect: "british" } }`.
- **For fields without a script,** give the playground the attribute `inputs`. The reader then gets one for each
  parameter and choice that the language declares, and it begins with your page's value. A value that they set goes before
  yours, and is kept and shared with their code.
- **Yours stay on the page.** No share link and no storage holds them.
- **In a component** they are the prop `args`, in Astro too: `args={{ run: { seed: 7 } }}`. For `renderStatic` they are the
  option `args`. The build runs a marked playground with them too (`precompute`). A Markdown fence cannot set them.
- **A wrong value** of a parameter or a choice is left out. The browser's console says so once, and `paidia pages` fails.

### The result of an earlier run

When the reader presses Run, an earlier result stays until the run has something to show. So a result that the
build computed (`precompute`) is there during the first download, and under the error when the reader is
offline. The words "This output is from an earlier run." above it say what it is.

## Files beside the code

A header, a module or data that the code uses goes in a child `<template data-file>`. The playground needs the
attribute `notes` for it:

```html
<paidia-playground id="shapes" language="python" notes>
  <pre><code>from shapes import area
print(area(2, 3))</code></pre>
  <template data-file="shapes.py">def area(width, height):
    return width * height
</template>
</paidia-playground>
```

- **The reader sees** each file folded above the code.
- **If the language reads files,** a run and the editor's checks have them. Code that uses one is not marked
  for it, and going to the definition of a name from a file opens the file. Some languages work on one file:
  the browser's console says so on a page that gives them more.
- **A name** is a relative path without `..`, and may have directories (`lib/util.h`). No two names are one
  file (`a` and `./a`), and none is another's directory (`a` and `a/b`). Otherwise Run is refused, and the
  browser's console says why.
- **From a script** they are the property `files`, a list of `{ name, text }`. The Astro component has a prop of that name, and
  `renderStatic` an option. Both write the attribute `notes` too.

### A file that another playground makes

`data-from` names a playground of the page by its `id`. The file is then that one's program, as the reader has it. Here they
edit a stylesheet in one playground, and the page in the other is drawn with it:

```html
<paidia-playground id="style" language="css" chrome="none">
  <pre><code>h2 { color: teal; }</code></pre>
</paidia-playground>
<paidia-playground language="html" notes>
  <pre><code>&lt;link rel="stylesheet" href="card.css">
&lt;h2>Kiwi&lt;/h2></code></pre>
  <template data-file="card.css" data-from="style"></template>
</paidia-playground>
```

`data-output` names an output of that playground, and the file is what the output shows, such as the rows of a query:

```html
<template data-file="books.csv" data-from="books" data-output="run"></template>
```

[A page and its stylesheet](examples.md#a-page-and-its-stylesheet) and
[A query and the program that reads it](examples.md#a-query-and-the-program-that-reads-it) are whole examples.

- **A program** is what Run of that playground runs: its code, after its setup, its prelude and what it `depends-on`. The languages
  may differ. Two playgrounds may each have the other's program.
- **An output** gives its last table as CSV. One without a table gives its text, without warnings and errors. The name is one that
  [`tabs`](#outputs-apart-marks-and-comparisons) takes, also of a part.
- **Run** runs the playground of such an output first, if it has no result or its code has changed. If that ends in an error, the
  reader reads that this program needs the result of another one, which they are to run first. Stop ends both runs; one that the
  reader had begun there is waited for and goes on.
- **The reader sees** in the toolbar what this playground uses, with a link. A change there marks its outputs as out of date.
- **What you write in the template** is the file until the other playground has given it a text. In a page that
  [your build drew](building.md) the file is there from the start, as the build made it.
- **A mistake** fails the run with `dependency-missing` (no such `id` or output) or `dependency-cycle` (two that need each
  other's result).
- **A stranger's program** makes a stranger's file: what has it runs on the reader's press alone.
- **`autorun`** does not run a playground whose file is an output, since what the reader typed into the other one may be in it. To
  show its result at once, compute it [when the site builds](building.md).
- **In a script** the row of `files` is `{ name, text, from, output }`. `precompute` makes the files too, and for an output it
  runs the other playground.

### A file of the reader's

The reader picks a text file, and the program reads it in the place of yours:

```html
<label>Your text <input id="pick" type="file" accept="text/*,.csv"></label>
<paidia-playground id="words" language="python" notes>
  <pre><code>text = open("data.txt").read()
print(len(text.split()), "words")</code></pre>
  <template data-file="data.txt">one two three</template>
</paidia-playground>
<script type="module" src="/pick.js"></script>
```

```js
// pick.js
document.querySelector("#pick").addEventListener("change", async (event) => {
  const [file] = event.target.files;
  if (file) document.querySelector("#words").files = [{ name: "data.txt", text: await file.text() }];
});
```

- **The next Run reads it,** until the reader picks another or leaves the page.
- **Where it goes:** into the sandbox, with the code. It stays in the browser, except where a
  [remote](remote.md) runs the code or the language server, which then gets it, or where you let programs
  [reach a server](sandbox.md#network). Say so beside the field there.
- **Text only:** a file of another kind, such as a picture, does not arrive as it was. One too long for a
  message to the worker is the error `code-too-long`.

## Notes on lines

What you have to say about one line of the code can stand at that line. A small number at its end opens the
text. In Markdown, a comment line `// @note: …` under the line writes one
([fences.md](fences.md#notes-in-your-own-words)). From a script, a note is a row of `notes`
(`createPlayground()`, `update()`) or of the element's property `noteList`:

```js
createPlayground({
  language: "python",
  code: "r = 3\nprint(3.14 * r ** 2)",
  notes: [
    {
      kind: "note",
      range: { start: { line: 1, character: 0 }, end: { line: 1, character: 20 } },
      text: "`**` binds **tighter** than `*`.",
    },
  ],
});
```

- **`range`** is the text of the line that the note goes with. Once a reader deletes that text, the note goes.
  Lines and characters count from 0, and the number stands at the end of the line that the range starts on.
- **`part: "prelude"`** or `"after"` puts the note on a line of that part, counted from the part's own first
  line, while the part is shown.
- **One note is open at a time.** Escape or a press elsewhere closes it, and the focus goes back to the
  number.
- **The text is Markdown, never HTML.** It goes through the sanitizer that a language server's texts go
  through.

## Cells that build on earlier cells

`depends-on` names the playgrounds that this one builds on:

```html
<paidia-playground id="defs" language="python"><pre><code>def double(x):
    return x + x</code></pre></paidia-playground>
<paidia-playground id="use" language="python" depends-on="defs"><pre><code>print(double(21))</code></pre></paidia-playground>
```

Run on the second runs both as one program. The names are `id`s of playgrounds in the same root and language,
separated by spaces. Each brings its own setup, prelude and what it depends on, in order and each once.

- **The reader sees** the code of the others folded and read-only with the prelude. The toolbar links to them:
  "Uses:" and each one's `label`, else its `id`. A change in one marks this one's outputs as out of date.
- **A mistake** fails the run with `dependency-cycle`, `dependency-language` (another language) or
  `dependency-missing` (no such `id`).
- **Elsewhere:** in a script, `createPlayground({ id, dependsOn })` and `createModel` take ids or models. A
  Markdown fence takes `depends-on=defs` ([fences.md](fences.md)). `precompute` follows the same chain.

### One environment for several cells

`session="nb"` runs the playgrounds of that name one after the other in one live environment, as in a
notebook. A run sees what earlier runs defined. A chip at the end of the toolbar says so, with Reset session.
For a program that must give the same result whatever the reader ran before, use `depends-on` alone.

- **Which playgrounds share it:** those with the same name that share an engine, that is one language, `base`,
  `scope`, `remote` and choice of variants. It is for the outputs that declare `session`
  ([elements.md](elements.md) has the rules).
- **In the editor,** a playground of a session knows what the earlier ones on the page define, whether or not
  they ran. Its language server reads them before its own text. So a name that they define has no mark of
  being unknown, and hover and completion know it. An edit of an earlier one reaches it. Nothing starts for
  that, and a run sends none of it. This holds for a language that has an output that declares `session`.
- **Read once.** A playground that `depends-on` names is read once, as a dependency.
- **On your server** (`remote`), an earlier playground is read only once the reader has agreed and turned to
  it, or run one that builds on it. Until then a name that it defines is marked as unknown.
- **Code from a share link** runs in an environment of its own, and no other playground reads it.
- **The build's `notes` step** reads the same document.

### A notebook with its results in the page

`precompute` marks a playground whose result is computed when the site builds
([building.md](building.md#a-built-sites-pages)). The page shows it before anything downloads or runs. The
playgrounds of a session are computed together:

```html
<paidia-playground language="python" id="data" session="nb">
  <pre><code>readings = [18, 21, 24]</code></pre>
</paidia-playground>
<paidia-playground language="python" id="total" session="nb" depends-on="data" precompute>
  <pre><code>total = sum(readings)
total</code></pre>
</paidia-playground>
<paidia-playground language="python" id="mean" session="nb" depends-on="total" precompute>
  <pre><code>total / len(readings)</code></pre>
</paidia-playground>
```

- **What runs in the build.** All playgrounds of the session up to the last marked one, marked or not, in the
  order of the page, in one environment, as if a reader pressed Run on each in turn. Only the marked ones get
  their results.
- **On the page.** Nothing runs and nothing is sent. An edit marks the result stale, and so does an edit of
  what the playground builds on. The reader's Run starts a new environment: it runs first what `depends-on`
  names, so name there what each playground needs. One that names nothing runs without the earlier ones when
  the reader runs it first; the build says which playgrounds to add.
- **A failure ends the session.** The build says which playground of which page failed, and leaves the later
  ones of the session without results, since they would rest on it. A playground the build cannot run is a
  failure too: one that names no language, say. An error the program itself shows is written as that
  playground's result. A playground that is meant to fail says so with `data-build="fails"` (a fence's word
  `fails`), and the session goes on after it.
- **The build runs the others too,** to find a broken one ([building.md](building.md#a-built-sites-pages)):
  with the step `runs` all playgrounds of the session run, not only up to the last marked one, and a failure
  fails the build.
- **The language** needs an output that Run runs and that declares `session` ([guide.md](guide.md)). Without
  one the build says so, and each playground runs alone.

Use `autorun` instead for a result that must be fresh at each visit, such as one that reads the clock or draws
at random: it runs again for each reader who scrolls to it, and downloads the engine or starts a session on
your remote ([sandbox.md](sandbox.md#autorun)).

## Outputs apart, marks and comparisons

An output can stand anywhere on the page:

```html
<paidia-playground id="p1" language="python" tabs="none"><pre><code>print(6 * 7)</code></pre></paidia-playground>
<p>The program printed:</p>
<paidia-output for="p1" output="run" controls></paidia-output>
```

`tabs` limits the tabs of the playground: `none`, or a list of names. `output` says what a `<paidia-output>`
shows. Both take the names that the language package declares:

| Name | Shows |
|---|---|
| `run` | the output `run`, whole |
| `run.figures` | a part of it: what one run printed, its errors, its figures, each on its own |
| `tune.wave` | a part that shows a result in another way, here [a sound as its wave](#sounds), and may stand beside the whole output |
| `run.stdout run.stderr` | in `output`, both parts in one pane, in the order of the run; in `tabs`, a tab each |
| `run proof` | in `output`, two outputs in one pane, a section each with its title; in `tabs`, a tab each |
| `result` | a group the package offers: outputs, and parts such as `tune.wave`, that it arranged so, under one name |

**To see the names** of a language, look at `pg.language` in the console: `outputs`, each output's `parts`,
and `groups`. Not every package declares parts or groups.

- The program runs once, however many panes show parts of it. A pane with `controls` has one Run, which
  produces everything the pane shows, what is produced on demand too, and one Stop, which ends all of it.
- Without `output`, a pane shows what the playground's first tab shows by default. There a group stands in
  place of the outputs it shows whole; `tabs="check run"` gives them a tab each again.
- Every pane says itself that its run failed or was stopped. A part the run left empty says "Nothing to
  show."; `paidia-output:state(empty) { display: none }` hides such a pane instead.
- What a playground asks its reader (whether to send the code to your remote, a line the program waits for) it
  asks once: in the pane whose Run was pressed, else in its own, else in a `<paidia-output>` the reader can
  see.
- **The time of a run:** `configure({ showRunTime: true })` puts a line below what Run produced, "Finished in
  38 ms". It is the run's own time, from its turn to the answer of its worker, printing included. The engine's
  download and start, the runs that went before and the time that the program waited for a line from the
  reader are not in it. A pane of several outputs says the sum. It is what one run took on the reader's
  machine, and no benchmark. `pg.output("run").ms` has it on every site.
- **From a script,** `snapshot` of a pane is the whole output's. `partItems()` of `@paidia/core/items` gives a
  part's items.
- **A name that the package does not declare** shows nothing, with one console warning.

### Marked lines and words

`markers="{2} ins={3} &quot;word&quot;"` marks line 2, line 3 as added, and a word. The marks are in the
editor and the static view alike (not with `editor="plain"`), and they follow the text as it is edited.
[fences.md](fences.md) has the notation. There, a `diff` fence runs its text after the change.

`bands` colours the ranges of the source that an output links to, with the same number beside the line and in
the output.

### Words of the text that point at code

A phrase of your text can show the place in the code that it is about:

```html
<p>
  Here <paidia-control for="sum" name="mark" markers="{2-3}"><button type="button">the loop</button></paidia-control>
  adds up <paidia-control for="sum" name="mark" markers='"total"'><button type="button">the total</button></paidia-control>.
</p>
<paidia-playground id="sum" language="python">
  <pre><code>total = 0
for x in range(10):
    total += x
print(total)</code></pre>
</paidia-playground>
```

- **While the reader points at it,** with the pointer or by moving the keyboard's focus there, its lines and words are
  marked. So are the parts of an output that come from them.
- **A press** brings the place into view and keeps the mark, until the reader presses the phrase again or another
  one of the same playground. On a touch screen that is all there is, since a finger does not hover.
- **`markers`** has the notation of [marked lines](#marked-lines-and-words): `{2-3}`, `"total"`, `/re/`, or several of
  them. `ins`, `del` and labels change nothing here.
- **The reader may edit the code.** Lines count your own text, and are marked where they are now: the loop is
  still the loop with a comment above it. A word is marked wherever the code has it. If nothing of the
  place is left, the button is `disabled` until it is back.
- **Every `editor` marks it,** `plain` and `none` too, and the code before its editor has loaded. A site's
  [own editor](model.md#an-editor-of-your-own) marks if it takes the features' parts.
- **A press before all is loaded** is kept and done then. Only until the page's own script (`define.js`) has run
  does the button do nothing.
- **Only the code** can be pointed at, not a [file beside it](#files-beside-the-code).
- **For a screen reader** the button has `aria-pressed` and the description "Go to line 2".

The button is yours to style. This makes it look like a word of the sentence:

```css
paidia-control[name="mark"] button {
  all: unset;
  cursor: pointer;
  text-decoration: underline dotted;
}
paidia-control[name="mark"] button:focus-visible { outline: 2px solid; }
paidia-control[name="mark"] button[aria-pressed="true"] { text-decoration-style: solid; }
paidia-control[name="mark"] button:disabled { cursor: default; text-decoration: none; }
```

A browser does not break a button's words over two lines as it does a sentence, so keep the phrase short. Markdown has no
short form of its own for this: write the HTML.

### What changed

`<paidia-output compare="pinned">` shows what changed against the pinned result. The control `pin`, or
`feature("diff")`'s `pin()`, pins one. `compare="<output id>"` compares with another output. A part compares
with a part, and several outputs are not compared. `layout="split"` sets the two sides apart.

## Several playgrounds in tabs

`<paidia-tabs>` shows one of the playgrounds inside it at a time: the same example in several languages, or in
several versions.

```html
<paidia-tabs label="Version" sync="ocaml">
  <paidia-playground language="ocaml" label="OCaml 5"><pre><code>…</code></pre></paidia-playground>
  <paidia-playground language="ocaml-4" label="OCaml 4"><pre><code>…</code></pre></paidia-playground>
</paidia-tabs>
```

- **Every element inside is a tab.** Its name is the playground's `label`, else its language's. `label` on the
  group says what the reader chooses, for screen readers.
- **Each is a playground of its own,** with its code, its outputs and its stored edits. They stay as they are
  while another is shown, a run too. One that has not been shown loads nothing, whatever its `preload`;
  `load="eager"` or `"idle"` on it still loads it.
- **`sync="<name>"`** makes a choice hold in every group of that name, on this page and on the site's others,
  if the group has such a tab: one with the same `label`, or with no `label` and the same `language`. The
  browser keeps the names of the last 16 tabs chosen in `localStorage`, under `paidia:tabs:<name>`; say so
  where your site lists what it stores. Without `sync` nothing is kept.
- **The page does not jump.** After a press the row of tabs is where it was in the window, also when a group
  above it changed too.
- **The browser's search** finds a word in a playground that is not shown and shows it
  ([browsers.md](browsers.md#measured-2026-12-23)). So does a link to an `id` in it, and a share link. These
  are no choice of the reader's: other groups stay, and nothing is kept.
- **Without scripts and on paper** all of them stand one below the other, each with its name.
- **From a script,** `await group.show(playground)` shows the tab of a playground.

In Markdown, a word of the fence does it ([fences.md](fences.md#tabs)); each wrapper has the component
`PlaygroundTabs` ([frameworks.md](frameworks.md#the-wrappers)).

## Buttons of your own

Empty, a `<paidia-control>` is the toolbar's own button, in another place. With an element inside, that
element is the button:

```html
<paidia-playground id="p" language="python" editor="none" readonly>
  <pre><code>print("Hello")</code></pre>
</paidia-playground>
<paidia-control for="p" name="run"></paidia-control>
<paidia-control for="p" name="run"><button type="button">Try it</button></paidia-control>
```

A button without a `<paidia-control>` works too, with HTML's own command:

```html
<button type="button" commandfor="p" command="--run">Try it</button>
```

All of them work at the first press, also while the playground is far below and has loaded nothing. The press
loads it, and counts if that takes less than 5 s.

These are the names, for `toolbar`, for `<paidia-control name>` and as `command="--<name>"`:

| Name | The press |
|---|---|
| `run`, `stop`, `check`, `reset`, `undo-reset`, `examples` | the usual buttons of the bar |
| `edit` | makes read-only code editable, and loads the editor if there was none |
| `copy` | copies the code and says "Copied" for about 2 s. `<paidia-control name="copy" output="…">` copies an output's text, a table as CSV |
| `share` | copies a link with the reader's code in it, or opens a phone's share sheet. The playground needs `share` |
| `download` | saves a ZIP with the code, the files beside it and the package's project files, named after the element's `title`. It is not there for a package from outside the site's sources |
| `expand` | fills the window with the playground, and puts it back ([The full window](#the-full-window)) |
| `keymap`, `wrap` | the reader's own settings, for every playground ([Settings for the reader](#settings-for-the-reader)) |
| `undo`, `redo`, `format`, `rename`, `code-actions` | steps of [the editor](#what-the-language-server-gives) |
| `hint`, `solution` | the help of [an exercise](#hints-and-a-solution) |
| `pin` | keeps a result to compare with ([What changed](#what-changed)) |
| `mark` | marks a place in the code. It is for [a phrase of your text](#words-of-the-text-that-point-at-code), and no toolbar or command has it |
| `step`, `step-back`, `step-to` | for a language that checks its code sentence by sentence, such as a proof assistant |
| `reset-session`, `rerun-session` | for [cells that share an environment](#one-environment-for-several-cells) |

**A Run button must say that it is one,** as those above do: by the `<paidia-control name="run">` around it,
by `command="--run"`, or by `data-pg-act="run"` on it. Give it `type="button"`, its own text and no `<label>`.
Code that came from a link runs only when such a button is pressed itself. A button that does not say so runs
your page's code but none from a link. The same holds for a press that reaches a button through its label, or
through Enter in a field of the form it submits ([sandbox.md](sandbox.md#programs-from-elsewhere)).

**While your button has the focus** it is `aria-disabled` instead of `disabled`, so that the reader does not
lose their place. The element keeps `disabled`, `aria-busy` and `aria-pressed` of your button as the act asks.

**To save what an output holds,** place a download beside it. It saves a file that the program made, a figure,
a sound, or a table as CSV, and several of them as one ZIP. `output` may also name a part or a group:

```html
<paidia-control for="p" name="download" output="run"></paidia-control>
```

In the CSV, as in a copy, a text cell that a spreadsheet would run as a formula (it begins with `=`, `+`, `-`
or `@`) has an apostrophe before it. An empty text is `""`, and a cell without a value, such as SQL's `NULL`,
is nothing.

Buttons that a script draws, and controls that do something new, are in
[model.md](model.md#buttons-drawn-by-a-script).

## Code in a form

`<paidia-playground>` takes part in a form as a `<textarea>` does. Give it a `name`, and the form submits the
code:

```html
<form method="post" action="/save">
  <paidia-playground name="code" language="python">
    <pre><code>print("hi")</code></pre>
  </paidia-playground>
  <button>Save</button>
</form>
```

`reset`, `disabled`, `value`, `defaultValue` and `form` work as on a `<textarea>`. A disabled `<fieldset>`
makes the code read-only, and a `<label>` focuses the editor. Before the element's code has loaded, the form
gets the page's text.

## Events, and the end of a run

**The events** (`playground-change`, `input`, `change` and the rest in [elements.md](elements.md)) bubble and
are composed. They have lowercase names with dashes and a detail that is JSON, so any framework's event syntax
can listen to them.

**When a run has ended,** the event `playground-items` has `detail.final` set to `true`:

```js
document.addEventListener("playground-items", ({ detail }) => {
  if (detail.output === "run" && detail.final) console.log("The run is over:", detail.status);
});
```

**The detail of `playground-items`** is an `ItemsDetail`. The event comes each time the output's items change,
and its detail holds:

| Field | What |
|---|---|
| `output` | the output's name, such as `run` |
| `items` | all that the run has given this output so far, a list. Each item has a `kind`, such as `text/x-ansi` for printed text, and its `data` ([the kinds](protocol.md#53-items)) |
| `status` | `running`, then how it ended: `ok`, `error` (the program failed), `timeout`, `cancelled`, or `failed` (it could not run, or printed too much) |
| `final` | `true` in the last event of a run for this output |
| `checks` | what the page's tests came to, `{ ok, passed, total }`, in the last event of a Check |
| `error` | `{ code, message }`, where Paidia ended the run or could not run it ([the codes](model.md#when-something-fails)) |
| `ms` | how long the run took, in milliseconds, once it has ended |
| `run` | who started it (`by`: `reader`, `site` for a script, `auto`), why (`trigger`: `run`, `change`, `demand`), its `id`, and `action` for a button of an item |
| `language`, `code` | the language's id, and the reader's code that ran |
| `foreign` | `true` for the output of a stranger's code, such as that of a share link |
| `firstLine`, `documentHash` | where that code begins in the lines that the items name, and a hash of the program with its hidden parts and with the files that other playgrounds make |
| `snapshot` | `1`, the version of this format |

A field that does not apply is absent.

**A table for your own script.** This page adds up a column of the table that a query gives:

```html
<paidia-playground id="sales" language="sql">
  <pre><code>create table sale (item text, price integer);
insert into sale values ('tea', 3), ('cake', 5), ('soup', 7);
select item, price from sale;</code></pre>
</paidia-playground>
<p>Together: <output id="together"></output></p>
<script type="module" src="/together.js"></script>
```

```js
// together.js
document.querySelector("#sales").addEventListener("playground-items", ({ detail }) => {
  if (detail.output !== "run" || !detail.final) return;
  const table = detail.items.find((item) => item.kind === "application/vnd.playground.table+json");
  const price = table?.data.columns.indexOf("price") ?? -1;
  const together = document.querySelector("#together");
  // The reader can change the query, so the column may be gone.
  together.value = price < 0 ? "no prices" : table.data.rows.reduce((sum, row) => sum + Number(row[price]), 0);
});
```

A table's `data` has the names of its `columns`, and its `rows`, each a list of texts, numbers, booleans and
`null`. Text of an item can hold anything that the reader's program printed, so put it into the page as text,
never as HTML.

## A program that moves

Some languages let a program draw picture after picture on a canvas, and read the keys and the pointer: an
animation, a sort shown step by step, a small game. It works for your own programs, once you turn it on
([sandbox.md](sandbox.md#canvas)); without it the reader sees the first picture.

- **It runs until Stop,** another Run or Reset. A program that hangs is ended after the output's time limit,
  and `run-timeout` ends every run.
- **It stands still, and its time with it,** while the reader presses "Pause motion" above it, scrolls it out
  of view, opens another tab, or asks for reduced motion and has not started it. The last picture stays after
  the run. Of a program that had to be ended, a browser may lose it, so the description then stands under it.
- **It hears the keyboard and the pointer only while it has the focus,** which a click or Tab gives it. Escape
  leaves it.
- **One place shows it,** the first that the reader sees: the program waits until its picture is in view. A
  second view of the same output, a `<paidia-output>` beside the playground, has the picture's description.
  Removing the element that shows it from the page stops the run.

## An output that is a web page

Some languages make a page of the reader's program (`text/html`). It is drawn in a sandboxed frame of its own:
its scripts never run, it loads nothing, and its links and forms do nothing, but for a link to a part of the
page.

- **Your page around the reader's part.** Hidden code does it: the document's beginning in
  `<template data-setup>` or `data-prelude` (both folded), its end in `<template data-after>`, which needs the
  attribute `notes`. An element left open is closed by the browser. Write `<` as `&lt;` in a template: the
  browser parses its content as markup, and the playground reads only its text.

  ```html
  <paidia-playground language="html" notes>
    <template data-setup>&lt;!doctype html>&lt;html lang="en">&lt;title>A card&lt;/title>
      &lt;style>.card { max-width: 30rem }&lt;/style>&lt;main class="card"></template>
    <pre><code>&lt;h1>Hello&lt;/h1></code></pre>
    <template data-after>&lt;/main>&lt;footer>Made on this site&lt;/footer></template>
  </paidia-playground>
  ```

- **As the reader types.** With `live` and the output's id the page changes in place: what they did not change
  stays as it is, with its scroll position and its animations.
- **Colours.** The page takes the colour scheme of the place it is shown in, light or dark, unless it names
  one (`color-scheme`). `prefers-color-scheme` in it follows the reader's system in Chromium and Safari, not
  the site: use `light-dark()`.
- **Width.** A page with `<meta name="viewport" content="width=device-width">` has a slider for its width, so
  that the reader sees its media queries work. Without the tag there is none.
- **Motion.** While something in it moves by itself for more than five seconds, there is a Pause button above
  it.
- **Height.** The frame is as high as the page, up to 4000 px. A page that follows the height of its window
  (`100vh`) gets 400 px and scrolls.
- **Name.** A screen reader calls the frame by the page's `<title>`, else by the output's title.

The row above the page is the part `page-controls`, the slider in it `page-width` ([styling.md](styling.md)).

## The steps of a run

A package whose program has run can show what it did as steps: a loop's variables, a term reduced a rule at a
time, a program's registers. The output is a slider with Back and Next, the step's number and title, and what
the step shows under them; the part of the code the step is about is marked while it is shown, and the mark
goes once the code is edited. Nothing moves by itself, and the height of the steps only grows, so that what is
below stays. Its keys are the slider's own: the arrows, Home and End.

You do nothing for it: a package that sends the kind (a language's author reads [guide.md](guide.md)) gets the
view, which is loaded when the first one is drawn, and a page whose outputs hold none loads nothing of it. The
static view and `paidia pages` draw the row and the first step, with the list of the first 100 steps under the
row, a `<details>` the reader opens without a script. `<paidia-output>` shows one where it is placed, as it
does any output, and `editor="plain"` and `"none"` show no mark in the code. To style it: the parts
`item-trace`, `trace-bar`, `trace-slider`, `trace-place` and `trace-body` ([styling.md](styling.md)).

**Registers, arrays and the stack as a drawing.** A package can offer the steps of a program a second time, as memory cells: a box for
each register or variable, a row of boxes for a vector or an array, the stack as places on each other, and an arrow at what
something points at. What the program does not use is left out. The drawing is a part of the output (`pg.language` in the console says
so), and you place it by its name, alone, in a tab or beside the list:

```html
<paidia-output for="p1" output="steps.diagram"></paidia-output>
```

For a package that offers no such part, and for a state of your own (`items`), write `view="cells"` on the `<paidia-output>`.

The drawing and the list show the same step, wherever each of them stands on the page. On a phone the stack is below the rest. It
takes the colours, the letters and the corners of the page's tokens. To style it: the parts `item-state` and `state-cell`.

## Sounds

An output can be a sound: a tune the program made, a recording, spoken words. What is heard stands above it in words, and under that are
Play, a slider and the time. Nothing sounds before the reader presses Play, and one sound plays on a page at a time. Where the package
says what is heard when, the words and the part of the code are marked while they are heard. A press on either goes there.

You do nothing for it: a package that sends the kind (a language's author reads [guide.md](guide.md#sounds)) gets the player, which is
loaded when the first sound is drawn. The page's policy needs no `media-src`. A page can show a sound of its own in `<paidia-output>`
([examples.md](examples.md#a-recording-with-its-words)). The static view and `paidia pages` write what is heard and what is said. To
style it: the parts `item-sound`, `sound-alt`, `sound-bar`, `sound-slider`, `sound-time`, `sound-text` and `sound-cue`
([styling.md](styling.md)).

**The wave of the sound** shows where it is loud and where it pauses. A package offers it as a part of the output (`pg.language` in the
console says so), and you place it by its name, alone, in a tab or below the player:

```html
<paidia-output for="p1" output="tune tune.wave"></paidia-output>
```

A press on the wave goes to that place, and the line glides along as the sound plays. The wave and the player are two views of one
sound, wherever each of them stands on the page. [Its shape, its colours and an axis of time](styling.md#the-wave-of-a-sound) are yours to set.

For a package that offers no such part, and for a sound of your own (`items`), write `view="wave"` on the `<paidia-output>`: it shows each
sound as its wave, and everything else as usual.

If the package tells the tracks of a sound (its instruments, or who speaks), each has a wave of its own, with its name if it has one: in rows, or
[one on top of the other](styling.md#the-tracks-of-a-sound). They are played together, always.

## Proof states

A language that checks its code a sentence at a time (a proof assistant: the reader's Step buttons) can have
the result of each sentence written into the page by the build. The reader presses Step and sees the goals
after each sentence, and no engine starts: for a language that only runs on a server, a site with none shows
the proof anyway.

````md
```rocq playground states
Lemma t : forall n : nat, n + 0 = n.
Proof. intro n. induction n; simpl; auto. Qed.
```
````

- **Asked by** the fence's word `states` (`data-build="states"` in HTML; the words of `data-build` are
  separated by white space, `fails states`), or for every playground whose package steps by
  `paidia pages --states` (`states: true` of `buildPages`). The step `states` of `paidia pages` does it
  ([building.md](building.md#a-built-sites-pages)); the Astro integration does it for each fence with the
  word.
- **What it does.** The package's workers step through the code: after each step the outputs that follow the
  cursor (`follow: "cursor"`, the goals) are produced at that place. A proof that does not check, a step or
  output that fails and a proof of more than 5000 steps fail the build, naming the step; `fails` keeps the
  states up to the failure. A playground in a `session` has none, and a package that does not declare `steps`
  cannot be asked.
- **Where they are.** One file for the playground, `paidia-states/<hash>.json` at the site's root beside
  `paidia-images/`, and a `<template data-states>` at the end of the element that names it (about 120 bytes).
  The page does not fetch the file until the reader's first press of Step, so a page that nobody steps costs
  that template and nothing else. An output whose items did not change at a step is left out of the file; a
  proof of 100 sentences whose hypotheses grow at each is 437 kB raw, 6 kB gzipped, 2 kB with Brotli. A site's
  policy needs `connect-src 'self'` (the default).
- **What the reader gets.** The same controls and view as with an engine. While the code is the text the build
  checked, each press is answered from the file and starts no engine. The page takes the file only from its
  own origin, as its own files come, and checks it as any stored output is checked. Only the page's own text
  is answered from it, as text and whoever wrote it: an edit undone is answered again, and a stranger's text
  that only has the same hash goes to the engine.
- **After an edit** the file no longer belongs to the code: the engine answers, as for any text. Where the
  site has none for it (a language that runs on a remote only, on a site with no remote), the page says why
  under the goals ("This language cannot run here."), and they stay marked "This output may be out of date."
- **Without a script** nothing of it is shown: the proof's sentences are in the page as its code, and the
  states would put the whole file, which grows with the square of the proof, into every view.
- **Not in the file:** the details of a tag (`inspect`), which the reader's pointer asks the engine for.

## The static view

The static view is your code as it stands in the page's HTML, before a script has run. Write it as
`<pre><code>`, and link the stylesheet before the script:

```html
<link rel="stylesheet" href="/paidia/element/static.css">
<paidia-playground language="python"><pre><code>print("Hello")</code></pre></paidia-playground>
```

- **A reader, a crawler and a browser without scripts** have the code as text. `element/static.css` draws it
  in the box that the playground will have.
- **Nothing moves when the playground loads.** The sheet keeps the place of the toolbar, of one row of tabs,
  of the empty output pane and, on `basic` and `full`, of the line numbers, for up to three digits, and of up to
  four files beside the code. The input fields (`inputs`) still appear below the code, unless you
  [say how high they are](#input). So does a second row of tabs, which many outputs take on a phone, in HTML that you
  write by hand: the plugins, the Astro component and `renderStatic` with `declared` write the tabs' titles, by which the
  sheet keeps as many rows as they will take.
- **An output elsewhere on the page** has its place too: an empty `<paidia-output for="…">` is as high as its empty pane will be,
  with `controls` and its toolbar. One with `compare`, or that gets its playground or its `items` from a script, has none.
- **A higher tab or output** has its place too if you set its height with a token (`--pg-tab-height`,
  `--pg-output-min-height`). A height that you give a part (`::part(tab)`) is not known before the script.
- **`tabs="none"` and `chrome="none"`** keep no place for tabs and no pane. A package that has no outputs
  needs `tabs="none"`, which the sheet cannot know. The Markdown plugins and the Astro integration write it,
  and you do in HTML of your own. For a language without line numbers, such as `chess`, they also write
  `data-pg-numbers="none"`, which keeps no place for them.
- **The element reads the `<pre>` and never changes it.** It drops the one line feed after the code that a
  generator writes. An HTML comment in the element is no code.
- **Other forms have no static view.** Code as plain text shows collapsed until the playground loads, since
  CSS cannot take off its indentation. A `<template data-code>` shows nothing.
- **With scripts off** no place is kept free. The bar says the language's name, which a build writes as
  `data-pg-name`. In HTML of your own write it too, or the bar shows the `language`. Below it are the prelude,
  folded, if a build wrote the page, then the code and the outputs that a build wrote. A page whose scripts
  are on but do not arrive keeps the places free, as it cannot know.
- **On paper** a playground, static or not, shows its whole code and the outputs drawn, in light colours,
  without the toolbar and line numbers.

## Code blocks that become playgrounds

A site made from Markdown need not write any element. `data-upgrade` on the script tag of `define.js` in
`<head>`, the only one with it, makes a playground of each code block in a language that the site has:

```html
<script type="module" src="/paidia/element/define.js" data-upgrade></script>
```

From a script it is `upgrade("pre > code[class*='language-']")` of `@paidia/core/element`. With
`observe: true`, as the script tag does, it also takes blocks that come later.
[generators.md](generators.md#docs-generators) has the selector for each generator, and how the language is
found.

**What a block may set.** Its text, its class and these `data-pg-*` attributes: `id`, `depends-on`, `markers`
(line and plain-text marks), `argv`, `inputs`, `title`, `label`, `tabs`, `editor`, `readonly`, `autorun` and
`wrap`. It never sets a `src`, `remote`, `base`, `scope`, `storage`, `share` or `load`, since text that
Markdown authors write must not choose what the page fetches or runs. `ATTRIBUTES` of `@paidia/core/data` has
the list as data, in the column `content`.

**The page moves once,** by the height of the toolbar, the tabs and the output pane, when the block becomes a
playground.

## Languages of the page

A playground speaks its own `lang`, else that of an element around it, else `<html lang>`. The language is
watched, and is never the browser's. A directory that `paidia site` builds holds every translation that comes
with Paidia, and English is built in.

- **To change a label,** say only that one: `configure({ messages: { de: { run: "Los" } } })` for the page,
  `el.messages = { run: "Go" }` for one element, `paidia site --messages <dir>` for the directory
  ([styling.md](styling.md#your-own-labels)).
- **The titles of tabs, options and examples** are the language package's, in the page's language where it has
  them. `configure({ titles })` and `paidia site --titles <dir>` say others
  ([styling.md](styling.md#titles-of-tabs-options-and-examples)).
- **To add a language,** `registerLocale(catalogue)` of `@paidia/core/i18n`. `registerMessages()` adds the
  words of your own controls and views, in each language that you have.
- **The catalogue is found by CLDR's rules:** `zh-TW` reads `zh-Hant`, `es-MX` reads `es-419`.

The format, the keys, right-to-left text, the files that a translator starts from (`locales/`) and how to
contribute a translation are in [styling.md](styling.md#strings-and-languages).

## What can be turned off

These words take something away, or add it, for one playground and for every playground of the site
([sites.md](sites.md#defaults-for-every-playground); a build's `defaults` take the same). A playground's own
attribute wins over the site's word: `wrap="false"`, `inputs="false"`, `toolbar="default"`. Several words of
`disable` stand in one attribute, separated by spaces.

<!-- switches:begin -->
| What | By itself | One playground | Every playground | Its modules |
|---|---|---|---|---|
| Everything but the editor: toolbar, tabs and outputs | yes | `chrome="none"` | `chrome: "none"` | – |
| Every button; the bar with the language's name stays | yes | `toolbar="none"` | `toolbar: "none"` | – |
| One button of the stock toolbar, here Reset | yes | `toolbar="default -reset"` | `toolbar: "default -reset"` | – |
| The outputs and their tabs | yes | `tabs="none"` | `tabs: "none"` | – |
| The editor: the code stays as text, read-only | yes | `editor="none"` | `editor: "none"` | `editor-basic` |
| CodeMirror: the browser's own text field instead | yes | `editor="plain"` | `editor: "plain"` | `editor-basic` |
| The language server's help | yes | `editor="basic"` | `editor: "basic"` | `lsp`, `lsp-editor`, `editor-lsp`, the package's language server |
| Typing in the code | yes | `readonly` | `readOnly: true` | – |
| The code's colours, with every `editor` | yes | `disable="syntax-highlighting"` | `disable: "syntax-highlighting"` | `highlighter` |
| The line numbers | yes | `disable="line-numbers"` | `disable: "line-numbers"` | – |
| The ground of the cursor's line | yes | `disable="active-line"` | `disable: "active-line"` | – |
| The bracket or quote that closes the one typed | yes | `disable="closing-brackets"` | `disable: "closing-brackets"` | – |
| The search in the code; without it Ctrl/⌘+F is the browser's | yes | `disable="search"` | `disable: "search"` | `editor-search` once used |
| The problems: underlines, texts, F8 and the list | yes | `disable="problems"` | `disable: "problems"` | `editor-problems` once used, `code-link` once used |
| Completion | yes | `disable="completion"` | `disable: "completion"` | – |
| The type or text under the pointer | yes | `disable="hover"` | `disable: "hover"` | – |
| The signature of the call being typed | yes | `disable="signature-help"` | `disable: "signature-help"` | – |
| Types and names written between the code | yes | `disable="inlay-hints"` | `disable: "inlay-hints"` | – |
| The server's colours over the grammar's | yes | `disable="semantic-tokens"` | `disable: "semantic-tokens"` | – |
| The other places of the name at the cursor | yes | `disable="highlight"` | `disable: "highlight"` | `editor-capable` |
| Folding | yes | `disable="folding"` | `disable: "folding"` | `editor-capable` |
| Going to a definition | yes | `disable="definition"` | `disable: "definition"` | `editor-pointer` once used, `editor-library` once used |
| The list of references | yes | `disable="references"` | `disable: "references"` | `editor-refactor` once used |
| Rename | yes | `disable="rename"` | `disable: "rename"` | `editor-refactor` once used |
| Fixes and other actions | yes | `disable="code-actions"` | `disable: "code-actions"` | `editor-refactor` once used |
| Format | yes | `disable="format"` | `disable: "format"` | – |
| The playground's own scripts before the reader clicks it | yes | `load="click"` | `load: "click"` | `playground` |
| One more button, here Copy | no | `toolbar="default copy"` | `toolbar: "default copy"` | `control-copy` |
| Fields for standard input, arguments, options and parameters | no | `inputs` | `inputs: true` | `input`, `input-fields` |
| Long lines broken, not scrolled | no | `wrap` | `wrap: true` | – |
| Vim's keys | no | `keymap="vim"` | `keymap: "vim"` | `editor-vim` |
| A run after each pause in typing, once the reader pressed Run | no | `live="run"` | `live: "run"` | – |
| A run without a press | no | `autorun` | `autorun: true` | `autorun`, the engine |
| The language started before Run, here on focus | no | `start="focus"` | `start: "focus"` | the engine |
| The language downloaded behind the page | no | `preload="files"` | `preload: "files"` | `preload`, `ahead`, the engine |
| The reader's edits kept in this browser | no | `storage="local"` | `storage: "local"` (not in a build) | `stored`, `storage-codec` |
| A link that carries the code | no | `share` | `share: true` (not in a build) | `share`, `storage-codec` |
<!-- switches:end -->

[sizes.md](sizes.md#modules) says how many bytes each module is, and [modules.md](modules.md) what is in it.
The other words of `disable` save nothing to download, since the parts of the editor come together. Code that
the build has not coloured loads `highlighter` with every `editor`, unless the colours are off. Hidden code,
tests, hints, notes, files and marks are there only where you write them. The look goes with `unstyled` on one
element, or with `setDefaultStyles(false)` ([styling.md](styling.md#starting-from-nothing)).
