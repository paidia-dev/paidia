# Change fragments

A change that anyone using the package can see adds one file, `changes/<slug>.md`, in the
commit that makes the change. The release script folds the fragments into `CHANGES.md` and the
release text, grouped by audience, breaking changes first, each linking to
[`docs/migrating.md`](../docs/migrating.md), and removes them.

## Format

```markdown
---
audience: sites
kind: feature
---

One or two plain sentences: what changed for the reader of the notes, and what to do about it.
```

| Field | Values |
|---|---|
| `audience` | `sites` (pages and apps that use the elements), `languages` (authors of language packages), `operators` (who run a remote) |
| `kind` | `breaking`, `feature`, `fix` |

- **Slug:** lowercase words and hyphens, unique, naming the change (`model-snapshot`).
- **Text:** the writing rules of `.claude/rules/writing.md`. State the effect, not the story.
  Name no private project, person or path: this repository is public.
- **Links** are relative to the repository's root (`docs/migrating.md`, not `../docs/migrating.md`):
  the fold puts the text in `CHANGES.md` and the release text. `checks.unit` parses every fragment
  and checks that each relative link names a file from the root.
- **A breaking change** also adds its `sed` line or table row to `docs/migrating.md`.
- **One fragment per change**, not per commit. A change with two audiences adds two files.
- A change with no visible effect (a refactor, a test) adds none.

## Release notes

`node packages/build/release-notes.ts <version>` prints the release notes (grouped by audience,
breaking changes first, each breaking change linking to `docs/migrating.md`), then the size report
from `docs/sizes.md` against D108's targets (`--sizes-since <label>=<an older sizes.md>` adds the
growth); `--fold` also prepends them to `CHANGES.md` and removes the fragments: the release commit
does that. The release workflow (`.github/workflows/release.yml`) makes a draft of the release with
the section of `CHANGES.md` for the tag's version, `release-notes.ts --text <tag> <tarballs>`,
its relative links made absolute at the tag (docs/plan.md D82, D102).
