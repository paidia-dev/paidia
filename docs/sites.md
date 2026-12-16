# Any site that produces HTML

Playgrounds work on a page however it is made: a static generator, a server framework, a
framework that morphs or swaps its HTML, a front end written in Rust, C# or Elm. The page
needs the script, the elements' markup and, for a site's own server, the headers. No package in
another language's ecosystem is needed or planned; each recipe below is text to copy.

Versions are the latest stable release on 2026-12-06 unless a row says otherwise. Generators'
output was produced by running that version; the server and front-end recipes use APIs that are
stable across recent releases, and are not run by this repository's checks.

## The script

One tag in `<head>` (README, "A page with no build"):

```html
<script type="module" crossorigin="anonymous" integrity="sha384-…"
  src="https://cdn.jsdelivr.net/npm/paidia@1.0.0/cdn/embed.js"
  data-sources="https://cdn.jsdelivr.net/npm/@scope/language@1.0.0/cdn/ sha256-…"
  data-upgrade="pre > code[class*='language-']"></script>
```

A site that serves its own built directory loads `/paidia/element/define.js` instead
(`data-upgrade` works on it too). The elements need no build step and no framework.

### A bundler, or the files as they are

The npm package `paidia` holds the framework twice. Use one of the two on a page.

| The site | Uses | How |
|---|---|---|
| builds its scripts with a bundler (Vite, webpack, esbuild, a framework's own build) | `dist/` | `import "paidia/element/define"`, or a wrapper (`paidia/react`, …); the exports of the model, the elements, the wrappers and the tools point there |
| loads files as they are, from its own origin | `cdn/` | a script tag for the built directory's `element/define.js`, or for `cdn/element/define.js` of the package |
| loads files as they are, from another origin (a CDN) | `cdn/` | `embed.js` above, or `defineFrom()` of `paidia/loader` (README, "A page with no build") |

- **Never load `dist/` from a CDN.** It has no table of hashes, so nothing checks its files, and a browser
  cannot find the packages it imports by name. `cdn/` holds everything, and the loader checks each
  file before it runs.
- **Not both on one page.** The second copy does not start: its `configure()` and its playgrounds fail
  with the error `two-copies`. The exception is a wrapper (`paidia/react`, …) beside the script tag: it uses the elements
  the page has, and the console says once that its own copy is not used. Such a page calls
  `configure()` from the script's address (`import { configure } from "/paidia/element/define.js"`).
  A test that loads the modules anew in the same DOM environment (`vi.resetModules()`, say) gets `two-copies` too,
  at the second `configure()`: give each start an environment of its own.
- **A bundled site keeps its playgrounds directory** (frames, packages) on its own origin, at `/paidia/` or
  where `configure({ base })` says.

## Content and configuration

A page's content may be written by others (Markdown from users, a CMS). So an element takes
its code, its language and a few harmless attributes from the content, and nothing that changes
what may run: `src`, `remote`, `base`, `storage`, `share`, `load`, the sandbox and the rest come
from the site's own script (`configure()`) or its own templates, never from Markdown (AGENTS.md,
rule 5). `upgrade()` enforces it with an allowlist of `data-pg-*` attributes
(`id`, `depends-on`, `markers`, `argv`, `inputs`, `title`, `label`, `tabs`, `editor`, `readonly`,
`autorun`): the attribute table's `content` column (`packages/data/attributes.ts`, D139). A
`session`, which joins the environment of the site's own cells (D98), comes from a fence only
where the site's build allows it (`allow`), never from `upgrade()`.

## Forms and events

`<paidia-playground>` is form-associated: give it a `name` and a form submits the code
(`value`), with `reset`, `disabled` and `form` as a `<textarea>` has them. Before its code has
loaded the form gets the page's text. Events (`playground-change`, `input`, `change`, and the
rest in [elements.md](elements.md)) bubble, are composed, have lowercase dashed names and a
JSON detail, so any framework's event syntax can listen to them.

```html
<form method="post" action="/save">
  <paidia-playground name="code" language="python">
    <pre><code>print("hi")</code></pre>
  </paidia-playground>
  <button>Save</button>
</form>
```

