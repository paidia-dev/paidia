# Sizes

What a page downloads of the elements, in brotli bytes (quality 11), as last recorded by
`node packages/element/sizes.ts <dir> --write` (do not edit it by hand). Without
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
| `below-fold` | 17388 | 222480 | 38002 | – | 277870 |
| `upgrade` | 30432 | 211276 | 38002 | – | 279710 |
| `run` | 111291 | – | 18853 | – | 130144 |
| `parts` | 113488 | – | 18853 | – | 132341 |
| `readonly-none` | 113488 | – | 18853 | 147726 | 280067 |
| `plain` | 116619 | – | 18853 | – | 135472 |
| `basic` | 239868 | – | 18853 | – | 258721 |
| `full` | 239868 | – | 38002 | 0 | 277870 |
| `headless` | – | – | – | – | – |
| `embed` | 256758 | – | 21149 | – | 277907 |
| `wrappers` | – | – | – | – | – |

## Modules

What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.

| Module | bytes |
|---|---:|
| `define` | 17388 |
| `static-sheet` | 3392 |
| `upgrade` | 13044 |
| `controls` | 20456 |
| `snapshot` | 5662 |
| `pane` | 14103 |
| `playground` | 69301 |
| `html` | 2092 |
| `diagnose` | 697 |
| `control` | 12746 |
| `tabs` | 2087 |
| `output` | 8455 |
| `item-host` | 920 |
| `view-code` | 1700 |
| `view-rare` | 2747 |
| `view-formula` | 2295 |
| `view-trace` | 1384 |
| `view-long-table` | 1282 |
| `view-tags` | 2427 |
| `view-goals` | 736 |
| `view-diagnostics` | 1738 |
| `view-graph` | 4722 |
| `view-svg` | 2229 |
| `view-image` | 1467 |
| `view-file` | 1340 |
| `view-frame` | 9198 |
| `view-canvas` | 1621 |
| `site-view` | 892 |
| `remote-notice` | 910 |
| `arranged` | 2249 |
| `parts` | 955 |
| `pane-toolbar` | 4274 |
| `items` | 14271 |
| `highlighter` | 20662 |
| `catalogue-check` | 848 |
| `titles` | 1315 |
| `highlight-translate` | 17757 |
| `editor-keys` | 1474 |
| `editor-plain` | 3854 |
| `editor-lines` | 785 |
| `editor-basic` | 107277 |
| `editor-problems` | 1590 |
| `editor-search` | 5643 |
| `code-link` | 401 |
| `editor-lsp` | 7417 |
| `lsp-editor` | 396 |
| `editor-capable` | 1009 |
| `editor-refactor` | 1461 |
| `editor-pointer` | 537 |
| `editor-library` | 894 |
| `degradations` | 225 |
| `lsp` | 11459 |
| `site-features` | 179 |
| `editor-extensions` | 277 |
| `marks` | 3129 |
| `bands` | 1373 |
| `marks-sheet` | 1083 |
| `diff-host` | 334 |
| `marks-lines` | 1693 |
| `marks-editor` | 823 |
| `notes` | 3193 |
| `notes-editor` | 2227 |
| `notes-button` | 4488 |
| `checks` | 374 |
| `hints` | 622 |
| `files-region` | 896 |
| `editor-markers` | 2857 |
| `diff` | 1874 |
| `compare` | 2127 |
| `follow` | 496 |
| `follow-editor` | 113 |
| `cells` | 736 |
| `remote` | 590 |
| `autorun` | 282 |
| `preload` | 763 |
| `input` | 1122 |
| `argv` | 197 |
| `canvas` | 631 |
| `input-live` | 844 |
| `steps` | 3710 |
| `stepper` | 1072 |
| `stepper-lines` | 675 |
| `input-line` | 1191 |
| `hints-region` | 3572 |
| `input-fields` | 1219 |
| `control-copy` | 2016 |
| `control-download` | 3024 |
| `control-share` | 444 |
| `control-check` | 305 |
| `control-exercise` | 240 |
| `control-expand` | 239 |
| `control-pin` | 264 |
| `control-server` | 326 |
| `control-session` | 193 |
| `control-steps` | 269 |
| `control-history` | 179 |
| `control-undo` | 124 |
| `control-wrap` | 176 |
| `examples` | 354 |
| `storage-codec` | 1603 |
| `stored` | 1577 |
| `share` | 484 |
| `session` | 1829 |
| `session-chip` | 694 |
| `full-window` | 1710 |
| `markdown` | 16455 |
| `editor-vim` | 38575 |
| `engine` | 18853 |
| `ahead` | 1704 |
| `launch-remote` | 1883 |
| `sandbox-network` | 493 |
| `sandbox-renderers` | 97 |
| `sandbox-canvas` | 1712 |
| `sandbox-markup` | 273 |
| `sandbox-autorun` | 473 |
| `sandbox-threads` | 880 |
| `dagre` | 14538 |
| `index` | 18121 |
| `highlight` | 42251 |
| `highlight-build` | 60246 |
| `items-api` | 11664 |
| `highlight-sheet` | 4952 |
| `loader` | 2258 |
| `embed` | 15769 |
| `embed-frame` | 8033 |
| `embed-page` | 7447 |
