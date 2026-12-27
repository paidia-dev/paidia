---
paths:
  - "**/*.md"
  - "llms.txt"
  - "package.json"
---

# Writing for people, and for models

The author's standing instruction (2026-11-30). It covers every text a person reads: README,
`docs/`, code comments, module headers, commit messages, error messages, UI strings.

## For people

- **Write for somebody who meets this today.** They are bright and in a hurry. Introduce a term where it is
  first needed, in half a sentence, or link to it. Use one word for one thing on every page, and a common word
  instead of one of the project's own.
- **Plain, whole sentences.** One thought each, common words, mostly under 25 words. Keep the words that join
  thoughts: because, so, but, if. Plain is not terse: a sentence that must be read twice is too full or too
  short. No brackets inside brackets, no chain of clauses with colons and semicolons.
- **Order for the reader.** What it is, then the common case with an example to copy, then what it means, then the
  options, then the rare cases, then reasons and history. Headings name the reader's task or thing.
- **One kind of page at a time:** a way to follow, an answer to "how do I …", a reference to look something up in,
  or an explanation. The first screen says who the page is for and what they find in it.
- **Examples run as they stand.** Show an example for each use that a reader would copy.
- **A table's cell holds a phrase,** a paragraph about five lines. Parallel things go in a list or a table.
- **No narration and no filler.** State what holds, not how it came to be. No introduction that repeats the
  heading, no summary that repeats the text, no praise. A reason is one short clause where it helps the reader
  decide; the weighing goes into `docs/decisions/`, and a page for users cites no decision.
- **Current.** A change that makes a text wrong fixes it in the same commit (the author's standing instruction,
  2026-12-04): wrong guidance reads exactly like right guidance. After a feature, and before a release, read the
  pages it touches against the code.
- **Public.** This repository is public. Name the author's other projects only if they are public repositories meant
  for anyone to use. Never name their sites, private projects, people, a local path (`~/…`), or a particular
  conversation. Describe a consumer by its kind ("a static site that adds `X-Frame-Options: DENY`"). Notes on
  one consumer go in `private/` (git-ignored).

A code comment says what the code does and why, where the code alone does not. It does not describe the change
that introduced it.

## Texts that repeat a list

A change to one of these updates every place that lists it. `rg` finds the rest.

| What changed | Where it is listed |
|---|---|
| A template added or renamed | `docs/guide.md` (the table of templates), `llms.txt`, AGENTS.md's layout, the `new-language` skill |
| A rule of `.claude/rules/` added, or its area moved | AGENTS.md ("Rules by area") |
| The element's API (`packages/element/api.ts`) | the printed files (`printed.md`, beside this rule), the topic page of `docs/` that shows it (`sites.md`, `playgrounds.md`, `model.md`, `frameworks.md`), its decision, `docs/migrating.md` for a rename or removal, `changes/release.md` where there is one |
| A decision, added or amended | its own file (AGENTS.md rule 4, D144), each document that states what it changed, the printed `docs/plan.md` |
| The protocol | `docs/protocol.md`, `docs/guide.md`, `packages/protocol`, `schemas/`, the templates, the `new-language` skill |
| An npm package or its exports | the table of packages in `packages/build/npm-common.ts`, the README each package's builder writes, `docs/frameworks.md` ("The npm packages"), README's install table, `docs/decisions/D148.md` |
| What `paidia-dev/languages` depends on (D72's list) | its `flake.lock` (moved after the push), `docs/decisions/D72.md`, `docs/migrating.md` |
| A flake input, or where one is declared | `flake.nix` or `nix/inputs/flake.nix` (the header comments), `CONTRIBUTING.md` ("Start"), AGENTS.md (layout), `.claude/rules/nix.md` |
| A part's licence, or a part added | README ("Licence"), `.claude/rules/licences.md`, AGENTS.md (rule 7), `REUSE.toml`, `LICENSES/`, `docs/decisions/D73.md`, `packages/build/npm.ts`, the `license` of `package.json` and each `source.json`, `changes/release.md` where there is one |
| A framework wrapper added | the printed files, the per-framework install tables of README and `docs/frameworks.md`, `docs/migrating.md`, `changes/release.md` where there is one |
| A theme preset added, or a token | `packages/themes`, `docs/styling.md` (tokens, presets), every preset (a test checks it), the builder |
| A message key, or a message catalogue | the `Messages` type and the note above the key (`@max N` is its limit), every catalogue (a check compares keys), the printed files |
| A protocol addition | the table of additions in `docs/protocol.md` and in `docs/decisions/D78.md`, plus the row for "The protocol" above |
| A change anyone using the package sees | `changes/<slug>.md` (`changes/README.md`), and `docs/migrating.md` for a rename or removal |
| Commands, layout, tools | AGENTS.md's tables, `CONTRIBUTING.md` ("Start"), `modules/dev/devshell.nix`'s menu |
| A layer, a wall between layers, or a table a feature adds rows to | `docs/architecture.md`, `biome.json` (the rule itself), `.claude/rules/typescript.md` (layers, tables) or `kernel.md` (walls) |
| A page of `docs/` added, moved or removed | the table of readers and the reference list in README, the table "All pages" at the end of `docs/sites.md` for a site author's page, `llms.txt`, the links to it (`checks.doc-paths` finds a broken one) |
| A reader's key, the focus, a name, contrast, motion or reflow, or the title of a test that `docs/accessibility.md` names | the criterion's row and the list of tests in `docs/accessibility.md` |
| The kernel's browser entry (`packages/kernel/index.ts`) | its list in `packages/kernel/index.test.ts`, `docs/decisions/D111.md`, `.claude/rules/kernel.md` (the wall) |
| A module of the elements that an `import()` loads, or an entry, added, split or moved | its row in `packages/element/modules.ts` (its `entry` and its `needs`, which decide its files, D135), the printed files (`docs/modules.md`, the golden lists of the configurations that fetch it); quote the size change that `sizes.ts` prints (who writes `docs/sizes.md`, and when: D131) |

## Until the first release

A sentence that is true only while nothing is published to npm stands between
`<!-- unpublished -->` and `<!-- /unpublished -->`: a paragraph with each marker on a line of its own,
or a sentence with the first marker right after the word before it, never at the start of a line. It
stands only in README, `llms.txt`, `docs/`, `packages/` or `templates/`. The
text around it is true without it. The release commit takes them all out (`release-notes.ts --fold`,
`docs/decisions/D102.md`), and a package that is to be published fails `checks.npm` with one left.

## For models

`AGENTS.md`, `CLAUDE.md`, `.claude/rules/`, `.claude/skills/`, `llms.txt`. All of the above holds, and:

- **Only what a model cannot find by itself, or would not look for:** commands with what they cost, rules, traps,
  decisions that the code does not show. Point to a page or a table instead of repeating it.
- **Say what to do, so that it can be checked:** "Run `check` before the work is done", not "test well". Give the
  reason where it lets a model judge a case that the rule does not name. No capitals and no "IMPORTANT": a rule that
  is not followed is too long, in the wrong place, or belongs in a hook.
- **One place for each rule,** and no two that disagree: a model picks one of them.
- **The narrowest place that works** (`.claude/rules/claude-infra.md`): what every session needs in `AGENTS.md`,
  under 200 lines; one area's conventions in a rule with narrow `paths`; a procedure in a skill; what must hold
  whatever a model decides in a hook.
- **Try it.** After a larger change give a fresh agent a real task with these texts alone, and mend where it went
  wrong or had to guess.
- **Checked against the tool's current documentation** (code.claude.com for Claude Code, agents.md, llmstxt.org),
  with the date, when a file is created or its mechanism changes.
