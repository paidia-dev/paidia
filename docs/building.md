# Building the playgrounds directory

For a site's author: how to build the directory a page's playgrounds come from (the language
packages, the sandbox frames, the elements and the headers as data), with Nix or with the
`paidia` command, and how to get its headers for a host. Serving it, per host, is in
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
checks it. It contains `index.json`, the files of every package as `blobs/<sha256>.<ext>`, the
sandbox frames (`frame/<policy>/`), the element and `headers.json`: the response headers as
data, which hold no base, so one build serves anywhere. The headers for a host come from the
`paidia` command, for where the directory is served:

```sh
paidia headers result --base /paidia/ --for cloudflare   # or netlify, nginx, caddy
paidia verify site --base /paidia/ --host cloudflare     # a built site, as the host serves it
paidia verify site --base /paidia/ --host none           # a host that sends no headers
paidia serve result --base /paidia/                      # the directory with its headers
```

Set `base` (and `host`) to have the directory carry `headers/` for that place, and set `site`
to a built site to get `checks.playgrounds-site`, which runs `verify` on it
(`lib.checkSite pkgs { site; base; host; }` without flake-parts). With `precompress = true`, each
file a host would compress gets a brotli `<file>.br`, and the nginx (with ngx_brotli) and Caddy
headers serve them. [hosts.md](hosts.md) has each host's recipe. Your pages' CSP needs `frame-src
'self'` and `connect-src 'self'`. Without flake-parts, call
`inputs.paidia.lib.mkPlaygrounds pkgs { packages = [ … ]; }`.

The flake keeps a consumer's lock small: its own inputs are `nixpkgs` and `flake-parts`, so a
site that follows both locks one more node, `paidia`. The inputs of development (the
formatter, the Rust toolchain for the template) belong to a partition with a lock of its own
(`nix/inputs/`), which Nix reads only for this repository's own checks and dev shell.

## With the `paidia` command

The `paidia` command of the npm package `@paidia/core` ([frameworks.md](frameworks.md#the-npm-packages)
says how to run it) builds the same directory from built language packages and
from npm language packages (a directory whose `cdn/` holds an `index.json`), with the framework's frame
documents and elements:

```sh
paidia site dist/paidia --base /paidia/ <package>…
```

`--precompress` writes the brotli files, `--messages <dir>` adds message catalogues for the
elements to fetch, and `--network`, `--renderers`, `--autorun` and `--markup` build for a lowered
sandbox ([sandbox.md](sandbox.md#the-sandbox-setting)). `--modules` prints, for each package, the
modules of the elements a playground loads and their sizes. `paidia precompute <site> <playgrounds>`
fills a built site's `<paidia-playground precompute>` elements with their outputs.
