---
name: update-framework
description: Moves everything the Paidia framework is built from to its newest version (flake inputs, Node.js, npm packages and the frameworks behind the wrappers, crates, GitHub Actions) and adapts the code, the tests and the documents to it. Use when asked to update, upgrade or bump dependencies, locks or tools, or to say what is outdated.
argument-hint: "[what: nix, npm, react, actions, … (default: all)]"
---

# Update the framework to the newest versions

What to move: $ARGUMENTS (nothing named: all of it). With something named, do steps 1 and 2 for it, move it wherever a `package.json`,
a flake or a workflow has it, skip the other groups of step 3, and do the rest for what moved.

It is done when each version is the newest that the rules allow, the code reads as that version's documentation advises
today, `check` passes, and the work is committed. Raising a number is the smaller half: adapting to it is step 4.

**These hold throughout:**

- npm, Nix and Cargo write the lock files; never edit one by hand. The age gate in `.npmrc` stands: pass no `--before`, `--force` or
  `--legacy-peer-deps`.
- Never edit the sandbox's goldens, the escape tables or `tests/golden/content-sets/` for an update. If one differs, stop and show the
  author the difference (`.claude/rules/sandbox.md`).
- If a test fails, find out what the new version changed, and mend the code. Do not loosen the test, skip it or raise its time limit.
- Stop and ask before a peer range (D148), the oldest browsers (`packages/build/floor.ts`), `engines` or a public name changes; before a page's
  policy gets another source; before a licence outside `.claude/rules/licences.md` comes in, through others too; before a version younger
  than the age gate, for a security fix too; and before a push, a tag or a publication.

Copy this list into your notes and check it off:

- [ ] 1. The base is green, and the list of what is newer is made.
- [ ] 2. Each version that is held back still has its reason.
- [ ] 3. The versions are moved, group by group.
- [ ] 4. The code is adapted to each, and what the old version needed is gone.
- [ ] 5. `check` passes.
- [ ] 6. The decision and the documents say what holds now. The report is given.

## 1. See what is newer

Work in a workspace with no uncommitted change, on `main`. Run `check` first: what fails now is not the update's doing.
Then ask, all at once; none of these changes anything:

| What | Ask |
|---|---|
| flake inputs | `nix flake update --output-lock-file <temporary file>`, and with `--flake ./nix/inputs`: compare each with the lock here. An input with a version or a commit in its URL does not move by itself |
| npm, at the root | `npm outdated`. It respects the age gate, and exits with 1 when something is newer |
| npm, elsewhere | each directory that `rg --files -g package.json` lists. `npm outdated` leaves out the development dependencies there: compare those with `npm view <name> version` |
| crates | `cargo update --dry-run` in `templates/rust`; the toolchain in its `flake.nix` |
| actions | `https://github.com/<owner>/<name>/releases.atom`, for each `uses:` in `.github/workflows/` (the API allows 60 questions an hour) |
| Node.js | `https://raw.githubusercontent.com/nodejs/Release/main/schedule.json`, against `modules/_lib/nodejs.nix`: the newest line in long-term support |

If you were only asked what is outdated, report the list with step 2 and stop.

## 2. Look at what is held back

