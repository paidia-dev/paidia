# What degrades in which browser

A reader's browser can lack something a package or the host wants. The host never fails for it: it
picks another way, and says so where the output goes. This page lists each way, what the reader
loses, and what was measured. Every measurement is dated; a claim is as old as its date.

## The oldest browsers

A release supports what [Baseline](https://web.dev/baseline) calls widely available on its day: what
Chrome, Edge, Firefox and Safari have all had for 30 months. An older browser may still run it.

| Release | Everything that all four had by | That is, at least |
|---|---|---|
| 1.0.0 (counted on 2026-12-26) | 2024-06-26 | Chrome and Edge 125, Firefox 127, Safari 17.5, on a computer and a phone |

What is newer is used only where the page does without it, as the rows below say. A browser that lacks
the newest thing that every playground needs downloads no language: the reader reads "This browser is too
old to run code on this page. Update it or use another one.", and the code stays there to read
(`browser-too-old` in the state's `error`). One that is older still (before import maps or
JavaScript modules, say) shows the static page.

## How the host chooses

- **Variants.** A worker lists its variants in order ([protocol.md](protocol.md)); each names the
  WebAssembly features it needs (`probes`) and what else it needs of the page (`requires`:
  `threads`). The host takes the first variant whose requirements hold and whose probes this
  browser passes, or the last whose requirements hold when no probes pass. It judges once, at the engine's first start, by
  feature, never by the browser's name. `threads` holds in Chromium, whose
  `Document-Isolation-Policy` isolates the variant's own frame, and in every browser on a page its site
  isolates whole ([hosts.md](hosts.md#threads)); for foreign code and in an inline frame (a CDN page) it never does.
  A browser that skips the first one runs the next. A variant whose worker fails to start gives
  way to the next one for the rest of the page's life; one whose files or frame did not come does not.
- **What the fallback lacks.** A variant also lists the features it uses (`features`: `input`,
  `steps`, `checking`). When the variant that runs lacks one the first variant declares, the
  output's pane says it once, below the code: "Here Lang runs without input." The code
  does not move. The snapshot's `degraded` lists the same names.
  A variant's `lacks` (the package's words: "one core") is listed below that sentence, as
  written; `snapshot.variant.lacks` holds them.
- **No variant at all.** When every variant needs what the page lacks, the site's remote runs
  the workers it takes, at the reader's consent; with none, the reader reads "This language
  cannot run here." and nothing is downloaded.
- **No WebAssembly at all** (a browser mode that turns it off, as Lockdown Mode does): the host
  takes the first variant whose worker for the code is JavaScript. Where there is none, nothing is
  downloaded: the site's remote runs it, or the reader reads "This language needs WebAssembly, which is turned off or missing in this browser." (`no-webassembly`).
- **The language server.** The editor and the toolbar's `format`, `rename` and `code-actions`
  ask only what the server offers. A server without a request has no control for it, no key and
  no panel; a package without a server has none of them.

## Measured 2026-12-06

Playwright's builds: Chromium 156.0.8078.4, Firefox 157.0, WebKit 27.2 (Safari's engine), each
asked on a blank page for the features the host uses. Measured once,
by hand: no test asks again, so a later build may differ.

| Feature | Chromium | Firefox | WebKit | If missing |
|---|---|---|---|---|
| WebAssembly probes: `gc`, `exceptions`, `exnref`, `tail-calls`, `simd`, `memory64`, `multi-memory`, `js-string` | pass | pass | pass | the variant that names it is skipped |
| JSPI (`WebAssembly.Suspending`), the `jspi` probe | present | present | present | the variant that names it is skipped |
| `SharedArrayBuffer` without cross-origin isolation | absent | absent | absent | a variant that needs threads is skipped, unless its frame is isolated ([sandbox.md](sandbox.md#threads)) |
| `:state()` in selectors (the static view, parts' states) | yes | yes | yes | the static view does not hand over to the element's own styling |
| `command` events and `commandForElement` (`commandfor`, `command="--run"`) | yes | yes | yes | a site's own button needs a click handler that calls the model |
| `ElementInternals` states and form association | yes | yes | yes | no `:state()` styling, `<paidia-playground>` is not form-associated |
| `color-mix()`, `light-dark()` (the default look) | yes | yes | yes | the look falls back to the browser's own colours |
| `contrast-color()` (the text on a page's own `--pg-accent`) | yes | yes | yes | the text stays the default's: set `--pg-accent-fg` too |
| Import maps and `import.meta.resolve`, for files from a CDN (`embed.js`, `defineFrom()`). Measured 2026-12-17, same builds, by the tests ("a CDN that redirects a chunk's script request …", "a page without the import map …") | yes | yes | yes | nothing from the CDN runs, and the loader says why; a page serves the files from its own origin |

So by these features no variant is skipped in these builds but one that needs threads: outside Chromium, on a page that
is not [isolated](hosts.md#threads), the package's next variant runs, and a package without one does not run there. Older
releases and other builds can skip more; the rows below say what is known of them.

## Measured 2026-12-23

The same builds, on a page of the test server; the second row by hand.

| Feature | Chromium | Firefox | WebKit | If missing |
|---|---|---|---|---|
| `hidden="until-found"` and its event `beforematch`: a link to an `id` in a tab that is not shown shows it (`<paidia-tabs>`) | yes | yes | yes | the element follows the link itself; the browser's search does not see what the tab holds |
| A link to the text of a page (`#:~:text=`) shows the tab that holds it, when the page opens | yes | no | yes | the page opens on the first tab |

The browser's own search takes the same steps as the link by the HTML Standard; no test can open its box.

## Known differences

| What | Browsers | Effect | Source |
|---|---|---|---|
| A module worker started from the frame's `blob:` URL | Chromium does not start it; Firefox and WebKit do | a package's worker is a classic script (`module?` in a variant is for a host that starts one) | [protocol.md](protocol.md#3-workers) |
| A script that another one imports, and that did not come once (measured 2026-12-26) | Chromium and Firefox ask for it again; WebKit keeps the failure for as long as the page is open. web-features names Chrome 156 and Firefox 155 as the first that ask again | the playground says to load the page again | web-features, `retriable-module-loading` |
| What a screen reader is told of a new line in an output (measured 2026-12-22) | Chromium tells the whole output again, Firefox the new line, WebKit nothing | long output is hard to follow while it grows | [accessibility.md](accessibility.md#known-limits) |
| `currentColor` in a `::selection` rule (measured 2026-12-22) | Firefox and WebKit take the selected text's colour, Chromium black, the page's first | the default of `--pg-selection-fg` is `CanvasText`; one of your own must not be a share of `currentColor` |  |
| A canvas on which a worker draws (`transferControlToOffscreen`), read with `drawImage` by its document while the worker computes (measured 2026-12-24) | Firefox waits for the worker, up to ten seconds; WebKit gives nothing; Chromium gives the last picture | a program's last picture comes from its worker, and the page never reads the canvas | [sandbox.md](sandbox.md#canvas) |
| Transitions as the system's colour scheme changes (measured 2026-12-25) | Firefox, when busy, now and then begins none in the whole page (10 of 40 runs with ten browsers); the `change` of the media query always came | what follows the page's colours (a canvas, a drawing) hears the media query too | |
| A canvas on which a worker draws, while its program runs (measured 2026-12-24) | Firefox now and then shows nothing of it: after its pane was hidden and shown again (10 of 100 runs with ten browsers on four cores), after the page changed its colours (1 of 100) and in the run after a program that had to be ended (3 of 109), the last two seen in a screenshot only; Chromium and WebKit showed the picture each time | the reader may see an empty box where the program draws; once the run ends, its last picture is there | |
| Typing over selected code that has a line break in it, on a page whose policy allows no inline styles (measured 2026-12-26) | Chromium and WebKit report violations of `style-src-attr`, Firefox none | nothing the reader sees: it is the browser's own editing, the same on a page with no script, and the text is replaced as it should. A site that collects reports leaves these out | |
| A box that scrolls and holds nothing to press (measured 2026-12-22) | Chromium and Firefox make it a tab stop, WebKit does not | a table or a graph wider than its output is given `tabindex="0"` while it is | |
