# Fences

For somebody who writes Markdown and wants code blocks that readers can run. A code block between two lines of
three backticks is called a fence. The words after its language say what becomes of it:

````md
```python playground id="area" title="Area" {2}
import math
r = 2
print(math.pi * r ** 2)
```
````

This is a playground with the caption "Area" and its second line marked. The notation is the same in every
tool that reads it: the plugins for Astro, Docusaurus, VitePress and others, and `paidia pages` for mdBook and
Hugo ([generators.md](generators.md) says which way is yours). The first part of this page is about writing
fences. The second, from [The plugins](#the-plugins) on, is for whoever sets up the site or writes a tool of
their own.

## The words of a fence

The language is the text up to the first space. The words after it are separated by spaces:

| Word | Means |
|---|---|
| `playground` | the block becomes a playground |
| `id="area"` | its name on the page, for links, for storage and for `depends-on` |
| `title="Area"` | a caption in the bar, before the language's name, which leaves where there is no room for both. Download names its file after it |
| `label="3.13"` | its name in a tab, and in the "Uses:" link of a playground that builds on it |
| `editor="none"` | how much of an editor: `none`, `plain`, `basic` or `full` ([playgrounds.md](playgrounds.md#the-editor)) |
| `readonly` | the reader cannot change the code |
| `wrap` | long lines break instead of scrolling |
| `inputs` | fields for input below the code: all of them, or a list of `stdin`, `argv` and `options` (choices and parameters) |
| `argv="--fast"` | the arguments of the program |
| `tabs="run"` | which outputs have a tab ([playgrounds.md](playgrounds.md#outputs-apart-marks-and-comparisons)) |
| `depends-on="defs"` | the playgrounds that this one builds on, by their `id` |
| `autorun` | it runs its own text when it comes near the visible part of the page ([sandbox.md](sandbox.md#autorun)) |
| `precompute` | its outputs are computed when the site builds |
| `{2}`, `ins={3}`, `"text"` and others | [marks](#marks) |
| `tab` | it stands in tabs with its neighbours ([Tabs](#tabs)) |
| `notes` | the code carries [notes](#notes), and can hide some of its own lines |
| `fails`, `untested`, `states` | [words for the build](#words-for-the-build) |

A value is bare (`id=area`) or quoted (`title="A & B"`). `\"` and `\\` stand for a quote and a backslash in
it.

More words are read only where your site's build turns them on: `tab` with [`tabGroups`](#tabs), and `notes`,
`toolbar`, `keymap`, `disable`, `start`, `live` and `session` with [`allow`](#allow-and-defaults).

## Parts of a playground

Some fences do not become a playground. They give their code to the next playground of the same language, and
are gone from the page:

| Word | The code is |
|---|---|
| `prelude`, `setup` | what runs before the reader's code, folded behind a line that says so |
| `prelude shown`, `after shown` | fixed code before or after the reader's, in the page and read-only |
| `tests` | the hidden tests of an exercise, which Check runs |
| `hint`, `solution` | help that the reader opens ([Hints and a solution](#hints-and-a-solution)) |
| `stdin` | the program's standard input. With `inputs` it is the text of the field until the reader types there |
| `expected` | the text that the run must show, which [the build](#words-for-the-build) checks. Nothing on the page reads it |

An exercise has several of them:

````md
```python tests
def test_double():
    assert double(2) == 4
```

```python playground id="double"
def double(x):
    return 0
```
````

`after` without `shown` is left out, with a warning. `shown` works on `prelude` and `after` alone.

### Hints and a solution

An exercise's help stands before its playground, in the playground's language:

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

The reader opens the hints one at a time, in this order, and the solution as the lines that it changes in
their code ([playgrounds.md](playgrounds.md#hints-and-a-solution)).

- **A hint is Markdown,** read as [a note](#notes-in-your-own-words) is: the same sanitizer, and a link names
  the host that it opens. The indentation that all its lines share is taken off. Put code between backticks,
  since `Array<T>` outside them is read as HTML. To put a fence in a hint, open and close the hint's own with
  four backticks.
- **The solution is code.** It takes the place of the reader's code if they ask for that, so write the whole
  program and no words around it. Of two solutions before one playground the last counts.
- **The page shows neither before the reader asks.** With scripts off there is no button to ask with, and they
  stay hidden.
- **They are no secret.** Both are in the page's source. A tool that takes the tags off a page and keeps the
  text, as some builders of feeds do, shows them.
- **A part that no playground takes is left out of the page:** after the last playground of its language, or
  help in a language that the playgrounds do not have. The build warns of it ([Mistakes](#mistakes)).
- **Where nothing reads these words,** a `solution` fence is a code block that everybody sees. That is so with
  [`data-upgrade` alone](generators.md#docs-generators). Write the playground in HTML there, with
  `<template data-hint>` and `<template data-solution>`.

## Marks

A mark draws attention to a line or a word, in the page and in the editor:

| Word | Marks |
|---|---|
| `{3}`, `{5-7}`, `{1,3-5}` | lines, counted from 1 in the reader's code |
| `ins={3}`, `del={2}`, `mark={4}` | the same as inserted, deleted or plainly marked. `mark` is the default |
| `{"A":6-10}` | lines with a label, which stands at the text of the first one |
| `"text"` or `'text'`, and `ins="x"` | every occurrence of the text, line by line |
| `bands` | each range of the code that an output links to in a colour, with the same number beside the line and in the output. There are eight colours, then they begin again |

- **Marks move with the text.** A range follows an edit, and a word's mark goes when its text is gone.
- **Colour is never the only sign.** A line has a bar, an inserted or deleted one a `+` or `-` too, a word a
  line below it, and a band its number. Forced colours draw an outline.
- **Screen readers** hear a word before every range and word in the editor, and a label before its line
  ("inserted: label"). The static view has the marks in `<ins>`, `<del>` and `<mark>`.
- **A range the wrong way round** is turned. One that names line 0 is dropped.

**To show a change,** write a fence with the word `diff`. A line that begins with `+` is inserted, one with
`-` deleted, and one with a space is kept. The sign is not part of the code:

````md
```python playground diff
-print("Hello")
+print("Hello, world")
 print("Bye")
```
````

The playground runs the text without the deleted lines. The editor, and the static code before it, draw the
inserted lines as marks and the deleted ones struck through, outside the document. `editor="plain"` draws
neither. A line with any other first character is kept whole.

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

- **Neighbours** have nothing between them but white space and the fences of their parts (`setup`, `hint` and
  the like). A playground without the word, or a line of text, ends the group. One alone is a playground like
  any other.
- **A tab's name** is the fence's `label` (`label="3.13"`), else its language's.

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

The word reaches no element, and a fence can set nothing else of the group. A stranger's fences may use it
too, on a site that turns it on. With no plugin, or for one group on a page, write the tags of `<paidia-tabs>`
around the fences, each on a line of its own with an empty line after it, where your Markdown lets HTML
through.

## Mistakes

A plugin says each thing that a playground's fence, or a part's, asks for in vain, once, with the document's
file and the fence as you wrote it:

```text
paidia: src/pages/loops.md: "reodonly" is no word of a fence: ```python playground reodonly
```

It says:

- a word or a name that it does not know, a name given twice, a quote that never closes, a regular expression;
- a value that is refused (`id=1a`), and a second playground with the same `id`;
- an option that the site's `allow` does not name, and `tab` where the site has no `tabGroups`;
- a mark that marks nothing in the code (of a `diff` fence: in the code after the change), and a mark or a
  flag on a part;
- a language that the playgrounds do not have. The fence stays a code block, but for a `hint` or a `solution`,
  which is left out;
- a part that no playground takes.

A fence with neither `playground` nor the word of a part is your page's own, whatever it says. So is one whose
`playground` is misspelt.

Two options of every plugin, of the Astro integration and of `paidia pages` (`--mistakes`, `--other-words`)
change that:

- **`mistakes: "error"`** fails the build, with all the mistakes of the document. `"off"` says nothing. The
  default is `"warn"`.
- **`otherWords: ["showLineNumbers", "frame"]`** names what another tool of your site reads from its fences: a
  word, the name of a `name=value`, or any other piece as it is written (`"/x/"`). A mark is never another
  tool's. One that marks nothing is said whatever the list holds.

Astro keeps what it rendered of a content collection, so a later build warns only of the entries that changed.
After a change of the integration's options, or of the languages, it renders all of them again.

## Words for the build

The build runs every playground of a site, as a reader's press of Run would, and fails where one ends with an
error. The Astro integration does so by itself, and `paidia pages` in its step `runs`
([building.md](building.md#a-built-sites-pages)). That is on your machine, with your rights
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

| Word | Means |
|---|---|
| `fails` | the run must end with an error. One that ends well fails the build, and so does one that never ends. In an exercise the word is about the code that the reader starts from |
| `untested` | the build does not run it, and computes no outputs for it, also with `precompute`. For a program that waits for a line of input, never ends, or needs what only a browser has |
| `states` | for a proof assistant: the build writes the goals after each sentence into the site, and the reader's Step needs no engine ([playgrounds.md](playgrounds.md#proof-states)). It goes with the others: `fails states` |
| `expected`, on a part before the playground | the text that the run shows |

**What `expected` is compared with:** the text that Copy gives of the output. It is the first output in the
playground's `tabs` that Run produces, else the package's first one. White space at the end of a line and
empty lines at the end do not count. Before an exercise with a solution, it is the solution's text.

**None of them reaches a reader.** In the page they are the words of `data-build` (`data-build="fails"`,
`data-build="fails states"`) and `<template data-expected>`, which you can write in HTML too. White space
separates the words, and another word fails the build. The step `runs` takes them out. Without it they stay in
the page's source, where nothing reads them. `fails` and `untested` make the build stricter, and `states`
makes its page bigger by one small template.

## Notes

With the word `notes`, comments in the code become notes on it, or hide a part of it. They are written as the
language's own line comment, here `//`, and are no part of the code. Your site's build has to allow the word
(`allow: ["notes"]`), and the language's package has to name its line comment (`editor.comments.line` in its
manifest). Elsewhere such lines are code like any other.

```ts
// @filename: lib.ts
export const pi = 3.14;
// @filename: main.ts
import { pi } from "./lib";
const area = pi * 2 ** 2;
//    ^?
```

Here the reader sees the last two lines of code. A box under `area` shows its type, which the language server
gave when the site was built.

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

To hide lines in the middle of the code, stand the two words around them. The reader does not see the import,
and it runs all the same:

````md
```python playground notes
r = 2
# ---cut-start---
import math
# ---cut-end---
print(math.pi * r ** 2)
```
````

**What the reader sees.** A box shows a note's text under its line (on `plain`, at the line's end). A screen
reader hears it with the field, after the line's number. A highlight marks its range. The files are folded
above the code. On `plain` and `none`, a row above the code holds a button for each file, which shows that
file's text, read only.

**Hidden lines** stay in the code: a run and the language server read the whole program, with the files beside
it and the text after it. The cursor steps over them, and the gutter counts only the lines shown. No edit is
cut or refused for a hidden part. One that touches it (enters it, crosses its edge, covers it or takes a line
break beside it) is made whole and shows the part from then on, whether the reader, a format, a rename or the
site made it.

**The notes follow the reader's edits.** They are drawn only for the page's own code: a stored or shared
program draws none. A hover note is asked of the language server again once it runs and 500 ms after the
reader stops typing. While the code comes from elsewhere, no part of it is hidden.

`upgrade()` never reads notes.

### Notes in your own words

`@note:` says something about the line above it. The reader sees a small number at the end of that line, which
opens the text.

```ts
const area = pi * r ** 2;
// @note: `**` is a power, and binds **tighter** than `*`.
// @note:
// @note: See [the operators](https://example.com/operators).
print(area);
```

- **The text** is Markdown, drawn as a language server's hover is: the same sanitizer, and a link names the
  host that it opens. Lines that follow each other are one note, each a line of its text. An empty one starts
  a paragraph. No code in it runs.
- **The comment lines are not in the code.** The reader does not see, copy or run them, and an error names the
  line that the reader sees.
- **Numbers** go from top to bottom, through a prelude that is shown, the code and the text after it. A number
  stays when another note goes.
- **In a fixed part** (`prelude shown`, `after shown`) `@note:` works too, once its playground has `notes`. No
  other directive is read there. Text after the code takes one only where it is shown.
- **The reader's edits** move a note with its line. It goes when all the text of the line that it was written
  on is deleted, and comes back with Reset. Code from a link or the reader's own storage has no notes.
- **Without a script, and in print,** the numbers stand at their lines and the texts are a numbered list below
  the code, with their code, bold, emphasis and links. Other Markdown stands there as you wrote it.
- **An error of the build** names the line: a note with no line above it, below an empty or a hidden line, or
  with no text.

### Answers from the language

The build asks the language for hovers and completions, after the site is built: with `"notes"` in the `allow`
of the Astro integration (or its `notes: true`), or in the step `notes` of `paidia pages <site> <playgrounds>`
([building.md](building.md#a-built-sites-pages)). It has nothing to answer in a `@note:`.

It runs the language's own workers under Node, asks for each hover and completion in the program that a run
sees, and waits for the language's problems. The build fails, naming the page, the playground and the line,
for:

- an error that the notes do not expect. Only errors count, not warnings. `@errors` is exact, and `@noErrors`
  allows any;
- a code in `@errors` that was not reported;
- a note with no answer.

A page whose notes all have answers is left as it is. `--timeout-ms <ms>` and `--diagnostics-ms <ms>`
(`timeoutMs`, `diagnosticsMs` of `buildPages`) give a slow server longer ([cli.md](cli.md#paidia-pages)). A
package that says nothing of problems within `--diagnostics-ms` has no error. One that declares `checking` and
has ranges left to check
([protocol.md](protocol.md#521-stepping-checking-the-lines-in-view-and-a-tags-detail)) is waited for until
it has none, at most `--timeout-ms`. The build fails if it is still checking then, unless the notes allow any
error.

## `allow` and `defaults`

These are two options of every plugin and of the Astro integration. They belong to the site's build, and no
fence can set them:

```ts
.use(remarkPlaygrounds, {
  dir, base,
  allow: ["toolbar", "keymap"],                  // more options a fence may give
  defaults: { editor: "basic", toolbar: "run reset" },   // given to every playground
})
```

| Option | What a fence that gives it can do |
|---|---|
| `toolbar` | choose the toolbar's controls by name (`toolbar="run reset"`), a site's own included (`acme.submit`). `default` stands for the stock ones (`toolbar="default copy"`), `-name` leaves one out (`toolbar="default -reset"`), and `none` is no control |
| `keymap` | choose the editor's keys: `default` or `vim` |
| `disable` | turn parts of the editor off, by the names in [the table](playgrounds.md#what-can-be-turned-off). With `syntax-highlighting` the build leaves the fence uncoloured too |
| `start` | decide when the playground gets ready: `edit` makes the reader's browser download and start the engine on the first edit, `focus` when the editor is focused, `run` (the default) only on Run |
| `live` | name the outputs that run again after every change that the reader types. The program itself runs only after their own press of Run |
| `session` | join the site's session of that name (`session=nb`; letters, digits, `.`, `_` and `-`, up to 64). The playground runs in the environment that the site's own playgrounds of that name share, and sees what they defined |
| `notes` | write [notes](#notes) in the code: hide lines that a run evaluates, add hidden text after it and files beside it, have the build answer hovers and completions, and put notes in Markdown on lines |

- **Allow these for Markdown that you write, not for Markdown that strangers write.** `start` and `live`
  change when a reader's browser downloads an engine and runs code. `session` puts the fence's code in the
  environment of the site's own cells. `notes` hides code that a run evaluates. `allow` holds only the seven
  names of the table. `upgrade()` never reads a session or notes.
- **A playground that starts by itself keeps Stop.** With `autorun`, from the fence or your `defaults`,
  `toolbar=none` shows Stop alone.
- **`defaults` takes the keys of `configure({ defaults })`** but `share` and `storage`, spelled as there
  (`readOnly`, `runTimeoutMs`; [sites.md](sites.md#defaults-for-every-playground)). It writes each as the
  playground's attribute, so the static view has it too. They are the site's own words, and are not held to
  what a fence may write.
- **A fence overrides a default** only where it may give that option. `wrap=false`, `readonly=false`,
  `autorun=false` and `inputs=false` turn off what the build has on. A default that only `configure()` says in
  the page is not known to the build, and a fence's `false` does not reach it. No fence can give `load`.
- **A name outside both lists,** or a value that does not fit, is dropped in a fence. In `allow` or
  `defaults`, either is a `TypeError` when the plugin is made.

`precompute: "all"` has the outputs of every playground computed in the build, not only of the fences with the
word, and `precompute: false` of none ([building.md](building.md#a-built-sites-pages)). With `"all"`, a fence
that says `precompute=false` is left out, and so is one with the word `untested`.

### Before the script

Two more options of the plugins and the Astro integration are about a playground before its script is there.

**`defaults: { load: "click" }`** makes every playground wait for the reader, so that a page of many examples
loads little more than its text. Each has a Run from the start. The first press runs the code that the reader
sees, and first the hidden code that a line above it opens. If that changes before it runs, or they had edited
it on an earlier visit, nothing runs, and they see the code as it is now with its Run. `"visible"` (the
default), `"idle"` and `"eager"` are the other values ([elements.md](elements.md)).

**`words: { run: "Ausführen", prelude: "Vorspann", setup: "Verborgener Code läuft zuerst" }`** are, in your
site's language, the label of that Run and the name of the line above the code that opens the code hidden
before it. The name is `prelude` where that is a prelude alone, and `setup` where a setup is in it. Such a
page has that line before the first press, and so has every page with scripts off. Without the option they are
"Run", "Prelude" and "Hidden code runs first".

## The plugins

| Pipeline | Entry |
|---|---|
| unified | `@paidia/core/remark`: `.use(remarkPlaygrounds, { dir, base })` before `remark-rehype` (`allowDangerousHtml: true`) |
| MDX (`@mdx-js/mdx` 3.1 and later) | the same plugin in `remarkPlugins`: `[[remarkPlaygrounds, { dir, base }]]`. It compiles `.mdx` and `.md` to JSX, which has no raw HTML, so the plugin writes the same elements as JSX; the page's `components` do not replace them |
| HTML already produced (`pre > code.language-x`), or after `remark-rehype` | `@paidia/core/rehype`: `.use(rehypePlaygrounds, { dir, base })`, which reads `code.data.meta`, `data-meta`, and `data-pg-id`, `-depends-on`, `-argv`, `-inputs`, `-title`, `-label`, `-tabs`, `-editor`, `-markers`, `-wrap` (off when `false`; the other flags only in the meta), and the names of `allow` |
| markdown-it: VitePress, Eleventy | `@paidia/core/markdown-it`: `md.use(playgroundsPlugin, { dir, base })` |
| Astro | the integration (`@paidia/astro`), for `.md` and `.mdx` pages; Sätteri and unified both |
| a Vite site | `@paidia/core/vite`: serves the built directory in development and in a preview, and copies it into the output for browsers |
| mdBook; Hugo with a render hook | no plugin: `paidia pages <site> <playgrounds>` after the generator writes the same from the fence's words in the HTML: the class of the `<code>` after `language-x`, or `data-meta` ([generators.md](generators.md#with-a-fences-words)) |
| MkDocs, Sphinx, Jekyll, Quarto | no plugin: they write `<pre><code class="language-x">`. Load the script with `data-upgrade` ([generators.md](generators.md#docs-generators)) |

- **`dir`** is the built playgrounds directory, and **`base`** where the site serves it. The three plugins
  write the same HTML for the same Markdown.
- **`script: false`** leaves out the script tag. Give it when the page's own bundle imports
  `@paidia/core/element/define`: beside the tag that second copy fails with `two-copies`. A wrapper
  (`@paidia/react`, …) is the exception. It uses the elements that the tag defined, so its page may keep the
  tag ([sites.md](sites.md#which-files-a-page-loads)). The Astro integration takes the same option.
- **A page without the tag** calls `configure({ base })` if the directory is not at `/paidia/` and neither the
  Vite plugin nor the Astro integration built the page. It calls `configure({ sandbox })` with the values that
  the directory was built for, which the tag's script would have set.

## What reaches the element

A fence may be written by a stranger, so the plugins pass on very little to the page.

**The build is another matter.** It runs the fences' code on your machine, not in a reader's sandbox, unless
you turn that off (`execute: false` in Astro, `paidia pages --no-execute`;
[building.md](building.md#the-build-runs-your-pages-code)). Leave it on only for pages whose authors you would
let run a program there.

What reaches the element:

| From a fence | Cleaned how |
|---|---|
| `id` | a plain name |
| `depends-on`, `tabs` | lists of names, `tabs` also of an output's parts (`run.figures`) |
| `editor` | `none`, `plain`, `basic` or `full` |
| `inputs` | the bare word, or a list of `stdin`, `argv` and `options` |
| `argv`, `title`, `label` | text without control characters |
| `readonly`, `precompute`, `autorun`, `wrap`, `diff`, `bands` | flags |
| `markers` | the plain marks, printed back |
| what the build's [`allow`](#allow-and-defaults) names | as each says |
| the [parts](#parts-of-a-playground) before it | text |

Never `remote`, `base`, `scope`, `storage`, `storage-key`, `share`, `load`, or any other name. `base` is the
site's own, written by the plugin.

A regular expression as a mark (`/regex/flags`) is never read from Markdown, nor by `upgrade()` and
`data-upgrade`. Only a pipeline of your own keeps it, with `parseFence(meta, { regex: true })`. The flags are
`gimsuy`. A pattern over 200 characters, or one that does not compile, is dropped.

**The limits** of a fence are 4000 characters after the language, 100 marks, 32 attributes, 32 flags and 1000
characters for a value. A text over 1 MiB gets no regular expression, and at most 2000 word marks are
resolved.

## What a plugin writes

```html
<script type="module" src="/paidia/element/define.js"></script>   <!-- once per page, none with script: false; sandbox.js for a directory built with a sandbox -->
<paidia-playground language="python" base="/paidia/" id="area" title="Area" precompute markers="{2} ins={3} &quot;math&quot;">
  <pre class="pg-static"><code>…</code></pre>
  <template data-setup>…</template>        <!-- a part fence before it; a template for each hint -->
</paidia-playground>
```

- **The code** ends with one line feed. The text of the `<pre>` is exactly the code, so the element reads it
  unchanged. A diff fence keeps its signed text there, and the element derives the text after the change.
- **Colours** are those of the language's grammar, as classes `pg-t-*` with no `style` attributes.
- **Marks:** a line is `<mark class="pg-line-mark">` (`<ins class="pg-line-ins">`,
  `<del class="pg-line-del">`) holding its line feed. A label is an empty `<span data-pg-label>` before that
  line feed. A word is `<mark class="pg-word-mark">` (`pg-word-ins`, `pg-word-del`). `static.css` draws the
  `+` or `-`, which is no part of the text.
- **A language that the playgrounds do not have:** the block is left as it is, but for a `hint` or `solution`,
  which is removed.
- **A group of tabs** is one `<paidia-tabs>` around its playgrounds, in the place of the last.
- **The language's name** is in `data-pg-name` of every playground. A tab without a `label` has it, and with
  scripts off it stands above the code.
- **A language without line numbers** has `data-pg-numbers="none"`, so the code stands where the editor will put it.
- **Hidden code:** a `setup`, and a prelude that is not `shown`, are there a second time, coloured and folded
  in one `<details class="pg-static-prelude">` before the code. It shows on a page without scripts, and with
  `load="click"` or a Run from the build until the playground is drawn.
- **A character that turns the letters after it** (U+202A to U+202E, U+2066 to U+2069) stands in a
  `<bdi class="pg-turn" data-pg-turn="U+202E">`, where `static.css` draws its number.
- **With `load="click"`** a `<button type="button" class="pg-static-run" data-pg-act="run">Run</button>`
  stands first. Markup of your own may hold the same, with the `<details>` if hidden code runs.
- **Outputs computed in advance** follow as `<template data-outputs>` and a `<div slot="output-<id>">` for
  each output. With `chrome="none"`, the editor alone, there is no such `<div>`. For a package that shows a
  group first, one `<div slot="output-<group>">` with a titled section for each of its outputs stands in place
  of theirs.
- **Notes** (`notes`): the element gets the attribute `notes`, the code with its hidden parts, the setup that
  a cut hides (after a `setup` part's), and the templates `<template data-after>`,
  `<template data-file="<path>">` for each file and `<template data-notes>`, the notes' places. A highlight is
  a word mark. An answer is also a `<small class="pg-note">` after the note's line, empty, with its text in
  `data-text`. The sheet draws it, so the code's text stays what it was and no answer reaches the page as
  markup.

## Static HTML without a plugin

A build script of your own writes what the plugins write, with the language's grammar from the playgrounds
directory:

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

Without `highlight` the code has no colours until the elements are there. The function is pure: no DOM, no
files and no Node API. The tests run it under Node only. Deno, Bun and edge runtimes are untested.

**The first argument** is what a fence may say:

| Member | Holds |
|---|---|
| `attributes` | `id`, `title`, `editor`, `readonly` and the like. The site's own names (`chrome`, `toolbar`, `load` and the rest) are a `TypeError` here |
| `parts` | `prelude`, `setup`, `tests`, `stdin` and `expected`, as the fences of these names give |
| `hints`, `solution` | a list, and a text |
| `outputs` | results computed in advance, as snapshots |

Words that a stranger wrote go through `fenceAttributes()` of `@paidia/core/data` before they are the first
argument's. It leaves out what a fence may not say.

**The second argument** is the site's:

| Member | Does |
|---|---|
| `attributes` | the site's own (`chrome`, `toolbar`, `load`), and `{ "data-pg-name": "Python" }` for the language's name |
| `notes: { comment: "//" }` | reads the code's notes as the word `notes` does, and the `@note:` lines of the parts in `shown`. The text is the language's line comment. A directive that it cannot follow, an empty comment or a `diff` input is a `TypeError`. Nothing of the first argument turns notes on |
| `words.prelude`, `words.setup` | name the folded prelude, and one with a setup in it, before the element's script and without one |
| `runButton` | draws a Run before the element's script, with the label `words.run`. It is on by itself with the attribute `load="click"`. Give `false` for a language with nothing to run |
| `declared` | gives the manifest of the language that it is called with. The tabs then have their room from the start, and the output that the playground shows first is the one drawn, a group too |

### Items as HTML

`itemsToHtml(items)` draws results without a page. What it draws is escaped text in fixed tags, with no
`style` attribute:

| Item | Drawn as |
|---|---|
| text, ANSI, code, tables, diagnostics, verdicts, trees | themselves. Of a table of more than 100 rows, the first 100, below a line that says how many there are (`words.tableRows`). The line keeps the room of its two buttons |
| a formula | MathML of a closed list, or its `alt` where it is refused |
| a graph | text |
| a file | its name, and the room of its button. The playground that takes the copy over has the button |
| an image of pixels (PNG, JPEG, WebP) | its `alt`, or an `<img>` if the option `imageUrl(image)` gives a URL. Write the image (its `kind`, and `base64`, the file) as a file of the site, and return where. `paidia pages` does so, in `paidia-images/` at the site's root. One too large for a playground to draw is its `alt`, with `words.imageTooLarge` under it if you give that sentence |
| the steps of a run | what the pane draws first: a row that opens the list of the first 100 steps (a `<details>`), the first step with its place and title, and `words.traceMore` where the run has more. `words.traceShown` says how many of how many. An image or a formula in a step is its words |
| the state of a program | itself, a list. With the option `view: "cells"`, for a part of an output that shows it so: the memory cells, and `words.stateUnused` for how many are left out |
| the goals of a proof | text |
| a sound | what is heard and what is said in it, with the room of the player. With the option `view: "wave"`, for a part of an output that shows the wave: what is heard and the names of its tracks, in the room of that |
| a canvas | its `alt` |
| `text/html`, SVG, a package's own kinds | the item's `text`, if it has one: a frame draws them on the page. An SVG keeps its room, and its title stands for a text |

## The names of `@paidia/core/data`

The notation and the pure functions around it are `@paidia/core/data` (or `@paidia/data`), for a Markdown
pipeline of your own:

| Name | What |
|---|---|
| `fenceInfo(info)` | splits an info string into the language and the meta |
| `parseFence(meta, { regex })` | reads the meta into a `Fence` (its words, `attributes`, `markers`, `flags`, and `role`, a `FenceRole`: `prelude`, `setup`, `tests`, `stdin`, `hint`, `solution` or `expected`); `printFence(fence)` writes it back |
| `fenceAttributes(fence, allow)` | the one gate: the attributes a fence may give an element, cleaned, the names of `FENCE_ATTRIBUTES` and the `allow`ed ones of `ALLOWABLE_FENCE_ATTRIBUTES` (`FenceAttribute`, `AllowableFenceAttribute`). A pipeline must pass every fence through it |
| `Marker`, `printMarkers(markers)` | a marker as data (a line range, or a word or regular expression; `MarkType`: `mark`, `ins` or `del`), and the text of the `markers` attribute |
| `resolveMarkers(text, markers)` | the markers as places in a text: `ResolvedMarkers`, whose `lines` are `LineMark`s and whose `words` are `WordMark`s (columns in UTF-16 code units, at most 2000 words, no regular expression on a text over 1 MiB) |
| `splitDiff(code)` | a `diff` fence's code as the "before" and "after" texts: `SplitDiff`, with the `RemovedLine`s |
| `itemsToHtml(items, options)` | items as escaped HTML (above); `ItemsHtmlOptions` sets `tokens` (a `Tokenizer`, which returns `CodeToken`s for a code item), `words` (`ItemWords`, in the page's language, English by default: `error`, `warning`, `information` and `hint`, before a problem's message; `errorStream`, before the error stream, and `passed` and `failed`, before a verdict, for screen readers; `skipped`, before a skipped test, for every reader; `testsPassed`, with `{passed}` and `{total}`, above three verdicts or more; `tableRows`, with `{from}`, `{to}` and `{total}`, above a long table; `tablePrevious`, `tableNext` and `download`, the buttons whose room the copy keeps; and `imageTooLarge`) and `imageUrl` (the URL of an image of pixels, an `ItemImage`) |
| `parseNotation(text, comment)` | the notes of a code as a `Notation`: the code without directive lines (hidden parts kept in it, as offsets), the setup, the text after, the `SiblingFile`s, the `NoteRequest`s (each a hover, completions, a highlight or your own note at a line and column) and the expected errors |
| `Note` | a note of a page: a `NoteKind` (hover, completion, highlight, hidden, expect, note), a place in the code and its text (`text`, or a completion's labels in `items`). An `expect` note with `items` allows exactly those error codes, and one without allows any |
| `ATTRIBUTES` | the table of `<paidia-playground>`'s attributes by name, read-only: `Attributes` maps each `PlaygroundAttribute` to its `AttributeColumns`. `type` is how its value is read, `values` the words that it takes, and `content` which notation may set it: `fence`, `upgrade`, `static` (a `ContentNotations`) |

- **`parseFence` never throws and says nothing.** A word that is not understood is skipped, and a quote or a
  brace that never closes skips to the next white space. A plugin says what was skipped.
- **A directive that `parseNotation` cannot follow** throws an error whose `name` is `"NotationError"` and
  whose `line` is the line of the source. That is: a note with no line above it, past its end or on a hidden
  line; a hidden part never closed; a path that is not relative or is a directory's (`a/`); two files that are
  one (`a` beside `./a`), or of which one is the other's directory (`a` beside `a/b`); text before the first
  `@filename`.
- **One text holds** at most 16 files, 256 notes, 64 hidden parts and 64 expected codes.
