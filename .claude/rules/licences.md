---
paths:
  - "**/package.json"
  - "**/package-lock.json"
  - "packages/build/{dependency-licences,npm,npm-common}*.ts"
  - "nix/inputs/flake.nix"
  - "packages/{remote,adapters}/**"
  - "templates/**"
  - "flake.nix"
  - "REUSE.toml"
  - "LICENSES/**"
  - "docs/decisions/D73.md"
---

# Licences

Which licence a new file gets, and what a dependency or a vendored file may be under. A licence that is
not listed here: ask the author first.

## This repository's files (D73)

Each file's SPDX header, or `REUSE.toml`, says its licence; `reuse lint` is a check.

| Where | Licence |
|---|---|
| everywhere else | MIT OR Apache-2.0 |
| `packages/remote` | AGPL-3.0-or-later: its own `LICENSE`, an SPDX header in each file. Keep it out of every other npm package |
| `templates/`, `packages/conformance/fixtures/echo` | 0BSD |

- A new file in `packages/protocol`, `packages/data`, `packages/worker`, the wrappers, the generated files or the
  templates copies the SPDX header of its neighbours. A GPL header outside the remote fails
  `checks.license-headers`.
- A vendored file keeps its licence, noted in `REUSE.toml`.
- `LICENSES/` holds exactly the texts used.
- A contribution from outside is under its directory's licence, with `Signed-off-by` (`CONTRIBUTING.md`); your own
  commits here carry no such line.

## Dependencies, by where they go (the author, 2026-12-16)

| Where it goes | Allowed |
|---|---|
| **What ships:** a published npm package's dependencies and required peers, through others too | MIT, BSD-2-Clause, BSD-3-Clause, Apache-2.0, ISC, Zlib, 0BSD, BSL-1.0, Unicode-3.0, CC0-1.0, Unlicense, BlueOak-1.0.0, Python-2.0, PSF-2.0; fonts also OFL-1.1; data also the W3C Document licence |
| **What only a build or test tool takes,** never shipped | the same, and MPL-2.0, LGPL-3.0; for data also CC-BY-4.0 (`axe-core`, `caniuse-lite`) |
| **The remote** (`packages/remote`) | the same as what ships, and GPL-compatible licences |

`checks.dependency-licences` holds the npm packages' code to the first row. Fonts and data are judged by
hand; an optional peer is the site's choice.
