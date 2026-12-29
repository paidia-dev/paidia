<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/logo/paidia-horizontal-dark.svg">
    <img src="docs/logo/paidia-horizontal.svg" alt="Paidia" height="64">
  </picture>
</h1>

Paidia puts code playgrounds on a web page. Your reader changes the code, presses Run and sees the result
below it. The program runs in their own browser, so you need no server that runs code.

```html
<paidia-playground language="python">
  <pre><code># How wide are the rocky planets, in thousands of km?
planets = {"Mercury": 4.9, "Venus": 12.1, "Earth": 12.8, "Mars": 6.8}
for name, width in planets.items():
    print(f"{name:8}", "●" * round(width))</code></pre>
</paidia-playground>
```

On the page this is an editor with your code in it, a Run button and a place for the output. The editor marks
mistakes and completes names, if the language has a language server. Beside printed text, an output can be a
table, a picture, a tree or a graph.

## Is it for you?

- **Languages.** More than eighty are ready: Python, JavaScript, C++, Haskell, OCaml, SQL, Rocq, Agda, Typst
  and others. [Their list](https://github.com/paidia-dev/languages#languages) says what each can do. You can
  [add your own](docs/guide.md).
- **A language that you are designing.** The readers of your paper can try it in their browser: with its types and
  errors in the editor, its derivations or its steps as outputs, and the paper's programs in a menu. [Little is
  needed for a first demo](docs/guide.md#a-language-from-research), and it can be one HTML file that opens without a
  server.
- **Your site.** Any page that may load a script: plain HTML, a static site generator, or an app with React,
  Preact, Vue, Svelte, Solid or Angular. Astro has an integration.
- **What you need.** A web server or static host for your pages, and Node.js on the machine that builds the
  site.
- **What it costs your page.** About 20 kB of script at first. A playground's own code, about 230 kB with the
  full editor, comes when the reader scrolls near it. The language comes when they press Run, and the button
  says how big it is: 0.1 MB for Lua, 5 MB for Python, 36 MB for Haskell. All playgrounds of one language on a
  page share it.
- **Is it safe?** By default a program has no network, no storage and no way to the page around it, and
  nothing runs until the reader presses Run. You can mark a playground of your own to run by itself. [What the
  sandbox holds](docs/sandbox.md), and what it does not, has a page of its own.
- **Which browsers.** It is tested in Chromium, Firefox and WebKit, the engine of Safari. [What differs
  between them](docs/browsers.md) is listed, with the oldest version of each.

**What it does not do.** It has no server that runs code for you: a language that no browser can run needs
[one of your own](docs/remote.md). It does not meet every criterion of WCAG 2.2, and [the
list](docs/accessibility.md) says which.

## A playground on a page

These steps are for a site with a web server. `public/` stands for the directory that it serves at `/`.

1. Install the framework and a language, and write the directory that your playgrounds are served from:

   ```sh
   npm install @paidia/core @paidia/lang-python
   npx paidia site public/paidia --base /paidia/ node_modules/@paidia/lang-python
   ```

2. Put the stylesheet, the script and a playground on a page:

   ```html
   <link rel="stylesheet" href="/paidia/element/static.css">
   <script type="module" src="/paidia/element/define.js"></script>

   <paidia-playground language="python">
     <pre><code># How wide are the rocky planets, in thousands of km?
   planets = {"Mercury": 4.9, "Venus": 12.1, "Earth": 12.8, "Mars": 6.8}
   for name, width in planets.items():
       print(f"{name:8}", "●" * round(width))</code></pre>
   </paidia-playground>
   ```

3. Open the page through your web server and press Run.

[docs/sites.md](docs/sites.md#install) goes on from here. It has a whole page to copy, the headers that your
server should send, and the ways for other kinds of site.

## With a framework or a bundler

The components come from npm. You still need the directory of step 1 above: the languages, and the frames that
programs run in, are served from it.

| Site | `npm install` | Import |
|---|---|---|
| a bundler, no framework | `@paidia/core` | `import "@paidia/core/element/define"` |
| React | `@paidia/core @paidia/react` | `import { Playground } from "@paidia/react"` |
| Preact | `@paidia/core @paidia/preact` | `import { Playground } from "@paidia/preact"` |
| Vue | `@paidia/core @paidia/vue` | `import { Playground } from "@paidia/vue"` |
| Svelte | `@paidia/core @paidia/svelte` | `import { Playground } from "@paidia/svelte"` |
| Solid | `@paidia/core @paidia/solid` | `import { Playground } from "@paidia/solid"` |
| Angular | `@paidia/core @paidia/angular` | `import { Playground } from "@paidia/angular"` |
| Astro | `@paidia/core @paidia/astro` | `import paidia from "@paidia/astro"` |

[docs/frameworks.md](docs/frameworks.md) shows how to use each, and says what every package holds.

## Where to start

| You want to | Start with | Then |
|---|---|---|
| put playgrounds on a site | [docs/sites.md](docs/sites.md) | [examples.md](docs/examples.md) for pages to copy, [playgrounds.md](docs/playgrounds.md) for what they can do, [building.md](docs/building.md) for their files. With Nix, `nix flake init -t github:paidia-dev/languages` starts a site |
| make a course or a documentation site, or any new site with Astro | [docs/course.md](docs/course.md) | [fences.md](docs/fences.md), [generators.md](docs/generators.md) |
| find out why a playground does not work | [docs/troubleshooting.md](docs/troubleshooting.md) | [hosts.md](docs/hosts.md) |
| make a language playable | [docs/guide.md](docs/guide.md) | [protocol.md](docs/protocol.md), the templates in [`templates/`](templates/) (`nix flake init -t github:paidia-dev/paidia`) |
| let the readers of a paper try its language | [docs/guide.md](docs/guide.md#a-language-from-research) | [offline.md](docs/offline.md) for one file that needs no server |
| host playgrounds, or run languages on a server | [docs/hosts.md](docs/hosts.md), [docs/remote.md](docs/remote.md) | [sandbox.md](docs/sandbox.md) |
| change Paidia itself | [CONTRIBUTING.md](CONTRIBUTING.md) | [docs/architecture.md](docs/architecture.md), and [AGENTS.md](AGENTS.md) for a coding agent |

## All pages

**How to**

- [docs/sites.md](docs/sites.md): a first playground, and the settings of a site.
- [docs/examples.md](docs/examples.md): pages to copy, by use.
- [docs/course.md](docs/course.md): a course, from an empty directory to its host.
- [docs/playgrounds.md](docs/playgrounds.md): what a playground can do, feature by feature.
- [docs/generators.md](docs/generators.md): Docusaurus, MkDocs, Hugo, mdBook, Sphinx and other generators.
- [docs/frameworks.md](docs/frameworks.md): the components for each framework, Astro, and the npm packages.
- [docs/server-frameworks.md](docs/server-frameworks.md): Rails, Django and others, htmx and Turbo, front ends
  in other languages.
- [docs/model.md](docs/model.md): playgrounds from a script.
- [docs/styling.md](docs/styling.md): the look, its theme presets, and the languages of the page.
- [docs/cdn.md](docs/cdn.md): the elements and the languages from a CDN, for a page with no build.
- [docs/framed-embed.md](docs/framed-embed.md): a playground in a frame, for a page that runs no element.
- [docs/offline.md](docs/offline.md): a page that is opened as a file, or languages inside an app, with no server.
- [docs/shared.md](docs/shared.md): a playground whose code and outputs several people share.
- [docs/building.md](docs/building.md): building the directory of languages and frames.
- [docs/hosts.md](docs/hosts.md): serving it, host by host.
- [docs/remote.md](docs/remote.md): running languages on a server of your own.
- [docs/guide.md](docs/guide.md): making a language playable.
- [docs/troubleshooting.md](docs/troubleshooting.md): when a playground stays empty or does not run.

**To look something up**

- [docs/elements.md](docs/elements.md): every attribute, property, method, event, part and slot of the
  elements.
- [docs/fences.md](docs/fences.md): the words of a Markdown fence.
- [docs/cli.md](docs/cli.md): every command and option of `paidia`.
- [docs/protocol.md](docs/protocol.md): what a language package holds, and how a page talks to it.
- [docs/modules.md](docs/modules.md) and [docs/sizes.md](docs/sizes.md): every module a page can download, and
  what it weighs.
- [docs/migrating.md](docs/migrating.md): what a change that breaks something asks of you.

**What to expect of it**

- [docs/sandbox.md](docs/sandbox.md): what a program can and cannot do, and the `sandbox` setting.
- [docs/browsers.md](docs/browsers.md): what differs in which browser.
- [docs/accessibility.md](docs/accessibility.md): what a playground meets of WCAG 2.2 A and AA, and what is
  left to the site.
- [docs/plan.md](docs/plan.md): every decision, each a file in `docs/decisions/` with its reasons.

## Development

This repository is the framework. The ready-made languages are in
[`paidia-dev/languages`](https://github.com/paidia-dev/languages), which is built on it.

You need Nix with flakes. `direnv allow` (or `nix develop`) enters the development shell. There, `menu` lists
the commands, and `check` runs every check, which must pass before a commit. Version control is Jujutsu.
[CONTRIBUTING.md](CONTRIBUTING.md) has the rest. Please report a security hole in private:
[SECURITY.md](SECURITY.md) says how.

## Licence

The framework is under MIT OR Apache-2.0, at your option (`LICENSE-MIT`, `LICENSE-APACHE`). Two parts differ:

| Part | Licence |
|---|---|
| everything but the two below | MIT OR Apache-2.0 |
| `templates/` and the echo fixture of the conformance kit, which are made to be copied | 0BSD |
| `packages/remote`, the server that runs languages on a machine of yours | AGPL-3.0-or-later |

- **Your site.** Every npm package but `@paidia/remote` is MIT OR Apache-2.0, and no other package contains
  that one.
- **A theme preset** follows a public colour scheme. Most of these are under the MIT licence, and one is under
  Apache-2.0. Each stylesheet opens with the notice of its scheme, which must stay in a copy.
- **A copy of a template** owes nothing. If it depends on the protocol package, that package's licence holds
  for the dependency.
- **The remote** is a network service, and the AGPL has such a service offer its source to its users. If you
  change it, set `source` to the address of your version. A client, a worker or another server that speaks to
  it owes it nothing: the protocol, `stdioEndpoint()`, the ticket signer and the ready-made workers are in the
  packages under MIT OR Apache-2.0. The two licences combine by section 13 of the AGPL.

Each file's SPDX header or `REUSE.toml` says its licence (REUSE 3.3), and the texts are in `LICENSES/`.
[CONTRIBUTING.md](CONTRIBUTING.md) says how to contribute.
