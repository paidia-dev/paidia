# Server frameworks

For a site whose pages come from Rails, Django, ASP.NET Core, Phoenix, Laravel or the like. This page says how
to send the headers that a playground's frames need, what to do where the server replaces parts of a page, and
how to use the elements in a front end written in another language than JavaScript. The playgrounds directory
itself is written as for any site ([sites.md](sites.md#with-npm-and-a-web-server)), into the directory of
static files that your framework or its web server sends.

## The headers of the frames

A program runs in a frame, a page of its own in the playgrounds directory. The frames need other headers than
your pages. Whoever sends the files of that directory has to send them:

- **A web server or a CDN in front of the framework.** Most deployed sites have one, such as nginx, Apache or
  Caddy, that sends `public/` itself. The framework never sees those requests, so the rules go into that
  server's file. `paidia headers` writes it ([hosts.md](hosts.md)):

  ```sh
  paidia headers public/paidia --base /paidia/ --host nginx
  ```

- **The framework.** Rails, Django with WhiteNoise, Phoenix and ASP.NET Core can send files. Then a middleware
  of yours sets the headers. It must stand before the one that sends static files, because that one answers
  without asking any middleware after it.

| Framework | Who sends the files | Where the rules go | Run with this recipe |
|---|---|---|---|
| Rails | its `ActionDispatch::Static`, from `public/` | a Rack middleware, first in the stack | 7.2.3, 2026-12-26 |
| Django | WhiteNoise, from `WHITENOISE_ROOT` | a middleware, above WhiteNoise's line | 5.2.19 with WhiteNoise 6.12, 2026-12-26 |
| ASP.NET Core | `UseStaticFiles`, from `wwwroot/` | a middleware in `Program.cs`, before it | 10.0, 2026-12-26 |
| Phoenix | `Plug.Static`, from `priv/static/` | a plug in the endpoint, before `plug Plug.Static` | not run; written from the documents of 1.8.17 |
| Laravel | the web server, from `public/` | the web server's file (above). A middleware of Laravel's never sees them | |

### Rules for a middleware

Write the rules as data, again whenever you build the directory. `public/` stands for your framework's
directory of static files:

```sh
paidia headers public/paidia --base /paidia/ --json > config/paidia-headers.json
```

The file is a list of `{ "path", "name", "value" }`. For each request, take the entries whose `path` matches
it and apply them in the order of the list:

- **A `path`** is exact, or ends in `*` and is a prefix.
- **A string as `value`** sets the header. It replaces what is there, and never adds to it.
- **`null` as `value`** removes the header.

The order matters. General paths come first and the frames' last, and what removes a header comes before what
sets it. So a frame's own `Content-Security-Policy` replaces your site's. With `--x-frame-options detach`, an
`X-Frame-Options: DENY` that your site sends is taken off the frames.

### Ask the server

This asks your server for every frame and checks the headers of each answer, on your own machine or after a
deploy ([hosts.md](hosts.md#the-live-site)). The headers of your pages do not show whether the frames have
theirs.

```sh
paidia verify public --base /paidia/ --online http://localhost:3000
```

### Rails

In `config/application.rb`. The class goes above the application's, and the last line into it:

```ruby
class PaidiaHeaders
  RULES = JSON.parse(File.read(File.join(__dir__, "paidia-headers.json")))
  def initialize(app) = @app = app
  def call(env)
    status, headers, body = @app.call(env)
    RULES.each do |r|
      next unless File.fnmatch?(r["path"], env["PATH_INFO"])
      # A header may be there under its name in other letters: "cache-control".
      headers.delete_if { |name, _| name.casecmp?(r["name"]) }
      headers[r["name"].downcase] = r["value"] if r["value"]
    end
    [status, headers, body]
  end
end

    config.middleware.insert_before 0, PaidiaHeaders
```

### Django

```python
# settings.py: MIDDLEWARE = ["mysite.paidia.PaidiaHeaders", "whitenoise.middleware.WhiteNoiseMiddleware", …]
# mysite/paidia.py
import fnmatch, json
from django.conf import settings

RULES = json.loads((settings.BASE_DIR / "config/paidia-headers.json").read_text())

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

`manage.py runserver` sends what is under `STATIC_URL` by itself, past every middleware. In development a
directory there has no such headers: start the server with `--nostatic`, and WhiteNoise sends the files.

### ASP.NET Core

```csharp
// Program.cs
using System.Text.Json;
using Microsoft.Extensions.FileProviders;

var builder = WebApplication.CreateBuilder(args);
var app = builder.Build();

var rules = JsonSerializer.Deserialize<Rule[]>(
    File.ReadAllText(Path.Combine(app.Environment.ContentRootPath, "config/paidia-headers.json")),
    JsonSerializerOptions.Web)!;
app.Use(async (context, next) =>
{
    var path = context.Request.Path.Value!;
    context.Response.OnStarting(() =>
    {
        foreach (var r in rules.Where(r => r.Covers(path)))
            if (r.Value is null) context.Response.Headers.Remove(r.Name);
            else context.Response.Headers[r.Name] = r.Value;
        return Task.CompletedTask;
    });
    await next();
});
app.UseStaticFiles(new StaticFileOptions
{
    RequestPath = "/paidia",
    FileProvider = new PhysicalFileProvider(Path.Combine(app.Environment.WebRootPath, "paidia")),
    ServeUnknownFileTypes = true, // else a file such as a Python wheel is answered with 404
});
// The rest of the site.
app.Run();

// At the end of the file: a type comes after every statement.
record Rule(string Path, string Name, string? Value)
{
    public bool Covers(string path) =>
        Path.EndsWith('*') ? path.StartsWith(Path[..^1], StringComparison.Ordinal) : path == Path;
}
```

### Phoenix

`Plug.Static` sends only the directories that `static_paths/0` of `MyAppWeb` lists, so add `paidia` there.
This recipe was written from the documents and not run.

```elixir
# lib/my_app_web/endpoint.ex: `plug MyAppWeb.PaidiaHeaders` above `plug Plug.Static, …`
# lib/my_app_web/paidia_headers.ex
defmodule MyAppWeb.PaidiaHeaders do
  import Plug.Conn
  @external_resource "config/paidia-headers.json"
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

## Pages that change without a reload

htmx, Turbo, Datastar, LiveView and Livewire make the page equal to new HTML from the server, node by node.
This is called a morph. A playground survives it if you keep three rules:

- **Give each playground an `id`,** so that the morph finds the old element for the new one. If the HTML is
  the same, the reader keeps their edits and the focus. If the code in it is new, it replaces the reader's,
  and Reset brings it back. A new element, or a copy, starts from the page's text.
- **Write the element in the server's HTML,** and do not use `upgrade()` or `data-upgrade`. They put an
  element around a `<pre>` that the server knows nothing of, so the next morph removes it, and the reader's
  edits with it. With `observe`, the block becomes a playground again, but with the page's text.
- **Keep an element out of the morph** if the server should not decide its HTML: `data-turbo-permanent`
  (Turbo), `hx-preserve` (htmx, with an `id` in the response too), `data-ignore-morph` (Datastar),
  `wire:ignore` (Livewire) or `phx-update="ignore"` (LiveView).

[elements.md](elements.md#for-a-page-that-produces-html) says exactly what an element does to the page around
it.

| Framework | Checked | Morph | Notes |
|---|---|---|---|
| htmx | 2.0.11, 4.0.2 (next), 2026-12-06 | htmx 4: `hx-swap="innerMorph"` or `outerMorph`, built in | an element in the new content is a new element: the elements need no extension. `hx-preserve` keeps a playground across a swap |
| Turbo | 8.0.23, 2026-12-06 | `<meta name="turbo-refresh-method" content="morph">` | `data-turbo-permanent` leaves an element unmorphed |
| Datastar | 1.0.5, 2026-12-06 | patching elements morphs | `data-ignore-morph` skips an element and its children |
| Phoenix LiveView | 1.2.15 (Phoenix 1.8.17), 2026-12-06 | the patch is a DOM morph | `phx-update="ignore"` for an element the server should not touch; an element with a hook needs a unique `id` |
| Livewire | 4.4.11, 2026-12-06 | morph | `wire:ignore` skips an element's contents |

**To send the reader's code to your server,** put the playground in a form
([playgrounds.md](playgrounds.md#code-in-a-form)). To send it at each change, listen to `playground-change`:
in a small script that posts the code with `fetch` or copies it into a hidden field, or with your framework's
own words for an event, `hx-trigger="playground-change"` in htmx and `data-on:playground-change` in Datastar.

## Front ends in other languages

The elements are custom elements. A front end can use them if it can write a tag, set an attribute or a
property and listen to an event. Load the script in the page around your app
([sites.md](sites.md#with-npm-and-a-web-server)), then:

| Front end | Checked | Use |
|---|---|---|
| Leptos | 0.8.23, 2026-12-06 | `view! { <paidia-playground language="python" attr:name="code"> … }`; the event: `ev::Custom::new("playground-change")` with `.on(…)` |
| Dioxus | 0.7.10, 2026-12-06 | `rsx! { paidia-playground { language: "python" } }`; listen with a `web_sys` `EventListener` on the element (`onmounted`), the event is not one of Dioxus's own |
| Yew | 0.23.0, 2026-12-06 | `html! { <paidia-playground language="python" /> }`; listen with `gloo::events::EventListener` on a `NodeRef` |
| Blazor | .NET 11.0 (10.0 LTS), 2026-12-06 | `<paidia-playground language="python" />` in a component; the event: `blazor.registerCustomEventType('playground-change', { createEventArgs: e => ({ value: e.detail.code }) })` in a JavaScript initializer, an `[EventHandler("onplayground-change", typeof(PlaygroundChangeArgs))]` class named `EventHandlers`, and `@onplayground-change="…"` on the element. The event bubbles, which Blazor needs |
| Elm | 0.19, 2026-12-06 | `Html.node "paidia-playground" [ Html.Attributes.attribute "language" "python" ] []`; the event: `Html.Events.on "playground-change" decoder` |

- **Write the code once as the element's text,** and bind later changes to the property `value`, as Blazor,
  Leptos and Yew draw again from their own tree. A write of the text that is there changes nothing.
- **Do not write an old text back.** A front end may set `value` to what the event told it, but later than the
  event, as Blazor does on a server. Then it must write only a text that the event did not tell. An earlier
  one would take away what the reader has typed since.
- **Events in Dioxus, Yew and Elm** are listed with the syntax of their current documents. They have no typed
  support for these events, so a listener on the element works everywhere.
