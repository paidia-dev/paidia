# Contributing

For a person or an agent who changes this repository: how to build and check a change, how to
commit it, and the licence it takes. How the code is built is in
[docs/architecture.md](docs/architecture.md); the hard rules, the layout and every command are in
[AGENTS.md](AGENTS.md).

## The dev shell

Needs Nix with flakes. `direnv allow` (or `nix develop`) enters the dev shell; `menu` lists the
commands.

```bash
tests        # unit tests (Vitest)
lint         # Biome and TypeScript
e2e [file]   # Playwright: Chromium runs every test, Firefox and WebKit the @cross-browser ones
mutate [f…]  # StrykerJS: which faults the unit tests of those files miss (slow)
check        # every check, side by side: the gate before a commit
```

`check` runs the browser tests as checks of their own, side by side: Chromium in shards,
Firefox, WebKit, the specs on the consuming sites and those on a remote (`modules/dev/e2e.nix`);
a change runs again only the checks whose files it touches. `e2e` runs them in one go, and
`e2e --shard=<i>/<n>` one part of them.

A browser test runs in Chromium; it also runs in Firefox and WebKit only where the browser
decides the outcome (frames, the sandbox, events, layout, hydration) and carries
`{ tag: "@cross-browser" }` (`.claude/rules/tests.md`).

The flake has two locks: `flake.lock` (nixpkgs and flake-parts) and `nix/inputs/flake.lock`
(every other input, the partition's). `nix flake update --flake ./nix/inputs` moves the
second; `up` updates both and commits them. `checks.partition-pins` fails when the partition's
nixpkgs or flake-parts is not the root's revision.

A language package depends on this repository's protocol layer (`packages/protocol`,
`packages/worker`) and the builder, and on nothing else: a change to the element, the wrappers
or the stylesheet leaves its derivation, and its entry in a binary cache, as it was. A
language's workers are built in a `node_modules` that holds only `@paidia/protocol` and
`@paidia/worker` (`lib.npmWorkerOverrides`); `lib.checkLanguageInputs` fails a build that
reaches further, and `checks.language-inputs` runs it on two of the three templates (D77). The
third, `templates/native/`, runs on a remote only, and its derivation also names the worker
files the remote starts (D99).

### A site with engines on a remote

Build a package, write its engines directory and serve both from the repository (the engine
server is AGPL-3.0-or-later, the npm package `@paidia/remote`, and not in `@paidia/core`; `unsafe-process` contains
nothing, so it listens on loopback only; `--sandbox bubblewrap` is the jail, for a machine set up
as [docs/remote.md](docs/remote.md) says):

```bash
paidia engines <package-dir> engines                    # a built language package
paidia serve result --engines engines --sandbox unsafe-process --listen 127.0.0.1:8080
```

It serves the directory with its headers, answers the wire and `GET /info` on the same port, and
prints a ticket secret once (`secret <hex>`). Without the directory it is the engine server
alone.

## A change

- **Run `check`** before you send it: it is the gate.
- **One theme per commit**, with a subject `area: what it does` in lower case after the colon
  (`kernel: refuse a row made by page code`). Files a command prints go in a commit of their own
  (`gen: regenerate printed files`; `.claude/rules/writing.md` lists them).
- **The texts stay true.** A change fixes every text it makes wrong in the same commit: README,
  `docs/`, comments, module headers, AGENTS.md. A decision is a file in `docs/decisions/`;
  `docs/plan.md` lists them (D144).
- The repository is kept with Jujutsu; a Git clone works the same for a contribution.

## Licence of a contribution

A contribution is under the licence of the directory it changes (`REUSE.toml` and each
file's SPDX header say which; the texts are in `LICENSES/`):

| Directory | Licence |
|---|---|
| `templates/`, `packages/conformance/fixtures/echo` | 0BSD |
| `packages/remote` | AGPL-3.0-or-later |
| everything else (a translation in `locales/` too) | MIT OR Apache-2.0 |

Inbound is outbound: you license your contribution under the same terms as the files it
joins, and nothing more is asked of you. There is no contributor agreement.

`packages/protocol` imports nothing from another package of this repository; `packages/data` and
`packages/worker` import only `packages/protocol`. The scoped npm packages stand alone; `lint`
fails otherwise. Do not copy code from elsewhere into the repository unless it is yours or under a
licence that allows it, and say so in `REUSE.toml`.

## Sign off

Sign each commit off with the Developer Certificate of Origin (<https://developercertificate.org>):
you wrote the change or have the right to submit it under the licence above. Add the line

```
Signed-off-by: Your Name <you@example.com>
```

to the commit message (`git commit -s` adds it).
