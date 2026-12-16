# Native template

The λ-calculus of the other two templates, as a command-line tool run natively on a remote the site
operates, in its jail (`paidia worker exec`): `lambda check main.lam` is the checker and `lambda run
main.lam` the runner, built from the Rust template's crate (`templates/rust/src/bin/lambda.rs`). It
prints errors as `file:line:col: error: message`, as a compiler does. Copy this directory and
`modules/templates/native-template.nix` to wrap a tool of your own (`docs/guide.md` §7).

To use your own compiler, replace the commands of the two steps (`build`, `run`) and the `closure` in
`modules/templates/native-template.nix`; keep the manifest's worker and outputs.

Licence: 0BSD. A copy owes nothing, not even a notice; set `license` in `source.json` to your own.
