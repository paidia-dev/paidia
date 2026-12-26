# Native template

The λ-calculus as a language package for [Paidia](https://github.com/paidia-dev/paidia) that a command-line tool runs, on a
server the site operates, in its jail (`paidia worker exec`): for a compiler that cannot run in a browser. `lambda
check main.lam` is the checker and `lambda run main.lam` the runner; it prints errors as `file:line:col: error:
message`, as a compiler does. Copy this directory to wrap a tool of your own: it is a project of its own. The
[guide](https://github.com/paidia-dev/paidia/blob/main/docs/guide.md#7-a-toolchain-that-runs-on-a-remote) has the route.

| File | What to put there |
|---|---|
| `flake.nix` | your tool (`tool`), the commands of the two steps (`build`, `run`), and which of them checks the code before Run (`check`) |
| `source.json` | your language's name, file extensions and examples; keep the worker and the outputs |
| `native-template.tmLanguage.json`, `examples/` | its grammar and its programs, each with the output expected |

## Build it

It needs Nix, which finds the files that the tool reads, and so what its jail may:

```sh
nix build             # result/, the language package
nix build .#engines   # result/, what the remote is given ([remote.md](https://github.com/paidia-dev/paidia/blob/main/docs/remote.md))
nix flake check       # the conformance kit, through a remote on this machine
```

Licence: 0BSD. A copy owes nothing, not even a notice; set `license` in `source.json` to your own.
