# Playgrounds from a CDN

For somebody whose page has no build and no playgrounds directory of its own. The page takes the elements and
the languages from a CDN that mirrors npm, such as jsDelivr, and checks each file that runs on it by its hash
first. A site that has a build, or serves its own directory, needs none of this
([sites.md](sites.md#install)).

<!-- unpublished -->
Nothing is published yet: this is how it will work, and it works today from a local build of `@paidia/core`.
<!-- /unpublished -->

## A page

**In `<head>`,** put an import map, the stylesheet and one script, the import map before any module script.
Write a version for `VERSION`, and the hashes ([where they are](#the-hashes)):

```html
<script type="importmap">{"imports":{"@paidia/core/":"https://cdn.jsdelivr.net/npm/@paidia/core@VERSION/"}}</script>
<link rel="stylesheet" crossorigin="anonymous" integrity="sha384-…"
  href="https://cdn.jsdelivr.net/npm/@paidia/core@VERSION/cdn/element/static.css">
<script type="module" crossorigin="anonymous" integrity="sha384-…"
  src="https://cdn.jsdelivr.net/npm/@paidia/core@VERSION/cdn/embed.js"
  data-sources="https://cdn.jsdelivr.net/npm/@paidia/lang-python@VERSION/cdn/ sha256-…"
  data-upgrade="pre > code[class*='language-']"></script>
```

**In the page,** write code blocks. The script makes playgrounds of those that `data-upgrade` selects:

```html
<pre><code class="language-python">print("Hello")</code></pre>
```

If your page has a `Content-Security-Policy`, it needs [a few sources more](#the-pages-policy), and copies of
[the sandbox frame](#the-sandbox-frame) on your site.

The script reads these attributes:

| Attribute | What |
|---|---|
| `data-sources` | the languages: for each package its `cdn/` directory and, after a space, the hash of its `index.json`. Repeat the pair for the next one. A name that two have is the first's. Without its hash nothing of a package is read |
| `data-upgrade` | a selector: the code blocks that become playgrounds ([playgrounds.md](playgrounds.md#code-blocks-that-become-playgrounds)) |
| `data-frames` | `auto` (the default) or `inline`: [the sandbox frame](#the-sandbox-frame) |
| `data-lang` | message catalogues ([styling.md](styling.md#strings-and-languages)) |
| `data-theme` | a theme preset ([styling.md](styling.md)) |

- **One tag, in `<head>`.** The script reads its `data-*` only when exactly one script in the document loads
  it and that one is in `<head>`. A second tag, or one in `<body>`, configures nothing and says why on the
  console. The reason is that content placed in a page (Markdown, a comment) can add a tag to the body, never
  to the head. `data-sources` resolve against the page's address, never a `<base>` element's.
- **jsDelivr serves no package over 150 MiB,** counted unpacked. Of the ready-made languages that is Go: serve
  it from your own site ([building.md](building.md#with-the-paidia-command)).
- **Not beside the elements of another copy** ([sites.md](sites.md#which-files-a-page-loads)), and never
  `dist/` or `cdn/element/` in place of `cdn/mapped/`.

A page that may not load the elements at all frames a page of a playgrounds directory instead:
[framed-embed.md](framed-embed.md).

### The hashes

Each release states the SHA-384 of the files that a page pins by hand:

- `cdn/embed.js` and `cdn/element/static.css`, for the page above;
- `cdn/mapped/chunks.json`, for [a script of your own](#from-a-script-of-your-own);
- `cdn/embed-frame.js`, for [the framed embed's client](framed-embed.md#the-client).

On an installed `@paidia/core`, `openssl dgst -sha384 -binary <file> | openssl base64 -A` gives the same,
without the `sha384-` in front. The script holds the hash of every module, so its own `integrity` pins them
all: a changed byte anywhere runs nothing.

A language's line for `data-sources` is in the README of its npm package, with the hash of that version. For a
directory of your own, `paidia site` prints the hash when it builds.

## The import map

The modules of `cdn/mapped/` import each other as `@paidia/core/cdn/mapped/<file>`, and the page's import map
says where that is. So each import is the module that the loader checked, whatever address a CDN answers from:
a redirect runs no other bytes. Without the map, or with one that sends the prefix or a file elsewhere (a
scope for it included), nothing from the CDN runs, and the console names the line to add.

- **One map.** A page that has an import map adds the `@paidia/core/` entry to that one, not a second map:
  Firefox before 162 and Safari before 18.4 take only the first.
- **Never preload or import one of these files yourself.** The browser keeps one module per URL and answers a
  later request for it without looking at its hash. So a file loaded first by a `<link rel="modulepreload">`
  or an `import()` of the page's would run unchecked. The loader refuses to start when it finds a
  `modulepreload` of a listed file without the table's hash, and writes no preload itself. With a loader on
  the page, a lazy import of a URL that no table lists is refused, unless it is on the page's own origin.
- **`Integrity-Policy`** (a response header that blocks scripts loaded without integrity metadata) is neither
  needed nor sent. A site may send it for its own scripts. Safari 26 blocks a module that the import map
  resolves under it, even one the map gives `integrity` (WebKit bug 326340, read 2026-12-17).

## The page's policy

A page with a `Content-Security-Policy` adds a few sources, which this command prints:

```sh
paidia headers --importmap https://cdn.jsdelivr.net/npm/@paidia/core@1.0.0/ \
  --cdn https://cdn.jsdelivr.net/npm/@paidia/core@1.0.0/ \
  --cdn https://cdn.jsdelivr.net/npm/@paidia/lang-python@1.0.0/
```

First comes the import map in one spelling, then the lines:

- `script-src` for those addresses, with the `'sha256-…'` of the map, which is an inline script. Copy the map
  as printed: another spelling has another hash, and so has a map that you merged with your own;
- `connect-src` for `chunks.json` and the languages' files. `--connect` replaces these addresses: give them
  again beside `wss://…` for a remote that the site operates;
- `img-src blob:` for the images that a program draws.

`--styles` adds the source for a theme preset linked from the CDN, and `--served-frames` adds
`frame-src 'self'`. The lines never hold `'unsafe-eval'`, `'wasm-unsafe-eval'`, a `blob:` for scripts or a
`worker-src`. On a host that sends no headers the same goes into a `<meta>` first in `<head>`
([hosts.md](hosts.md#hosts-without-headers-github-pages)).

## The sandbox frame

A program runs in a sandboxed frame, and that frame needs a document. No CDN can be relied on to serve one:
jsDelivr sends `.html` as `text/plain`, and a CDN may add a policy that forbids scripts. So there are two
ways, and `configure({ frames })` chooses:

| `frames` | The frame document | Works when |
|---|---|---|
| `"inline"` | written into the page (`srcdoc`), its text fetched from the CDN with its hash | the page's policy does not restrict scripts or `default-src`: an inline frame inherits it |
| a URL | `<url><policy>/<hash>.html`: a copy that your site, or a host for frames, serves as `text/html` | always; the page's policy adds `frame-src 'self'` (or that host) |
| `"auto"` (default) | the second where the elements' own directory is on the page's own origin, else inline; with no pinned text, the error `frame-policy` | |

**With a policy that restricts scripts, serve copies.** `paidia frames <dir>` writes them into a directory of
your site. No attribute names it: load the elements by [a script of your own](#from-a-script-of-your-own) and
say `configure({ frames: "/frames/" })` there.

- **The copies are of the elements' version:** write them again when you move to another one. The page does
  not compare the two.
- **A language never chooses the frame.** The documents are those beside the elements, the copies `frames`
  names, or the text that `embed.js` and `defineFrom()` pin. A package of a third party, or from a `base`
  attribute, runs in your frames. The page opens a frame document of another origin by its URL only if
  `frames` names that host: it cannot check it, since a fetch and the frame's own request are two requests.
- **A frame that does not start is an error.** It must say `listening` within two seconds. Else the page
  removes it and reports the error `frame-policy`, which names the two ways and prints the command.
- **Keep `frame-src`** in your policy (or `child-src`, or `default-src`): it is a second guard for every frame
  of the page. An inline frame needs no entry in it.
- **Origins for programs.** A page that lists some (`sandbox.network`) makes its frames for that list:
  `paidia headers --cdn … --network <origin>` for inline frames, `paidia frames <dir> --network <origin>` for
  copies ([sandbox.md](sandbox.md#network)).

What the frame holds back, and what it does without its headers, is in [sandbox.md](sandbox.md#the-default).

## From a script of your own

`defineFrom()` is the same loader as a function, for a page whose own script decides. A bundle has it from
`@paidia/core/loader`; without one, copy `cdn/mapped/loader.js` of the package to your site and import that.
The page needs the same import map:

```js
import { defineFrom } from "/loader.js"; // the copy, or "@paidia/core/loader" in a bundle
const { configure } = await defineFrom("https://cdn.jsdelivr.net/npm/@paidia/core@VERSION/cdn/mapped/", {
  integrity: "sha384-…", // of cdn/mapped/chunks.json
});
configure({
  sources: [{ base: "https://cdn.jsdelivr.net/npm/@paidia/lang-python@VERSION/cdn/", integrity: "sha256-…" }],
});
```

It loads from the directory that `chunks.json` came from after redirects, and the map must name that
directory. A file that did not come, or is not the one the table lists, rejects with a `ChunkError`, and
nothing of it runs: show the code without the elements then.

## Trusted Types

If your page enforces Trusted Types, let the command add the two directives of
[sandbox.md](sandbox.md#trusted-types) to the lines:

```sh
paidia headers --cdn https://cdn.jsdelivr.net/npm/@paidia/core@1.0.0/ --trusted-types
```

A worker cannot start in an inline frame of such a page. Serve copies of [the frame](#the-sandbox-frame), and
add `--served-frames`.
