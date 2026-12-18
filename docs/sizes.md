# Sizes

What a page downloads of the elements, in brotli bytes (quality 11), as last recorded by
`node packages/element/sizes.ts <element-dir> --write` (do not edit it by hand). Without
`--write` the command prints the same numbers for a build, each with its change against this
file. No check fails for a size: [`docs/plan.md`](plan.md) D131.

## Tested configurations

The elements' script that each page of [`modules.md`](modules.md#tested-configurations)
fetches in each phase, with the package `echo`. The files are those of
`tests/golden/configurations/`. A page with no number has its script written by a bundler,
with the elements inside; the `configurations` test prints its bytes.

| Configuration | parse | near | active | edit | total |
|---|---:|---:|---:|---:|---:|
| `static` | 0 | – | – | – | 0 |
| `below-fold` | 13635 | 188443 | 28443 | – | 230521 |
| `upgrade` | 23198 | 180583 | 28443 | – | 232224 |
| `run` | 78805 | – | 12725 | – | 91530 |
| `parts` | 80859 | – | 12725 | – | 93584 |
| `readonly-none` | 80859 | – | 12725 | 138991 | 232575 |
| `plain` | 83811 | – | 12725 | – | 96536 |
| `basic` | 202078 | – | 12725 | – | 214803 |
| `full` | 202078 | – | 28443 | – | 230521 |
| `headless` | – | – | – | – | – |
| `embed` | 215675 | – | 14731 | – | 230406 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 13635 |
| `static-sheet` | 1236 |
| `upgrade` | 9563 |
| `controls` | 16310 |
| `snapshot` | 3768 |
| `pane` | 9682 |
| `playground` | 47152 |
| `html` | 1839 |
| `diagnose` | 552 |
| `control` | 8899 |
| `output` | 1609 |
| `item-host` | 720 |
| `view-code` | 1413 |
| `view-rare` | 1276 |
| `view-tags` | 2134 |
| `view-goals` | 691 |
| `view-diagnostics` | 795 |
| `view-graph` | 3212 |
| `view-svg` | 924 |
| `view-frame` | 3314 |
| `site-view` | 712 |
| `remote-notice` | 793 |
| `pane-toolbar` | 2525 |
| `items` | 10555 |
| `highlighter` | 20648 |
| `catalogue-check` | 870 |
| `highlight-translate` | 17757 |
| `editor-keys` | 1471 |
| `editor-plain` | 3535 |
| `editor-lines` | 752 |
| `editor-basic` | 101990 |
| `editor-lsp` | 7661 |
| `lsp-editor` | 353 |
| `editor-capable` | 960 |
| `editor-refactor` | 1426 |
| `degradations` | 225 |
| `lsp` | 7822 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 2587 |
| `bands` | 1142 |
| `marks-sheet` | 857 |
| `diff-host` | 334 |
| `marks-editor` | 786 |
| `notes` | 2604 |
| `notes-editor` | 1855 |
| `notes-lines` | 1203 |
| `editor-markers` | 2709 |
| `diff` | 1542 |
| `compare` | 1828 |
| `follow` | 486 |
| `follow-editor` | 113 |
| `cells` | 742 |
| `remote` | 574 |
| `autorun` | 285 |
| `input` | 898 |
| `argv` | 185 |
| `input-live` | 863 |
| `steps` | 2405 |
| `stepper` | 1102 |
| `stepper-lines` | 692 |
| `input-line` | 1087 |
| `input-fields` | 1026 |
| `control-copy` | 1109 |
| `control-download` | 1377 |
| `control-pin` | 192 |
| `control-server` | 259 |
| `control-session` | 188 |
| `control-steps` | 251 |
| `examples` | 325 |
| `storage-codec` | 1603 |
| `stored` | 863 |
| `share` | 490 |
| `session` | 1459 |
| `session-chip` | 498 |
| `markdown` | 16455 |
| `editor-vim` | 35750 |
| `engine` | 12725 |
| `launch-remote` | 2433 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 476 |
| `dagre` | 14538 |
| `index` | 14353 |
| `highlight` | 36896 |
| `highlight-build` | 54876 |
| `items-api` | 7557 |
| `highlight-sheet` | 3565 |
| `loader` | 2258 |
| `embed` | 12523 |
| `embed-frame` | 5625 |
| `embed-page` | 4830 |
