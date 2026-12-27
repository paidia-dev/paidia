# A course or a documentation site

This page goes from an empty directory to a site of Markdown pages whose code runs, with an exercise that
checks itself. It uses [Astro](https://astro.build), Python and JavaScript, and you need Node.js. With another
generator the same Markdown works in many cases ([generators.md](generators.md)).

## The project

**Set it up.** Make the project, install the packages and write the languages into the directory
`playgrounds`:

```sh
npm init -y && npm pkg set type=module
npm install astro @paidia/core @paidia/astro @paidia/lang-python @paidia/lang-javascript
npx paidia site playgrounds node_modules/@paidia/lang-python node_modules/@paidia/lang-javascript
```

Run the last command again when you update a package or add a language. Keep the directory out of version
control.

<!-- unpublished -->
The npm packages of the framework and of the languages come out with 1.0.0. Until then Nix builds the languages
and writes the directory:

```sh
nix build github:paidia-dev/languages#python --out-link python
nix build github:paidia-dev/languages#javascript --out-link javascript
nix run github:paidia-dev/paidia -- site playgrounds python javascript
```

`@paidia/core` and `@paidia/astro` come [from the store](frameworks.md#installing-from-the-nix-store).
<!-- /unpublished -->

**Configure it.** This is the whole configuration, `astro.config.mjs`:

```js
// astro.config.mjs
import paidia from "@paidia/astro";
import { defineConfig } from "astro/config";

export default defineConfig({
  integrations: [
    paidia({
      dir: "playgrounds",
      base: "/paidia/",
      host: "cloudflare",
      precompute: "all",
      tabGroups: { label: "Language", sync: "language" },
    }),
  ],
  // A strict policy refuses the colours of Astro's own highlighter, which are style attributes. Prism writes
  // classes, for a stylesheet of yours.
  security: { csp: true },
  markdown: { syntaxHighlight: "prism" },
});
```

`precompute: "all"` runs every playground when the site builds and puts its output into the page. A reader
sees it before anything of Python is downloaded.

**Write a page** as `src/pages/index.md`, such as [the one below](#a-page). Then run `npx astro dev` and open
the address that it prints. `npx astro build` writes the site to `dist/`, and computes the outputs.

## A page

A fence with the word `playground` becomes one, and a plain fence stays a listing:

````md
# Functions

A function gives back what stands after `return`:

```python playground
def square(n):
    return n * n

print(square(12))
```

The same in two languages:

```python playground tab
print(sum([1, 2, 3]))
```

```javascript playground tab
console.log([1, 2, 3].reduce((a, b) => a + b));
```

Your turn: `double` should give twice its argument.

```python tests
def test_double():
    assert double(2) == 4
    assert double(-1) == -2
```

```python hint
Twice a number is a sum.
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

- **The exercise** has a Check button beside Run, which runs the tests and shows a verdict for each. The hints
  and the solution open when the reader asks. Each language has its own way to write a test ([the
  list](https://github.com/paidia-dev/languages/blob/main/docs/languages.md#tests)). Tests and solution are in the page's source,
  so nothing here is fit for a grade ([playgrounds.md](playgrounds.md#exercises)).
- **The tabs:** a reader who chooses JavaScript in one group has it in all others that offer it.
- **The build tests the course.** It runs every playground, and the solution of every exercise against its
  tests. One that ends with an error fails the build, with its page and its line. A program that is meant to
  fail says so with the word `fails` ([fences.md](fences.md#words-for-the-build)).
- **The page's title** and the way from page to page are the work of a
  [layout](https://docs.astro.build/en/basics/layouts/#markdown-layouts).

## The host

- **Cloudflare or Netlify:** publish `dist/`. `host: "cloudflare"`, or `"netlify"`, writes the file `_headers`
  that both read.
- **GitHub Pages:** it sends no headers. Set `host: "none"`: the policy is then in each page, and [a few
  protections are lost](hosts.md#hosts-without-headers-github-pages). If the site is not at the top of its
  domain (`https://name.github.io/course/`), set Astro's `base: "/course"` too: the playgrounds follow it.

Another host: [hosts.md](hosts.md).

## Further

| You want | Read |
|---|---|
| cells that build on earlier ones, a notebook, input, files beside the code | [playgrounds.md](playgrounds.md) |
| to keep a reader's code, or let them share it | [playgrounds.md](playgrounds.md#keep-the-readers-code) |
| everything that a fence can say | [fences.md](fences.md) |
| the options of the integration | [frameworks.md](frameworks.md#astro-and-the-markdown-plugins) |
| colours and a dark look, another language for the buttons | [styling.md](styling.md) |
| NumPy or other libraries | [the languages with Nix](https://github.com/paidia-dev/languages/blob/main/docs/nix.md#add-libraries) |
| pages by people you do not know | [building.md](building.md#the-build-runs-your-pages-code) |
