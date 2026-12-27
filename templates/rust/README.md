# Rust template

A small language, the λ-calculus, as a complete project that you copy to make your own language playable on a web
page with [Paidia](https://github.com/paidia-dev/paidia). Take this one if your compiler or interpreter is written in
Rust. It is also the pattern for any other language that compiles to WebAssembly, because its server answers the page's
messages by hand. It gives an editor with errors, hover and completion, a Run button and several outputs.

The [guide](https://github.com/paidia-dev/paidia/blob/main/docs/guide.md) leads from here to a page, and explains what each part does. "Protocol §n" in a comment is a
section of the [protocol](https://github.com/paidia-dev/paidia/blob/main/docs/protocol.md).

## Build it

Build it once before you change anything. With npm (Node.js 22.18 or later), Rust with the target
`wasm32-unknown-unknown`, and the `wasm-bindgen` command at the version that `Cargo.toml` names:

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

In a git repository, `git add` the folder first: Nix sees only the files that git knows.

[The guide](https://github.com/paidia-dev/paidia/blob/main/docs/guide.md#from-a-template-to-a-playground) says how to see it on a page.

## Make it yours

Change the files in this order. After the first, build and check: it still passes. The files from
`src/lambda.rs` to `kit.json` belong together. Until all of them are your language's, the build or the check can
fail, because the check runs the examples and the programs of `kit.json`.

| File | What to put there |
|---|---|
| `source.json` | your language's `id`, name and file extensions; its outputs and examples with the files below |
| `src/lambda.rs` | your parser, checker and evaluator, or calls into your compiler |
| `src/server.rs` | JSON-RPC by hand, with a function for what the editor and each output ask |
| `src/bin/lambda.rs` | the crate as a command-line tool; leave it out if you need none |
| `examples/` | programs, each with the output expected |
| `kit.json` | programs for the conformance kit: one with an error, one to hover, one to complete |
| `lambda-template.tmLanguage.json` | the grammar, for the colours |
| `package.json` | the project's `name`, and in its script `npm` the name of the npm package that you publish, in place of `lambda-template-rust` |
| `src/lib.rs`, `glue.js` | nothing at first. They are the two ends between the worker and the module: a message in, messages out |
| `build.ts` | nothing at first. It runs `cargo` and `wasm-bindgen`, and collects the licences of the crates, in `build/` |

- **The `id` stands in two files.** `NAME` in `src/server.rs` is the same, and the server names it as the `language` of the
  results that it shows as code. Where the two differ, those results lose their colours, and no check says so.
- **If you rename the grammar's file,** `source.json`, `build.ts` and `flake.nix` name it.
- **To read input or offer a choice,** let an output declare `takes` or `options` in `source.json`. Its
  `playground/produce` then brings `stdin`, `argv` and `options`. The template's outputs use nothing optional, and its server
  names no `features`; the params of `initialize` may carry `features` and `locale` (protocol §4.1, §7.1).

## Licence

0BSD. A copy owes nothing, not even a notice; set `license` in `source.json` to your own. The module links `serde_json`
and `wasm-bindgen`, whose licences (MIT OR Apache-2.0, with `zmij` MIT) the package's
`lambda.THIRD-PARTY-NOTICES.txt` carries.
