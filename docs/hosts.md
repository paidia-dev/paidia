# Hosts

A built playgrounds directory holds no base and no host's syntax. You say where it is served
and for which host, and the `paidia` command of `@paidia/core`
([frameworks.md](frameworks.md#the-npm-packages)) renders the response headers it needs
(docs/plan.md D68). Why headers at all: the sandbox frames must carry a policy of their own
(`frame/<policy>/`, one each), and the page's policy must not replace it.

```sh
paidia headers dist/paidia --base /paidia/ --for cloudflare
paidia verify dist --base /paidia/ --host cloudflare
```

`headers --for` is `cloudflare`, `netlify`, `nginx`, `caddy` or `json` (path, name and value of each
header, for a server framework's own settings: [sites.md](sites.md)); `verify --host` also takes
`none`, a host that sends no headers (below). `verify` reads the site as the host would serve it and
fails on a frame with no policy or two, a frame document that is not the framework's (not named by
its content, another script or element, another kind's policy), a page policy that does not allow
the page sources `headers.json` lists (`frame-src 'self'`, `connect-src 'self'`, `script-src
'self'`, `img-src blob:`) or that limits no frame, a missing blob, an `index.json` path that leaves
its directory, and a rule the host would refuse (too many, too long, the reserved header name, or a
pattern the host does not take: a second `*` on Cloudflare; on Netlify a `:name` that does not start
its segment, or one with a `*` in the same segment). A page with a playground limits its frames when
one of its policies (from `_headers` or its meta element) has `frame-src`, else `child-src`, else
`default-src`, with no source that allows any host: not `*`, a scheme alone (`https:`) or a host `*`
(`https://*`). Without that the page loses the second guard behind each frame's own policy (below),
and `verify` names the page. For nginx and Caddy, whose page headers are the site's own
configuration, it reads only the meta elements and warns instead; `--online` reads those headers
too. Each policy counts alone (two rules at a path are two policies), and a meta policy only in the
head and not `Content-Security-Policy-Report-Only`. A page is one with a playground when its HTML
shows `<paidia-playground>`, `<paidia-output>` or a code block `upgrade()` turns into one; a page
whose elements only a script makes is not checked. `paidia --help` and [cli.md](cli.md) list every
command and option. The Astro integration and `checks.playgrounds-site` run it for you.

`verify` reads a site's `_headers` with the matcher `paidia serve` uses, as Cloudflare and Netlify
do: `*` stands for any characters, `/` too, and `:name` for one path segment; a header's name counts
whatever its case. Only a site's `_headers` holds those forms: `paidia serve` serves `headers.json`,
which holds neither. Where several rules match one path, `verify` runs them in the host's order
([Cloudflare and Netlify](#cloudflare-and-netlify)). Without `--online`, it skips every rule of
`_headers` whose pattern names a host (`https://…`), also one that your host applies.

`headers.json` holds only what the build writes; every command and integration that reads it
refuses anything else, naming the rule and the field. A pattern is a path in the directory
(letters, digits and `-._~@+` between slashes, no `.` or `..` segment, `*` only at the end,
which every host reads alike), and no two match one path; a header name is letters, digits and
`-`, once in a rule whatever its case; a value is printable ASCII and tabs; a frame's rule is at
`frame/<policy>/*` and the embed page's at `embed/*`, each setting a `Content-Security-Policy`
without `frame-ancestors`; `page` asks for what `pageAdditions` writes. A directory may come
from elsewhere (a store path, a package), and each host's file takes these strings as they are.
`verify` also holds each frame's and the embed page's served policy to the one the build gives
it, on every host that sends headers, whatever `headers.json` says.

Two options change what the frames' headers say:

- `--frame-ancestors '<sources>'` sets who may embed a frame (default `'self'`). In a directory
  with the framed embed's page (`embed/`), the page's ancestors are added to every frame document
  of the directory: `*`, which overrides this list, unless `--embed-ancestors` is given
  ([framed-embed.md](framed-embed.md#headers)).
- `--x-frame-options keep|detach`: `keep` (default) leaves the site's own
  `X-Frame-Options` on the frames, which refuses a frame embedded from another origin;
  `detach` removes it there, so `frame-ancestors` decides.

### The live site

`verify` reads files. A CDN or a proxy in front of the host can drop a header, send it twice, add
one, or rewrite the HTML, and none of that is in a file. After a deploy, ask the site:

```sh
paidia verify dist --base /paidia/ --host cloudflare --online https://example.org
```

The same checks then read the headers the server answers, not the header file's. A site whose
headers are set elsewhere (a server framework's settings) needs no header file for this. `verify`
asks for:

- `index.json`, each frame document at its path with and without `.html`, and the framed embed's page.
  Each must be the one in `dist`, byte for byte: otherwise another version is live, or something
  rewrites it. One `<script>` added to a document is only a warning
  ([Cloudflare](#cloudflare-and-netlify)). The documents must be sent as `text/html` and not as a
  download, as some object stores send them: a browser then shows no frame.
- Each page of `dist` that holds a playground.
- One path that no site has, `paidia-verify-no-such-page`. A host may answer it with your home page; a
  page that gets the same answer, scripts aside, is not live.

It only reads: `GET` requests with no cookie, four at a time, and all to the origin you give. A
redirect to another origin is a failure and is not followed, so give the origin your readers see. Of
an address it prints the origin and the path: a query, a fragment or a user name may hold a token.

Nothing the server does holds it up. A request ends after 20 seconds and the whole run after 10
minutes; the finding then names what was not read. An answer is read, as it is unpacked, up to
64 KiB past the size of the file in `dist`, a page up to 25 MiB.

`lib.checkSite` and `checks.playgrounds-site` have no such option: a build has no network.

## Files from a CDN

A page with no build adds an import map and one script
([sites.md](sites.md#from-a-cdn-with-no-build)). The files come from a CDN that mirrors npm, from
the package's `cdn/mapped/`; each is checked by hash.

**The import map.** The modules of `cdn/mapped/` import each other by a bare specifier,
`@paidia/core/cdn/mapped/<file>`, and the page's import map resolves it to the package's address on
the CDN:

```html
<script type="importmap">{"imports":{"@paidia/core/":"https://cdn.jsdelivr.net/npm/@paidia/core@1.0.0/"}}</script>
```

Put it in `<head>`, before the first module script. The loader (`embed.js`, `defineFrom()`) loads
each module as a script with its `integrity` from the pinned table, imports before importers, so a
module's imports are the checked modules whatever address a CDN answered it from: a redirect runs
no other bytes. Without the map, or with a map that sends the prefix or a file elsewhere (a scope
for it included), the loader refuses and names the line to add. `cdn/element/` imports by relative
specifiers, for a page that serves the files from its own origin; the loader refuses its table.

**Never preload or import a chunk URL yourself.** The browser keeps one module per URL and
answers a later request for it without looking at `integrity`, so a chunk loaded first by a
`<link rel="modulepreload">` or an `import()` of the page's would run unchecked. The loader
refuses to start when it finds a `modulepreload` of a listed chunk without the table's
`integrity`, and writes no preload itself. With a loader on the page, a lazy import of a URL that
no chunk table lists is refused unless it is on the page's own origin. `defineFrom()` loads from
the directory `chunks.json` came from after redirects, and the map must name that directory.

What the page's policy needs:

```sh
paidia headers --importmap https://cdn.jsdelivr.net/npm/@paidia/core@1.0.0/ \
  --cdn https://cdn.jsdelivr.net/npm/@paidia/core@1.0.0/ \
  --cdn https://cdn.jsdelivr.net/npm/@scope/language@1.0.0/
```

prints the import map in one spelling, then `script-src` (with the map's `'sha256-…'`: an inline
map is an inline script) and `connect-src` lines for those prefixes (`connect-src` for `chunks.json`
and the languages' files; `--connect` replaces the prefixes in it: give them again with `wss://…`
for a remote the site operates; `--styles` for a theme preset linked from the CDN,
`--served-frames` for `frame-src 'self'`). Copy the map as printed: another spelling has another
hash. Never `'unsafe-eval'`, `'wasm-unsafe-eval'` or `blob:`, and no `worker-src`. Under host mode
`none` put the same in a `<meta>` first in `<head>`.

A page with an import map of its own adds the `@paidia/core/` entry to that map, not a second map
(Firefox before 162 and Safari before 18.4 take only the first), and lists the `'sha256-…'` of the
merged text in `script-src`.

**`Integrity-Policy`** (a response header that blocks scripts loaded without integrity metadata)
is neither needed nor sent: the map closes the redirect case on every host, with headers or none. A
site may send it for its own scripts. Safari 26 blocks a module the import map resolves under it,
even one the map gives `integrity` (WebKit bug 326340, read 2026-12-17).

### Enforcing Trusted Types

```sh
paidia headers --trusted-types
paidia headers --cdn https://cdn.jsdelivr.net/npm/@paidia/core@1.0.0/ --trusted-types
```

adds `require-trusted-types-for 'script'` and `trusted-types paidia paidia-loader` to the page's
policy (the second form with the CDN's lines). Every other script on the page must then pass
typed values to the DOM's sinks, or list its own policy after `paidia-loader`. An inline frame
inherits the page's policy and its worker cannot start under it: serve the frames
(`--served-frames`, `paidia frames`, `configure({ frames })`). The frame documents keep their own
policy, which the directory's headers set; nothing there changes. See docs/sandbox.md, "Trusted
Types".

A page that lists origins for its programs (`sandbox.network`, docs/sandbox.md) adds them to the
frames' `connect-src`. If the site serves the frames, `paidia site --network <origin>` writes
frames for the list under `frame/network/<kind>/` (the default's stay, for code from links),
with header rules `network/wasm`, `network/eval` and `network/plain`; `paidia verify` checks
that each carries exactly the recorded list and no `*`. If a CDN serves them, pass the list to
`paidia headers --cdn … --network <origin>` and make the inline frames from it. `paidia frames
<dir> --network <origin>` writes just the documents.

**The sandbox frame.** No CDN can be relied on to serve a frame document: jsDelivr serves `.html`
as `text/plain`, and a CDN may add a policy that forbids scripts. So `configure({ frames })`
chooses (`data-frames` on the embed's script takes `inline` or `auto` only):

| `frames` | The frame document | Works when |
|---|---|---|
| `"inline"` | `srcdoc` of `<iframe sandbox="allow-scripts">`, its text fetched from the CDN with its hash | the page's policy does not restrict scripts or `default-src`: an inline frame inherits it |
| a URL | `<url><policy>/<hash>.html`: a copy that the site serves (`paidia frames <dir>`) or a frame host serves as `text/html`; set by the site's own script, never an attribute (with no build: `defineFrom()`, then `configure({ frames })`) | always; the page's policy adds `frame-src 'self'` (or the host) |
| `"auto"` (default) | the URL form when the elements' own directory is on the page's own origin, else inline; with no pinned text, the error `frame-blocked` | |

The frame documents are always the elements' own: those of the default base (the built directory
beside the elements, `configure({ base })` or the first of `sources`), the copies `frames` names,
or the text `embed.js` and `defineFrom()` pin. They and the elements are of one release: a base built
by another is not supported, and the page does not compare the two. A language package's
`index.json` never chooses them, so a package from a third party, or from a `base` attribute, runs
in your frames. A page never opens a frame document from another origin by URL unless `frames` names
that host: it cannot check it, since a fetch and the frame's own request are two requests.

**The embed's own tag.** `embed.js` reads its `data-*` only when exactly one script in the
document loads it and that script is in `<head>`. A second tag with its `src`, or its tag in
`<body>`, configures nothing and logs why: content placed in a page (Markdown, a comment) can add
a tag to the body, never to the head. `data-sources` resolve against the page's address, never a
`<base>` element's.

A frame is never assumed to work inline: it must say `listening` within two seconds, else it is
removed and the error `frame-policy` names the two fixes and prints this command. `about:srcdoc`
is not blocked by `frame-src`. A frame document opened as a page does nothing: it runs only with
an opaque origin and a parent. A renderer runs in a frame nested in the renderer frame, whose own
policy refuses every navigation of it (a `location` a package's renderer sets, a meta refresh or a
link the reader clicks in `text/html`, at the default and for foreign code alike), so it reaches no
host whatever the page's policy; the page also removes a renderer frame that loads a second
document. The page's `frame-src` (or `child-src` or `default-src`) is a second guard for every
frame on it: keep it.

Frame documents are also sent with a `Permissions-Policy` that denies each browser feature it
names (`DENY_ALL_FEATURES` in `packages/headers/index.ts`; docs/sandbox.md, docs/plan.md D105);
a host with no headers does without it. The frame reports its own policy in `listening`, and a frame whose policy is not the page's expectation is refused
(`sandbox-mismatch`). What the sandbox holds, and the setting, is in [sandbox.md](sandbox.md).

`paidia site <out> node_modules/@scope/language …` builds a playgrounds directory from npm
language packages (a package's `cdn/` is a one-package built directory; `lib.mkLanguageNpm`
makes it) with the framework's frames and elements; `paidia frames <dir>` copies the frame
documents alone.

## Cloudflare and Netlify

Both read a `_headers` file in the published directory: `headers/_headers`, or the file the
integration appends to the site's. Put the frames' rules after the site's `/*` rule: they take the
site's policy away and set their own. A second strict policy on a frame document stops the frame.

Every rule that matches a path counts, and each host combines them in its own way (D190):

| Host | Order of the rules | A header two rules set | `! Name` | Two blocks with one pattern |
|---|---|---|---|---|
| Cloudflare Workers static assets | by the bytes of their patterns, wherever they stand: `/*`, then `/paidia/…`, then a pattern that names a host | both values, joined by a comma | takes away what the rules before it set | one rule, which takes away first and sets then |
| Cloudflare Pages | as they stand in the file | both values, joined by a comma | the same | the last one alone |
| Netlify | as they stand in the file | the later value | does nothing | both |

- **On Cloudflare** `verify` reads the file both ways, and it must be right in both. Where the two send
  different headers it warns, and a finding names the product (`on Cloudflare Workers`). Rules in the
  order of their patterns, each pattern once, are read alike.
- **A base with `%`** (`/%C3%A9t%C3%A9/`) sorts before `/*`, so on Workers the site's `/*` runs last and its
  policy joins the frames'. `verify` fails it: serve the playgrounds under a path of ASCII letters.
- **A site's policy belongs in a rule for paths** (`/*`), not in one that names a host
  (`https://example.org/*`): on Workers that one runs after the frames' rules.
- **On Netlify nothing takes a header off a path.** The frames' own policy takes the place of the site's, but
  a site's `Cross-Origin-Embedder-Policy`, `Document-Isolation-Policy` or `X-Frame-Options` stays on the
  frames. `verify` fails a frame with one of the first two: set them by rules that do not match the
  playgrounds, or put a rule for `/paidia/frame/*` with `Cross-Origin-Embedder-Policy: unsafe-none`
  before the rendered rules (with the framed embed's page, one for `/paidia/embed/*` too).
  Netlify's page on headers does not say how rules combine (its open-source parser and `netlify dev`
  do), so run `paidia verify --host netlify --online <origin>` after a deploy ([above](#the-live-site)).

Cloudflare Workers static assets refuse a file over 25 MiB; the build splits files over 16 MiB
(protocol §1).

On Cloudflare, **one console error per page** appears under a strict policy: Cloudflare's bot
detection injects an inline script, which `script-src 'self'` refuses. Nothing breaks. To
remove it, turn off JavaScript detections: Security, Settings, then the edit icon for
"JS detections" (not possible with Bot Fight Mode). A nonce in a `<meta>` policy does not
help; Cloudflare reads only the header. Where the script is also in a frame document or the framed
embed's page, the document's own policy refuses it and the playground runs. `verify --online` then
warns once and names the documents. The warning ends when the script is off: for the playgrounds
directory alone where your host can leave out a path, or for the site. What else changes a document
is a failure.

## nginx

`headers/nginx.conf` has one `location` per rule (each frame policy, `blobs/`, `packages/`,
`index.json`, `element/`); include it in the `server` block that serves the directory. With `precompress = true` it serves `<file>.br` (ngx_brotli). nginx reads `$` in a
header value as a variable and has no escape for it, so `paidia headers --for nginx` refuses a
value that holds one.

## Caddy

`headers/Caddyfile` is a snippet for the site block. A header that it removes from the frames (`header
@paidia0 -Cross-Origin-Embedder-Policy`) is gone whether the site's own `header` or a server behind
`reverse_proxy` set it. Each value is written so Caddy sends it as it is
(quoted, `"` escaped); `--for caddy` refuses a value with `{` or `}` (a placeholder, which no
escape keeps out of a header value) or with a backslash before a quote or at its end.

## Hosts without headers (GitHub Pages)

A host that cannot send response headers (GitHub Pages, an object bucket, a file server) uses
`host: "none"` (Astro integration; also `paidia verify --host none`, and `host = "none"`
for `lib.checkSite` and `paidia.host`). Nothing is written to `_headers`, and `verify`
does not look for headers. The sandbox still holds; a few protections are lost.

What `host: "none"` checks instead, besides the directory itself (index, manifests, blobs,
frames):

- **Each page that holds a playground carries its policy as a `<meta
  http-equiv="Content-Security-Policy">`** that is the first element of its `<head>` (a
  `<meta charset>` may come before it). A meta policy governs only what follows it. It allows
  the same page sources as a header policy (`frame-src 'self'`, `connect-src 'self'`,
  `script-src 'self'`, `img-src blob:`). It may not carry
  `frame-ancestors`, `report-uri`, `report-to` or `sandbox`: a meta policy ignores them, so
  `verify` fails a page that lists one.
- **Each frame document has its own meta policy** as the first element of its `<head>`, with
  `default-src 'none'` and no network source. This is checked for every host.

What holds with no headers:

- The frames keep their own meta policy (`documentFor` in `packages/frame/build.ts`) and the
  iframe's `sandbox` attribute keeps them on an opaque origin with no network. A `blob:` worker under the meta policy reaches no network in Chromium, Firefox and
  WebKit (docs/plan.md D6 and O3; `tests/sandbox.spec.ts` runs with no headers).

What is lost:

- `frame-ancestors` and `sandbox` sent as headers. Another site could embed a frame page and
  run code in it under your origin, without the `sandbox` attribute. That code has no network
  (the meta policy) and can reach only what the origin's storage holds (`browserStorage()` in
  `packages/core/storage.ts` uses IndexedDB). The frame takes messages only from its parent
  window (`event.source`, `packages/frame/frame.ts`), so only the page that embeds it can talk
  to it: the code that runs is the embedder's own.
- The page's policy is a meta tag: no `frame-ancestors`, so your pages can be framed by
  others, and no `report-to`. The framed embed's page (`--embed-page`) can be framed by any site
  too: `--embed-ancestors` needs headers ([framed-embed.md](framed-embed.md#headers)).
- Caching falls to the host's default (GitHub Pages: 10 minutes), where the headers
  would mark the content-addressed files `immutable`. The files are named by hash, so a stale
  copy is never wrong, only fetched again.

On GitHub Pages deployed from a branch, put an empty `.nojekyll` file in the published
directory, or Jekyll drops the files and directories that start with `_` (Astro's `_astro/`).
A deploy from a workflow does not need it. The directory's own files are served as they are:
`.wasm` as `application/wasm`.

```ts
// astro.config.ts
integrations: [paidia({ dir: process.env.PLAYGROUNDS, host: "none" })],
```

For a site on Astro with `security.csp`, the policy is already a meta element at the start of
the head; add `frame-src 'self'`, `connect-src 'self'` and `img-src blob:` to its `directives`
and `'self'` to `scriptDirective.resources`.

## Threads

A directory with a package that has a threaded build also holds `frame/threads/`
([sandbox.md](sandbox.md#threads)). The rendered rules send those documents, and no other file,
`Document-Isolation-Policy: isolate-and-require-corp`, `Cross-Origin-Embedder-Policy: require-corp`
and `Cross-Origin-Resource-Policy: cross-origin`. There is nothing to set up. On a host without headers
the package's next variant runs; for a site that says `variants: { … : "threads" }`
([sites.md](sites.md#which-variant-runs)) none does, and the reader sees that the language cannot run here.
`verify` fails a package whose every variant needs threads where the host sends no headers, or the
directory was built with `--threads off` or with a `--network` list, beside which no isolated frame is
made. Where the workers that serve its outputs also declare a remote it gets a warning.

Firefox and WebKit run threads only on a page that your site isolates whole, which the elements find
out by themselves: send the page `Cross-Origin-Opener-Policy: same-origin` and
`Cross-Origin-Embedder-Policy: require-corp`. Isolate only the pages that need threads: ordinary playgrounds
keep working on the others. It costs that page:

- Its own process, perhaps: there Firefox and WebKit may run the threads beside the page, with a
  precise clock ([sandbox.md](sandbox.md#threads)). A site that shows strangers' Markdown sets
  `threads: "off"`.
- Every frame but the one for threads, served or inline: variants that need no threads, foreign code
  and what a renderer draws (HTML output too) do not run there, and the error says why. Otherwise
  Firefox and WebKit could give every program shared memory. A run on a remote goes on.
- The [framed embed](framed-embed.md): it runs nothing on such a page.
- Files from another origin without `Cross-Origin-Resource-Policy: cross-origin` or CORS, and frames
  from another site (a video, a payment form) without `Cross-Origin-Embedder-Policy`.
- `window.opener` between it and windows of another origin: sign-in popups may stop working.

`verify` fails a page whose code cannot run:

- one sent `Cross-Origin-Embedder-Policy` without `Cross-Origin-Opener-Policy: same-origin`: it is not
  isolated, and still loads no frame but the one for threads;
- one isolated whole, in a directory with no frame for threads.

Each is a warning where a remote may run every language that the page's HTML names (any of the
directory, where it names none), and on a page that holds only `<paidia-output>`s (text items show
there, HTML items do not). So is a `Cross-Origin-Embedder-Policy` that no browser reads, as two rules
that both set it make (`require-corp, require-corp`): the page is not isolated, and its frames load. `unsafe-none` is what a browser does without the header, so `verify` takes it as not
sent, on a frame too. With `--online` it also fails a page that your `_headers` isolates and the
server does not.

The rendered rules also take the site's `Cross-Origin-Embedder-Policy` and
`Document-Isolation-Policy` off the frame documents and off the framed embed's page (`embed/`),
which with either would load no frame. `verify` fails a frame or that page served with one of them.
The rules cannot take away what is added after them: by an edge function or a proxy in front, nginx's
`add_header_inherit merge`, or a deferred `header` in a Caddy `route` around the snippet (`verify
--online` finds it). Leave the directory's `frame/` and `embed/` out of each, or `frame/threads/` may
get a header twice and not load.

## A remote behind the proxy

The page's policy needs the remote's address in `connect-src` (`connect-src 'self'
wss://run.example.org`; a page on a CDN gives it with `paidia headers --cdn <url>… --connect <url>…
--connect wss://run.example.org`, as `--connect` replaces the CDN's prefixes); under host mode
`none` the same goes in the `<meta>` policy. Only the page connects: the frame's
and the workers' policies never list it.

A site that runs engines on a remote (`docs/remote.md`) proxies one path to it. The rules
for every host: upgrade the WebSocket, **drop `Cookie`**, set `X-Forwarded-For` to the client's
address as the proxy saw it (never what the client sent), do not buffer, and time out reads only
after more than the remote's 25 s ping. List the proxy in the remote's `--trusted-proxy`.

nginx:

```nginx
location /remote/ {
  proxy_pass http://127.0.0.1:8081/;
  proxy_http_version 1.1;
  proxy_set_header Upgrade $http_upgrade;
  proxy_set_header Connection "upgrade";
  proxy_set_header Host $host;
  proxy_set_header Cookie "";
  proxy_set_header X-Forwarded-For $remote_addr;
  proxy_buffering off;
  proxy_read_timeout 120s;
  proxy_send_timeout 120s;
}
```

Caddy, which upgrades WebSockets by itself and sets `X-Forwarded-For` from the connection
(add `trusted_proxies` to the site's `servers` only when another proxy is in front of Caddy):

```caddyfile
handle_path /remote/* {
  reverse_proxy 127.0.0.1:8081 {
    header_up -Cookie
    flush_interval -1
    transport http {
      read_timeout 120s
    }
  }
}
```

Cloudflare and Netlify static hosting cannot run a remote: put it on a machine of your own
and give the page its `wss://` URL.

## Deploying

A visitor must never see an `index.json` that names a file the host does not have yet. Copy in
two steps:

1. Copy everything content-addressed: `blobs/`, `frame/`, `packages/` and `element/`. These
   names never change meaning, so a copy can run beside the live site.
2. Then copy `index.json`, `headers.json` and `headers/`, and the pages that use them.

The same order serves a rollback.
