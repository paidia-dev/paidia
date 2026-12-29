---
paths:
  - "packages/element/{loader,loader-core,pinned}.ts"
  - "packages/element/embed*.ts"
  - "packages/build/npm-{dist,mapped}.ts"
  - "packages/element/pack.ts"
  - "packages/build/*pack*.ts"
  - "docs/{cdn,framed-embed,offline}.md"
  - "tests/embed*.ts"
---

# The loader and the embeds

Beside `sandbox.md`, which has what needs the author's approval.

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
- **A pack** (D251, `tests/embed-pack.spec.ts`). `cdn/pack.js` and the files that `paidia pack` writes with it bring a page
  its modules, its languages and its frame documents. It opens nothing: the frame is the inline one with the default's
  policy, every file is checked against the hash of the index, and no site setting goes into a pack. Its script is text of
  the page's author, so it needs no guard of a loader, and no new sink: the import map is the one element that it adds. A
  package that needs threads or a server is refused when the pack is written.
