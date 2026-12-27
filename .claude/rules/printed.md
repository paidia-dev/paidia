---
paths:
  - "docs/decisions/*.md"
  - "docs/{cli,elements,modules,plan,playgrounds,protocol,remote,sizes,styling}.md"
  - "docs/logo/**"
  - "locales/en*"
  - "schemas/**"
  - "packages/adapters/{gen,shared}/**"
  - "packages/adapters/*/generated/**"
  - "packages/build/{cli,worker-commands}.ts"
  - "packages/build/{api-golden,npm-golden}/**"
  - "packages/build/npm-budget.json"
  - "packages/core/{items-css,token-roles,tokens,tokens-all,tokens-marks}.ts"
  - "packages/core/**/*.css"
  - "packages/core/controls/builtin.ts"
  - "packages/data/{attributes,messages,messages-base,preload,snapshot}.ts"
  - "packages/element/{api,modules,specs}.ts"
  - "packages/element/{custom-elements,html-custom-data,web-types}.json"
  - "packages/element/generated/**"
  - "packages/element/static.css"
  - "packages/headers/golden/**"
  - "packages/kernel/brotli/**"
  - "packages/protocol/*.ts"
  - "packages/remote/{commands,limits,settings}.ts"
  - "packages/sandbox/*/build.ts"
  - "packages/themes/*.ts"
  - "packages/themes/css/**"
  - "packages/view/**/*.css"
  - "templates/*/package*.json"
  - "tests/golden/configurations/**"
---

# Printed files

A command writes these from the code or from other texts. Change the source and run the command.
Never edit or merge one by hand: a conflict in one is resolved by running the command again. They go
in a commit of their own (AGENTS.md rule 1).

## From the sources

A check fails while one is not what its command prints. After `tokens-gen.ts` and
`themes/generate.ts` run `nix fmt`: they break the lines of a sheet otherwise than the formatter.

| Command | Prints | From |
|---|---|---|
| `node packages/adapters/gen/write.ts --write` | `docs/elements.md`; in `packages/element` the files `custom-elements.json`, `html-custom-data.json`, `web-types.json` and `generated/`; each wrapper's `generated/` (`packages/adapters`) | `packages/element/api.ts` and the tables it reads: `specs.ts` beside it, `attributes.ts`, `preload.ts` and `snapshot.ts` in `packages/data`, the controls and tokens in `packages/core`; `packages/adapters/shared/`; the version in `package.json` |
| the same | `docs/modules.md` | `packages/element/modules.ts` |
| the same | `docs/plan.md` | the first line of each file in `docs/decisions/` |
| the same | in `docs/protocol.md` the tables of methods and the members of a run | the rows of `packages/protocol/methods.ts` |
| the same | in `docs/playgrounds.md` the table of what can be turned off | `SWITCHES` in `packages/adapters/gen/switches.ts` |
| the same | `docs/cli.md` | `COMMANDS` in `packages/build/cli.ts`; the rows of `paidia worker` in `worker-commands.ts` beside it; the words a switch takes, in `packages/sandbox/*/build.ts` |
| `node packages/protocol/write-schemas.ts` | `schemas/` (a method's schemas are its row's; `methods.v1.json` holds those with no file of their own) | `packages/protocol` |
| `node packages/core/locales-gen.ts --write` | `locales/en.json`, `en.notes.json`, `en.po` | the texts, `english` in `packages/data/messages-base.ts`; the keys and notes, `Messages` in `messages.ts` beside it |
| `node packages/core/strings-gen.ts --write` | in `docs/styling.md` the table of strings | the same |
| `node packages/core/tokens-gen.ts --write` | between their markers: the defaults, the token roles' colours and the mark of a turning character (D242) in the sheets of `packages/view`, `packages/core` and `packages/element/static.css`, the view's rules for an output's items in `static.css`, and in `docs/styling.md` the table of tokens | `packages/core/tokens.ts` and the files beside it; the sheets of `packages/view` |
| `node packages/themes/generate.ts --write` | `packages/themes/css/` | the tokens, and the presets in `packages/themes` |
| `node packages/remote/docs-gen.ts --write` | the tables of `docs/remote.md` | `packages/remote/{settings,limits,commands}.ts` |
| `nix run .#logos` | `docs/logo/*.svg` | `docs/logo/make.py` |
| `nix run .#brotli-decoder` | `packages/kernel/brotli/decoder-wasm.ts` | `decoder.c` beside it, with brotli's sources and clang from nixpkgs |

## From a build

`<tarballs>` is what `nix build .#npm-tarballs` gives.

| Command | Prints | When |
|---|---|---|
| `UPDATE_GOLDEN=1 configurations --project chromium` | `tests/golden/configurations/`, the files a page fetches in each phase | a tested page fetches other files |
| `node packages/element/sizes.ts <dir> --write` | `docs/sizes.md` | D131 says who writes it, and when. Without `--write` it reports each size with its change. The file's header says what `<dir>` is |
| `node packages/build/npm-check.ts <tarballs> <node_modules> --update` | `packages/build/npm-golden/`, `packages/build/npm-budget.json` | an npm package holds other files, or outgrows its budget (D82, D148) |
| `node packages/build/api-surface.ts <tarballs> --update` | `packages/build/api-golden/`, the API baseline | after a meant change of the public API; then read its diff (D102) |
| `npm install`, in the four steps of `modules/dev/consumer.nix`'s header | the npm locks of `tests/consumer` and `tests/consumers/*` | after a changed dependency of a published package |
| `node packages/build/template-locks.ts <tarballs>` | the versions of `@paidia/*` and the npm locks of `templates/` | after a new version, or a changed dependency of a published package (D212) |

`UPDATE_GOLDEN=1 tests packages/headers/index.test.ts` rewrites `packages/headers/golden/`, the header
files of each host, after a meant change of `packages/headers`.

The sandbox's goldens, its escape tables and `tests/golden/content-sets/` are not among them: a change
to one needs the author's approval (`.claude/rules/sandbox.md`).
