Paidia puts code playgrounds on a page: an editor with language-server support, a Run button, and outputs such as what the program prints, a tree or a graph. The code runs in the reader's browser.

<!-- candidate -->
This is a candidate for 1.0.0. npm has it under the tag `next`, and the language packages are not on npm yet. So use these commands in place of the two below, with [Nix](https://nixos.org/download/) for the language:

```sh
npm install @paidia/core@next
nix build github:paidia-dev/languages#python
npx paidia site public/paidia --base /paidia/ result
```

Without the project's [binary cache](https://github.com/paidia-dev/languages/blob/main/docs/nix.md#the-binary-cache) Nix builds the language itself, which takes much longer.
<!-- /candidate -->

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

[docs/sites.md](docs/sites.md#install) goes on from here: the headers your server sends, and the other roads (a course, a framework, Nix, a CDN).

**What there is**

- An element for any page, [wrappers](docs/frameworks.md) for React, Preact, Vue, Svelte, Solid and Angular, an Astro integration, and plugins that make a playground of [a Markdown fence](docs/fences.md).
- More than sixty [languages](https://github.com/paidia-dev/languages#languages), each a package of its own. One of yours is a manifest, a grammar and a worker: [docs/guide.md](docs/guide.md).
- [A sandbox](docs/sandbox.md): by default a program has no network, no storage and no way to the page around it. It starts when the reader presses Run, unless your page marks the playground `autorun`.

**What it does not do**

- It has no server that runs code for you. A language that no browser can run needs [one of your own](docs/remote.md).
- It does not make every language small: an engine can be many megabytes. The button that downloads it says how many.
- It does not run every language in every browser: [docs/browsers.md](docs/browsers.md) says what differs.
- It does not meet every criterion of WCAG 2.2, and no test uses a screen reader: [docs/accessibility.md](docs/accessibility.md) has the list.

The licence is MIT OR Apache-2.0, but AGPL-3.0-or-later for the server, `@paidia/remote`.

**If you used `playgrounds` 0.x:** the packages, the elements and the command have other names now, the old ones no longer work, and the licence is another. [docs/migrating.md](docs/migrating.md) leads from the old names to the new.
