---
paths:
  - "**/*.test.ts"
  - "tests/**"
---

# Tests

The author's standing instruction (2026-12-06): as few tests as possible that still prove
every feature works as its decision says (`docs/decisions/`).

- **One test per behaviour**, at the cheapest level that proves it: a Vitest test (Node,
  `kernel/node.ts` and the fakes) before a Playwright test. Go to the browser only for what
  only a browser proves.
- **Test what an observer sees:** a site, a reader, a language author or an operator. Not
  private functions, and not markup the API does not promise.
- **Three browsers only where the browser decides the outcome:** frames, sandbox, policies,
  workers, events and input, focus, layout and scrolling, visibility, module loading and
  integrity, hydration. Tag such a test `{ tag: "@cross-browser" }`; the Firefox and WebKit
  projects of `playwright.config.ts` run only tagged tests, Chromium runs all. Containment's
  escape and refusal tests always carry the tag. A rule's table (`test.each`, a loop) holds
  its cases, not near-copies.
- **Extend an existing test before adding one.** A scenario that needs a page boots it once;
  use `test.step` so a failure still names its step.
- **A new test names the behaviour no other test covers** (a comment or its title). Before
  adding, search the unit and browser tests for the same assertion. A change that keeps the
  behaviour adds no test and changes none. The tests of a removed mechanism go with it.
- **One contract test per new seam** (a hook, a registry, a shared interface),
  written as a site's code would use it, on the fakes. A row added to a table needs no test of the
  table.
- **A consumer page per new public claim.** What a change lets the README or a
  document say a site can do is done by a page under `tests/consumers`, built from the npm package
  as published. Older claims may have none.
- **Fakes over mocks:** the echo fixture, the Node launcher and the test packages. A test that
  only checks that a mock was called gives way to one that checks the outcome.
- **A unit test makes its directories under `os.tmpdir()` and removes none:** the run has a temporary
  directory of its own, which goes with it (`tests/unit-temporary.ts`). A test that takes write permission
  from a directory gives it back, also when it fails: else the run cannot remove it, and ends red.
- **Web-first assertions** (`expect(locator)…`); no fixed waits.
- **Replace the editor's code with the reader's keys** (`rewrite` of `tests/recipes.spec.ts`), not with `fill()` on
  `.cm-content`: in WebKit that changes nothing.
- **After Run alone there are no diagnostics** where the language server has a worker of its own
  (D178): click into the code, or call `activate()`, first.
- **The gate runs the browser tests side by side** (`modules/dev/e2e.nix`, D146): one preparation,
  then a check per run, each in its own sandbox with one worker: Chromium in shards
  (`--shard=<i>/<n>`), Firefox, WebKit, the specs that name `E2E_CONSUMER` or `E2E_FRAMEWORKS`
  (`e2e-sites`), those that import `packages/remote` (`e2e-remote`) and the recipes of `docs/` (`e2e-docs`). A spec lands in its run
  by what it names and imports. A skip for a missing input names its variable in its reason
  (`no consuming site (E2E_CONSUMER)`); the gate fails on such a skip (`tests/missing-inputs.ts`).
  To repeat a part, build that check (`nix build .#checks.x86_64-linux.e2e-chromium-2 -L`): `e2e --shard`
  splits another set of specs and does not give the same part. While you mend it, run the one spec
  (`e2e --project=chromium <spec>`). No `retries`: a spec that fails under the gate's load is fixed at its cause; a new file a spec
  reads goes into the runs' sources.
- **Containment's tables and goldens are never edited** to make a test pass
  (`.claude/rules/sandbox.md`).
- `mutate [files]` (StrykerJS) shows whether a test change lost a fault the suite caught.
- **A spec's own page keeps the server's headers:** serve it with `servePage` of `tests/sites.ts`
  (its sheets and scripts as files, `serveFile`), never `route.fulfill` with a bare body, so it runs
  under the built pages' policy. A page that tests a policy of its own sets it in `headers`; a page
  on the no-headers server (`NONE`) or a hostile frame is served bare. Either says why beside it.
- **A spec opens its pages with `openPage`** of `tests/sites.ts`, not `page.goto` (a lint rule,
  `biome-plugins/no-bare-goto.grit`): WebKit on a loaded machine loses a navigation to a page with
  `Cross-Origin-Opener-Policy`, and the test hangs. A test of the navigation itself says so in a
  `biome-ignore`. `page.reload()` has no such fault: a page that
  comes again with the same header stays in its process. A share link is `shareLink(id, code)`, built
  in the test.
- **A row of `docs/browsers.md`** is measured in the three browsers (`e2e` runs a test tagged
  `@cross-browser` in all three), with its date, and names the test or the page that shows it. A claim from
  memory or from a changelog does not go there.
