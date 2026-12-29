# Serving playgrounds: headers and hosts

For whoever serves a site with playgrounds. This page says which headers your server has to send, where
you put them on your host, and how you check that they arrive.

You serve two things, and each needs headers of its own:

- **Your pages.** If they have a Content Security Policy, it must let a playground work.
- **The playgrounds directory**, which `paidia site` or Nix built ([building.md](building.md)). It is `dist/paidia` in
  the examples below. A reader's code runs in small HTML documents from this directory, the *sandbox frames*.
  Each frame has a strict policy, and the policy of your pages must not take its place.

The build knows the headers of the directory. The `paidia` command
([how to run it](frameworks.md#the-npm-packages)) writes them for your host, and then checks the site as that host would
serve it. For Cloudflare, with the directory at `/paidia/`:

```sh
paidia headers dist/paidia --base /paidia/ --host cloudflare >> dist/_headers
paidia verify dist --base /paidia/ --host cloudflare
```

`--base` is the URL path of the directory. Find your host here:

| Host | `--host` | Where the headers go |
|---|---|---|
| [Cloudflare, Netlify](#cloudflare-and-netlify) | `cloudflare`, `netlify` | the file `_headers` of the site |
| [Vercel, Firebase Hosting](#vercel-and-firebase-hosting) | `vercel`, `firebase` | your `vercel.json` or `firebase.json` |
| [nginx](#nginx) | `nginx` | a file that the `server` block includes |
| [Caddy](#caddy) | `caddy` | a file that the site block imports |
| [Apache](#apache) | `apache` | the file `.htaccess` in the directory |
| [GitHub Pages, an object bucket, a plain file server](#hosts-without-headers-github-pages) | `none` | nowhere: each page carries its policy itself |
| a server framework | `--json` in place of `--host` | the framework's own settings ([server-frameworks.md](server-frameworks.md#the-headers-of-the-frames)) |
| [a server of your own in JavaScript](#a-server-of-your-own) | | the server's code |

The Astro integration, the Vite plugin and the Nix module do both steps for you ([frameworks.md](frameworks.md),
[building.md](building.md)). For Vercel and Firebase Hosting they do the second one alone, since the file is your own. A directory that
was built with `--base` already holds the header file of each other host, in its folder `headers/`.

To look at a directory with its headers on your own machine, run `paidia serve dist/paidia`. It listens on `127.0.0.1`
alone. `--listen 0.0.0.0:8080` opens it to every network that the machine is on.

## The page's policy

A page with a playground needs at least this `Content-Security-Policy`:

```text
script-src 'self'; style-src 'self'; connect-src 'self'; frame-src 'self'; img-src 'self' blob:
```

If your site has a policy already, add to it what it lacks of this line. `paidia headers` prints the same line as a comment
at the top of each host's file, and for Vercel and Firebase Hosting on standard error. Each part has its purpose:

| Part | It allows |
|---|---|
| `script-src 'self'` | the scripts of the elements, in `element/` and `chunks/` |
| `style-src 'self'` | the style sheets that a page links: `element/static.css`, a theme |
| `connect-src 'self'` | fetching `index.json` and the files of the languages |
| `frame-src 'self'` | the sandbox frames |
| `img-src blob:` | the images that a program draws; `'self'` is for your own |

- **Never add `'unsafe-eval'` or `'wasm-unsafe-eval'`.** The languages run in the frames, under the frames' own policy. The
  elements need no `'unsafe-inline'` either.
- **Name no `*` and no scheme alone (`https:`) in `frame-src`.** It is also a second guard behind each frame's own
  policy, because it limits where a frame can go.
- **A page that uses a remote** adds the remote's address to `connect-src` ([below](#a-remote-behind-the-proxy)).
- **A page that loads the elements from another origin** needs other lines ([cdn.md](cdn.md#the-pages-policy)).

## Cloudflare and Netlify

Both read a file `_headers` at the top of the published directory.

1. Write the rule for your own pages first:

   ```text
   /*
     Content-Security-Policy: script-src 'self'; style-src 'self'; connect-src 'self'; frame-src 'self'; img-src 'self' blob:
   ```

2. Append the rules of the directory, once for each build, and check the result:

   ```sh
   paidia headers dist/paidia --base /paidia/ --host cloudflare >> dist/_headers   # or netlify
   paidia verify dist --base /paidia/ --host cloudflare
   ```

3. After the deploy, [ask the live site](#the-live-site).

The order matters. The rules of the frames take your site's policy away and set their own, so they must come after `/*`. A frame
document with a second strict policy does not start.

Write your site's policy in a rule for paths (`/*`), not in one that names a host (`https://example.org/*`). On Cloudflare Workers a
rule with a host runs after the rules of the frames.

### Details

**How rules combine.** Every rule that matches a path counts, and each host combines them in its own way:

| Host | Order of the rules | Two rules set one header | `! Name` | Two blocks with one pattern |
|---|---|---|---|---|
| Cloudflare Workers static assets | by the bytes of their patterns, wherever they stand: `/*`, then `/paidia/…`, then a pattern that names a host | both values, joined by a comma | takes away what the rules before it set | one rule, which takes away first and then sets |
| Cloudflare Pages | as they stand in the file | both values, joined by a comma | the same | the last one alone |
| Netlify | as they stand in the file | the later value | does nothing | both |

**On Cloudflare**

- `verify` reads the file as Workers and as Pages do, and it must be right for both. It warns where the two would send different
  headers, and a finding names the product (`on Cloudflare Workers`). If you write the rules in the order of
  their patterns, each pattern once, both read them alike.
- Serve the playgrounds under a path of ASCII letters. A base with a `%` (`/%C3%A9t%C3%A9/`) sorts before `/*`. On Workers your
  site's `/*` then runs last, and its policy joins that of the frames. `verify` fails it.
- Cloudflare Workers static assets refuse a file over 25 MiB. The build splits files over 16 MiB
  ([protocol.md](protocol.md#1-a-package)), so you need to do nothing.
- Your pages may show one error on the console under a strict policy. Cloudflare's bot detection adds an inline script,
  and `script-src 'self'` refuses it. Nothing breaks. To be rid of it, turn off JavaScript detections: Security, Settings, then
  the edit icon for "JS detections". With Bot Fight Mode that is not possible. A nonce in a `<meta>` policy does not
  help, because Cloudflare reads only the header.
- The same script may also be added to a frame document or to the framed embed's page. The document's own policy refuses it
  there, and the playground runs. `verify --online` warns once and names the documents. The warning ends when the script
  is off, for the site or only for the path of the playgrounds directory, if your host can leave out a path. Any other change to a
  document is a failure.

**On Netlify** nothing takes a header off a path, but the value of a later rule takes the place of your site's.

- So the rules send the frames `Cross-Origin-Embedder-Policy: unsafe-none` and `Document-Isolation-Policy: none`. Both say
  what a browser does without the header.
- `X-Frame-Options` has no such value. Your site's own stays on the frames, with `--x-frame-options detach` too.
- Netlify's page on headers does not say how rules combine; its open-source parser and `netlify dev` do. So run
  `paidia verify --host netlify --online <origin>` after a deploy.

**A `Connection-Allowlist` that your site sends on every path** does not reach the *renderer frame*, which draws HTML output: that one is
sent `()` in its place. It stays on the frames that run programs. There it must also name the hosts that you list
under `sandbox.network` ([sandbox.md](sandbox.md#network)). On Cloudflare you can take it off them instead, by a rule
between your own and the directory's:

```text
/paidia/frame/*
  ! Connection-Allowlist
```

## Vercel and Firebase Hosting

Each reads one JSON file that holds the settings of your whole site: `vercel.json` or `firebase.json`, at the root of your project. The
file is yours and is in your repository. So the command joins the rules of the directory into it, and you commit the
result.

1. Write the rule for your own pages. In `vercel.json`:

   ```json
   {
     "headers": [
       {
         "source": "/(.*)",
         "headers": [
           {
             "key": "Content-Security-Policy",
             "value": "script-src 'self'; style-src 'self'; connect-src 'self'; frame-src 'self'; img-src 'self' blob:"
           }
         ]
       }
     ]
   }
   ```

   In `firebase.json`:

   ```json
   {
     "hosting": {
       "public": "dist",
       "headers": [
         {
           "source": "**",
           "headers": [
             {
               "key": "Content-Security-Policy",
               "value": "script-src 'self'; style-src 'self'; connect-src 'self'; frame-src 'self'; img-src 'self' blob:"
             }
           ]
         }
       ]
     }
   }
   ```

2. Build your site, join the rules, and check the result. For Firebase write `firebase` and `firebase.json`:

   ```sh
   paidia headers dist/paidia --base /paidia/ --host vercel --into vercel.json
   paidia verify dist --base /paidia/ --host vercel
   ```

3. Commit the file and deploy. Then [ask the live site](#the-live-site).

**Run step 2 again after an update of Paidia, and when you build the directory with other options or languages.** The rules name the
one script that a frame may run, so with those of an older version a playground may not start. Run `verify` in your build too: it
fails where the file is out of date, and names the command that mends it. A build step cannot mend it for the same deploy, because
Vercel reads the file before the build.

### Details

**What the command changes.** It puts its rules at the end of the list `headers`, in place of those that it wrote before. Every
other setting stays, and so does the indentation. If the file holds the rules already, it is left as it is.

- It knows its own rules by their paths and by the headers that they set. If you change a value in one, the next run sets it back. If you
  add a header to one, it counts as yours: it stays, and the command puts its own rule after it.
- If the directory moves to another base, delete the rules of the old one yourself.
- If `hosting` is a list of sites, each one whose `public` folder holds the directory gets the rules.
- It does not write into a `firebase.json` with comments, because they would be lost. Nor does it into a `vercel.ts` or `vercel.toml`,
  and beside one of these Vercel takes no `vercel.json`. Leave out `--into` to have the rules printed, and put them after your own.
  `verify` does not read such a file either: check the live site with `--online`.

**How rules combine.** On both hosts every rule that matches a path counts, in the order of the file. Where two set one header, the
later value takes the place of the earlier one. So the rules of the directory must come last. As [on Netlify](#cloudflare-and-netlify),
nothing takes a header off a path: the frames are sent the values that isolate nothing, and your site's own
`X-Frame-Options` stays on them. Firebase's page on headers does not say which value wins; its emulator and its
developers do.

**What `verify` reads.** The file at its usual place in the working directory, or the one that `--host-file` names. It judges your
pages by your own rules in it, at the addresses that `cleanUrls` and `trailingSlash` give them.

- It reads these forms of `source`: plain paths, on Vercel `(.*)`, `:name` and `:name*`, on Firebase `*`, `**` and
  `regex`. It warns of a rule in another form, or with a condition (`has`, `missing`), if the rule sets a policy or
  a header that isolates a page.
- It does not read `routes` of `vercel.json`, and warns of them. They come before `headers`.

**Settings that do not fit.**

- `"trailingSlash": false` breaks the [framed embed's page](framed-embed.md), which does not find its script at an address without
  the slash. If the directory has that page, `verify` fails: take the setting out, or build without `--embed-page`.
- Serve the directory under a path of ASCII letters. Neither host says how it matches a `%` in a path.
- `paidia headers --host vercel` refuses a header value with a `$`, which Vercel reads as a part of the address.

**Where the file lies.** Vercel reads it from the root directory of the project that you deploy. If you deploy the built folder alone, the
file belongs in that folder: name it there with `--into` and `--host-file`.

**On a preview address of Vercel** `--online` may meet a login, and the script of Vercel's toolbar in your pages. Ask the address that
your readers see.

**With Astro or Vite** set `host: "vercel"` or `"firebase"`. The build then writes no rules. It fails where the file does not hold them, and
names the command. `hostFile` names a file at another place.

**With Nix** give `lib.checkSite` the file as `hostFile = ./vercel.json`, or set `paidia.hostFile`. The build does not have the folders of
several Firebase sites, so give it a file with the one site alone:

```nix
hostFile = builtins.toFile "firebase.json" (
  builtins.toJSON { hosting = builtins.head (lib.importJSON ./firebase.json).hosting; }
);
```

## nginx

1. Write the rules into the directory, where `verify` looks for them. `paidia site --base` has done it already.

   ```sh
   mkdir -p dist/paidia/headers
   paidia headers dist/paidia --base /paidia/ --host nginx > dist/paidia/headers/nginx.conf
   ```

2. Include the file in the `server` block of your site:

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

3. Check the files, reload nginx, then [ask the live site](#the-live-site). `verify` cannot read the headers of your pages from
   nginx's configuration, so only the live site shows them.

   ```sh
   paidia verify dist --base /paidia/ --host nginx
   nginx -t && nginx -s reload
   ```

### Details

- **Compression is off in a plain nginx**, and `gzip on` alone compresses only HTML. Without the
  `gzip_types` line a reader downloads far more than the Run button says.
- **Files compressed once.** With `paidia site --compact` the languages' large files need no setting at all
  ([The size of a site](#the-size-of-a-site)). `paidia site --precompress` (Nix: `precompress = true`) writes a `.gz` and a
  `.br` beside each file, and the rendered rules then send the `.gz` (`gzip_static`, which the
  packages of nginx.org and the distributions have). The size on the Run button counts brotli: with
  `.gz` a reader downloads somewhat more, about a sixth for Python. With the module ngx_brotli, put
  `brotli_static on;` in the `server` block to send the `.br`.
- **A `location` of your own that has an `add_header`** inherits none from the `server` block. Give it the policy of your pages
  again.
- **What keeps readers out** (`deny`, `auth_basic`, `auth_request`) belongs in the `server` block. Inside `location /` it
  leaves the playgrounds directory open to everybody, because the rules have locations of their own for it.
- `paidia headers --host nginx` refuses a header value with a `$`. nginx reads it as a variable and has no way to
  escape it.

## Caddy

1. Write the rules into the directory. `paidia site --base` has done it already.

   ```sh
   mkdir -p dist/paidia/headers
   paidia headers dist/paidia --base /paidia/ --host caddy > dist/paidia/headers/Caddyfile
   ```

2. Import the file in your site block:

```caddyfile
example.org {
	root * /srv/site
	encode zstd gzip
	header Content-Security-Policy "script-src 'self'; style-src 'self'; connect-src 'self'; frame-src 'self'; img-src 'self' blob:"
	import /srv/site/paidia/headers/Caddyfile
	file_server
}
```

3. Check the files, reload Caddy, then [ask the live site](#the-live-site):

   ```sh
   paidia verify dist --base /paidia/ --host caddy
   caddy reload --config <your Caddyfile>
   ```

This is all for a public site whose directory is the folder `paidia/` under its `root`. In two cases you need a `handle` of
your own, before the `import`: your site keeps readers out, or the directory is somewhere else.

### A site that keeps readers out

The last rule of the imported file is a `handle` for `/paidia/*` that sends the files of the directory. Caddy asks it before many
lines of your site block, wherever these stand: a `handle` with a shorter path or without a matcher, `handle_path`,
`route`, `abort`, `error`, `respond`, `reverse_proxy`, `php_fastcgi` and `file_server`.

**So a login or a ban in one of those lines does not cover the directory, and everybody gets `/paidia/`.** `basic_auth` and
`forward_auth` directly in the site block come before the rule and hold. For anything else, write a `handle` of your own
before the `import`:

```caddyfile
@denied not remote_ip 10.0.0.0/8
handle /paidia/* {
	abort @denied
	file_server
}
import /srv/site/paidia/headers/Caddyfile
```

1. Put in it what keeps readers out (your site's `abort`, `respond` or `error` with its matcher, or its login), and then `file_server`.
   It must run no file. In a directory built with `--precompress`, give `file_server` a block with the line
   `precompressed br gzip`.
2. Give it the same path as the rule has in the last lines of the rendered file. A base with a `%` stands there decoded and in
   quotes. Where the directory is the root of the site, the rule's matcher names several paths: name them all.
3. Ask as a reader who is kept out. `curl -I https://example.org/paidia/index.json` must not answer 200.

Of two `handle`s with one path Caddy asks the one that is written first, so yours answers in place of the rule, and the
headers of the rules stay. Yours is not asked if it stands after the `import`, has a shorter path (`/paidia*`, `/*`) or has
no matcher.

### A directory somewhere else

The rule takes the files from the folder that your site's `root` names. If the directory is not `paidia/` in that folder, its files are
a 404 until you say where they are:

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

- For a directory on another server, write `reverse_proxy` with that server's address in place of `root` and
  `file_server`, and of `uri` too if that server has it under `/paidia/`.
- Keep the `route`: it runs the lines in the order written. Without it Caddy takes `/paidia` off the address first, and a
  matcher, a login or a login server that goes by `/paidia/` lets everybody in.

### Details

- **The rule sends files and runs none.** A language package may hold a file whose name your server runs: the examples of
  PHP end in `.php`. A file that is not there is a 404.
- A header that the rules remove from the frames is gone, whether your site's own `header` or a server behind
  `reverse_proxy` set it.
- In a directory built with `--precompress` the rules send the `.br` or `.gz` beside each file.
- `paidia headers --host caddy` refuses a header value with `{` or `}`, which Caddy reads as a placeholder and no escape
  keeps out of a value. It also refuses one with a backslash before a quote or at its end.

Some lines of a site do not fit the rule:

| Your configuration has | Change |
|---|---|
| the `import` inside a `route` or a `handle` | Move the `import` to the site block itself. In a `route`, a `php_fastcgi` written before it runs a package's file. In either, a `header` of yours that also removes a header takes the place of the frames' policy. |
| `templates`, which runs what stands in `{{ }}` in any text or HTML file, the directory's too | `@site not path /paidia/*`, then `templates @site` |
| a `handle` of its own for names that a server runs (`*.php`) | Add `not path /paidia/*` to its matcher. |
| `root` only in the block of its `file_server` | `root * /srv/site` in the site block |
| `respond`, `error` or `hide` that keep a file of this directory from readers | `handle /paidia/<file> { error 404 }`, on lines of its own |

## Apache

1. Turn on the modules `headers`, `filter` and `deflate` (Debian: `a2enmod headers filter deflate`).
2. In the configuration of the site, allow `.htaccess` files, and set your pages' policy and the compression:

```apache
<Directory "/srv/site">
  Require all granted
  AllowOverride FileInfo
  Header always set Content-Security-Policy "script-src 'self'; style-src 'self'; connect-src 'self'; frame-src 'self'; img-src 'self' blob:"
  AddOutputFilterByType DEFLATE text/css text/javascript application/javascript application/json application/wasm
</Directory>
```

   On shared hosting you cannot change this block. There, put its `Header` and `AddOutputFilterByType` lines into an
   `.htaccess` at the top of the site.

3. Write the rules into the directory and check them:

   ```sh
   paidia headers dist/paidia --base /paidia/ --host apache > dist/paidia/.htaccess
   paidia verify dist --base /paidia/ --host apache
   ```

4. After the first deploy, [ask the live site](#the-live-site). **With `AllowOverride None`, which is the default, Apache skips
   the file without a word**, and only the live site shows that.

### Details

- `--precompress` changes nothing for Apache.
- Apache obeys an `.htaccess` in any directory. So the build takes no file from a language package whose
  name begins with a dot, and `verify` fails a playgrounds directory that holds another one.
- **No file of a package runs on your server.** A package may hold a file whose name your server runs: the examples of PHP end in
  `.php`. The `.htaccess` begins with Apache's own file handler for the whole directory. So such a file is sent as the
  text it is, whatever handler your site gives its name (`SetHandler`, `AddHandler`), and by whatever address it is asked for, if
  the folder has several.
- A symbolic link from elsewhere on the site to a folder inside the directory goes round the file, because Apache reads the
  `.htaccess` files along the path it was asked for.
- If you copy the rules into the site's configuration, leave that first block out: there it would switch PHP off for the whole
  site.

A file in the directory cannot undo everything that a site's configuration says. If yours has one of these, take
the directory out of it:

| Your configuration has | Add |
|---|---|
| `ProxyPassMatch` for such names, as older setups of PHP-FPM do | `ProxyPassMatch "/paidia/" !` before it |
| `RewriteRule` for such names with the flag `H=`, or with `[P]` to PHP-FPM, in the host, a `<Directory>` or the site's `.htaccess` | `RewriteCond %{REQUEST_URI} !/paidia/` before it |
| `SetHandler` in an `<If>` that is in a `<Location>` or in another `<If>` | `&& %{REQUEST_URI} !~ m#/paidia/#` to the condition of the `<If>` |
| server-side includes by `AddOutputFilter INCLUDES` | `Options -Includes` in a `<Directory "/srv/site/paidia">` |

The first three go by the address. If the folder has another address without `/paidia/` in it (an `Alias`, a second host),
they do not help there: write that address in them too.

## Hosts without headers (GitHub Pages)

GitHub Pages, an object bucket and a plain file server let you set no response headers. Playgrounds work there, and the sandbox
holds. [A few protections are lost](#what-is-lost). Each page carries its policy itself:

1. Put the policy into each page that holds a playground, as the **first** element of its `<head>`. Only a
   `<meta charset>` may come before it, because such a policy governs only what follows it.

   ```html
   <head>
     <meta charset="utf-8">
     <meta http-equiv="Content-Security-Policy"
       content="script-src 'self'; style-src 'self'; connect-src 'self'; frame-src 'self'; img-src 'self' blob:">
     <title>Squares</title>
     <link rel="stylesheet" href="/paidia/element/static.css">
     <script type="module" src="/paidia/element/define.js"></script>
   </head>
   ```

2. Check the built site:

   ```sh
   paidia verify dist --base /paidia/ --host none
   ```

3. If GitHub Pages publishes from a branch, put an empty file `.nojekyll` at the top of what you publish. Otherwise Jekyll drops the files
   and directories that start with `_`, such as Astro's `_astro/`. A deploy from a workflow does not need it.

GitHub Pages sends the files of the directory as they are, and `.wasm` as `application/wasm`: there is no type to set. It publishes a
site of at most 1 GB. With many languages, build the directory with [`--compact`](#the-size-of-a-site).

The site of a project is at `https://name.github.io/project/`. Write `/project/paidia/` in the addresses of the pages there. The
command stays as above: with `--host none`, `--base` only says where the directory is in `dist`. `--online` asks for the files at the
top of an origin, so it cannot check such a site.

**With Astro** the integration does the first two steps:

```ts
// astro.config.ts
integrations: [paidia({ dir: process.env.PLAYGROUNDS, host: "none" })],
```

- Switch the policy on with `security: { csp: true }`, or with your own `directives` and `scriptDirective`. Astro writes it as a
  meta element at the end of the head. The integration adds the sources that playgrounds need, says in the build's log
  which, and moves the element to the start of the head on each page with a playground.
- Astro's own code blocks (Shiki) are coloured with `style` attributes, which that policy refuses. Highlight them with Prism, or
  set Shiki to write classes.

**With another generator** write the element first yourself, or call `policiesFirst("dist")` of `@paidia/core/build` after
the build. That function and the integration leave a page that is not UTF-8 as it is, and name it.

**With Nix** the same setting is `host = "none"`, for `lib.checkSite` and as `paidia.host`.

### What holds

The iframe's `sandbox` attribute keeps each frame on an opaque origin, which has none of your site's cookies or storage. Each frame document also
has a policy of its own as a meta element, with `default-src 'none'` and no network source. So a program and its workers reach no network
in Chromium, Firefox and WebKit. That was tested with no headers.

### What is lost

- **Another site can embed a frame document** and run code in it under your origin, without the `sandbox` attribute, because
  `frame-ancestors` and `sandbox` work only as headers. That code is the embedder's own: the frame takes messages only from
  its parent window. It has no network. It can reach what your origin's storage holds; `browserStorage()` uses IndexedDB.
- **A package's own renderer can open connections.** This concerns you only if you set `sandbox.renderers`. The renderer frame is then
  without its header `Connection-Allowlist: ()`. Chrome and Edge open a connection to the host of a
  navigation that such a renderer tries. For a prerender hint that it writes they send a whole request: to any server, and
  to yours with the reader's `SameSite=Lax` cookies ([sandbox.md](sandbox.md#residual-risks)).
- **Your own pages can be framed by others**, since a meta policy knows no `frame-ancestors`. It knows no `report-to` either. The
  framed embed's page (`--embed-page`) can be framed by any site too, because `--embed-ancestors` needs headers
  ([framed-embed.md](framed-embed.md#headers)).
- **Files are cached as the host decides** (GitHub Pages: for 10 minutes). The headers would mark the files with a hash in
  their name as `immutable`. A stale copy of those is never wrong, only fetched again.

### What `verify --host none` checks

It does not look for headers. It checks the directory itself (the index, the manifests, the files and the frames), and:

- that each page with a playground has its policy as a meta element, in the place and with the sources said above;
- that this policy lists no `frame-ancestors`, `report-uri`, `report-to` or `sandbox`, which a meta policy ignores;
- that each frame document has its own meta policy as the first element of its head. This is checked for every host.

## The size of a site

Some hosts limit the size of a site: GitHub Pages publishes 1 GB at the most. They count the files as they lie there. A language's
WebAssembly and JavaScript files are large and lie there uncompressed, because most hosts compress them on the way to the reader. Other
hosts compress nothing, such as an object store like S3, or an nginx with no setting for it. There your readers download these files at
their full size.

In both cases build the directory with `--compact`:

```sh
paidia site dist/paidia --base /paidia/ --compact node_modules/@paidia/lang-go node_modules/@paidia/lang-haskell
```

The languages' files then lie there compressed, and the page unpacks them. Sixty languages take 350 MB in place of 940 MB. Your server
needs no setting for them, and your page's policy none either.

- **Your readers download no more than before.** GitHub Pages compresses with gzip, and the build with brotli where that is much smaller:
  the first run of Go is 13 MB in place of 18 MB. From a host that compresses nothing it would be 70 MB.
- **The build takes longer,** because it compresses as strongly as it can: a minute and a half for Go or C++ alone, five minutes for the
  sixty languages on four cores. Nix keeps the result of each language until the language changes.
- **A [remote](remote.md) that runs some of these languages** needs its engines in the same form. Give `paidia engines` the option
  too, or the remote says that it does not have this build of the language.
- **CloudFront in front of S3** compresses only files of up to 10 MB, and the build stores a large file in parts of 16 MB. So there too
  `--compact` is what makes the large files small.
- **`--precompress` is another thing:** it writes compressed copies *beside* the files, for nginx and Caddy, and so makes the directory
  larger. You may use both. The files that lie there compressed get no copies.
- **With Nix** it is `paidia.compact = true`, or `compact = true` for `lib.mkPlaygrounds`.

On any other host you do not need it. `paidia verify` with `--host none` warns of a site that is over 1 GB.

## The live site

`verify` reads files. A CDN or a proxy in front of your host can drop a header, send it twice, add
one, or rewrite the HTML, and none of that is in a file. After a deploy, ask the site itself:

```sh
paidia verify dist --base /paidia/ --host cloudflare --online https://example.org
```

The same checks now read the headers that the server answers with, not those in the header file. So a site whose headers are set
elsewhere, in a server framework's settings say, needs no header file for this.

`verify` asks for:

- **`index.json`, each frame document** at its path with and without `.html`, **and the framed embed's page**. Each must be
  the one in `dist`, byte for byte. Otherwise another version is live, or something rewrites it. One
  `<script>` added to a document is only a warning ([Cloudflare](#cloudflare-and-netlify)). The documents must be sent as
  `text/html` and not as a download, as some object stores send them: a browser then shows no frame.
- **Each page** of `dist` that holds a playground, or that `--page` names.
- **One file of each directory** of `dist` that the build caches (the elements, their chunks, the packages and
  their large files), for its `Cache-Control`.
- **One path that no site has**, `paidia-verify-no-such-page`. A host may answer it with your home page. A
  page that gets the same answer, scripts aside, is not live, unless its own file is that page.

It only reads: `GET` requests with no cookie, four at a time, and all to the origin you give. Give the origin that your readers
see, since a redirect to another origin is a failure and is not followed. Of an address it prints the origin and the path, because
a query, a fragment or a user name may hold a token.

Nothing the server does holds it up. A request ends after 20 seconds and the whole run after 10
minutes; the finding then names what was not read. An answer is read, as it is unpacked, up to
64 KiB past the size of the file in `dist`, a page up to 25 MiB.

`lib.checkSite` and `checks.playgrounds-site` of the Nix library have no such option, because a build has no network.

## Deploying

Cloudflare, Netlify, Vercel, Firebase Hosting and GitHub Pages publish a version at once, so you need no steps there. The files of the
version before go with it: a page that was open then may have to be loaded again.

On a server of your own, copy the files in the right order. A visitor must never get an `index.json` that names a file the host does not
have yet, or a frame document whose rule the server has not read. The names of most files hold a hash of their content, so a
new version puts them beside the old ones. The files whose name stays are listed in the directory's
`fixed-names.txt`, as `rsync` reads a list. Copy the hashed files first, then the rules, then the rest:

```sh
rsync -r --ignore-existing --exclude-from=dist/paidia/fixed-names.txt dist/paidia/ example.org:/srv/site/paidia/
rsync -r --checksum dist/paidia/headers example.org:/srv/site/paidia/
ssh example.org 'nginx -t && nginx -s reload'
rsync -r --checksum dist/ example.org:/srv/site/
```

- **The second and third line are for nginx and Caddy**, which read the rules when they start or reload (Caddy:
  `caddy reload --config <your Caddyfile>`). Leave both out for Apache, which reads `.htaccess` at each request.
- **Let the last line follow the reload at once.** A page opened between them still gets the old `index.json`.
- **Delete nothing that the version before still names.** A page opened before the deploy asks for those files when its reader
  presses Run. Remove old files in a later deploy. A reader whose page asks for a file that is gone reads that the page may
  have changed, and to load it again.
- **After a new version of the framework, open pages may have to be loaded again** before they run code, though their files are still
  there. The frames' script may have changed, and a rule names the one script that its frames may run.
- **Use `--checksum`, and no `-a` or `-t`.** Files built by Nix all have the same time. By time and size two
  versions of `index.json` can look alike, to `rsync` and in the `ETag` of a server.
- A rollback takes the same steps.

## A server of your own

A server in JavaScript can send the files and their headers itself:

```js
import { createServer } from "node:http";
import { serveDirectory, toNodeHandler } from "@paidia/core/serve";

const playgrounds = toNodeHandler(serveDirectory("dist/paidia", { base: "/paidia/" }));
createServer((request, response) => playgrounds(request, response, () => site(request, response))).listen(8080);
```

A path that the directory does not have goes to the last function, which is your site.

- `serveDirectory(dir, options)` gives a function from a `Request` to a `Response`, or to nothing for a path it does not
  have. `toNodeHandler()` makes that one for Node's `http`, Express or Connect.
- The options are those of `paidia headers`: `frameAncestors`, `xFrameOptions`, `embedAncestors`.
- A directory built with `--precompress` is sent compressed to a browser that takes it.

Where something else serves the files, `@paidia/core/headers` gives you the headers, from the directory's `headers.json`:

| Function | Gives |
|---|---|
| `validateHeadersData(json)` | the data of that file, or an error that names what is wrong in it: call it first |
| `rulesFor(data, { base })` | the rules under the address where you serve the directory |
| `headersAt(path, rules, own)` | the headers to send for one path, your site's `own` among them |
| `renderFor(host, data, { base })` | one host's file, as `paidia headers --host` prints it |
| `pagePolicy(data.page)` | the policy that a page with a playground needs, as [above](#the-pages-policy), with the addresses that this directory needs besides, such as its remote's |
| `mergeCsp(policy, data.page)` | your page's policy with that merged in, each source once |

## Who may embed the frames

The rules let only pages of your own origin embed the sandbox frames. Two options of `paidia headers` change that. Give `verify` the same
ones.

- `--frame-ancestors '<sources>'` sets who may embed a frame (default `'self'`). A directory
  with the framed embed's page (`embed/`) adds that page's ancestors to every frame document: `*`, which overrides this list,
  unless you give `--embed-ancestors` ([framed-embed.md](framed-embed.md#headers)).
- `--x-frame-options keep|detach`: `keep` (default) leaves your site's own
  `X-Frame-Options` on the frames, which refuses a frame embedded from another origin;
  `detach` removes it there, so `frame-ancestors` decides.

## Threads

A language can come in several builds, its *variants*, and one of them may need threads. A browser gives threads only to a document
that is isolated from others ([sandbox.md](sandbox.md#threads)). **For Chromium you have nothing to set up.** The directory then holds frame documents of their own for it in
`frame/threads/`, and the rendered rules send them, and no other file, `Document-Isolation-Policy: isolate-and-require-corp`,
`Cross-Origin-Embedder-Policy: require-corp` and `Cross-Origin-Resource-Policy: cross-origin`.

**On a host without headers** the package's next variant runs. If your site says `variants: { … : "threads" }`
([sites.md](sites.md#which-variant-runs)), none does, and the reader sees that the language cannot run here.

### Threads in Firefox and WebKit

These two run threads only on a page that your site isolates as a whole, which the elements find out by themselves. Send that page:

```text
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

Isolate only the pages that need threads. Ordinary playgrounds keep working on the others. It costs the isolated page:

- **Its own process, perhaps.** Firefox and WebKit may run the threads beside the page there, with a precise clock
  ([sandbox.md](sandbox.md#threads)). A site that shows strangers' Markdown sets `threads: "off"`, and builds without
  running its code ([building.md](building.md#the-build-runs-your-pages-code)).
- **Every frame but the one for threads.** Variants that need no threads, code from elsewhere
  and what a renderer draws (HTML output too) do not run there, and the error says why. Otherwise
  Firefox and WebKit could give every program shared memory. A run on a remote goes on.
- **The [framed embed](framed-embed.md)**, which runs nothing on such a page.
- **Files and frames of others.** Files from another origin need `Cross-Origin-Resource-Policy: cross-origin` or CORS, and frames
  from another site (a video, a payment form) need `Cross-Origin-Embedder-Policy`.
- **`window.opener`** between it and windows of another origin: sign-in popups may stop working.

### What `verify` says about threads

It fails:

- a package whose every variant needs threads, if the host sends no headers, or if the directory was built with
  `--threads off` or with a `--network` list, beside which no isolated frame is made. It is a warning where the workers that serve its
  outputs also declare a remote;
- a page sent `Cross-Origin-Embedder-Policy` without `Cross-Origin-Opener-Policy: same-origin`. It is not
  isolated, and still loads no frame but the one for threads;
- a page isolated as a whole, if the directory has no frame for threads;
- a frame, or the framed embed's page, that `Cross-Origin-Embedder-Policy` or `Document-Isolation-Policy` isolates;
- with `--online`, a page that your `_headers`, `vercel.json` or `firebase.json` isolates and the server does not.

The second and third are warnings in two cases: a remote may run every language that the page's HTML names (any of the
directory, where it names none), or the page holds only `<paidia-output>`s, where text shows and HTML does not. It also
warns of a `Cross-Origin-Embedder-Policy` that no browser reads, as two rules that both set it make
(`require-corp, require-corp`): the page is not isolated, and its frames load. `unsafe-none` counts as not sent, on a frame too.

### Isolation headers of your site

The rendered rules take your site's `Cross-Origin-Embedder-Policy` and
`Document-Isolation-Policy` off the frame documents and off the framed embed's page (`embed/`), because
with either they would load no frame. For Netlify, Vercel and Firebase Hosting they set both to the value that isolates nothing.

The rules cannot take away what is added after them: by an edge function or a proxy in front, by nginx's
`add_header_inherit merge`, or by a deferred `header` of a Caddy site whose `import` stands in a `route` or a
`handle`. `verify --online` finds it. Leave the directory's `frame/` and `embed/` out of each, or `frame/threads/` may
get a header twice and not load.

## A remote behind the proxy

A *remote* is a server of yours that runs languages for the page ([remote.md](remote.md)). It needs two things from your host: the
page's policy must allow its address, and your web server passes one path on to it.

### The page's policy

Add the remote's address to `connect-src`, with its scheme:

```text
connect-src 'self' wss://run.example.org
```

- `'self'` alone is enough for a remote behind your site's own origin, and for the path that gives the page its tickets
  (`ticket: "/ticket"`). A page that loads everything from a CDN may have no `'self'`: give it `--connect "'self'"` too.
- Write `wss://`. Browsers do not let a WebSocket through for `https://run.example.org` or `run.example.org`.
- Tell the build too: `paidia site --connect wss://run.example.org` (`paidia.connect` in the flake module). `headers.json` then
  lists the address, and `paidia verify` holds each page to it.
- `paidia verify --remote wss://run.example.org/remote/` also asks the remote whether it holds the site's builds
  ([remote.md](remote.md#running-it-well)).
- A page on a CDN gives the address with `paidia headers --cdn <url>… --connect <url>… --connect wss://run.example.org`. `--connect`
  replaces the prefixes of the CDN, so name them again.
- On a host without headers the same goes into the `<meta>` policy.

Only the page connects. The policies of the frames and the workers never list the remote.

### The proxy

Whatever the server, five things matter:

- Upgrade the WebSocket.
- **Drop `Cookie`.** The remote needs none, and your site's must not reach it.
- Set `X-Forwarded-For` to the client's address as the proxy saw it, never to what the client sent. List the proxy in the
  remote's `--trusted-proxy`.
- Do not buffer.
- Let a read time out only after more than 25 s, the remote's ping.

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

The static hosting of Cloudflare, Netlify, Vercel and Firebase cannot run a remote. Put it on a machine of your own
and give the page its `wss://` URL.

## What `verify` checks

This is a reference, for when `verify` names something and you want to know why. It reads the site as the host would serve it, and names
each finding. Without `--base`, `paidia verify dist/paidia` checks the files of the directory alone.

With `--base` it fails on:

- **a frame's policy:** none, two, or another one than the build gives it, whatever `headers.json` says;
- **a frame document** that is not the framework's: not named by its content and headers, with another script or element, or with
  the policy of another kind of frame;
- **how a file is cached,** if its `Cache-Control` says otherwise than the build's ([below](#cache-headers));
- **a page's policy** that lacks a source of [the line above](#the-pages-policy), or that does not limit the page's
  frames ([below](#which-pages-it-judges));
- **a file of the directory** that is missing or changed since the build, by its list `files.json`;
- **a path in `index.json`** that leaves its directory;
- **a rule that the host would refuse:** too many, too long, a reserved header name, or a pattern the host
  does not take (a second `*` on Cloudflare; on Netlify a `:name` that does not start its segment, or
  one with a `*` in the same segment);
- **a rendered file** for nginx, Caddy or Apache that is not what `headers.json` gives for the base and
  the options;
- **your `vercel.json` or `firebase.json`,** if it does not hold the rules that `headers.json` gives for them. The finding names the
  command that joins them.

A page with no policy at all is a warning, since nothing there stops a playground. With `--host none`, where the policy can only be on
the page, it is a failure. There a site of over 1 GB is a warning too ([The size of a site](#the-size-of-a-site)).

### Which pages it judges

A page **has a playground** when its HTML shows `<paidia-playground>`, `<paidia-output>` or a code
block that `upgrade()` turns into one. If only a script makes the elements, name the page by its file's path, also with
`--online`. Repeat the option for more pages:

```sh
paidia verify dist --base /paidia/ --page index.html --page play/index.html
```

Without that, `verify` says of how many pages it read the policy, and warns where it read none.

A page **limits its frames** when one of its policies has `frame-src`, else `child-src`, else
`default-src`, with no source that allows any host: not `*`, a scheme alone (`https:`) or a host `*`
(`https://*`). Each policy counts alone, and two rules at one path are two policies. A meta policy counts only
in the head, and `Content-Security-Policy-Report-Only` not at all.

### How it reads each host

- **nginx, Caddy and Apache** send the headers of your pages from their own configuration, which no file of the
  site holds. For them `verify` reads only the pages' meta elements, and warns of what it could not
  read. [`--online`](#the-live-site) reads the headers too.
- **`_headers`** is read as Cloudflare and Netlify do. `*` stands for any characters, `/` too, and `:name`
  for one path segment. The case of a header's name does not matter. Where several rules match one path,
  they run in [the host's order](#cloudflare-and-netlify). Without `--online`, every rule whose pattern names a host
  (`https://…`) is skipped, also one that your host applies.
- **`vercel.json` and `firebase.json`** are read as [above](#vercel-and-firebase-hosting), with the rules of the directory in them. So a file
  that is out of date is one failure, not one for each frame.

### Cache headers

- `index.json`, `element/` and the framed embed's page must not be kept for longer than the build says. A reader would get the old one
  beside new files. A file with a hash in its path must not be kept for less.
- Two such headers are one list, so a wrong one beside the right one fails too.
- Nothing is read with `--host none`, nor for a file sent without the header.
- A header that gives no age (`public` alone) passes, though a cache may then keep the file for a time that it guesses.
