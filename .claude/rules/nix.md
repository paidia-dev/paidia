---
paths:
  - "flake.nix"
  - "modules/**"
  - "nix/inputs/**"
  - ".envrc"
---

# The flake's modules

The dendritic pattern: flake-parts, one module per concern, in two parts.

- **`flake.nix` holds the inputs `nixpkgs` and `flake-parts`, and the lister of `modules/`.**
  Every other input is in `nix/inputs/flake.nix`, with its own `flake.lock`, read by the
  flake-parts partition `full`. A project that uses this flake locks only the first two;
  the partition's are read for this repository's own checks and dev shell. `nix flake update --flake
  ./nix/inputs` moves them; `checks.partition-pins` keeps the partition's nixpkgs and
  flake-parts at the root's revisions.
- **Where a module goes.** A file directly in `modules/` is evaluated by the root and by the
  partition, so it may use nixpkgs and flake-parts only (`lib`, `flakeModules.default`,
  `nixosModules.default`, the frame, the element, the npm package, `node-modules.nix`). A module that names another
  input goes in `modules/templates/` (the templates' packages) or `modules/dev/` (dev shell,
  formatter, checks). `packages`, `checks`, `devShells`, `apps` and `formatter` come from the
  partition; `lib`, `flakeModules` and `templates` from the root. The root module `playgrounds.nix` reads
  engines from the per-system registry `paidia.engines`, never from a flake output.
- **One concern per file.** Every `.nix` file under those directories is a flake-parts
  module, found by the lister in `flake.nix`. A path segment starting with `_` is skipped: a
  helper a module imports by hand.
- **Header comment first.** Every module opens with what it builds and why each non-obvious
  choice. Change the comment with the code.
- **Share values through options,** declared where they belong (`nodejs`, `fileSets`,
  `npmTask`, `playwrightBrowsers`), never by importing another module's file. The version of
  Node.js is named in `modules/_lib/nodejs.nix` alone.
- **Sources are filesets of exactly what a derivation reads** (`lib.fileset.toSource`), so an
  edit elsewhere rebuilds nothing. A new file a check reads goes into its fileset; where the
  files are what a script imports, `modules/_lib/import-closure.nix` lists them.
- **No language here.** A real language's package, engine and checks are in
  `paidia-dev/languages` (D72); a module here builds the templates, or a fixture.
- **Checks** are named after what they check (`unit`, `typecheck`, `lint`, `claude-hooks`).
  Every check runs in `nix flake check`.
- **Every output is proved by a check.** `nix flake check` only evaluates `packages` and
  calls nothing in `lib`. `checks.packages` builds every package, so a package needs no check of
  its own to be built. A new `lib` function, or a new form of one, gets a check that calls it: in the
  module of what uses it, else in `modules/dev/language-functions.nix`.
- **Nix sees only what jj has snapshotted.** A hook snapshots before each `nix` command; if
  a new file is missing from a build, run `jj st`.
- **No import from derivation.** A crate's dependencies are vendored from a lock file in the
  repository, never read from a fetched source at evaluation time. `checks.all-systems-eval`
  evaluates every other system's derivation paths.
- **When Node.js or npm moves** (`up`), `packages/build/release-workflow.test.ts` fails until `NODE_STORE` and
  `NPM_STORE` in `.github/workflows/release.yml` name the dev shell's store paths (of `readlink -f "$(command -v
  node)"`, the same for `npm`).
- **After a change:** build what it touches; `check` once before the work is done (AGENTS.md). `nix flake show` gives a
  quick look at the outputs.