## Pages that morph or swap their HTML

A morph (idiomorph, in htmx 4, Turbo 8, Datastar and others) makes the live DOM equal the HTML
the server sent, node by node. The elements keep the guarantees of
[elements.md](elements.md) ("For a page that produces HTML"):

- **Nothing to do for a written element.** Give each playground an `id`, so the morph matches the
  old element with the new one. The same HTML keeps the reader's edits and focus; new text in the
  markup is the site's new text and replaces the reader's; a new element or a clone starts from
  the page's text.
- **No `upgrade()` on a morphing page.** `upgrade()` wraps a `<pre>` the server did not write,
  so the next morph removes the wrapper, and the reader's edits with it. Write the element in
  the server's HTML instead. With `observe` (below) a morph that restores a plain block is
  upgraded again, from the page's text.
- **Keep an element out of the morph** when its HTML is not the server's to decide:
  `data-turbo-permanent` (Turbo), `hx-preserve` (htmx; needs an `id` in the response too),
  `data-ignore-morph` (Datastar), `wire:ignore` (Livewire), `phx-update="ignore"` (LiveView).

| Framework | Checked | Morph | Notes |
|---|---|---|---|
| htmx | 2.0.11, 4.0.2 (next), 2026-12-06 | htmx 4: `hx-swap="innerMorph"` or `outerMorph`, built in | an element in the new content is a new element: the elements need no extension. `hx-preserve` keeps a playground across a swap |
| Turbo | 8.0.23, 2026-12-06 | `<meta name="turbo-refresh-method" content="morph">` | `data-turbo-permanent` leaves an element unmorphed |
| Datastar | 1.0.5, 2026-12-06 | patching elements morphs | `data-ignore-morph` skips an element and its children |
| Phoenix LiveView | 1.2.15 (Phoenix 1.8.17), 2026-12-06 | the patch is a DOM morph | `phx-update="ignore"` for an element the server should not touch; an element with a hook needs a unique `id` |
| Livewire | 4.4.11, 2026-12-06 | morph | `wire:ignore` skips an element's contents |

Listening to `playground-change` from a server framework: a small script on the page copies the
value into a hidden field or posts it (`fetch`); or use the framework's own event binding where
it has one (`hx-trigger="playground-change"` in htmx, `data-on:playground-change` in Datastar).

## Docs generators

Each generator writes a fenced block as markup of its own. `upgrade()` reads the language from
the block's markup, on the `<code>`, the `<pre>` or the one or two `<div>`s around it, then
wraps the `<pre>`. Colouring the generator added is read as text. A playground needs the
language to be in the site's index.

| Generator | Checked | The block | Selector |
|---|---|---|---|
| Hugo | 0.170.0, 2026-12-06 | `<div class="highlight"><pre><code class="language-go" data-lang="go">` | the default |
| MkDocs | 1.6.1, 2026-12-06 | `<pre><code class="language-python">` | the default |
| MkDocs Material | 9.7.7 (pymdownx 11.0.2), 2026-12-06 | `<div class="language-python highlight"><pre><span></span><code>`, with `pygments_lang_class: true` in `pymdownx.highlight` | `div.highlight > pre` |
| Sphinx, MyST | 9.1.0, 5.1.0, 2026-12-06 | `<div class="highlight-python notranslate"><div class="highlight"><pre>`, no `<code>` | `div[class*='highlight-'] > .highlight > pre` |
| Jekyll | 4.4.1, 2026-12-06 | a fence: `<div class="language-python highlighter-rouge"><div class="highlight"><pre class="highlight"><code>`; a `highlight` tag: `<figure class="highlight"><pre><code class="language-ruby" data-lang="ruby">` | `div.highlighter-rouge pre` and the default |
| Zola | 0.23.6, 2026-12-06 | `<pre class="giallo"><code data-lang="python">` | `pre > code[data-lang]` |
| mdBook | 0.5.4, 2026-12-06 | `<pre><code class="language-python hljs">` | the default |
| Pandoc | 3.11, 2026-12-06 | `<div class="sourceCode"><pre class="sourceCode python"><code class="sourceCode python">` | `pre.sourceCode` |

