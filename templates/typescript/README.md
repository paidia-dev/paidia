# TypeScript template

The λ-calculus as a language package for [Paidia](https://github.com/paidia-dev/paidia), with its server
written in TypeScript on `serve()` of `@paidia/worker`. Copy this directory to start a language: it is a
project of its own. The [guide](https://github.com/paidia-dev/paidia/blob/main/docs/guide.md) is the route from here to a page, and "protocol §n" in a comment is the
[protocol](https://github.com/paidia-dev/paidia/blob/main/docs/protocol.md)'s.

| File | What to put there |
|---|---|
| `src/lambda.ts` | your parser, checker and evaluator, or calls into your compiler |
| `src/server.ts` | what the editor and each output ask of them |
| `source.json` | your language's name, file extensions, outputs and examples |
| `lambda-template.tmLanguage.json`, `examples/` | its grammar and its programs, each with the output expected |
| `kit.json` | programs for the conformance kit: one with an error, one to hover, one to complete |
| `build.ts` | bundles the server with Vite into one script, beside the other files, in `build/` |

## Build it

With npm (Node.js 22.18 or later):

```sh
npm install
npm run build   # dist/, the language package
npm run check   # the conformance kit on it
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

The output `check` answers the tests of an exercise (`tests: true`): a page gives a playground tests,
one `term = term` a line as in `examples/church.tests`, and the reader presses Check. Leave it out if
your language has no exercises.

The other outputs use nothing optional. To read input, add `takes: ["stdin"]` to an output
in `source.json`, and read `ctx.stdin` in its handler; for a choice, add
`options` and read `ctx.options` (protocol §7.1).

Licence: 0BSD. A copy owes nothing, not even a notice; set `license` in `source.json` to
your own. The built package holds `@paidia/worker` and `@paidia/protocol` (MIT OR Apache-2.0), so its
`license` names theirs too.
