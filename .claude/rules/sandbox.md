---
paths:
  - "packages/frame/**"
  - "packages/sandbox/**"
  - "packages/core/**"
  - "packages/kernel/**"
  - "packages/element/loader.ts"
  - "packages/element/loader-core.ts"
  - "packages/element/pinned.ts"
  - "packages/element/embed*.ts"
  - "packages/data/attributes.ts"
  - "packages/conformance/node-*.ts"
  - "packages/remote/**"
  - "packages/headers/**"
  - "packages/build/site.ts"
  - "packages/build/verify.ts"
  - "tests/**"
---

# Containment

A package's code is untrusted: a reader's program can make a worker say anything.

## The default

With `sandbox` unset, the default is D109's table, as built (`docs/decisions/D109.md`), decided
protection by protection by the author's rule. Changing a row, adding or widening a switch, or editing or
moving a default golden or escape table needs the author's approval. Foreign code always runs
at the default. A site that sets `sandbox` changes only what
"Switches" below says, and no line here changes by itself.

- **The frame is `<iframe sandbox="allow-scripts">`, never with `allow-same-origin`.** The two
  together let the frame lift its own sandbox. A check fails on the word in any bundle.
- **No network from the frame or its workers.** Its policy has `default-src 'none'` and no
  `connect-src`. The page fetches the package and hands the files over.
- **The frame starts nothing unless sandboxed:** it refuses to run when `self.origin` is not
  `"null"`.
- **`'unsafe-eval'` only in the `eval` frame policy,** `'wasm-unsafe-eval'` only in the frame
  policies. Never in a page's policy.
- **Validate both ways.** The page checks every message from the frame (`parseMessage`,
  `checkItem`); the frame checks every message from the page. Strict shapes between page and
  frame. `frame/messages.ts` imports the validators of `protocol/schema.ts` alone: a frame's
  document holds no schema of a manifest (`frame.test.ts`).
- **Strings are text.** Output never becomes markup on the page. A formula's MathML is read by
  `packages/data/formula.ts` alone, into a closed list whose elements the view makes one by one
  (D194). `text/html` and custom kinds render only in a renderer frame of their own.
