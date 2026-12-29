# The framed embed

For somebody whose page cannot run the elements itself: a platform that allows no script, a strict policy that
lists no CDN, or a site that wants its playgrounds on a host of their own. The playground stands in a frame of
another site, the one that serves the playgrounds directory. An `<iframe>` is enough, with no script on your
page:

```html
<iframe
  src="https://play.example.org/paidia/embed/#language=python&amp;code=print(1)"
  title="Python"
  width="100%"
  height="400"
></iframe>
```

The reader edits the code and runs it there. [The address](#the-page-in-the-directory) says what the frame
shows. Its height is fixed, since a frame tells its height to a script only.

**With a small script,** [the client](#the-client), the frame is as high as what it shows, and your page can
read the code and run it. Your page runs none of the elements either way.

**If your page may load the elements,** use `embed.js` instead ([cdn.md](cdn.md)): the playground is then part
of the page. Choose the framed embed when it may not, or when the code comes from somewhere that the page does
not vouch for.

| | `embed.js` ([cdn.md](cdn.md)) | the framed embed |
|---|---|---|
| Runs on the page | the elements, from a CDN, every file pinned by hash | nothing, or `embed-frame.js` (its size: [sizes.md](sizes.md#modules)) |
| The page's policy | the CDN's origin in `script-src`, the import map | `frame-src` for the playgrounds' host |
| The playground | part of the page: its sheets, its theme, its form | a document of its own in an iframe, in the default look; the page gives the iframe its size, or the client its height |
| Its code | the page's own, or foreign when the page says so | always foreign: it runs when the reader presses Run |
| Needs | nothing but the CDN | a playgrounds directory built with `--embed-page`, served with its headers |

## The page in the directory

On the host of the playgrounds, `paidia site --embed-page` (with Nix `embedPage = true;`) writes `embed/` into
the directory: `embed/index.html` and its script `embed/page.js` (`cdn/embed-page.js` of `@paidia/core`). A
directory built without it holds no such page and its headers are unchanged.

What the page shows is in its URL's fragment, the part after `#`, which no server sees:

```
https://play.example.org/paidia/embed/#language=python&code=print(1)&lang=de
```

| Key | Value |
|---|---|
| `language` | the language package: a name or an alias of the directory's index. The one key that must be there |
| `code` | the program that the playground starts with |
| `lang` | the language of the texts that the reader meets, as a language tag (`de`, `pt-BR`) |
| `editor` | how the code is shown and edited: `none`, `plain`, `basic` or `full` (the default), as the element's [`editor`](elements.md) |
| `toolbar` | the controls, separated by spaces (`+` in an address), as the element's [`toolbar`](elements.md): `run+stop+copy`. Default `run stop` |
| `color-scheme` | `light` or `dark`, where you cannot say it in CSS (below) |

- **A key that the page does not know** is left out, with a warning on the console. So an address written for
  a newer release still shows its playground on a host with an older one.
- **A known key with a value it cannot have,** or one that is there twice: the frame shows a sentence that
  names the key.
- **The colours** are light or dark as the reader's system is. On a page that is always light, or has a switch of its
  own, some readers would see a dark box. So give the iframe itself the CSS property `color-scheme`, such as
  `iframe { color-scheme: light; }`. The frame follows it, also when it changes. Where a platform takes an address and
  no CSS, write `&color-scheme=light` in the address.
- **The sandbox** is the default one, whatever the fragment or a message says: no remote (`remote="off"`), no
  base, no setting. So `--embed-page` refuses a directory built with a sandbox setting (its index records the
  setting, and the page would not load it).

**The toolbar** takes `run`, `stop`, `edit`, `undo`, `redo`, `format`, `rename`, `code-actions`, `examples`,
`copy`, `download`, `expand`, `pin`, `step-back`, `step`, `step-to`, `keymap` and `wrap`. Any other name is
left out, with such a warning too. When none is left, the default shows. As in the element's, `default+copy`
adds to the default, `default+-stop` leaves one out, and `none` shows no control.

- `copy` needs `allow="clipboard-write"` on the `<iframe>`. Without it Chromium lets no frame of another site
  write to the clipboard, and the button does nothing. The client sets it.
- `expand` fills the frame, not the page that holds it.
- `reset` is not taken: the page has no text of its own to go back to.

## The client

The client is `embedFrame()` of the npm package, or the file `cdn/embed-frame.js` in it, which your page
serves itself or takes from a CDN. The playgrounds' host serves no copy: a script from there would run in your
page, which needs to trust that host only with a frame.

```js
import { embedFrame } from "@paidia/core/embed-frame"; // or cdn/embed-frame.js of the package

const pg = embedFrame("#here", {
  page: "https://play.example.org/paidia/embed/",
  language: "python",
  code: 'print("hi")',
});
pg.frame.classList.add("playground"); // the iframe: its width and its `color-scheme` are the page's CSS
pg.addEventListener("input", (e) => save(e.detail.value)); // the reader edited
pg.addEventListener("output", (e) => console.log(e.detail.output, e.detail.status));
await pg.ready;
await pg.setCode('print("bye")');
console.log(await pg.getCode());
await pg.run(); // EmbedError "foreign-code" until the reader pressed Run on that code
```

`embedFrame(target, options)` returns the handle, an `EmbedFrame`. That is a type, which only `embedFrame()`
makes, so the URL's checks and the origin pinned are always its own. A wrong argument is a `TypeError`.
`target` is an element or a selector, and these are the options:

| Option | Says |
|---|---|
| `page` | the URL of `embed/` |
| `language` | the language |
| `code` | the program. It travels in the URL, and a long one can pass what a browser or server takes there: give that with `setCode` once the frame is ready |
| `lang` | the language of the texts. By default the document's `lang`, left out when it is no language tag |
| `editor`, `toolbar` | as in the address, the names separated by spaces |
| `title` | the frame's accessible name, by default the language |
| `maxHeight`, `autoHeight` | how high the frame may grow, and whether it does (below) |

**The height.** The frame takes the height of what it shows, and follows it as the reader writes and runs, up
to `maxHeight` (CSS pixels, default 2000). Past that it scrolls. Your page's own `min-height` and `max-height`
for the iframe hold too. A `min-height` of `12rem`, say, leaves room below a short program for the list of
completions, which a frame cannot draw outside itself. `autoHeight: false` leaves the height to your CSS.

**Calls.** `run(output?)`, `setCode(code)` and `getCode()` each end, and each takes `{ timeoutMs }` as its
last argument (default 10 000, counted from the call, before `ready` too). `run(output)` runs one output or
several by id, as the element's `run(output)`, and answers each output's `status` and `error`. `dispose()`
removes the frame and fails the calls not yet answered.

**Events:**

| Event | Detail | When |
|---|---|---|
| `input` | `{ value }` | the reader edited. `setCode` is not told back |
| `output` | `{ output, status }` | a run ended |
| `resize` | `{ height }` | what the frame shows became that high, in CSS pixels. Told with `autoHeight: false` too |

**Errors.** `ready` resolves once the page listens, speaks this client's version, and both sides know each
other's origin. A call, or `ready`, fails with an `EmbedError`, whose `code` is one of a closed list
(`EmbedErrorCode`):

| `code` | Why |
|---|---|
| `timeout` | the page said no `ready` within 10 s of `embedFrame()`, did not answer the handshake, or did not answer a call in time. Look for a wrong `page`, a directory built without `--embed-page`, or a policy of your page without `frame-src` |
| `origin` | the frame is on another origin than the URL of `page`, by a redirect |
| `version` | the page is of another release |
| `closed` | the call came after `dispose()` |
| `foreign-code` and a playground's other codes | what the playground says ([model.md](model.md#when-something-fails)) |
| `error` | any other failure |

When the handshake fails, each call fails with its error. An output's `error` has such a `code` too.

**Your page needs an origin of its own.** One with an opaque origin (a `data:` page, a sandboxed frame without
`allow-same-origin`) cannot use the client: the page answers only an origin that it can name, never `*`, since
its events carry the reader's edits. It drops such a call with one console warning, and the reader can still
edit and run in the frame. A sandboxed frame also sandboxes the embed page inside it, which then cannot load
its scripts.

### The client from a CDN

A page that takes the file from a CDN pins it in its import map, which comes before every module script:

```html
<script type="importmap">{
  "imports": {"@paidia/core/embed-frame": "https://cdn.jsdelivr.net/npm/@paidia/core@VERSION/cdn/embed-frame.js"},
  "integrity": {"https://cdn.jsdelivr.net/npm/@paidia/core@VERSION/cdn/embed-frame.js": "sha384-…"}
}</script>
```

A changed file is then refused, and nothing of it runs. Each release states the hash. The attribute
`integrity` on a `<script>` that loads the file before the `import` does not do this: some browsers fetch or
run the file again for the `import`, unchecked. A browser too old for `integrity` in an import map checks
nothing. Under a strict policy, `script-src` lists the CDN and the map's own hash.

## Headers

**Your page's policy** needs `frame-src https://play.example.org`, and `script-src` for where it loads
`embed-frame.js` from.

**The playgrounds' host** sends the rule `embed/*` of `headers.json` for the page: its own policy (scripts,
sheets and data from its origin, Trusted Types, no inline code), and `frame-ancestors`, which says who may
frame it. By default that is any site (`*`). To let only one site frame it:

```sh
paidia headers <dir> --base /paidia/ --host cloudflare --embed-ancestors "https://docs.example.org"
```

`paidia verify` takes the same flag, and `lib.checkSite` takes `embedAncestors`. With `*`, any site can use
the bandwidth of the host, since the languages are its files.

- **The frames of programs follow.** Every frame document of the directory allows the sources of
  `--frame-ancestors` (default `'self'`) and the page's ancestors together, `*` if either is `*`. A browser
  checks `frame-ancestors` against every page around a frame, yours included. So with no `--embed-ancestors`
  the frames allow any site. They are sandboxed on an opaque origin with no network, so framing one gives a
  site nothing.
- **Isolation is taken off the page:** the headers with which a site isolates its pages
  ([hosts.md](hosts.md#threads)). With them the page would load no frame, and run nothing.
- **A host that sends no headers** ([hosts.md](hosts.md#hosts-without-headers-github-pages)) cannot restrict
  who frames the page, since a policy in a `<meta>` ignores `frame-ancestors`. Any site can then frame it. It
  still runs nothing without the reader's press.

## What a framing page can and cannot do

It can:

- choose the language, the code, the editor, the toolbar and light or dark colours, read the code, replace it;
- hear the reader's edits, the end of each run and the height of what the frame shows. A program it wrote can
  tell it more through that height, by how many lines it prints: what the reader typed as the program's input,
  say;
- call `run()`, once the reader has pressed Run on its code: from then on it also runs what the reader types
  into that code. New code from `setCode` or the fragment waits for the next press;
- size and place the frame, and remove it.

It can also cover the frame: what the reader sees over or around it is the framing page's. A decoy can get a
press of Run the reader did not mean. The harm is bounded: a press runs only the code the framing page gave,
in the default sandbox, with no network and no access to the playgrounds' origin, which the framing page could
run in a sandbox of its own anyway.

It cannot:

- run a text of its own before the reader has pressed Run on it;
- name a remote, a base, a sandbox setting or a package the directory does not hold (the page's address has no
  key for them, and a key it does not know has no effect);
- reach the playgrounds' origin: the frame has no `sandbox` attribute, but it is a document of another origin,
  and the code runs in the sandboxed frames inside it (`sandbox="allow-scripts"`, no network,
  [sandbox.md](sandbox.md));
- talk to the page from another window: the page reads a message only from its parent window, and after the
  first only from that origin. The client reads only its own frame's messages, and only from the origin of the
  page's URL. Each message is checked against one table before it is used; a message of another type or shape
  is dropped, with one console warning per reason.
