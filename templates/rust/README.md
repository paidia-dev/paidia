# Rust template

The λ-calculus as a language package for [Paidia](https://github.com/paidia-dev/paidia), with its server
written in Rust and built to WebAssembly: the pattern for any language that compiles to it. Copy this directory to
start a language: it is a project of its own. The [guide](https://github.com/paidia-dev/paidia/blob/main/docs/guide.md) is the route from here to a page, and
"protocol §n" in a comment is the [protocol](https://github.com/paidia-dev/paidia/blob/main/docs/protocol.md)'s.

| File | What to put there |
|---|---|
| `src/lambda.rs` | your parser, checker and evaluator, or calls into your compiler |
| `src/server.rs` | JSON-RPC by hand, with a function for what the editor and each output ask |
| `src/lib.rs`, `glue.js` | the two ends between the worker and the module: a message in, messages out |
| `src/bin/lambda.rs` | the crate as a command-line tool; leave it out if you need none |
| `source.json` | your language's name, file extensions, outputs and examples |
| `lambda-template.tmLanguage.json`, `examples/` | its grammar and its programs, each with the output expected |
| `kit.json` | programs for the conformance kit: one with an error, one to hover, one to complete |
| `build.ts` | runs `cargo` and `wasm-bindgen`, and collects the licences of the crates, in `build/` |

## Build it

With npm (Node.js 22.18 or later), Rust with the target `wasm32-unknown-unknown`, and the `wasm-bindgen` command at the
version that `Cargo.toml` names:

```sh
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.130 --locked
npm install
npm run build   # dist/, the language package
npm run check   # cargo test, and the conformance kit on the package
npm run npm     # npm/, an npm package of it, for `npm publish ./npm`
```

<!-- unpublished -->
The packages `@paidia/*` come to the npm registry with version 1.0.0; until then `npm install` does not find
them, and Nix builds the template.
<!-- /unpublished -->

With Nix:

```sh
nix build        # result/, the same language package
nix flake check
```

## Notes

The template's outputs use nothing optional, and its server names no `features`. An output that
declares `takes` or `options` gets `stdin`, `argv` and `options` in the `playground/produce`
params; the `initialize` params may carry `features` and `locale` (protocol §4.1, §7.1).

Licence: 0BSD. A copy owes nothing, not even a notice; set `license` in `source.json` to
your own. The module links `serde_json` and `wasm-bindgen`, whose licences (MIT OR
Apache-2.0, with `zmij` MIT) the package's `lambda.THIRD-PARTY-NOTICES.txt` carries.
