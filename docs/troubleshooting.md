# When a playground does not work

For somebody whose playground stays plain text, shows an error or never gives a result. Find what you see in
the first table. If you are not sure, go through [the order to look](#the-order-to-look).

## What you see

| On the page | Most likely | Go to |
|---|---|---|
| the code as plain text, no toolbar | the script did not come, or did not run | [No toolbar](#no-toolbar) |
| "The package did not load." | the playgrounds directory has no such language | [The package did not load](#the-package-did-not-load) |
| "The page may have changed since you opened it." | a file is not where the page looks for it | [A file is missing](#a-file-is-missing) |
| "The engine could not start." | the frame has the wrong headers, or your page's policy refuses it | [The engine could not start](#the-engine-could-not-start) |
| "The download failed." | the connection, or your page's policy | [The download failed](#the-download-failed) |
| "This language cannot run here." | no build of the language suits this page or browser | [This language cannot run here](#this-language-cannot-run-here) |
| "The part of the page that runs the code did not load." | a content blocker, or a frame that never answered | [The engine could not start](#the-engine-could-not-start) |
| some code blocks became playgrounds and others did not | the language is not in the directory, or the block names none | [A code block stays a code block](#a-code-block-stays-a-code-block) |

The sentences are for your reader, so they do not say what is wrong with your site. The browser's console
does.

## The order to look

1. **The console.** Open the browser's developer tools (F12, or Ctrl+Shift+J) and choose Console, then load
   the page and press Run. Paidia writes one line for each thing that went wrong, with the address and the
   setting to change.
2. **The network list,** in the tab beside it. Look for a red line. `define.js`, `index.json` and a file under
   `frame/` are the three that every playground needs.
3. **The files.** `paidia verify` checks that the directory is whole. With `--base`, it also checks the
   headers that your host's file gives them and the policy of your pages:

   ```sh
   npx paidia verify public/paidia
   npx paidia verify public --base /paidia/ --host nginx
   ```

4. **The live site.** A server or a CDN can drop or add a header that is in no file. This asks the server:

   ```sh
   npx paidia verify public --base /paidia/ --online https://example.org
   ```

   Each line that begins with `FAIL` names what to change. [hosts.md](hosts.md#what-verify-checks) explains
   them.

## No toolbar

The page shows the code, and nothing happens when you click where Run should be.

- **The page is open as a file.** An address that begins with `file://` loads no module script. Open the page
  through a web server, such as `python3 -m http.server -d public`. If your readers open it as a file, write a pack for
  it ([offline.md](offline.md)).
- **The script is not at that address.** The console says `404` for `define.js`. Open the address of the
  script tag in the browser. It should show JavaScript. If your site lives under a path
  (`https://example.org/course/`), the address needs that path too.
- **The tag has no `type="module"`.** The console then says that `import` or `export` may not be used there.
- **Your page's policy refuses it.** The console names `script-src`. Allow `'self'` there
  ([hosts.md](hosts.md#the-pages-policy)).
- **The playground is far below, or not drawn.** It loads when it comes within one screen of what the reader
  sees. One in a closed `<details>`, a hidden tab or an element with `display: none` waits until it is shown.
  `load="eager"` loads it at once.
- **The page loads the elements twice,** once from a script tag and once from a bundle. The second copy does
  not start, and its `configure()` fails with `two-copies` ([sites.md](sites.md#which-files-a-page-loads)).

## The package did not load

The console says which language the page asked for and which there are:

```text
no playground package for "pyton": there are python, lua (http://localhost:8000/paidia/index.json)
```

Correct the name in `language`, or add the language to your command: `paidia site` writes the directory anew
with the packages that you name, so name them all.

## A file is missing

The reader sees "The page may have changed since you opened it. Copy your code first, then load the page
again." That is right after you published a new version. If a reload does not help, a file is not where the
page looks for it. The console has the address, with `HTTP 404`.

- **`index.json` is missing.** The page looks in the wrong place. A script that comes from the playgrounds
  directory looks beside itself. One in a bundle looks at `/paidia/`, unless the integration's option or
  `configure({ base })` says otherwise.
- **Another file is missing.** The directory was copied in part, or an old one was copied over a new one. Run
  `npx paidia verify public/paidia`, build it again and deploy all of it.

The error can also be that a file came and is another one than the build wrote. Then something between your
build and the reader has changed it, such as a CDN that rewrites scripts or HTML.

## The engine could not start

The program's frame came, but it cannot be used. The console's line begins with `the sandbox frame`:

| The line goes on | Do |
|---|---|
| `did not open: this page's Content-Security-Policy refuses it: add 'self' to its frame-src` | add `frame-src 'self'` to your page's policy ([hosts.md](hosts.md#the-pages-policy)) |
| `comes with X-Frame-Options: DENY` | your server adds this header to every file. Take it off the frames: build the header file with `--x-frame-options detach` |
| `comes without its own Content-Security-Policy` | your server gives the frames your page's policy, or none of theirs. Use the header file from `paidia headers` ([hosts.md](hosts.md)), or a middleware ([server-frameworks.md](server-frameworks.md#the-headers-of-the-frames)) |
| `answered HTTP 404` | see [A file is missing](#a-file-is-missing) |

"The part of the page that runs the code did not load" means that the frame never answered. If it happens in
your browser alone, it is most likely a content blocker. Try a private window with no extensions.

## The download failed

- **Your page's policy refuses it.** The console says `add 'self' to its connect-src`. Do that
  ([hosts.md](hosts.md#the-pages-policy)).
- **The connection broke.** The reader presses Run again.

## This language cannot run here

The language's builds need something that this page or browser does not have. The error in the console says
what, for each of them. Three causes are common:

- **The language runs only on a server.** Give the site one ([remote.md](remote.md)).
- **It needs threads, and your host sends no headers.** See [hosts.md](hosts.md), and
  [browsers.md](browsers.md) for the browsers that have none.
- **You have left that build out** with `variants`, `variant` or `--threads off`
  ([sites.md](sites.md#which-variant-runs)).

## A code block stays a code block

This is about plain code blocks that `data-upgrade` or `upgrade()` should turn into playgrounds.

- **The directory has no such language.** The console says, among its information lines:
  `upgrade() leaves the "pyton" blocks as they are: there are packages for python, lua`.
- **The block names no language,** or your generator writes it in another way. Look at the block in the page's
  HTML and compare it with [the table of generators](generators.md#docs-generators).
- **The script tag** has to stand in `<head>`, and there may be only one with `data-upgrade`.

A fence that a Markdown plugin or `paidia pages` reads needs the word `playground` after its language. A
misspelt word fails the build with a sentence that names it ([fences.md](fences.md#mistakes)).

## It runs, but not as you expect

| What happens | Why |
|---|---|
| the reader's code is gone after a reload | nothing is stored unless you say `storage` and give the playground an `id` ([playgrounds.md](playgrounds.md#keep-the-readers-code)) |
| you still see old code after changing the page | your own edits were stored in this browser. Press Reset, or open the page with `?pg-storage=off` in its address |
| `autorun` does nothing | the code came from a link, the setting `sandbox: { autorun: "off" }` holds, or the playground is not in view yet |
| the program cannot open an address | a program has no network by default ([sandbox.md](sandbox.md#network)) |
| a program with a long loop ends by itself | the time limit of the output, which you can change with `run-timeout` ([elements.md](elements.md)) |
| colours or size jump when the page loads | the stylesheet `element/static.css` is not linked, or a default is set only in `configure()` ([sites.md](sites.md#defaults-for-every-playground)) |

## Tell it from a script

`playground.state.error` holds a `code`, such as `package-not-found`, `file-not-found`, `frame-headers`,
`frame-policy` or `no-variant`, and the `message` that the console shows. The event `playground-state` tells
of each change ([elements.md](elements.md)). For a page with an interface of its own, see
[model.md](model.md#a-page-with-its-own-interface).

If you cannot find the cause, ask in [the project's repository](https://github.com/paidia-dev/paidia), with
the console's lines and what `paidia verify` prints.
