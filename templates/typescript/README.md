# TypeScript template

A small language, the λ-calculus, as a complete project that you copy to make your own language playable on a web
page with [Paidia](https://github.com/paidia-dev/paidia). Take this one if your compiler or interpreter is
JavaScript, or a WebAssembly module that JavaScript calls. It gives an editor with errors, hover and completion, a Run
button and several outputs.

The [guide](https://github.com/paidia-dev/paidia/blob/main/docs/guide.md) leads from here to a page, and explains what each part does. "Protocol §n" in a comment is a
section of the [protocol](https://github.com/paidia-dev/paidia/blob/main/docs/protocol.md).

## Build it

Build it once before you change anything. With npm (Node.js 22.18 or later):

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

In a git repository, `git add` the folder first: Nix sees only the files that git knows.

[The guide](https://github.com/paidia-dev/paidia/blob/main/docs/guide.md#from-a-template-to-a-playground) says how to see it on a page.

## Make it yours

Change the files in this order. After the first, build and check: it still passes. The files from
`src/lambda.ts` to `kit.json` belong together. Until all of them are your language's, the build or the check can
fail, because the check runs the examples and the programs of `kit.json`.

| File | What to put there |
|---|---|
| `source.json` | your language's `id`, name and file extensions; its outputs and examples with the files below |
| `src/lambda.ts` | your parser, checker and evaluator, or calls into your compiler |
| `src/server.ts` | what the editor and each output ask of them |
| `examples/` | programs, each with the output expected |
| `kit.json` | programs for the conformance kit: one with an error, one to hover, one to complete |
| `lambda-template.tmLanguage.json` | the grammar, for the colours |
| `package.json` | the project's `name`, and in its script `npm` the name of the npm package that you publish, in place of `lambda-template` |
| `build.ts` | nothing at first. It bundles the server with Vite into one script, beside the other files, in `build/` |

- **The `id` stands in two files.** `src/server.ts` names it as the `language` of the results that it shows as code. Where
  the two differ, those results lose their colours, and no check says so.
- **If you rename the grammar's file,** `source.json`, `build.ts` and `flake.nix` name it.
- **If you call a WebAssembly module,** let `build.ts` copy it too, and name it in `files` in `source.json`. The guide has
  [the lines that load it](https://github.com/paidia-dev/paidia/blob/main/docs/guide.md#3-your-files).
- **If your language has no exercises,** leave out the output `check`. It answers the tests that a page gives a playground,
  one `term = term` a line as in `examples/church.tests`, when the reader presses Check.
- **To read input,** add `takes: ["stdin"]` to an output in `source.json`, and read `ctx.stdin` in its handler. For a choice,
  add `options` and read `ctx.options`. The guide lists
  [what else a language may need](https://github.com/paidia-dev/paidia/blob/main/docs/guide.md#what-only-some-languages-need).

## Licence

0BSD. A copy owes nothing, not even a notice; set `license` in `source.json` to your own. The built package holds
`@paidia/worker` and `@paidia/protocol` (MIT OR Apache-2.0), so its `license` names theirs too.
