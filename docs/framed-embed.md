# The framed embed

A playground in a frame of the site that serves the playgrounds directory. An `<iframe>` is enough,
with no script on the page that holds it:

```html
<iframe
  src="https://play.example.org/paidia/embed/#language=python&amp;code=print(1)"
  title="Python"
  width="100%"
  height="400"
></iframe>
```

The reader edits the code and runs it there. The [address](#the-page-in-the-directory) says what the
frame shows. Its height is fixed: a frame tells its height to a script only.

A page that wants more (a frame as high as what it shows, the reader's code, a call to run it) adds a
small script, [the client](#the-client), which makes the frame and talks to it. The page runs none of
the elements either way.

The framed embed is for a page that cannot run the elements itself (a platform that allows no script,
a strict policy that lists no CDN), or a site that wants the playgrounds on a host of their own.

| | `embed.js` ([sites.md](sites.md#from-a-cdn-with-no-build)) | the framed embed |
|---|---|---|
| Runs on the page | the elements, from a CDN, every file pinned by hash | nothing, or `embed-frame.js` (8 KB compressed) |
| The page's policy | the CDN's origin in `script-src`, the import map | `frame-src` for the playgrounds' host |
| The playground | part of the page: its sheets, its theme, its form | a document of its own in an iframe, in the default look; the page gives the iframe its size, or the client its height |
| Its code | the page's own, or foreign when the page says so | always foreign: it runs when the reader presses Run |
| Needs | nothing but the CDN | a playgrounds directory built with `--embed-page`, served with its headers |

Choose `embed.js` when the page may load the elements: the playground is then part of the page.
Choose the framed embed when it may not, or when the code comes from somewhere the page does not
vouch for.

## The page in the directory

`paidia site --embed-page` (with Nix `embedPage = true;`) writes `embed/` into the directory: `embed/index.html` and its script
`embed/page.js` (`cdn/embed-page.js` of `@paidia/core`). A directory built without it holds no such
page and its headers are unchanged. What the page shows is in its URL's fragment, which no server
sees:

```
https://play.example.org/paidia/embed/#language=python&code=print(1)&lang=de
```

| Key | Value |
|---|---|
| `language` | the language package: a name or an alias of the directory's index. The one key that must be there |
| `code` | the program the playground starts with |
| `lang` | the language of the texts the reader meets, as a language tag (`de`, `pt-BR`) |
| `editor` | how the code is shown and edited: `none`, `plain`, `basic` or `full` (the default), as the element's [`editor`](elements.md) |
| `toolbar` | the controls, separated by spaces (`+` in an address), as the element's [`toolbar`](elements.md): `run+stop+copy`. Default `run stop` |

The page leaves out a key it does not know, with a warning on the console: an address written for
a newer release still shows its playground on a host with an older one. When a known key has a
value it cannot have, or is there twice, the frame shows a sentence that names the key.

The toolbar takes `run`, `stop`, `edit`, `undo`, `redo`, `format`, `rename`, `code-actions`,
`examples`, `copy`, `download`, `expand`, `pin`, `step-back`, `step`, `step-to`, `keymap` and `wrap`.
Any other name is left out, with such a warning too; when none is left, the default shows. As in the
element's, `default+copy` adds to the default, `default+-stop` leaves one out, and `none` shows no control.

- `copy` needs `allow="clipboard-write"` on the `<iframe>`: without it Chromium lets no frame of
  another site write to the clipboard, and the button does nothing. The client sets it.
- `expand` fills the frame, not the page that holds it.
- `reset` is not taken: the page has no text of its own to go back to.

Its colours are light or dark as the reader's system is.

The page runs at the default sandbox, whatever the fragment or a message says: no remote
(`remote="off"`), no base, no setting. So `--embed-page` refuses a directory built with a sandbox
setting (its index records the setting, and the page would not load it).

## The client

The client is `embedFrame()` of the npm package, or the file `cdn/embed-frame.js` in it, which the page
serves itself or takes from a CDN. The playgrounds' host serves no copy: a script from there would run
in the framing page, which needs to trust that host only with a frame.

```js
import { embedFrame } from "@paidia/core/embed-frame"; // or cdn/embed-frame.js of the package

const pg = embedFrame("#here", {
  page: "https://play.example.org/paidia/embed/",
  language: "python",
  code: 'print("hi")',
});
pg.frame.classList.add("playground"); // the iframe: its width is the page's CSS
pg.addEventListener("input", (e) => save(e.detail.value)); // the reader edited
pg.addEventListener("output", (e) => console.log(e.detail.output, e.detail.status));
await pg.ready;
await pg.setCode('print("bye")');
console.log(await pg.getCode());
await pg.run(); // EmbedError "foreign-code" until the reader pressed Run on that code
```

- `embedFrame(target, options)`: `target` is an element or a selector; `options` are `page` (the
  URL of `embed/`), `language`, and optionally `code`, `lang` (default: the document's `lang`, left
  out when it is no language tag), `editor` and `toolbar` (as in the address, the names separated by
  spaces), and `title` (the frame's accessible name, default the language).
  A wrong argument is a `TypeError`. It returns the handle, an `EmbedFrame`: a type, which only
  `embedFrame()` makes, so the URL's checks and the origin pinned are always its own.
- The frame takes the height of what it shows, and follows it as the reader writes and runs, up to
  `maxHeight` (CSS pixels, default 2000); past that it scrolls. The page's own `min-height` and
  `max-height` for the iframe hold too: a `min-height` of `12rem`, say, leaves room below a short
  program for the list of completions, which a frame cannot draw outside itself. `autoHeight: false`
  leaves the height to the page's CSS.
- The code in `options` travels in the URL, and a long one can pass what a browser or server takes
  in a URL. Give a long program with `setCode` once the frame is ready.
- `ready` resolves once the page listens, speaks this client's version, and both sides know each
  other's origin. It fails with `EmbedError` `origin` when the frame is on another origin than the
  URL of `page` (a redirect), `version` when the page is of another release, or `timeout` when
  the page said no `ready` within 10 s of `embedFrame()` (a wrong `page`, a directory built without
  `--embed-page`, a framing page's policy without `frame-src`) or did not answer the handshake.
- `run(output?)`, `setCode(code)`, `getCode()` each end, and each takes `{ timeoutMs }` as its last
  argument (default 10 000, counted from the call, before `ready` too). `run(output)` runs one output
  or several by id, as the element's `run(output)`, and answers each output's `status` and `error`.
  A call fails with `EmbedError`, whose `code` is one of a closed list (`EmbedErrorCode`): `timeout`,
  `closed` (after `dispose()`), the handshake's error when the handshake fails, a playground's own
  code (`foreign-code`, …), or `error` for any other failure. An output's `error` has such a `code` too.
- Events: `input` (`{ value }`, the reader's edits, as the element's `input`; `setCode` is not
  told back), `output` (`{ output, status }`, a run ended) and `resize` (`{ height }`, what the frame
  shows became that high, in CSS pixels; told with `autoHeight: false` too).
- `dispose()` removes the frame and fails the calls not yet answered.
- The framing page needs an origin of its own. One with an opaque origin (a `data:` page, a
  sandboxed frame without `allow-same-origin`) cannot use the client: the page answers only an
  origin it can name, never `*`, since its events carry the reader's edits. It drops such a call
  with one console warning, and the reader can still edit and run in the frame. A sandboxed frame
  also sandboxes the embed page inside it, which then cannot load its scripts.

A page that takes the file from a CDN pins it in its import map, which comes before every module script:

```html
<script type="importmap">{
  "imports": {"@paidia/core/embed-frame": "https://cdn.jsdelivr.net/npm/@paidia/core@VERSION/cdn/embed-frame.js"},
  "integrity": {"https://cdn.jsdelivr.net/npm/@paidia/core@VERSION/cdn/embed-frame.js": "sha384-…"}
}</script>
```

A changed file is then refused, and nothing of it runs. Each release states the hash. The attribute
`integrity` on a `<script>` that loads the file before the `import` does not do this: some browsers fetch or
run the file again for the `import`, unchecked. A browser too old for `integrity` in an import map
checks nothing. Under a strict policy, `script-src` lists the CDN and the map's own hash.

## Headers

The page's rule is `embed/*` in `headers.json`: its own policy (scripts, sheets and data from its
origin, Trusted Types, no inline code), and `frame-ancestors`, any site (`*`) by default. It takes the
headers with which a site isolates its pages ([hosts.md](hosts.md#threads)) off the page: with them the
page would load no frame, and run nothing.
`paidia headers <dir> --base /paidia/ --host cloudflare --embed-ancestors "https://docs.example.org"`
lets only that site frame it (`paidia verify` takes the same flag, and `lib.checkSite` takes
`embedAncestors`). Every frame document of the
directory allows the sources of `--frame-ancestors` (default `'self'`) and the page's ancestors
together, `*` if either is `*`: a browser checks `frame-ancestors` against every ancestor, the
framing page included. So with no `--embed-ancestors` the frames allow any site. The frame
documents are sandboxed on an opaque origin with no network, so framing one gives a site nothing.

`*` lets any site frame the page, and so use the bandwidth of the host that serves the directory
(the engines are its files). `--embed-ancestors` limits that to the sites named.

A host that sends no headers ([hosts.md](hosts.md#hosts-without-headers-github-pages)) cannot
restrict who frames the page: a meta policy ignores `frame-ancestors`. Any site can then frame
it; it still runs nothing without the reader's press.

The framing page's own policy needs `frame-src https://play.example.org`, and `script-src` for
where it loads `embed-frame.js` from.

## What a framing page can and cannot do

It can:

- choose the language, the code, the editor and the toolbar, read the code, replace it;
- hear the reader's edits, the end of each run and the height of what the frame shows. A program it
  wrote can tell it more through that height, by how many lines it prints: what the reader typed as
  the program's input, say;
- call `run()`, once the reader has pressed Run on its code: from then on it also runs what the
  reader types into that code. New code from `setCode` or the fragment waits for the next press;
- size and place the frame, and remove it.

It can also cover the frame: what the reader sees over or around it is the framing page's. A decoy
can get a press of Run the reader did not mean. The harm is bounded: a press runs only the code
the framing page gave, in the default sandbox, with no network and no access to the playgrounds'
origin, which the framing page could run in a sandbox of its own anyway.

It cannot:

- run a text of its own before the reader has pressed Run on it;
- name a remote, a base, a sandbox setting or a package the directory does not hold (the page's
  address has no key for them, and a key it does not know has no effect);
- reach the playgrounds' origin: the frame has no `sandbox` attribute, but it is a document of
  another origin, and the code runs in the sandboxed frames inside it (`sandbox="allow-scripts"`,
  no network, [sandbox.md](sandbox.md));
- talk to the page from another window: the page reads a message only from its parent window,
  and after the first only from that origin. The client reads only its own frame's messages, and
  only from the origin of the page's URL. Each message is checked against one table before it is used; a message of another type or shape is
  dropped, with one console warning per reason.
