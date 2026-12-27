# Documentation generators

For somebody whose site is made from Markdown by a generator. The code fences of your pages become
playgrounds, and one of them can be an exercise that checks itself. For a site with Astro, read
[course.md](course.md) instead.

## Which way for which generator

There are three ways, and they differ in how much of a fence they can read. A fence is a code block between
lines of three backticks. Its **words** are what stands after the language, as in
`python playground id="area"`.

| Generator | Way | An exercise is written |
|---|---|---|
| Docusaurus | [a plugin](#docusaurus) | as fences |
| VitePress, Eleventy, and others on markdown-it, unified or MDX | [a plugin](fences.md#the-plugins) | as fences |
| mdBook, Hugo | [`paidia pages`, after the generator](#with-a-fences-words) | as fences |
| MkDocs, Material for MkDocs | [the script on the page](#mkdocs) | in HTML |
| Sphinx, MyST, Jekyll, Zola, Pandoc | [the script on the page](#docs-generators) | in HTML |

Each needs a playgrounds directory, which holds the languages. `npx paidia site` writes it
([sites.md](sites.md#install)).

## Docusaurus

1. Install the framework and a language, and write the playgrounds directory into `static/`:

   ```sh
   npm install @paidia/core @paidia/lang-python
   npx paidia site static/paidia --base /paidia/ node_modules/@paidia/lang-python
   ```

2. Add the plugin, the script and the stylesheet to the configuration:

   ```js
   // docusaurus.config.js
   import { remarkPlaygrounds } from "@paidia/core/remark";

   const playgrounds = { dir: "static/paidia", base: "/paidia/", script: false };

   export default {
     // title, url and the rest, as your site has them
     baseUrl: "/",
     scripts: [{ src: "/paidia/element/define.js", type: "module" }],
     stylesheets: ["/paidia/element/static.css"],
     presets: [
       ["classic", { docs: { beforeDefaultRemarkPlugins: [[remarkPlaygrounds, playgrounds]] } }],
     ],
   };
   ```

   If your `baseUrl` is not `/`, put it in front of each address that begins with `/paidia/`. `script: false`
   leaves the script tag to the configuration: React, which draws the pages, would not run one that stands in
   a page.

3. Write a fence with the word `playground`. The fences before it are the parts of an exercise:

   ````md
   ```python tests
   def test_double():
       assert double(2) == 4
   ```

   ```python solution
   def double(x):
       return x + x
   ```

   ```python playground id="double"
   def double(x):
       return 0
   ```
   ````

[fences.md](fences.md) has all the words. The plugin was tried with the compiler that Docusaurus uses for its
pages (`@mdx-js/mdx` 3), and with React's rendering of the result. The configuration is written from the
documents of Docusaurus 3.10.2 and was not run.

## MkDocs

1. Let your theme load the script. In `mkdocs.yml`, name a directory for changes to the theme:

   ```yaml
   theme:
     name: mkdocs
     custom_dir: overrides
   ```

   and in it, `overrides/main.html`:

   ```html
   {% extends "base.html" %}
   {% block extrahead %}
     <link rel="stylesheet" href="/paidia/element/static.css">
     <script type="module" src="/paidia/element/define.js"
       data-upgrade="pre > code[class*='language-']"></script>
   {% endblock %}
   ```

2. Build the site, then write the playgrounds directory into it. Do so after each build, since `mkdocs build`
   empties `site/`:

   ```sh
   mkdocs build
   npx paidia site site/paidia --base /paidia/ node_modules/@paidia/lang-python
   ```

   Do not keep the directory under `docs/`: it holds a file `licenses.md`, of which MkDocs would make a page.

Now each code block in a language of the directory is a playground, and the other blocks stay as they are.

**An exercise is HTML,** because MkDocs keeps nothing of a fence but its language. Put a `<div>` around it,
each on a line of its own:

```html
<div>
<paidia-playground id="double" language="python">
<pre><code>def double(x):
    return 0
</code></pre>
<template data-tests>
def test_double():
    assert double(2) == 4
</template>
<template data-solution>
def double(x):
    return x + x
</template>
</paidia-playground>
</div>
```

Without the `<div>`, Markdown reads the lines inside as text, and the tests lose their indentation. In HTML,
write `<` in the code as `&lt;` and `&` as `&amp;`.

The search of MkDocs finds the text of the page, and so the solution's.

**With Material for MkDocs,** the language of a block has to be switched on, and the selector is another one:

```yaml
markdown_extensions:
  - pymdownx.highlight:
      pygments_lang_class: true
```

```html
<script type="module" src="/paidia/element/define.js" data-upgrade="div.highlight > pre"></script>
```

## Docs generators

`data-upgrade` on the one script tag in `<head>` turns the plain code blocks of a page into playgrounds. Its
value is a selector for the blocks. The language is read from the block's own markup, and it has to be one
that the playgrounds directory holds.

| Generator | Checked | The block | Selector |
|---|---|---|---|
| Hugo | 0.170.0, 2026-12-06 | `<div class="highlight"><pre><code class="language-go" data-lang="go">` | the default |
| MkDocs | 1.6.1, 2026-12-27 | `<pre><code class="language-python">` | the default |
| MkDocs Material | 9.7.7 (pymdownx 11.0.2), 2026-12-06 | `<div class="language-python highlight"><pre><span></span><code>`, with `pygments_lang_class: true` in `pymdownx.highlight` | `div.highlight > pre` |
| Sphinx, MyST | 9.1.0, 5.1.0, 2026-12-06 | `<div class="highlight-python notranslate"><div class="highlight"><pre>`, no `<code>` | `div[class*='highlight-'] > .highlight > pre` |
| Jekyll | 4.4.1, 2026-12-06 | a fence: `<div class="language-python highlighter-rouge"><div class="highlight"><pre class="highlight"><code>`; a `highlight` tag: `<figure class="highlight"><pre><code class="language-ruby" data-lang="ruby">` | `div.highlighter-rouge pre` and the default |
| Zola | 0.23.6, 2026-12-06 | `<pre class="giallo"><code data-lang="python">` | `pre > code[data-lang]` |
| mdBook | 0.5.4, 2026-12-06 | `<pre><code class="language-python hljs">` | the default |
| Pandoc | 3.11, 2026-12-06 | `<div class="sourceCode"><pre class="sourceCode python"><code class="sourceCode python">` | `pre.sourceCode` |

The default selector is `pre > code[class*='language-']`. From a script of a bundle, `upgrade(selector)` of
`@paidia/core/element` does the same ([playgrounds.md](playgrounds.md#code-blocks-that-become-playgrounds)).

**How the language is found.** On each node from the `<code>` outward, up to two `<div>`s around the `<pre>`,
the first of these counts: a class `language-x`, `lang-x` or `highlight-x`; then `data-lang` or
`data-language`; then the class beside `sourceCode`. The other names that a language package lists count too.
Colouring that the generator added is read as text.

**What can go wrong:**

- **Line numbers that are written into the code's text** become part of the code. Hugo's `linenos=inline`,
  Sphinx's `:linenos:` and a span with a number in front of each line do that. Use a table (Hugo:
  `linenos=table`) or line numbers made by CSS.
- **A block that names no language** stays a block: Pandoc with highlighting off, a fence with none, Material
  without `pygments_lang_class`. Say the language in a script: `upgrade("pre", { language: "python" })`.
- **The generator's own box** stays around the playground, since only the `<pre>` moves into it. Style a copy
  button or a title bar in it with your own CSS, or hide it with `:has(> paidia-playground)`.
- **A `solution` stays a block that every reader sees.** `upgrade()` reads the code and its language, and
  nothing else of the fence. Write an exercise in HTML, as [under MkDocs](#mkdocs), where your generator lets
  HTML through.

**Instant navigation.** A theme that swaps the page's content without a reload (Material's
`navigation.instant`) adds blocks after the first look. `data-upgrade` watches for them. In a script, pass
`observe`, and end it with the signal:

```js
const stop = new AbortController();
await upgrade("pre > code[class*='language-']", { observe: true, signal: stop.signal });
```

Playgrounds that you wrote as elements need neither.

### With a fence's words

`paidia pages`, run after the generator, writes what a Markdown plugin would
([fences.md](fences.md#what-a-plugin-writes)), if the generator keeps the words of a fence in its HTML. mdBook
does, and Hugo does with a small template. Write your fences as in [fences.md](fences.md), then:

```sh
paidia pages <site> <playgrounds>
```

`<site>` is what the generator wrote, and `<playgrounds>` the playgrounds directory.

- **Each fence that says `playground` becomes one,** with its `id`, its marks and its code coloured. The parts
  before it (`setup`, `tests`, `stdin`, `hint`, `solution`, `expected`) are in it. The other blocks stay the
  generator's.
- **Then it runs them.** It answers notes, computes outputs and runs every playground, as
  [building.md](building.md#a-built-sites-pages) says. That runs the pages' code on your machine. For pages of
  other people, add `--no-execute` ([building.md](building.md#the-build-runs-your-pages-code)).
- **Link the stylesheet yourself:** `element/static.css`, in the generator's `<head>`. The script tag is added
  to a page that has none.

| Option | For |
|---|---|
| `--base <path>` | where your site serves the playgrounds, if not at `/paidia/` |
| `--allow <name>` | an option that a fence may use only with your word, such as `--allow notes --allow toolbar` ([fences.md](fences.md#allow-and-defaults)) |
| `--tab-groups <label>` | joining neighbouring fences with the word `tab` into one group ([fences.md](fences.md#tabs)) |

**mdBook** (0.5.4) keeps the words of every fence. A few things differ:

- It reads a comma as a space, in quotes too. Write `{1} {3-5}` for `{1,3-5}`, and a title without one.
- `print.html` holds the playgrounds of all chapters. Give each `id` once in the book, or turn that page off
  (`[output.html.print]`, `enable = false`).
- The search finds the text of every fence, a solution's too. Take a chapter out of it with
  `"chapter.md" = { enable = false }` under `[output.html.search.chapter]`.
- Around Rust code with no `fn main` mdBook writes one, and the playground shows it. Write your own.
- The `<head>` is `theme/head.hbs`.

**Hugo** (0.172.3) drops the words, but gives attributes in braces to a render hook. Save this as
`layouts/_default/_markup/render-codeblock.html`. A fence without a class stays as Hugo draws it:

```go-html-template
{{- if .Attributes.class -}}
  {{- $words := slice -}}
  {{- range $name, $value := .Attributes -}}
    {{- $word := cond (eq $name "class") $value (printf "%s=%q" $name (string $value)) -}}
    {{- $words = $words | append $word -}}
  {{- end -}}
  <pre><code class="language-{{ .Type }}" data-meta="{{ delimit $words " " }}">{{ .Inner }}</code></pre>
{{- else -}}
  {{ (transform.HighlightCodeBlock .).Wrapped }}
{{- end -}}
```

A bare word of a fence is then written as a class, with a dot before it, and the rest is as it was. Marks such
as `{2}` cannot be written:

````md
```python {.solution}
print(6 * 7)
```

```python {.playground .precompute id=area title="Area"}
print(0)
```
````
