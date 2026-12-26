---
paths:
  - "**/*.md"
  - "llms.txt"
  - "package.json"
---

# Writing for people, and for LLMs

The author's standing instruction (2026-11-30). It covers every text a person reads: README,
`docs/`, code comments, module headers, commit messages, error messages, UI strings.

## For people

- **Concise and plain.** Short sentences. Common words. One idea per sentence.
- **Self-contained.** A reader with no context understands it. Define a term on first use, or
  link to where it is defined.
- **No narration.** State what a thing is and does, not the story of how it came to be.
  Not "so that…", "which is why…", "we then…", "as it turns out…". Reasons go in one short
  clause or a "Why:" line, not in prose.
- **Ordered for the reader.** What it is, then how to use it, then details, then reasons
  and history. Most important first. Group related points; use headings, lists and tables.
- **Concrete.** Commands to copy, paths to open, examples to run.
- **No filler.** No introductions that repeat the heading, no summaries that repeat the text.
- **Current.** A change that makes a text wrong fixes it in the same commit. Wrong guidance
  reads exactly like right guidance. The author's standing instruction (2026-11-30, made
  explicit 2026-12-04): the docs for people and for agents are always up to date.
- **Public.** This repository is public. A file or commit message may name the author's other
  projects only if they are public repositories meant for anyone to use (a public library
  this one builds on); never their sites, private projects, people, a local path (`~/…`), or
  a particular conversation. Describe a consumer by its kind ("a static site that adds
  `X-Frame-Options: DENY`"), not its name. Consumer-specific notes go in `private/`
  (git-ignored).

Code comments say what the code does and why, where the code alone does not. They do not
describe the change that introduced them.

## Texts that repeat a list

A change to one of these updates every place that lists it. `rg` finds the rest.

| What changed | Where it is listed |
|---|---|
| A template added or renamed | `docs/guide.md` (the table of templates), `llms.txt`, AGENTS.md's layout, the `new-language` skill |
| The element's or the Solid API | `docs/sites.md` and its topic pages (`playgrounds.md`, `model.md`, `frameworks.md`), its decision (`docs/decisions/`) |
| A decision, added or amended | its own file (AGENTS.md rule 4, D144), each document that states what it changed, the printed `docs/plan.md` |
| The protocol | `docs/protocol.md`, `docs/guide.md`, `packages/protocol`, `schemas/`, the templates, the `new-language` skill |
| An npm package or its exports | the table of packages in `packages/build/npm-common.ts`, the README each package's builder writes, `docs/frameworks.md` ("The npm packages"), README's install table, `docs/decisions/D148.md` |
| What `paidia-dev/languages` depends on (D72's list) | its `flake.lock` (moved after the push), `docs/decisions/D72.md`, `docs/migrating.md` |
| A flake input, or where one is declared | `flake.nix` or `nix/inputs/flake.nix` (the header comments), `CONTRIBUTING.md` ("The dev shell"), AGENTS.md (layout), `.claude/rules/nix.md` |
| A part's licence, or a part added | README ("Licence"), AGENTS.md rule 7 and layout, `REUSE.toml`, `LICENSES/`, `docs/decisions/D73.md`, `packages/build/npm.ts`, the `license` of `package.json` and each `source.json` |
| A framework wrapper added, or the element's API (`packages/element/api.ts`) | the printed files (below), the per-framework install tables of README, `docs/sites.md` and `docs/frameworks.md`, `docs/migrating.md` |
| A theme preset added, or a token | `packages/themes`, `docs/styling.md` (tokens, presets), every preset (a test checks it), the builder |
| A message key, or a message catalogue | the `Messages` type and the note above the key (`@max N` is its limit), every catalogue (a check compares keys), the printed files (below) |
| A protocol addition | the table of additions in `docs/protocol.md` and in `docs/decisions/D78.md`, plus the row for "The protocol" above |
| A change anyone using the package sees | `changes/<slug>.md` (`changes/README.md`), and `docs/migrating.md` for a rename or removal |
| Commands, layout, tools | AGENTS.md's tables, `CONTRIBUTING.md` ("The dev shell"), `modules/dev/devshell.nix`'s menu |
| A layer, a wall between layers, or a table a feature adds rows to | `docs/architecture.md`, `biome.json` (the rule itself), `.claude/rules/typescript.md` |
| A page of `docs/` added, moved or removed | the table of readers and the reference list in README, the table of pages at the top of `docs/sites.md` for a site author's page, `llms.txt`, the links to it (`checks.doc-paths` finds a broken one) |
| A reader's key, the focus, a name, contrast, motion or reflow, or the title of a test that `docs/accessibility.md` names | the criterion's row and the list of tests in `docs/accessibility.md` |
| The kernel's browser entry (`packages/kernel/index.ts`) | its list in `packages/kernel/index.test.ts`, `docs/decisions/D111.md`, `.claude/rules/typescript.md` (the wall) |
| A module of the elements that an `import()` loads, or an entry, added, split or moved | its row in `packages/element/modules.ts` (its `entry` and its `needs`, which decide its files, D135), the printed files (below: `docs/modules.md`, the golden lists of the configurations that fetch it); quote the size change that `sizes.ts` prints (who writes `docs/sizes.md`, and when: D131) |

## Until the first release

A sentence that is true only while nothing is published to npm stands between
`<!-- unpublished -->` and `<!-- /unpublished -->`: a paragraph with each marker on a line of its own,
or a sentence with the first marker right after the word before it, never at the start of a line. It
stands only in README, `docs/`, `packages/` or `templates/`. The
text around it is true without it. The release commit takes them all out (`release-notes.ts --fold`,
`docs/decisions/D102.md`), and a package that is to be published fails `checks.npm` with one left.

## Printed files

A command writes these from the code or from other texts (AGENTS.md, "Commands"). Change the
source and run the command. Never edit or merge one by hand: a conflict in one is resolved by
running the command again. They go in a commit of their own (AGENTS.md rule 1).

- From the decisions' first lines: `docs/plan.md`.
- From `packages/element/api.ts` and `modules.ts`: `docs/elements.md`, `docs/modules.md`, in
  `packages/element` the files `custom-elements.json`, `html-custom-data.json`, `web-types.json` and
  `generated/`, and each wrapper's `generated/` (`packages/adapters`).
- From `packages/protocol`: `schemas/`, and between their markers the tables of methods and the members of a run in
  `docs/protocol.md` (from `methods.ts`, by `packages/adapters/gen/write.ts --write`).
- From `SWITCHES` in `packages/adapters/gen/switches.ts`: the table of what can be turned off in
  `docs/playgrounds.md` (by the same command).
- From the rows of `packages/build/cli.ts`: `docs/cli.md` (by `packages/adapters/gen/write.ts --write`).
- From the rows of `packages/remote/{settings,limits,commands}.ts`: the tables of `docs/remote.md` (by `packages/remote/docs-gen.ts --write`).
- From `packages/data/messages.ts`: `locales/en.json`, `en.notes.json`, `en.po` and the table of
  strings in `docs/styling.md`.
- From the tokens and the presets: `packages/themes/css/`, and between their markers the defaults
  in `packages/view/playground.css` and `marks.css` and the table of tokens in `docs/styling.md`.
- From a build: `tests/golden/configurations/`, `packages/build/npm-golden/`,
  `packages/build/npm-budget.json`, and `docs/sizes.md` (who writes it, and when: D131).
- `docs/logo/`, from its `make.py`.

The sandbox's goldens and escape tables are not among them (`.claude/rules/sandbox.md`).

## For LLMs

`AGENTS.md`, `CLAUDE.md`, `.claude/rules/`, `.claude/skills/`, `llms.txt`:

- **Imperative and specific.** "Run `check` before committing", not "it is good to check".
- **Only what an agent cannot find out itself.** No restating the code or the docs; point to
  them.
- **The cheapest place that works.** Always-needed facts in `AGENTS.md` (keep it under 200
  lines); area conventions in a path-scoped rule; procedures in a skill; anything that must
  hold whatever the agent decides in a hook (`.claude/rules/claude-infra.md`).
- **Checked against the current docs** of the tool (code.claude.com for Claude Code,
  agents.md, llmstxt.org), with the date, when a file is created or its mechanism changes.
- The same rules for people apply: plain, ordered, current.
