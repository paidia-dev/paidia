---
paths:
  - "packages/frame/**"
  - "packages/sandbox/**"
  - "packages/kernel/**"
  - "packages/core/{model,features}/**"
  - "packages/core/queries/markup.ts"
  - "packages/view/items/**"
  - "packages/headers/**"
  - "packages/element/{loader,loader-core,pinned}.ts"
  - "packages/element/embed*.ts"
  - "packages/data/{attributes,formula}.ts"
  - "packages/build/{site,verify}.ts"
  - "docs/sandbox.md"
  - "docs/decisions/D{105,108,109}.md"
  - "tests/{sandbox,embed,isolation,canvas,autorun,markup,network,provenance,reader-action,trusted-types,scope,hostile,index-pin,escape-table,shared,session-reads,preload,engine-code,dist,variants,interrupt,links,sink-load,switch-chunks,drawn-page,wall}*.ts"
  - "tests/packages/escape*/**"
  - "tests/golden/{sandbox-default,content-sets}/**"
---

# Containment

A package's code is untrusted: a reader's program can make a worker say anything. The rules on the
reader's press, on foreign code and on remotes are in `reader-press.md`, those on the loader and the embeds in
`embed.md`, those on the switches in `switches.md`, all beside this file.

## Ask the author first

With `sandbox` unset, the default is D109's table, as built (`docs/decisions/D109.md`), decided
protection by protection by the author's rule. These need the author's approval:

- changing a row of that table;
- adding or widening a switch;
- editing or moving a default golden (`tests/golden/sandbox-default/`), `tests/golden/content-sets/` or an
  escape table (`packages/sandbox/<switch>/expected.json`): never edit one to make a test pass;
- a new sink or Trusted Types policy;
- a new kind of input to a program's canvas, or a message with its pixels or text for the page (`switches.md`).

Foreign code always runs at the default. A site that sets `sandbox` changes only what `switches.md` says, and
no line here changes by itself.

## The frame

- **The frame is `<iframe sandbox="allow-scripts">`, never with `allow-same-origin`.** The two
  together let the frame lift its own sandbox. A check fails on the word in any bundle.
- **No network from the frame or its workers.** Its policy has `default-src 'none'` and no
  `connect-src`. The page fetches the package and hands the files over.
- **The frame starts nothing unless sandboxed:** it refuses to run when `self.origin` is not
  `"null"`.
- **`'unsafe-eval'` only in the `eval` frame policy,** `'wasm-unsafe-eval'` only in the frame
  policies. Never in a page's policy.
- **No cross-origin isolation in the default's frames, and no header on the page.** Only a site
  package's variant that needs threads gets an isolated frame (`frame/threads/`, D109 row 31, D160):
  still `sandbox="allow-scripts"`, opaque, with the default's policy; foreign code never does. On a
  page whose `crossOriginIsolated` is true the kernel opens no other frame, served or inline, for workers
  or a renderer (`frameSource`, `kernel/frames.ts`; D109 row 25). Every frame's rule also detaches the
  site's `Cross-Origin-Embedder-Policy` and `Document-Isolation-Policy` (in `_headers` it sets their neutral
  values too, D218: code that asks reads the value, not whether the header is there), and `verify` fails a frame
  served with the site's. A package
  has a variant without threads, or runs nowhere in browsers that isolate no frame.
- **Two frame forms, both `sandbox="allow-scripts"`.** The served frame, and an inline `srcdoc`
  frame made only for `frames: "inline"`, or when `frames: "auto"` finds the files
  cross-origin. The documents are only the elements' own (the default base's `frame/` on the page's origin, `configure({ frames })`, or
  the text the loader pins), never those a package's `index.json` names. The inline frame must say
  `listening` within 2 s, else it is removed and `frame-policy` is raised: never assume a page's
  policy allows it. Both refuse to run unless `self.origin` is `"null"`. The escape tests run
  for each form.
- **Frames report their policy.** `listening` carries the frame document's own policy; the
  page compares it with its kind's, exactly but for the script hash, and refuses another
  (`sandbox-mismatch`). A change to a frame policy (`packages/sandbox/frame/policy.ts`) moves the
  goldens, so it needs the author's approval.
- **The frame's bundle holds modules of other directories:** `packages/protocol` and
  `packages/sandbox/network`. A change there can move the default's goldens without touching
  `packages/frame`; `checks.sandbox-default` says so.
- **Frame documents are served with a deny-all `Permissions-Policy`** (`packages/headers`).
- **Renderer frames are measured, not assumed.** `tests/packages/escape-renderer` tries
  WebRTC, resource hints, windows and nested frames in three browsers
  (`tests/sandbox-renderer.spec.ts`). The renderer frame removes the WebRTC constructors
  before its module runs; the renderer runs in a frame nested in the renderer document, whose
  policy refuses every navigation of it; the built-in `text/html` renderer drops `<link>`. A new channel found there gets a row in that spec first.
- **WebAssembly in a renderer (D273)** is only in `frame/renderers/wasm/`: written for a package whose renderer declares
  `policy: "wasm"` and that the site lets draw, opened for that renderer alone. The default's renderer frame never allows it.

## What crosses between page and frame

- **Validate both ways.** The page checks every message from the frame (`parseMessage`,
  `checkItem`); the frame checks every message from the page. Strict shapes between page and
  frame. `frame/messages.ts` imports the validators of `protocol/schema.ts` alone: a frame's
  document holds no schema of a manifest or an item, and the frame imports no module that has one
  (`frame.test.ts`).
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
- **The interrupt word carries nothing but the interrupt (D165).** Only a worker of an isolated frame
  whose variant lists `interrupt` has one. The frame stores 2 in it, or 0 to take that back, for a
  message that names the worker and one of its runs and carries no value, and only while the worker
  says at the word's index 1 that it computes that run. The frame compares that number and hands it to nobody. The
  router sends that message only for a cancel of the page's own run.

## What may start, and what content may set

- **Nothing runs by itself.** Not on load, not from a URL, not from a shared or loaded
  program. Running needs the reader's action.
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

## Tests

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
