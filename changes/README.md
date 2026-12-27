# Change fragments

A change that anyone using the package can see adds one file, `changes/<slug>.md`, in the
commit that makes the change. The release script folds the fragments into `CHANGES.md` and the
release text, grouped by audience, breaking changes first, each linking to
[`docs/migrating.md`](../docs/migrating.md), and removes them. `release.md`, where there is one, is no fragment: it opens the notes of
the next release ([below](#the-opening-of-a-release)).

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

## The opening of a release

`release.md` has no front matter. It says to somebody who meets the project that day what it is, how to try it and where to read on. A
candidate leaves the file in place; the release without a suffix takes it out. A later release gets a new one only when there is
something to say that no single note says, such as a new major version's; without the file the notes stand alone.

- README is its source: a change there that makes a sentence of it wrong changes it too.
- What stands between `<!-- candidate -->` and `<!-- /candidate -->`, each on a line of its own, is for the candidates alone.
- A paragraph, or a point of a list, is one line: GitHub shows a line break in the text of a release as one.
- Links are relative to the repository's root, as in a fragment. A heading begins with `####`.

## Release notes

`node packages/build/release-notes.ts <version>` prints the section of a release: `release.md`, if there is one, then the
notes, grouped by audience, breaking changes first. A breaking change links to `docs/migrating.md`, and each link leads to the
file as it was at the version's tag. `--fold` also prepends the section to `CHANGES.md` and removes the fragments: the release
commit does that. The release workflow (`.github/workflows/release.yml`) makes a draft of the release with the section of
`CHANGES.md` for the tag's version, `release-notes.ts --text <tag> <tarballs>`. Where the notes are too many for GitHub, a link to
`CHANGES.md` stands for them, below the opening (docs/plan.md D82, D102).
