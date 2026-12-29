# The paidia command

<!-- Printed from the rows of packages/build/cli.ts by `node packages/adapters/gen/write.ts --write`: change them there. -->

`paidia` is the command of the npm package `@paidia/core`, and of the dev shell. This page is what its `--help` says.

| You have | Use, in order |
|---|---|
| a site ([building.md](building.md)) | `paidia site`, `paidia headers`, `paidia pages`, `paidia verify`; `paidia serve` to look at it |
| a language of your own ([guide.md](guide.md)) | `paidia package`, `paidia check` |
| a page that is opened as a file, or an app ([offline.md](offline.md)) | `paidia pack`, `paidia verify` |
| exercises or a course ([course.md](course.md)) | `paidia exercises` |
| a server that runs engines ([remote.md](remote.md)) | `paidia engines`; `paidia-remote` of `@paidia/remote` runs what it writes |

`paidia --version` prints the version. `paidia --help` lists the commands, `paidia worker --help` a group's, and `paidia <command> --help` says what one does and takes.

An unknown option, or a command line the command cannot take, prints the command's usage and exits
2; a check that fails exits 1.

| Command | Does |
|---|---|
| [`paidia check`](#paidia-check) | Checks a built language package with the conformance kit. |
| [`paidia compose`](#paidia-compose) | Prints the document a host sends the package for some code. |
| [`paidia engines`](#paidia-engines) | Writes a package as an engine: what a remote serves. |
| [`paidia exercises`](#paidia-exercises) | Checks a site's cells and exercises on a built package. |
| [`paidia frames`](#paidia-frames) | Copies the frame documents, for a page that serves them itself. |
| [`paidia headers`](#paidia-headers) | Prints the headers a playgrounds directory needs, or joins them into the site's own file, or prints what a page adds to its policy. |
| [`paidia pack`](#paidia-pack) | Writes the elements and chosen languages as one script, for a page that is opened as a file. |
| [`paidia package`](#paidia-package) | Builds a language package from its source, for a site or for npm. |
| [`paidia pages`](#paidia-pages) | Finishes the playgrounds of a built site's pages: makes them of the fences a generator left, answers their notes, computes their outputs, and runs each one, so that a broken one fails the build. |
| [`paidia serve`](#paidia-serve) | Serves a playgrounds directory with its headers. |
| [`paidia site`](#paidia-site) | Builds a playgrounds directory from built and npm language packages. |
| [`paidia test-server`](#paidia-test-server) | Serves a built directory to browser tests, with strict headers. |
| [`paidia theme`](#paidia-theme) | Prints the CSS of a theme: a preset with tokens of your own. |
| [`paidia verify`](#paidia-verify) | Checks a playgrounds directory, a pack, or a built site that holds one, as its host serves it. |
| [`paidia worker exec`](#paidia-worker-exec) | Runs the reader's code as native programs, on a remote. |
| [`paidia worker lsp`](#paidia-worker-lsp) | Runs a native language server behind the wire, on a remote. |
| [`paidia worker world`](#paidia-worker-world) | Runs a package's browser worker under Node, on stdin and stdout. |

## paidia check

```sh
paidia check <package-dir> [options.json] [options]
```

Checks a built language package with the conformance kit.

The JSON file after the package directory holds the kit's options ([guide.md](guide.md)). A worker with no browser variant is checked only through a remote: --engines or --remote.

| Option | Does |
|---|---|
| `--update <examples-dir>` | Write the expected files the manifest names into &lt;examples-dir>, instead of comparing them. |
| `--remote <url>` | Run every worker through the remote at &lt;url> (`ws://…`, [remote.md](remote.md)) instead of in this process. |
| `--ticket-secret-file <file>` | With --remote: the remote's ticket secret, in hex, from which a ticket is signed for each connection. |
| `--engines <dir>` | Start a remote on loopback over the engines directory &lt;dir> (`paidia engines`) and run every worker through it. Needs `paidia-remote`, the program of @paidia/remote. |
| `--modules` | Also print the modules of the elements a playground of the package loads, with their sizes. |
| `--json` | Print one JSON array and nothing else on standard output: the findings, `{ check, ok, warning?, message? }`; with --modules the modules, and the findings on standard error. |
| `--element <dir>` | With --modules: the directory that holds the elements' `element/` and `chunks/` (default: this npm package's `cdn/`). |

## paidia compose

```sh
paidia compose <package-dir> --code <file> [options]
paidia compose <package-dir> --exercise <dir> [options]
```

Prints the document a host sends the package for some code.

The hidden parts, each closed by the manifest's terminator, then the code, and the line where the code starts.

| Option | Does |
|---|---|
| `--code <file>` | The code. |
| `--setup <file>` | With --code: the setup, which runs first. |
| `--prelude <file>` | With --code: the prelude, which runs after the setup. |
| `--exercise <dir>` | An exercise's directory, whose files say each part. |
| `--part template\|solution` | With --exercise: the code it takes (default `template`). |
| `--json` | Print `{ text, firstLine, codeStart }` as JSON. |

## paidia engines

```sh
paidia engines <package-dir> <engines-dir> [options]
```

Writes a package as an engine: what a remote serves.

Writes `<engines-dir>/<id>.<build>/`: the package and its `remote.json`. A hosted worker runs `worker world` through --node and --cli.

A package with a link that leads out of &lt;package-dir>, other than straight to a path of the Nix store, is refused.

| Option | Does |
|---|---|
| `--node <path>` | The Node.js a hosted worker runs on (default: this process's). |
| `--cli <path>` | The program a hosted worker runs, given `worker world …` (default: this command). |
| `--compact` | For a site that is built with `paidia site --compact`: a remote runs a package for the pages that have the same form of it. |
| `--closure <file>` | A file of store paths, one to a line (what `closureInfo` writes), that a jail binds read-only. |
| `--native <file>` | A JSON file of the entries of the workers that declare `remote`, by worker id, whose hashes the manifest lists: each a `command`, and if need be `env`, `limits` and `closure` (the paths of the Nix store that a jail may read). |

## paidia exercises

```sh
paidia exercises <package-dir> <dir> [options]
```

Checks a site's cells and exercises on a built package.

Each cell (a file with one of the package's extensions) and each exercise (a directory with `template`, `solution` and `tests` files) under `<dir>`, in each browser variant of the package's workers, or through a remote with --engines or --remote ([building.md](building.md)). It names each failure and exits 1.

| Option | Does |
|---|---|
| `--output <id>` | The output that answers an exercise's tests (default: those that declare `tests`, else `check`). |
| `--mode tests\|gaps` | `tests` (default): the template fails the tests and the solution passes them; `gaps`: both run clean, with no tests file. |
| `--remote <url>` | Run every worker through the remote at &lt;url> (`ws://…`, [remote.md](remote.md)) instead of in this process. |
| `--ticket-secret-file <file>` | With --remote: the remote's ticket secret, in hex, from which a ticket is signed for each connection. |
| `--engines <dir>` | Start a remote on loopback over the engines directory &lt;dir> (`paidia engines`) and run every worker through it. Needs `paidia-remote`, the program of @paidia/remote. |

## paidia frames

```sh
paidia frames <out-dir> [options]
```

Copies the frame documents, for a page that serves them itself.

Copies the frame documents (`<policy>/<hash>.html`) of the framework's npm package into `<out-dir>`: serve it as `text/html`, call `configure({ frames: "<its URL>" })`, and give the page's policy `frame-src 'self'`. A switch's flag also writes the frames made for its value.

| Option | Does |
|---|---|
| `--from <dir>` | The framework's `cdn/` directory (default: this npm package's). |
| `--network <origin>…` | The pages' `sandbox.network`, as `configure({ sandbox })` takes it. |

## paidia headers

```sh
paidia headers <dir> --base <base> --host <host> [options]
paidia headers <dir> --base <base> --host <vercel|firebase> --into <file> [options]
paidia headers <dir> --base <base> --json [options]
paidia headers --cdn <url>… [--importmap <url>] [--trusted-types] [options]
paidia headers --importmap <url> [--trusted-types] [options]
paidia headers --trusted-types [options]
```

Prints the headers a playgrounds directory needs, or joins them into the site's own file, or prints what a page adds to its policy.

With a directory: the header file for the directory served under `<base>`, from its `headers.json`, on the standard output. The file begins with a comment: the policy that a page with a playground needs, which the site's own headers send ([hosts.md](hosts.md)). JSON has no comments, so for `vercel` and `firebase` standard error says it. Every other form is about a page's own policy, and takes no directory.

With --into: Vercel and Firebase Hosting read one JSON file of the whole site, and the command joins the directory's rules into it: they take the place of those that an earlier run wrote, after the site's own, and every other setting stays. A second run changes nothing. A file with comments, which only Firebase takes, would lose them: the command says so and writes nothing.

With --cdn: what a page that loads the elements and languages from a CDN adds to its policy: `script-src` and `connect-src` for the CDN's prefixes, `img-src` for the images a program draws, and what the flags below add. Never `'unsafe-eval'`.

With --importmap: the import map of a page that loads the elements from a CDN, `<url>` the core package's URL there: the `<script type="importmap">` line, then its hash in `script-src`, alone or with the rest of a CDN page's additions.

With --trusted-types: the two directives of a page that enforces Trusted Types, `require-trusted-types-for 'script'` and `trusted-types paidia paidia-loader`. A page's own scripts that use a sink add their policies by hand; an inline frame cannot run under them (serve the frames).

| Option | Does |
|---|---|
| `--base <base>` | With a directory: the URL path the site serves it under. |
| `--host cloudflare\|netlify\|vercel\|firebase\|nginx\|caddy\|apache` | With a directory: the host whose file it is. |
| `--into <file>` | With `--host vercel` or `firebase`: the site's own `vercel.json` or `firebase.json`, which the rules are joined into; a new one if there is none. |
| `--json` | With a directory: the path, name and value of each header as JSON, for a server framework's own settings. |
| `--frame-ancestors <sources>` | Who may embed a frame, as `frame-ancestors` sources (default `'self'`). A directory with the framed embed's page (`embed/`) adds the page's ancestors to every frame document: `*`, which overrides this list, unless --embed-ancestors is given. |
| `--x-frame-options keep\|detach` | `keep` (default) leaves the site's own `X-Frame-Options` on the frames and the embed page; `detach` removes it there, so `frame-ancestors` decides. |
| `--embed-ancestors <sources>` | Who may frame the framed embed's page, `embed/` (`site --embed-page`), as `frame-ancestors` sources (default `*`); every frame document of the directory allows them too. |
| `--threads off` | `off`: no frame document is isolated, also where the directory was built with them: a variant that needs threads does not run, and its package's next one does. |
| `--cdn <url>…` | A CDN prefix the page loads the elements and languages from. |
| `--connect <source>…` | With --cdn: another source for `connect-src`. |
| `--served-frames` | With --cdn: the frames are copied to the site (`frame-src 'self'`). |
| `--styles` | With --cdn: the page links a theme preset (`style-src`). |
| `--network <origin>…` | With --cdn: an origin of the page's `sandbox.network`, in `connect-src` for an inline frame, which inherits the page's policy. |
| `--trusted-types` | The directives of a page that enforces Trusted Types. |
| `--importmap <url>` | The page's import map for the core package at &lt;url> on a CDN, and its hash. |
| `--from <dir>` | With --importmap: the `cdn/` directory whose table of mapped chunks names the map's key (default: this npm package's). |

## paidia pack

```sh
paidia pack <out-dir> <package>… [options]
paidia pack --page <page.html> <out.html> <package>… [options]
paidia pack --module <out-dir> <package>… [options]
```

Writes the elements and chosen languages as one script, for a page that is opened as a file.

For pages whose playgrounds run where no server is: opened from a disk or a zip file, in a learning platform, or with no network ([offline.md](offline.md)).

The first form writes a folder, `<out-dir>`: `pack.js`, which holds everything that runs, the style sheets in `element/`, and the licence texts. Its pages load `pack.js` first, with `<script src="…/pack.js"></script>`, and import `@paidia/core/element` as they would from npm. The folder is new or empty, or it holds an earlier pack, which is replaced.

The second form reads a page that is written for such a folder and writes it as one file, with the script, the sheets that it links and the licence texts in it. The page is in UTF-8. What else its elements, its CSS and its modules load is named, and stays as it is.

The third form is for a page whose own bundler has the elements from npm, with CodeMirror extensions or a framework, say: `pack.js` is then a module that holds the languages alone, and its default export goes to `configure()`. Each language is a module of its own beside it, which the page loads when a reader first needs it, if the bundler keeps them apart.

A `<package>` is what `paidia site` takes: a built package, a language's npm package or a playgrounds directory. One that runs only with threads or on a server is refused. The sandbox is the default. `paidia verify` checks what the first two forms write: the folder, the file, or a site that holds them.

| Option | Does |
|---|---|
| `--page <page.html>` | The page to write as one file, with the pack in it. |
| `--module` | Write the languages alone, as a module for the page's own bundler. |
| `--messages <dir>` | A directory of the site's own texts, `<tag>.json` for each language, a few words or a whole catalogue: they lie over the shipped catalogues, which the directory holds anyway. |
| `--titles <dir>` | A directory of the site's own titles for what the packages declare, `<package>/<tag>.json` in the shape of a package's `l10n` files: they lie over the package's translations and its manifest. |
| `--from <dir>` | The framework's `cdn/` directory (default: this npm package's). |

## paidia package

```sh
paidia package <source-dir> <out-dir> [options]
```

Builds a language package from its source, for a site or for npm.

&lt;source-dir> holds `source.json` and the files it names: the workers your own build made, the grammar and the examples ([guide.md](guide.md)). &lt;out-dir> gets a copy of them and `manifest.json`, with every file's hash and size; large files are split and others compressed. `lib.mkLanguage` does the same in a flake.

&lt;out-dir> is new or empty, or it holds a package, and then everything in it is replaced once the new package is whole. Any other directory is refused. A `.git` in it stays, and one in &lt;source-dir> is not copied.

With --npm, &lt;out-dir> is an npm package instead, ready for `npm publish`: `package.json`, a README and `cdn/`, which a site takes with `paidia site` and a CDN serves. It is replaced only if it holds nothing but these three. &lt;source-dir> may then also be a package that is built already, with no link that leads out of it, other than straight to a path of the Nix store.

| Option | Does |
|---|---|
| `--npm <name>[@<version>]` | Write an npm package of this name (`@me/tally`), of the manifest's version unless one is given. |
| `--part-bytes <size>` | Store a file larger than &lt;size> as parts of at most that size, which the page joins (default 16MiB; bytes, or a number with KiB, MiB or GiB). |
| `--no-compile-grammar` | Ship the grammar alone, without the form of it that is compiled for a faster page. |
| `--native <file>` | A JSON file of the entries of the workers that declare `remote`, as `paidia engines` takes it: the manifest gets their hashes. |
| `--frames <dir>` | With --npm: the frame documents, as `paidia site` takes them (default: this npm package's). |

## paidia pages

```sh
paidia pages <site-dir> <playgrounds-dir> [options]
```

Finishes the playgrounds of a built site's pages: makes them of the fences a generator left, answers their notes, computes their outputs, and runs each one, so that a broken one fails the build.

It runs the code of your pages on this machine, with your rights and not in a reader's sandbox. Build only pages whose authors you would let run a program here; `--no-execute` runs no playground's code.

Run it once, on the pages a site generator has just written. Its steps, in this order, over every `.html` file:

- `fences`: a code block whose fence said `playground` becomes one, and the part fences before it (`setup`, `tests`, `hint`, `solution` and the others) go into it, if the generator kept the fence's words: mdBook does, Hugo with a render hook ([generators.md](generators.md), "With a fence's words"). A site whose generator has a Markdown plugin has no such blocks.
- `notes`: the notes in the code of each `<paidia-playground notes>` are answered by its package ([fences.md](fences.md), "Notes"). An error the notes do not expect and a note with no answer fail the command.
- `outputs`: each `<paidia-playground precompute>` gets its outputs. An output that fails or takes too long is said on standard error and left out. The playgrounds of one `session` on a page run in one environment, in the page's order; at the first that fails the later ones are left out ([playgrounds.md](playgrounds.md)). A playground that has outputs keeps them.
- `runs`: every playground is run, as a press of Run would, and one that ends with an error fails the command, with its line. `fails`, `untested` and an `expected` fence say otherwise ([fences.md](fences.md), "Words for the build").
- `states`: a playground whose fence says `states`, or every one whose package checks in steps with `--states`, has its proof checked a step at a time, and what its outputs that follow the cursor show after each step goes into a file `paidia-states/<hash>.json` at the site's root. The page fetches it at the reader's first press of Step, and starts no engine while the code is as it was built ([playgrounds.md](playgrounds.md), "Proof states"). A proof that does not check fails the command, with the step; `fails` keeps the states before it.

Each package's workers start once for all of it. The command fails after it read every page, with a line for each problem that names the page and the playground, and then it has changed no file. A playground whose package is missing, or whose workers do not start here, is left as it is; standard error says how many, and why.

| Option | Does |
|---|---|
| `--only fences\|notes\|outputs\|runs\|states…` | Do only this step, or each one it is given with. |
| `--no-execute` | Run no code of a page: no package starts, and of the steps `fences` alone is done. For pages whose authors you would not let run a program on this machine ([building.md](building.md), "The build runs your pages' code"). |
| `--states` | Write the proof states of every playground whose package checks in steps, not only of those whose fence says `states` ([playgrounds.md](playgrounds.md), "Proof states"). A site with many proofs of its own has them all. |
| `--base <url>` | Where the site serves the playgrounds directory, for the playgrounds that `fences` makes (default `/paidia/`). |
| `--allow toolbar\|keymap\|live\|start\|disable\|session\|notes…` | An option that the fences `fences` reads may give besides the default ones ([fences.md](fences.md), "`allow` and `defaults`"). |
| `--tab-groups <label>` | Join neighbouring playgrounds whose fences have the word `tab` into one group with a tab for each. &lt;label> says what the reader chooses, such as `Language`, and a choice holds in every group of the site that has the tab ([fences.md](fences.md), "Tabs"). |
| `--mistakes warn\|error\|off` | What to do where a fence that `fences` reads says something that nothing takes: say it (default), fail the command, or nothing ([fences.md](fences.md), "Mistakes"). |
| `--other-words <word>…` | A word that another tool of the site reads from a fence, which is no mistake. |
| `--remote <url>` | Run the packages that the remote at &lt;url> holds (`ws://…`, [remote.md](remote.md)) through it, such as those with no browser variant, and the others in this process. |
| `--ticket-secret-file <file>` | With --remote: the remote's ticket secret, in hex, from which a ticket is signed for each connection. |
| `--engines <dir>` | Start a remote on loopback over the engines directory &lt;dir> (`paidia engines`), and run the packages it holds through it, the others in this process. Needs `paidia-remote`, the program of @paidia/remote. |
| `--jobs <n>` | How many packages work at the same time (default: one less than the processor's cores, 1 to 4). The playgrounds of one package run one after the other. |
| `--timeout-ms <ms>` | How long a package's workers may take to start, and for each answer or step of a run, in milliseconds (default 60000). |
| `--diagnostics-ms <ms>` | How long to wait for a package's diagnostics once its notes are answered, in milliseconds (default 3000). A package that publishes none by then has no error. One that says it is still checking the code is waited for until it is done, at most --timeout-ms in all; if it is not done by then, the command fails. |

## paidia serve

```sh
paidia serve <dir> [options]
```

Serves a playgrounds directory with its headers.

The directory is one that `paidia site` or Nix built. If it was built with compressed files (`paidia site --precompress`), a client gets those that it takes. It is served to this machine alone, unless --listen names another address. To try engines beside a site, `paidia-remote --site <dir>` of @paidia/remote serves both ([remote.md](remote.md)).

| Option | Does |
|---|---|
| `--base <base>` | The URL path the directory is served under (default `/`). |
| `--port <n>` | The port on this machine (default 8080; 0 is any free one). |
| `--listen <host:port>` | The address to listen on, in place of `127.0.0.1` and --port: `0.0.0.0:8080` is every network the machine is on. |
| `--html-handling none\|cloudflare` | `cloudflare` serves `<name>.html` at `<name>` as Cloudflare does (default `none`). |

## paidia site

```sh
paidia site <out> <package>… [options]
```

Builds a playgrounds directory from built and npm language packages.

A playgrounds directory from built package directories and from npm language packages (a package's `cdn/` directory), with the framework's frame documents and elements. A switch's flag is the pages' `sandbox` setting ([sandbox.md](sandbox.md)): the build makes frames for it, records it in `index.json` and writes `element/sandbox.js`, which a page loads in place of `define.js` to configure the same values.

&lt;out> is new or empty, or it holds an earlier build, and then all of that is replaced once the new one is whole. A directory with a file that no build wrote, or that was changed since, is refused. A `.git` stays, and so does a header file that `paidia headers` wrote there (`_headers`, `.htaccess`, `headers/nginx.conf`, `headers/Caddyfile`), unless this build writes it.

A package with a link that leads out of its directory, other than straight to a path of the Nix store, is refused.

| Option | Does |
|---|---|
| `--base <base>` | Where the site serves the directory: also writes `headers/` for that base. |
| `--compact` | Store the languages' files compressed, which takes less than half the space: for a host that limits the size of a site, such as GitHub Pages (1 GB), or that compresses nothing. The page unpacks them. Give `paidia engines` the same option. |
| `--precompress` | Write `<file>.br` and `<file>.gz` beside each file a host would compress, and headers that serve them from nginx and Caddy. |
| `--messages <dir>` | A directory of the site's own texts, `<tag>.json` for each language, a few words or a whole catalogue: they lie over the shipped catalogues, which the directory holds anyway. |
| `--titles <dir>` | A directory of the site's own titles for what the packages declare, `<package>/<tag>.json` in the shape of a package's `l10n` files: they lie over the package's translations and its manifest. |
| `--connect <origin>…` | A server of the site's that its pages connect to, such as a remote (`wss://run.example.org`): `headers.json` lists it for the pages' `connect-src`, and `paidia verify` holds each page to it. |
| `--embed-page` | Also write the framed embed's page, `embed/`, for an `<iframe>` or `embedFrame()`; only at the default sandbox. |
| `--frames <dir>` | The frame documents: the frame build's output, or the framework's `cdn/` (default: this npm package's). |
| `--element <dir>` | The directory that holds the elements' `element/` and `chunks/`, with their licence texts beside them (default: this npm package's `cdn/`). |
| `--network <origin>…` | The pages' `sandbox.network`, as `configure({ sandbox })` takes it. |
| `--renderers package\|<id>…` | The pages' `sandbox.renderers`, as `configure({ sandbox })` takes it. |
| `--autorun off` | The pages' `sandbox.autorun`, as `configure({ sandbox })` takes it. |
| `--markup text` | The pages' `sandbox.markup`, as `configure({ sandbox })` takes it. |
| `--threads off` | The pages' `sandbox.threads`, as `configure({ sandbox })` takes it. |
| `--canvas on` | The pages' `sandbox.canvas`, as `configure({ sandbox })` takes it. |
| `--settings <file.json>` | A JSON object of this command's options: `embedPage` for --embed-page, a list where an option is repeated, and for `site` the switches under `sandbox`, as `configure({ sandbox })` takes them. A relative path in it is from the file's own directory. An option given beside it wins. `lib.mkPlaygrounds` and `lib.checkSite` take the same names. |
| `--modules` | Also print, for each package, the modules of the elements a playground loads and their sizes. |
| `--json` | With --modules: print them as one JSON array, and everything else on standard error. |

## paidia test-server

```sh
paidia test-server <dir> [options]
```

Serves a built directory to browser tests, with strict headers.

For a Playwright `webServer` ([guide.md](guide.md)); from a test, `startTestServer()` of `@paidia/core/testing` is the same. &lt;dir> is a playgrounds directory, or a built site that holds one: the server finds it by its `index.json` and `headers.json`, and does not start without.

| Option | Does |
|---|---|
| `--port <n>` | The port (default 4310). |
| `--mode full\|none\|site` | The headers beside the frames' own: `full` (default) is a strict policy for every page, `site` leaves the policy to the pages' own meta elements, `none` sends no header at all. |
| `--base <base>` | Where in &lt;dir> the playgrounds directory is, such as `/paidia/`: needed only where there are several. |

## paidia theme

```sh
paidia theme [<preset>] [options]
```

Prints the CSS of a theme: a preset with tokens of your own.

A preset (default `native`; --list names them) with tokens set from --set or --values. It sets `--pgt-*` in the layer `paidia.themes`, for the whole page, or with --name behind `[data-pg-theme="<name>"]`. A value that is not a colour, a length, a number or a font-family list is refused ([styling.md](styling.md)).

| Option | Does |
|---|---|
| `--list` | Name the presets. |
| `--set <token>=<value>…` | A token's value (no `--pg-` prefix needed). |
| `--values <file.json>` | A JSON object of token names to values (`{"blue": "#0a7"}`). |
| `--name <name>` | Scope the theme to that name: lower-case letters, digits and hyphens. |
| `--out <file>` | Write the CSS there, not to the standard output. |

## paidia verify

```sh
paidia verify <directory> [options]
paidia verify <site-dir> --base <base> [options]
paidia verify <page.html> [options]
```

Checks a playgrounds directory, a pack, or a built site that holds one, as its host serves it.

Without --base, &lt;directory> is a playgrounds directory as `paidia site` or Nix built it, and it is checked alone. Every file the build wrote has to be there and unchanged, by the hashes in `files.json`, and the packages, the frame documents and the translations have to be sound. A header file that `paidia headers` wrote there is not looked at, and a file that no build wrote is a warning.

With --base it reads a whole site as well: it takes the site's header file and applies it as the host does ([hosts.md](hosts.md)). It fails on:

- a frame with no policy or two, or a frame document that is not the framework's;
- a file cached otherwise than the build says;
- a page policy that does not allow the sources `headers.json` lists for pages;
- a page policy that limits no frame: no `frame-src`, `child-src` or `default-src`, or one that allows any host;
- a rule the host would refuse;
- on Vercel and Firebase Hosting, a settings file that does not hold the directory's rules as the build gives them now, with the command that joins them.

Three things are warnings. One is a page with no policy at all, except with `--host none`. Another is a site none of whose pages shows a playground in its HTML, since no page's policy was checked then: `--page` names those to check. With `--host none` the third is a site over 1 GB, which GitHub Pages does not publish: `paidia site --compact` makes it smaller.

With --online it asks the live site instead of reading the header file, and also fails on a document that is not the directory's.

What `paidia pack` wrote is checked for a page that is opened as a file: the folder, a site that has the folder at `--base`, or one HTML file. The files of the folder have to be unchanged. A page has to load the pack before every module script and import map, with no policy that limits its scripts, and to load no module from a file and no script or sheet from another host. An import map of the page's own is a warning, since browsers before Chrome 133, Safari 18.4 and Firefox 162 take one map alone, which is the pack's.

| Option | Does |
|---|---|
| `--base <base>` | The URL path the site serves the directory under. Every option but --json goes with it. |
| `--host cloudflare\|netlify\|vercel\|firebase\|nginx\|caddy\|apache\|none` | The host (default `cloudflare`); `none` sends no headers, so each page carries its policy in a meta element. |
| `--host-file <file>` | With `--host vercel` or `firebase`: the site's own file that holds its header rules (default `vercel.json` or `firebase.json` in the working directory). It must hold those of the directory as `paidia headers --into` joins them. |
| `--online <origin>` | Ask the live site at &lt;origin> (`https://example.org`) for `index.json`, each frame document, the framed embed's page, each page with a playground and four files for how they are cached: the same checks read the headers it answers, and `index.json` and the framework's documents must be the directory's, byte for byte. Only `GET` requests with no cookie, to that origin alone, for 10 minutes at most. |
| `--remote <url>` | Ask the site's remote at &lt;url> (`wss://…`, as the page's `configure` has it) what it serves (`GET <url>info`). It fails for each package that only a remote runs and whose build in this directory the remote lacks, warns of one that has a browser variant too, and fails for a page whose policy does not let it reach the remote ([remote.md](remote.md)). |
| `--origin <origin>` | With --remote and without --online: the site's origin, whose `'self'` in a page's policy reaches a remote there. |
| `--page <path>…` | Judge this page as one with a playground, by its file's path in &lt;site-dir> (`play/index.html`): a page on which only a script makes the playgrounds, which its HTML does not say. A page that is not there is an error. |
| `--frame-ancestors <sources>` | Who may embed a frame, as `frame-ancestors` sources (default `'self'`). A directory with the framed embed's page (`embed/`) adds the page's ancestors to every frame document: `*`, which overrides this list, unless --embed-ancestors is given. |
| `--x-frame-options keep\|detach` | `keep` (default) leaves the site's own `X-Frame-Options` on the frames and the embed page; `detach` removes it there, so `frame-ancestors` decides. |
| `--embed-ancestors <sources>` | Who may frame the framed embed's page, `embed/` (`site --embed-page`), as `frame-ancestors` sources (default `*`); every frame document of the directory allows them too. |
| `--threads off` | `off`: no frame document is isolated, also where the directory was built with them: a variant that needs threads does not run, and its package's next one does. |
| `--settings <file.json>` | A JSON object of this command's options: `embedPage` for --embed-page, a list where an option is repeated, and for `site` the switches under `sandbox`, as `configure({ sandbox })` takes them. A relative path in it is from the file's own directory. An option given beside it wins. `lib.mkPlaygrounds` and `lib.checkSite` take the same names. |
| `--json` | Print the findings as one JSON array of `{ check, ok, warning?, message? }`, and nothing else on standard output. |

## paidia worker exec

```sh
paidia worker exec <package-dir> <worker> [options]
```

Runs the reader's code as native programs, on a remote.

A worker that runs the document natively, on a remote: each step is a command run in a new directory of the run's own, with the document saved as the file `--file` names and the files beside it under their own names; its output becomes items. An output whose id is a step's name runs the steps up to that one, any other output runs them all. The worker ends when its standard input does.

| Option | Does |
|---|---|
| `--file <name>` | The name the document is saved as: letters, digits, dots and dashes, no path. |
| `--step <name>=<json argv>…` | A step, in order: its name and its command as a JSON array of strings (`build=["cc","{file}"]`); `{file}` stands for the saved document. |
| `--diagnostics <step>[=utf-8\|utf-16]…` | Show that step's `file:line:column: severity: message` lines as diagnostics on the document. Its columns count bytes (`utf-8`, the default) or UTF-16 units. |
| `--shows <step>=<json names>…` | Show the pictures that a step leaves in its directory, after its output: `run=["*.svg"]`, where `*` is any characters. SVG, PNG, JPEG and WebP; the output names their kinds in `kinds`. |
| `--check <step>` | Run the steps up to this one when the reader pauses, and show their diagnostics: for a worker that serves `lsp`. The step must not run the reader's program. |
| `--max-output <bytes>` | What a run may print in all before it is stopped (default 262144). |

## paidia worker lsp

```sh
paidia worker lsp <package-dir> <worker> [options] -- <server command…>
```

Runs a native language server behind the wire, on a remote.

A native language server behind the wire: the host's documents become files in the working directory and their URIs are rewritten both ways. A request that names a place outside that directory gets an error, and the server goes on.

| Option | Does |
|---|---|
| `--root <dir>` | The working directory (default `$PAIDIA_WORK`, else the current one). |

## paidia worker world

```sh
paidia worker world <package-dir> <worker>
```

Runs a package's browser worker under Node, on stdin and stdout.

The worker's browser variant under Node, JSON-RPC with LSP framing on stdin and stdout: what a remote starts for a hosted worker.
