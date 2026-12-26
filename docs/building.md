# Building the playgrounds directory

For a site's author: how to build the directory a page's playgrounds come from (the language
packages, the sandbox frames, the elements and the headers as data), with Nix or with the
`paidia` command, how to finish the playgrounds in the pages of a built site, and how to get the
directory's headers for a host. Serving it, per host, is in
[hosts.md](hosts.md).

## With Nix

In a flake built with flake-parts, import the module and choose languages:

```nix
{
  imports = [ inputs.paidia.flakeModules.default ];
  perSystem.paidia = {
    # A language from any flake: a package from `lib.mkLanguage`.
    languages.my-language.package = inputs'.my-language.packages.default;
    # An engine of a flake of ready-made languages, which fills `engines`
    # (`paidia-dev/languages` does):
    engines = inputs'.languages.engines;
    languages.ocaml.enable = true;
  };
}
```

`engines` is a registry of `pkgs: args: package`, empty by default; `languages.<name>.engine`
(by default the name itself) picks one, with its arguments (`id`, `name`, `aliases` and
whatever the engine takes). `package` needs no registry.

`packages.playgrounds` is then a directory to serve under any path, and `checks.playgrounds`
checks it (`lib.checkPlaygrounds pkgs directory` without flake-parts, the same as `paidia verify <directory>`). It contains `index.json`, the files of every package as `blobs/<sha256>.<ext>`, the
sandbox frames (`frame/<policy>/`), the elements (`element/`, and `chunks/` for the scripts with a hash
in their name) and `headers.json`: the response headers as data, which hold no base, so one build serves anywhere. Whose code all this is, and under which licence, is listed in
`licenses.txt`, for the site to link ([sites.md](sites.md#licences)). The headers for a host come from the
`paidia` command, for where the directory is served:

```sh
paidia headers result --base /paidia/ --host cloudflare   # or netlify, nginx, caddy, apache
paidia verify site --base /paidia/ --host cloudflare      # a built site, as the host serves it
paidia verify site --base /paidia/ --host none            # a host that sends no headers
paidia serve result --base /paidia/                       # the directory with its headers, on this machine
```

Set `base` (and `host`) to have the directory carry `headers/` for that place, and set `site`
to a built site to get `checks.playgrounds-site`, which runs `verify` on it
(`lib.checkSite pkgs { site; base; host; }` without flake-parts). With `precompress = true`, each
file a host would compress gets a `<file>.br` and a `<file>.gz`, and the nginx and Caddy headers
serve them. [hosts.md](hosts.md) has each host's recipe and the policy your pages need. Without flake-parts, call
`inputs.paidia.lib.mkPlaygrounds pkgs { packages = [ … ]; }`.

**Every option of `paidia site` and `paidia verify` is there by the same name**, in the module
(`paidia.<name>`) and as an argument of `lib.mkPlaygrounds` and `lib.checkSite`: `--embed-page` is
`embedPage = true`, `--messages <dir>` is `messages = ./texts`, `--connect` (repeated) is a list, and the switches of the
sandbox are in `sandbox`. [cli.md](cli.md) says what each does. Left out: `--online`, `--remote` and `--origin`, as
a derivation has no network, and `--frames` and `--element`, which are the flake's own.

The flake keeps a consumer's lock small: its own inputs are `nixpkgs` and `flake-parts`, so a
site that follows both locks one more node, `paidia`. The inputs of development (the
formatter, the Rust toolchain for the template) belong to a partition with a lock of its own
(`nix/inputs/`), which Nix reads only for this repository's own checks and dev shell.

## With the `paidia` command

The `paidia` command of the npm package `@paidia/core` ([frameworks.md](frameworks.md#the-npm-packages)
says how to run it, also with Nix alone) builds the same directory from built language packages and
from npm language packages (a directory whose `cdn/` holds an `index.json`), with the framework's frame
documents and elements:

```sh
paidia site dist/paidia --base /paidia/ <package>…
paidia verify dist/paidia    # that every file the build wrote is there and unchanged
```

`<out>` is new or empty, or an earlier build's, which the new one replaces as a whole once it is complete.
The build lists what it wrote in `files.json`, each file with its hash. A directory that holds any other file, or one
that you changed, is refused at any depth, so keep files of your own outside it. The header file that
`paidia headers` wrote into it (`_headers`, `.htaccess`, `headers/nginx.conf` or `headers/Caddyfile`) stays, unless
`--base` has the build write that file itself: run `paidia headers` again after each build.

The directory holds every shipped message catalogue. `--precompress` writes the compressed files,
`--messages <dir>` lays the site's own texts over them ([styling.md](styling.md#your-own-labels)),
`--titles <dir>` its own titles over the packages' ([styling.md](styling.md#titles-of-tabs-options-and-examples)), and
`--network`, `--renderers`, `--autorun`, `--markup`, `--threads` and `--canvas` build for a sandbox other than the default
([sandbox.md](sandbox.md#the-sandbox-setting)). `--embed-page` adds the framed embed's page
([framed-embed.md](framed-embed.md)). `--settings <file.json>` reads the options from a file, by the names that Nix has, with relative paths from the file's own directory. `--modules` prints, for each package, the
modules of the elements a playground loads and their sizes.

## A built site's pages

`paidia pages` finishes the playgrounds in the pages that a site generator has just written, with the
languages' own workers under Node.js. That runs the pages' code on your machine
([below](#the-build-runs-your-pages-code)). Run it once, after the generator and before you publish:

```sh
paidia pages <site> <playgrounds>                  # every step
paidia pages <site> <playgrounds> --only outputs   # one of them; repeat it for more
```

It goes over every `.html` file under `<site>`, and does in this order:

| Step | What |
|---|---|
| `fences` | Makes the playgrounds of a generator that has no Markdown plugin, from the words of its fences: mdBook keeps them, Hugo with a render hook ([sites.md](sites.md#with-a-fences-words)). The part fences go into their playground, so no reader sees a `solution` before they ask. |
| `notes` | Answers the notes in the code of each `<paidia-playground notes>`: hovers, completions, and the errors the code may have ([fences.md](fences.md#notes)). |
| `outputs` | Runs each `<paidia-playground precompute>` and writes what it showed into the page, where readers see it before anything downloads. The playgrounds of one `session` run in one environment ([playgrounds.md](playgrounds.md#a-notebook-with-its-results-in-the-page)). Images of pixels go to the site's `paidia-images/`; a page's policy with an `img-src` needs `'self'` in it for them. |
| `runs` | Runs every playground, as a reader's press of Run would: with its hidden parts, its input, and what it builds on. One that ends with an error, never ends, or does not show what its page says it does is a problem, with the line of its code. An exercise's solution runs too, and must pass its hidden tests. |
| `states` | For each playground whose fence says `states` (or every one whose package steps, with `--states`), checks the proof a step at a time and writes what its goals show after each step into `paidia-states/` at the site's root, so that the reader's Step starts no engine ([playgrounds.md](playgrounds.md#proof-states)). A proof that does not check fails the command. |

- **What is wrong fails the command**, with a line for each problem that names the page and the
  playground. Every page is read first, and no file is changed.
- **Code that is meant to fail says `fails`** in its fence, code that is not to be run here `untested`, and
  a fence `expected` holds the text a run must show ([fences.md](fences.md#words-for-the-build)).
- **A playground is left as it is** where its language has no package in `<playgrounds>`, the package's
  workers do not start under Node.js, the page holds no code for it, or a run of the language needs a
  place in the code, as an expansion at the cursor does. The command says how many, and why. It also names a
  package that did not run by its first variant, which most readers get.
- **A language that runs only on a server** takes `--engines <dir>` or `--remote <url>`
  ([remote.md](remote.md)): the packages the remote holds run through it, the others here.
- **Each package starts once**, whatever the steps. The playgrounds of one package run one after the
  other, and up to four packages work side by side (`--jobs <n>`). `outputs` and `runs` together run a
  playground once, and the same code on two pages runs once.
- **The time** is mostly the start of each language, then the runs. On a laptop in
  its balanced profile, 200 short playgrounds took 7 seconds in four languages together (Python, OCaml,
  JavaScript and C), 3 seconds in Python alone and 28 seconds in Haskell, whose compiler is slower. A run
  may take a minute for each of its steps (`--timeout-ms <ms>`).
- A second run changes nothing in the pages: answered notes and computed outputs are kept. It runs the
  playgrounds again, but the words `fails`, `untested` and `expected` are no longer there: run the step
  `runs` on what the generator wrote.

[cli.md](cli.md#paidia-pages) has every option. The Astro integration does the same when the site
builds ([frameworks.md](frameworks.md#astro-and-the-markdown-plugins)); a build script calls
`buildPages(site, { playgrounds })` of `@paidia/core/build`, which takes the steps as `only`,
and in `fences` a Markdown plugin's options for the first, and gives a `PagesReport`. With Nix, where a
site is a derivation:

```nix
packages.site = inputs.paidia.lib.mkPages pkgs {
  site = config.packages.generated-site;            # what the generator wrote
  playgrounds = config.packages.playgrounds;
  # engines = inputs.paidia.lib.mkRemoteEngines pkgs [ package… ];   # those only a remote runs
  # args = [ "--timeout-ms" "120000" ];                                 # further options
};
```

### The build runs your pages' code

The steps `notes`, `outputs`, `runs` and `states` run the code of your pages on the machine that builds the site, not in a
reader's sandbox. A language's workers are threads of the build's own process there: a program that finds its way out
of its language has your files, your network and the rights of whoever builds. The packages that a remote holds run elsewhere:
with `--engines` as processes of their own on the same machine, with the same rights and no jail; with `--remote` on that server, in its jail.
**Build only pages whose authors you would let run a program on that machine.** The threads start with an empty environment, so a
key in a variable is not in the nearest reach; that is a precaution, not a wall.

For pages of other people, one setting builds the site and runs no playground's code. No worker starts, whatever a fence says:

| Where | The setting |
|---|---|
| `paidia pages` | `--no-execute` |
| `buildPages()` | `execute: false` |
| the Astro integration | `execute: false` |
| `lib.mkPages` | `args = [ "--no-execute" ]` |

Then playgrounds have no outputs, answers to notes or proof states from the build, which says how many asked for them. A
broken playground is not found either. They run in the reader's browser as ever, in the sandbox. The Markdown and Vite
plugins run no playground's code and need no setting. An `.mdx` page is a program of its own, which your generator runs: this setting does not
change that.

## In a Vite site

`@paidia/core/vite` (Vite 6 and later) serves the built directory from Vite's dev server and from
`vite preview`, at `base` with the headers that `host` will send (`none`: no headers). A build copies it into the
output for browsers (writable; a server's output gets none) and renders the header rules for the site, as
the Astro integration does ([frameworks.md](frameworks.md)):

```ts
// vite.config.ts
import paidia from "@paidia/core/vite";
export default { plugins: [paidia({ dir: "./public-playgrounds" })] };
```

| Option | What | Default |
|---|---|---|
| `dir` | the built playgrounds directory | required |
| `sandbox` | the sandbox the site expects: `network`, `renderers`, `autorun`, `markup`, `threads` and `canvas`, the values the directory was built for (`mkPlaygrounds { sandbox }`, or the flags of `paidia site`); a difference or any other key fails the build ([sandbox.md](sandbox.md#the-sandbox-setting)) | none |
| `base` | where the site serves the directory, below Vite's own `base`. The elements in your bundle are told, so the page need not say it | `/paidia/` |
| `headers` | render the header rules for the site: `_headers`, or the file of nginx, Caddy or Apache | `true` |
| `host` | the host that serves the site: `cloudflare`, `netlify`, `nginx`, `caddy`, `apache` or `none` ([hosts.md](hosts.md)) | `cloudflare` |
| `frameAncestors` | who may frame the frame documents, as a CSP `frame-ancestors` source list; a directory with the framed embed's page (`embed/`) adds the page's ancestors to every frame document: `*`, which overrides this, as the integration has no `--embed-ancestors` ([framed-embed.md](framed-embed.md#headers)) | `'self'` |
| `xFrameOptions` | `detach` removes `X-Frame-Options` from the frame documents, for a page on another origin; `keep` leaves it | `keep` |

Where Vite's `base` is no path (`./`, or the address of another origin for the assets), the plugin takes the built
site to be at the root of its origin. If yours is elsewhere, say where the directory is, before any Run. A page's
`configure({ base })` wins over what the plugin tells, in Vite's dev server too:

```ts
import { configure } from "@paidia/core/element/define";
configure({ base: "/docs/paidia/" });
```

An option that is not in the table, and a `dir` that is no directory, end the build before anything is bundled.

## Subpaths outside the semver guarantee

Every export of the npm packages follows semver, except these. Any release may change
them, a patch too; the API baseline records each as a subpath, with none of its names. Each is a
tool for a package's own tests, or a name the framework's own packages import. A package of the
framework that imports one depends on that sibling's exact version (`@paidia/core` and
`@paidia/worker` on `@paidia/protocol`, `@paidia/astro` on `@paidia/core`), as Angular's and Vue's
packages pin theirs, and `npm-check.ts` fails any other range.

| Subpath | What | Use it for |
|---|---|---|
| `@paidia/core/testing/node` | an engine with an injected launcher, and the reader's token | a test that drives the kernel's engine itself, under Node.js |
| `@paidia/core/fences` | the one transform from a fenced code block to an element | nothing: `@paidia/astro` is built on it; a site uses `/remark`, `/rehype`, `/markdown-it` or `/vite` |
| `@paidia/protocol/internal` | every module of the protocol layer whole | nothing: the framework's own packages import it; a language package imports `@paidia/protocol` |
| `@paidia/remote/testing` | a remote on a loopback port with the unsafe sandbox | a package's own tests, never a public listener |

Each function, class and constant within the guarantee is in a document, and each type that a signature names can be
imported. A name for the framework's own code alone is behind one of these subpaths, or not exported.

Within the guarantee, a minor release may add a member to a union or a record (an item kind, a
trigger, a status, a feature) and change the kernel's policy (`METHOD`'s `limits` and
`admits`): code that reads one keeps a default branch, and reads a limit at run time. The wire's
own limits are fixed for its version 1, raised or lowered ([protocol.md](protocol.md#7-versioning)).

A language package's own checks use `@paidia/core/conformance`, which the guarantee covers
([guide.md](guide.md#a-languages-own-checks)); a test that drives the kernel's engine itself uses
`@paidia/core/testing/node`.
