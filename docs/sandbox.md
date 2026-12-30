# The sandbox

A playground runs code that you did not write, on your page: the reader's own, and programs that strangers send by a link. This
page is for whoever answers for that site. It says what such a program can do to your reader and your site, what it cannot, and what
you give up with each setting. Read [In short](#in-short) for the answer, and the section of a setting before you change it.

## In short

Every program runs in a **sandbox frame**: an invisible `<iframe>` that the browser treats as a site of its own, with no network. The program itself is
in a worker inside that frame. This is so with no setting at all, in Chromium, Firefox and WebKit.

**What can a program do, also a stranger's from a link?**

| It might try to | At the default |
|---|---|
| read or change your page, its cookies or its storage | No. The frame has an origin of its own, with no access to the page. |
| send something out, or load something | No. The frame has no network. [Residual risks](#residual-risks) has the few connections that a package's own renderer can open, if you let it draw. |
| run before the reader presses Run | A stranger's program, never. A program of your own page runs by itself only if you marked it [`autorun`](#autorun). |
| draw markup or a script into your page | No. Output is text. HTML output and drawings of a package are in sandboxed frames of their own. |
| use the camera, the microphone, the location, payment | No. |
| read what is in other playgrounds of the page | In part. Programs of one language share an engine and can read each other's text there. A stranger's programs have an engine of their own, apart from yours. None can send anything on. |
| use up the processor or the memory | Yes, until the reader presses Stop or a limit ends the run. A program that takes all memory can make the other running playgrounds of the page fail. In Firefox and WebKit it can crash the page. |
| build a precise clock, which timing attacks need | Not a stranger's program. One of your own pages can, in a language with a variant for [threads](#threads). |
| mislead the reader | Yes, with what it prints in its own output. It can also offer a file to download, which only the reader's press saves. |

**What loosens this?** Only you can, from your own script and your build: never a page's text, a link or a language package. These values of
[the `sandbox` setting](#the-sandbox-setting) give something up:

| Value | What you give up |
|---|---|
| [`network: [ … ]`](#network) | Your own programs can send all they see, and what the reader typed, to the hosts in the list. The hosts can send them code. |
| [`renderers: "package"`](#renderers), or a list | The renderers of those packages run. In some browsers they can open connections to hosts they choose ([Residual risks](#residual-risks)). |
| [`canvas: "on"`](#canvas) | Your own programs read the keys and the pointer while the reader has the focus on their canvas. |
| [`consent: "site"`](#running-on-a-remote) | Nobody asks the reader before their code goes to your server. |

A stranger's program gets none of this. **Code from a link or another user runs at the default, whatever you set.** It has no network, no canvas and no
package renderer, and it goes to your server only after the reader agreed in a question of its own. No setting ever uses
`allow-same-origin`. The other keys, `autorun`, `markup` and `threads`, can only make the default stricter.

**What is left to you:**

- Never add `'unsafe-eval'` or `'wasm-unsafe-eval'` to your page's own policy. Only the frame's has them.
- Send the headers of [hosts.md](hosts.md). On a host that sends none, [a few protections are lost](hosts.md#what-is-lost).
- If other people write content for your pages, the code in it counts as yours, not as a stranger's. Read
  [Pages with content from strangers](#pages-with-content-from-strangers).
- Read [what the default does not close](#what-the-default-does-not-close).

## The default

The default is fixed by tests: of what a hostile program can reach, and of the frame documents and header files, which are held to stored
copies. None of it needs configuration. In detail:

**The frame has no origin.** The workers of an engine run in an `<iframe sandbox="allow-scripts">`, never with `allow-same-origin`, served from
your site or written into the page. (An *engine* is a language that is loaded and running.) The frame's origin is opaque: no cookies, no
`localStorage`, no access to the page's DOM.

- The frame document is the elements' own: the default base's `frame/`, or the copies that the loader
  pins. A language package's `index.json` never chooses it, whoever serves the package.
- A frame serves one engine, and keeps the WebAssembly it compiled from that package's files for its
  workers until the page removes it (the engine closes, needs another policy, or the frame no longer answers); a worker never
  hands it a compiled module.
- Large files of a language can be stored as brotli. A second such frame unpacks them as they come, one for an engine at
  most, with a script of Paidia's own and nothing of the package's code. It is removed with the last of them, or when the
  engine closes.

**It has no network.** The frame and its workers have a policy of `default-src 'none'`, sent as a header and written in the
document. A program's `fetch` answers only with the package's own files. A [remote](#running-on-a-remote) is the one way that code
leaves the machine, and only by a control that names the host.

**Nothing runs until the reader acts, or your page says so.** Nothing runs on load, from a link or from storage. Two exceptions are yours to
make. A playground that your own page marked `autorun` runs its own, unchanged text when it comes near ([Autorun](#autorun)).
`preload="engine"` starts a language with no program, and tells it nothing
([An engine started ahead](#an-engine-started-ahead)).

**Stop ends a run at once.** If the worker did not end the run itself, the worker is ended a second later, or sooner where another run waits for
it. In Chromium a worker that computes goes on for 2 s after that, and for 2 s more for each worker that a worker of
it made.

**What your page reads has a bound.** What a run prints has a limit. Of anything else, a worker may send about 20 million
characters, and a package's workers together about 4 million more each second. A worker that sends more is stopped as one that
failed, and none of it is read after that. To read 4 million took a laptop at most 0.17 s; a slow phone may take four times as
long.

**Every message is checked.** Both sides validate what the other sends, and output is text, never markup. The MathML of a formula is
read into a closed list of elements that hold text and lay it out, with no link, style or handler. Renderers and `text/html` output run in a
sandboxed frame of their own.

**No browser feature is open.** Frame documents are served with a `Permissions-Policy` that denies each feature every tested browser
knows: camera, microphone, geolocation, `sync-xhr`, payment and the rest. A host that sends no headers loses this one and the
`Connection-Allowlist` of the renderer frame ([Residual risks](#residual-risks)), and keeps the rest.

**No memory is shared.** No frame, served or inline, shares memory or has the precise clock that comes with it, except those made for
[threads](#threads). On a page that your site isolates as a whole, the elements open no other frame. The rendered headers take the site's
`Cross-Origin-Embedder-Policy` and `Document-Isolation-Policy` off every frame document. On a host that takes none off they replace them
with `unsafe-none` and `none`.

**Code from a CDN is checked by its hash.** Through `embed.js` or `defineFrom()`, every module that runs on your page runs only with its SHA-384
from the pinned table. Modules import each other through the page's import map, never relative to the address a response came
from. So whatever a CDN redirects, no byte that differs from the table's runs. Without the import map, or in a browser without
import maps, nothing from the CDN runs ([cdn.md](cdn.md#the-import-map)). Files that the page serves from its own origin are
its own code, unchecked.

**The frame says which policy it has.** It reports its policy when it starts, and the page refuses a frame whose policy is not the one it
expects (error `sandbox-mismatch`). This catches a host that serves the wrong file. A hostile document could report anything, which is
why the page opens only the elements' own documents.

## Programs from elsewhere

A program is **foreign** when neither your site nor the reader wrote it. It can come from:

- a share link (`share`), also one that is pressed while the page is open: its program then takes the place of a code that the reader left alone;
- another user's stored entry (`openKey`);
- a collaborator's change (`applyChanges`);
- the page that frames the [framed embed](framed-embed.md) (`embed/`);
- a language package that your site did not list.

A link and a stored entry hold code and input, never files or hidden code. They may name an example of the language package: its files
then come from the package, each checked against its hash, and are gone once your page sets a text of its own.

### What foreign code cannot do

**It does not run from your script.** `run()` with `by: "site"` is your site's call, not the reader's. A page that called it on load would run a
stranger's link without anyone pressing anything. So it is refused with the error `foreign-code` until the reader has run that same
text. Code that the reader typed runs from your script, and so does code that you set yourself, with [one exception](#a-text-of-your-own-that-counts-as-foreign).

**No worker sees it before the press.** This holds for the language server too: a foreign document gets no diagnostics, hover or completion until
the reader presses Run, Activate, Step, Format, Rename or Code actions.

**It runs in an engine of its own,** at the default, on every page, whatever `sandbox` says. So does a foreign package.

**No view draws what it printed,** except the framework's own: no view of yours, no package's renderer and no link of the package's.
This stays so when your site then gives the playground other code. The output's snapshot says `foreign: true` until another run fills it,
also in a copy that your site stores and gives back.

**A foreign package** is one whose directory is neither the elements' own nor one that `configure({ sources })` lists. It has an empty grammar, no
renderer, and never runs on a remote. A package that needs an `integrity` pin and has none is not read at all (error
`integrity-required`).

### What the reader sees of it

A press runs what the page shows.

- A `setup` and a prelude, also a stranger's in Markdown, are folded behind a line above the code that opens them. With a setup the line
  says that hidden code runs first.
- An exercise's `tests` are not shown: Check runs them.
- Some characters turn the letters after them, so that code looks like other code (U+202A to U+202E, U+2066 to U+2069). They are drawn as
  marks with their numbers and turn nothing, whoever wrote the code. The `plain` editor names them in a line below the field. They stay
  in the code: what runs, is copied and is stored is unchanged.

**Markup from a server or a package** becomes nodes in one place. A link shows its host after its words, `(host)`, in a `<bdi>` that keeps the
words before it from reordering it. A link whose query and fragment together are over 64 characters is its text only. The character
U+202E, which draws what follows it backwards, is left out of every text, a tooltip's too.

### Whose code it is

Each playground records where its code came from, and the snapshot says it (`provenance`):

| `provenance` | The code is |
|---|---|
| `site` | the site's: an attribute, a template, a `<pre>`, `code` set by the site's script |
| `reader` | the reader's: typed over the site's code, or stored by the reader |
| `foreign` | from a link, another user, a collaborator, an edit in the editor that does not show it is the reader's, or the framed embed's parent |

**A document is as foreign as its most foreign part:** the code, the setup, a prelude, a cell it builds on, or a file that another
playground makes. A playground in a foreign package counts there as foreign whoever wrote its code, since an example of that package may be in it.

**It stays foreign** until `reset()`, or until the site gives it other text.

- `code = …` keeps it foreign if a playground of the page holds that foreign text, or held it before other text took its place.
  `loadText(text, { provenance })` states one.
- It stays foreign if the editor does not take the new text, because an extension of yours filters it.
- After `reset()` or the site's other text, an undo or redo that goes back to before it makes the document foreign again. The undo of
  what the reader typed since stays theirs. The `plain` editor, and one of your own without `markHistory()`, cannot tell the two apart: there every
  undo or redo makes it foreign.
- `undoReset()`, the Undo reset button, gives back the text that Reset replaced as whose it was then: foreign text is foreign again.
- An exercise's "Use the solution" changes the code and leaves its provenance as it is. A text that came from elsewhere is
  foreign as a solution too. Its Undo gives the replaced text back as whose it was.

**What the reader types** after their first press on a foreign document carries what they admitted.

**A stored entry is foreign** unless it says that it is the reader's. The built-in storage saves foreign text that the reader edited as foreign, so it is
foreign again after a reload. The entry of a storage adapter of your own says so itself.

### Your own Run button

A Run button of your own names what it does and passes the event on:

```html
<button id="site-run" type="button" data-pg-act="run">Run</button>
```

```ts
button.addEventListener("click", (event) => pg.run(undefined, { by: event }));
```

**The rule.** The button has `data-pg-act="run"` (or `command="--run"`, or stands in `<paidia-control name="run">`),
`type="button"`, a text of its own and no `<label>`. Without them it works in all your tests, since it runs your page's own code,
and is refused (`foreign-code`) for a reader who came by a link with code in it.

There are more ways to draw one: [as an element](playgrounds.md#buttons-of-your-own) and [from a script](model.md#buttons-drawn-by-a-script).

### What counts as the reader's press

This is the exact rule behind the button above. `by` is the event that caused the call, or `"site"` for a call of your site's own. An event counts if all of
this holds:

- the browser made it (it is trusted), and it is of the page's own realm;
- it is a click, Enter or Space, Mod+Enter, or a `command` from a trusted click;
- it is younger than 5 s, and no other playground used it;
- for a foreign document, the control pressed names the act.

**These name an act:** the toolbar's Run, the notice's buttons, a site's button as above, and Mod+Enter in the editor. The
control pressed is the first button or `<paidia-control>` on the event's path, before any field, editor or playground.

The buttons that ask for a check name `activate`: Step and its two neighbours, Format, Rename, Code actions, and Run where the language has nothing to
run and it says Activate. Their press admits the document for the language server, not for a run.

**These name none,** and agree to no remote's host either:

- a click in the editor;
- an element around the button, or around a playground;
- a control your site defined (`defineControl`): `control()` drops `act` from its state;
- a click the browser gives a button for the press of something else: of its `<label>`, by the label's access key, or by Enter in a field
  of the form that the button submits. A `<label>` is also the name that an assistive tool reads for the button. So with such a tool every
  press of a labelled Run is refused a document from a link. The button's own `accesskey`, and an assistive tool's press
  of a button with no label, do count. On a button that submits a form they do not count if the last key before was in another field of that form;
- Enter and Space on a button that has the focus from such a click, or from a link to its `id` (the page's address too), until a
  pointer goes down on it or the reader's own key brings the focus back (Tab away and back).

**These are no press at all:**

- `click()`, `dispatchEvent`, an object that looks like an event, a `Proxy` of one, and an event from another frame's realm;
- a key held down, by its repeats or by the click the browser gives for one;
- a key that was down when the focus moved, until it is released: Enter held on Run does not answer the question that takes the focus. Space
  clicks when it is released, so held on a button and released there it is one press;
- a key while an input method composes a character.

**When the text changes under the finger.** A press is made when the pointer or the key goes down, whatever other key is pressed
before the release. A foreign text that comes between the two is not admitted. Nor is one admitted by a tap that began beside a button
which the page then moved under the finger. The output says that the run was refused.

**When the playground moved the focus.** It gives a control the focus when what had it goes: the line for the program's input as the
program ends, a question as it is answered, a frame as its output is cleared. The reader may still be typing then. So Enter and Space on
that control do nothing

- in the first half second, and in the half second after one that came too early. A button of an item that takes the place of the one the
  reader has just pressed has the first alone: who presses on steadily is not at something else;
- while the reader writes a line there, until its Enter (for Space on any control but Send, until a second after the last character);
- where they would run a foreign document on which the reader has not pressed Run, until the reader's own key or pointer brings the
  focus.

The Send of the question before a remote follows the same rule. The question takes the focus only if the reader has pressed nothing since
the press that raised it, has not left the page and has the focus nowhere else, however late it comes.

**A feature of your site** is never handed a press. Its `beforeRun` and `hold` are told the kind of the start (`"reader"`, `"site"`,
`"auto"`), not the event.

### A text of your own that counts as foreign

A text that a playground of the page had from a link, another user or a remote change is foreign when you set it again, also if it is
your own example. Only a visitor who came by such a link sees that: your `run()` is refused, and the text waits for the reader's
press. The same goes for a text that the reader typed in foreign code.

If the text is yours, say so: `loadText(text, { provenance: "site" })`. It is then yours again, there and as long as no other
playground of the page holds it as a stranger's.

### If your site keeps texts

A site that reads texts from `code` and gives them back later (tabs, an undo button) keeps `provenance` beside each. Give a foreign one back with
`loadText(text, { provenance: "foreign" })`.

A foreign text that you set again stays foreign by itself, but that is only a net, and for whole texts. The page knows what its
playgrounds hold now, the last 256 they had (as each was given, and as it was when other text replaced it) and at least the last 32
steps of the reader's typing in foreign code. Spaces, tabs and line breaks make no difference. The code a playground
starts with is the site's; a `<paidia-playground>` that had not loaded yet when your page wrote such a text into it does not take it
for its own.

### If you write an editor or an extension

**A CodeMirror extension of yours** can make an edit. It is the reader's in two cases:

- It names a `userEvent`, as CodeMirror's typing, completion, search and nearly all its commands do.
- It is made while the editor handles the reader's own key, press, paste, cut or drop.

Any other edit is text from elsewhere, as `applyChanges()` brings it: the code is foreign, and `playground-change` says `by: "foreign"`. So
an extension that edits later (in a timer, after a request, in answer to another edit) names the user event if the edit is the
reader's: `view.dispatch({ changes, userEvent: "input.format" })`. One that brings other people's edits, as `yCollab` of
`y-codemirror.next` does, names none.

**An [editor of your own](model.md#an-editor-of-your-own)** says in `onLocalChange` what kind of change each is:

- It says `history` of an undo, a redo and any other way it brings earlier text back: a local history, a restored draft, a kill ring. None of
  these is `typed`.
- It has `markHistory()` only if it can count its steps both back and forth. It says `history` of each step it cannot count: one joined with
  a step from before the mark, dropped by a trimmed history, rebased on a change from outside, or of a second undo stack.
- Give each playground an editor with an empty history. One reused from another playground brings its steps along.
- Another writer's text goes in through `applyChanges`. A change that your editor reports as `remote` by itself makes the code foreign too.
- An editor with the optional `history` (is there a step back or forth, and the steps) gets the Undo and Redo buttons a page names. A step
  they take is told as any other.

## Pages with content from strangers

A site that shows Markdown or HTML from people it does not know (comments, a wiki, a forum) treats their fences as its own content: a
fence of the page is the page's code. Do this:

| Do | Because |
|---|---|
| `configure({ sandbox: { autorun: "off" } })` | their fence could mark itself [`autorun`](#autorun) |
| `threads: "off"` beside it | a program with [threads](#threads) can build a precise clock for timing attacks |
| list no [`network`](#network) | their programs could send what they see to your hosts |
| no `preload` in `defaults` ([An engine started ahead](#an-engine-started-ahead)) | their fence would choose what every visitor downloads or starts |
| build with `--no-execute`, or `execute: false` ([building.md](building.md#the-build-runs-your-pages-code)) | your build runs the programs of the pages on your machine |
| give each author's playgrounds a `scope` of their own | programs in one engine [read each other's text](#what-the-default-does-not-close) |
| take `data-pg-act`, `command`, `commandfor`, `popovertarget`, `for`, `form` and `accesskey` out of their markup | their buttons and labels could [press your controls](#residual-risks) |
| perhaps `markup: "text"` ([Markup](#markup)) | no HTML is then made from a language server's words |

Together, for a site that serves its comments. The build:

```sh
paidia site public/paidia --base /paidia/ --autorun off --threads off --markup text node_modules/@paidia/lang-python
paidia pages dist dist/paidia --no-execute       # if your build has this step: it runs no code of the pages
```

The script of the page says the same as the build ([why](#the-build-must-say-the-same)):

```js
import { configure } from "@paidia/core/element/define";

configure({ sandbox: { autorun: "off", threads: "off", markup: "text" } });
```

A page with a script tag needs no `configure()`: it loads `/paidia/element/sandbox.js` in place of `define.js`, and that file makes the
call. Your server then writes each comment's playground with the scope of its author, and the code escaped:

```html
<script type="module" src="/paidia/element/sandbox.js"></script>

<paidia-playground language="python" scope="author-17">
  <pre><code>print("a comment's program")</code></pre>
</paidia-playground>
```

What is left is your sanitizer's: it takes the attributes of the table out of what people wrote.

## The `sandbox` setting

```ts
import { configure } from "@paidia/core/element/define";

configure({ sandbox: { consent: "notice" } });
```

`configure({ sandbox })` in your own script is the only place where the setting is read. A fence, a `data-pg-*` attribute, an element attribute,
`upgrade()`, `embed.js`'s `data-*`, `index.json`, a package's manifest, a message, the URL and stored data cannot set or change it. Otherwise a
page that shows other people's Markdown, or merges third parties' indexes, could lower its own sandbox.

The setting holds these keys:

| Key | Values | Does |
|---|---|---|
| `network` | `[]` (default), a list of origins | The origins that your own programs may reach. See [Network](#network). |
| `renderers` | `"built-in"` (default), `"package"`, a list of package ids | `"built-in"`: a package's renderers do not run. `"package"` or ids: those packages' own renderers run. See [Renderers](#renderers). |
| `autorun` | `"marked"` (default), `"off"` | `"marked"`: a playground that the page marks `autorun` runs by itself, under the rules in [Autorun](#autorun). `"off"`: every mark is refused, and no engine is started ahead of the reader. |
| `threads` | `"auto"` (default), `"off"` | `"auto"`: a package's variant that needs threads runs where its frame can be isolated. `"off"`: no frame is isolated, and the package's next variant runs. See [Threads](#threads). |
| `markup` | `"html"` (default), `"text"` | `"html"`: a language server's Markdown (hover, completion, signature help) becomes nodes in the one sanitiser. `"text"`: it is shown as text. See [Markup](#markup). |
| `canvas` | `"off"` (default), `"on"` | `"off"`: no program has a canvas, and a package shows a still picture. `"on"`: your own programs may draw while they run, and read keys and pointer. See [Canvas](#canvas). |
| `consent` | `"notice"` (default), `"ask"`, `"site"` | How the reader agrees before code goes to your remote. See [Running on a remote](#running-on-a-remote). |

A page that sets nothing and marks nothing downloads no code for the switches.

### The build must say the same

The frames, the headers and the record in `index.json` are made when the directory is built. So give every switch but `consent` to the build too:

| Setting | `paidia site` | `mkPlaygrounds { sandbox = { … }; }` |
|---|---|---|
| `network` | `--network <origin>`, repeated | `network = [ … ];` |
| `renderers` | `--renderers package`, or `--renderers <id>` for each | `renderers = "package";` |
| `autorun` | `--autorun off` | `autorun = "off";` |
| `threads` | `--threads off` | `threads = "off";` |
| `markup` | `--markup text` | `markup = "text";` |
| `canvas` | `--canvas on` | `canvas = "on";` |

With a value that is not the default the build writes `element/sandbox.js`. Load it in place of `element/define.js`: it calls `configure` with the
same values, so the page, `index.json` and the frames cannot differ. At the default there is no such file.

If they do differ, the error is `sandbox-mismatch`. The page never adopts the record of `index.json`, because a page may merge indexes from
third parties. The Astro integration and the Vite plugin take `sandbox` too. They check that the directory was built for the same values, and
fail the build if not. In the Nix module the values are under `paidia.sandbox`.

### When it can change

The call is validated: a bad value or an unknown key is a `TypeError` that names it. The setting is **frozen at the first admitted start**, before the
engine's code loads. It is frozen before that when an engine is started ahead, or files are downloaded ahead of a variant that needs threads.

After that a call may only make it stricter:

- a shorter `network` list, fewer `renderers`, `autorun: "off"`, `markup: "text"`, `threads: "off"`, `canvas: "off"`. The build must have been given the
  value too, else the next engine is a `sandbox-mismatch`;
- `consent` toward `"ask"`, which no build records.

Any other change throws `sandbox-frozen`. A shorter `network` and `threads: "off"` apply from the next engine, the others from the next time
they are asked.

**An engine that runs keeps its frame,** and with it the list it was opened with, until it ends. A playground made after the stricter call never
gets such an engine: it starts one of its own. One that holds the engine already keeps it until you release it. Call `release()` on every
playground that shares it, and the next Run starts an engine under the stricter setting. (`stop()` ends a run and keeps the engine.) A
playground holds its engine again once it runs, checks or asks the language server something. A text you give it does not count.

**Other settings freeze with it:** where packages and frames come from (`sources`, `base`, `frames`, `frameDocument`, `integrity`) and which variants
run (`variants`). Repeating a value passes. `configure` copies its argument, and the settings that the page reads back are frozen
snapshots, never the live values.

### Where packages come from

- **A package source on another origin needs `integrity`,** at every setting. `configure` throws if it has none; so it does for a `base`, also one
  beside `sources`. The page's own origin needs no pin, nor does a loopback host on a page that is on one itself.
- **Under a pin nothing loads unchecked.** Refused are a package that the index lists without a hash, a file that its manifest lists without one,
  and any file on a page without `crypto.subtle` (use https). A package read before the pin was set starts no engine from that read.
- **A directory that `sources` lists** is matched by its resolved URL, never by prefix. It is fetched with that source's own pin, the one in force when its
  index is fetched.
- **A source may give its files itself,** by a function in place of the page's `fetch`: files behind a login, in a cache of yours, or in the page.
  It changes where the bytes come from and nothing else. The same sources need a pin, and the page checks each file against its hash,
  `index.json` against the pin too.

  ```ts
  configure({
    sources: [{ base: "https://files.example.com/paidia/", integrity: "sha384-…", fetch: (url, init) => fetch(url, { ...init, headers: { authorization } }) }],
  });
  ```

- **The directory beside the elements,** used when no source is given, needs no pin without the loader: the page's code came from there anyway. Under
  `embed.js` or `defineFrom()`, on another origin, nothing of it is read unless `configure({ integrity })` pins it. Such a page names its
  directories in `data-sources` or `sources`, each pinned.

## Network

```ts
configure({ sandbox: { network: ["https://api.example.com", "wss://api.example.com"] } });
```

Your own programs (provenance `site` and `reader`) may then reach exactly these origins and no others, with `fetch`, `XMLHttpRequest`,
`WebSocket` and `EventSource`, from the engine and its workers. Build the directory with the same list
([above](#the-build-must-say-the-same)).

**Before you list a host:**

- **A program can send everything it sees to it.** The reader's own code can, and so can any third-party package's. Do not list hosts on
  pages that show strangers' Markdown and packages you have not pinned.
- **The host can also supply code,** and the engine may run it. List only hosts you trust to serve code, not ones that let anyone upload a
  file.
- **Never list a host that acts on cookies or ambient credentials.** Requests carry none from `fetch`, but a WebSocket handshake
  sends the host's cookies.
- **Never let a listed host answer `Access-Control-Allow-Origin: null`.** The frame's origin is `null`, and that header would let any
  frame read the responses.

**What a value may be.** An exact origin: `https://host[:port]`, `wss://host[:port]`, and `http://` or `ws://` for `localhost`, `127.0.0.1` and
`[::1]` only.

- Lower case, no default port, no path, no trailing slash, no query, no fragment, no credentials. A host is letters, digits,
  hyphens and dots, or an IPv6 literal in brackets.
- `*`, a scheme alone, `'self'`, `data:`, `blob:` and wildcards are refused with a `TypeError` that names the value.
- The scheme matters: `https://host` does not allow `wss://host`, so list both.

**Details**

- **How it works.** The frame's policy gains one directive, `connect-src` with your list. A program's `fetch` passes a listed origin to the browser's, with
  `credentials: "omit"` and no referrer. Everything else stays shut.
- **Foreign code stays at the default.** Code from a link, another user's entry, a collaborator or the framed embed's parent runs in an engine of
  its own, in the default frame with no network, even on a page with a list. It cannot reach your listed hosts.
- **A `Connection-Allowlist` of your own must name the same hosts.** Chrome and Edge apply that header beside the policy. If your site sends one on
  every path, a program reaches only the hosts that stand in both. Or take yours off the frames ([hosts.md](hosts.md#cloudflare-and-netlify)).
- **No run starts twice.** Without a list, a run that waited while a stopped one restarted its worker is sent again. With one, its reader is
  told to run it again, because the program may have reached a host.
- **A host with no headers** gets the same list from the frame document's own policy, and the escape tests run for it.
- **A CDN page** that serves no frames of its own adds the list to its `connect-src`: `paidia headers --cdn <prefix> --network <origin>`.
  `paidia frames <dir> --network <origin>` writes the frame documents for a list into `<dir>/network/<kind>/`.

## Renderers

```ts
configure({ sandbox: { renderers: "package" } });   // or ["my-language"]
```

A language package can bring a *renderer*, a script that draws its own kind of output: a chart, a custom view. By default (`"built-in"`) it
does not run, and the output shows the text alternative that it carries. The framework's own renderer for `text/html` still draws.

With `"package"`, or the ids of packages, those renderers run. Build with the same value ([above](#the-build-must-say-the-same)).

- **What you give up:** the leaks of the browsers under [Residual risks](#residual-risks), which the default closes. Let only packages draw that you
  trust, or that you pinned.
- **Never for foreign code.** A foreign package's renderer never runs, and no package's renderer draws an item of foreign code (a share link, a
  loaded program), whatever `renderers` says. Such an item reaches only the framework's views and the built-in `text/html` renderer, and a
  package's kind shows its text alternative.
- **Where it runs.** In a frame nested in the renderer frame, whose policy refuses every navigation of it. A meta refresh, a
  `location` that a renderer sets and a link that the reader presses in `text/html` (with any button, or a key) send no request, whatever
  the page's policy, at the default and with `renderers` lowered. Where the host sends no headers, a navigation that a package's own
  renderer begins still opens a connection in Chrome ([Residual risks](#residual-risks)).
- **WebAssembly.** The default's renderer frame compiles none. For a package that asks for it and that you let draw, `paidia site` writes a
  second document, `frame/renderers/wasm/`, which allows it and nothing else: still no network, no eval and no worker. No other renderer and
  no worker gets that frame.
- The page removes a renderer frame that loads a second document, and shows the item's text alternative.

**The built-in renderer** takes out `<script>`, `<link>`, `<meta>`, `<base>`, the document in an `<iframe srcdoc>`, and every address that a
browser could go to: that of an `<iframe>`, `<object>` or `<embed>`, and that of a link, which it shows as the link's tooltip. So no press and
no menu of the browser follows a link, however it is drawn. A form keeps its address, and the sandbox sends no form.

A drawn page brings to the page around it its title as text, a Pause button, a slider for its width and, when the reader presses a link to a
part of it, a scroll to that part.

## Autorun

```html
<paidia-playground language="python" autorun>print("hello")</paidia-playground>
```

A mark makes a playground run by itself, once, when it comes near the viewport. It is content placement, like `autoplay`. You can write it as:

- the attribute `autorun` on `<paidia-playground>`;
- the fence option `autorun` (` ```python playground autorun `);
- `data-pg-autorun` for `upgrade()`;
- `configure({ defaults: { autorun: true } })` for every playground of the page.

Nothing marks a playground but the page's own markup and your script: never a link, a stored program, a manifest or a message.

**Each program downloads its engine, often megabytes, and uses the reader's processor.** Mark the playgrounds a reader should see run, not
every one.

**Only the page's own text runs.** That is the text the markup had when the element started, compared character by character, and only when
every part of the document (the cells it builds on, setup, prelude, code) is the page's. A script's later `value`, a changed page text, the
reader's stored edit, a share link and a collaborator's change never autorun, nor do foreign code and a foreign package. The playground then
shows the ordinary Run, and nothing else says that it was refused. The run sends the playground's own `stdin` and `argv`, never what a reader
typed or chose in the input fields while it waited, nor the editor's selection.

**When.** Within one viewport of the visible area and while the document is visible, one playground at a time in document order. With Save-Data
set it shows Run.

**It is a run as any other:** the same sandbox, no network unless you listed origins, the same limits.

**To refuse every mark,** whoever wrote it, set `configure({ sandbox: { autorun: "off" } })` and build with the same value
([above](#the-build-must-say-the-same)). Do so where the markup comes from people you do not trust to choose what runs. After the first engine a call
may still change `"marked"` to `"off"`, and never back.

**It adds no capability.** A page that marks nothing downloads no autorun code. The default page's frames, headers and escape table are the same with
the switch at `"marked"`: it is a rule about when the site's own code starts.

**`live="run"` is no autorun.** It runs the reader's program again when they pause in typing, and only after their own press of Run on that
playground. It starts no engine. It never runs foreign code, not even a link's program that the reader ran and then changed. On your remote it
sends only the text of a playground that the reader has turned to. The switch `autorun` does not concern it.

### Autorun on your remote

A marked playground whose package runs a worker on your remote runs there without the reader's question, under `consent: "ask"` too. Each
reader who scrolls to one starts a session there.

**What goes to the remote** is wholly the page's: this text, the page's files beside it, the playground's own `stdin` and `argv`, and nothing else.
A playground whose file is another one's output waits for the reader's Run.
It is not the reader's agreement. Nothing they wrote or typed (an edit, a stored edit, an input field's text or option), and no file that
changed after the run started, goes there before they agree and turn to that playground. Their own press asks as for any other run
there, a step too. Which tag they open goes, as a check of the page's text.

Until they agree, and in a playground they have not turned to since:

- an output that follows the code and an item's button wait, and your own `run()` is refused (`remote-consent`), as without the mark;
- the language server there does not start;
- a program that asks for a line while it runs reads the end of input, and no line is drawn. Nobody started that run, and what a reader typed
  would go to the remote. Their own Run asks to send, then runs the program with the line;
- a marked cell that builds on (`depends-on`) cells of its session that have not run draws nothing. The session would run those first, as the
  page's call, and that call is refused (`remote-consent`). The reader's Run asks, then runs them in order. Mark the first cell of a
  session, or none. To show the results of the later ones without a run, compute them when the site builds
  ([playgrounds.md](playgrounds.md#a-notebook-with-its-results-in-the-page));
- the workers there hear no notification: not the lines in view while the reader steps, nor the release of an output's refs (the worker keeps them
  until its session ends). A tag's detail (`inspect`, with the id of the tag opened) may go there, as for any check of the page's text. A step
  asks first, as Run does.

## An engine started ahead

`preload="engine"` starts a language behind the page, before the reader presses anything, so that Run answers at once
([sites.md](sites.md#ready-before-the-reader-gets-there)). It is off by default. `preload="files"` only downloads and starts nothing.

- **You alone turn it on:** the attribute in your own markup, `configure({ defaults: { preload } })` or `playground.preload("engine")` in your
  script. No fence, `data-pg-*`, manifest, index, message or URL sets it.
- **What runs** is the package's own start: its worker's script and the runtime it loads. No program runs. The worker is told nothing of the
  page: no code, no stored edit, nothing the reader typed. No output, diagnostic or question of it is shown. That begins with the first
  start that is allowed anyway: the reader's Run, or a playground you marked `autorun`.
- **What you accept:** a package you serve runs for every visitor, also for one who never presses Run. It is in the same frame with the same
  policy: no network, or the origins you listed, which it may then reach for every visitor. One that turned hostile would do to all of them
  what it now does to those who press Run, such as flood the page with messages until it hangs.
- **On a page with other people's Markdown**, set `preload` on your own playgrounds, not in `defaults`. A stranger's code block is a playground
  too, and would choose which language every visitor downloads or starts. Its text is never sent.
- **Never** for foreign code or a foreign package, on your remote, or with Save-Data. At most one engine waits on a page.
- `configure({ sandbox: { autorun: "off" } })`, and a directory built with `--autorun off`, refuse `"engine"` alone. The files are still
  downloaded, nothing starts, and the console says so once.
- Starting it freezes the sandbox settings, as the first Run does. A later `configure()` stops an engine that waits, so none runs on under a
  setting you have since made stricter.

## Threads

A package may hold a variant that needs threads (`requires: ["threads"]`, [protocol.md](protocol.md)) before one that does not. Threads need shared
memory, which a browser gives only to a cross-origin isolated document. So that variant runs in a frame document of its own,
`frame/threads/`, which your host sends with `Document-Isolation-Policy: isolate-and-require-corp`. The page itself gets no header and does
not change.

- **Containment is the default's.** The frame is `sandbox="allow-scripts"` with an opaque origin, the same policy and no network. The escape
  tests run in it. Shared memory cannot leave it: posted to the page, it is refused.
- **What it adds.** Workers that share memory can build a precise clock, which timing attacks on the same process use. Chromium gives each
  frame isolated by its header a process of its own. On a page your site isolates as a whole, Firefox and WebKit may run the frame in the
  page's own process, so the program could time what the page does there.
- **Text from strangers.** A site that shows other people's Markdown sets `threads: "off"` beside `autorun: "off"`: a fence of the page's is
  the page's code, and runs in these frames. Its build runs that code too, outside any frame, unless told not to
  ([building.md](building.md#the-build-runs-your-pages-code)).
- **Where it runs.** In Chromium, which implements the policy, and in every browser on a page that your site isolates as a whole, where no other
  variant runs ([hosts.md](hosts.md#threads)). Elsewhere, for foreign code and on a page with a `network` list, the package's next variant
  runs, and `snapshot.variant` says why.
- **Where there is no isolated frame.** Frames written into the page (`srcdoc`) and the elements loaded from a CDN have none: `paidia frames`
  writes none, and only a directory that holds a package with a threaded variant lists them.

**Turning it off.** `configure({ sandbox: { threads: "off" } })`, and the directory built with the same value ([above](#the-build-must-say-the-same)).
`paidia headers --threads off` leaves the header out for a directory built without the flag. An engine that runs keeps its frame until `release()` ends
it ([above](#when-it-can-change)). `configure({ variants })` only chooses among the variants this leaves
([sites.md](sites.md#which-variant-runs)).

## Markup

```ts
configure({ sandbox: { markup: "text" } });
```

A language server answers a hover with Markdown. **By default the page renders it** and makes nodes from the result in one function.

- Only the elements and attributes of a short list stay.
- A link is `http(s)` or `#`, opens in a new context with no referrer, shows its host and opens no other. A link with a long query or fragment, a
  user name or a password is text.
- A foreign package's words are always text, and so are a server's when the part that renders them does not load.
- The code of a diagnostic that names a page (`codeDescription`) is a link under the same rule.

**With `"text"`** every package's Markdown is shown as text: a paragraph of text nodes, the asterisks and brackets as the server wrote
them. The Markdown renderer is not downloaded. Use it where formatted hovers matter less than having no HTML made from a server's words
at all, and build with the same value ([above](#the-build-must-say-the-same)).

After the first engine a call may still change `"html"` to `"text"`, and never back. The default page's frames, headers and escape table
are the same with either value.

## Canvas

```ts
configure({ sandbox: { canvas: "on" } });
```

Your own programs (provenance `site` and `reader`, in packages of your own site) may then draw on a canvas for as long as they run: a
pendulum, a sort bar by bar, a game. Build with the same value ([above](#the-build-must-say-the-same)).

- **What the program learns.** The keys and the pointer, only while the reader has the focus on the canvas, with a ring around it that
  shows so; how sharp to draw; whether the page is light or dark; and whether it is seen. No clipboard, no text of an input method, nothing
  typed or pointed at elsewhere.
- **Where that could go.** Nowhere by default. With a `network` list, a program that has the reader's keys can send them to the listed
  origins: whoever types into the canvas types to the program.
- **Never for code from elsewhere.** Foreign code, a foreign package and a program on a remote have no canvas, whatever the setting. They show
  a still picture, as every program does while the setting is `"off"`; on a remote, where nothing draws, its description.
- **The focus is the reader's.** The frame never takes it. Tab leaves the canvas in the page's order, and Escape puts the focus on the
  canvas's Pause button.
- **How long it runs.** Until Stop, another Run or Reset. A program that draws nothing for the output's time limit is ended as any other. A
  site's own `run-timeout` still ends each run.
- **When it stands still.** While the reader pauses it, does not see it, or asks for reduced motion and has not started it. The program is
  told so and its clock stops. One that computes on all the same uses the processor until its limit ends it, as any program does.
- **Its memory.** A program can make its canvas larger than the page agreed to. A worker can make one of any size without this setting
  too: what a program uses of the reader's memory ends with its worker.

**How it is contained.** The program stays in its worker, which Stop ends. The canvas is in a frame of its own, `sandbox="allow-scripts"` with an opaque
origin, in which only the framework's code runs. The page checks the size of the canvas (at most 4000 units a side) and hands it from that
frame to the worker once. Pixels go from the program to the frame, and the page is told none. When the run ends, its last picture takes the
canvas's place, and nothing that the program draws later is seen. The frames, the headers and the policies are the default's, and what a program
tries through a canvas is tested in three browsers.

A canvas that shows goes on when the setting is made `"off"`; the next run has none.

## Running on a remote

A site can run engines on a server of its own, a *remote* ([remote.md](remote.md)). There the reader's code leaves their browser, so the
reader has to know. You name the remote in the same call, and it is frozen with the sandbox:

```ts
configure({ remotes: { run: { url: "wss://run.example.org/remote/", ticket: "/ticket" } } });
```

- **`url`** is the remote's address (`wss://…`), or a path on your site's own origin (`"/remote/"`).
- **`ticket`** is the path on your site's own origin where your backend answers with a [ticket](remote.md#tickets), and with nothing else, as plain
  text. The page asks for one before each connection, with the reader's cookies for your site. Leave it out where the remote wants none.

Both paths begin with `/`, and a `<base>` in the page does not change them. The page asks no other origin for a ticket: a path that redirects to one
fails. If your backend is on another origin, or needs more than a GET, give a function instead of the path:

```ts
async function ticket() {
  const answer = await fetch("https://api.example.org/ticket", { credentials: "include" });
  if (!answer.ok) throw new Error(`HTTP ${answer.status}`);
  return answer.text();
}
configure({ remotes: { run: { url: "wss://run.example.org/remote/", ticket } } });
```

Where your endpoint refuses, answers with something else or takes longer than 30 s, the console names it and what was wrong, and the
remote is not asked.

A playground chooses with `remote="run"`, or `remote="off"`. With none it uses the site's remote named `default`, which the single form
`configure({ remote: { url } })` makes. The attribute is a name: a URL, or a name you did not list, is the error `remote-unknown` and
connects to nothing. Nothing but your script can name a remote: not a fence, `data-pg-*`, a manifest, a message or the URL. The page opens
the connection; the sandbox frame and the workers never do.

### How the reader agrees

`sandbox.consent` says how:

| `consent` | What happens |
|---|---|
| `"notice"` (default) | The Run that the framework draws reads "Run on *host*" until the reader's first Run in that playground, and a press of it sends. Any other press (your own button, `run()` from a click handler) asks first, in a notice that names the host. |
| `"ask"` | A press asks until the reader has agreed to what it does: once to having the code checked there and once to running it. A yes to a run covers both. |
| `"site"` | Your page, not the reader, consents, and every playground's text goes. Use it only where you have told your readers. |

Foreign code always asks. After `"notice"` or `"ask"`, a playground's text goes to the remote only once the reader
[turns to it](#what-goes-to-the-remote-and-when).

**The question.** A press that would send code to the remote is held back, and a notice in the output pane says "Running this sends your code to
*host*, which runs it for this site. Send it?". It is below the code, which does not move. Only its button agrees. Escape or Cancel sends
nothing, and pressing Run again asks again.

**What a yes covers.** The reader agrees once for the playgrounds of a language, until the page unloads: once for checking and once for
running, if the first question was about checking.

**What a no covers.** In a playground where they answered no, they are asked until they agree there: a yes in another one does not overrule
it. Until then its text, with what they typed into its input fields, goes only as part of another playground that builds on it
(`depends-on`) or has it as a file: once the reader ran that one or went into its editor, also as they go on typing in this one. A no ends when the page unloads, or
once the element was out of the page for more than 30 seconds. Put back later, it is a new playground, whose text goes as the reader
turns to it if they agreed in another one.

**"Run all again",** after a session ended, is a Run of the playground it is pressed in. After a no there it asks, and what would take that
playground's text along waits for the answer. The others that the reader has agreed to run do so at once. One that they agreed to have
checked alone runs by its own Run. After another no, each of those that waited runs by its own Run.

### What goes to the remote, and when

After the reader agreed, a playground's text goes there once they **turn to that playground**: with Run or another button that checks its code, or by going into
its editor with a click, a tap or a key. It then goes as they type.

- A Run also sends what its program is made of: the cells it builds on, what the reader typed into their input fields, and its files.
- With `depends-on`, going into an editor sends the cells that this playground builds on as well, as they are and as they change.
  A [file that another playground makes](playgrounds.md#a-file-that-another-playground-makes) goes along in the same way.
- Of any other playground they have not turned to nothing goes, neither its text nor the names of its files. A focus that a script gives does
  not count.
- A playground you marked `autorun` sends its own text and the page's files beside it without asking, and nothing else
  ([above](#autorun-on-your-remote)).

### Your own button and script

- **`run()` of your site never agrees for the reader,** nor turns to a playground for them (`remote-consent`). An output that follows the code
  never starts the remote.
- **Agreement is a press,** through a control that is connected, visible and shows the host in its text, as the reader saw it when pressing. So
  Run asks if it does not show the host: with your own words in its `run-label` slot, whatever they say, or with its label hidden (an
  icon-only Run).
- Each playground's own Run reads "Run on *host*" until its first Run (a step is none), and its press asks nothing more once they agreed to a
  run. For a button of your own, `state.remote.namesHost` says when to name the host ([model.md](model.md)).

**For a foreign document** the question is the playground's own. A yes agrees for that text and its files alone: no other foreign text on
the same engine goes to the remote by it. No other control agrees. Once they agreed to have that text checked, a Run that shows
the host is the yes to running it. Typing in it asks again for the new text, without taking focus from the editor: only a press moves
focus to the question, and only if the reader did nothing else since. A foreign package never runs on a remote.

### When the remote is full or away

- **If the remote is full, down for maintenance or does not have the package,** a playground whose workers all have a browser variant runs
  in the browser, and the console says why. One that does not says that the server cannot be used.
- **If the remote took such a worker away for now** (a deploy, no room, maintenance), the page asks for it once more by itself, after the seconds
  the remote named last and some more (up to half as many again, and at least up to 5 s). The playground says so and gets its worker
  back, but runs nothing until the reader presses Run. If the remote refuses again, the next press asks it.
- **What the reader reads.** While the remote connects or has no room, the toolbar's indicator says so ("Waiting for room on *host*: place
  2…"). A refusal, maintenance included, puts it in its problem state with the same words, and writes them once below the code
  ([styling.md](styling.md#the-toolbar-status-buttons-and-fitting-it-to-a-site)).

### Only the language server on the remote, or only Run

`roles` on a remote places the workers of those roles there and leaves the others in the browser. This puts a package's language server on
the remote, while Run's worker stays in the page:

```ts
configure({
  remotes: {
    run: { url: "wss://run.example.org/remote/", ticket: "/ticket", roles: ["lsp"] },
  },
});
```

`roles: ["outputs"]` does the reverse. The roles go to the remote
first, so `prefer` defaults to `"remote"`. A worker that serves a role you did not list stays where it was, so a package whose one worker
serves both cannot be split. A remote that goes away moves only the roles it served to the browser's variants.

Consent comes first for every role, and it names what it does. With only the language server on the remote:

- **Run is the plain Run of the browser** and asks nothing.
- **The output pane shows a question of its own:** "Checking your code as you type sends it to *host*, which does the checking for this site.
  Send it there?", with the buttons "Check code on *host*" and "Not now". A language that only checks code has this question too, below its
  code.
- **Until the reader presses the first,** the language server is not started, nothing they typed leaves the page, and the editor has no
  diagnostics or hover.
- **"Not now" keeps it so** in this playground until the reader agrees in it, and a Run there sends none of the cells that it builds on
  either. ([Above](#how-the-reader-agrees) is what a no does not cover.) The question comes back with their next press that needs the server, and once
  they agree in another playground.

Where a worker that runs the outputs is on the remote too, the question about running applies. After a press that only checks the code (Step, or your own
`activate()` by the reader's press) it asks the question about checking instead, and its button does what was pressed.

- **That yes runs nothing.** Run still names the host, and outputs that follow the code and your own `run()` (`remote-consent`) wait for the
  first Run in that playground, also for a program from elsewhere. If the button of that Run does not show the host, its press asks about
  running. A no to that leaves the checks as they are, and holds in that playground until they agree to a run there.
- **What a step shows** (an output that follows the cursor, such as a proof's goals) comes before the first Run, without what they typed into
  its input fields.
- In a language whose outputs all follow the code there is no such Run, and the question is the one about running.

## Trusted Types

A page may enforce Trusted Types (`require-trusted-types-for 'script'`). The browser then refuses a string where a DOM or script-URL sink wants
a typed value, so another script's injection bug cannot make a string into markup or a script. The framework works under it. Add two
directives to your page's policy, which `paidia headers --trusted-types` prints (alone or with `--cdn …`):

```text
require-trusted-types-for 'script'; trusted-types paidia paidia-loader
```

- **Serve the frame documents** (`paidia frames`, `configure({ frames })`). An inline frame (`frames: "inline"`, or `"auto"` on another
  origin) inherits the page's policy, and a worker cannot start under it, so the run fails with the browser's refusal.
- **Scripts of your own** that use a sink list their policies beside these two.
- **A framework's own code** may need its policy listed too (table below). The wrappers need none; they set no `innerHTML`.

| Framework | List |
|---|---|
| Solid | the name of a policy of your own: call `setTrustedTypesPolicy(policy)` from `@solidjs/web` before the first render |
| Vue | `vue` |
| Svelte | `svelte-trusted-html` |
| Angular | `angular` and `angular#unsafe-bypass` |
| React, Preact | a policy only for `dangerouslySetInnerHTML` |

(Checked 2026-12-07 against Solid 2.0.4, Vue 3.5.47, Svelte 5.60.2, Angular 22.3.2, React 19.3.1, Preact 11.3.0.)

**The two policies.** There is no default policy.

- `paidia` makes the `TrustedHTML` of the one HTML sink. Only the kernel's own `toNodes` and the inline frame's document use it. A page script
  cannot make the policy again (a duplicate name is refused) and has no way to reach it.
- `paidia-loader` makes the `TrustedScriptURL` of each script element the loader adds. It passes only a URL that some loaded chunk table
  lists.

A page that does not enforce Trusted Types is unaffected, and the default header files do not carry the directives. The framework's tests run the
elements, the editor, Vim's keymap, a graph, a server's Markdown and the loader under them in Chromium, Firefox and WebKit.

**Browsers** (checked 2026-12-06): Chromium 83 and later, Firefox 148 (released 2026-02-24) and later, Safari 26 (2025-09-15) and later. A browser
without them runs the page as one that does not enforce them: the policies are not made.

## The framed embed

The page `embed/` of a built directory is made for other sites to frame ([framed-embed.md](framed-embed.md)). Its code is foreign: it runs at the
default, with no remote, and only once the reader pressed Run on it, the parent's `run()` included.

In a directory that holds it, every frame document allows the page's ancestors too (`*` unless `--embed-ancestors` is given). The frames are
sandboxed on an opaque origin, so framing one gives a site nothing.

## What the default does not close

- **Programs read each other's text.** One engine serves every playground of a language and scope on a page, so a program can read the other
  playgrounds' text in that engine. Foreign documents share the foreign engine. It cannot send it anywhere. A site that shows many
  users' programs gives each user's entry a `scope` of its own.
- **Processor and memory.** The watchdog and the limits end a run. Until then a program uses the reader's processor and memory.
- **The graphics card.** A program can compute and draw on it without a question to the reader, as every web page can: with WebGL, and with
  WebGPU where the browser gives it to a worker (Chromium does not here). So can a package's own renderer, if you let it draw
  ([Renderers](#renderers)). What a program computes there stays in the sandbox like everything else. Stop does not end a shader that runs too
  long: the browser does, after some seconds, and other pages may have to draw anew.
- **The page's other playgrounds.** A program that takes all memory can end the process it runs in.
  - In Chromium that is the process of the page's sandbox frames, and with it goes what every playground of the page was running. The page
    stays. Within some ten seconds each of those runs ends with "The engine was restarted. Run it again.", and the next Run of any
    playground works, in a new frame. Where the process went while nothing ran, the next Run takes two seconds longer; one that needs
    what earlier runs left in a session says the same sentence first. A program that keeps the frames of the page busy with what it sends
    can end the others' runs in the same way.
  - In Firefox and WebKit the frames share the page's process, and the browser says that the page crashed. The reader loads it again. What they
    typed is there again only where the playground stores it (`storage`).
- **The page's process.** In Firefox, and possibly WebKit, the frame shares the page's process, with no shared memory and coarse timers. On a
  page isolated as a whole, a threaded variant's frame has both shared memory and a precise clock ([Threads](#threads)).
- **Which lazy files a program needs.** A program can choose which of its package's lazy files the page fetches, and when, and the server that
  holds them sees it: each file once for an engine (again only after it failed), at its own address, with no content of the reader's in
  the request. A foreign package has none.
- **A site package's grammar runs on the page's thread.** Tokenizing a line stops after 500 ms. A foreign package has no grammar.
- **What a link carries.** A site package's Markdown can put in a link what its server saw: in the host and the path, which have no limit, and
  in a query and fragment of up to 64 characters. It leaves the page only when the reader presses the link, which shows its host.
- **Words around a control.** A content author can place a control among misleading words. A press of it still runs only a contained program.
- **A file the reader saves.** A program can put a file with a Download button in its output. Only the reader's press saves it, under a cleaned
  name and as bytes that no browser opens as a page of your site. A sentence below it says when the program came from outside the site.
  What the file does once the reader opens it is out of the sandbox's reach.
- **A picture that a program drew.** An SVG is shown as an image, in which no script runs. The address it was read from is taken back at once.
  So a reader who opens the picture in a tab of its own finds nothing there, and never the program's file as a page of your site.
- **Your policy.** The page's own policy is yours: never add `'unsafe-eval'` or `'wasm-unsafe-eval'` to it. The frame's alone has them.

## Residual risks

These are known and accepted.

### A package's own renderer can open connections

**The default closes this** (`sandbox.renderers: "built-in"`): package renderers show their text alternative ([Renderers](#renderers)), and the built-in
one draws no `<link>` and no address to go to. If you let packages' renderers draw and cannot accept the leaks below, use no third-party
language package, or pin the ones you use (`integrity`).

**What leaks.** A renderer can open a connection to as many hosts as it likes. The names of the hosts can hold what the renderer was given to draw,
each host learns the reader's address, and a host may be one of the reader's own network. No request follows a connection, except for a link
opened in a new tab and for a prerender hint.

| Browser | What a package's own renderer can do |
|---|---|
| WebKit and Firefox | open a TCP connection for a `<link rel=preconnect>` it contains; look up the host's name for a link that its script presses |
| WebKit | also open a connection for a link with `target="_blank"` that its script presses |
| Firefox | also look up a name for `rel=dns-prefetch`, and open a connection when the reader presses a link that the renderer drew |
| Chrome and Edge, without the framework's headers or before version 152 | open a TCP connection to the host of a navigation before the policy refuses it, and send a whole request for `<link rel=prerender>` |

- **WebKit and Firefox.** No header or meta tag stops it there. WebRTC is closed: the frame removes its constructors, and a frame that the renderer
  nests is another opaque origin. The policy refuses windows, workers, navigations and requests.
- **Chrome and Edge.** The navigations are a `location` that the renderer sets, a link that its script presses, the address of a frame it makes and a meta
  refresh. The renderer chooses the address of the prerender request. One to your site's own server carries the reader's `SameSite=Lax`
  cookies. With the framework's headers they do neither from version 152 on, since the renderer frame is sent
  `Connection-Allowlist: ()`. Without headers (GitHub Pages, an inline frame) they do both. A page that is itself sent a
  `Connection-Allowlist` hands it to its inline frames: with `(response-origin)` a renderer there reaches no other host.
- **A link opened in a new tab** (the middle button, or Ctrl and a press) sends its whole address in Firefox, and in Chrome and Edge where the
  renderer frame's header is missing: the frame's policy does not hold for another tab.

### Your own scripts and extensions are the page

- **An editor extension is the page.** A CodeMirror extension from `configure({ editorExtensions })` runs as the page's script and can mark any
  edit as the reader's typing (CodeMirror's `userEvent`). One that marks other people's edits so makes their text the reader's, which your
  script's `run()` and the outputs that follow the code run without a press.
- **A feature of the core's own is known by identity, in the page's realm.** Only the features the core made get the core's port. Any script of
  the page can import the module that makes one by its file's URL. The identity is a wall of the API, not of the realm: a script that runs
  on the page is the page.

### A stranger's markup may press your controls

This concerns a site that puts markup from strangers on its pages (comments, a wiki).

- **A control defined with `command: true`** is pressed by any button of the page with `command="--<name>"`. The press is the reader's act when the
  button pressed carries `data-pg-act`. So strangers' buttons press it, and name the act.
- **Their `<label for>`** (a click on its text, or its `accesskey`) **and their `<input form>`** (Enter in it, when the site's button submits that form)
  press the site's own button too. The browser clicks the button. That click names no act, so it runs no foreign document, but it runs the
  page's own code as the button would.
- **`commandfor`** opens the site's `<dialog>`, which gives its first button the focus. **`popovertarget`** opens the site's popover, which gives the focus to
  an `autofocus` element in it. Enter or Space there is the reader's press, as after the site's own script moved the focus.

Such a site strips `data-pg-act`, `command`, `commandfor`, `popovertarget`, `for`, `form` and `accesskey` from that markup, and gives `command: true`
only to a control whose press may come from anyone.

## Planned, not built yet

**Frames on another site** (`sandbox.frameSite: "separate"`, with `configure({ frames })` on another registrable domain): designed, built when a site
asks. It is the plan for a site that does not want the frame in the page's process ([above](#what-the-default-does-not-close)). That frame host is
trusted like the page's own origin.
