# TypeScript template

The λ-calculus as a language package, with its server written in TypeScript on `serve()`.
Copy this directory to start a language (`docs/guide.md` §2).

Licence: 0BSD. A copy owes nothing, not even a notice; set `license` in `source.json` to
your own. A copy that depends on the protocol package (`@paidia/worker` and
`@paidia/protocol`, MIT OR Apache-2.0) takes that package's licence for that
dependency.

The output `check` answers the tests of an exercise (`tests: true`): a page gives a playground tests,
one `term = term` a line as in `examples/church.tests`, and the reader presses Check. Leave it out if
your language has no exercises.

The other outputs use nothing optional. To read input, add `takes: ["stdin"]` to an output
in `src/server.ts` and `source.json`, and read `ctx.stdin` in its handler; for a choice, add
`options` and read `ctx.options` (protocol §7.1).
