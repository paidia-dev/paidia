# Fences

How a fenced code block says it is a playground, and what a Markdown plugin writes for it. One
notation serves every pipeline, so a plugin in any language can follow it. The reference
implementation is `parseFence`, `printFence` and `resolveMarkers` in `@paidia/core/data`. `ATTRIBUTES` of the same entry is the table of
`<paidia-playground>`'s attributes by name, each with the columns a notation relies on: `type`
(how its value is read), `values` (the words it takes) and `content` (which notation may set it:
`fence`, `upgrade`, `static`; a `ContentNotations`): `Attributes` maps each `PlaygroundAttribute`
to its `AttributeColumns`. It is read-only; how an attribute changes a running element is the
elements' own and not part of it.

````md
```python playground id=area title="Area" {2} ins={3} "math" precompute
import math
r = 2
print(math.pi * r ** 2)
```
````

## The info string

The language is the text up to the first white space; the rest is the **meta**, a list of words
separated by white space. A word that is not understood is skipped; a quote or a brace that never
closes skips to the next white space. The parser never throws and says nothing; a plugin says what was
skipped ([Mistakes](#mistakes)).

| Word | Meaning |
|---|---|
| `playground` | The block becomes a playground. |
| `readonly`, `precompute`, `autorun`, `wrap` | Flags. `precompute`: outputs are computed when the site builds. `autorun`: the playground runs its own text when it comes near the viewport ([sandbox.md](sandbox.md), "Autorun"). `wrap`: long lines break instead of scrolling. |
| `shown` | A flag on a `prelude` or `after` part fence: the part stands unfolded and read-only beside the reader's code, in the page. |
| `after` | A part fence read only with `shown`: the text a run reads after the reader's code. Without `shown` it is left out with a warning. |
| `prelude`, `setup`, `tests`, `stdin` | Without `playground`: the block's code goes to the next playground of its language, as a child template, and the block is removed. The element reads each: a `stdin` template is the input field's text while the reader has typed nothing there, with `inputs`, and otherwise the standard input each run sends. |
| `hint`, `solution` | The same for an exercise's help ("Hints and a solution", below): each `hint` is one of its hints. |
| `expected` | The same for the text its run must show, which the build checks ("Words for the build", below). |
| `fails`, `untested`, `states` | With `playground`: the code is meant to fail, is not to be run by the build, or has the states of its proof written into the page ("Words for the build", below). |
| `name=value` | An attribute. The value is bare (`id=area`) or quoted (`title="A & B"`; `\"` and `\\` escape). |
| `{3}`, `{5-7}`, `{1,3-5}` | Marked lines, counted from 1 in the reader's code. A reversed range is turned round; a range that names line 0 is dropped. |
| `ins={3}`, `del={2}`, `mark={4}` | The same, typed. `mark` is the default. |
| `{"A":6-10}` | A labelled range. |
| `"text"` or `'text'` (typed: `ins="x"`) | Every occurrence of the text, line by line. |
| `/regex/flags` | Every match. **Never read from Markdown** (below). Flags `gimsuy`; a pattern over 200 characters, or one that does not compile, is dropped. |
| `diff` | A diff fence (` ```python playground diff `). A line led by `+` is inserted, `-` deleted, a space kept; the sign is not part of the code. The element runs the text without deleted lines (the **after** text); the editor, and the static code before it, draw inserted lines as `ins` marks and deleted lines as struck-through rows that are not part of the document; `editor="plain"` draws neither. A line with any other first character is kept whole. |
| `bands` | Colour each source range an output part links to, with the same number in the gutter and in the output (eight colours, then again). |
| `tab` | The playground joins its neighbours with the same word in one group ("Tabs", below). Read only where the site's build says so. |
| `notes` | The code carries notes ("Notes", below). Read only where the site's build allows it. |

A mark in the editor is the same mark as in the static view, and moves with the text: a range
follows an edit, and a word mark is dropped when its text is gone. A label follows the text of the
range's first line and is read aloud before it ("inserted: label"). Colour is never the only cue:
a line has a bar, an inserted or deleted one a `+` or `-` too, a word a line below it, a band its number,
and forced colours draw an outline. In the editor a screen reader hears a word before every range and
word; the static view has them in `<ins>`, `<del>` and `<mark>`.

Limits: 4000 characters of meta, 100 markers, 32 attributes, 32 flags, 1000 characters per value;
a text over 1 MiB gets no regex; at most 2000 word marks are resolved.

## What reaches the element

A fence may be written by a stranger, so the plugins pass on very little to the page. The build is another matter: it runs
the fences' code on your machine, not in a reader's sandbox, unless you turn that off
(`execute: false` in Astro, `paidia pages --no-execute`; [building.md](building.md#the-build-runs-your-pages-code)). Leave
it on only for pages whose authors you would let run a program there.

What reaches the element:

- `id`, `depends-on`, `argv`, `inputs`, `title`, `label`, `tabs`, `editor`, cleaned (`id` is a plain name;
  `depends-on` and `tabs` are lists of names, `tabs` also of an output's parts (`run.figures`); `editor` is `none`, `plain`, `basic` or `full`; `inputs`
  is the bare word `inputs` (every field the output declares) or a list of `stdin`, `argv` and
  `options`, and shows the input fields; text loses control characters). `depends-on`
  makes a cell build on earlier ones: ` ```python playground id=defs ` and
  ` ```python playground depends-on=defs ` run the second after the first's document;
  its `label` is what the "Uses:" link shows. `title="Area"` is a caption: it stands in the bar before the language's
  name, which leaves where there is no room for both, with scripts off too, and Download names its file after it;
- the flags `readonly`, `precompute`, `autorun`, `wrap`, `diff` and `bands`, and `markers` (the plain
  marks, printed back);
- more only where the site's build names them (`allow`, below): `toolbar`, `keymap`, `disable`,
  `start`, `live`, `session`, and the flag `notes`;
- the part fences before it, each as text: `prelude` and `setup` run before the code, and a line above the code says so
  and shows them; `tests` stay hidden, and Check runs them; `stdin` is the program's input; `hint` and `solution` are
  the exercise's; `after`, with `shown`, runs after the code and stands below it. `expected` is for the build:
  nothing on the page reads it;
- never `remote`, `base`, `scope`, `storage`, `storage-key`, `share`, `load`,
  or any other name. `base` is the site's own, written by the plugin.

`/regex/` markers are the page author's: `parseFence(meta, { regex: true })` keeps them, and no
plugin passes that option. `upgrade()` and `data-upgrade` drop them too.

## Mistakes

A plugin says each thing that a playground's fence, or a part's, asks for in vain, once, with the
document's file and the fence as you wrote it:

```text
paidia: src/pages/loops.md: "reodonly" is no word of a fence: ```python playground reodonly
```

It says:

- a word or a name it does not know, a name given twice, a quote that never closes, a regular expression;
- a value that is refused (`id=1a`), and a second playground with the same `id`;
- an option that the site's `allow` does not name, and `tab` where the site has no `tabGroups`;
- a mark that marks nothing in the code (of a `diff` fence: in the code after the change), and a mark or a
  flag on a part;
- a language the playgrounds do not have, on a playground or on any part. The fence stays a code block, but for
  a `hint` or a `solution`, which is left out;
- a part that no playground takes.

A fence with neither `playground` nor the word of a part (`setup`, `tests` and the like) is your page's own,
whatever it says, and so is one whose `playground` is misspelt.

Two options of every plugin, of the Astro integration and of `paidia pages` (`--mistakes`,
`--other-words`) change that:

- `mistakes: "error"` fails the build, with all the mistakes of the document; `"off"` says nothing. The
  default is `"warn"`.
- `otherWords: ["showLineNumbers", "frame"]` names what another tool of your site reads from its fences: a
  word, the name of a `name=value`, or any other piece as it is written (`"/x/"`). A mark is never another
  tool's: one that marks nothing is said whatever the list holds.

Astro keeps what it rendered of a content collection, so a later build warns only of the entries that changed.
After a change of the integration's options, or of the languages, it renders all of them again.

## Before the script

Two more options of the plugins and the Astro integration are about a playground before its script is there:

- `defaults: { load: "click" }` makes every playground wait for the reader: a page of many examples then loads little
  more than its text. Each has a Run from the start, and the first press runs the code the reader sees, and first the
  hidden code that a line above it opens; if that changes
  before it runs, or they had edited it on an earlier visit, nothing runs, and they see the code as it is now with its
  Run. `"visible"` (the default), `"idle"` and `"eager"` are the attribute's other values
  ([elements.md](elements.md)). No fence says it.
- `words: { run: "Ausführen", prelude: "Vorspann", setup: "Verborgener Code läuft zuerst" }` are, in your site's
  language, the label of that Run and the name of the line above the code that opens the code hidden before it:
  `prelude` where that is a prelude alone, `setup` where a setup is in it. Such a page has that line before the first press, and
  so has every page with scripts off. Without the option they are "Run", "Prelude" and "Hidden code runs first".

## Hints and a solution

An exercise's help stands before its playground, each part a fence in the playground's
language:

````md
```python hint
Twice a number is a sum.
```

```python hint
Add `x` to itself.
```

```python solution
def double(x):
    return x + x
```

```python playground
def double(x):
    return 0
```
````

The reader opens the hints one at a time, in this order, and the solution as the lines it changes in
their code ([playgrounds.md](playgrounds.md#exercises)).

- **A hint is Markdown**, in every pipeline, read as [a note](#notes-in-your-own-words) is: the same sanitizer, and a
  link names the host it opens. The indentation that all its lines share is taken off. Put code between
  backticks: `Array<T>` outside them is read as HTML.
  To put a fence in a hint, open and close the hint's own with four backticks.
- **The solution is code.** It takes the place of the reader's code if they ask for that, so write the
  whole program and no words around it. Of two solutions before one playground the last counts.
- **The page shows neither before the reader asks.** They are in `<template>`s, which no browser
  draws. With scripts off there is no button to ask with, and they stay hidden.
- **They are no secret.** Both are in the page's source, and a tool that takes the tags off a page and
  keeps the text, as some builders of feeds do, shows them.
- **Help that no playground takes is left out of the page:** after the last playground of its language,
  or in a language the playgrounds do not have. The build warns of it ([Mistakes](#mistakes)). The same holds for any other part fence (`setup`, `tests`, `stdin`, `expected`)
  after the last playground of its language.
- **A plugin reads these fences, or `paidia pages` in the built site**, where the HTML kept their words
  ([sites.md](sites.md#with-a-fences-words)). Anywhere else ([below](#the-plugins)) a `solution` fence is a
  code block that everybody sees: write the playground in HTML there, with `<template data-hint>` and
  `<template data-solution>`.

## Words for the build

The build runs every playground of a site, as a reader's press of Run would, and fails where one ends
with an error: the step `runs` of `paidia pages` ([building.md](building.md#a-built-sites-pages)), which
the Astro integration does by itself. That is on your machine, with your rights
([building.md](building.md#the-build-runs-your-pages-code)). A fence says where that is not what you mean:

````md
```python playground fails
1 / 0
```

```python playground untested
name = input("Your name? ")
```

```python expected
12.57
```

```python playground
print(round(3.14159 * 4, 2))
```
````

- **`fails`:** the run must end with an error; one that ends well fails the build. A run that never ends
  is wrong here too. In an exercise the word is about the code the reader starts from.
- **`untested`:** the build does not run it, so it computes no outputs for it either, also with
  `precompute`. For a program that waits for a line of input, never ends, or needs what only a
  browser has.
- **`states`:** for a language that steps through its code (a proof assistant), the build writes the goals
  after each sentence into the page's site, and the reader's Step needs no engine
  ([playgrounds.md](playgrounds.md#proof-states)). It goes with the others: `fails states`.
- **`expected`** goes before the playground and holds the text that its run shows, as Copy of the output
  gives it: of the first output in its `tabs` that Run produces, else of the package's first one. White
  space at the end of a line and empty lines at the end do not count. Before an exercise with a solution
  it is the solution's text.
- **They reach no reader.** In the page they are the words of `data-build` (`data-build="fails"`,
  `data-build="fails states"`: white space separates them, and another word fails the build) and
  `<template data-expected>`, which you can write in HTML too. The step `runs` takes them out; without it they stay in
  the page's source, where nothing reads them. `fails` and `untested` make the build stricter; `states` makes
  its page bigger by one small template.

## Notes

Code can carry notes: directives written in the language's own line comment (the manifest's
`editor.comments.line`), here `//`. A directive line is not part of the code. Some are answered by the
language when the site builds; `@note:` is what you have to say about a line ("Notes in
your own words" below).

```ts
// @filename: lib.ts
export const pi = 3.14;
// @filename: main.ts
import { pi } from "./lib";
const area = pi * 2 ** 2;
//    ^?
```

| Directive | Means |
|---|---|
| `^?`, `^\|` | under the line above: the hover, or the five completions, at the caret's column |
| `^^^` | highlights that many columns of the line above |
| `@note: <text>` | your own words on the line above, in Markdown |
| `---cut---`, `---cut-before---` | what is above is the setup: run and checked, folded behind a line that says so |
| `---cut-after---` | what is below is hidden text after the code, run and checked after it |
| `---cut-start---`, `---cut-end---` | the lines between are part of the code, not shown |
| `@filename: <path>` | starts another file; the last is the reader's, the earlier ones are files beside it. The path is relative: no leading `/`, drive letter, `..` segment, backslash or NUL |
| `@noErrors`, `@errors: <codes>` | the build expects any error, or exactly these diagnostic codes |

`parseNotation(text, comment)` of `@paidia/core/data` reads it into a `Notation`: the code without
directive lines (hidden spans kept in it, as offsets), the setup, the text after, the
`SiblingFile`s, the `NoteRequest`s (each a hover, completions, a highlight or your own note at a line
and column of the code, or of the text after it) and the expected errors. A directive it cannot follow throws an error whose `name` is `"NotationError"` and whose `line` is the
line of the source: a note with no line above it, past its end or on a hidden line, a span never closed, a path that is not
relative or is a directory's (`a/`), two files that are one (`a` beside `./a`) or of which one is the other's directory (`a` beside `a/b`), text before the first `@filename`. One text holds at most 16 files,
256 notes, 64 hidden spans and 64 expected codes. A page carries the notes as a list of `Note`s:
each a `NoteKind` (hover, completion, highlight, hidden, expect, note), a place in the code and its
text (`text`, or a completion's labels in `items`): a build's answer, or what you wrote. An `expect` note with
`items` allows exactly those error codes; one without allows any (`@noErrors`).

A fence's flag `notes` has its code read so where the site's build allows it (`allow: ["notes"]`,
below), and the language's manifest names its line comment; elsewhere the directives are code
like any other. The element gets the attribute `notes`, the code a reader sees (a hidden span is
kept in it), the setup a cut hides (after a `setup` part fence's), and child templates:
`<template data-after>`, `<template data-file="<path>">` for each file beside the code, and
`<template data-notes>`, the notes' places. A highlight is a word mark. `upgrade()` never reads
notes.

The element reads its templates while `notes` is on, and again when the page changes them. On
every editor a box shows a note's text, as text, under its line (on `plain`, at the line's end,
and a screen reader hears it with the field, after the line's number), a highlight marks its
range, and a hidden span's lines are not shown, while the code keeps them: a run and the language
server read the whole program, with the files beside the code and the text after it. No edit is
cut or refused for a hidden span: one that touches it (enters it, crosses its edge, covers it or
takes a line break beside it) is made whole and shows the span from then on, whether the reader,
a format, a rename or the site made it. In CodeMirror the cursor steps over a hidden span, the
gutter counts only the lines shown, and the files are folded above the code; on `plain` and
`none` a row above the code holds a button per file, which shows that file's text, read only, and
its place is kept from the first paint. The notes follow the
reader's edits, and are drawn only for the page's own code: a stored or shared program draws
none. A hover note is asked of the language server again once it runs and 500 ms after the reader
stops typing. While the document is foreign, no span is hidden.

The answers come from the language's own workers, under Node, after the site is built: the step
`notes` of `paidia pages <site> <playgrounds>` ([building.md](building.md#a-built-sites-pages)), or
the Astro integration's `notes: true`, which is `"notes"` in its `allow`. For each `<paidia-playground notes>` it asks the language
server for each hover and completion in the document a run sees (setup, prelude, code, the text
after), awaits its diagnostics, and writes the answers into `<template data-notes>` and as a box
after the note's line in the static view: `<small class="pg-note">`, empty, its text in
`data-text` and drawn by the sheet, so that the code's text stays what it was and no answer
reaches the page as markup. The build fails, naming the page, the playground and the line of the
code, for an error the notes do not expect (only severity 1; `@errors` is exact, `@noErrors`
allows any), an `@errors` code not reported, and a note with no answer. A page whose notes all have answers is
left as it is. `--timeout-ms <ms>` and `--diagnostics-ms <ms>` (`timeoutMs`, `diagnosticsMs` of
`buildPages`) give a slow server longer ([cli.md](cli.md#paidia-pages)). A package that publishes no diagnostics within `--diagnostics-ms`
has no error. One that declares `checking` and says it has ranges left to check
([protocol.md](protocol.md#521-stepping-checking-the-lines-in-view-and-a-tags-detail-d95)) is waited for until it has none, at most `--timeout-ms`; the build
fails if it is still checking then, unless the notes allow any error.

### Notes in your own words

`@note:` says something about the line above it. The reader sees a small number at the end of that line,
which opens the text.

```ts
const area = pi * r ** 2;
// @note: `**` is a power, and binds **tighter** than `*`.
// @note:
// @note: See [the operators](https://example.com/operators).
print(area);
```

- **The text** is Markdown, drawn as a language server's hover is: the same sanitizer, and a link names the
  host it opens. Lines that follow each other are one note, each a line of its text; an empty one starts a
  paragraph. No code in it runs. On paper and with scripts off the texts are a list below the code, with their
  code, bold, emphasis and links; other Markdown stands there as you wrote it.
- **The comment lines are not in the code**: the reader does not see, copy or run them, and an error names
  the line that the reader sees.
- **Numbers** go from top to bottom, through a prelude that is shown, the code and the text after it. A
  number stays when another note goes.
- **In a fixed part.** A part fence with the word `shown` (`prelude shown`, `after shown`) takes `@note:`
  too, once its playground has `notes`. No other directive is read there. Text after the code takes one only
  where it is shown.
- **The reader's edits** move a note with its line. It goes when all the text of the line it was written on is
  deleted, and comes back with Reset. Code from a link or the reader's own storage has no notes.
- **Without a script, and in print**, the numbers stand at their lines and the texts are a numbered list below
  the code, there with the Markdown as you wrote it, except that text between backticks is code.
- **An error of the build** names the line: a note with no line above it, below an empty or a hidden line, or
  with no text.

`paidia pages` has nothing to answer in them and leaves them as they are.

## Tabs

The same example in several languages or versions, one shown at a time (`<paidia-tabs>`):

````md
```python playground tab
print("hi")
```

```ruby playground tab
puts "hi"
```
````

The site's build turns the word on, with an option of each plugin and of the Astro integration, or with
`paidia pages --tab-groups Language`, which gives the text as both `label` and `sync`:

```ts
.use(remarkPlaygrounds, { dir, base, tabGroups: { label: "Language", sync: "language" } })
```

| `tabGroups` | Says |
|---|---|
| absent, `false` | the word means nothing: each playground stands on its own |
| `true` | neighbours with the word are one group |
| `{ label, sync }` | the same, and every group has these attributes: `label`, what the reader chooses, for screen readers; `sync`, the name under which a choice holds on every page |

- Neighbours have nothing between them but white space and the fences a playground takes (`setup`,
  `hint` and the like). A playground without the word, or a line of text, ends the group. One alone is a
  playground like any other.
- A tab's name is the fence's `label` (`label="3.13"`), else its language's.
- The word is the build's: it reaches no element, and a fence can set nothing else of the group. A
  stranger's fences may use it too, on a site that turns it on.

With no plugin, or for one group on a page, write the tags around the fences, each on a line of its own with
an empty line after it, where your Markdown lets HTML through.

## `allow` and `defaults`

Two more options of every plugin and of the Astro integration. Both are the site's build; no fence can set
them.

```ts
.use(remarkPlaygrounds, {
  dir, base,
  allow: ["toolbar", "keymap"],                  // more options a fence may give
  defaults: { editor: "basic", toolbar: "run reset" },   // given to every playground
})
```

| Option | What a fence that gives it can do |
|---|---|
| `toolbar` | Choose the toolbar's controls by name (`toolbar="run reset"`), a site's own included (`acme.submit`); `default` stands for the stock ones (`toolbar="default copy"`), `-name` leaves one out (`toolbar="default -reset"`), and `none` is no control. A playground that starts by itself (`autorun`, from the fence or your `defaults`) keeps Stop all the same: `toolbar=none` shows Stop alone. |
| `keymap` | Choose the editor's keys: `default` or `vim`. |
| `disable` | Turn editor features and server requests off (`semantic-tokens`, `signature-help`, `inlay-hints`, `completion`, `hover`, `definition`, `format`, `rename`, `references`, `highlight`, `folding`, `code-actions`, `search`, `closing-brackets`, `active-line`, `line-numbers`, `problems`, `syntax-highlighting`). With the last one the build leaves the fence uncoloured too. |
| `start` | Decide when the playground gets ready: `edit` makes the reader's browser download and start the engine on the first edit, `focus` when the editor is focused, `run` (the default) only on Run. |
| `live` | Name the outputs that run again after every change the reader types; the program itself only after their own press of Run. |
| `session` | Join the site's session of that name (`session=nb`; letters, digits, `.`, `_` and `-`, up to 64): the playground runs in the environment the site's own playgrounds of that name share, and sees what they defined. |
| `notes` | Write notes in the code (the flag `notes`, "Notes" above): hide lines of the code a run evaluates, add hidden text after it and files beside it, have the build answer hovers and completions, and put notes in Markdown on lines. |

- `allow` adds to the default list above; it holds only the seven names of the table. `start` and
  `live` change when a reader's browser downloads an engine and runs code, `session` puts the
  fence's code in the environment of the site's own cells, and `notes` hides code a run evaluates,
  so they stay out unless `allow` names them: name them for Markdown you write, not for Markdown
  strangers write. `upgrade()` never reads a session or notes.
- `defaults` takes the keys of `configure({ defaults })` but `share` and `storage`, spelled as there
  (`readOnly`, `runTimeoutMs`; [sites.md](sites.md#defaults-for-every-playground)), and writes each as the
  playground's attribute, so the static view has it too. They are the site's own words, and are not held to what a fence
  may write. A fence overrides a default only where it may give that option; `wrap=false`,
  `readonly=false`, `autorun=false` and `inputs=false` turn off what the build has on. A default that only
  `configure()` says in the page is not known to the build, and a fence's `false` does not reach it. `load` is one
  that no fence can give ([above](#before-the-script)).
- In a fence, a name outside both lists, or a value outside its vocabulary, is dropped. In `allow`
  or `defaults`, either is a `TypeError` when the plugin is made.

`precompute: "all"` has the outputs of every playground computed in the build, not only of the fences with the
word, and `precompute: false` of none ([building.md](building.md#a-built-sites-pages)). With `"all"`, a fence
that says `precompute=false` is left out, and so is one with the word `untested`.

## What a plugin writes

```html
<script type="module" src="/paidia/element/define.js"></script>   <!-- once per page, none with script: false; sandbox.js for a directory built with a sandbox -->
<paidia-playground language="python" base="/paidia/" id="area" title="Area" precompute markers="{2} ins={3} &quot;math&quot;">
  <pre class="pg-static"><code>…</code></pre>
  <template data-setup>…</template>        <!-- a part fence before it; a template for each hint -->
</paidia-playground>
```

The code ends with one line feed. It is coloured by the language's grammar (`pg-t-*` classes, no `style` attributes) and
marked: a marked line is `<mark class="pg-line-mark">` (`<ins class="pg-line-ins">`,
`<del class="pg-line-del">`) holding its line feed, a label is an empty `<span data-pg-label>` before that line feed, a word is
`<mark class="pg-word-mark">` (`pg-word-ins`, `pg-word-del`). `static.css` draws the `+` or `-` of an inserted
or deleted line, which is no part of the text. A diff fence keeps its signed text in the `<pre>`, and the element derives the after text. The text of the `<pre>` is exactly the code, so the element reads
it unchanged. A block for a language the playgrounds do not have is left as it is, but for a `hint` or
`solution`, which is removed. A group (`tab`) is one `<paidia-tabs>` around its playgrounds, in the place of
the last. Every playground has its language's name as `data-pg-name`: a tab without a `label` has it, and with scripts
off it stands above the code. A `setup`, and a prelude that is not `shown`, are there a second time, coloured and folded in one
`<details class="pg-static-prelude">` before the code. It shows on a page without scripts, and with `load="click"` or a Run
from the build until the playground is drawn. A character that turns the
letters after it (U+202A to U+202E, U+2066 to U+2069) stands in a `<bdi class="pg-turn" data-pg-turn="U+202E">`, where
`static.css` draws its number. With `load="click"` a
`<button type="button" class="pg-static-run" data-pg-act="run">Run</button>` stands first; markup of your own may hold the same, with the `<details>` if hidden code runs. With outputs
computed in advance, `<template data-outputs>` and a `<div slot="output-<id>">` per output follow (`renderStatic`
in `@paidia/core/static`); with `chrome="none"`, the editor alone, there is no such `<div>`. For a package that shows a group first, one `<div slot="output-<group>">` with a titled section
for each of its outputs stands in place of theirs: `precompute` reads the package's manifest, and `renderStatic` takes it from
its option `declared`.

## The plugins

| Pipeline | Entry |
|---|---|
| unified | `@paidia/core/remark`: `.use(remarkPlaygrounds, { dir, base })` before `remark-rehype` (`allowDangerousHtml: true`) |
| MDX (`@mdx-js/mdx` 3.1 and later) | the same plugin in `remarkPlugins`: `[[remarkPlaygrounds, { dir, base }]]`. It compiles `.mdx` and `.md` to JSX, which has no raw HTML, so the plugin writes the same elements as JSX; the page's `components` do not replace them |
| HTML already produced (`pre > code.language-x`), or after `remark-rehype` | `@paidia/core/rehype`: `.use(rehypePlaygrounds, { dir, base })`, which reads `code.data.meta`, `data-meta`, and `data-pg-id`, `-depends-on`, `-argv`, `-inputs`, `-title`, `-label`, `-tabs`, `-editor`, `-markers`, `-wrap` (off when `false`; the other flags only in the meta), and the names of `allow` |
| markdown-it: VitePress, Eleventy | `@paidia/core/markdown-it`: `md.use(playgroundsPlugin, { dir, base })` |
| Astro | the integration (`@paidia/astro`), for `.md` and `.mdx` pages; Sätteri and unified both |
| a Vite site | `@paidia/core/vite`: serves the built directory in development and in a preview, and copies it into the output for browsers |
| mdBook; Hugo with a render hook | no plugin: `paidia pages <site> <playgrounds>` after the generator writes the same from the fence's words in the HTML: the class of the `<code>` after `language-x`, or `data-meta` ([sites.md](sites.md#with-a-fences-words)) |
| MkDocs, Sphinx, Jekyll, Quarto | no plugin: they emit `<pre><code class="language-x">`; load the script with `data-upgrade` ([elements.md](elements.md)) |

`dir` is the built playgrounds directory and `base` where the site serves it. The three plugins
write the same HTML for the same Markdown (a test holds them equal).

`script: false` leaves out the script tag. Give it when the page's own bundle imports
`@paidia/core/element/define`: beside the tag that second copy fails with `two-copies`. A wrapper
(`@paidia/react`, …) is the exception: it uses the elements the tag defined, so its page may keep
the tag ([sites.md](sites.md)). A page without the tag calls `configure({ base })` if the
directory is not at `/paidia/` and neither the Vite plugin nor the Astro integration built the page, and `configure({ sandbox })` with the values the directory was
built for, which the tag's script would have set. The Astro integration takes the same option.

## Static HTML without a plugin

A build script of your own writes what the plugins write, with the language's grammar from the playgrounds directory:

```js
import { readFileSync } from "node:fs";
import { Highlighter } from "@paidia/core/highlight";
import { renderStatic } from "@paidia/core/static";

// The directory that `paidia site` wrote, and the grammar of one of its languages.
const read = (path) => JSON.parse(readFileSync(`public/paidia/${path}`, "utf8"));
const { path } = read("index.json").packages.find((entry) => entry.id === "python");
const grammar = read(path + read(`${path}manifest.json`).grammar.path);
const highlighter = new Highlighter([grammar]);

const html = renderStatic(
  { language: "python", code: "r = 2\nprint(3.14 * r ** 2)", markers: "{2}", attributes: { id: "area" } },
  { base: "/paidia/", highlight: (_, code) => highlighter.tokenize(grammar.scopeName, code) },
);
```

`outputs` in the first argument are results computed in advance, as snapshots. Without `highlight` the code has no colours
until the elements are there.

The `attributes` of the first argument are what a fence may say (`id`, `title`, `editor`, `readonly` and the like);
the site's own (`chrome`, `toolbar`, `load` and the rest) go into the `attributes` of the second, and are a
`TypeError` in the first. Words that a stranger wrote go through `fenceAttributes()` of `@paidia/core/data` before
they are the first argument's: it leaves out what a fence may not say.

With `notes: { comment: "//" }` (the language's line comment) in the options, it reads the code's
notes as a fence's flag `notes` does ("Notes", above), and the `@note:` lines of the parts in `shown`; a
directive it cannot follow, an empty comment, or a `diff` input is a `TypeError`. The option is the site's: nothing of `input` turns
notes on.

`parts` (`prelude`, `setup`, `tests`, `stdin`, `expected`), `hints` (a list) and `solution` in the first argument
are what the fences of these names give. In the second, `words.prelude` names a folded prelude, before the element's
script and without one, and `words.setup` one with a setup in it, `runButton` draws a Run before the element's script (on by itself with the attribute `load="click"`; give `false` for a
language with nothing to run), whose label is `words.run`, and `attributes: { "data-pg-name": "Python" }` the language there.

Pure: no DOM, no files and no Node API, so it needs neither a browser nor Node. The tests run it
under Node only; Deno, Bun and edge runtimes are untested. `itemsToHtml(items)` draws text, ANSI,
code, tables, diagnostics, verdicts and trees as escaped text in fixed tags, with no `style`
attribute, a formula as MathML of a closed list (its `alt` where it is refused), and a file as its
name (the playground that takes the copy over has the button). Of a table of more than 100 rows it
draws the first 100, below a line that says how many there are (`words.tableRows`); `text/html`, SVG
and a package's own kinds draw nothing (a renderer frame draws them), and a graph draws as text. An
image of pixels (PNG, JPEG, WebP) draws its `alt` as text, or an `<img>` if the option
`imageUrl(image)` gives a URL: write the image (its `kind`, and `base64`, the file) as a file of the
site, and return where. `paidia pages` does so, in `paidia-images/` at the site's root. An
image too large for a playground to draw is its `alt`, with `words.imageTooLarge` under it if you
give that sentence. The steps of a run are what the pane draws first: a row that opens the list of the first 100 steps
(a `<details>`, which reads with no script and adds no height while it is closed), the first step with its place
and title, and `words.traceMore` where the run has more. `words.traceShown` says how many steps the list holds of
how many there are, as `words.tableRows` does for a table; an image or a formula in a step is its words.

## The names of `@paidia/core/data`

The notation and the pure functions around it are `@paidia/core/data` (or `@paidia/data`). For a
Markdown pipeline of a site's own:

| Name | What |
|---|---|
| `fenceInfo(info)` | splits an info string into the language and the meta |
| `parseFence(meta, { regex })` | reads the meta into a `Fence` (its words, `attributes`, `markers`, `flags`, and `role`, a `FenceRole`: `prelude`, `setup`, `tests`, `stdin`, `hint`, `solution` or `expected`); `printFence(fence)` writes it back |
| `fenceAttributes(fence, allow)` | the one gate: the attributes a fence may give an element, cleaned, the names of `FENCE_ATTRIBUTES` and the `allow`ed ones of `ALLOWABLE_FENCE_ATTRIBUTES` (`FenceAttribute`, `AllowableFenceAttribute`). A pipeline must pass every fence through it |
| `Marker`, `printMarkers(markers)` | a marker as data (a line range, or a word or regular expression; `MarkType`: `mark`, `ins` or `del`), and the text of the `markers` attribute |
| `resolveMarkers(text, markers)` | the markers as places in a text: `ResolvedMarkers`, whose `lines` are `LineMark`s and whose `words` are `WordMark`s (columns in UTF-16 code units, at most 2000 words, no regular expression on a text over 1 MiB) |
| `splitDiff(code)` | a `diff` fence's code as the "before" and "after" texts: `SplitDiff`, with the `RemovedLine`s |
| `itemsToHtml(items, options)` | items as escaped HTML (above); `ItemsHtmlOptions` sets `tokens` (a `Tokenizer`, which returns `CodeToken`s for a code item), `words` (`ItemWords`, in the page's language, English by default: `error`, `warning`, `information` and `hint`, before a problem's message; `errorStream`, before the error stream, and `passed` and `failed`, before a verdict, for screen readers; `skipped`, before a skipped test, for every reader; `testsPassed`, with `{passed}` and `{total}`, above three verdicts or more; `tableRows`, with `{from}`, `{to}` and `{total}`, above a long table; and `imageTooLarge`) and `imageUrl` (the URL of an image of pixels, an `ItemImage`) |

