# Hosts

For whoever serves a site with playgrounds. A host has two things to send: the site's pages with a
policy that lets a playground work, and the playgrounds directory (`dist/paidia` below, built as in
[building.md](building.md)) with headers of its own, since each sandbox frame carries a policy that
the page's must not replace.

The directory holds those headers as data (`headers.json`), with no host's syntax. The `paidia`
command of `@paidia/core` ([frameworks.md](frameworks.md#the-npm-packages)) writes them for your
host and checks the built site:

```sh
paidia headers dist/paidia --base /paidia/ --host cloudflare >> dist/_headers
paidia verify dist --base /paidia/ --host cloudflare
```

`--base` is the URL path that the directory is served under. Without `--base`, `paidia verify dist/paidia`
checks the directory's own files alone. The hosts:

| Host | `--host` | Where the headers go |
|---|---|---|
| [Cloudflare, Netlify](#cloudflare-and-netlify) | `cloudflare`, `netlify` | `_headers` of the site |
| [nginx](#nginx) | `nginx` | a file that the `server` block includes |
| [Caddy](#caddy) | `caddy` | a file that the site block imports |
| [Apache](#apache) | `apache` | `.htaccess` in the directory |
| [GitHub Pages, a bucket, a plain file server](#hosts-without-headers-github-pages) | `none` | nowhere |
| a server framework | `--json` in place of `--host` | the framework's own settings ([sites.md](sites.md#server-frameworks-and-headers)) |

The Astro integration, the Vite plugin and the Nix module write and check them for you
([frameworks.md](frameworks.md), [building.md](building.md)).

To look at a directory with its headers on your own machine, run `paidia serve dist/paidia`. It
listens on `127.0.0.1` alone; `--listen 0.0.0.0:8080` opens it to every network the machine is on.

## The page's policy

A page with a playground needs at least this `Content-Security-Policy`:

```text
script-src 'self'; style-src 'self'; connect-src 'self'; frame-src 'self'; img-src 'self' blob:
```

`paidia headers` prints the same line as a comment at the top of each host's file. Merge it into
the policy your site has. What each part is for:

| Part | For |
|---|---|
| `script-src 'self'` | the elements' scripts in `element/` and `chunks/`. Never `'unsafe-eval'` or `'wasm-unsafe-eval'`: engines run in the frames, under the frames' own policy |
| `style-src 'self'` | the sheets a page links (`element/static.css`, a theme). The elements need no `'unsafe-inline'` |
| `connect-src 'self'` | `index.json` and the languages' files, which the page fetches. A page that uses a remote adds its address ([below](#a-remote-behind-the-proxy)) |
| `frame-src 'self'` | the sandbox frames. It is also a second guard behind each frame's own policy, since it limits where a frame can go: name no `*` and no scheme alone (`https:`) |
| `img-src blob:` | the images a program draws. `'self'` is for your own |

A page that loads the elements from another origin needs other lines
([cdn.md](cdn.md#the-pages-policy)).

## Cloudflare and Netlify

Both read a `_headers` file at the top of the published directory. Write the site's own rule there
first, then append the directory's, once for each build:

```text
/*
  Content-Security-Policy: script-src 'self'; style-src 'self'; connect-src 'self'; frame-src 'self'; img-src 'self' blob:
```

```sh
paidia headers dist/paidia --base /paidia/ --host cloudflare >> dist/_headers   # or netlify
paidia verify dist --base /paidia/ --host cloudflare
```

The frames' rules stand after `/*` because they take the site's policy away and set their own. A
second strict policy on a frame document stops the frame.

Every rule that matches a path counts, and each host combines them in its own way:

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
- **A `Connection-Allowlist` of your own, sent on every path,** does not reach the renderer frame, which is sent `()` in
  its place. It stays on the frames that run programs, so it must also name the hosts you list under
  `sandbox.network` ([sandbox.md](sandbox.md#network)). On Cloudflare you can take it off them instead, by a rule
  between your own and the directory's:

  ```text
  /paidia/frame/*
    ! Connection-Allowlist
  ```

- **On Netlify nothing takes a header off a path**; a later rule's value takes the place of the site's. So the
  rendered rules send the frames `Cross-Origin-Embedder-Policy: unsafe-none` and
  `Document-Isolation-Policy: none`, which say what a browser does without the two headers. `X-Frame-Options` has no
  such value: the site's stays on the frames, with `--x-frame-options detach` too.
  Netlify's page on headers does not say how rules combine (its open-source parser and `netlify dev`
  do), so run `paidia verify --host netlify --online <origin>` after a deploy ([below](#the-live-site)).

Cloudflare Workers static assets refuse a file over 25 MiB; the build splits files over 16 MiB
([protocol.md](protocol.md#1-a-package)).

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

Write the rules into the directory, where `verify` looks for them (`paidia site --base` has done it
already):

```sh
mkdir -p dist/paidia/headers
paidia headers dist/paidia --base /paidia/ --host nginx > dist/paidia/headers/nginx.conf
paidia verify dist --base /paidia/ --host nginx
```

and include the file in the site's `server` block:

```nginx
server {
  # listen, server_name and the certificate, as your site has them
  root /srv/site;

  gzip on;
  gzip_types text/css text/javascript application/javascript application/json application/wasm;

  add_header Content-Security-Policy "script-src 'self'; style-src 'self'; connect-src 'self'; frame-src 'self'; img-src 'self' blob:" always;

  include /srv/site/paidia/headers/nginx.conf;
}
```

- **Compression is off in a plain nginx**, and `gzip on` alone compresses only HTML. Without the
  `gzip_types` line a reader downloads far more than the Run button says.
- **Files compressed once.** `paidia site --precompress` (Nix: `precompress = true`) writes a `.gz` and a
  `.br` beside each file, and the rendered rules then send the `.gz` (`gzip_static`, which the
  packages of nginx.org and the distributions have). The size on the Run button counts brotli: with
  `.gz` a reader downloads somewhat more (Python: 6.4 MB for 5.5 MB). With the module ngx_brotli, put
  `brotli_static on;` in the `server` block to send the `.br`.
- **A `location` of your own that has an `add_header`** inherits none from the `server` block: give it the
  page's policy again.
- **What keeps readers out** (`deny`, `auth_basic`, `auth_request`) stands in the `server` block. Inside
  `location /` it leaves the directory open to everybody: the rules have locations of their own for it.
- `paidia headers --host nginx` refuses a header value with `$`, which nginx reads as a variable and
  cannot escape.

## Caddy

```sh
mkdir -p dist/paidia/headers
paidia headers dist/paidia --base /paidia/ --host caddy > dist/paidia/headers/Caddyfile
paidia verify dist --base /paidia/ --host caddy
```

```caddyfile
example.org {
	root * /srv/site
	encode zstd gzip
	header Content-Security-Policy "script-src 'self'; style-src 'self'; connect-src 'self'; frame-src 'self'; img-src 'self' blob:"
	import /srv/site/paidia/headers/Caddyfile
	file_server
}
```

A header that the rules remove from the frames is gone whether the site's own `header` or a server
behind `reverse_proxy` set it. In a directory built with `--precompress` the rules send the `.br` or
`.gz` beside each file. `paidia headers --host caddy` refuses a header value with `{` or `}` (a
placeholder, which no escape keeps out of a value) or with a backslash before a quote or at its end.

**The last rule sends the directory's files and runs none.** A language package may hold a file whose name your
server runs: the examples of PHP end in `.php`. The rule is a `handle` for `/paidia/*`. Caddy asks it before a
`handle` with a shorter path or without a matcher, and before `handle_path`, `route`, `abort`, `error`, `respond`,
`reverse_proxy`, `php_fastcgi` and `file_server`, wherever the site block has them. It takes the files from the
folder that the site's `root` names, and a file that is not there is a 404.

**So it also answers before most of what keeps readers out.** `basic_auth` and `forward_auth` in the site block
itself come before it and hold. The lines named above do not, nor does a login inside one of them, such as a
`handle` or a `route`: everybody gets `/paidia/` until the site block has a `handle` of its own for the folder,
before the `import`:

```caddyfile
@denied not remote_ip 10.0.0.0/8
handle /paidia/* {
	abort @denied
	file_server
}
import /srv/site/paidia/headers/Caddyfile
```

- **Its path is the rule's**, copied as the last lines of the rendered file have it: a base with a `%` stands
  there decoded and in quotes. Of two with one path Caddy asks the one written first, so yours answers in the
  rule's place, and the rules' headers stay. After the `import`, with a shorter path (`/paidia*`, `/*`) or
  without a matcher, yours is not asked. Where the directory is the site's root, the rule's matcher names several
  paths: give yours the same.
- **It holds what keeps readers out, then `file_server`:** the site's `abort`, `respond` or `error` with its
  matcher, or its login. It must run no file.
- **In a directory built with `--precompress`**, `file_server` gets a block with the line `precompressed br gzip`.
- **Then ask as a reader who is kept out:** `curl -I https://example.org/paidia/index.json` must not answer 200.

**A directory that is not the folder `paidia/` under the site's `root`** needs such a `handle` too, or its files
are a 404:

```caddyfile
handle /paidia/* {
	route {
		# First what keeps readers out, if anything does.
		uri strip_prefix /paidia
		root * /srv/playgrounds
		file_server
	}
}
import /srv/playgrounds/headers/Caddyfile
```

For a directory on another server, `reverse_proxy` with that server's address stands in place of `root` and
`file_server`, and of `uri` too if that server has it under `/paidia/`. The `route` keeps the lines in the
order written. Without it Caddy takes `/paidia` off the address first, and a matcher, a login or a login server
that goes by `/paidia/` lets everybody in.

Other lines of a site that do not fit the rule:

| The site's configuration has | Change |
|---|---|
| the `import` inside a `route` or a `handle` | the `import` in the site block itself. In a `route`, a `php_fastcgi` written before it runs a package's file; in either, a `header` of the site that also removes a header takes the place of the frames' policy |
| `templates`, which runs what stands in `{{ }}` in any text or HTML file, the directory's too | `@site not path /paidia/*`, then `templates @site` |
| a `handle` of its own for such names (`*.php`) | add `not path /paidia/*` to its matcher |
| `root` only in the block of its `file_server` | `root * /srv/site` in the site block |
| `respond`, `error` or `hide` that keep a file of this directory from readers | `handle /paidia/<file> { error 404 }`, on lines of its own |

## Apache

```sh
paidia headers dist/paidia --base /paidia/ --host apache > dist/paidia/.htaccess
paidia verify dist --base /paidia/ --host apache
```

Apache reads the file by itself where the site allows it. Where it does not (`AllowOverride None`, its
default), Apache skips the file without a word, and `verify` sees that only on the
[live site](#the-live-site): run it with `--online` after the first deploy. The modules `headers`, `filter` and
`deflate` must be on (Debian: `a2enmod headers filter deflate`):

```apache
<Directory "/srv/site">
  Require all granted
  AllowOverride FileInfo
  Header always set Content-Security-Policy "script-src 'self'; style-src 'self'; connect-src 'self'; frame-src 'self'; img-src 'self' blob:"
  AddOutputFilterByType DEFLATE text/css text/javascript application/javascript application/json application/wasm
</Directory>
```

On shared hosting, where you cannot change this block, put its `Header` and `AddOutputFilterByType` lines
into an `.htaccess` at the top of the site. `--precompress` changes nothing for Apache.

Apache obeys an `.htaccess` in any directory. So the build takes no file from a language package whose
name begins with a dot, and `verify` fails a playgrounds directory that holds another one.

A language package may hold a file whose name your server runs: the examples of PHP end in `.php`. The
`.htaccess` begins with Apache's own file handler for the whole directory. So such a file is sent as the
text it is, whatever handler your site gives its name (`SetHandler`, `AddHandler`) and by whatever
address it is asked for, if the folder has several. A symbolic link from elsewhere on the site to a folder
inside the directory goes round the file: Apache reads the `.htaccess` files along the path it was asked for. Leave that block out where you copy the rules into the
site's configuration: there it would switch PHP off for the whole site.

A file in the directory cannot undo everything that a site's configuration says. Where yours has one of these, take
the directory out of it:

| The site's configuration has | Add |
|---|---|
| `ProxyPassMatch` for such names, as older setups of PHP-FPM do | `ProxyPassMatch "/paidia/" !` before it |
| `RewriteRule` for such names with the flag `H=`, or with `[P]` to PHP-FPM, in the host, a `<Directory>` or the site's `.htaccess` | `RewriteCond %{REQUEST_URI} !/paidia/` before it |
| `SetHandler` in an `<If>` that is in a `<Location>` or in another `<If>` | `&& %{REQUEST_URI} !~ m#/paidia/#` to the condition of the `<If>` |
| server-side includes by `AddOutputFilter INCLUDES` | `Options -Includes` in a `<Directory "/srv/site/paidia">` |

The first three go by the address. If the folder has another one without `/paidia/` in it (an `Alias`, a second host),
they do not help there: write that address in them too.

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
  the same sources as a header policy ([above](#the-pages-policy)). It may not carry
  `frame-ancestors`, `report-uri`, `report-to` or `sandbox`: a meta policy ignores them, so
  `verify` fails a page that lists one.
- **Each frame document has its own meta policy** as the first element of its `<head>`, with
  `default-src 'none'` and no network source. This is checked for every host.

What holds with no headers:

- The frames keep their own meta policy and the
  iframe's `sandbox` attribute keeps them on an opaque origin with no network. A `blob:` worker under the meta policy reaches no network in Chromium, Firefox and
  WebKit (tested with no headers).

What is lost:

- `frame-ancestors` and `sandbox` sent as headers. Another site could embed a frame page and
  run code in it under your origin, without the `sandbox` attribute. That code has no network
  (the meta policy) and can reach only what the origin's storage holds (`browserStorage()`
  uses IndexedDB). The frame takes messages only from its parent
  window (`event.source`), so only the page that embeds it can talk
  to it: the code that runs is the embedder's own.
- The renderer frame's `Connection-Allowlist: ()`. If you let packages' own renderers draw (`sandbox.renderers`), Chrome and
  Edge open a connection to the host of a navigation that such a renderer tries. For a prerender hint that it writes they
  send a whole request: to any server, and to yours with the reader's `SameSite=Lax` cookies
  ([sandbox.md](sandbox.md#residual-risks)).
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

On Astro, switch the policy on with `security: { csp: true }`, or with your own `directives` and
`scriptDirective`. Astro writes it as a meta element at the end of the head. The integration adds the
sources that playgrounds need, says in the build's log which, and moves the element, as it is, to the start
of the head on each page with a playground. On another generator write the element first yourself, or call
`policiesFirst("dist")` of `@paidia/core/build` after the build. Either leaves a page that is not UTF-8 as it is,
and names it. Astro's own code blocks (Shiki) color with `style` attributes, which that policy refuses:
highlight them with Prism, or with Shiki set to write classes.

## Deploying

A visitor must never get an `index.json` that names a file the host does not have yet, or a frame
document whose rule the server has not read. The names of most files hold a hash of their content, so a
new version puts them beside the old ones. Those whose name stays are listed in the directory's
`fixed-names.txt`, as `rsync` reads a list. Copy the hashed files first, then the rules, then the rest:

```sh
rsync -r --ignore-existing --exclude-from=dist/paidia/fixed-names.txt dist/paidia/ example.org:/srv/site/paidia/
rsync -r --checksum dist/paidia/headers example.org:/srv/site/paidia/
ssh example.org 'nginx -t && nginx -s reload'
rsync -r --checksum dist/ example.org:/srv/site/
```

- **The second and third line are for nginx and Caddy**, which read the rules when they start or reload (Caddy:
  `caddy reload --config <your Caddyfile>`). Leave both out for Apache, which reads `.htaccess` at each request.
- **Delete nothing that the version before still names**: a page opened before the deploy asks for those
  files when its reader presses Run. Remove old files in a later deploy. A reader whose page asks for one that is
  gone reads that the page may have changed, and to load it again.
- **A new version of the framework may change the frames' script**, and a rule names the one script its frames
  may run. A page opened before the server had the new rules must then be loaded again before it runs
  code, though its files are still there. Let the last line follow the reload at once: a page opened
  between them still gets the old `index.json`.
- **`--checksum`, and no `-a` or `-t`.** Files built by Nix all have the same time, so by time and size two
  versions of `index.json` can look alike, to `rsync` and in the `ETag` of a server.
- A rollback takes the same steps.

Cloudflare, Netlify and GitHub Pages publish a version at once, so there are no steps. The files of the
version before go with it: a page that was open then may have to be loaded again.

## A server of your own

A server in JavaScript can send the files and their headers itself. `@paidia/core/serve` serves a built directory:
`serveDirectory(dir, options)` gives a function from a `Request` to a `Response`, or to nothing for a path it does not
have, and `toNodeHandler()` makes that one for Node's `http`, Express or Connect.

```js
import { createServer } from "node:http";
import { serveDirectory, toNodeHandler } from "@paidia/core/serve";

const playgrounds = toNodeHandler(serveDirectory("dist/paidia", { base: "/paidia/" }));
createServer((request, response) => playgrounds(request, response, () => site(request, response))).listen(8080);
```

A path that the directory does not have goes to the last function, your site. The options are those of `paidia headers`
(`frameAncestors`, `xFrameOptions`, `embedAncestors`). A directory built with `--precompress` is sent compressed to a
browser that takes it.

Where something else serves the files, `@paidia/core/headers` gives the headers, from the directory's `headers.json`:

| Function | Gives |
|---|---|
| `validateHeadersData(json)` | the data of that file, or an error that names what is wrong in it: call it first |
| `rulesFor(data, { base })` | the rules under the address where you serve the directory |
| `headersAt(path, rules, own)` | the headers to send for one path, your site's `own` among them |
| `renderFor(host, data, { base })` | one host's file, as `paidia headers --host` prints it |
| `pagePolicy(data.page)` | the policy that a page with a playground needs, as [above](#the-pages-policy), with the addresses that this directory needs besides, such as its remote's |
| `mergeCsp(policy, data.page)` | your page's policy with that merged in, each source once |

## The live site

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
- Each page of `dist` that holds a playground, or that `--page` names.
- One file of each directory of `dist` that the build caches (the elements, their chunks, the packages and
  their large files), for its `Cache-Control`.
- One path that no site has, `paidia-verify-no-such-page`. A host may answer it with your home page; a
  page that gets the same answer, scripts aside, is not live, unless its own file is that page.

It only reads: `GET` requests with no cookie, four at a time, and all to the origin you give. A
redirect to another origin is a failure and is not followed, so give the origin your readers see. Of
an address it prints the origin and the path: a query, a fragment or a user name may hold a token.

Nothing the server does holds it up. A request ends after 20 seconds and the whole run after 10
minutes; the finding then names what was not read. An answer is read, as it is unpacked, up to
64 KiB past the size of the file in `dist`, a page up to 25 MiB.

`lib.checkSite` and `checks.playgrounds-site` have no such option: a build has no network.

## What `verify` checks

`verify` reads the site as the host would serve it, and names each finding. It fails on:

- a frame with no policy or two, or with another policy than the build gives it, whatever `headers.json` says;
- a frame document that is not the framework's: not named by its content and headers, another script or element,
  another kind's policy;
- a file whose `Cache-Control` says otherwise than the build's: `index.json`, `element/` and the framed embed's page
  kept for longer, after which a reader gets the old one beside new files, or a file with a hash in its path kept for
  less. Two such headers are one list, so a wrong one beside the right one fails too. Not read with
  `--host none`, nor for a file sent with none. A header that gives no age (`public` alone) passes as well, though
  a cache may then keep the file for a time that it guesses;
- a page whose policy lacks a source of [the line above](#the-pages-policy), or does not limit its
  frames. A page with no policy at all is a warning, since nothing there stops a playground; with
  `--host none`, where the policy can only be on the page, it fails;
- a file of the playgrounds directory that is missing or changed since the build, by its list `files.json`;
- a path in `index.json` that leaves its directory;
- a rule the host would refuse: too many, too long, a reserved header name, or a pattern the host
  does not take (a second `*` on Cloudflare; on Netlify a `:name` that does not start its segment, or
  one with a `*` in the same segment);
- for nginx, Caddy and Apache, a rendered file that is not what `headers.json` gives for the base and
  the options.

A page **has a playground** when its HTML shows `<paidia-playground>`, `<paidia-output>` or a code
block `upgrade()` turns into one. Where only a script makes the elements, name the page by its file's path,
and it is checked too, also with `--online`; repeat the option for more:

```sh
paidia verify dist --base /paidia/ --page index.html --page play/index.html
```

Without that, `verify` says of how many pages it read the policy, and warns where it read none.

A page **limits its frames** when one of its policies has `frame-src`, else `child-src`, else
`default-src`, with no source that allows any host: not `*`, a scheme alone (`https:`) or a host `*`
(`https://*`). Each policy counts alone (two rules at a path are two policies), and a meta policy only
in the head and not `Content-Security-Policy-Report-Only`.

**nginx, Caddy and Apache send the pages' headers from their own configuration**, which no file of the
site holds. For them `verify` reads only the pages' meta elements and warns of what it could not
read. `--online` ([above](#the-live-site)) reads the headers too.

`_headers` is read as Cloudflare and Netlify do: `*` stands for any characters, `/` too, and `:name`
for one path segment; a header's name counts whatever its case. Where several rules match one path,
they run in the host's order ([Cloudflare and Netlify](#cloudflare-and-netlify)). Without
`--online`, every rule whose pattern names a host (`https://…`) is skipped, also one that your host
applies.

## Who may embed the frames

Two options of `paidia headers` change what the frames' headers say. Give `verify` the same ones.

- `--frame-ancestors '<sources>'` sets who may embed a frame (default `'self'`). In a directory
  with the framed embed's page (`embed/`), the page's ancestors are added to every frame document
  of the directory: `*`, which overrides this list, unless `--embed-ancestors` is given
  ([framed-embed.md](framed-embed.md#headers)).
- `--x-frame-options keep|detach`: `keep` (default) leaves the site's own
  `X-Frame-Options` on the frames, which refuses a frame embedded from another origin;
  `detach` removes it there, so `frame-ancestors` decides.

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
  `threads: "off"`, and builds without running its code ([building.md](building.md#the-build-runs-your-pages-code)).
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
which with either would load no frame. In `_headers` they also set both to the value that isolates nothing, for
Netlify. `verify` fails a frame or that page that one of them isolates.
The rules cannot take away what is added after them: by an edge function or a proxy in front, nginx's
`add_header_inherit merge`, or a deferred `header` of a Caddy site whose `import` stands in a `route` or a
`handle` (`verify --online` finds it). Leave the directory's `frame/` and `embed/` out of each, or `frame/threads/` may
get a header twice and not load.

## A remote behind the proxy

The page's policy needs the remote's address in `connect-src` (`connect-src 'self'
wss://run.example.org`). `'self'` alone is enough for a remote behind the site's own origin. Write the
scheme: browsers do not let a WebSocket through for `https://run.example.org` or `run.example.org`.
Name the address to the build, `paidia site --connect wss://run.example.org` (`paidia.connect` in the
flake module), and `headers.json` lists it for the pages, where `paidia verify` holds each to it. With
`paidia verify --remote wss://run.example.org/remote/` you also ask the remote whether it holds the
site's builds ([remote.md](remote.md#running-it-well)). (A page on a CDN gives it with `paidia headers --cdn <url>… --connect <url>…
--connect wss://run.example.org`, as `--connect` replaces the CDN's prefixes.) Under host mode
`none` the same goes in the `<meta>` policy. Only the page connects: the frame's
and the workers' policies never list it.

A site that runs engines on a remote ([remote.md](remote.md)) proxies one path to it. The rules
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
