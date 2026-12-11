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

## Texts that repeat a list

A change to one of these updates every place that lists it. `rg` finds the rest.

| What changed | Where it is listed |
|---|---|
| A template added or renamed | `docs/guide.md` (the table of templates), AGENTS.md's layout, `docs/plan.md` §4, the `new-language` skill |
| The element's or the Solid API | README ("Using it on a site"), its decision in `docs/plan.md`, AGENTS.md's status |
| The protocol | `docs/protocol.md`, `docs/guide.md`, `packages/protocol`, `schemas/`, the templates, the `new-language` skill |
| The npm package's exports | README ("In an npm build"), `docs/plan.md` D35, the README that `packages/build/npm.ts` writes |
| What `paidia-dev/languages` depends on (D72's list) | its `flake.lock` (moved after the push), `docs/plan.md` D72, `docs/migrating.md` |
| A flake input, or where one is declared | `flake.nix` or `nix/inputs/flake.nix` (the header comments), README ("Development"), AGENTS.md (layout), `.claude/rules/nix.md` |
| A part's licence, or a part added | README ("Licence"), AGENTS.md rule 7 and layout, `REUSE.toml`, `LICENSES/`, `docs/plan.md` D73, `packages/build/npm.ts`, the `license` of `package.json` and each `source.json` |
| A framework wrapper added, or the element's API (`packages/element/api.ts`) | the generated files (wrappers, JSX and framework types, `custom-elements.json`, `html-custom-data.json`, `web-types.json`: regenerate), README's per-framework install table, `docs/elements.md`, `docs/migrating.md` |
| A theme preset added, or a token | `packages/themes`, `docs/styling.md` (tokens, presets), every preset (a test checks it), the builder |
| A message key, or a message catalogue | the `Messages` type and the note above the key (`@max N` is its limit), every catalogue (a check compares keys), `locales/en.json`, `en.notes.json`, `en.po` (`node packages/core/locales-gen.ts --write`), `docs/styling.md` (strings table: `node packages/core/strings-gen.ts --write`), `docs/elements.md` |
| A protocol addition | the table of additions in `docs/protocol.md` and in `docs/plan.md` D78, plus the row for "The protocol" above |
| A change anyone using the package sees | `changes/<slug>.md` (`changes/README.md`), and `docs/migrating.md` for a rename or removal |
| Commands, layout, tools | AGENTS.md's tables, README ("Development"), `modules/dev/devshell.nix`'s menu |
| The kernel's browser entry (`packages/kernel/index.ts`) | its list in `packages/kernel/index.test.ts`, `docs/plan.md` D111, `.claude/rules/typescript.md` (the wall) |
| A chunk or entry of the elements added, split or moved | its row in `packages/element/modules.ts`, `docs/modules.md` (regenerate), the golden lists of the configurations that fetch it (`tests/golden/configurations/`, `UPDATE_GOLDEN=1 configurations --project chromium`); quote the size change that `sizes.ts` prints (`docs/sizes.md` itself is written when the change lands on main, D131) |
- **Public.** This repository is public. A file or commit message may name the author's other
  projects only if they are public repositories meant for anyone to use (a public library
  this one builds on); never their sites, private projects, people, a local path (`~/…`), or
  a particular conversation. Describe a consumer by its kind ("a static site that adds
  `X-Frame-Options: DENY`"), not its name. Consumer-specific notes go in `private/`
  (git-ignored).

Code comments say what the code does and why, where the code alone does not. They do not
describe the change that introduced them.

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