The last paragraph "the dependencies moved" of `docs/decisions/D102.md` names each version that is kept back, and why.
Look the reason up again at its source (the peer range in the registry, the project's issue or release notes). If it is gone, move that version
too. These follow another version and never move alone:

| Version | Follows |
|---|---|
| `@types/node`, everywhere | the major of `modules/_lib/nodejs.nix` |
| `@playwright/test` | nixpkgs' Playwright, whose browsers it drives (`checks.playwright-version`) |
| `typescript` | what `@angular/compiler-cli`, `@astrojs/check` and `vue-tsc` take |
| `satteri` | what Astro's `@astrojs/markdown-satteri` takes: the test must run the parser that sites have |
| `wasm-bindgen` in `templates/rust` | nixpkgs' `wasm-bindgen-cli` |
| nixpkgs and flake-parts in `nix/inputs/` | the root's (`checks.partition-pins`) |

## 3. Move, group by group

In this order, because each group can move something in the next. Finish a group, with step 4 and `tests` and `lint`,
before you begin the next: a failure then has one cause. If two packages do not fit together, hold one back and write down why.

1. **The flake inputs:** `up` moves both locks and commits them. nixpkgs also brings Node.js, npm, Biome, Playwright's browsers and
   brotli: `tests packages/build/release-workflow.test.ts` says which store paths to write into the release
   workflow, `checks.playwright-version` and `checks.brotli-decoder` what else to do.
2. **Node.js,** if a newer line is in long-term support: `modules/_lib/nodejs.nix`, the `flake.nix` of each template, and `@types/node`. The
   floor for users stays, and `checks.paidia-oldest-node` runs it: raise that check only with `engines`.
3. **npm, at the root:** `npm install --save-exact <name>@latest …`, with `--save-dev` for a development dependency. Move together what
   is released together: CodeMirror and Lezer; the packages of Shiki; Solid's two; React's with their types; Angular's;
   Vitest with its coverage; Stryker's two. Then `npm update`, for what they depend on. It also lifts `playwright-core`, which then
   is there twice: `npm install playwright-core@<the version of @playwright/test>`, then `npm uninstall playwright-core`. An entry in `overrides`
   names a version, never `$<package>`: Nix installs the wrong package for that.
4. **npm, in the consuming sites** (`tests/consumer`, `tests/consumers/*`): the root's versions, and the newest of what only they have (Astro,
   Angular, `vue-tsc`, `svelte-check`, the Vite plugins). Follow the four steps at the head of `modules/dev/consumer.nix`. Its step 2 takes the
   new versions as arguments; after it, `npm update --install-links=false <names>` with every package of the lock but `@paidia/*`.
5. **The templates:** the versions in `package.json`; delete both `package-lock.json`, then `node packages/build/template-locks.ts <tarballs>`. In
   `templates/rust` the toolchain of `flake.nix`, and `cargo update` (`nix shell --inputs-from . nixpkgs#cargo nixpkgs#rustc`).
6. **The actions:** the commit of the release's tag, with the version in the comment, here and in D102. The age gate of `.npmrc` holds for them too.

## 4. Adapt to each new version

For each package or tool whose minor or major version moved:

1. **Read its release notes from the version here to the new one**, all in between, and the migration guide of a major. Read
   them at the source; what you remember may be older than both. For a patch, only look for a security fix.
2. **Find what we do because of the old version:** `rg -i "<name>"` over the code, `modules/`, `.claude/rules/` and `docs/decisions/`. A workaround, an
   entry in `overrides`, a disabled rule or a comment such as "until …" goes if the new version no longer needs it. Prove it by
   taking it out and running its test.
3. **Replace what is deprecated**, also where it still works: `node .claude/skills/update-framework/deprecated.ts` lists each use that the types
   know of. `keyCode` and `execCommand` stay, since browsers have nothing else for what they do here. Read the builds' warnings too, with
   `nix log .#consumer-site` and `.#frameworks-site`: a green result hides them.
4. **Take up the version's own way** where it does what our code does by hand, and the result is simpler, smaller or safer. The wrappers in
   `packages/adapters/`, `packages/astro/` and the examples in `docs/` show each framework as its documentation teaches it today.
5. **Leave the rest.** No rewrite for its own sake, no new feature because the version has one.

Independent groups can go to subagents, to read the release notes and report what concerns this repository, with the file and the source
of each claim. One agent moves the versions, since they share the locks.

## 5. Prove it

1. Rewrite the printed files and the goldens that the change moves, by their commands in `.claude/rules/printed.md`. Read each diff first:
   say in the commit why a file or a size changed.
2. `npm audit --omit=dev` is at 0 at the root. Of `npm audit`, there and in the sites, name what is left and why.
3. Run `check`. If a fault is the new version's own, hold that version back.

## 6. Write it down

1. `docs/decisions/D102.md`: a new paragraph, "**Amended <date> (the dependencies moved).**", with every version still held back and the reason
   that would have to go (the next run reads only this paragraph), the workarounds that went, and what `npm audit` still says.
2. Every text that names a version that moved: `rg -F "<old version>"`, and `rg -i "<name> [0-9]"` for one that was behind already, without the lock
   files and the dated decisions.
3. `changes/<slug>.md` only for what someone using the packages can see (`changes/README.md`).
4. Commits: `up`'s own, then one for each group with its adaptation (`deps: …`), a larger adaptation in its own, D102 with the last, the printed
   files alone at the end. No push.

Report in this form:

- **Moved:** each group, from which version to which.
- **Adapted:** what changed in the code, and what is gone.
- **Held back:** each with its reason and what would free it.
- **For the author:** the push, and every question from the rules above.

Then the languages: the skill `update-languages` of `paidia-dev/languages` takes the framework from GitHub, so it comes after the push.
