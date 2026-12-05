# Contributing

Read `README.md` for what this is and `AGENTS.md` for the conventions. Run `check` before
sending a change.

## Licence of a contribution

A contribution is under the licence of the directory it changes (`REUSE.toml` and each
file's SPDX header say which; the texts are in `LICENSES/`):

| Directory | Licence |
|---|---|
| `packages/protocol`, `packages/worker`, `schemas/` | MIT OR Apache-2.0 |
| `locales/` (the message catalogues; a translation is contributed under this licence) | MIT OR Apache-2.0 |
| `README.md`, `CONTRIBUTING.md`, `llms.txt`, `docs/*.md` (the documentation) | MIT OR Apache-2.0 |
| `packages/element/custom-elements.json`, `html-custom-data.json`, `web-types.json` (editor data printed from the element description) | MIT OR Apache-2.0 |
| `templates/`, `packages/conformance/fixtures/echo` | 0BSD |
| `packages/remote` | AGPL-3.0-or-later |
| everything else | GPL-3.0-or-later |

Inbound is outbound: you license your contribution under the same terms as the files it
joins, and nothing more is asked of you. There is no contributor agreement.

A file of the MIT OR Apache-2.0 set imports nothing from another package of this
repository (`packages/worker` may import `packages/protocol`); `lint` fails otherwise. Do not
copy code from elsewhere into these directories unless it is yours or under a licence that
allows it, and say so in `REUSE.toml`.

## Sign off

Sign each commit off with the Developer Certificate of Origin (<https://developercertificate.org>):
you wrote the change or have the right to submit it under the licence above. Add the line

```
Signed-off-by: Your Name <you@example.com>
```

to the commit message (`git commit -s` adds it).