The language is the first of these, on each node from the `<code>` outward: a class
`language-x`, `lang-x` or `highlight-x`; `data-lang` or `data-language`; the class beside
`sourceCode`. The aliases a language package lists apply.

Limits, from the generators' output:

- Line numbers written into the code's text (Hugo's `linenos=inline`, Sphinx's `:linenos:`, a
  span with a number in front of each line) become part of the code. Use a table layout
  (Hugo `linenos=table`) or CSS line numbers.
- Output with no language (Pandoc with highlighting off, a fence with none, Material without
  `pygments_lang_class`) has nothing to read. Give `upgrade()` the language:
  `upgrade("pre", { language: "python" })`, or write the element.
- A page's `<pre>` moves into the element, and the generator's wrapper `<div>` stays around it.
  Style the chrome (a copy button, a title bar) with the wrapper's own CSS, or hide it with
  `:has(> paidia-playground)`.

Alternatively write the element around the fence in the Markdown, where the generator allows
raw HTML: it works with no `upgrade()` and no selector.

**Instant navigation.** A theme that swaps the page's content without a reload (Material's
`navigation.instant`) adds blocks after the first pass. Pass `observe`: the script's `data-upgrade` does, and
`upgrade(selector, { observe: true, signal })` stops with the signal. Written elements work as
they are.

```js
const stop = new AbortController();
await upgrade("pre > code[class*='language-']", { observe: true, signal: stop.signal });
```

## Server frameworks and headers

The sandbox frames need headers of their own, on their paths. A site on a host with a file
format uses `paidia headers <dir> --base /paidia/ --for cloudflare|netlify|nginx|caddy`
([hosts.md](hosts.md)). A framework that sets headers in code takes the same rules as data:

```sh
paidia headers dist/paidia --base /paidia/ --for json > config/paidia-headers.json
```

The file is a list of `{ "path", "name", "value" }`: a `path` is exact, or ends in `*`
(a prefix). Apply the entries in the order the list gives them (general paths first, the frame
paths last), each one whose path matches the request:

- a string `value` **sets** the header (replaces the value; never appends);
- `"value": null` **removes** the header. A rule's removals come before its sets: the frame
  documents' `Content-Security-Policy` replaces the site's own, and with `--x-frame-options
  detach` an `X-Frame-Options: DENY` the site sends is removed from them.

| Framework | Checked | Where |
|---|---|---|
| Rails | 8.1.4.1, 2026-12-06 | a Rack middleware |
| Django | 6.1.4, 2026-12-06 | a middleware class |
| Phoenix | 1.8.17, 2026-12-06 | a plug in the endpoint |
| Laravel | 13.45.0, 2026-12-06 | a middleware |
| ASP.NET Core | 11.0, 2026-12-06 | a middleware in `Program.cs` |

```ruby
# Rails: config/application.rb, config.middleware.use PaidiaHeaders
class PaidiaHeaders
  RULES = JSON.parse(File.read(Rails.root.join("config/paidia-headers.json")))
  def initialize(app) = @app = app
  def call(env)
    status, headers, body = @app.call(env)
    RULES.each do |r|
      next unless File.fnmatch?(r["path"], env["PATH_INFO"])
      r["value"].nil? ? headers.delete(r["name"]) : headers[r["name"]] = r["value"]
    end
    [status, headers, body]
  end
end
```

```python
# Django: settings.MIDDLEWARE, last entry
import fnmatch, json
RULES = json.load(open(BASE_DIR / "config/paidia-headers.json"))

class PaidiaHeaders:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        for r in RULES:
            if fnmatch.fnmatchcase(request.path, r["path"]):
                if r["value"] is None:
                    response.headers.pop(r["name"], None)
                else:
                    response[r["name"]] = r["value"]
        return response
```

