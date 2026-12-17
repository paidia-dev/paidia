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
| `below-fold` | 13032 | 186502 | 28480 | – | 228014 |
| `upgrade` | 22542 | 178694 | 28480 | – | 229716 |
| `run` | 76256 | – | 12757 | – | 89013 |
| `parts` | 78298 | – | 12757 | – | 91055 |
| `readonly-none` | 78298 | – | 12757 | 139001 | 230056 |
| `plain` | 81010 | – | 12757 | – | 93767 |
| `basic` | 199534 | – | 12757 | – | 212291 |
| `full` | 199534 | – | 28480 | – | 228014 |
| `headless` | – | – | – | – | – |
| `embed` | 212503 | – | 14761 | – | 227264 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 13032 |
| `static-sheet` | 1236 |
| `upgrade` | 9510 |
| `controls` | 15215 |
| `snapshot` | 3720 |
| `pane` | 9630 |
| `playground` | 46244 |
| `html` | 1839 |
| `diagnose` | 556 |
| `control` | 8796 |
| `output` | 1627 |
| `item-host` | 666 |
| `view-code` | 1294 |
| `view-table` | 241 |
| `view-tree` | 938 |
| `view-diagnostics` | 772 |
| `view-verdicts` | 491 |
| `view-graph` | 3269 |
| `view-svg` | 926 |
| `view-frame` | 3313 |
| `site-view` | 713 |
| `remote-notice` | 796 |
| `pane-toolbar` | 2454 |
| `items` | 10509 |
| `highlighter` | 20680 |
| `catalogue-check` | 866 |
| `highlight-translate` | 17757 |
| `editor-keys` | 1441 |
| `editor-plain` | 3313 |
| `editor-lines` | 747 |
| `editor-basic` | 101993 |
| `editor-lsp` | 7664 |
| `lsp-editor` | 352 |
| `editor-capable` | 965 |
| `editor-refactor` | 1425 |
| `degradations` | 225 |
| `lsp` | 7825 |
| `site-features` | 193 |
| `editor-extensions` | 277 |
| `marks` | 2584 |
| `bands` | 1144 |
| `marks-sheet` | 859 |
| `diff-host` | 334 |
| `marks-editor` | 772 |
| `editor-markers` | 2710 |
| `diff` | 1554 |
| `compare` | 1836 |
| `cells` | 745 |
| `remote` | 574 |
| `autorun` | 256 |
| `input` | 1140 |
| `argv` | 410 |
| `input-live` | 805 |
| `steps` | 1711 |
| `input-line` | 1091 |
| `input-fields` | 1029 |
| `control-copy` | 1115 |
| `control-download` | 1357 |
| `control-pin` | 192 |
| `control-server` | 259 |
| `control-session` | 188 |
| `examples` | 339 |
| `storage-codec` | 1603 |
| `stored` | 861 |
| `share` | 492 |
| `session` | 1434 |
| `session-chip` | 506 |
| `markdown` | 16455 |
| `editor-vim` | 35771 |
| `engine` | 12757 |
| `launch-remote` | 2427 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 484 |
| `dagre` | 14538 |
| `index` | 13751 |
| `highlight` | 36281 |
| `highlight-build` | 54263 |
| `items-api` | 7520 |
| `highlight-sheet` | 3541 |
| `loader` | 2258 |
| `embed` | 12103 |
| `embed-frame` | 5625 |
| `embed-page` | 4830 |
