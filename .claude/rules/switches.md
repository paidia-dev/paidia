---
paths:
  - "packages/sandbox/**"
  - "packages/kernel/{config,connection,registry,switches,admit,canvas-host,engine,frames,html,router,sandbox}*.ts"
  - "packages/kernel/engine/handle.ts"
  - "packages/build/{site,verify,sandbox-record}.ts"
  - "tests/{network,isolation,canvas,autorun,markup,interrupt,variants,switch-chunks,cors-server,isolated-server,escape-table,prepare}*.ts"
  - "docs/sandbox.md"
  - "docs/decisions/D{105,108,109,119,134}.md"
---

# The switches of the sandbox (D105, D108)

The design is `docs/decisions/D105.md`, as `D108.md` and `D109.md` there amend it. Each switch is a directory of
`packages/sandbox/` with its table (D119); the page for a site's author is `docs/sandbox.md`. Built are `network`,
`renderers`, `autorun`, `markup`, `threads` (D160) and `canvas` (D203); `frameSite` is not.

- `markup` (D122) has a page chunk, `markup/page.ts`, which shows a server's Markdown as text; the default page asks the
  kernel and loads nothing.
- `autorun` (D123) is the page's own code starting itself: its admission is the kernel's internal `AutorunToken`, never a
  public `by`.
- `renderers` also gives the frame for a renderer that compiles WebAssembly (D273): its hook is an object, `allows` and
  `wasmFrame`, and its build writes that document only where a package that draws asks for it.
- `network` is exact origins validated by `sandbox/network/validate.ts` (never `*`); the
  frames for a list are separate documents (`frame/network/`) and the default's stay, for
  foreign code. A change to them keeps `network/expected.json` and `frame/expected.json` passing;
  the CORS test server must see only the listed origin, with no cookie and no referrer.
- `threads` (D160) is `"auto"` by default, and its page side loads for the first engine with a variant that
  needs them. It opens the isolated frame and proves shared memory in a worker there, never by the
  frame's flag or the browser's name. `kernel/registry.ts` refuses it for foreign code,
  `kernel/switches.ts` beside `network`. Its table runs in `tests/isolation.spec.ts`.
- `canvas` (D203) is `"off"` by default. `canvas/frame.ts` is the only code in the frame that shows a
  program's canvas, and `canvas/page.ts` reads what that frame says: a canvas, input, or that the reader
  left. The last picture goes from the worker through the sandbox frame to that frame, never to the page;
  never read the live canvas, which waits for the worker.
  `kernel/connection.ts` hands the canvas on (`Connection.canvas`), never for foreign code or a
  remote. A new kind of input, or a message with pixels or text for the page, needs the author's approval.
  Its table runs in `tests/canvas.spec.ts`.
- The switches and their exact deltas are D105's and D108's; nothing else changes with a
  switch.
- With every switch: no `allow-same-origin`; renderers and `text/html` in sandboxed frames; both
  sides validate; strings are text; the page's policy has no eval source; the remote unchanged.
- The setting comes only from `configure({ sandbox })` and the matching build flags, never from
  an attribute, `data-pg-*`, a fence, `upgrade()`, `embed.js`'s `data-*`, `index.json`, a
  manifest, a message, the URL or storage (unit tests in `packages/kernel/config.test.ts` hold each). It
  is validated at the call and frozen at the first admitted start, before the engine's code loads (`sandbox-frozen`), with
  `remotes`, `sources`, `base`, `frames`, `frameDocument`, `integrity` and `variants`; after that a call may
  only make a switch stricter (or `consent` toward `"ask"`), and every stricter value of a switch
  has a build flag and a record.
- A switch is a directory of `packages/sandbox/` (D119, D134): `validate.ts`, its rules (in the
  page's first script; synchronous, a `TypeError` at the call); `page.ts`, a guarded chunk loaded
  for the values `loads` names, before each engine (`at: "engine"`) or at the first use (a chunk
  that fails to load, or answers without a usable hook, fails what asked for it); `build.ts` and, for
  `network`, `verify.ts` for Node; and `expected.json`, its escape table. Its rows are in `rules.ts`,
  `index.ts` and `node.ts`. Each object is frozen where it is written.
- Loop over those lists; never name a switch or read its key outside its directory. The values
  are opaque (`switchValue(values, network)`). D134 lists the exceptions, each with its reason; a
  new reader fails `packages/kernel/switch-readers.test.ts`.
- Only an object's own keys are settings: read what a page or a build gives through `own`
  (`protocol/freeze.ts`, the one copy helper), so that nothing on `Object.prototype` lowers a
  switch.
- `PageHost` and `PageHooks` (`sandbox/switch.ts`) are closed, and nothing registers a switch.
- Only the kernel imports `index.ts` and the pages (the frame reads `network/policy.ts`, the
  build tools and `headers` the Node files); `checks.sandbox-default` fails a default page whose
  chunk graph reaches a switch.
