# Building the playgrounds directory

For the author of a site. The playgrounds of your pages load their languages from one directory that your site serves, the
**playgrounds directory**. It holds the language packages, the documents of the sandbox frames that programs run in, the
elements, and the headers your server has to send. This page says how you build it and what else the build can do for
you:

| You want to | Go to |
|---|---|
| build the directory with npm | [With the `paidia` command](#with-the-paidia-command) |
| build it with Nix, or add libraries of your own to a language | [With Nix](#with-nix) |
| have outputs in the pages before anything loads, and test each playground at build time | [A built site's pages](#a-built-sites-pages) |
| test code cells and exercises that are files | [Cells and exercises that are files](#cells-and-exercises-that-are-files) |
| serve the directory from Vite | [In a Vite site](#in-a-vite-site) |

How your host serves the directory is on a page of its own, [hosts.md](hosts.md).

## With the `paidia` command

`paidia` is the command of the npm package `@paidia/core`. Install it with the languages you want, name them in one
command, and check the result:

```sh
npm install @paidia/core @paidia/lang-python @paidia/lang-ocaml
npx paidia site public/paidia --base /paidia/ node_modules/@paidia/lang-python node_modules/@paidia/lang-ocaml
npx paidia verify public/paidia    # every file that the build wrote is there and unchanged
```

- `public/paidia` is where the directory goes. `public/` stands for what your site serves at `/`.
- `--base` is the URL path under which your site serves the directory. With it the build also writes the folder `headers/`, with the
  header file of each host that takes one ([hosts.md](hosts.md)).
- A language's large files lie there compressed, as gzip or brotli, and the page unpacks them. Your server needs no setting for
  them, and your page's policy none either.
- A language that you built yourself, with `paidia package` or Nix, goes into the same command: name its directory
  (`../my-language/dist`) beside the others.
- [frameworks.md](frameworks.md#the-npm-packages) has other ways to run `paidia`.

### Building again

Run the same command again. The new directory replaces the old one as a whole once it is complete.

- **Keep files of your own outside it.** The build lists what it wrote in `files.json`, each file with its hash. If the directory
  holds any other file, or one that you changed, at whatever depth, the build refuses it.
- **Run `paidia headers` again after each build** if you wrote a header file with it into the directory (`_headers`, `.htaccess`,
  `headers/nginx.conf` or `headers/Caddyfile`). That file stays as it was, unless `--base` has the build write it.
- **On Vercel and Firebase Hosting** the rules are in your own `vercel.json` or `firebase.json`. Join them again after an update of
  Paidia, or with other options or languages ([hosts.md](hosts.md#vercel-and-firebase-hosting)).

### Options

The directory holds every shipped message catalogue, so you need no option for the languages of your pages. [cli.md](cli.md#paidia-site) describes
every option. The most used are:

| Option | Does |
|---|---|
| `--compact` | stores the languages' files compressed, for a host that limits the size of a site or compresses nothing ([hosts.md](hosts.md#the-size-of-a-site)) |
| `--precompress` | writes compressed copies beside the files, for nginx and Caddy |
| `--messages <dir>` | lays your own texts over the built-in ones ([styling.md](styling.md#your-own-labels)) |
| `--titles <dir>` | lays your own titles over those of the packages ([styling.md](styling.md#titles-of-tabs-options-and-examples)) |
| `--network`, `--renderers`, `--autorun`, `--markup`, `--threads`, `--canvas` | builds for a sandbox other than the default ([sandbox.md](sandbox.md#the-sandbox-setting)) |
| `--connect <origin>` | names a server that your pages connect to, such as a remote ([hosts.md](hosts.md#a-remote-behind-the-proxy)) |
| `--embed-page` | adds the page of the framed embed ([framed-embed.md](framed-embed.md)) |
| `--settings <file.json>` | reads the options from a file. A key is the option's name as Nix has it (`embedPage`), and a relative path is from the file's own directory |
| `--modules` | prints, for each package, the modules of the elements that a playground loads, and their sizes |

## With Nix

Nix builds the same directory. It is also the way to a language with libraries of your own.

**For a new site** there is a [template with the ready-made languages](https://github.com/paidia-dev/languages/blob/main/docs/nix.md#from-the-template).
`nix flake init -t github:paidia-dev/languages` writes it into an empty directory, and `nix run` serves the site.

**In a flake that you have,** built with flake-parts, import the module and choose languages:

```nix
{
  imports = [ inputs.paidia.flakeModules.default ];
  perSystem.paidia = {
    # A language from any flake: a package from `lib.mkLanguage`.
    languages.my-language.package = inputs'.my-language.packages.default;
    # The engines of a flake of ready-made languages, here `github:paidia-dev/languages`. Its own
    # `flakeModules.default`, imported in the place of the one above, sets this line for you.
    engines = inputs.languages.engines;
    languages.ocaml.enable = true;
  };
}
```

You get two outputs:

- `packages.playgrounds` is the directory. It names no base, so one build serves under any path.
- `checks.playgrounds` checks it, as `paidia verify <directory>` does.

`nix build .#playgrounds` links the directory as `result`. The `paidia` command then writes the headers for your host and checks the
site:

```sh
paidia headers result --base /paidia/ --host cloudflare   # or netlify, vercel, firebase, nginx, caddy, apache
paidia verify site --base /paidia/ --host cloudflare      # a built site, as the host serves it
paidia verify site --base /paidia/ --host none            # a host that sends no headers
paidia serve result --base /paidia/                       # the directory with its headers, on this machine
```

Each host's steps, and the policy that your pages need, are in [hosts.md](hosts.md).

### Let Nix check the site too

- Set `paidia.base` (and `paidia.host`) to have the directory carry `headers/` for that place.
- Set `paidia.site` to a built site to get `checks.playgrounds-site`, which runs `verify` on it.
- With `paidia.compact = true` the languages' files are stored compressed, each language in a derivation of its own
  ([hosts.md](hosts.md#the-size-of-a-site)).
- With `paidia.precompress = true` each file that a host would compress gets a `<file>.br` and a `<file>.gz`, and the rules for nginx and
  Caddy serve them.

### With components from npm

A site that takes `@paidia/react`, or another framework's components, from npm needs a directory of the same version of Paidia. A flake's
module writes the directory with the flake's version, which may be another. So let the `paidia` command among the site's own packages
write it, and take only the languages from the flake. This is a whole `flake.nix` for a site that Vite builds:

```nix
{
  inputs.languages.url = "github:paidia-dev/languages";
  inputs.nixpkgs.follows = "languages/nixpkgs";
  outputs =
    { nixpkgs, languages, ... }:
    let
      system = "x86_64-linux";
      pkgs = nixpkgs.legacyPackages.${system};
      # The packages of package-lock.json, as npm has them.
      nodeModules = pkgs.importNpmLock.buildNodeModules {
        npmRoot = ./.;
        inherit (pkgs) nodejs;
      };
    in
    {
      packages.${system}.default = pkgs.stdenvNoCC.mkDerivation {
        name = "site";
        src = ./.;
        nativeBuildInputs = [ pkgs.nodejs ];
        buildPhase = ''
          ln -s ${nodeModules}/node_modules node_modules
          export PATH=$PWD/node_modules/.bin:$PATH
          paidia site playgrounds --base /paidia/ ${languages.packages.${system}.python}
          vite build --outDir $out
          paidia verify $out --base /paidia/ --host cloudflare
        '';
        dontInstall = true;
      };
    };
}
```

- The Vite plugin puts the directory into the site: `paidia({ dir: "./playgrounds" })` ([below](#in-a-vite-site)). With another
  bundler, copy it to the place that `--base` names.
- A language with libraries of your own goes into the same command: `${languages.engines.lua pkgs { libraries = [ "inspect" ]; }}`.
- `npm update` moves the components and the directory together. The languages move with `nix flake update`.
- Without libraries of your own a language can come from npm too: install `@paidia/lang-python`, name
  `node_modules/@paidia/lang-python` in the command, and the flake needs no `languages`.

### Options by the names of the command

**Every option of `paidia site` and `paidia verify` is there by the same name**, in the module
(`paidia.<name>`) and as an argument of `lib.mkPlaygrounds` and `lib.checkSite`:

- `--embed-page` is `embedPage = true`, and `--messages <dir>` is `messages = ./texts`;
- an option that is repeated, such as `--connect`, is a list;
- the switches of the sandbox are in `sandbox`.

[cli.md](cli.md) says what each does. Some are left out. `--online`, `--remote` and `--origin` need a network, which a
derivation does not have. `--frames` and `--element` are the flake's own.

### Without flake-parts

| The module's | The function |
|---|---|
| `packages.playgrounds` | `inputs.paidia.lib.mkPlaygrounds pkgs { packages = [ … ]; }` |
| `paidia.languagePackages` with `paidia.compact`, for a remote's engines | `lib.compactPackage pkgs package` for each |
| `checks.playgrounds` | `lib.checkPlaygrounds pkgs directory` |
| `checks.playgrounds-site` | `lib.checkSite pkgs { site; base; host; }`, for Vercel and Firebase Hosting with `hostFile` |

### Details

- **Engines.** `engines` is a registry of functions `pkgs: args: package`, empty by default. `languages.<name>.engine`, by default the name
  itself, picks one. Its arguments are `id`, `name`, `aliases` and whatever the engine takes. A language with a
  `package` needs no registry.
- **A small lock.** The flake's own inputs are `nixpkgs` and `flake-parts`. A site that follows both locks one more node, `paidia`. The inputs
  for its development have a lock of their own, which Nix reads only for the framework's own checks and dev shell.

### What the directory holds

It is the same with Nix and with `paidia site`:

| Path | What |
|---|---|
| `index.json` | the list of the languages |
| `blobs/` | the files of every package, each named by its hash (`<sha256>.<ext>`) |
| `frame/<policy>/` | the documents of the sandbox frames |
| `element/`, `chunks/` | the elements, and their scripts with a hash in the name |
| `headers.json` | the response headers as data, with no base |
| `headers/` | the header file of each host that takes one, if you gave a base |
| `licenses.txt` | whose code all this is and under which licence, for your site to link ([sites.md](sites.md#licences)) |

## A built site's pages

`paidia pages` finishes the playgrounds in the pages that a site generator has just written. It computes outputs, so that readers see them
before anything downloads, and it runs each playground, so that a broken one fails the build. Run it once, after the generator and
before you publish:

```sh
paidia pages <site> <playgrounds>                  # every step
paidia pages <site> <playgrounds> --only outputs   # one of them; repeat it for more
```

**It runs your pages' code on your machine**, not in a sandbox. Read [what that means](#the-build-runs-your-pages-code) before
you build pages that other people write.

The Astro integration does all this by itself when the site builds ([frameworks.md](frameworks.md#astro-and-the-markdown-plugins)).

### The steps

The command goes over every `.html` file under `<site>`, in this order:

| Step | What it does |
|---|---|
| `fences` | makes the playgrounds of a generator that has no Markdown plugin, such as mdBook or Hugo |
| `notes` | answers the notes in the code of each `<paidia-playground notes>`: hovers, completions, and the errors the code may have ([fences.md](fences.md#notes)) |
| `outputs` | runs each `<paidia-playground precompute>` and writes what it showed into the page: what Run and an edit bring, and an output on demand that its `tabs` or a `<paidia-output for>` of it name, unless that one needs a place in the code |
| `runs` | runs every playground, as a reader's press of Run would: with its hidden parts, its input, what it builds on and [the files that other playgrounds make](playgrounds.md#a-file-that-another-playground-makes) |
| `states` | checks a proof one step at a time and stores what each step shows ([playgrounds.md](playgrounds.md#proof-states)) |

- **`fences`** reads the words of a fence: mdBook keeps them, Hugo with a render hook
  ([generators.md](generators.md#with-a-fences-words)). The part fences go into their playground, so no reader sees a
  `solution` before they ask.
- **`outputs`** runs the playgrounds of one `session` in one environment
  ([playgrounds.md](playgrounds.md#a-notebook-with-its-results-in-the-page)). It puts images of pixels into the site's
  `paidia-images/`. If your pages' policy has an `img-src`, it needs `'self'` for them.
- **`runs`** reports a playground that ends with an error, never ends, or does not show what its page says it does, with the line of
  its code. The solution of an exercise runs too, and must pass its hidden tests.
- **`states`** takes each playground whose fence says `states`, or with `--states` every one whose package steps. It writes to
  `paidia-states/` at the site's root, so that the reader's Step starts no engine. A proof that does not
  check fails the command.

### When something is wrong

The command reads every page first. If it finds a problem it fails, with a line for each problem that names the page and the
playground, and it changes no file.

- **Code that is meant to fail** says `fails` in its fence, and code that is not to be run here says `untested`. A fence `expected` holds the
  text that a run must show ([fences.md](fences.md#words-for-the-build)).
- **Some playgrounds are left as they are:** the language has no package in `<playgrounds>`, the package's workers do not start under
  Node.js, the page holds no code for it, or a run needs a place in the code, as an expansion at the cursor does. The command says
  how many, and why.
- **A package that did not run by its first variant** (the build of the language that most readers get) is named too.
- **A playground's attribute `variant`** holds here too: only the variants that it leaves run it. The command fails if it leaves
  none. It does not know what your page's script sets with `configure({ variants })`.
- **A language that runs only on a server** takes `--engines <dir>` or `--remote <url>` ([remote.md](remote.md)). The packages that
  the remote holds run through it, the others here.

### How long it takes

Most of the time is the start of each language, then the runs. On a laptop in its balanced profile, 200 short playgrounds took
7 seconds in four languages together (Python, OCaml, JavaScript and C), 3 seconds in Python alone, and 28
seconds in Haskell, whose compiler is slower.

- Each package starts once, whatever the steps. Its playgrounds run one after the other, and up to four packages work side by side
  (`--jobs <n>`).
- `outputs` and `runs` together run a playground once, and the same code on two pages runs once.
- A run may take a minute for each of its steps (`--timeout-ms <ms>`).

### Running it twice

A second run changes nothing in the pages: answered notes and computed outputs are kept. It does run the playgrounds again, but
the words `fails`, `untested` and `expected` are no longer in the pages. So run the step `runs` on what the generator wrote.

### From a script, or with Nix

[cli.md](cli.md#paidia-pages) has every option of the command. A build script calls `buildPages(site, { playgrounds })` of
`@paidia/core/build`, which gives a `PagesReport`. It takes the steps as `only`, and in `fences` the options of a Markdown plugin for the
first step.

With Nix, where a site is a derivation:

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
reader's sandbox. **Build only pages whose authors you would let run a program on that machine.**

- A language's workers are threads of the build's own process. A program that finds its way out of its language has your files, your
  network and the rights of whoever builds.
- The packages that a remote holds run elsewhere. With `--engines` they are processes of their own on the same machine, with the same
  rights and no jail. With `--remote` they run on that server, in its jail.
- The threads start with an empty environment, so a key in a variable is not in the nearest reach. That is a precaution, not a
  wall.

**For pages of other people,** one setting builds the site and runs no playground's code. No worker starts, whatever a fence says:

| Where | The setting |
|---|---|
| `paidia pages` | `--no-execute` |
| `buildPages()` | `execute: false` |
| the Astro integration | `execute: false` |
| `lib.mkPages` | `args = [ "--no-execute" ]` |

Playgrounds then have no outputs, answers to notes or proof states from the build, which says how many asked for them. A
broken playground is not found either. In the reader's browser they run as ever, in the sandbox.

- The Markdown and Vite plugins run no playground's code and need no setting.
- An `.mdx` page is a program of its own, which your generator runs. This setting does not change that.

## Cells and exercises that are files

If your site keeps its code cells and exercises in files of their own, you can prove that they work. The command runs them under Node.js in
each worker variant of a built language package:

```sh
paidia exercises <package-dir> cells
```

It names each failing cell or exercise with the reason, and exits 1. A run in which no cell and no exercise ran fails too.

### What the files are

| In the directory | Is | Passes if |
|---|---|---|
| a file with one of the package's extensions | a **cell** | every output that runs on Run answers `ok`, with no error or warning item |
| a directory with `template.<ext>` and `solution.<ext>` | an **exercise** | the template and the solution do what the mode says |

An exercise may also have `setup.<ext>`, `prelude.<ext>` and `tests.<ext>`. Setup and prelude go at the start of the
document, as on a page ([protocol.md](protocol.md#42-documents)).

You choose the mode with `--mode`. It is never guessed from a file that is missing:

- **`tests`** (the default) needs a `tests` file. The template must compile and pass no verdict, and the solution must pass every
  one. A skipped test counts for neither. The tests run in the outputs that declare `tests`, or in the one you name with
  `--output` (`check` where a package declares none).
- **`gaps`** needs no tests file. The template must run: its Run outputs answer `ok`, even with
  warnings. The solution must run clean, as a cell does.

### Cells that build on others

A cell or an exercise may build on other cells, as a `depends-on` in a page does. List the cells in a file: `<cell
file>.depends-on` beside a cell, or `depends-on` in the directory of an exercise. Here a cell and an exercise use the function of
another cell:

```text
cells/
  square.py                def square(n):
                               return n * n
  squares.py               print(sum(square(n) for n in range(5)))
  squares.py.depends-on    square.py
  total/
    template.py            def total(numbers):
                               return 0  # add up the squares of the numbers
    solution.py            def total(numbers):
                               return sum(square(n) for n in numbers)
    tests.py               def test_total():
                               assert total([1, 2, 3]) == 14
    depends-on             square.py
```

The file holds paths from the top of the directory that you check, here `cells`, also in an exercise. White space separates them.

Their documents come first, in the order of what depends on what, each once. A cycle, or a path that is no cell, fails the check. In a page,
`precompute` does the same with the `id`s of the elements, and runs those of one `session` together.

### See what a failing exercise runs

`paidia compose <package-dir> --exercise <dir> [--part solution]` prints the whole document, so you can run it by hand.

### In a flake, a test or on a remote

In a flake it is a check:

```nix
checks.cells = inputs.paidia.lib.checkExercises pkgs {
  package = config.packages.my-language; # a built language package
  src = ./cells;
};
```

In a test of your own, `await checkExercises(packageDir, dir, { mode: "gaps" })` of `@paidia/core/exercises` resolves with a
list of what it found (`{ check, ok, message? }`). There `checkOutput` is what `--output` is above.

The cells and exercises of a language that runs only on a server go through a remote: `--engines <dir>` starts one on this machine over the
engines directory, and `--remote <url>` (with `--ticket-secret-file`) asks one that runs.

### Show the solution in a page

A page can give the reader the solution too, in `<template data-solution>` ([playgrounds.md](playgrounds.md#exercises)). Write that
template from `solution.<ext>`: the text that the reader opens is then the one this check ran. Code that is only in the pages, and in no
file of its own, is checked there by [`paidia pages`](#a-built-sites-pages).

## In a Vite site

With Vite 6 or later, the plugin `@paidia/core/vite` serves the directory while you develop, and puts it into the build:

```ts
// vite.config.ts
import paidia from "@paidia/core/vite";
export default { plugins: [paidia({ dir: "./public-playgrounds" })] };
```

- **Vite's dev server and `vite preview`** serve the directory at `base`, with the headers that `host` will send (`none`: no headers).
- **A build** copies it into the output for browsers, writable, and renders the header rules for the site, as the Astro integration
  does ([frameworks.md](frameworks.md)). The output for a server gets none of it.

| Option | What | Default |
|---|---|---|
| `dir` | the built playgrounds directory | required |
| `base` | where the site serves the directory, below Vite's own `base`. The elements in your bundle are told, so the page need not say it | `/paidia/` |
| `host` | the host that serves the site: `cloudflare`, `netlify`, `vercel`, `firebase`, `nginx`, `caddy`, `apache` or `none` ([hosts.md](hosts.md)) | `cloudflare` |
| `hostFile` | for `vercel` and `firebase`: your own file that holds the rules, which the build checks and does not write ([hosts.md](hosts.md#vercel-and-firebase-hosting)) | `vercel.json` or `firebase.json` in the working directory |
| `headers` | render the header rules for the site: `_headers`, or the file of nginx, Caddy or Apache. `false` also leaves out the check of `hostFile` | `true` |
| `sandbox` | the sandbox that the directory was built for ([below](#the-options-in-detail)) | none |
| `frameAncestors` | who may frame the frame documents, as a CSP `frame-ancestors` source list | `'self'` |
| `xFrameOptions` | `detach` removes `X-Frame-Options` from the frame documents, for a page on another origin; `keep` leaves it | `keep` |

An option that is not in the table, and a `dir` that is no directory, end the build before anything is bundled.

### The options in detail

- **`sandbox`** takes `network`, `renderers`, `autorun`, `markup`, `threads` and `canvas`, with the values that the directory was built for:
  those of `mkPlaygrounds { sandbox }`, or the flags of `paidia site`. A difference, or any other key, fails the
  build ([sandbox.md](sandbox.md#the-sandbox-setting)).
- **`frameAncestors`** has no effect in a directory with the framed embed's page (`embed/`). That page's ancestors are added to every frame
  document, and they are `*`, since the plugin has no `--embed-ancestors` ([framed-embed.md](framed-embed.md#headers)).
- **A `base` of Vite that is no path** (`./`, or the address of another origin for the assets): the plugin takes the built
  site to be at the root of its origin. If yours is elsewhere, say where the directory is, before any Run:

  ```ts
  import { configure } from "@paidia/core/element/define";
  configure({ base: "/docs/paidia/" });
  ```

  A page's `configure({ base })` wins over what the plugin tells, in Vite's dev server too.
