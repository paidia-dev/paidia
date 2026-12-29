# Styling

For whoever designs the site. A playground looks native to its page without configuration: it takes the page's font and text colour, and mixes its lines and
tints from that colour, so it fits a white, a tinted and a dark page. You can change all of it from your own style sheet. Start with the change you want:

| You want | Do this |
|---|---|
| your colours, in light and dark | [set tokens](#your-colours-in-light-and-dark), or [take a theme preset](#theme-presets) |
| another font for the code | [`--pg-font-mono`](#another-font-for-the-code) |
| the output beside the code, wider or higher | [lay the parts out](#a-wider-or-higher-output) |
| other words on a button, or another name for a language | [say your own](#your-own-labels), [titles](#another-name-for-a-language) |
| buttons with icons, or another status ring | [fit the toolbar](#fit-the-toolbar-to-a-site) |
| a rule for something inside | [add a stylesheet](#adding-a-stylesheet) |
| none of the default look | [start from nothing](#starting-from-nothing) |

There are four ways, from the least to the most work:

1. [**Tokens**](#tokens): custom properties named `--pg-*`, for colours, fonts, sizes and spaces.
2. [**Parts**](#parts): one element of a playground, by `::part()`.
3. [**A stylesheet**](#adding-a-stylesheet) of yours inside every playground, for what has no part.
4. [**Nothing**](#starting-from-nothing): the default look dropped, and all of it written by you.

None needs a `<style>` element or a `style` attribute, so a strict Content Security Policy is not involved.

## Common changes

These go into your page's own style sheet, unless one says otherwise.

### Your colours, in light and dark

```css
:root {
  color-scheme: light dark; /* follow the reader's system */
  --pg-accent: light-dark(#0b6e4f, #7fd6b5); /* the Run button, the selection, the focus ring */
  --pg-code-bg: light-dark(#f4f1ea, #201f1c);
  --pg-border: light-dark(#d8d2c4, #45423a);
}
```

`light-dark(a, b)` takes the first colour on a light page and the second on a dark one. The text on Run turns black or
white by itself, whichever reads better on your accent. A browser without `contrast-color()` does not do that: for it, set
`--pg-accent-fg` too. If your site is always dark, say `color-scheme: dark` and give one colour. [Tokens](#tokens) explains the rest, and [All tokens](#all-tokens) lists them.

### Another font for the code

```css
:root {
  --pg-font-mono: "IBM Plex Mono", monospace; /* the code and the output */
  --pg-font: "IBM Plex Sans", system-ui, sans-serif; /* the toolbar and the tabs; by default the page's */
}
```

Your site loads the font itself, with an `@font-face` rule or a link, as for the rest of its pages.

### A font for formulas

A formula needs a font made for mathematics, which has brackets and roots of every height. Windows, macOS and iOS come with one, and most
Linux desktops do. Android has none: there a formula is still laid out, with small brackets and sums. To give every
reader the same, load one on your site and name it, such as [STIX Two Math](https://github.com/stipub/stixfonts), which is free:

```css
@font-face {
  font-family: "Site Math";
  src: url("/fonts/STIXTwoMath-Regular.woff2") format("woff2");
}
:root {
  --pg-font-math: "Site Math", math; /* the formulas in an output */
}
```

A browser loads the file only on a page that shows a formula.

### A wider or higher output

A playground is as wide as the column it is in, and its output is below the code. Where there is room, put the output beside the code. This one gets
three fifths of the width:

```css
paidia-playground {
  container-type: inline-size;
}
@container (min-width: 760px) {
  paidia-playground::part(root) {
    display: grid;
    grid-template: auto auto minmax(8rem, 1fr) / minmax(0, 2fr) minmax(0, 3fr);
    grid-auto-flow: row dense;
  }
  paidia-playground::part(toolbar) {
    grid-column: 1 / -1;
  }
  paidia-playground::part(editor) {
    grid-area: 2 / 1 / 4;
  }
  paidia-playground::part(tabs) {
    grid-area: 2 / 2;
  }
  /* Down past what comes below the code: input fields, hints, a failure. */
  paidia-playground::part(output) {
    grid-area: 3 / 2 / span 8;
  }
}
```

An output is at most 24 lines high and then scrolls in itself. Another limit, or none:

```css
:root {
  --pg-output-max-height: none;
}
```

A least height keeps what is below an output where it is while a result comes. It holds from the first paint, before the
playground's script. Several outputs in one place have it together:

```css
#squares {
  --pg-output-min-height: 8rem;
}
```

For no frame around it, add `border: 0; border-radius: 0` to the rule for `root`.

### A place for the input fields

A playground with [`inputs`](playgrounds.md#input) gets its fields when its package has loaded, since only that says which there are. They
then move what is below them. Say how high they are, and they have their place from the first paint:

```css
#greeting {
  --pg-input-min-height: 7rem;
}
/* In a narrow column they take a second row. */
@media (width < 40rem) {
  #greeting {
    --pg-input-min-height: 11rem;
  }
}
```

**To find the height,** select the element with `part="input"` in the browser's inspector once the fields are drawn, and do so at each width where
they take another number of rows. Browsers differ by a few pixels, so take the greatest. Fields that are higher than the place make it grow.

### The wave of a sound

A page that shows [a sound as its wave](playgrounds.md#sounds) has it as a smooth band in the accent's colour. This makes it slim bars, with
the times below:

```css
:root {
  --pg-wave-shape: bars; /* or steps, or smooth */
  --pg-wave-bar-width: 2px;
  --pg-wave-bar-gap: 1px;
  --pg-wave-axis: block;
}
```

And this an outline that is filled as far as the sound has been heard:

```css
:root {
  --pg-wave-height: 6rem;
  --pg-wave-stroke-width: 1.5px;
  --pg-wave-fill: none;
  --pg-wave-fill-heard: color-mix(in srgb, var(--pg-wave-stroke-heard) 30%, transparent);
  --pg-wave-stroke-heard: #b3261e;
  --pg-wave-zero: #8888;
}
```

[All tokens](#all-tokens) has the rest, with the line at the place. A page can set them on one `<paidia-output>` alone.

### The tracks of a sound

A sound may tell its tracks, such as the instruments of a tune. Then the wave is one for each, in rows with their names. This lays them
on top of each other instead, with the names above:

```css
:root {
  --pg-wave-tracks: layers; /* or rows, or none: the one wave of the whole */
}
```

- **Rows** are the clearer choice from three tracks on, and in layers more than five are rows all the same: there are five colours, which
  repeat after that. Where the reader's system has few colours, layers are rows too.
- **The colours** come from the hues of the theme, so a preset changes them. Set `--pg-wave-track-1` to `--pg-wave-track-5` for your
  own. Take ones that differ in lightness too, for readers who do not see all hues.
- **What has been heard** is filled, and what is ahead is an outline with a faint fill: `--pg-wave-track-stroke-width` and
  `--pg-wave-track-opacity`. The shape, the line at the place and the axis are those of the wave above, but `--pg-wave-fill`,
  `--pg-wave-stroke` and their kin are of the one wave alone.
- **`--pg-wave-track-height`** is the height of a row, and `--pg-wave-height` that of the layers.

### Another name for a language

The name of a language in the toolbar is its package's. Say another in the site's script, by the language and the tag of the page's language:

```js
import { configure } from "@paidia/core/element/define"; // or from "/paidia/element/define.js"
configure({ titles: { ocaml: { ja: { name: "OCaml 言語" } } } });
```

[Titles of tabs, options and examples](#titles-of-tabs-options-and-examples) has the other names a package gives.

### Square and flat

```css
:root {
  --pg-radius: 0;
  --pg-font: "IBM Plex Sans", system-ui, sans-serif;
  --pg-font-mono: "IBM Plex Mono", monospace;
  --pg-accent: #0b6e4f;
  --pg-accent-fg: #fff;
  --pg-code-bg: #f4f1ea;
  --pg-border: #1b1b1b;
}
```

## Tokens

A token is a custom property, `--pg-<name>`. Set it on an element or on an ancestor: a style sheet's `:root`, or a wrapper.

```css
:root {
  color-scheme: light dark; /* follow the reader's system */
  /* A dark accent and a light one, each with the text that reads on it. */
  --pg-accent: light-dark(rebeccapurple, #c9a6f0);
  --pg-radius: 2px;
  --pg-font-mono: "Berkeley Mono", monospace;
}
```

On `:root` a token holds for every element of the page, a `<paidia-control>` and a `<paidia-output>` too. On one element it holds for that one.

Every colour, font, size, space, radius and border of the default look is a token, the editor's and its tooltips' included. [All tokens](#all-tokens) lists them.
Some tokens are another one by default, and follow it. `--pg-accent` is `--pg-blue`: set `--pg-blue`, and the accent, links, functions and information all
change. Set `--pg-accent`, and only the accent does.

### Light and dark

Colours are `light-dark()` values, so they follow the element's `color-scheme`. Your page chooses it:

| The page says | A playground is |
|---|---|
| `color-scheme: light dark` | light or dark, as the reader's system |
| `color-scheme: dark` | dark |
| nothing | light |

Set it to match the page. On a dark page that sets no `color-scheme` the neutral colours still follow the text colour, and Run stays legible. But the syntax
colours and selected text are the light scheme's.

### How the colours are made

- **Neutral colours** (`--pg-muted`, `--pg-border`, `--pg-code-bg`, `--pg-hover` and the like) are `color-mix(in oklab, currentColor N%, transparent)`, so they
  follow the page's text colour. Set them to any colour to take control.
- **Contrast.** Muted text and placeholders are at 70 %, line numbers and comments at 66 %. That is at least 4.5:1 (WCAG AA) on a white page with
  near-black text, a cream one and a dark one with near-white text, on the editor's ground and on every tint below. A test holds that line.
  Your own colours are yours to check.
- **Tints.** The current line, a marked, inserted or deleted line, a band, and linked or checked code have a ground of 5 to 8 % of a colour. That is the most
  that leaves a text its contrast. There are never two under one text: the outer one stays. A sign beside the tint tells each without a colour: a bar, a line
  below or around, `+` and `-`, a number. The current line has its tint only while the editor has the focus.
- **Rings.** `--pg-highlight-read` and `--pg-highlight-write` are the colours of a ring and have no ground.
- **Selected text** is black, or white on a dark page (`--pg-selection-fg`), as its ground (`--pg-selection`) is too strong for the syntax's colours.
- **Syntax colours** also apply to code that a page highlighted with `highlight()`: give the wrapper the class `pg-code`.

### Space and shape

- **Space.** `--pg-space-1` to `--pg-space-6` are a scale on a 4px base. `--pg-pad` is the one left edge: the toolbar's label, the line numbers (or the code,
  with no numbers) and the output text all start there.
- **Corners.** There is one radius, `--pg-radius`. `--pg-radius-inner`, `--pg-radius-control` and `--pg-radius-small` are derived from it, so changing it changes
  all of them.
- **The editor's geometry** (`--pg-line-height`, `--pg-editor-padding-block`, `--pg-editor-padding-inline`, `--pg-editor-gutters`, …) lets an editor match a static
  code block line for line.
- **Line numbers.** The code before the editor keeps their place (`--pg-pad` and two digits), or none with `--pg-editor-gutters: none`. Set that token on the
  playground or an ancestor, not only inside the editor, so that the code stands and breaks at the same places.
- **Around a playground** there is a margin of `1em` above and below, as around a `<pre>`; margins that touch are one. Any rule of yours for `paidia-playground` or
  `paidia-tabs` replaces it, a selector of the lowest weight too.

## Theme presets

Twelve ready-made looks, each for light and dark: `native` (the default look), `paper`, `ink`,
`contrast` (text at 7:1, WCAG AAA), `mono`, `solarized`, `nord`, `dracula`, `gruvbox`,
`catppuccin`, `tokyo-night` and `one`. A preset sets the hues, the ground and text colours, the
colours that depend on them, the radius and the code font. Text colours reach 4.5:1 on the
editor's ground in every preset; a test holds that line.

```html
<!-- one preset for the whole page -->
<link rel="stylesheet" href="/paidia/element/themes/nord.css">
```

`/paidia/` is where the site serves the playgrounds directory. The build puts every preset into it, beside the elements. The last seven follow the colour
schemes of those names, and each sheet opens with the notice of its authors: keep it in a copy.

```css
/* from a bundler */
@import "@paidia/core/themes/nord.css";
```

A page that switches loads `all.css` once and names the preset on any ancestor, or on
the element:

```html
<link rel="stylesheet" href="/paidia/element/themes/all.css">
<html data-pg-theme="nord">
  …
  <div data-pg-theme="gruvbox"><paidia-playground …></paidia-playground></div>
```

The nearest `data-pg-theme` around an element says its preset, so a part of the page can differ from the
rest, also on a page that links one preset's file for all of it.

### Your own preset

`paidia theme` writes a preset's CSS with tokens set:

```sh
paidia theme nord --set blue=#0a7 --set radius=0 > theme.css
paidia theme paper --values tokens.json --name mine > mine.css  # [data-pg-theme="mine"]
paidia theme --list
```

`--set` takes a token name without `--pg-`, and a value that fits it:

- a colour: `#rgb`, `rgb()`, `oklch()`, `color-mix()`, `light-dark(a, b)`, a name;
- a length (`8px`, `0.5rem`), a number (`line-height`) or a font-family list.

Anything else is refused: a `url()`, a `var()`, a `;` or `}`. So is a token that a theme does not set (`editor-border`, `editor-padding-*`, `editor-gutters`,
`tooltip-border`, `indicator-duration`).

**The theme builder** is a static page for the same work. It edits a preset's colours for light and dark, the radius and the code font. It previews the
playground's parts, shows the lowest contrast of the text colours, and writes the CSS, under the same check. It needs no server and sets no `style`
attribute. Only Nix builds it (`nix build github:paidia-dev/paidia#theme-builder`). Without Nix, `paidia theme` writes the same CSS.

### How a preset works

A preset sets `--pgt-<name>`, the theme's value of a token, never `--pg-<name>`. It sets it on the root of the page, or on the element with `data-pg-theme`, in
the cascade layer `paidia.themes`. Every element inherits it. The built-in default of each token, `--pgd-<name>`, is the theme's value when there is one. So:

- a preset reaches the elements through their shadow roots, since custom properties inherit, and the code before they mount (`static.css`);
- your own `--pg-*` on any ancestor still wins;
- a token that you leave alone keeps its derivation: your `--pg-blue` recolours the accent, and the text on it follows, unless you set `--pg-accent`.

A preset file loaded into the shadow roots (`addStyleSheet()`) works too.

Each preset's colours are moved toward its text colour until they reach the target contrast. `solarized` and `nord` are tuned by hand instead: the canonical
colour, or the same colour with only its lightness changed to reach 4.5:1.

## Parts

Every structural element has a `part` name. From the page, `::part()` reaches it through the
element's shadow root:

```css
paidia-playground::part(toolbar) {
  border-bottom: 0;
}
/* Every button; then Run alone. */
paidia-playground::part(button) {
  border-radius: 999px;
}
paidia-playground::part(run) {
  letter-spacing: 0.02em;
}
/* The outer box: its frame, or how all is laid out in it. */
paidia-playground::part(root) {
  border-width: 2px;
}
```

A page's `::part()` rule beats the defaults and anything added inside the shadow roots.

[elements.md](elements.md) lists every part, element by element, under "Parts". So does the Custom Elements Manifest (`cssParts`, with `cssProperties` for the
tokens).

### How parts are named

- **Every button has the part `button`** beside its own. `::part(button)` speaks of all that the element draws outside the code, `::part(run)` of one. In a
  [sheet of your own](#adding-a-stylesheet) the classes say the same, `.pg-button` and `.pg-run`.
- **The editor's own buttons,** between and around the lines, have neither. The one that opens the hidden code is `::part(prelude-toggle)`, on every `editor`, and
  on `plain` and `none` it is a `button` too.
- **A control's part is its name in `toolbar`:** `run`, `copy`, `acme.submit` (`::part(acme\.submit)`). It is the same whether the toolbar draws it, the row of
  an exercise, or a `<paidia-control>`.
- **A button's pieces are its part and an ending:** `run-label` for the words, `run-size` for what follows them.
- **One name means one thing in every element:** `item-table` is a table in a playground and in a `<paidia-output>`, `tab` a tab of the outputs and of a
  `<paidia-tabs>`. Where there is one it is no tab but its name, `caption`.
- **The editor's insides** begin with `editor-` (`editor-view`, `editor-content`), on `full`, `basic` and `plain` alike.
- **A line that comes and goes has its place from the start,** so its words move nothing: `outdated` and `running` above an output, `run-time` below it.
  `display: none` on the first two takes the upper line and its place away, on the third the lower.

**The notes** (`notes`) are no part. They are drawn inside the editor and the static code, except the row of files on `plain` and `none`. Their tokens restyle
them:

- `--pg-info` is the box's left border, `--pg-muted` its text and a file beside the code, `--pg-mark` the ground of the noted words;
- the number of an author's note is in `--pg-accent` on `--pg-surface`, the other way round while it is open;
- its text has the look of the editor's tooltips (`--pg-tooltip-*`).

### Parts in a state

A part can be styled from a state: `paidia-playground:state(running)::part(run) { … }`. A `<paidia-control>` has the states `disabled`, `busy`, `running`,
`problem`, `unavailable` and `pressed` (`paidia-control:state(unavailable) { display: none }`). An empty one keeps the box of the button it will draw until its
code has loaded. A button of your own inside it is styled by your page.

### While it fills the window

With `expand` in `toolbar` a playground can fill the window, and is then `:state(expanded)`. Its `root` is laid out for the window: the code beside the output from
60rem of width, else above it. Its box is the window's whatever a rule says of its size, margin or position. Any other `::part()` rule holds in both places.
So a height you give the code in the page would hold in the window too. Say that it is the page's:

```css
/* In the page, at most 20 lines or so; in the window, all there is. */
paidia-playground:not(:state(expanded))::part(editor-view) {
  max-height: 30rem;
}
/* In the window alone: more room for the code. */
paidia-playground:state(expanded)::part(root) {
  grid-template-columns: 2fr 1fr;
}
```

Behind it is the colour that the page has behind the playground: the first opaque `background-color` of the elements around it. `--pg-bg` paints over it.

## The toolbar: status, buttons, and fitting it to a site

### The status ring

A download, a start, the language server's start and a run draw one small ring on Run's line (part `indicator`). Its box is always in the toolbar, so the toolbar
never changes size and the code never moves. The status words are the ring's accessible name and tooltip, and a screen reader hears them.

The ring is a drawn shape, not an icon: an inline SVG in `currentColor`. It has an `indicator-track`, an `indicator-arc` (the fraction downloaded when the size is
known, else a turning quarter) and, for a failure, an `indicator-cross`. Paidia ships no icon set.

- **No flash.** The ring shows after 500 ms and, once shown, stays at least 600 ms. A quick download shows nothing. A failure shows at once and stays.
- **Run keeps its label** while the package loads and while a run goes; only the ring carries the status words.
- **Run keeps the focus.** While a run goes it is `aria-disabled` and `aria-busy`, and a press does nothing. It has the attribute `disabled` only when the whole
  playground is disabled. Style it with `paidia-playground:state(running)::part(run)`.
- **Reduced motion** slows the turn to four times its duration (6 s) instead of stopping it.
- **Tokens:** `--pg-indicator-size`, `-width` (in sixteenths of the size), `-color`, `-track`, `-error`, `-duration`.
- **Only where the reader pressed.** The playgrounds of a language share one engine. While it loads, the ring shows in the playground that asked for it. Run in the
  others stays as it is, and a press there waits for the same start.
- **States** on the element, for rules of your own: `:state(busy)` while the ring shows activity, `:state(problem)` while it shows a failure, and `loading`,
  `activating`, `running` and `failed`. `:state(activating)` holds in every playground of the language while the engine loads. `:state(passed)` holds while an exercise's tests have passed on the code as it is. Colour alone does not say it to every
  reader: the verdicts and what a screen reader hears do.

### Where a failure shows

A failure is said in words, in the reader's language, with what the reader can do where there is something ("Check your connection and try again."). What went
wrong in the terms of files, addresses and headers is in the console, for you.

- **A package, an engine or a language server that fails** is a line (part `status`) below the code, and only when no output shows it.
- **A run that fails or takes too long** is the line in the output pane, and then nothing repeats it below the code.
- The ring shows a cross, with the same words in its tooltip.
- The same holds for a chain of cells that cannot be built (`depends-on`: a cycle, a cell that is not there) and for a remote's refusals. While a remote
  waits ("queued", "connecting"), the ring's words say it. Its question to the reader is in the output pane.

### Lines that keep their place

A cell's "Uses" is in the toolbar's own line. A cell with `depends-on` keeps the line above its code, where the fold's toggle will stand, free from the first
paint. This is so in the static view (`static.css`) and in the editor, so the code never moves when its dependencies resolve.

### Words and icons in a button

Each button (`run`, `stop`, `reset`) has a `<name>-label` part for its words and, for Run before the first press, `run-size` for "(2.8 MB)". Fill a slot from the
element's light DOM to add content:

| Slot | Does |
|---|---|
| `run-icon`, `stop-icon`, `reset-icon` | stands before the label |
| `run-label`, `stop-label`, `reset-label` | replaces the label |
| `undo-reset-icon`, `undo-reset-label` | the same for Undo reset (below) |
| `toolbar` | adds your own controls at the end |

- A button's accessible name and tooltip stay its words (with the language and the size), so an icon-only button is still named.
- **While a Reset can be undone,** Reset's button is Undo reset's, with the part `button reset undo-reset`. Without `undo-reset-icon` the `reset-icon` stays; two of one
  size move nothing. Without `undo-reset-label` it says "Undo". A site that replaces the text `undo` (`messages`) replaces `undoReset` too, as a
  button's name has to hold the words it shows.
- Slots work in the elements, and a wrapper passes them on (a prop, a snippet or a named slot).

### Fit the toolbar to a site

Icon-only Run and Reset in the site's colours, with its own indicator:

```html
<paidia-playground language="python">
  <svg slot="run-icon" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
    <path d="M4 2l10 6-10 6z" fill="currentColor" />
  </svg>
  <svg slot="reset-icon" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
    <path d="M3 8a5 5 0 1 0 2-4M3 2v3h3" fill="none" stroke="currentColor" stroke-width="1.5" />
  </svg>
  <pre><code>print("Hello")</code></pre>
</paidia-playground>
```

```css
:root {
  /* The site's colours and corners: tokens. */
  --pg-accent: #b3261e;
  --pg-accent-fg: #ffffff;
  --pg-radius: 4px;
  /* Its own indicator: bigger, in its own colour. */
  --pg-indicator-size: 20px;
  --pg-indicator-color: #b3261e;
}

/* Icon only: hide the words; the name and tooltip stay. */
paidia-playground::part(run-label),
paidia-playground::part(run-size),
paidia-playground::part(reset-label) {
  display: none;
}
paidia-playground::part(run),
paidia-playground::part(reset) {
  min-width: 32px;
  padding-inline: 8px;
}

/* Round caps on the arc, a faint ring behind it (the arc keeps a visible length at 0 %), and a
   dashed outline on Run while the indicator is busy. */
paidia-playground::part(indicator-track) {
  stroke: #e8c9c6;
}
paidia-playground::part(indicator-arc) {
  stroke-linecap: round;
}
paidia-playground:state(busy)::part(run) {
  outline: 2px dashed #b3261e;
  outline-offset: 2px;
}
```

Where Run names your site's remote ("Run on *host*"), a press of it agrees only if it shows the host. Icon only, or with your own words in its slot, it asks
first ([sandbox.md](sandbox.md#your-own-button-and-script)).

Other fits:

- your own words in Run: `<span slot="run-label">Go</span>`;
- no indicator: `::part(indicator) { display: none }`. It keeps its box, so nothing shifts;
- no size beside Run: `::part(run-size) { display: none }`.

## Adding a stylesheet

`::part()` reaches what has a part. To write rules against anything inside the shadow roots, add a constructed stylesheet:

```js
import { addStyleSheet } from "@paidia/core/element";

const sheet = new CSSStyleSheet();
sheet.replaceSync(`
  .pg-tab[aria-selected="true"] { color: tomato; }
  .cm-editor .cm-gutters { display: none; }
`);
const remove = addStyleSheet(sheet); // or addStyleSheet("css text")
```

A page without a bundler imports it from `define.js`, the file it loads for the elements, which exports `addStyleSheet()`, `setDefaultStyles()` and `configure()`:

```js
// look.js, which the page loads: <script type="module" src="/look.js"></script>
import { addStyleSheet } from "/paidia/element/define.js";

addStyleSheet('.pg-tab[aria-selected="true"] { color: tomato; }');
```

It is a file, since a page's policy lets no script run that stands in the HTML.

`addStyleSheet(sheet: CSSStyleSheet | string): () => void` adds the sheet to every playground's shadow roots, present and future, the editor's nested root
included, and returns a function that removes it. A string is made into a constructed stylesheet. Sheets apply in the order they were added, after the default
look, so at equal specificity yours wins. Nothing needs a `<style>` element, so a page policy without `'unsafe-inline'` is unaffected.

A token (`--pg-radius`) needs no such sheet: set it in the page's own, on `paidia-playground`. Inside, that selector matches nothing; there the element is
`:host`.

### Which rule wins

**The default look is in a cascade layer,** `paidia`. A rule you add outside a layer beats every default whatever its specificity: `.pg-run { background: black }` is
enough. Every button has the class `pg-button` and one of its own, so `.pg-button` is a rule for all of them. Tokens and `::part()` need none of this.

**Two things are outside the layer:** CodeMirror's own base theme, and the editor rules that must beat it. To override those, write CodeMirror's own selector
(`.cm-editor .cm-gutters`, not `.cm-gutters`). A later sheet wins a tie.

**The classes** are the `.pg-*` names the markup carries (`.pg`, `.pg-toolbar`, `.pg-button`, `.pg-run`, `.pg-tab`, `.pg-output`, `.pg-item-table`, …), and
`playground.css` lists them. A part that loads later brings its rules in a sheet of its own, in the same layer: the items but text and frames, the parts of
them that link to the code, the session chip, the remote's question, the input fields, the line a waiting program asks on, marks and compare.

**The classes may change in a minor release.** The parts (`::part()`) and the custom properties (`--pg-*`) do not.

### Code before its playground is drawn

`element/static.css` draws the page's own `<pre><code>` in a `<paidia-playground>` in the final box of the playground, until the element is `:state(mounted)`. The place of
the toolbar, the tabs and the empty output pane is included, and the code is coloured (`.pg-t-*`). It is the layer `paidia.static`. It reads the same tokens
(`--pg-*`) and defaults as `playground.css`, a preset's included, and your unlayered rules win over it.

It also keeps the place of an empty `<paidia-output for="…">`, as an empty frame.

Of a playground it draws a `<pre>` child and nothing else. Plain-text code shows collapsed until the element mounts, and a `<template data-code>` shows nothing.

**A rule of yours for every `<details>` or `<pre>`** also reaches the ones it draws. Where hidden code runs first, the line that says so before a press is a
`<details class="pg-static-prelude">`: a margin or a padding on it moves the code until the playground is drawn. Leave it out with
`details:not(.pg-static-prelude)`.

### With Tailwind or another reset

A reset in a later layer undoes the default look. Tailwind v4's preflight (`* { padding: 0; border: 0 solid }`, layer `base`) beats the frame and the `<pre>`'s
padding when `paidia.static` is declared first. Declare the order before both, with `paidia` between `base` and `components`:

```css
@layer theme, base, paidia, components, utilities;
```

**One thing is outside the layer on purpose:** containment. Static code and items that sit in your page's own DOM (`.pg`, `.pg-static`, `.pg-item`) keep
`min-width: 0`, `max-width: 100%` and `overflow-x: auto` (`overflow: clip` for `.pg`) whatever your reset says. So a reset such as `pre { white-space: pre }` cannot
push the page sideways; the code scrolls inside its box. Each rule weighs one class, so an element selector loses to it, and your own class rule wins when it comes
after `playground.css`. Everything else about the code, its wrapping included, is layered and yours to change.

### Several copies of the library

The registry of sheets is global (`Symbol.for("paidia.styles")`). So a bundle of the npm package and the built `define.js` on one page share it, whichever copy's
`addStyleSheet()` is called.

### Starting from nothing

`unstyled` on an element drops the default look of that element and its editor. The function `setDefaultStyles(false)` does it for every playground, and
`setDefaultStyles(true)` brings it back:

```html
<paidia-playground language="python" unstyled></paidia-playground>
```

What function needs stays: screen-reader text stays hidden (`.pg-sr`), the element is a block, and CodeMirror's own layout is untouched, so the editor still lays out
lines, gutters and tooltips. Everything else (colours, fonts, spacing, borders and the syntax colours) is yours to add with `addStyleSheet()`:

```js
import { addStyleSheet, setDefaultStyles } from "@paidia/core/element";

setDefaultStyles(false);
addStyleSheet(`
  .pg { display: block; font: 15px/1.5 ui-sans-serif, system-ui; color: #e8e6e3; background: #1c1b22;
        border-radius: 14px; overflow: clip; }
  .pg-toolbar { display: flex; align-items: center; gap: 8px; padding: 10px 14px; }
  .pg-language { margin-inline-end: auto; letter-spacing: .04em; }
  .pg-button { font: inherit; color: inherit; background: none; border: 1px solid transparent;
               border-radius: 999px; padding: 4px 14px; }
  .pg-run { background: #f2c94c; color: #1c1b22; }
  .pg-tabs { display: flex; gap: 14px; padding: 0 14px; }
  .pg-caption { opacity: .6; }
  .pg-tab { padding: 0; opacity: .6; }
  .pg-tab[aria-selected="true"] { opacity: 1; text-decoration: underline; }
  .pg-output { padding: 12px 14px; font-family: ui-monospace, monospace; }
  .pg-t-keyword { color: #c792ea; }
  .pg-t-string { color: #c3e88d; }
  .cm-editor { background: #15141a; }
  .cm-editor .cm-scroller { font-family: ui-monospace, monospace; line-height: 1.6; }
`);
```

### With a framework wrapper

The wrappers (`@paidia/react`, `/preact`, `/vue`, `/svelte`, `/solid`, `/angular`) render the elements, so everything above applies as it is:

- set the tokens on the element or an ancestor;
- reach a part with `::part()`, from the page's own sheet or a framework's scoped style: scoping leaves `::part` alone;
- add sheets with `addStyleSheet()` and `setDefaultStyles()` from `@paidia/core/element/define`;
- for `unstyled`, set the attribute (a prop of the wrapper) and call `setDefaultStyles(false)`.

The Solid wrapper draws nothing of its own: `<Playground>` is `<paidia-playground>`, `<PlaygroundOutput>` is `<paidia-output>`.

## Responsive

A playground works at every width, and you need no rule for it. The default look has no rule that depends on the viewport's width. Its media queries are
`(pointer: coarse)`, reduced motion, forced colours and print. The toolbar, the state of a program and the wave of a sound ask for a width, each for its own.

- **The default toolbar keeps one row in every language,** so the code stays where it is when Stop comes. Where the words have too little room, the language's name
  is cut to no fewer than twelve letters, and goes from the screen without the room for that. Then Run and Check drop their size, and last the buttons' labels are cut. A button's name
  and tooltip keep the whole.
- **A toolbar with other controls,** or with yours in the slot `toolbar`, wraps instead, as the tabs do.
- **Long code and wide outputs** scroll inside their own box, never the page.
- **A long output** is at most 24 lines high and then scrolls in itself. `--pg-output-max-height` sets another limit, and `none` lifts it. On paper all of it shows, and
  in the full window as much as the window has room for.
- **With a coarse pointer** controls are at least 44px high, and code is at least 16px.

**If you add a rule that depends on width, query the playground's container, not the viewport:** a playground sits in a column of any width. Make the element
a container and lay it out with parts, as [above](#a-wider-or-higher-output). The default sets `container-type` only on the toolbar, on the state of a program and on the wave of a sound, never on the element or `root`:
containment would make a playground in an auto-sized flex or grid item collapse.

## Printing

On paper the default look prints the whole code and the outputs drawn, wrapped, with no toolbar, tabs, buttons, input fields, line numbers or empty output. A group in
tabs prints each of its playgrounds, one below the other under its name.

It uses the light colours: a preset's, or black on white where the look takes the page's text colour. Your own `--pg-fg` and `--pg-bg` stay. If yours are dark, set
light ones in `@media print`.

To leave the outputs out, say:

```css
@media print {
  paidia-playground::part(output) {
    display: none;
  }
}
```

## All tokens

A value that is another token follows it. `--pgd-…` in a value is that token's built-in default. Where the column "Dark" is empty, one value serves both.

<!-- tokens:begin -->
| Token | Light, or derived from | Dark | For |
|---|---|---|---|
| `--pg-red` | `#97423e` | `#eea099` | Red: errors, deletions. |
| `--pg-orange` | `#914b0e` | `#e7a77c` | Orange: constants, changes. |
| `--pg-yellow` | `#7a5b00` | `#d3b36e` | Yellow: warnings, parameters. |
| `--pg-green` | `#23723b` | `#8bc997` | Green: success, strings, insertions. |
| `--pg-cyan` | `#036e77` | `#65c9d4` | Cyan: types. |
| `--pg-blue` | `#2e61a0` | `#8ebaf4` | Blue: accent, links, functions. |
| `--pg-purple` | `#704d94` | `#c5a8e9` | Purple: keywords. |
| `--pg-mark` | `color-mix(in oklab, var(--pg-yellow, var(--pgd-yellow, light-dark(#7a5b00, #d3b36e))) 8%, transparent)` |  | Lines and words the page marks in the code (`markers`). |
| `--pg-ins` | `color-mix(in oklab, var(--pg-green, var(--pgd-green, light-dark(#23723b, #8bc997))) 8%, transparent)` |  | Inserted lines and words (`ins`, a `diff` fence). |
| `--pg-del` | `color-mix(in oklab, var(--pg-red, var(--pgd-red, light-dark(#97423e, #eea099))) 8%, transparent)` |  | Deleted lines and words (`del`, a `diff` fence). |
| `--pg-band-1` | `color-mix(in oklab, var(--pg-blue, var(--pgd-blue, light-dark(#2e61a0, #8ebaf4))) 8%, transparent)` |  | Band 1: a source range that parts of an output map to (`bands`). |
| `--pg-band-2` | `color-mix(in oklab, var(--pg-orange, var(--pgd-orange, light-dark(#914b0e, #e7a77c))) 8%, transparent)` |  | Band 2: a source range that parts of an output map to (`bands`). |
| `--pg-band-3` | `color-mix(in oklab, var(--pg-green, var(--pgd-green, light-dark(#23723b, #8bc997))) 8%, transparent)` |  | Band 3: a source range that parts of an output map to (`bands`). |
| `--pg-band-4` | `color-mix(in oklab, var(--pg-purple, var(--pgd-purple, light-dark(#704d94, #c5a8e9))) 8%, transparent)` |  | Band 4: a source range that parts of an output map to (`bands`). |
| `--pg-band-5` | `color-mix(in oklab, var(--pg-yellow, var(--pgd-yellow, light-dark(#7a5b00, #d3b36e))) 8%, transparent)` |  | Band 5: a source range that parts of an output map to (`bands`). |
| `--pg-band-6` | `color-mix(in oklab, var(--pg-cyan, var(--pgd-cyan, light-dark(#036e77, #65c9d4))) 8%, transparent)` |  | Band 6: a source range that parts of an output map to (`bands`). |
| `--pg-band-7` | `color-mix(in oklab, var(--pg-red, var(--pgd-red, light-dark(#97423e, #eea099))) 8%, transparent)` |  | Band 7: a source range that parts of an output map to (`bands`). |
| `--pg-band-8` | `color-mix(in oklab, color-mix(in oklab, var(--pg-red, var(--pgd-red, light-dark(#97423e, #eea099))) 50%, var(--pg-purple, var(--pgd-purple, light-dark(#704d94, #c5a8e9)))) 8%, transparent)` |  | Band 8: a source range that parts of an output map to (`bands`). |
| `--pg-bg` | `transparent` |  | Background of the frame. |
| `--pg-fg` | `currentColor` |  | Text: the page's. |
| `--pg-muted` | `color-mix(in oklab, currentColor 70%, transparent)` |  | Secondary text: status, placeholders, the language. |
| `--pg-border` | `color-mix(in oklab, currentColor 16%, transparent)` |  | Hairlines. |
| `--pg-code-bg` | `color-mix(in oklab, currentColor 4%, transparent)` |  | Code background. |
| `--pg-surface` | `#ffffff` | `#1e2127` | Opaque background of what floats: tooltips. |
| `--pg-hover` | `color-mix(in oklab, currentColor 8%, transparent)` |  | A hovered control. |
| `--pg-active-line` | `color-mix(in oklab, currentColor 5%, transparent)` |  | The editor's current line. |
| `--pg-gutter` | `color-mix(in oklab, currentColor 66%, transparent)` |  | Line numbers. |
| `--pg-accent` | `--pg-blue` |  | The Run button, the selection. |
| `--pg-accent-fg` | `#ffffff` | `#10151c` | Text on the accent. If you set the accent, this is black or white by itself, whichever reads better; a browser without `contrast-color()` keeps the text here, so set both, or an accent that it reads on. |
| `--pg-focus` | `color-mix(in oklab, var(--pg-accent, var(--pgd-accent, light-dark(#2e61a0, #8ebaf4))) 60%, currentColor)` |  | The keyboard focus ring. |
| `--pg-selection` | `color-mix(in oklab, var(--pg-accent, var(--pgd-accent, light-dark(#2e61a0, #8ebaf4))) 28%, transparent)` |  | The ground of selected text, found text and the chosen line of a list. |
| `--pg-selection-fg` | `CanvasText` |  | All text on that ground, where the colours of the syntax are too faint: by default black, or white on a dark page. |
| `--pg-error` | `--pg-red` |  | Errors. |
| `--pg-warning` | `--pg-yellow` |  | Warnings. |
| `--pg-ok` | `--pg-green` |  | Success. |
| `--pg-info` | `--pg-blue` |  | Information. |
| `--pg-linked` | `color-mix(in oklab, var(--pg-yellow, var(--pgd-yellow, light-dark(#7a5b00, #d3b36e))) 6%, transparent)` |  | Code linked to a hovered item, or to a phrase of the text (`<paidia-control name="mark">`). |
| `--pg-pointed` | `color-mix(in oklab, var(--pg-accent, var(--pgd-accent, light-dark(#2e61a0, #8ebaf4))) 8%, transparent)` |  | Code that a script marks (`mark()`), or a press of such a phrase. |
| `--pg-checked` | `color-mix(in oklab, var(--pg-green, var(--pgd-green, light-dark(#23723b, #8bc997))) 7%, transparent)` |  | The code before the step position, checked by a language that checks in steps. |
| `--pg-highlight-read` | `--pg-accent` |  | The thin ring around other places that read the name at the cursor (the server's document highlights). |
| `--pg-highlight-write` | `--pg-accent` |  | The thick ring around the places that write the name at the cursor (the server's document highlights). |
| `--pg-space-1` | `4px` |  | Spacing scale: 4px. |
| `--pg-space-2` | `8px` |  | Spacing scale: 8px. |
| `--pg-space-3` | `12px` |  | Spacing scale: 12px. |
| `--pg-space-4` | `16px` |  | Spacing scale: 16px. |
| `--pg-space-5` | `24px` |  | Spacing scale: 24px. |
| `--pg-space-6` | `32px` |  | Spacing scale: 32px. |
| `--pg-pad` | `--pg-space-4` |  | The shared left edge: the toolbar, the line numbers and the output text start here, and the right edge mirrors it. |
| `--pg-gap` | `--pg-space-2` |  | Space between neighbours. |
| `--pg-border-width` | `1px` |  | Width of a hairline. |
| `--pg-radius` | `8px` |  | Corner radius of the frame. |
| `--pg-radius-inner` | `calc(var(--pg-radius, var(--pgd-radius, 8px)) - var(--pg-border-width, var(--pgd-border-width, 1px)))` |  | Corner radius of what sits against the frame's inside. |
| `--pg-radius-small` | `calc(var(--pg-radius, var(--pgd-radius, 8px)) / 4)` |  | Corner radius of a highlighted span. |
| `--pg-radius-control` | `calc(var(--pg-radius, var(--pgd-radius, 8px)) * 0.75)` |  | Corner radius of buttons, menus and tooltips. |
| `--pg-control-height` | `28px` |  | Least height of a button and a field: a larger text makes it higher, and a coarse pointer at least 44px. |
| `--pg-tab-height` | `--pg-control-height` |  | Least height of a tab. One below a button's changes nothing. |
| `--pg-indicator-size` | `16px` |  | Size of the status indicator beside Run. |
| `--pg-indicator-width` | `2` |  | Stroke width of the indicator's ring, in sixteenths of its size. |
| `--pg-indicator-color` | `--pg-accent` |  | The indicator's arc. |
| `--pg-indicator-track` | `color-mix(in oklab, currentColor 20%, transparent)` |  | The indicator's ring behind the arc. |
| `--pg-indicator-error` | `--pg-error` |  | The indicator's mark for a failure. |
| `--pg-indicator-duration` | `1.5s` |  | One turn of the indicator while the size is unknown (6s with reduced motion, which slows it instead of stopping it). |
| `--pg-font` | `inherit` |  | Interface font: the page's. |
| `--pg-font-mono` | `ui-monospace, "SF Mono", SFMono-Regular, "Cascadia Code", Menlo, Consolas, monospace` |  | Code font. |
| `--pg-font-math` | `"STIX Two Math", "Cambria Math", "Latin Modern Math", "Noto Sans Math", math` |  | Font of formulas: one made for mathematics. |
| `--pg-font-size-ui` | `0.875em` |  | Size of the toolbar, tabs and status. |
| `--pg-font-size-code` | `0.875em` |  | Size of code and output text. |
| `--pg-line-height` | `1.5` |  | Line height of code and output text. |
| `--pg-output-max-height` | `calc(24 * var(--pg-line-height, var(--pgd-line-height, 1.5)) * var(--pg-font-size-code, var(--pgd-font-size-code, 0.875em)))` |  | Greatest height of an output on screen, without the space around it: 24 lines of its text. A longer one scrolls in itself; `none` lets it grow. |
| `--pg-output-min-height` | `--pg-space-6` |  | Least height of an output, or of several in one place together, without the space around it, from the first paint: a result up to this height moves nothing below it. |
| `--pg-input-min-height` | `0px` |  | Least height of the input fields together (`inputs`), with the space around them, from the first paint: at the height they have once drawn, they move nothing below them when they come. |
| `--pg-editor-bg` | `--pg-code-bg` |  | The editor's background. |
| `--pg-editor-border` | `none` |  | The editor's border (a `border` shorthand). |
| `--pg-editor-radius` | `0` |  | The editor's corner radius. |
| `--pg-editor-padding-block` | `--pg-space-3` |  | Space above the first line and below the last. |
| `--pg-editor-padding-inline` | `16px 16px` |  | Space before and after each line of code. |
| `--pg-editor-gutters` | `flex` |  | `flex` shows the line numbers, `none` hides them. |
| `--pg-tooltip-fg` | `--pg-fg` |  | Tooltip text. |
| `--pg-tooltip-bg` | `--pg-surface` |  | Tooltip background. |
| `--pg-tooltip-border` | `1px solid var(--pg-border, var(--pgd-border, color-mix(in oklab, currentColor 16%, transparent)))` |  | Tooltip border (a `border` shorthand). |
| `--pg-tooltip-radius` | `--pg-radius-control` |  | Tooltip corner radius. |
| `--pg-tooltip-font` | `--pg-font` |  | Tooltip font family. |
| `--pg-token-keyword` | `--pg-purple` |  | Keywords. |
| `--pg-token-string` | `--pg-green` |  | Strings. |
| `--pg-token-string-expression` | `--pg-green` |  | Expressions inside strings. |
| `--pg-token-comment` | `color-mix(in oklab, currentColor 66%, transparent)` |  | Comments. |
| `--pg-token-constant` | `--pg-orange` |  | Constants and numbers. |
| `--pg-token-parameter` | `--pg-yellow` |  | Parameters. |
| `--pg-token-function` | `--pg-blue` |  | Functions. |
| `--pg-token-type` | `--pg-cyan` |  | Types. |
| `--pg-token-variable` | `inherit` |  | Variables: the text colour. |
| `--pg-token-punctuation` | `inherit` |  | Punctuation: the text colour. |
| `--pg-token-link` | `--pg-blue` |  | Links. |
| `--pg-token-inserted` | `--pg-green` |  | Insertions. |
| `--pg-token-deleted` | `--pg-red` |  | Deletions. |
| `--pg-token-changed` | `--pg-orange` |  | Changes. |
| `--pg-ansi-0` | `#2e2e2e` | `#989898` | ANSI colour 0. |
| `--pg-ansi-1` | `--pg-red` |  | ANSI colour 1. |
| `--pg-ansi-2` | `--pg-green` |  | ANSI colour 2. |
| `--pg-ansi-3` | `--pg-yellow` |  | ANSI colour 3. |
| `--pg-ansi-4` | `--pg-blue` |  | ANSI colour 4. |
| `--pg-ansi-5` | `--pg-purple` |  | ANSI colour 5. |
| `--pg-ansi-6` | `--pg-cyan` |  | ANSI colour 6. |
| `--pg-ansi-7` | `#636363` | `#cacaca` | ANSI colour 7. |
| `--pg-ansi-8` | `#555555` | `#ababab` | ANSI colour 8. |
| `--pg-ansi-9` | `#a03f3c` | `#ffb5ae` | ANSI colour 9. |
| `--pg-ansi-10` | `#137738` | `#95dfa4` | ANSI colour 10. |
| `--pg-ansi-11` | `#7e5e01` | `#ebc573` | ANSI colour 11. |
| `--pg-ansi-12` | `#2863ab` | `#a8ceff` | ANSI colour 12. |
| `--pg-ansi-13` | `#754d9e` | `#d9bbfe` | ANSI colour 13. |
| `--pg-ansi-14` | `#00717a` | `#65dfed` | ANSI colour 14. |
| `--pg-ansi-15` | `#424242` | `#eeeeee` | ANSI colour 15. |
| `--pg-wave-height` | `4.5rem` |  | Height of a sound's wave. |
| `--pg-wave-shape` | `smooth` |  | The wave's shape: `smooth` (a curve), `bars` or `steps`. |
| `--pg-wave-bar-width` | `3px` |  | Width of a bar, with `bars`. |
| `--pg-wave-bar-gap` | `2px` |  | Space between two bars. |
| `--pg-wave-fill` | `color-mix(in oklab, currentColor 50%, transparent)` |  | Fill of what is still to be heard; `none` leaves the outline. |
| `--pg-wave-fill-heard` | `--pg-accent` |  | Fill of what has been heard. |
| `--pg-wave-stroke` | `--pg-muted` |  | Outline of what is still to be heard. |
| `--pg-wave-stroke-heard` | `--pg-accent` |  | Outline of what has been heard. |
| `--pg-wave-stroke-width` | `0` |  | Width of the outline; `0` draws none. |
| `--pg-wave-playhead` | `--pg-fg` |  | The line where the sound is. |
| `--pg-wave-playhead-width` | `2px` |  | Width of that line. |
| `--pg-wave-zero` | `none` |  | The line of silence, through the middle: a colour, or `none`. |
| `--pg-wave-axis` | `none` |  | `block` shows times below the wave, `none` hides them. |
| `--pg-wave-tracks` | `rows` |  | The tracks of a sound that tells them: `rows`, `layers` in one wave, or `none` (the wave of all together). |
| `--pg-wave-track-height` | `2.25rem` |  | Height of a track's row. |
| `--pg-wave-track-stroke-width` | `1px` |  | Width of a track's outline. |
| `--pg-wave-track-opacity` | `0.25` |  | Opacity of a track's fill where it is still to be heard; `0` leaves the outline. |
| `--pg-wave-track-1` | `oklch(from var(--pg-blue, var(--pgd-blue, light-dark(#2e61a0, #8ebaf4))) 0.34 calc(c * 1.3) h)` | `oklch(from var(--pg-blue, var(--pgd-blue, light-dark(#2e61a0, #8ebaf4))) 0.61 calc(c * 1.3) h)` | Colour of the first track, from `blue`. |
| `--pg-wave-track-2` | `oklch(from var(--pg-yellow, var(--pgd-yellow, light-dark(#7a5b00, #d3b36e))) 0.6 calc(c * 1.3) h)` | `oklch(from var(--pg-yellow, var(--pgd-yellow, light-dark(#7a5b00, #d3b36e))) 0.85 calc(c * 1.3) h)` | Colour of the second track, from `yellow`. |
| `--pg-wave-track-3` | `oklch(from var(--pg-orange, var(--pgd-orange, light-dark(#914b0e, #e7a77c))) 0.38 calc(c * 1.3) h)` | `oklch(from var(--pg-orange, var(--pgd-orange, light-dark(#914b0e, #e7a77c))) 0.67 calc(c * 1.3) h)` | Colour of the third track, from `orange`. |
| `--pg-wave-track-4` | `oklch(from var(--pg-purple, var(--pgd-purple, light-dark(#704d94, #c5a8e9))) 0.64 calc(c * 1.3) h)` | `oklch(from var(--pg-purple, var(--pgd-purple, light-dark(#704d94, #c5a8e9))) 0.79 calc(c * 1.3) h)` | Colour of the fourth track, from `purple`. |
| `--pg-wave-track-5` | `oklch(from var(--pg-cyan, var(--pgd-cyan, light-dark(#036e77, #65c9d4))) 0.48 calc(c * 1.3) h)` | `oklch(from var(--pg-cyan, var(--pgd-cyan, light-dark(#036e77, #65c9d4))) 0.91 calc(c * 1.3) h)` | Colour of the fifth track, from `cyan`. |
<!-- tokens:end -->

## Strings and languages

A playground speaks the language of your page: 27 languages besides English come with it. All its own words come from a *catalogue* of texts: buttons, status lines,
tooltips, what a screen reader hears, the editor's own phrases.

Two kinds of text are not in it. What a program or a compiler prints is not translated. The titles of a language's outputs and options are the package's
([Titles of tabs, options and examples](#titles-of-tabs-options-and-examples)).

### Your own labels

Say only what you change. The rest stays as it is: the shipped translation, or English.

**One word on the whole page,** in each language you name:

```js
import { configure } from "@paidia/core/element/define"; // or from "/paidia/element/define.js"
configure({ messages: { en: { run: "Go" }, de: { run: "Los" } } });
```

**One word on one playground,** whatever its language:

```js
document.querySelector("paidia-playground").messages = { run: "Go" };
```

**A whole language** that the framework does not have: copy `locales/en.json`, translate its texts,
say the language in its first three entries, and register it.

```js
import { registerLocale } from "@paidia/core/i18n";
import eo from "./eo.json"; // { "$lang": "eo", "@name": "Esperanto", "@dir": "ltr", "run": "Ruli", … }
registerLocale(eo);
```

**Without a script,** for a directory that `paidia site` builds: `paidia site … --messages <dir>` (with Nix
`messages = ./texts;`), with a file for each language in `<dir>`. `de.json` is `{ "run": "Los" }`, or a whole catalogue. English is
built in and not fetched, so its words go through `configure()`.

The keys are in [the table below](#the-keys). A few texts name a button, such as `pressRun`
("Press Run."): change them with it. `registerMessages()` is for the words of a control of your own
([below](#words-of-your-own-controls)).

### Titles of tabs, options and examples

The words on the tabs, the panes, the input fields and in the examples menu are not in the catalogue. The
language's package names them, in its manifest and in a translation for each language it has one for. A page shows
the ones in its language.

**To say another title,** give it in the shape of such a translation, by package and language:

```js
configure({
  titles: {
    // the package's id, or one of its other names
    ocaml: {
      de: {
        outputs: { run: { title: "Ergebnis" } },
        examples: { "Hello, world": "Hallo Welt" },
      },
      en: { outputs: { run: { title: "Result" } } },
    },
  },
});
```

The keys are `name` (of the language), `outputs`, `groups` and `examples`. An output has a `title`, `parts` and
`options`: `options: { mode: { title: "Modus", values: { fast: "Schnell" } } }`
([protocol.md](protocol.md#2-the-manifest), `l10n`). The ids are those of the package's `manifest.json`.
They stay in every language, so `tabs="run"` works on each page.

**Without a script:** `paidia site … --titles <dir>` (with Nix `titles = ./titles;`), with a file `<package>/<tag>.json` for each language, such
as `{ "outputs": { "run": { "title": "Ergebnis" } } }`. The page fetches no more files for it, and
`paidia pages` writes these titles into the pages. It does not know those of `configure()`.

- **Which title.** Each is looked up by itself: yours, then the package's translation, then its manifest. Yours for
  a language reach its regions, as your labels do.
- **A name that the package does not have** is ignored, and the console names it. With `--titles` it is an error.
- **A package from outside your sources** keeps its own titles.

### Languages and catalogues

**The 27 translations** of `@paidia/core` are `af`, `ar`, `de`, `el`, `es`, `fa`, `fr`, `hi`, `id`, `is`, `it`, `ja`, `ko`, `la`, `mn`, `nl`, `pl`, `pt-BR`, `pt-PT`,
`ru`, `sv`, `th`, `tr`, `uk`, `vi`, `zh-Hans` and `zh-Hant`. Each was translated and checked by two different agents. Each is `locales/<tag>.js` (the module
`@paidia/core/locales/<tag>`) and `locales/<tag>.json`. How a page gets one depends on how it loads the elements:

| The page loads the elements | A shipped language |
|---|---|
| from a playgrounds directory (`paidia site`, `lib.mkPlaygrounds`, the Astro integration), or in the framed embed | built in: the directory holds every one but English, and a playground fetches the one its language needs |
| in its own bundle | `registerLocale(de)`, `de` imported from `@paidia/core/locales/de` |
| from a CDN, with the import map | `configure({ messages: { de } })`, `de` imported from `@paidia/core/locales/de.js` |

**Which language.** The element's own `lang`, else the nearest ancestor's (across shadow roots), else `<html lang>`, else English. `<html lang>` is watched: a page that
switches language draws its playgrounds again, the editor's phrases included. `navigator.language` is never read. The page decides its language, so a server and a
browser show the same words. In a wrapper, `lang` is a prop.

**Which text.** Each key is looked up by itself, and the first that has it wins:

1. the element's own `messages`;
2. your words, from `configure({ messages })` or `registerLocale()`;
3. a catalogue that the page registered, by either call;
4. the catalogue that the directory ships, with what `--messages` laid over it;
5. English.

- **Words or a catalogue.** Texts with an `@name`, the language's own name, are a catalogue, as every
  shipped one is; texts without it are your words. So it does not matter which comes first, and a
  catalogue that arrives late does not take your words back. Of two of a kind the later wins, key by key.
- **Regions.** Your words for a language reach all its regions: those for `pt` lie over the shipped
  `pt-BR` and `pt-PT`. Where you have the key for `pt` and for `pt-BR`, a page in `pt-BR` says the
  latter. They do not reach another script: words for `zh`, which is Simplified Chinese, leave `zh-TW` alone.
- **Plurals.** Each form is a key: with `graphLabel_one` alone you change one form, and the others stay.
- **A key that does not exist** (misspelt, or renamed in a newer version) is ignored, and the console
  names it once. TypeScript refuses it, and with `--messages` it is an error.
- **What is fetched.** The directory's catalogue, unless the texts of the page have every key.

All copies of the library on a page share these texts.

**How a tag finds its catalogue.** By CLDR's rules, not by cutting the tag short. `Intl.Locale(tag).maximize()` finds the script. Then the tags are tried in this
order, key by key: language-script-region, language-script, language-region, the CLDR parent, the language, then English. So `zh-TW` is `zh-Hant-TW`, `zh-Hant`, `zh-TW`,
`zh`, and `pt-BR` is `pt-Latn-BR`, `pt-Latn`, `pt-BR`, `pt`. The parents and aliases are a small table:

| Tags | Take |
|---|---|
| every `es-*` but `es-ES` | `es-419` |
| the Portuguese of Angola, Mozambique and the other non-Brazilian regions | `pt-PT` |
| `zh-HK`, `zh-MO` | `zh-Hant` |
| `no` | `nb` |
| `iw` | `he` |

Ship `zh-Hans`, `zh-Hant`, `pt-BR` and `pt-PT` as files of their own.

### Words of your own controls

A control, a feature or an item view of your own ([elements.md](elements.md#extending)) says its words through the same translator, in the page's language:

```js
import { registerMessages } from "@paidia/core/i18n";
const words = registerMessages(
  "quiz", // your name for them: lower-case letters, digits and hyphens
  { correct: "Correct", score_one: "{count} point", score_other: "{count} points" },
  { tag: "de", texts: { correct: "Richtig", score_one: "{count} Punkt", score_other: "{count} Punkte" } },
);
defineControl({ name: "quiz.score", state: (snapshot, t) => ({ label: t(words.key("score"), { count: 3 }) }) /* … */ });
```

- English comes first. Each further language is one more call with the same English. Where the page speaks none of them, or one lacks a text, the words are English.
- The texts follow [the format below](#files-and-formats). A text that breaks a rule, other words under a name that is taken, and a key that does not exist throw a
  `TypeError` at the call.
- The same call again changes nothing, so a module may run twice, as a development server does.
- To change a built-in text, see [Your own labels](#your-own-labels).

### Files and formats

**From the built directory.** `paidia site` (and `assembleSite()`) writes each shipped catalogue but English under `blobs/`, named by its content, and `index.json`
lists it. A playground fetches the file of its language, checks the hash and reads it as data, never run. `paidia verify` checks every listed catalogue.

`--messages <dir>` (`assembleSite({ messages })`) lays each `<dir>/<tag>.json` over them by the rules above. So your words are in the one file that a reader
fetches: those for `pt` in the files of `pt-BR` and `pt-PT` too. A region that has no file of its own, such as `es-MX`, gets one: the shipped `es` with your words
over it. These are errors: a directory with no catalogue, a text that breaks the format below, a tag that no page looks for, an `en.json` that says other words than
the built-in ones.

**The format.** A catalogue is a flat record from a key to a text (`Messages`, in `@paidia/core/data`).

- A text has `{name}` placeholders and no markup.
- A plural is a family of keys with a suffix from `Intl.PluralRules`: `key_one` and `key_other`, and `key_zero`, `key_two`, `key_few`, `key_many` where the language
  needs them. `{count}` is the number.
- Keys that start with `$` or `@` are metadata: `$lang` (the tag), `@name` (the language's name in itself, for a language switcher) and `@dir` (`ltr` or `rtl`, else
  what CLDR says of the language).
- A key that a catalogue lacks is English.

**Numbers, lists and durations.** Every `Intl` formatter takes the language's tag: numbers through `Intl.NumberFormat`, lists through `Intl.ListFormat`, durations through
`Intl.DurationFormat` where the browser has it and the catalogue has no text of its own, else as "12 s". When no catalogue speaks the language, the texts are English and
so are the formats. A language that `Intl` has no data for (Latin) is formatted as English too, never in the reader's system locale, and its lists are joined with
commas alone.

**`lang` and `dir` of the view.** The language of the texts can differ from the page's: a `lang` for a language that the page does not speak, or a language with no
catalogue, so English. Then the view's root says its own `lang` and `dir`, so a screen reader picks the right voice and the toolbar the right direction. Where they
agree, the view adds nothing: the page's `lang` and `dir` apply.

**Right to left.** The toolbar and the tabs follow the page's `dir`. Code, editors and outputs stay left to right and isolated. Set `dir="rtl"` with `lang="ar"` as any page
does. A value filled into a right-to-left text is set between the invisible marks U+2068 and U+2069 (first strong isolate, pop directional isolate), so that a Latin
name does not trade places with the number beside it. So is a value with a right-to-left letter or a directional control in a left-to-right text. A test that
compares a translated text with a value in it expects them.

### Contributing a translation

1. Copy `locales/en.json` to `locales/<tag>.json` and translate the values. The first three entries name the language: its tag, its name in itself, its direction. Edit
   nothing else, not `messages.ts` either, which the files are generated from.
2. Read the notes. `locales/en.notes.json` holds, for every key, the note for translators (where the text appears, who reads it), the longest a text may be, the `{names}`
   it must keep, and the same as Weblate flags. `locales/en.po` is the same as monolingual gettext (`#.` notes, `#,` flags, plural families as `msgid_plural`), for a tool
   that prefers it. Weblate and similar tools read these (JSON as `i18next v4`, or PO).
3. Check it with `checkCatalogue()` and `catalogueWarnings()` from `@paidia/core/data` (below).
4. Send it as a pull request. It ships once someone other than its translator, a person or an agent, has checked it. A translation is contributed under MIT OR
   Apache-2.0, the licence of `locales/`.

`checkCatalogue()` names an unknown key, placeholders that differ from English's, markup, a text over its limit, and a plural family without every category its language
uses. Those are what `Intl.PluralRules` gives its tag (Arabic six), or English's where the runtime lacks the language. A missing key and a text equal to English's are
warnings, never a reason to refuse a partial translation.

| Name | What |
|---|---|
| `Catalogue` | the file's shape: a `Translation` of each `MessageKey`, plural families as `PluralKey`s |
| `Messages` | every key with its English text. A minor release adds keys, so a type that implements it whole breaks then |
| `MessageOverrides` | a partial of `Messages`: use this one, as the elements do |
| `english` | the English texts |
| `pluralCategories` | the six category names a plural key may end in (`zero` to `other`); `checkCatalogue` names those a language needs |

**Pseudo-locales.** `en-XA` (accented letters, about 40 % longer, in brackets) and `ar-XB` (English in Arabic letters, right to left, all six Arabic plural categories) are
made for the framework's own tests and ship nowhere. A browser test shows a playground in each, and fails when a toolbar text is cut off or sticks out, at a wide and a
narrow width. It shows every shipped catalogue the same at the narrow width, with the stepping and language-server buttons, in Chromium, and Arabic and the widest
Latin-script catalogue of each row in three browsers.

### The keys

<!-- strings:begin -->
| Key | English | Where and for whom |
|---|---|---|
| `run` | `Run` | Button that runs the program. |
| `activate` | `Activate` | Button that starts the language's tools when the language has nothing to run. |
| `runOn` | `Run on {host}` | Button that runs the code on the site's server, named in the label so that the reader sees where their code goes; their first press of one agrees to it: {host} is the server's address. |
| `downloadSize` | `({size})` | Follows Run, Activate or Check before the download, in a part of its own that a site may hide: {size} is the download ("2.8 MB"). |
| `downloadWords` | `{action}: downloads {name}, {size}` | The name and tooltip of Run, Activate or Check while a download is due, so that hidden words still say what downloads: {action} is the button's label, {name} the language, {size} the download ("2.8 MB"). |
| `loadingLanguage` | `Loading {name}…` | What a screen reader hears while the language downloads and starts: {name} is the language. |
| `loadingLanguageUnnamed` | `Loading the language…` | What a screen reader hears while the language downloads and starts, before its name is known. |
| `stop` | `Stop` | Button that stops a running program. |
| `reset` | `Reset` | Button that puts the original code back. |
| `undoReset` | `Undo reset` | Name and tooltip of the button that takes Reset's place after a press of it and brings back the reader's text that Reset replaced. The button shows the text of `undo`, which this one holds word for word. |
| `undo` | `Undo` | Button that takes the last edit in the editor back; in Reset's place, the Reset (`undoReset`). |
| `redo` | `Redo` | Button that makes the edit again that Undo took back. Not "run again". |
| `edit` | `Edit` | Button that makes read-only code editable, for a site that offers it. |
| `examples` | `Examples` | Name of the menu of example programs, on the button that opens it. |
| `vimKeys` | `Vim keys` | Checkbox: use Vim's key bindings in the editor. |
| `wrapLines` | `Wrap lines` | Button that turns the wrapping of long lines in the editor on and off; it looks pressed while it is on. |
| `pin` | `Pin` | Toggle button that holds an output's current result to compare later results with. |
| `format` | `Format` | Button that formats the code with the language server. |
| `rename` | `Rename` | Button that renames the name at the cursor. |
| `codeActions` | `Code actions` | Button that lists the language server's fixes and refactorings at the cursor. |
| `stepBack` | `Step back` | Button that moves the checked code back by one step, for a language that checks a proof or program in steps. |
| `step` | `Step` | Button that checks one more step of the code (a sentence, a tactic). |
| `stepTo` | `Step to cursor` | Button that checks the code up to the cursor. |
| `check` | `Check` | Button of an exercise that runs the page's tests on the reader's code: does it solve the exercise? |
| `hint` | `Hint` | Button of an exercise that opens the next hint the page wrote. |
| `hintsLeft` | `({n} left)` | Follows Hint, in a part of its own: {n} is how many hints are left to open, 0 and 1 too, so choose words that fit every number. |
| `solution` | `Solution` | Toggle button of an exercise that opens and closes the solution the page wrote. |
| `copy` | `Copy` | Button that copies the code to the clipboard, for a site that offers it. |
| `copyOutput` | `Copy output` | Button that copies an output's text to the clipboard, for a site that offers it. |
| `copied` | `Copied` | What a copy button says for about two seconds after it copied, and a screen reader hears. |
| `share` | `Share` | Button that gives the reader a link to the page with their code in it, for a site that offers it. |
| `linkCopied` | `Link copied` | What the Share button says for about two seconds after it put a link to the code on the clipboard, and a screen reader hears. |
| `linkTooLong` | `Link too long` | What the Share button says instead when the link to the code would be too long to send: nothing was copied. |
| `changesNotSaved` | `Your changes are not being saved.` | Below the code, for as long as it is so: what the reader types is not kept for their next visit, as the browser or the site's store does not take it. |
| `linkNotOpened` | `The program in this link could not be opened.` | Below the code, where the page's address is a link that holds a program: the link is damaged, or too long, so the code is what it was without it. |
| `linkWaits` | `This link has another program. The code here stays until you reload the page.` | Below the code, when the reader follows a link that holds another program for it while the page is open, and has written or chosen code here: that code stays, and a reload of the page puts the link's program in its place. |
| `exampleIncomplete` | `Part of this example is missing here, such as its files or its input. It may not run as it should.` | Below the code, when the program is one of the language's examples that has more than its code, such as files, and that rest did not load or cannot be used on this page. |
| `twoVersions` | `There are two versions of this code, for example from another tab. Choose the one to keep.` | The question below the code when this code was changed in another tab too: the text in the editor is one version, the other is kept. Two buttons follow it, `keepThis` and `showOther`. |
| `keepThis` | `Keep this one` | Button after `twoVersions`: the version in the editor stays, and the other one is gone. |
| `showOther` | `Show the other` | Button after `twoVersions`: the other version comes into the editor. The question stays, and the same button shows the first one again. |
| `download` | `Download` | Button that saves a file: the program and the files of its project as a ZIP file, or what the program made. |
| `expand` | `Expand` | Button that makes the playground fill the browser's window; nothing folded is opened. |
| `expandLeave` | `Leave full window` | The Expand button while the playground fills the browser's window: it puts the playground back in its place in the page. |
| `inputStdin` | `Input` | Label of the text field that holds what the program reads from its standard input. |
| `inputArgv` | `Arguments` | Label of the field for the program's command-line arguments. |
| `inputWaiting` | `Waiting for input` | Name of the line a running program waits on while the reader types it, for a screen reader. |
| `inputFrom` | `{output}: {prompt}` | Label of the line a running program waits on, in a package with more than one output: {output} is the title of the output that asks (as its tab says), {prompt} what its program asked, or the label of standard input. |
| `inputEnd` | `End of input` | Button that tells a program waiting for a line that the reader has no more input. |
| `inputTimed` | `The run's time limit counts again while it waits.` | Note under that line once the program has waited long: from now on the run's time limit counts while it waits, and may stop it. |
| `inputAsks` | `Left empty, the program asks while it runs` | Shown in the empty standard-input field, in place of text: a reader who types nothing there is asked for each line while the program runs. |
| `inputCannotPause` | `Here a program cannot pause for input: type it before Run.` | Note under the standard-input field: here a program cannot pause to ask for input, so the reader types it before Run. "Here" names no cause: the page, its settings or the browser may be why, so do not blame the browser. |
| `jsFallback` | `JavaScript fallback` | Note: the engine runs as plain JavaScript because this browser lacks something. |
| `missingFeatures` | `This browser lacks {features}` | Tooltip of that note, and the note itself where another WebAssembly build runs instead: {features} is a list of browser features. |
| `degraded` | `Here {name} runs without {features}.` | Note above an output when the build of the language that runs here lacks features a better build has: {name} is the language, {features} a list of the package's own feature names ("input"); keep a word or a sign between the two. "Here" names no cause: the page, its settings or the browser may be why, so do not blame the browser. |
| `variantLacks` | `Here {name} runs a build that lacks:` | Note above an output, before a list: here a build of the language runs that lacks what a better build has, and the list after it gives what it lacks in the package's own words ("one core"), which are not translated: {name} is the language. "Here" names no cause: the page, its settings or the browser may be why the better build does not run, so do not blame the browser. |
| `outputsLabel` | `Outputs` | Name of the row of tabs, one per output, and of a frame that shows one: the word for a program's outputs, not "tabs". |
| `filesLabel` | `Files beside the code` | Name of the row above the code with one button per file the program uses beside the code; a button shows that file's text. |
| `useSolution` | `Use the solution` | Button under an exercise's solution, drawn as the lines it changes in the reader's code: puts the solution in the editor in place of that code. |
| `codeReplaced` | `The code was replaced. This can be undone.` | Under an exercise's solution once the button `useSolution` put it in the editor in place of the reader's code: the button then says Undo and brings that code back. A screen reader hears it then, and after the reader chose an example. |
| `hintsLabel` | `Hints and solution` | Name of the place below the code of an exercise that holds the hints the reader opened, as a list, and the solution. |
| `exampleN` | `Example {n}` | Name of an example without a title: {n} is its place in the list. |
| `packageNotLoaded` | `The package did not load.` | The language package could not be fetched or is not valid. |
| `networkFailed` | `The download failed. Check your connection and try again.` | A download failed: the language, its code or one of its files could not be fetched, most often because the reader is offline. Said beside Run and in the output. The reader can press Run again. |
| `pageUpdated` | `The page may have changed since you opened it. Load it again.` | Said in the place of the sentence before it (`networkFailed`), where the server answered and a file that the page needs is not there any more, or is another one: most often a new version of the site was published while the reader had the page open. Trying again does not help. The page keeps what the reader typed. "May", for it is not certain. |
| `pageUpdatedCopy` | `The page may have changed since you opened it. Copy your code first, then load the page again.` | The same where what the reader typed is lost when the page is loaded again. |
| `frameBlocked` | `The part of the page that runs the code did not load. Check your connection. If you use a content blocker, allow this page.` | The hidden part of the page in which the reader's code runs did not come: the connection is down, or a content blocker (an extension of the browser that blocks advertisements, say) stopped it. "Allow this page" is what the reader does in such a blocker. |
| `noWebAssembly` | `This language needs WebAssembly, which is turned off or missing in this browser.` | The language needs WebAssembly, a part of the browser that some settings turn off (Lockdown Mode on an iPhone, say). "WebAssembly" is a name: it stays as it is. |
| `browserTooOld` | `This browser is too old to run code on this page. Update it or use another one.` | The browser is older than this page supports, so no code runs in it. |
| `codeTooLong` | `The code is too long. Make it shorter and try again.` | The code, or the files beside it, are longer than what can be checked or run (millions of characters). |
| `needsResult` | `This program needs the result of another one on this page. Run that one first.` | Said in the place of the output, where the program reads a file that is the result of another program on the page, with a Run of its own: that one was not run yet, or its run gave no result. |
| `pressFailed` | `That did not work. Load the page again if it does not work the next time either.` | Said below the code when a button did nothing, for an error of the page's own program that has no better sentence. It names no button. |
| `downloading` | `Downloading {name}…` | The language, or what one of its examples needs, downloads: {name} is the name of the language or of the example. |
| `downloadingUnnamed` | `Downloading the language…` | The language downloads, before its name is known. |
| `downloadingPercent` | `Downloading {name}… {percent}` | The same with progress: {percent} is a percentage ("42%"). |
| `downloadingPercentUnnamed` | `Downloading the language… {percent}` | The language downloads, before its name is known: {percent} is a percentage ("42%"). |
| `starting` | `Starting {name}…` | The engine starts: {name} is the language. |
| `startingUnnamed` | `Starting the language…` | The engine starts, before the language's name is known. |
| `restarting` | `Restarting {name}…` | The engine starts again after a stop: {name} is the language. |
| `restartingUnnamed` | `Restarting the language…` | The engine starts again after a stop, before the language's name is known. |
| `engineFailed` | `The engine could not start.` | The engine did not start. |
| `noVariant` | `This language cannot run here.` | Said beside Run and in the output when the engine cannot start because no build of the language runs here (each needs something this page, its settings or the browser lacks, such as threads) and no server of the site takes it. "Here" names no cause: do not blame the browser, which is often not why. |
| `serverStarting` | `Starting the language server…` | The language server (the part that gives hints and errors) starts. |
| `serverFailed` | `The language server failed.` | The language server stopped working. |
| `checkingStopped` | `Checking the code did not finish. The code is checked again when it changes.` | Said below the code when the check for errors, which goes on by itself while the reader writes, did not come to an end: some languages compute the program in order to check it, and this one runs on and was stopped, or it broke the checker (it took all memory, say). Name neither cause: the sentence stands for both. The other playgrounds of the page go on. The last sentence says when it is checked again. |
| `remoteTitle` | `Run on the site's server` | Accessible name of the box that asks before the code goes to the site's server. |
| `remoteConsent` | `Running this sends your code to {host}, which runs it for this site. Send it?` | The question before the code is sent to the site's server: {host} is that server's address. |
| `remoteSend` | `Send and run` | Button that agrees to send the code and runs it. |
| `remoteCancel` | `Cancel` | Button that declines to send the code. |
| `remoteCheckTitle` | `Check the code on the site's server` | Accessible name of the box that asks before the code is sent to the site's server to be checked as the reader types. |
| `remoteCheckConsent` | `Checking your code as you type sends it to {host}, which does the checking for this site. Send it there?` | The question before the code is sent to the site's server, as it is typed, for hints and errors: {host} is that server's address. |
| `remoteCheckSend` | `Check code on {host}` | Button that agrees to send the code for checking: {host} is the server's address. |
| `remoteCheckCancel` | `Not now` | Button that declines, for now, to send the code for checking. |
| `remoteQueued` | `Waiting for room on {host}: place {place}…` | The server has no room yet: {host} is its address, {place} this run's place in the line, 1 for the next one in. |
| `remoteMaintenance` | `{host} is down for maintenance. Try again in {seconds} s.` | The server is being maintained: {host} is its address, {seconds} the seconds to wait. |
| `remoteFailed` | `The site's server cannot be used now. Try again later.` | The site's server, which runs the code or checks it, was not reached, refused or went away, for a reason the reader can do nothing about. |
| `remoteAgain` | `{host} is not available right now. Trying again in about {seconds} s…` | The server went away for now, as while it is updated, and the page asks it again by itself: {host} is its address, {seconds} about how many seconds after this is first said. The number does not count down. |
| `running` | `Running` | The step a run is in when it has not named one. |
| `progress` | `{what}…` | A step in progress: {what} is its name. |
| `progressTime` | `{what}… {time}` | A step in progress for a while: {what} is its name, {time} how long ("12 s"). |
| `timedOut` | `Stopped: it took too long.` | A run was stopped because it took too long, step and time unknown. |
| `timedOutOver` | `Stopped: it took too long (over {time}).` | A run was stopped: {time} is the limit. |
| `timedOutStep` | `Stopped: {step} took too long.` | A run was stopped: {step} is the step that took too long. |
| `timedOutStepOver` | `Stopped: {step} took too long (over {time}).` | A run was stopped: {step} is the step, {time} the limit. |
| `couldNotRun` | `Could not run.` | A run could not start or crashed. |
| `couldNotRunWhy` | `Could not run: {message}` | The same with the reason: {message} is what went wrong. |
| `stopped` | `Stopped.` | The reader stopped a run. |
| `outputTooLong` | `Stopped: the output was too long.` | A run was stopped because it printed too much, as a loop that prints without end does. What it printed until then stays below. |
| `engineRestarted` | `The engine was restarted. Run it again.` | A run ended before it was done, since the program of another playground on the page had to be ended with its engine. It names no button: the reader may have pressed Run, Check or Refresh. |
| `srRunning` | `Running…` | What a screen reader hears while a run is in progress. |
| `srTimedOut` | `Stopped: it ran too long.` | What a screen reader hears when a run was stopped for taking too long. |
| `srError` | `Finished with an error.` | What a screen reader hears when a run ended with an error. |
| `srFinished` | `Finished.` | What a screen reader hears when a run ended well. |
| `srReset` | `The code was reset. This can be undone.` | What a screen reader hears after Reset put the original code back: the Undo reset button, now in Reset's place, brings the reader's code back. |
| `srCodeReplaced` | `The code was replaced.` | What a screen reader hears after the reader chose an example, which took the place of the code, where the editor cannot undo that. |
| `srCodeBack` | `The earlier code is back.` | What a screen reader hears after the reader took back a Reset, or a solution put in place of their code: the code from before is in the editor again. |
| `srHint` | `Hint {n}: {text}` | What a screen reader hears when the reader opens a hint of an exercise: {n} is its place in the list, {text} the hint. |
| `srTests` | `Tests passed: {passed} of {total}.` | Above the results of three tests or more, and what a screen reader hears when an exercise's tests ran: {passed} of them passed, {total} is how many there are. Each may be any number, 0 and 1 too, so choose words that fit every number. |
| `refresh` | `Refresh` | Button that computes an output again. |
| `pressRun` | `Press Run.` | Shown in an output that Run has not filled yet. |
| `pressCheck` | `Press Check.` | Shown in the place of an exercise's test results while Check has not run them yet: it names the button of `check`. |
| `nothingToShow` | `Nothing to show.` | Shown in the place of a program's result when a run gave none: the program printed nothing, or a part of its result, such as its figures or its error messages, is empty. It is no failure. |
| `outdated` | `This output may be out of date.` | Note above what an output shows, once the code, or what earlier runs defined, is no longer what it came from. |
| `earlier` | `This output is from an earlier run.` | Note above what an output shows, while a new run has shown nothing yet, or under the error of one that could not run: what is below came from a run before it. While the run goes on, what it does may follow as a sentence of its own. |
| `finishedIn` | `Finished in {time}` | Below what a program printed: how long its run took, which is over, on a site that shows it. `{time}` is a duration, such as "38 ms", "1.2 s" or "1 min 5 s". |
| `errorStream` | `Error output:` | Said by a screen reader before what a program wrote to its error stream (stderr), which the page shows with a line beside it. |
| `layingOutGraph` | `Laying out the graph…` | Shown while a graph is laid out. |
| `graphTooLarge` | `This graph is too large to draw, so it is shown as a list.` | Shown above a list of a graph's nodes, each with the nodes that its edges go to, in place of the picture. |
| `downloadSvg` | `Download SVG` | Button that saves a graph as an image file. |
| `graphLabel_one` | `A graph of {count} node` | Screen-reader name of a graph: one node. |
| `graphLabel_other` | `A graph of {count} nodes` | Screen-reader name of a graph: {count} nodes. |
| `passed` | `Passed:` | A test that passed, said before its name (screen readers). |
| `failed` | `Failed:` | A test that failed, said before its name (screen readers). |
| `skipped` | `Skipped:` | A test that did not run, since its author switched it off: before its name, "Skipped: sorts a list". |
| `expected` | `Expected:` | Before the value that a test expected, on the line above `got`: "Expected: 4". |
| `got` | `Got:` | Before the value that came, on the line under `expected`: "Got: 0". |
| `prelude` | `prelude` | The place of a message that is in the code shown before the reader's own. |
| `goToLine` | `Go to line {line}` | Below an error that the program printed: what a press on it does, which is to show the line of the code that the error is about. {line} is its number. |
| `needsRenderer` | `This output cannot be shown here ({kind}).` | In the place of an output that the page does not draw: it knows no way to draw this kind, or may not use it for an output that comes from outside the site. {kind} is the kind (a MIME type). |
| `couldNotDraw` | `This output could not be drawn: {message}` | Shown in an output's frame when its renderer failed: {message} is the renderer's error. |
| `imageTooLarge` | `Image not shown: too many pixels.` | Shown under the description of an image that the page leaves out: it, or the images of its output together, have too many pixels. |
| `tableRows` | `Rows {from}–{to} of {total}` | Beside a long table, of which some rows are shown: {from} and {to} are the first and the last of them, {total} how many the table has. Numbers. |
| `tablePrevious` | `Previous rows` | Button that shows the rows of a long table before those shown now. |
| `tableNext` | `Next rows` | Button that shows the rows of a long table after those shown now. |
| `traceLabel` | `Steps` | The name of the steps of a run, which a slider moves through: shown as its label and said to a screen reader. |
| `traceStep` | `Step {n} of {total}` | The place of a step among the steps of a run: {n} is its number, {total} how many there are. Numbers. |
| `traceBack` | `Back` | Button that goes to the step before the one shown. |
| `traceNext` | `Next` | Button that goes to the step after the one shown. |
| `traceMore` | `The run has more steps than these.` | Said where the steps of a run end, when the run has more steps than the page got. A sentence. |
| `traceShown` | `Showing the first {count} of {total} steps.` | Under the list of steps that a static copy holds, when it holds the first ones only: {count} of {total} steps. Two numbers. |
| `soundPlay` | `Play` | Button that plays a sound: a tune, a recording, spoken words. While it plays, the button says `soundPause`. |
| `soundPause` | `Pause` | Button that stops a sound that plays where it is, so that it can go on from there; in the place of `soundPlay`. |
| `soundPosition` | `Position` | The name of the slider that moves through a sound in time, said to a screen reader. |
| `soundPlace` | `{at} of {total}` | Where in a sound the reader is, said to a screen reader: {at} is the time since its start, {total} how long it lasts, both as "3.2 s" or "1 min 5 s". |
| `treeShown` | `Showing the first {count} levels of the tree.` | Under a tree that a program or the language made, when it is so deep that only its first levels are drawn: {count} is how many, 128. A sentence. |
| `stateUnused_one` | `{count} more, not used` | Beside the title of a group of a program's values, "Registers" or "Variables", under which the used ones are drawn: how many more the group has that the program does not use. One. |
| `stateUnused_other` | `{count} more, not used` | The same for {count} values. |
| `fileFromOutside` | `A program from outside this site made this file.` | Shown under a file that a program hands the reader to save, where someone other than this site wrote the program (it came with a link, say). |
| `pauseMotion` | `Pause motion` | Button above a web page that a program made and the output shows: it holds what moves in the page still, and looks pressed while it does. |
| `pageWidth` | `Page width` | Name of a slider above a web page that a program made and the output shows: it makes that page narrower, as on a phone. |
| `fullSize` | `Full size` | Button above a picture in an output that is wider than its place, on a phone say, and so is drawn smaller: it shows the picture as large as it was made, to be scrolled, and looks pressed while it does. |
| `canvasKeys` | `Keys control the picture while it is selected; Escape leaves it.` | Above a moving picture that a program draws and the reader controls with the keyboard, a small game say. Selected: it has the focus, after a click or with Tab. Escape is the key. |
| `pixels` | `{n} px` | Beside the slider for a page's width, and what a screen reader hears of it: {n} is the width in pixels ("480 px"). |
| `compareNone` | `No differences.` | Shown in a pane that compares two outputs when they are the same, and in place of an exercise's solution when the reader's code is the same. |
| `compareWaiting` | `Nothing to compare yet: run both outputs, or pin a result and run again.` | Shown in a pane that compares two outputs while one of them has no result yet. |
| `comparePinned` | `Pinned` | The name of the result a reader pinned, in the pane that compares an output with it. |
| `goalN` | `Goal {n} of {total}` | Heading of one goal of a proof when there are several: {n} is its place, {total} how many there are. |
| `noGoals` | `No goals.` | Shown in place of the goals of a proof when none is left. |
| `goToDefinition` | `Go to definition` | Button in the detail of a name in an output that marks the place in the code it stands for. |
| `tagged` | `Terms with details` | Name, for assistive technology, of an output's text whose terms open a detail when pressed (the arrow keys move between them). |
| `editorLabel` | `Code` | Name of the code field (screen readers). |
| `editorLabelNamed` | `{name} code` | Name of the code field when its language is known: {name} is the language's name (screen readers). |
| `preludeToggle_one` | `Prelude ({count} line)` | Button that shows or hides the code before the reader's own: one line. |
| `preludeToggle_other` | `Prelude ({count} lines)` | The same, {count} lines. |
| `setupToggle_one` | `Hidden code runs first ({count} line)` | The same button when code that the page keeps out of the program's text runs before it: one line. |
| `setupToggle_other` | `Hidden code runs first ({count} lines)` | The same, {count} lines. |
| `turnedCode` | `This code holds hidden direction characters: {names}` | Under the plain code field: the code holds invisible characters that change the direction in which letters are drawn; {names} is their numbers ("U+202E and U+2066"). |
| `markInserted` | `inserted` | Said before a line of code that the page marked as inserted (screen readers). |
| `markDeleted` | `deleted` | Said before a line of code that the page marked as deleted (screen readers). |
| `markMarked` | `marked` | Said before a line of code that the page marked, with its label after it when it has one (screen readers). |
| `uses` | `Uses:` | Said before the links to the cells that this one builds on, with its colon. |
| `fixedBefore` | `Fixed code before yours` | Names the code that the page fixes before the reader's own, which they cannot change (screen readers). |
| `fixedAfter` | `Fixed code after yours` | Names the code that the page fixes after the reader's own, which they cannot change (screen readers). |
| `keysIndent` | `Tab indents; Escape, then Tab, leaves the editor.` | Instruction read with the code field: the keys that leave it. |
| `keysIndentVim` | `Tab indents; Escape twice, then Tab, leaves the editor.` | The same while the editor has Vim's keys: the first Escape leaves Vim's insert mode, the second makes Tab leave. |
| `keysType` | `{mod}+I reads the problem or the type at the cursor.` | Instruction: {mod} is the name of the modifier key. |
| `keysProblems` | `F8 goes to the next problem, {mod}+Shift+M lists them.` | Instruction: the keys that go to the next problem of the code and list the problems. {mod} is the name of the modifier key; F8 and the letters stay. |
| `keysSearch` | `{mod}+F searches the code.` | Instruction: the key that opens the search in the code. {mod} is the name of the modifier key. |
| `keysRun` | `{mod}+Enter runs the code.` | Instruction: {mod} is the name of the modifier key. |
| `lineNote` | `Line {line}: {text}.` | Read with the code field: a note the page wrote on a line of the code. {line} is the line's number, {text} the note, ending without a full stop. |
| `noteN` | `Note {n}` | Name of the numbered button at the end of a line of code that its author wrote a note on, and of the note it opens; {n} is the number on the button. |
| `modControl` | `Control` | The Control key's name. |
| `modCommand` | `Command` | The Command key's name (Apple keyboards). |
| `nothingYet` | `Nothing yet: the language server is not running.` | What a screen reader hears when the type at the cursor is asked for and the language server is not running. |
| `hoverNoServer` | `This language has no language server.` | What a screen reader hears when the type at the cursor is asked for in a language that has no language server. |
| `hoverNothing` | `No information here.` | What a screen reader hears when the type at the cursor is asked for and the language server says nothing of that place. |
| `hoverServerStarting` | `The language server is starting.` | What a screen reader hears when the type at the cursor is asked for while the language server starts. |
| `phraseControlCharacter` | `Control character` | The editor's own phrase for a control character it shows as a symbol (a screen reader names it). |
| `phraseCompletions` | `Completions` | The editor's own phrase: the name of the list of completions (screen readers). |
| `phraseSelectionDeleted` | `Selection deleted` | The editor's own phrase: what a screen reader hears when a selection was deleted. |
| `phraseClose` | `close` | The editor's own phrase: the label of a button that closes a panel or a dialog. |
| `phraseRenameTo` | `New name` | The editor's own phrase: the name of the box where the new name of a renamed symbol is typed (screen readers). |
| `phraseNameRefused` | `This name was not accepted` | Said under the box of the new name when the language server gives no edit for it: it is no name in the language, say, or it is taken. The box stays open. No full stop at the end. |
| `phraseReferences` | `References` | The editor's own phrase: the name of the list of places that use the name at the cursor (screen readers). |
| `phraseNoReferences` | `No references found` | The editor's own phrase: said when the name at the cursor is used nowhere else. |
| `phraseCodeActions` | `Code actions` | The editor's own phrase: the name of the list of fixes and refactorings the language server offers (screen readers). |
| `phraseNoCodeActions` | `No code actions here` | The editor's own phrase: said when the language server offers no fix at the cursor. |
| `phraseRefused` | `Nothing changed: this would also change code you cannot edit` | Said at the cursor when the language server's answer to a format or a rename would change the page's fixed or hidden code around the reader's own: the whole answer is left out. |
| `phraseError` | `Error: {text}` | Said when the cursor goes to an error in the code: {text} is the compiler's own text (screen readers). |
| `phraseWarning` | `Warning: {text}` | Said when the cursor goes to a warning in the code: {text} is the compiler's own text (screen readers). |
| `phraseInformation` | `Information: {text}` | Said when the cursor goes to a piece of information about the code: {text} is the compiler's own text (screen readers). |
| `phraseHint` | `Hint: {text}` | Said when the cursor goes to a hint about the code, the mildest kind: {text} is the compiler's own text (screen readers). |
| `phraseProblems` | `Problems` | The editor's own phrase: the name of the list of errors and warnings in the code (screen readers). |
| `phraseNoProblems` | `No problems` | The editor's own phrase: the list's only line when the code has no error or warning; also said when the reader asks for the next one. |
| `phraseOtherPlaces` | `other places: {n}` | Said after a problem in the code, in brackets: it has to do with other places too, such as the first of two declarations. {n} is how many (screen readers). |
| `phraseFind` | `Find` | The editor's own phrase: the field for the text to search for in the code. |
| `phraseNext` | `next` | The editor's own phrase: the button that goes to the next match of the search; the word agrees with that for a match. |
| `phrasePrevious` | `previous` | The editor's own phrase: the button that goes to the match before; the word agrees with that for a match. |
| `phraseMatchCase` | `match case` | The editor's own phrase: a check box of the search: capital and small letters differ. |
| `phraseRegexp` | `regexp` | The editor's own phrase: a check box of the search: the text is a regular expression. |
| `phraseByWord` | `by word` | The editor's own phrase: a check box of the search: whole words only. |
| `phraseReplace` | `replace` | The editor's own phrase: the field for the text that replaces a match, and the button that replaces one. |
| `phraseReplaceAll` | `replace all` | The editor's own phrase: the button that replaces every match. |
| `phraseCurrentMatch` | `current match` | The editor's own phrase: said before the text of the match the search went to (screen readers). |
| `phraseOnLine` | `on line` | The editor's own phrase: said between the match's text and its line's number: "current match. let x = 1 on line 3." (screen readers). |
| `phraseReplacedLine` | `replaced match on line {line}` | The editor's own phrase: said when one match was replaced, {line} is its line's number (screen readers). |
| `phraseReplacedAll` | `matches replaced: {n}` | The editor's own phrase: said when every match was replaced, {n} is how many (screen readers). |
| `sessionLabel_one` | `Session {name} · {count} run` | The session chip's name for the session: one run so far; {name} is the session's name chosen by the page. |
| `sessionLabel_other` | `Session {name} · {count} runs` | The same, {count} runs. |
| `sessionRun` | `Run {n}` | The chip's note on this playground's own latest run in the session: {n} is the run's number, counted over all the session's playgrounds. |
| `sessionRunEdited` | `Run {n} (edited since run)` | The same when the code was changed after that run. |
| `sessionReset` | `Reset session` | Button that forgets everything the session's runs left behind; the next run starts afresh. |
| `sessionLostTimeout` | `The session was reset: a run took longer than {time}.` | The session ended because a run took too long and the engine was restarted: {time} is how long a run may take ("5 s"). |
| `sessionLostCrash` | `The session was reset: the engine stopped.` | The session ended because the engine stopped. |
| `sessionRerun` | `Run all again` | Button that runs again, in order, the playgrounds that had run in the session that ended. |
| `sizeB` | `{n} B` | A size in bytes: {n} is a number. |
| `sizeKB` | `{n} kB` | A size in kilobytes (1000 bytes). |
| `sizeMB` | `{n} MB` | A size in megabytes. |
| `durationSeconds` | `{s} s` | A time under a minute: {s} seconds. Used when the browser has no `Intl.DurationFormat`. |
| `durationMinutes` | `{m} min {s} s` | A time from a minute: {m} minutes, {s} seconds. |
<!-- strings:end -->
