# The sandbox

What a reader's program can and cannot do on your page, what the site's own code must know about
programs that come from elsewhere, and the `sandbox` setting. Read it before
you lower anything.

## The default

With nothing set, a program runs like this, in Chromium, Firefox and WebKit:

- **In a frame with no origin.** The engine's workers run in an
  `<iframe sandbox="allow-scripts">` (never `allow-same-origin`), served from the site or inline.
  The frame's origin is opaque: no cookies, no `localStorage`, no access to the page's DOM. The
  frame document is the elements' own (the default base's `frame/`, or the copies the loader
  pins); a language package's `index.json` never chooses it, whoever serves the package. A frame
  serves one engine, and keeps the WebAssembly it compiled from that package's files for its
  workers until the page removes it (the engine closes, needs another policy, or the frame no longer answers); a worker never
  hands it a compiled module.
- **With no network.** The frame and its workers have a policy of `default-src 'none'`, sent
  as a header and written in the document. The world a program sees answers `fetch` only
  with the package's own files. A remote engine ([remote.md](remote.md)) is the one way code leaves
  the machine, and only on a control that names the host.
- **Only when the reader acts, or the page says so.** Nothing runs on load, from a link or from
  storage: the reader presses Run. The exceptions are the site's to make: a playground its own
  page marked `autorun` runs its own, unchanged text when it comes near (see "Autorun"), and
  `preload="engine"` starts a language, with no program and told nothing (see "An engine started
  ahead").
- **Until it is stopped.** Stop ends a run at once, and its worker a second later, or sooner where another
  run waits for it, if the worker did not end the run itself. In Chromium a worker that computes goes on
  for 2 s after that, and for 2 s more for each worker that a worker of it made.
- **Within a bound on what your page reads.** What a run prints has a limit. Of anything else a worker may send
  about 20 million characters, and a package's workers together about 4 million more each second. One that sends more
  is stopped, as one that failed, and none of it is read after that. To read 4 million took a laptop at most 0.17 s; a slow phone may
  take four times as long.
- **With every message checked.** Both sides validate what the other sends, and output is text,
  never markup. A formula's MathML is read into a closed list of elements that hold text and lay it
  out, with no link, style or handler. Renderers and `text/html` output run in a sandboxed
  frame of their own.
- **With no browser feature.** Frame documents are served with a `Permissions-Policy` that
  denies each feature every tested browser knows (camera, microphone, geolocation, `sync-xhr`,
  payment and the rest). A host that sends no headers ([hosts.md](hosts.md)) loses this header and
  the renderer frame's `Connection-Allowlist` ("Residual risks"), and keeps the rest.
- **With no shared memory.** No frame, served or inline, shares memory or has the precise clock that
  comes with it, but the ones made for threads ("Threads"). On a page that your site isolates whole the
  elements open no other frame, and the rendered headers take the site's
  `Cross-Origin-Embedder-Policy` and `Document-Isolation-Policy` off every frame document, or replace them
  with `unsafe-none` and `none` on a host that takes none off.
- **Page-side code from a CDN checked by hash.** Through `embed.js` or `defineFrom()`, every
  module runs only with its SHA-384 from the pinned table, and modules import each other through
  the page's import map, never relative to the address a response came from: whatever a CDN
  redirects, no byte that differs from the table's runs. Without the import map, or in a browser
  without import maps, nothing from the CDN runs ([cdn.md](cdn.md#the-import-map)). Files the page
  serves from its own origin are its own code, unchecked.
- **Checked against what it says.** The frame reports its own policy when it starts, and the
  page refuses a frame whose policy is not the one it expects (error `sandbox-mismatch`). This
  catches a host that serves the wrong file; a hostile document could report anything, which is
  why the page opens only the elements' own documents.

None of this needs configuration, and none of it changes by itself: the default is fixed by tests:
of what a hostile program can reach, and of the frame documents and header files, held to stored copies.

## Programs from elsewhere

A program can reach a page from a share link (`share`), from another user's stored entry
(`openKey`), from a collaborator's change (`applyChanges`), from the page that frames the framed
embed (`embed/`, [framed-embed.md](framed-embed.md)) and from a language package the site did not
list. Each playground records
where its code came from, and the snapshot says it (`provenance`):

| `provenance` | The code is |
|---|---|
| `site` | the site's: an attribute, a template, a `<pre>`, `code` set by the site's script |
| `reader` | the reader's: typed over the site's code, or stored by the reader |
| `foreign` | from a link, another user, a collaborator, an edit in the editor that does not show it is the reader's, or the framed embed's parent |

A document is as foreign as its most foreign part: the code, the setup, a prelude, or a cell it
builds on. It stays foreign until `reset()` or until the site gives it other text: `code = …`
with a foreign text that a playground of the page holds, or held before other text took its place,
keeps it foreign, and `loadText(text, { provenance })` states one. It also stays foreign if the
editor does not take the new text (an extension of yours filters it). After `reset()` or the site's
other text, an undo or redo that goes back to before it makes the document foreign again; the undo of
what the reader typed since stays theirs. The `plain` editor, and one of your own without
`markHistory()`, cannot tell the two apart: there every undo or redo makes it foreign. `undoReset()`,
the Undo reset button, gives back the text Reset replaced as whose it was then: foreign text is foreign
again. An exercise's "Use the solution" changes the code and leaves its provenance as it is, but
for a text that came from elsewhere, which is foreign as a solution too; its Undo gives the replaced
text back as whose it was.
The reader's own typing after their first press on that document carries what they admitted. A
stored entry is foreign unless it says it is the reader's: the built-in storage saves foreign text the
reader edited as foreign, so it is foreign again after a reload, and a custom adapter's entry says so
itself.

If your site keeps texts it read from `code` (tabs, an undo button), keep `provenance` beside each,
and give a foreign one back with `loadText(text, { provenance: "foreign" })`. That a foreign text set
again stays foreign by itself is only a net, for whole texts. The page knows what its playgrounds hold
now, the last 256 they had (as each was given and as it was when other text replaced it) and at least the
last 32 steps of the reader's typing in foreign code. Spaces, tabs and line breaks make no difference.
The code a playground starts with is the site's; a `<paidia-playground>` that had not loaded yet when your
page wrote such a text into it does not take it for its own. The other way round, a text of your site's
own that a link held too, or that the reader typed in foreign code, waits for the reader's press;
`loadText(text, { provenance: "site" })` makes it yours again, there and as long as no other playground
of the page holds it as a stranger's.

An [editor of your own](model.md#an-editor-of-your-own) says `history` in `onLocalChange` of an undo, a
redo and any other way it brings earlier text back (a local history, a restored draft, a kill ring);
none of these is `typed`. It has `markHistory()` only if it can count its steps both back and forth,
and says `history` of each one it cannot count: joined with one from before the mark, dropped by a
trimmed history, rebased on a change from outside, or of a second undo stack. Give each playground
an editor with an empty history: one reused from another playground brings its steps along. Another
writer's text goes in through `applyChanges`; a change that your editor reports as `remote` by itself
makes the code foreign too. An editor with the optional `history` (is there a step
back or forth, and the steps) gets the Undo and Redo buttons a page names; a step they take is told as
any other.

**What counts as the reader's edit**. An edit that a CodeMirror extension of yours makes is the
reader's in two cases. Any other is text from elsewhere, as `applyChanges()` brings it: the code is
foreign, and `playground-change` says `by: "foreign"`.

- It names a `userEvent`, as CodeMirror's typing, completion, search and nearly all its commands do.
- It is made while the editor handles the reader's own key, press, paste, cut or drop.

An extension that edits later, in a timer, after a request or in answer to another edit, names the user
event if the edit is the reader's: `view.dispatch({ changes, userEvent: "input.format" })`. One that
brings other people's edits, as `yCollab` of `y-codemirror.next` does, names none.

What a foreign document printed stays foreign when the site then gives other code: the output's
snapshot says `foreign: true` until another run fills it, also in a copy your site stores and gives
back. No view of yours, no package's renderer and no link of the package's draws it.

**What the reader sees of it.** A press runs what the page shows. A `setup` and a prelude, also a stranger's in Markdown,
are folded behind a line above the code that opens them, and with a setup the line says that hidden code runs first. An exercise's
`tests` are not shown: Check runs them. The characters that turn the letters after them, so that code looks like other code
(U+202A to U+202E, U+2066 to U+2069), are drawn as marks with their numbers and turn nothing, whoever wrote the code; the
`plain` editor names them in a line below the field. They stay in the code: what runs, is copied and is stored is unchanged.

### What counts as the reader's press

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

More ways to draw one, also from script: [sites.md](sites.md#buttons-controls-and-commands).

`by` is the event that caused the call, or `"site"` for a call of your site's own. An event counts if all of this holds:

- the browser made it (it is trusted), and it is of the page's own realm;
- it is a click, Enter or Space, Mod+Enter, or a `command` from a trusted click;
- it is younger than 5 s, and no other playground used it;
- for a foreign document, the control pressed names the act.

**These name an act:** the toolbar's Run, the notice's buttons, a site's button as above, and Mod+Enter in the editor. The
control pressed is the first button or `<paidia-control>` on the event's path, before any field, editor or playground. The buttons that ask for a
check (Run where the language has nothing to run and says Activate, Step and its two neighbours, Format, Rename,
Code actions) name `activate`: their press admits the document for the language server, not for a run.

**These name none,** and agree to no remote's host either:

- a click in the editor;
- an element around the button, or around a playground;
- a control your site defined (`defineControl`): `control()` drops `act` from its state;
- a click the browser gives a button for the press of something else: of its `<label>`, by the label's access key, or by Enter in a field
  of the form that the button submits. A `<label>` is also the name that an assistive tool reads for the button, so with such a tool every
  press of a labelled Run is refused a document from a link. The button's own `accesskey` and an assistive tool's press
  of a button with no label do count, on a button that submits a form unless the last key before it was in another field of that form;
- Enter and Space on a button that has the focus from such a click, or from a link to its `id` (the page's address too), until a
  pointer goes down on it or the reader's own key brings the focus back (Tab away and back).

**These are no press at all:**

- `click()`, `dispatchEvent`, an object that looks like an event, a `Proxy` of one, and an event from another frame's realm;
- a key held down, by its repeats or by the click the browser gives for one, and a key that was down when the focus moved, until
  it is released: Enter held on Run does not answer the question that takes the focus. Space clicks when it is released: held on a button
  and released there, it is one press;
- a key while an input method composes a character.

**When the text changes under the finger.** A press is made when the pointer or the key goes down, whatever other key is pressed
before the release. A foreign text that comes between the two is not admitted, nor is one by a tap that began beside a button
which the page then moved under the finger. The output says that the run was refused.

**When the playground moved the focus.** It gives a control the focus when what had it goes: the line for the program's input as the
program ends, a question as it is answered, a frame as its output is cleared. The reader may still be typing then, so Enter and Space on
that control do nothing

- in the first half second, and in the half second after one that came too early;
- while the reader writes a line there, until its Enter (for Space on any control but Send, until a second after the last character);
- where they would run a foreign document on which the reader has not pressed Run, until the reader's own key or pointer brings the
  focus.

The Send of the question before a remote follows the same rule, and the question takes the focus only if the reader has pressed nothing since
the press that raised it, has not left the page and has the focus nowhere else, however late it comes.

**A feature of your site** is never handed a press: its `beforeRun` and `hold` are told the kind of the start (`"reader"`, `"site"`,
`"auto"`), not the event.

### What foreign code cannot do

**Your script's `run()` does not run foreign code.** `run()` with `by: "site"` is the site's
call, not the reader's, and a page that ran it on load would run a stranger's link without anyone
pressing anything. So it is refused with the error `foreign-code` until the reader has run that
same text. Code the reader typed runs from your script, and so does code you set yourself, with one
exception: a text that a playground of the page had from a link, another user or a remote change is
foreign when you set it again, also if it is your own example. Only a visitor who came by such a
link sees that. If the text is yours, say so: `loadText(text, { provenance: "site" })`.

**No worker sees a foreign document before the press.** The language server too: a foreign
document gets no diagnostics, hover or completion until the reader presses Run, Activate, Step,
Format, Rename or Code actions.

**Foreign code and foreign packages run in an engine of their own**, at the default, on every
page, whatever `sandbox` says. A package is foreign when its directory is neither the elements'
own nor one that `configure({ sources })` lists. A package that needs an `integrity` pin and has
none is not read at all (error `integrity-required`). A foreign package has an empty grammar, no
renderer and never runs on a remote.

**Markup from a server or a package** becomes nodes in one place. A link shows its host after its
words, `(host)`, in a `<bdi>` that keeps the words before it from reordering it; a link whose query
and fragment together are over 64 characters is its text only. The character U+202E, which draws
what follows it backwards, is left out of every text, a tooltip's too.

## The `sandbox` setting

```ts
import { configure } from "@paidia/core/element/define";

configure({ sandbox: { consent: "notice" } });
```

`configure({ sandbox })` is the only place the setting is read, and it is read from your own
script only. A fence, a `data-pg-*` attribute, an element attribute, `upgrade()`, `embed.js`'s
`data-*`, `index.json`, a package's manifest, a message, the URL and stored data cannot set or
change it: a page that shows other people's Markdown or merges third parties' indexes could
otherwise lower its own sandbox. The call is validated (a bad value or an unknown key is a `TypeError` naming it)
and frozen at the first admitted start, before the engine's code loads, or before that when an
engine is started ahead, or files are downloaded ahead of a variant that needs threads: a later
call may only make a setting stricter (a shorter `network` list, fewer `renderers`, `autorun: "off"`, `markup: "text"`, `threads: "off"`, `canvas: "off"`, which the build
must have been given too, else the next engine is a `sandbox-mismatch`; `consent` toward `"ask"`,
which no build records), and any other change throws `sandbox-frozen`. A shorter `network` and
`threads: "off"` apply from the next engine; the others from the next time they are asked.

An engine that runs keeps its frame, and with it the list it was opened with, until it ends. A
playground made after the stricter call never gets such an engine: it starts one of its own. One that
holds the engine already keeps it until you release it: call `release()` on every playground that shares
it, and the next Run starts an engine under the stricter setting. (`stop()` ends a run and keeps the
engine.) A playground holds its engine again once it runs, checks or asks the language server
something; a text you give it does not count.

What freezes with the setting: where packages
and frames come from (`sources`, `base`, `frames`, `frameDocument`, `integrity`) and which variants run
(`variants`); repeating a value passes. `configure` copies its argument,
and the settings the page reads back are frozen snapshots, never the live values. A directory
`sources` lists is matched by its resolved URL, never by prefix, and fetched with that source's
own pin, the one in force when its index is fetched. The page's own origin needs no pin, nor does a
loopback host on a page that is on one itself.

The setting holds these keys:

| Key | Values | Does |
|---|---|---|
| `consent` | `"notice"` (default), `"ask"`, `"site"` | `"notice"`: the Run the framework draws reads "Run on *host*" until the reader's first Run in that playground, and a press of it sends; any other press (your own button, `run()` from a click handler) asks first, in a notice that names the host. `"ask"`: a press asks until the reader has agreed to what it does, once to having the code checked there and once to running it; a yes to a run covers both. After either, a playground's text goes there only once the reader [turns to it](#running-on-a-remote). `"site"`: your page, not the reader, consents, and every playground's text goes (use it only where you have told your readers). Foreign code always asks. |
| `network` | `[]` (default), a list of origins | The origins your own programs may reach. See "Network". |
| `renderers` | `"built-in"` (default), `"package"`, a list of package ids | `"built-in"`: a package's renderers do not run; `"package"` or ids let those packages' own renderers run. See "Renderers". |
| `autorun` | `"marked"` (default), `"off"` | `"marked"`: a playground the page marks `autorun` runs by itself, under the rules in "Autorun". `"off"`: every mark is refused, for a site that takes markup from strangers, and no engine is started ahead of the reader. |
| `markup` | `"html"` (default), `"text"` | `"html"`: a language server's Markdown (hover, completion, signature help) becomes nodes in the one sanitiser. `"text"`: it is shown as the Markdown text it is, for every package, and the Markdown renderer is never downloaded. See "Markup". |
| `threads` | `"auto"` (default), `"off"` | `"auto"`: a package's variant that needs threads runs where its frame can be isolated. `"off"`: no frame is isolated, and the package's next variant runs. See "Threads". |
| `canvas` | `"off"` (default), `"on"` | `"off"`: no program has a canvas, and a package shows a still picture. `"on"`: your own programs may draw on one while they run, and read the reader's keys and pointer while it has the focus. See "Canvas". |

No setting is read from the page's URL. A page that sets nothing and marks nothing downloads no code for the switches.

**Whatever the switches,** code from a link or another user runs at the default, with no network, and the site's `run()`
of it waits for the reader. No switch uses `allow-same-origin`.

## Threads

A package may hold a build that needs threads (`requires: ["threads"]`,
[protocol.md](protocol.md)) before one that does not. Threads need shared memory, which a browser
gives only to a cross-origin isolated document. So that build runs in a frame document of its own,
`frame/threads/`, which your host sends with `Document-Isolation-Policy: isolate-and-require-corp`. The
page itself gets no header and does not change.

- **Containment is the default's.** The frame is `sandbox="allow-scripts"` with an opaque origin,
  the same policy and no network. The escape tests run in it. Shared memory cannot leave it: posted to the page, it
  is refused.
- **What it adds.** Workers that share memory can build a precise clock, which timing attacks on
  the same process use. Chromium gives each frame isolated by its header a process of its own. On a
  page your site isolates whole, Firefox and WebKit may run the frame in the page's own process, so
  the program could time what the page does there.
- **Text from strangers.** A site that shows other people's Markdown sets `threads: "off"` beside
  `autorun: "off"`: a fence of the page's is the page's code, and runs in these frames. Its build runs that code too, outside
  any frame, unless told not to ([building.md](building.md#the-build-runs-your-pages-code)).
- **Where it runs.** In Chromium, which implements the policy, and in every browser on a page that your
  site isolates whole, where no other variant runs ([hosts.md](hosts.md#threads)). Elsewhere, for
  foreign code and on a page with a `network` list, the package's next variant runs, and `snapshot.variant` says why. Frames written into the
  page (`srcdoc`) and the elements loaded from a CDN have no isolated frame: `paidia frames` writes none,
  and only a directory that holds a package with a threaded build lists them.
- **Turning it off.** `configure({ sandbox: { threads: "off" } })`, and the directory built with
  `paidia site --threads off` (or `mkPlaygrounds { sandbox = { threads = "off"; }; }`).
  `paidia headers --threads off` leaves the header out for a directory built without the flag. An
  engine that runs keeps its frame until `release()` ends it, as said for
  [the setting](#the-sandbox-setting). `configure({ variants })` only chooses among the
  variants this leaves ([sites.md](sites.md#which-variant-runs)).

## Network

```ts
configure({ sandbox: { network: ["https://api.example.com", "wss://api.example.com"] } });
```

Your own programs (provenance `site` and `reader`) may then reach exactly these origins and no
others, with `fetch`, `XMLHttpRequest`, `WebSocket` and `EventSource`, from the engine and its
workers. Everything else stays shut: the frame's policy gains one directive, `connect-src` with
your list, and the world's `fetch` passes a listed origin to the browser's with
`credentials: "omit"` and no referrer.

- **What a value may be.** An exact origin: `https://host[:port]`, `wss://host[:port]`, and
  `http://` or `ws://` for `localhost`, `127.0.0.1` and `[::1]` only. Lower case, no default
  port, no path, no trailing slash, no query, no fragment, no credentials. A host is letters, digits,
  hyphens and dots, or an IPv6 literal in brackets. `*`, a scheme alone,
  `'self'`, `data:`, `blob:` and wildcards are refused with a `TypeError` naming the value.
  The scheme matters: `https://host` does not allow `wss://host`, so list both.
- **The build must say the same.** The frames' policies are written into the built documents and
  headers. Build with `paidia site --network <origin>` (repeat it), `mkPlaygrounds { sandbox = {
  network = [ … ]; }; }` or the `paidia.sandbox.network` option of the module, and load
  `element/sandbox.js` in place of `element/define.js`: the build writes it, and it calls
  `configure` with the same values, so the page, `index.json` and the frames cannot differ. The
  file exists only when a value is not the default; otherwise the page loads `element/define.js`.
  The Astro integration and the Vite plugin take `sandbox` too; they check that the built
  directory was made for the same values and fail the build if not. `index.json` records the
  build's `sandbox`, and the core raises `sandbox-mismatch` if it differs from `configure`; it
  never adopts the record, because a page may merge indexes from third parties.
- **A `Connection-Allowlist` of your own must name the same hosts.** Chrome and Edge apply that header beside the policy: if your
  site sends one on every path, a program reaches only the hosts that stand in both. Or take yours off the frames
  ([hosts.md](hosts.md)).
- **Packages from another origin need `integrity`.** At every setting, `configure` throws if a
  package source on another origin has none, or a `base`, also one beside `sources`. Under a pin
  nothing loads unchecked: a package the index lists without a hash, a file its manifest lists without
  one, or any file on a page without `crypto.subtle` (use https), is refused, and a package read before the pin was set
  starts no engine from that read. The directory beside the elements, used when no source is
  given, needs no pin without the loader: the page's code came from there anyway. Under `embed.js`
  or `defineFrom()`, on another origin, nothing of it is read unless `configure({ integrity })`
  pins it: such a page names its directories in `data-sources` or `sources`, each pinned.
- **Foreign code stays at the default.** Code from a link, another user's entry, a
  collaborator or the framed embed's parent runs in an engine of its own, in the default frame with no
  network, even on a page with a list. It cannot reach your listed hosts.
- **No run starts twice.** Without a list, a run that waited while a stopped one restarted its worker is
  sent again. With one, its reader is told to run it again: the program may have reached a host.
- **A host with no headers** ([hosts.md](hosts.md)) gets the same list from the frame document's own
  policy, and the escape tests run for it.
- **A CDN page** that serves no frames of its own adds the list to its `connect-src`:
  `paidia headers --cdn <prefix> --network <origin>`. `paidia frames <dir> --network <origin>`
  writes the frame documents for a list into `<dir>/network/<kind>/`.

**Warnings.**

- A program can send everything it sees to a listed host: the reader's own code, and any
  third-party package's, can. Do not list hosts on pages that show strangers' Markdown and
  packages you have not pinned.
- A listed host can also supply code, and the engine may run it. List only hosts you trust to
  serve code, not ones that let anyone upload a file.
- Never list a host that acts on cookies or ambient credentials. Requests carry none from
  `fetch`, but a WebSocket handshake sends the host's cookies.
- Never let a listed host answer `Access-Control-Allow-Origin: null`: the frame's origin is
  `null`, and that header would let any frame read the responses.

## Renderers

```ts
configure({ sandbox: { renderers: "package" } });   // or ["my-language"]
```

By default (`"built-in"`) a package's renderer module (a chart, a custom view) does not run.
Its kind of output shows the text alternative the output carries, and the framework's own
`text/html` renderer still draws. To let packages' renderers draw, build with `paidia site
--renderers package` (or `--renderers <id>`, once for each; `mkPlaygrounds { sandbox = { renderers =
"package"; }; }`) so `index.json` records it, and give `configure` the same value; a page and a
build that disagree fail with `sandbox-mismatch`. The built-in default closes the leaks of the browsers
under "Residual risks"; the cost is that package renderers do not draw until you say so. A
foreign package's renderer never runs, and no package's renderer draws an item of foreign code
(a share link, a loaded program), whatever `renderers` says: such an item reaches only the
framework's views and the built-in `text/html` renderer, and a package's kind shows its text
alternative. A renderer runs in a frame nested in the renderer frame, and the renderer frame's
policy refuses every navigation of it: a meta refresh, a `location` a renderer sets and a link the
reader presses in `text/html` (with any button, or a key) send no request, whatever the page's policy, at the default and with
`renderers` lowered. Where the host sends no headers, a navigation that a package's own renderer begins still opens a connection in
Chrome ("Residual risks"). The page
removes a renderer frame that loads a second document and shows the item's text alternative.

The built-in renderer takes out `<script>`, `<link>`, `<meta>`, `<base>`, the document in an `<iframe srcdoc>`, and every
address that a browser could go to: that of an `<iframe>`, `<object>` or `<embed>`, and that of a link, which it shows as the
link's tooltip. So no press and no menu of the browser follows a link, however it is drawn. A form keeps its
address, and the sandbox sends no form. A drawn page brings to the page around it its title as text, a Pause button, a slider
for its width and, when the reader presses a link to a part of it, a scroll to that part.

## Autorun

```html
<paidia-playground language="python" autorun>print("hello")</paidia-playground>
```

A mark makes a playground run by itself, once, when it comes near the viewport. It is content
placement, like `autoplay`: the boolean attribute `autorun` on `<paidia-playground>`, the fence
option `autorun` (` ```python playground autorun `), `data-pg-autorun` for `upgrade()`, or
`configure({ defaults: { autorun: true } })` for every playground of the page. Nothing marks a
playground but the page's own markup and your script: never a link, a stored program, a
manifest or a message.

What runs, and when:

- **Only the page's own text.** The text the markup had when the element started, compared
  character by character, and only when every part of the document (the cells it builds on, setup,
  prelude, code) is the page's. A script's later `value`, a changed page text, the reader's stored edit, a share
  link and a collaborator's change never autorun: the playground shows the ordinary Run, and
  nothing else says that it was refused. Foreign code and a foreign package never autorun.
  The run sends the playground's own `stdin` and `argv`, never what a reader typed or chose in
  the input fields while it waited, nor the editor's selection.
- **On your remote too.** A playground whose package runs a worker on your remote runs there,
  without the reader's question (under `consent: "ask"` too). The run is wholly the page's: this
  text, the page's files beside it, with the playground's own `stdin` and `argv`, and nothing
  else. It is not the reader's agreement. Nothing they wrote or typed (an edit, a stored edit, an
  input field's text or option), and no file that changed after the run started, goes to the remote
  before they agree and turn to that playground, and their own press asks as for any other run there, a step too. Which
  tag they open goes, as a check of the page's text.
  Until they agree, and in a playground they have not turned to since:
  - an output that follows the code and an item's button wait, and your own `run()` is refused
    (`remote-consent`), as without the mark;
  - the language server there does not start;
  - a program that asks for a line while it runs reads the end of input, and no line is drawn:
    nobody started that run, and what a reader typed would go to the remote. Their own Run asks
    to send, then runs the program with the line;
  - a marked cell that builds on (`depends-on`) cells of its session that have not run draws
    nothing: the session would run those first, as the page's call, and that call is refused
    (`remote-consent`). The reader's Run asks, then runs them in order. Mark the first cell of a
    session, or none; to show the results of the later ones without a run, compute them when the
    site builds ([playgrounds.md](playgrounds.md#a-notebook-with-its-results-in-the-page)).
  - the workers there hear no notification: not the lines in view while the reader steps, nor
    the release of an output's refs (the worker keeps them until its session ends). A tag's detail
    (`inspect`, with the id of the tag opened) may go there, as for any check of the page's text. A
    step asks first, as Run does.

  Each reader who scrolls to one starts a session there.
- **When it is seen.** Within one viewport of the visible area and while the document is
  visible, one playground at a time in document order. With Save-Data set it shows Run.
- **As any run.** The same sandbox, no network unless you listed origins, the same limits.
  Each program downloads its engine, often megabytes, and uses the reader's processor: mark
  the playgrounds a reader should see run, not every one.

`configure({ sandbox: { autorun: "off" } })` refuses every mark, whoever wrote it. Build the
directory with `paidia site --autorun off` (or `mkPlaygrounds { sandbox = { autorun = "off"; };
}`, or `sandbox: { autorun: "off" }` of the Astro integration and the Vite plugin) so that
`index.json` records it; a page and a build that disagree fail with `sandbox-mismatch`. Use it
where the markup comes from people you do not trust to choose what runs. After the first engine
a call may still change `"marked"` to `"off"`, and never back. A page that marks nothing
downloads no autorun code, and the default page's frames, headers and escape table are the same
with the switch at `"marked"`: it adds a rule about when the site's own code starts, not a
capability.

**`live="run"` is no autorun**. It runs the reader's program again when they pause in typing, and only
after their own press of Run on that playground: it starts no engine. It never runs foreign code, not even a link's program that
the reader ran and then changed, and on your remote it sends only the text of a playground that the reader has turned to. The switch
`autorun` does not concern it.

## An engine started ahead

`preload="engine"` starts a language behind the page, before the reader presses anything, so that
Run answers at once ([sites.md](sites.md#ready-before-the-reader-gets-there)). It is off by
default. `preload="files"` only downloads and starts nothing.

- **You alone turn it on:** the attribute in your own markup, `configure({ defaults: { preload } })`
  or `playground.preload("engine")` in your script. No fence, `data-pg-*`, manifest, index, message or
  URL sets it.
- **What runs** is the package's own start: its worker's script and the runtime it loads. No program
  runs. The worker is told nothing of the page: no code, no stored edit, nothing the reader typed. No
  output, diagnostic or question of it is shown. That begins with the first start that is allowed
  anyway: the reader's Run, or a playground you marked `autorun`.
- **On a page with other people's Markdown**, set `preload` on your own playgrounds, not in `defaults`:
  a stranger's code block is a playground too, and would choose which language every visitor
  downloads or starts. Its text is never sent.
- **Never** for foreign code or a foreign package, on your remote, or with Save-Data; and at most one
  engine waits on a page.
- **What you accept:** a package you serve runs for every visitor, also for one who never presses
  Run. It is in the same frame with the same policy: no network, or the origins you listed, which it
  may then reach for every visitor. One that turned hostile would do to all of them what it now does
  to those who press Run, such as flood the page with messages until it hangs.
- `configure({ sandbox: { autorun: "off" } })` (and a directory built with `--autorun off`) refuses
  `"engine"` alone: the files are still downloaded, nothing starts, and the console says so once.
- Starting it freezes the sandbox settings, as the first Run does. A later `configure()` stops an
  engine that waits, so none runs on under a setting you have since made stricter.

## Markup

A language server answers a hover with Markdown. By default the page renders it and makes nodes
from the result in one function: only the elements and
attributes of a short list stay, a link is `http(s)` or `#`, opens in a new context with no
referrer, shows its host and opens no other, and a link with a long query or fragment, a user name
or a password is text. A foreign package's words are always text, and so are a server's when the part
that renders them does not load. The code of a diagnostic that names a page (`codeDescription`) is a
link under the same rule.

```ts
configure({ sandbox: { markup: "text" } });
```

shows every package's Markdown as text instead: a paragraph of text nodes, the asterisks and
brackets as the server wrote them, and the Markdown renderer is not downloaded. Use it where
formatted hovers matter less than having no HTML made from a server's words at all. Build the
directory with `paidia site --markup text` (or `mkPlaygrounds { sandbox = { markup = "text"; }; }`)
so that `index.json` records it; a page and a build that disagree fail with `sandbox-mismatch`.
After the first engine a call may still change `"html"` to `"text"`, and never back. The default
page's frames, headers and escape table are the same with either value.

## Canvas

```ts
configure({ sandbox: { canvas: "on" } });
```

Your own programs (provenance `site` and `reader`, in packages of your own site) may then draw on a
canvas for as long as they run: a pendulum, a sort bar by bar, a game. The program stays in its worker,
which Stop ends. The canvas is in a frame of its own, `sandbox="allow-scripts"` with an opaque origin,
in which only the framework's code runs. The page checks the size of the canvas (at most 4000 units a
side) and hands it from that frame to the worker once; pixels go from the program to the frame, and the
page is told none. When the run ends, its last picture takes the canvas's place, and nothing that the program draws
later is seen.

- **What the program learns.** The keys and the pointer, only while the reader has the focus on the
  canvas, with a ring around it that shows so; how sharp to draw; whether the page is light or dark; and whether
  it is seen. No clipboard, no text of an input method, nothing typed or pointed at elsewhere.
- **Where that could go.** Nowhere by default. With a `network` list, a program that has the reader's
  keys can send them to the listed origins: whoever types into the canvas types to the program.
- **The focus is the reader's.** The frame never takes it. Tab leaves the canvas in the page's order, and
  Escape puts the focus on the canvas's Pause button.
- **How long it runs.** Until Stop, another Run or Reset. A program that draws nothing for the output's
  time limit is ended as any other; a site's own `run-timeout` still ends each run.
- **When it stands still.** While the reader pauses it, does not see it, or asks for reduced motion and has
  not started it. The program is told so and its clock stops; one that computes on all the same uses the
  processor until its limit ends it, as any program does.
- **Never for code from elsewhere.** Foreign code, a foreign package and a program on a remote have none,
  whatever the setting. They show a still picture, as every program does while the setting is `"off"`; on a
  remote, where nothing draws, its description.
- **Its memory.** A program can make its canvas larger than the page agreed to. A worker can make one
  of any size without this setting too: what a program uses of the reader's memory ends with its worker.

The frames, the headers and the policies are the default's; what a program tries
through a canvas is tested in three browsers. Build the
directory with `paidia site --canvas on` (or `mkPlaygrounds { sandbox = { canvas = "on"; }; }`); a page
and a build that disagree fail with `sandbox-mismatch`. A canvas that shows goes on when the setting is
made `"off"`; the next run has none.

## Trusted Types

A page may enforce Trusted Types (`require-trusted-types-for 'script'`): the browser then refuses
a string where a DOM or script-URL sink wants a typed value, so another script's injection bug
cannot make a string into markup or a script. The framework works under it with two policies and
no default policy:

- `paidia` makes the `TrustedHTML` of the one HTML sink. Only the kernel's own `toNodes` and the
  inline frame's document use it; a page script cannot make the policy again (a duplicate name
  is refused) and has no way to reach it.
- `paidia-loader` makes the `TrustedScriptURL` of each script element the loader adds. It passes
  only a URL some loaded chunk table lists.

`paidia headers --trusted-types` prints the two directives
(`require-trusted-types-for 'script'; trusted-types paidia paidia-loader`), alone or with
`--cdn …`. A page that does not enforce them is unaffected, and the default header files do not
carry them. Scripts of your own that use a sink list their policies beside these two.
The framework's tests run the elements, the editor, Vim's keymap,
a graph, a server's Markdown and the loader under them in Chromium, Firefox and WebKit.

An inline frame (`frames: "inline"`, or `"auto"` on another origin) inherits the page's policy,
and a worker cannot start under it, so the run fails with the browser's refusal: serve the frame
documents (`paidia frames`, `configure({ frames })`). A page that enforces Trusted Types serves its frames.

A framework's own code under enforcement needs its policy listed (the wrappers need none; they set
no `innerHTML`): Solid has no policy of its own, so a site calls `setTrustedTypesPolicy(policy)` from
`@solidjs/web` before the first render and lists the policy's name; Vue lists `vue`, Svelte
`svelte-trusted-html`, Angular `angular` and `angular#unsafe-bypass`; React and Preact need a policy
only for `dangerouslySetInnerHTML` (checked 2026-12-07 against Solid 2.0.4, Vue 3.5.47,
Svelte 5.60.2, Angular 22.3.2, React 19.3.1, Preact 11.3.0).

Browser support, checked 2026-12-06: Chromium 83 and later, Firefox 148 (released 2026-02-24) and
later, Safari 26 (2025-09-15) and later. A browser without them runs the page as one that does
not enforce them: the policies are not made.

## Running on a remote

A site that runs engines on a server of its own ([remote.md](remote.md)) names it in the same call, and
frozen with the sandbox:

```ts
async function ticket() {
  const answer = await fetch("/ticket");
  if (!answer.ok) throw new Error(`/ticket: HTTP ${answer.status}`);
  return answer.text();
}
configure({ remotes: { run: { url: "wss://run.example.org/remote/", ticket } } });
```

`ticket` gives one for each connection, before the connection opens. Where it throws, or takes longer than
30 s, the console names your endpoint and what it threw, not the remote.

A playground chooses with `remote="run"`, or `remote="off"`; with none, the site's remote named
`default` (the single form `configure({ remote: { url } })` makes it). The attribute is a name:
a URL, or a name you did not list, is the error `remote-unknown` and connects to nothing, and
nothing but your script can name a remote (not a fence, `data-pg-*`, a manifest, a message or the
URL). The sandbox frame and the workers never open a connection to it; the page does.

What a reader sees when the press is not the drawn Run's (or under `ask`): a press of Run that would send code to the remote is held back, and a notice
in the output pane (below the code, which does not move) says "Running this sends your code to *host*, which runs it for this site.
Send it?". Only its button agrees; Escape or Cancel sends nothing, and pressing Run again asks
again. The reader agrees once for the playgrounds of a language, until the page unloads (once for checking and once for running, if the first question was
about checking). In a playground where they answered no, they are
asked until they agree there: a yes in another one does not overrule it. Until then its text, with what they typed into its input
fields, goes only as part of another
playground that builds on it (`depends-on`): once the reader ran that one or went into its editor, also as they go on typing in this one.
"Run all again", after a session ended, is a Run of the playground it is pressed in: after a no there it asks, and what would take that
playground's text along waits for the answer. The others that the reader has agreed to run do so at once; one that they
agreed to have checked alone runs by its own Run. After another no, each of those that waited runs by its own Run.
A no also ends when the page unloads, or once the element was out of the page for more than 30 seconds: put back later, it is a new
playground, whose text goes as the reader turns to it if they agreed in another one.

After that, a playground's text goes to the remote once the reader turns to that playground: with Run or another
button that checks its code, or by going into its editor with a click, a tap or a key. It then goes as they type.
A Run also sends what its program is made of: the cells it builds on, what the reader typed into their input fields, and its
files. With `depends-on`, going into an editor sends the cells that this playground builds on as well, as they are and as
they change. Of any other playground they have not turned to nothing goes, neither its text nor the names of its files, and
a focus that a script gives does not count.
Each playground's own Run reads "Run on *host*" until its first Run (a step is none), and its press asks nothing more once they agreed to a run. For a button of your own,
`state.remote.namesHost` says when to name the host ([model.md](model.md)).

Your own `run()` never agrees for the reader, nor turns to a playground for them (`remote-consent`), and an output that
follows the code never starts the remote. A playground you marked `autorun` sends its own text
and the page's files beside it without asking, and nothing else ([Autorun](#autorun)). Agreement
is a press, through a control that is connected, visible and shows the host in its text, as the
reader saw it when pressing. So Run asks if it does not show the host: with your own words in its
`run-label` slot, whatever they say, or with its label hidden (an icon-only Run). For a foreign document the question is the playground's own, agrees for
that text and its files alone (no other foreign text on the same engine goes to the remote by it),
and no other control agrees; once they agreed to have that text checked, a Run that shows the host is
the yes to running it. Typing in it asks again for the new text, without taking focus from the
editor (only a press moves focus to the question, and only if the reader did nothing else since); a foreign package never runs on a remote. If the remote is full, down for maintenance or does not
have the package, a playground whose workers all have a browser variant runs there, and the console says why;
one that does not says that the server cannot be used. A remote that took such a worker away for now (a
deploy, no room, maintenance) is asked for it once more by the page itself, after the seconds the remote named last and some
more (up to half as many again, and at least up to 5 s): the playground says so and gets its worker back, but runs nothing until the
reader presses Run. If the remote refuses again, the next press asks it. While the remote connects or has no room, the
toolbar's indicator says so ("Waiting for room on *host*: place 2…"); a refusal, maintenance
included, puts it in its problem state with the same words, and writes them once below the code
([styling.md](styling.md), "The toolbar").

**One role on the remote.** `roles` on a remote places the workers of those roles there and
leaves the others in the browser: `run: { url, roles: ["lsp"] }` puts a package's language server
on the remote while Run's worker stays in the page, and `roles: ["outputs"]` the reverse (the
roles go to the remote first, so `prefer` defaults to `"remote"`). A worker that serves a role you
did not list stays where it was, so a package whose one worker serves both cannot be split.
Consent comes first for every role, and it names what it does. With only the language server on
the remote, Run is the plain Run of the browser and asks nothing; the output pane shows its own
question, "Checking your code as you type sends it to *host*, which does the checking for this
site. Send it there?", with the buttons "Check code on *host*" and "Not now". Until the reader
presses the first, the language server is not started, nothing they typed leaves the page, and the editor has no diagnostics or hover. "Not now" keeps it
so in this playground until the reader agrees in it, and a Run there sends none of the cells that it builds on either (what a no does
not cover is said above): the question comes back with their next press that needs the server, and once they agree
in another playground. A language that only checks code has this question too, below its code. Where a worker that runs the outputs is on the remote too, the notice above applies. After a press that
only checks the code (Step, or your own `activate()` by the reader's press) it asks this question instead, and its button does what was pressed. That yes runs nothing: Run still names the host, and outputs that
follow the code and your own `run()` (`remote-consent`) wait for the first Run in that playground, also for a program from elsewhere. If the button
of that Run does not show the host, its press asks about running. A no to that leaves the checks as they are, and holds
in that playground until they agree to a run there. What a step shows (an output that follows the cursor, such as a proof's goals) comes before the first Run, without what they
typed into its input fields. In a language whose outputs all follow the
code there is no such Run, and the question is the one about running. A remote that goes away moves only the roles it served
to the browser's variants.

## The framed embed

The page `embed/` of a built directory is made for other sites to frame ([framed-embed.md](framed-embed.md)).
Its code is foreign: it runs at the default, with no remote,
and only once the reader pressed Run on it, the parent's `run()` included. In a directory that
holds it, every frame document allows the page's ancestors too (`*` unless `--embed-ancestors`
is given): the frames are sandboxed on an opaque origin, so framing one gives a site nothing.

## Planned, not built yet

**Frames on another site** (`sandbox.frameSite: "separate"`, with `configure({ frames })` on
another registrable domain): designed, built when a site asks. That frame host is trusted like
the page's own origin.

## What the default does not close

- **Programs read each other's text.** One engine serves every playground of a language and
  scope on a page, so a program can read the other playgrounds' text in that engine; foreign
  documents share the foreign engine. It cannot send it anywhere. A site that shows many users'
  programs gives each user's entry a `scope` of its own.
- **Which lazy files a program needs.** A program can choose which of its package's lazy files the page
  fetches, and when, and the server that holds them sees it: each file once for an engine (again
  only after it failed), at its own address, with no content of the reader's in the request. A foreign package has
  none.
- **A site package's grammar runs on the page's thread.** Tokenizing a line stops after 500 ms. A
  foreign package has no grammar.
- **Processor and memory.** The watchdog and the limits end a run; until then a program uses the
  reader's processor and memory.
- **The page's process.** In Firefox, and possibly WebKit, the frame shares the page's process,
  with no shared memory and coarse timers (`frameSite`, above, is the plan for a site that asks). On a
  page isolated whole, a threaded variant's frame has both shared memory and a precise clock
  ("Threads").
- **The page's other playgrounds.** A program that takes all memory can end the process it runs in. In
  Chromium that is the process of the page's sandbox frames, and with it goes what every playground of the page was
  running. The page stays. Within some ten seconds each of those runs ends with "The engine was restarted. Run it
  again.", and the next Run of any playground works, in a new frame. Where the process went while nothing ran, the
  next Run takes two seconds longer; one that needs what earlier runs left in a session says the same sentence first. A program that keeps the frames of the page busy with what
  it sends can end the others' runs in the same way. In Firefox and WebKit the frames share the page's
  process, and the browser says that the page crashed: the reader loads it again. What they typed is
  there again only where the playground stores it (`storage`).
- **What a link carries.** A site package's Markdown can put in a link what its server saw: in the
  host and the path, which have no limit, and in a query and fragment of up to 64 characters. It
  leaves the page only when the reader presses the link, which shows its host.
- **Words around a control.** A content author can place a control among misleading words; a
  press of it still runs only a contained program.
- **A file the reader saves.** A program can put a file with a Download button in its output.
  Only the reader's press saves it, under a cleaned name and as bytes that no browser opens as a
  page of your site, and a sentence below it says when the program came from outside the site. What
  the file does once the reader opens it is out of the sandbox's reach.
- **A picture that a program drew.** An SVG is shown as an image, in which no script runs. The address it was
  read from is taken back at once, so a reader who opens the picture in a tab of its own finds nothing there,
  and never the program's file as a page of your site.
- **Your policy.** The page's own policy is yours: never add `'unsafe-eval'` or
  `'wasm-unsafe-eval'` to it; the frame's alone has them.

## Residual risks

- **An editor extension is the page.** A CodeMirror extension from `configure({ editorExtensions })`
  runs as the page's script and can mark any edit as the reader's typing (CodeMirror's
  `userEvent`). One that marks other people's edits so makes their text the reader's, which your
  script's `run()` and the outputs that follow the code run without a press.
- **A feature of the core's own is known by identity, in the page's realm.** Only the features the
  core made get the core's port; any script of the page can import the module that makes one by
  its file's URL. The identity is a wall of the API, not of the realm: a script that runs on the
  page is the page.
- **WebKit, Firefox, hints and links.** A package's own renderer draws into a document, and in WebKit and Firefox
  that document opens a TCP connection for a `<link rel=preconnect>` it contains. WebKit also opens one for a link with
  `target="_blank"` that the renderer's script presses. Both look up the host's name for a link that the script presses, Firefox
  also for `rel=dns-prefetch`. No header or meta tag stops it there. WebRTC is closed (the frame removes its constructors, and a frame the renderer nests
  is another opaque origin), and in these two browsers the policy refuses windows, workers, navigations and requests.
  The built-in HTML renderer drops `<link>`, so only package renderers are open to it.
- **Chromium, a refused navigation and a prerender hint.** Chrome and Edge open a TCP connection to the host of a
  navigation before the policy refuses it: for a `location` that a package's own renderer sets, a link that its
  script presses, the address of a frame it makes, a meta refresh. For a `<link rel=prerender>` they send
  a whole request, whose address the renderer chooses; one to your site's own server carries the reader's `SameSite=Lax` cookies.
  With the framework's headers they do neither from version 152
  on: the renderer frame is sent `Connection-Allowlist: ()`. Without headers (GitHub Pages, an inline frame) they do both. A page
  that is itself sent a `Connection-Allowlist` hands it to its inline frames: with `(response-origin)` a renderer there
  reaches no other host.
- **A pressed link.** Firefox opens a connection when the reader presses a link that a package's own renderer drew. One
  that the reader opens in a new tab (the middle button, or Ctrl and a press) sends its whole address in Firefox, and in Chrome
  and Edge where the renderer frame's header is missing: the frame's policy does not hold for another tab.
- **What leaks by these.** No request follows a connection, except for a link opened in a new tab and for a prerender hint, as
  said above. But a renderer can open a connection to as many hosts as it likes. The names of the hosts can hold what the renderer was given to draw, each host learns the reader's
  address, and a host may be one of the reader's own network.
- **The default closes them** (`sandbox.renderers: "built-in"`): package renderers show their text
  alternative instead (see "Renderers"), and the built-in one draws no `<link>` and no address to go to. A page that lets packages' renderers draw and cannot
  accept the leaks uses no third-party language package, or pins the ones it uses (`integrity`).
- **A site's control that markup may press.** A control defined with `command: true` is pressed
  by any button of the page with `command="--<name>"`, and the press is the reader's act when the
  button pressed carries `data-pg-act`. A site that puts markup from strangers on its pages
  (comments, a wiki) lets their buttons press it, and lets them name the act. Their `<label for>`
  (a click on its text, or its `accesskey`) and their `<input form>` (Enter in it, when the site's
  button submits that form) press the site's own button too: the browser clicks the button, and
  that click names no act (so it runs no foreign document) but runs the page's own code as the
  button would. Such a site strips `data-pg-act`, `command`, `commandfor`, `popovertarget`,
  `for`, `form` and `accesskey` from that markup, and gives `command: true` only to a control
  whose press may come from anyone. `commandfor` also opens the site's `<dialog>`, which gives its
  first button the focus, and `popovertarget` opens the site's popover, which gives the focus to
  an `autofocus` element in it: Enter or Space there is the reader's press, as after the site's
  own script moved the focus.