- **Trusted Types (D122).** The framework makes two policies and never a default one: `paidia`
  (`kernel/html.ts`: the policy is private to that module, so only its `toNodes` and
  `setFrameDocument` can call it) and
  `paidia-loader` (`element/loader-core.ts`, whose `createScriptURL` passes only a URL a loaded chunk
  table lists). A new sink or policy needs the author's approval. `paidia headers
  --trusted-types` names both; `tests/trusted-types.spec.ts` (in the e2e checks, three browsers)
  holds a page that enforces them.
- **Nothing runs by itself.** Not on load, not from a URL, not from a shared or loaded
  program. Running needs the reader's action.
- **No cross-origin isolation in the default's frames, and no header on the page.** Only a site
  package's variant that needs threads gets an isolated frame (`frame/threads/`, D109 row 31, D160):
  still `sandbox="allow-scripts"`, opaque, with the default's policy; foreign code never does. On a
  page whose `crossOriginIsolated` is true the kernel opens no other frame, served or inline, for workers
  or a renderer (`frameSource`, `kernel/frames.ts`; D109 row 25). Every frame's rule also detaches the
  site's `Cross-Origin-Embedder-Policy` and `Document-Isolation-Policy` (in `_headers` it sets their neutral
  values too, D218: code that asks reads the value, not whether the header is there), and `verify` fails a frame
  served with the site's. A package
  has a variant without threads, or runs nowhere in browsers that isolate no frame.
- **The interrupt word carries nothing but the interrupt (D165).** Only a worker of an isolated frame
  whose variant lists `interrupt` has one. The frame stores 2 in it, or 0 to take that back, for a
  message that names the worker and one of its runs and carries no value, and only while the worker
  says at the word's index 1 that it computes that run. The frame compares that number and hands it to nobody. The
  router sends that message only for a cancel of the page's own run.
- **A remote is opened by the page's kernel (`kernel/launch-remote.ts`), on the reader's
  action or a marked block's autorun (D123).** Never from a frame or a worker; never before
  `activate()` or `run()`.
- **The site names the remote.** Its URL comes from `configure({ remotes })` (D93); never from a
  manifest, an element or a message.
- **The reader consents first.** Code goes to a remote only through a press (`by: event`) on a
  control, connected and visible, with the host in the text it shows (`innerText`), unless the site set
  `sandbox: { consent: "site" }`; a foreign document takes only its blocking question's button
  (`kernel/reader.ts`, D115). An autorun (D109 row 4, D123) sends the text its run was admitted
  with, and no other, and the page's files beside it (D179), without a press (a changed text is
  `remote-consent`); it records no
  agreement: until the reader agrees, the kernel weighs every page text toward the remote by its
  key (`Language.weighs`, `kernel/connection.ts`), lets only the autorun's own reason run code
  there, and their press asks. An autorun's run is wholly the page's: no field's value, no
  selection (`core/model/outputs.ts`), no line the reader types (`features/input-live.ts`).
- **Agreed once, sent playground by playground (D249).** A page's text goes to a worker on the remote only
  once the reader turned to that playground: a Run or check they pressed, or an event of theirs in its editor
  (`turnsTo`, `kernel/reader.ts`). The mark is the kernel's (`Line`, `kernel/connection.ts`). What speaks to a worker
  asks `takes` (`kernel/engine/stuck.ts`) first, also at a restart. A text that a Run took along is run there by
  that Run alone (`goesWith`), if a press of the reader's began it (`begins`) and for as long as it may itself run there. A no in a playground holds until a yes there (`decline`). A model or feature asks
  `CorePort.mayGo` of a text and `CorePort.turned` before the site's own run, never `consented` of another playground.
- **The reader's action is an event.** `by` is a trusted, recent (5 s), unused `click`, Enter,
  Space or Mod+Enter, or a `command` from such a click, read through the platform's getters; never
  a string, a flag or an object that only looks like one (D115). A test that needs a press uses
  `@paidia/core/testing` (`/testing/node` under Node) or the browser's own input, never a
  synthetic event.
- **A run that follows the typing (`live` naming a Run output, D193)** starts under the reason `auto`, only after a press of
  Run on this playground (`OutState.pressed`), starts no engine and never sends a foreign text: the model refuses it
  itself just before the send (`core/model/outputs.ts`), since the kernel lets the site repeat an admitted one.
- **Focus and a pointer start no engine (D178).** They bring the language server to an engine that
  runs already, under the reason `auto`, which the kernel refuses for a foreign text no press
  admitted. A new way to turn to the editor calls `turn()` and passes no `By`.
- **Format, Rename and Code actions name the act `activate` (D178)**, as the steps do (D95): a press
  admits a foreign text for a check, never for a run. A new control that asks the server something
  on a press does the same. Every check names its files by `checkKeys()` (`core/model/session.ts`).
- **An engine started ahead is told nothing (D109 row 4, D175).** `preload="engine"` is the
  site's alone (never from content, a message or the URL), off by default, and refused for
  foreign code, a foreign package, the remote, Save-Data, 2G and `sandbox.autorun: "off"` (asked
  last, after every wait). The handle (`kernel/engine/handle.ts`, `early.ts`) gives the engine
  that waits to nobody; only an admitted start takes it, and before one the registry lets it
  open no remote (`EngineHandle.waits`). Each `configure()` gives it back. A new path to an
  engine goes through the handle, never around it.
- **A remote's words are a worker's.** Checked the same way; text, never markup.
- **A remote worker has no network** and sees only its own closure and its session's directory.
- **No page, element or manifest names a remote** (`docs/decisions/D78.md`). `remote` is `"off"` or
  a key of `configure({ remotes })`; a URL there is the error `remote-unknown`. The consent
  values are `sandbox.consent: "notice"` (the default, D109 row 22), `"ask"` and `"site"`.
- **Two frame forms, both `sandbox="allow-scripts"`.** The served frame, and an inline `srcdoc`
  frame made only for `frames: "inline"`, or when `frames: "auto"` finds the files
  cross-origin. The documents are only the elements' own (the default base's `frame/` on the page's origin, `configure({ frames })`, or
  the text the loader pins), never those a package's `index.json` names. The inline frame must say
  `listening` within 2 s, else it is removed and `frame-policy` is raised: never assume a page's
  policy allows it. Both refuse to run unless `self.origin` is `"null"`. The escape tests run
  for each form.
- **The hash chain (D88, D151).** Of what `embed.js` or `defineFrom()` loads from a CDN, no byte that
  differs from the release's table runs, whatever the CDN redirects. The page's `integrity` pins
  `embed.js`, which holds the SHA-384 of every module, frame document, sheet and catalogue of its
  release. The modules of `cdn/mapped/` import each other by `@paidia/core/cdn/mapped/<file>`, which
  the page's import map resolves, never relative to the address a response came from. The loader
  (`element/loader-core.ts`) loads none of them unless that map puts each listed file in the table's
  directory. Each loads as `<script type="module" integrity crossorigin>` once its imports have
  loaded, stopping at the first refusal, then `import()`; a lazy chunk goes
  through the same guard before its `import()`, and the guard refuses a URL no table lists
  unless it is on the page's origin. `packages/element/pinned.ts` puts the guard there, writes the
  table and, as the build's last step, reads the files back (D135): never edit a built script after
  it. Nothing preloads a chunk without the table's `integrity`
  (the module map would answer the checked load with it). An inline frame's document is fetched with
  `integrity`. Data (index, manifest, grammar, workers' files) is checked by the hashes each
  file above it holds. `embed.js` names no language.
- **The framed embed** (D101, `tests/embed-frame.spec.ts`). `embed/` ignores any remote and runs
  local variants only, at the default sandbox; its code is foreign, so the parent's `run()` waits
  for the reader's press on that text. The inner page (`embed-page.ts`) takes messages only
  from `window.parent`, the client only from its iframe's `contentWindow` (then from that
  origin); one closed table of message types and strict shapes (`embed-messages.ts`),
  ten-second timeouts, no `eval`, `Function` or dynamic import from a message. The client's outer iframe has no `sandbox`
  attribute (a cross-origin page), and the `allow-same-origin` bundle check passes on it.
- **Page-supplied configuration is narrow.** What content (a fence, `upgrade()`'s `data-pg-*`,
  the static renderer) may set is the `content` column of the attribute table
  (`packages/data/attributes.ts`, D139); `tests/golden/content-sets/` prints each notation's
  accepted set, and a change to it needs the author's approval. `upgrade()` reads only the code,
  its language class and those `data-pg-*`; `/regex/` markers never from an upgraded `<pre>`, a
  share link or storage. A `session` comes from a fence only where the site's build allows it,
  never from `upgrade()`, and foreign code never runs in the page's session (`:foreign`, D98).
  Text that a run reads and the page does not show (`after`) comes from content only with the
  build's `notes`; with `shown` it stands on the page, on every rung (D197).
  The static view renders only safe kinds as escaped text.
- **Escape tests.** Every change to the frame or its policies keeps the Playwright escape
  tests (origin, cookies, storage, network, `parent`, `top`) passing in Chromium, Firefox
  and WebKit. They are tables: `packages/sandbox/<switch>/expected.json` (the default's is
  `frame/`) says what each attempt of the hostile package comes to on a build with that one
  switch lowered, and `tests/sandbox.spec.ts` runs every table with full headers, none, and the
  served and inline frame (`tests/embed.spec.ts`). `autorun/` and `markup/` hold no escape table
  but what a mark or a server's Markdown comes to (`tests/autorun.spec.ts`, `tests/markup.spec.ts`).
  **`packages/sandbox/frame/expected.json` is the default's table: it changes only with the author's
  approval**, as do the goldens `checks.sandbox-default` holds
  (`tests/golden/sandbox-default/`: the default build's frame documents and header files).
  `node tests/sandbox-default.ts <dir>` compares a built directory with them, as the check does;
  `--update` rewrites them: only with the author's approval.
- **Frames report their policy.** `listening` carries the frame document's own policy; the
  page compares it with its kind's, exactly but for the script hash, and refuses another
  (`sandbox-mismatch`). A change to a frame policy (`packages/sandbox/frame/policy.ts`) moves the
  goldens, so it needs the author's approval.
- **The frame's bundle holds modules of other directories:** `packages/protocol` and
  `packages/sandbox/network`. A change there can move the default's goldens without touching
  `packages/frame`; `checks.sandbox-default` says so.
- **Renderer frames are measured, not assumed.** `tests/packages/escape-renderer` tries
  WebRTC, resource hints, windows and nested frames in three browsers
  (`tests/sandbox-renderer.spec.ts`). The renderer frame removes the WebRTC constructors
  before its module runs; the renderer runs in a frame nested in the renderer document, whose
  policy refuses every navigation of it; the built-in `text/html` renderer drops `<link>`. A new channel found there gets a row in that spec first.
- **Frame documents are served with a deny-all `Permissions-Policy`** (`packages/headers`).

## Switches (D105, D108)

The design is `docs/decisions/D105.md`, amended by `D108.md` and `D109.md` there (levels became switches, each a directory
of `packages/sandbox/` with its table, D119; `page-origin` and the `level` key are gone); the page for a site's author is
`docs/sandbox.md`. Waves 1 and 2 built the groundwork, the default and the `network` and
`renderers`, `autorun` and `markup` switches, D160 `threads`, D203 `canvas`; `frameSite` is not built. `markup` (D122) has a page chunk, `markup/page.ts`, which shows a server's Markdown as text; the default page asks the kernel and loads nothing. `autorun` (D123) is
  the page's own code starting itself: its admission is the kernel's internal `AutorunToken`, never a public `by`.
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
- Foreign code (a share link, another user's program, a collaborator's `applyChanges`,
  the framed embed's parent, a package from neither `sources` nor the elements' own directory) runs at the
  default, with no network, in an engine of its own on every page (D115). The model records each
  playground's provenance (`site`, `reader`, `foreign`), the composed document's most foreign
  part deciding; foreign is sticky until `reset()` or other text from the site (`code = <same
  text>` keeps it). The site's `run()` of foreign code, and any worker's receipt of it, the
  language server included, wait for a press that names the act (`foreign-code`), with every
  switch, the default included. A foreign package has no grammar or renderer and is never remote.
  A package without a required `integrity` is not read at all (`integrity-required`).
- Examples, templates, the test harness's default page and docs snippets use the default; a
  lowered sandbox appears only in its own tests and in `docs/sandbox.md`.
