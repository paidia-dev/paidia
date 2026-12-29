# Playgrounds without a server

For somebody whose page is opened as a file: from a disk or a zip archive, as one HTML file that is handed in, or at
a place with no network. Browsers let such a page load neither a module nor the files of a
language from beside it, so the ordinary setup shows no toolbar there. The command `paidia pack` writes Paidia and
the languages that you choose into a script that such a page can load.

What readers get is the same as on a site: the editor, the outputs and the [sandbox](sandbox.md).
[What does not work](#what-does-not-work) is short.

There are three forms:

| You have | Take | You get |
|---|---|---|
| one or more pages in a folder | [a folder beside the pages](#a-folder-beside-the-pages) | `pack.js` and the style sheets, which the pages load |
| one page that has to be a single file | [one HTML file](#one-html-file) | the page with all of it inside |
| a page whose scripts a bundler builds | [a module for your bundler](#a-module-for-your-bundler) | the languages alone, for your own bundle |

A site with a web server needs none of this. There the ordinary directory is better, because a reader then downloads
only the language that they use ([sites.md](sites.md#install)).

## A folder beside the pages

1. Install the framework and the languages, and write the folder:

   ```sh
   npm install @paidia/core @paidia/lang-python
   npx paidia pack handout/paidia node_modules/@paidia/lang-python
   ```

2. Write a page beside it, `handout/index.html`:

   ```html
   <!doctype html>
   <html lang="en">
     <head>
       <meta charset="utf-8">
       <title>Planets</title>
       <link rel="stylesheet" href="paidia/element/static.css">
       <script src="paidia/pack.js"></script>
       <script type="module">
         import "@paidia/core/element/define";
       </script>
     </head>
     <body>
       <paidia-playground language="python">
         <pre><code># How wide are the rocky planets, in thousands of km?
   planets = {"Mercury": 4.9, "Venus": 12.1, "Earth": 12.8, "Mars": 6.8}
   for name, width in planets.items():
       print(f"{name:8}", "●" * round(width))</code></pre>
       </paidia-playground>
     </body>
   </html>
   ```

3. Open the page with a double click, and press Run. The folder `handout/` can go into a zip archive as it is.

`pack.js` comes first, before any module script, and without `type="module"`, `defer` or `async`. It holds Paidia
and the languages. Your page's own script imports what it needs by the names that it would use with npm:

| Import | What it has |
|---|---|
| `@paidia/core/element/define` | defines the elements |
| `@paidia/core/element` | `configure()`, `defineControl()`, `defineItemView()` and the rest of the elements' interface |
| `@paidia/core/items` | what reads the items of an output, such as `itemsToText()` |
| `@paidia/core/controls` | the words and states of the controls, for a toolbar of your own |
| `@paidia/core/highlight` | the colours of code outside a playground |

So the examples of the other pages work here once two things are changed: write the script into the page instead of
loading it as a file, and import from `@paidia/core/…` instead of `/paidia/element/…`.

**The settings of a site** go through `configure()` as anywhere ([sites.md](sites.md)). The pack has named its own
languages already, so leave `sources` and `frames` out.

## One HTML file

Write the page as above, for the folder. Then have it written as one file:

```sh
npx paidia pack --page handout/index.html handout/planets.html node_modules/@paidia/lang-python
```

`planets.html` holds `pack.js`, the style sheets of Paidia that the page links, and the licence texts. You need not
have written the folder first.

The command names what else the page loads, such as a picture, a font in its CSS or a script of yours, and leaves it
as it is. Write such things into the page yourself, or use a tool that puts a page's files into it. An address that a
script puts together while it runs is not found.

## A module for your bundler

Choose this one when a tool such as Vite, webpack or esbuild builds your page: because it uses React or Vue, say, or
[extensions of CodeMirror](model.md#a-feature) of your own, which have to share one copy of CodeMirror with Paidia. The elements
then come from the npm package as usual, and the pack holds the languages alone:

```sh
npx paidia pack --module src/languages node_modules/@paidia/lang-python node_modules/@paidia/lang-sql
```

```js
// src/main.js, with a bundler
import { configure } from "@paidia/core/element";
import "@paidia/core/element/define";
import languages from "./languages/pack.js";

configure({ ...languages });
```

There is no playgrounds directory to serve. Each language, and each large file of one, is a module that is imported
when a reader first needs it.

Ship the licences with your app: `licenses.txt` beside `pack.js`, and the files that it lists. A bundler leaves them out.

### A desktop app or a web app in one bundle

Let the bundler split its output into chunks, as most do by default. The app then starts with the list of languages, and
loads each language on its first use.

If the app has a `Content-Security-Policy` that limits scripts, the pack's frames do not start under it, because they
are written into the page and inherit its policy. Serve the frames yourself then, and give `configure()` their address
as `frames` in place of the pack's ([cdn.md](cdn.md#the-sandbox-frame)).

### A page opened from a disk

No browser imports a module from there, so the bundler has to write one classic script with everything in it. In Vite that
is a library build, since the build of a page always writes a module script:

```js
// vite.config.js
import { defineConfig } from "vite";

export default defineConfig({
  // A library build leaves this name in the code of React and others, and a browser does not know it.
  define: { "process.env.NODE_ENV": '"production"' },
  build: {
    lib: {
      entry: "src/main.js",
      formats: ["iife"],
      name: "page",
      fileName: () => "main.js",
      cssFileName: "main",
    },
  },
});
```

Add `import "@paidia/core/static.css";` to `src/main.js`, and write the page yourself, as `public/index.html`. The build
copies it beside `main.js` and `main.css`. The script is plain, without `type="module"`, and stands at the end of the
body:

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <title>From a bundler</title>
    <link rel="stylesheet" href="main.css">
  </head>
  <body>
    <paidia-playground language="python"><pre><code>print("Hello from a disk")</code></pre></paidia-playground>
    <script src="main.js"></script>
  </body>
</html>
```

`vite build` then writes the three files to `dist/`, and `dist/index.html` opens with a double click.

### A browser extension

An extension reads its own files, so it needs no pack: take the ordinary directory, as `paidia site` writes it
([sites.md](sites.md#install)), and put it into the extension as `paidia/`. A Chrome extension also has to name the
frames as sandboxed pages in its `manifest.json`:

```json
{
  "sandbox": {
    "pages": ["paidia/frame/*"]
  },
  "content_security_policy": {
    "sandbox": "sandbox allow-scripts; script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob:; worker-src blob:; child-src blob:"
  }
}
```

The policy here is the outer limit that Chrome sets, and the frames' own stricter policy still holds inside it.

Take the pack only if the extension should start with one list of languages in its own bundle. Then keep the frames as
above, and give their address:

```js
const { frameDocument, ...rest } = languages;
configure({ ...rest, frames: chrome.runtime.getURL("paidia/frame/") });
```

This was tried in Chrome. Safari has no sandboxed pages for extensions, and Firefox has them from version 154.

## What a page has to keep to

- **No policy that limits scripts.** A `Content-Security-Policy` in the page, with `script-src` or `default-src`, stops
  the pack. The playgrounds' programs are held by the frame's own policy, which the pack brings along. A policy on
  other things works, such as this one for a page that is to contact nobody:

  ```html
  <meta http-equiv="Content-Security-Policy" content="connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'">
  ```

- **No module script as a file** (`<script type="module" src="…">`): no browser reads one from a disk. Write the
  module into the page.
- **No address that begins with `/`.** On a disk that is the disk's own root. Write `paidia/pack.js` or
  `../paidia/pack.js`.
- **Nothing from another host,** if the page has to work with no network.
- **No import map of your own,** if older browsers matter. The pack brings one, and only Chrome 133, Safari 18.4 and
  Firefox 162 or later read a second one.

`paidia verify` looks for all of these, for an import that the page has no file for, and for a pack whose files were
changed since:

```sh
npx paidia verify handout/planets.html
npx paidia verify handout --base /paidia/
```

The first line checks one page. The second one checks every page of a folder in which the pack is `paidia/`. What a
bundler made of the module is not for this check.

## What does not work

- **Languages that need threads or a server.** The command refuses them and says which it is.
- **Very many languages in one script.** A browser holds no script above some 500 MB, and the command says when it is
  too much. All languages that run in a browser come to about that. The module for a bundler has no such limit, as
  long as it is split.
- **Keeping the reader's edits,** for certain. What `storage` keeps for a page on a disk is up to the browser: it may
  be shared with other such pages, or gone the next time.

**The size** of a pack is what the command prints. The reader's browser reads all of it when the page opens, so take
only the languages that the page uses. A page with Python alone is 22 MB. On a current computer its program has run about two seconds
after the page was opened. A page with six languages, C and Rust among them, is 94 MB.

## Licences

A pack hands out the languages' compilers and libraries, so their licence texts have to go with it, and they do. In a
folder they are files beside `pack.js`, listed in `licenses.txt`, also where your bundler takes the pack from. In a single page they stand in the element
`<template id="paidia-licenses">`, which no reader sees unless you show it. If the page is meant to be read with no name
on it, know that these texts name Paidia's and the languages' authors, not you.

## Files from a place of your own

`paidia pack` is made of two settings that you can also use without it, when the files of the languages are
somewhere that a plain request does not reach: behind a login, in a cache, or in your app's own package.

- **`sources`** may have a function `fetch`, which is asked for each file in place of the browser's own
  ([sandbox.md](sandbox.md#where-packages-come-from)).
- **`frames: "inline"` with `frameDocument`** gives the documents that programs run in as text
  ([cdn.md](cdn.md#the-sandbox-frame) says when such a frame works).
