# The sandbox

What a reader's program can and cannot do on your page, what the site's own code must know about
programs that come from elsewhere, and the `sandbox` setting (docs/plan.md D105). Read it before
you lower anything.

## The default

With nothing set, a program runs like this, in Chromium, Firefox and WebKit:

- **In a frame with no origin.** The engine's workers run in an
  `<iframe sandbox="allow-scripts">` (never `allow-same-origin`), served from the site or inline.
  The frame's origin is opaque: no cookies, no `localStorage`, no access to the page's DOM.
- **With no network.** The frame and its workers have a policy of `default-src 'none'`, sent
  as a header and written in the document. The world a program sees answers `fetch` only
  with the package's own files. A remote engine (docs/remote.md) is the one way code leaves
  the machine, and only on a control that names the host.
- **Only when the reader acts.** Nothing runs on load, from a link or from storage: the reader
  presses Run.
- **With every message checked.** Both sides validate what the other sends, and output is
  text, never markup. Renderers and `text/html` output run in a sandboxed frame of their own.
- **With no browser feature.** Frame documents are served with a `Permissions-Policy` that
  denies every feature the browsers document (camera, microphone, geolocation, `sync-xhr`,
  payment and the rest). A host that sends no headers (docs/hosts.md) loses this header and
  keeps the rest.
- **Checked against what it says.** The frame reports its own policy when it starts, and the
  page refuses a frame whose policy is not the one it expects (error `sandbox-mismatch`).

None of this needs configuration, and none of it changes by itself: the default is fixed by tests
(`tests/packages/escape/expected/frame.json`, and `checks.sandbox-default`, which holds the
default build's frame documents and header files to stored copies).

## Programs from elsewhere

A program can reach a page from a share link (`share`), from another user's stored entry
(`openKey`), from a collaborator's change (`applyChanges`) and from `embed.html`. Each
playground records where its code came from, and the snapshot says it (`provenance`):

| `provenance` | The code is |
|---|---|
| `page` | the page's: an attribute, a template, a `<pre>`, `code` set by the site's script |
| `reader` | the reader's: typed over the page's code, or stored by the reader |
| `foreign` | from a link, another user, a collaborator or `embed.html` |

Foreign stays foreign until `reset()`, the site's own `code`, or the reader's edit.

**Your script's `run()` does not run foreign code.** `run()` is the host's call, not the
reader's, and a page that ran it on load would run a stranger's link without anyone pressing
anything. So a host `run()` of foreign code is refused with the error `foreign-code` until
the reader has run that same code. A reader's Run works as always. Code you set yourself, and
code the reader typed, runs from your script as before.

## The `sandbox` setting

```ts
import { configure } from "paidia/element/define";

configure({ sandbox: { consent: "ask" } });
```

`configure({ sandbox })` is the only place the setting is read, and it is read from your own
script only. A fence, a `data-pg-*` attribute, an element attribute, `upgrade()`, `embed.js`'s
`data-*`, `index.json`, a package's manifest, a message, the URL and stored data cannot set or
change it: a page that shows other people's Markdown or merges third parties' indexes could
otherwise lower its own sandbox. The call is validated (a bad value is a `TypeError` naming it)
and frozen when the first engine starts: a later call that changes it throws `sandbox-frozen`.

Today the setting holds one key:

| Key | Values | Does |
|---|---|---|
| `consent` | `"ask"` (default), `"site"` | `"site"`: your page, not the reader, consents to sending code to a remote engine (docs/remote.md). Was `configure({ consent })`. |

`?pg-lsp=session` in the page's URL no longer chooses the language-server client: call
`configure({ lsp: "session" })`.

## Planned levels, not usable yet

The design is in docs/plan.md D105. A site will be able to choose where programs run, with
switches beside it. None of this is built: `configure` refuses `level`, `network` and
`autorun` today, and each needs your decision to be built and its own tests in three browsers.

| `level` | Programs run | Costs |
|---|---|---|
| `cross-site` | as the default, in a frame served from a second site of yours | a second domain (not a subdomain), no inline frame |
| `frame` (default) | the default | nothing |
| `page-origin` | in workers on your own origin, no frame | the origin's browser storage is theirs; a host that sends headers; use only on pages whose code is all yours |

| Switch | Does | Warning |
|---|---|---|
| `network` | lists the origins programs may reach | Programs can send anything they see, and load and run code, from the hosts you list: list only hosts you trust to serve code; never one that acts on cookies; never answer `Access-Control-Allow-Origin: null`. |
| `autorun` | your page's own code runs once when shown | Each program downloads its engine, often megabytes, and uses the reader's processor. Code from a link, from storage or typed never runs by itself. |
| `renderers` | `"built-in"` shows a package's renderer output as its text alternative | Closes the WebKit leak under "Residual risks"; package renderers (charts, custom views) do not draw. |

At every level, code from a link or another user runs at the default, with no network, and the
site's `run()` of it waits for the reader. No level uses `allow-same-origin`.

## What the default does not close

- **Programs read each other's text.** One engine serves every playground of a language and
  scope on a page, so a program can read the other playgrounds' text in that engine. It cannot
  send it anywhere.
- **Your policy.** The page's own policy is yours: never add `'unsafe-eval'` or
  `'wasm-unsafe-eval'` to it; the frame's alone has them.

## Residual risks

- **WebKit and `<link rel=preconnect>`.** A package's own renderer draws into a document, and in
  WebKit that document opens a TCP connection for a `<link rel=preconnect>` it contains. No
  header or meta tag stops it. What can leak is a host name (an address the connection goes to),
  not data. WebRTC is closed (the frame removes its constructors), and the policy refuses
  nested frames, windows and requests. The built-in HTML renderer drops `<link>`, so only
  package renderers are open to it.
- **The switch that closes it is planned.** A site will set `sandbox.renderers: "built-in"`:
  package renderers then show their text alternative instead. It is not built yet (D105,
  wave 2). Until then, a page that cannot accept the leak uses no third-party language
  package, or pins the ones it uses (`integrity`).
