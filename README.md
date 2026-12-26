<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/logo/paidia-horizontal-dark.svg">
    <img src="docs/logo/paidia-horizontal.svg" alt="Paidia" height="64">
  </picture>
</h1>

Code playgrounds that run in the reader's browser: an editor with language-server support,
a Run button, and outputs such as the program's output, an intermediate form, a tree or a
graph. Any language can plug in through one interface.

- **Language packages.** A language is a directory: a manifest, a TextMate grammar, and one
  or more workers (WebAssembly, with a JavaScript fallback). Workers speak the Language
  Server Protocol for the editor, and a few `playground/*` methods for running code.
- **Sandboxed.** Code runs in a Web Worker inside an `<iframe sandbox="allow-scripts">`: an
  opaque origin, no network, no storage. Nothing runs until the reader presses Run, unless your
  page marks a playground `autorun`.
- **Nothing large loads early.** Highlighting works at once. The engine downloads when the
  reader activates a playground, on a button that says how much.
- **One engine per language per page,** shared by every playground on it.
- **Any site.** A `<paidia-playground>` element for any page; wrappers for React, Preact, Vue,
  Svelte, Solid and Angular; an Astro integration; response headers for Cloudflare, Netlify,
  nginx, Caddy and Apache, and a mode for hosts that send none, such as GitHub Pages.

**Status:** tested in Chromium, Firefox and WebKit.<!-- unpublished --> This is the work before 1.0.0,
and nothing is published to npm yet.<!-- /unpublished -->

**Languages.** This repository is the framework and holds no real language. The ready-made
ones (OCaml, OxCaml, Koka, Effekt, Haskell, Python, Rust, Rocq, Agda, SQL, Typst, the logics
of deduxit and more) are in
[`paidia-dev/languages`](https://github.com/paidia-dev/languages), built on this
framework, with the flake module that puts them on a site.

## A playground on a page

With a web server, and Node.js on the machine that builds the site: install the framework and a language, and write
the directory that your site serves (`public/` stands for what it serves at `/`).

```sh
npm install @paidia/core @paidia/lang-python
npx paidia site public/paidia --base /paidia/ node_modules/@paidia/lang-python
```

```html
<link rel="stylesheet" href="/paidia/element/static.css">
<script type="module" src="/paidia/element/define.js"></script>

<paidia-playground language="python">
  <pre><code>squares = [n * n for n in range(6)]
print(squares)</code></pre>
</paidia-playground>
```

The `<link>` and the `<pre><code>` show the code before any script runs, and to a reader without scripts. Without
both, `<paidia-playground language="python">print("Hello")</paidia-playground>` works too, but until the script has run its
lines stand in one.

[docs/sites.md](docs/sites.md#install) goes on from here: the headers your server sends, and the other roads (a framework, a
documentation site, Nix, a CDN).

<!-- unpublished -->
The npm packages, the languages' too, come out with 1.0.0. Until then the directory is built with Nix
([docs/building.md](docs/building.md#with-nix)).
<!-- /unpublished -->

## With a framework or a bundler

The page's components come from npm. The playgrounds directory above stays: the languages and the frames that
their programs run in are served from it.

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

Each framework's package has that framework and `@paidia/core` as peers, and nothing else.
[docs/frameworks.md](docs/frameworks.md) has the wrappers, every package and the Nix
store's links.

## Where to start

| You are | Start with | Then |
|---|---|---|
| a site's author | [docs/sites.md](docs/sites.md), or [course.md](docs/course.md) for a course or a documentation site | [playgrounds.md](docs/playgrounds.md), [model.md](docs/model.md), [frameworks.md](docs/frameworks.md), [building.md](docs/building.md) |
| a language's author | [docs/guide.md](docs/guide.md) | [protocol.md](docs/protocol.md), the templates in [`templates/`](templates/) (`nix flake init -t github:paidia-dev/paidia`) |
| an operator | [docs/hosts.md](docs/hosts.md), [docs/remote.md](docs/remote.md) | [sandbox.md](docs/sandbox.md) |
| a contributor or an agent | [CONTRIBUTING.md](CONTRIBUTING.md) | [docs/architecture.md](docs/architecture.md), [AGENTS.md](AGENTS.md) |

## Reference

- [docs/elements.md](docs/elements.md): every attribute, property, method, event, part and slot
  of the elements.
- [docs/styling.md](docs/styling.md): the look, its tokens and parts, theme presets, languages of
  the page.
- [docs/fences.md](docs/fences.md): the notation of a Markdown fence.
- [docs/protocol.md](docs/protocol.md): the language-package protocol.
- [docs/cli.md](docs/cli.md): every command and option of `paidia` (`paidia --help`).
- [docs/sandbox.md](docs/sandbox.md): what the sandbox holds, and the `sandbox` setting.
- [docs/cdn.md](docs/cdn.md): the elements and the languages from a CDN, for a page with no build.
- [docs/framed-embed.md](docs/framed-embed.md): a playground in a frame of the playgrounds' host,
  for a page that runs no element.
- [docs/shared.md](docs/shared.md): a playground whose code and outputs several people share.
- [docs/migrating.md](docs/migrating.md): the old names and what replaces them.
- [docs/accessibility.md](docs/accessibility.md): what a playground meets of WCAG 2.2 A and AA,
  criterion by criterion, and what is left to the site.
- [docs/browsers.md](docs/browsers.md): what degrades in which browser.
- [docs/modules.md](docs/modules.md) and [docs/sizes.md](docs/sizes.md): every module a page can
  download, and what each weighs.
- [docs/plan.md](docs/plan.md): every decision, each a file in `docs/decisions/` with its reasons.

## Development

Needs Nix with flakes. `direnv allow` (or `nix develop`) enters the dev shell; `menu` lists the
commands, and `check` runs every check, the gate before a commit. Version control is Jujutsu.
[CONTRIBUTING.md](CONTRIBUTING.md) has the rest. A security hole is reported in private: [SECURITY.md](SECURITY.md).

## Licence

MIT OR Apache-2.0, at your option (`LICENSE-MIT`, `LICENSE-APACHE`), for the framework: the
core, the frame, the front ends, the elements and their wrappers, the protocol layer, the
build tools, the Nix library and the documentation. Two parts differ (REUSE 3.3: each file's
SPDX header or `REUSE.toml` says which; the texts are in `LICENSES/`):

| Part | Licence |
|---|---|
| everything else | MIT OR Apache-2.0 |
| `templates/`, the conformance kit's echo fixture: made to be copied | 0BSD |
| `packages/remote`: the engine server | AGPL-3.0-or-later |

The theme presets' palettes follow public colour schemes under the MIT licence, and one under
Apache-2.0; each sheet opens with the notice, which stays in a copy. A copy of a template owes
nothing at all, but a copy that depends on the protocol package takes its licence for that
dependency. Every npm package but `@paidia/remote` is MIT OR Apache-2.0. See `CONTRIBUTING.md`
to contribute.

`packages/remote`, the supervisor that runs a site's engines on a machine the site operates, is
AGPL-3.0-or-later (`packages/remote/LICENSE`): a network service owes its source to its
users, which the permissive licences' duties on distribution do not give. It combines with the
rest by section 13 of the AGPL. The wire it speaks, `stdioEndpoint()`, the ticket signer and the
ready-made workers are in the permissive layer, so a client, another remote or a worker in any
language owes nothing to it. No other npm package contains it. An operator who changes it sets
`source`, the URL its welcome gives to its users.