```elixir
# Phoenix: lib/my_app_web/paidia_headers.ex; `plug MyAppWeb.PaidiaHeaders` in the endpoint
defmodule MyAppWeb.PaidiaHeaders do
  import Plug.Conn
  @rules "config/paidia-headers.json" |> File.read!() |> Jason.decode!()

  def init(opts), do: opts

  def call(conn, _opts) do
    register_before_send(conn, fn conn ->
      Enum.reduce(@rules, conn, fn %{"path" => path, "name" => name, "value" => value}, conn ->
        prefix = String.trim_trailing(path, "*")
        matches = conn.request_path == path or (prefix != path and String.starts_with?(conn.request_path, prefix))
        cond do
          not matches -> conn
          is_nil(value) -> delete_resp_header(conn, String.downcase(name))
          true -> put_resp_header(conn, String.downcase(name), value)
        end
      end)
    end)
  end
end
```

```php
// Laravel: a middleware in the global stack
public function handle($request, Closure $next)
{
    $response = $next($request);
    foreach (json_decode(file_get_contents(config_path('paidia-headers.json')), true) as $r) {
        if (fnmatch($r['path'], '/'.ltrim($request->path(), '/'))) {
            if ($r['value'] === null) {
            $response->headers->remove($r['name']);
        } else {
            $response->headers->set($r['name'], $r['value']);
        }
        }
    }
    return $response;
}
```

```csharp
// ASP.NET Core: Program.cs, before the static files
var rules = JsonSerializer.Deserialize<List<Rule>>(File.ReadAllText("paidia-headers.json"))!;
app.Use(async (context, next) =>
{
    context.Response.OnStarting(() =>
    {
        foreach (var r in rules)
            if (Matches(r.Path, context.Request.Path.Value!))
            {
                if (r.Value is null) context.Response.Headers.Remove(r.Name);
                else context.Response.Headers[r.Name] = r.Value;
            }
        return Task.CompletedTask;
    });
    await next();
});
record Rule(string Path, string Name, string? Value);
static bool Matches(string pattern, string path) =>
    pattern.EndsWith('*') ? path.StartsWith(pattern[..^1], StringComparison.Ordinal) : path == pattern;
```

The JSON keys are `path`, `name` and `value`; configure the deserializer to ignore case.
Run `paidia verify` on the built directory, and open a frame's URL once to confirm its policy.

## Front ends in other languages

The elements are custom elements: a front end that can write a tag, set an attribute or a
property and listen to an event can use them. Load the script (above) in the page shell, then:

| Front end | Checked | Use |
|---|---|---|
| Leptos | 0.8.23, 2026-12-06 | `view! { <paidia-playground language="python" attr:name="code"> … }`; the event: `ev::Custom::new("playground-change")` with `.on(…)` |
| Dioxus | 0.7.10, 2026-12-06 | `rsx! { paidia-playground { language: "python" } }`; listen with a `web_sys` `EventListener` on the element (`onmounted`), the event is not one of Dioxus's own |
| Yew | 0.23.0, 2026-12-06 | `html! { <paidia-playground language="python" /> }`; listen with `gloo::events::EventListener` on a `NodeRef` |
| Blazor | .NET 11.0 (10.0 LTS), 2026-12-06 | `<paidia-playground language="python" />` in a component; the event: `blazor.registerCustomEventType('playground-change', { createEventArgs: e => ({ value: e.detail.value }) })` in a JavaScript initializer, an `[EventHandler("onplayground-change", typeof(PlaygroundChangeArgs))]` class named `EventHandlers`, and `@onplayground-change="…"` on the element. The event bubbles, which Blazor needs |
| Elm | 0.19, 2026-12-06 | `Html.node "paidia-playground" [ Html.Attributes.attribute "language" "python" ] []`; the event: `Html.Events.on "playground-change" decoder` |

Blazor, Leptos and Yew re-render from their own tree: write the code as the element's text once
and bind later changes through the `value` property, which the element's echo rule makes safe
(a write of the text the element just reported is ignored).

Dioxus, Yew and Elm are listed with the syntax of their current docs; their event hooks have no
typed support for these events, so a listener on the element is the portable way.
