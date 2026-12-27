# Contributing

For a person or an agent who changes this repository. This page goes from a clone to a first change, then says what a change must pass and
which licence it takes. To report a security hole, see [SECURITY.md](SECURITY.md).

## Start

```bash
git clone https://github.com/paidia-dev/paidia.git
cd paidia
nix develop      # the dev shell; with direnv, `direnv allow` loads it by itself
tests packages/data   # the unit tests of one directory
```

The dev shell needs [Nix](https://nixos.org/download/) with flakes. [Without Nix](#without-nix) most of the work can be done too.

These are the commands of the dev shell; `menu` lists them all:

```bash
tests [file]  # unit tests (Vitest)
lint          # Biome and TypeScript
nix fmt       # format every file
e2e [file]    # browser tests (Playwright), in three browsers
check         # every check, side by side: run it before the work is done
```

## A first change, with its test

Most code is TypeScript that Node.js runs as it is, and a file's tests are beside it. Here is a small change from start to end. The program of a
playground may write a file for the reader to save, and `packages/data/file-name.ts` cleans the file's name. It keeps names that set
up a folder on Windows, such as `desktop.ini`, from being saved as they are. Say you want `autorun.inf` treated so too.

1. **Say in the test what should hold.** Add a row to the table in `packages/data/file-name.test.ts`:

   ```ts
   ["autorun.inf", "_autorun.inf"],
   ```

2. **See it fail:** `tests packages/data/file-name.test.ts` says `expected 'autorun.inf' to be '_autorun.inf'`.
3. **Change the code.** Add `|autorun\.inf` after `thumbs\.db` in the pattern `RESERVED` of `packages/data/file-name.ts`. The same test passes.
4. **Look for the texts that the change makes wrong:** `rg -i "desktop.ini"` finds what speaks of these names. Here nothing becomes wrong.
5. **Say it to the readers of the release notes,** if anyone who uses the package can see the change: one file in
   [changes/](changes/README.md).
6. **Check and commit:** `nix fmt`, `lint`, then `check`. The commit's subject is `data: a file named autorun.inf is saved under another name`, and its last
   line is your [sign-off](#sign-off).

## Where a change goes

| You change | Look at |
|---|---|
| an attribute of an element | [A new attribute](#a-new-attribute) |
| a button, an output's kind, a feature, an option, a text | [the tables](docs/architecture.md#the-tables): each is a row, and the page names the file |
| the words of a document | the page itself, unless a command prints it (`.claude/rules/printed.md` lists those, each with its source) |
| a translation | [Contributing a translation](docs/styling.md#contributing-a-translation) |
| the protocol between page and workers | [docs/protocol.md](docs/protocol.md), and the rows in `packages/protocol/methods.ts` |
| a ready-made language | [the languages' repository](https://github.com/paidia-dev/languages) |
| anything else | [docs/architecture.md](docs/architecture.md): the layers, and what each may import |

The conventions of an area are in `.claude/rules/`: `typescript.md`, `nix.md`, `tests.md`, `protocol.md`, `sandbox.md` and `writing.md`, for
people as for agents. [AGENTS.md](AGENTS.md) has the hard rules, the layout and every command.

### A new attribute

An attribute is a row of a table, not a branch in the code:

1. **The row,** in `packages/data/attributes.ts`: `ATTRIBUTES` for `<paidia-playground>`, and a table of its own for each other element. It says how the
   attribute is read, what a change of it does, and whether page content may set it. Content, such as a stranger's Markdown, gets a new
   attribute only with the maintainers' approval.
2. **The words,** in `packages/element/api.ts`: what the attribute does, under its name. The reference, the types of the wrappers and the hints of
   editors are printed from it: `node packages/adapters/gen/write.ts --write`.
3. **What it does:** an option of the model is a row of `OPTIONS` in `packages/core/options.ts`; what is drawn is in `packages/view/`.
4. **The tests:** a unit test beside the code that reads it, and a browser test in `tests/` where the browser decides the outcome.

`lint` and `tests` name every other place that has to know of it.

## Check a change

`check` is the gate: run it before you send a change. It runs the browser tests as checks of their own, side by side: Chromium in shards, Firefox,
WebKit, the specs on the consuming sites and those on a remote (`modules/dev/e2e.nix`). A change runs again only the checks whose files it
touches.

```bash
e2e tests/element.spec.ts   # one spec
e2e --shard=1/4             # one part of them all
mutate packages/data/csv.ts # StrykerJS: which faults the unit tests of a file miss (slow)
```

A browser test runs in Chromium. It also runs in Firefox and WebKit only where the browser decides the outcome (frames, the sandbox, events,
layout, hydration) and carries `{ tag: "@cross-browser" }` (`.claude/rules/tests.md`).

### Without Nix

Enough for a change to the TypeScript, a style sheet or a document. It needs Node.js 24 or later and Git:

```bash
npm ci --package-lock-only=false        # as package-lock.json says; no package's install script runs
npm test                                # the unit tests; npm test -- <file> for one
npm run typecheck                       # TypeScript, over everything
node_modules/.bin/playwright install chromium
node tests/prepare.ts .cache/e2e        # what the browser tests open; again after each change
npm run e2e -- --project=chromium tests/element.spec.ts
```

- **Adding a package:** `npm install <package>` writes the lock alone, and `.npmrc` keeps its rules: no install scripts, and no version younger than two
  weeks. Keep both.
- **Lint and format** need [Biome](https://biomejs.dev), a program and not a package here: `biome lint` and `biome format`. The dev shell has the one of
  nixpkgs; a recent release says nearly the same.
- **A test that lacks something of the dev shell is skipped, and says what.** Those of the lint rules want `biome`. Those of the remote's server and two of the
  release workflow want the dev shell's Node.js. Some browser tests want a site that Nix builds (`E2E_CONSUMER`, `E2E_FRAMEWORKS`,
  `PLAYGROUND_PACKAGES`).
- **Only `check` runs everything:** those tests, Firefox and WebKit, the npm packages, the licences, the Nix library, the templates and the jail of a
  remote. Say in your change that you did not run it. It is run before a change is taken.

### A site with engines on a remote

Build a package, write its engines directory and serve it beside a built site (a directory with an `index.html`):

```bash
paidia engines <package-dir> engines                    # a built language package
node packages/remote/cli.ts engines --site <site> --jail unsafe-process
```

It prints the site's address with a key: open it. `unsafe-process` holds nothing, so it listens on loopback only.
[docs/remote.md](docs/remote.md#try-it-on-your-machine) says how a page uses it, and what a real server needs. Without `--site` it is the remote alone.

### The flake's inputs

The flake has two locks: `flake.lock` (nixpkgs and flake-parts) and `nix/inputs/flake.lock` (every other input, the partition's). `up` updates both and
commits them. `nix flake update --flake ./nix/inputs` moves the second alone. `checks.partition-pins` fails when the partition's nixpkgs or flake-parts is not
the root's revision.

### What a language package's build depends on

It depends on this repository's protocol layer (`packages/protocol`, `packages/worker`) and the builder, and on nothing else. So a change to the element, the
wrappers or the stylesheet leaves its derivation, and its entry in a binary cache, as it was (D77).

- A language's workers are built in a `node_modules` that holds only `@paidia/protocol` and `@paidia/worker` (`lib.npmWorkerOverrides`).
- `lib.checkLanguageInputs` fails a build that reaches further, and `checks.language-inputs` runs it on two of the three templates.
- The third, `templates/native/`, runs on a remote only, and its derivation also names the worker files the remote starts (D99).

## Commit and send it

- **One theme per commit**, with a subject `area: what holds now` in lower case after the colon (`kernel: a row made by page code is refused`).
- **Files a command prints** go in a commit of their own, `gen: regenerate printed files`. `.claude/rules/printed.md` lists them, each with its command.
- **The texts stay true.** A change fixes every text it makes wrong in the same commit: README, `docs/`, comments, module headers, AGENTS.md.
- **A decision** is a file in `docs/decisions/`; `docs/plan.md` lists them (D144).
- **Sign each commit off** ([below](#sign-off)).
- The repository is kept with Jujutsu; a Git clone works the same for a contribution. Send it as a pull request.

## Licence of a contribution

A contribution is under the licence of the directory it changes. `REUSE.toml` and each file's SPDX header say which; the texts are in `LICENSES/`:

| Directory | Licence |
|---|---|
| `templates/`, `packages/conformance/fixtures/echo` | 0BSD |
| `packages/remote` | AGPL-3.0-or-later |
| everything else (a translation in `locales/` too) | MIT OR Apache-2.0 |

Inbound is outbound: you license your contribution under the same terms as the files it joins, and nothing more is asked of you. There is no
contributor agreement.

Do not copy code from elsewhere into the repository unless it is yours or under a licence that allows it, and say so in `REUSE.toml`.

`packages/protocol` imports nothing from another package of this repository; `packages/data` and `packages/worker` import only `packages/protocol`. The scoped npm
packages stand alone; `lint` fails otherwise.

## Sign off

Sign each commit off with the Developer Certificate of Origin (<https://developercertificate.org>): you wrote the change or have the right to submit it
under the licence above. Add the line

```
Signed-off-by: Your Name <you@example.com>
```

to the commit message (`git commit -s` adds it).
