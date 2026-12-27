# Native template

A small language, the λ-calculus, as a complete project that you copy to make your own language playable on a web
page with [Paidia](https://github.com/paidia-dev/paidia). Take this one if your compiler or interpreter is a
command-line tool that cannot run in a browser. The site then operates a server, a **remote**, which runs the tool in a
jail for each reader. You write no worker: you say which commands check and run the code.

The tool here is `lambda`. `lambda check main.lam` is the checker and `lambda run main.lam` the runner. It prints errors as
`file:line:col: error: message`, as a compiler does.

The guide has the route, in its section
["A toolchain that runs on a remote"](https://github.com/paidia-dev/paidia/blob/main/docs/guide.md#7-a-toolchain-that-runs-on-a-remote).

## Build it

It needs Nix, which finds the files that the tool reads, and so what its jail may read:

```sh
nix build --out-link package           # the language package
nix build .#engines --out-link engines # what the remote is given
nix flake check                        # the conformance kit, through a remote on this machine
```

In a git repository, `git add` the folder first: Nix sees only the files that git knows.

The guide has the steps from here to a page:
["Try the native template on a page"](https://github.com/paidia-dev/paidia/blob/main/docs/guide.md#try-the-native-template-on-a-page).

## Make it yours

`nix flake check` runs the examples and `diagnostic.text`, so it passes again once the tool, the examples and that text are
your language's.

| File | What to put there |
|---|---|
| `flake.nix` | your tool (`tool`), the commands of the two steps (`build`, `run`), and which of them checks the code before Run (`check`); in `checks`, a program with an error (`diagnostic.text`) |
| `source.json` | your language's `id`, name, file extensions and examples; keep the worker and the outputs |
| `native-template.tmLanguage.json` | the grammar, for the colours |
| `examples/` | programs, each with the output expected |

- **The step that `check` names must not run the reader's program,** nor any part of it: it runs while they type. If your
  tool has no such command, leave out `check`, and `"lsp"` in the worker's `serves`.
- **`diagnostics`** says how your tool counts columns. This one counts UTF-16 units; most compilers count bytes, which is
  `diagnostics = true`.
- **If you rename the grammar's file,** `source.json` and `flake.nix` name it.

## Licence

0BSD. A copy owes nothing, not even a notice; set `license` in `source.json` to your own.
