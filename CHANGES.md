# Changes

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
