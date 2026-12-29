# Examples by use

Pages to copy, for a site's author. Find the one that is like the page you have in mind, copy it, and change it to
your own. Each example says what its reader sees, what to change, and where the details are.

| You are | You want | Example |
|---|---|---|
| a writer, a blogger | a program in your text that the reader can change and run | [A program in an article](#a-program-in-an-article) |
| | a result that follows a slider, with no code in sight | [Only the result, with a slider](#only-the-result-with-a-slider) |
| | the old and the new way beside each other | [Before and after](#before-and-after) |
| | a chart that a program draws | [A program that draws a chart](#a-program-that-draws-a-chart) |
| | something that moves | [A picture that moves](#a-picture-that-moves) |
| | a program that talks with its reader | [A program that asks its reader](#a-program-that-asks-its-reader) |
| | the code in an answer of an AI, or in a comment, to be run | [Code that somebody else wrote](#code-that-somebody-else-wrote) |
| a teacher | an exercise with hints and a solution | [An exercise that checks itself](#an-exercise-that-checks-itself) |
| | the reader to write one part of a program | [A gap in a given program](#a-gap-in-a-given-program) |
| | cells that build on each other | [A notebook](#a-notebook) |
| | slides whose code runs | [Slides for a lecture](#slides-for-a-lecture) |
| | a sheet for the screen and for paper | [A worksheet to print](#a-worksheet-to-print) |
| | what a machine does, a step at a time | [The steps of a run](#the-steps-of-a-run) |
| | a recording whose words can be read along | [A recording with its words](#a-recording-with-its-words) |
| | the students' work to be there tomorrow, or gone | [A page that remembers, and one that does not](#a-page-that-remembers-and-one-that-does-not) |
| | the students to hand their program in | [Homework that is handed in](#homework-that-is-handed-in) |
| the author of a library or a language | the code blocks of your documentation to run | [The fences of a documentation site](#the-fences-of-a-documentation-site) |
| | your library loaded in each example | [Your library in every example](#your-library-in-every-example) |
| | one example in several languages | [The same in several languages](#the-same-in-several-languages) |
| | a page to try things and pass them on | [A page to try things and share them](#a-page-to-try-things-and-share-them) |
| | results in the page before anything runs | [Results that are there without a script](#results-that-are-there-without-a-script) |
| | what a compiler makes of a program | [What a compiler makes of a program](#what-a-compiler-makes-of-a-program) |
| | your own language in the browser | [A small language of your own](#a-small-language-of-your-own) |
| a researcher in programming languages | readers of your paper to try its language, also from one file | [A demo of a language from a paper](#a-demo-of-a-language-from-a-paper) |
| a logician, a mathematician | a proof with its goals | [A proof, step by step](#a-proof-step-by-step) |
| somebody with data | questions to a table | [Questions to a database](#questions-to-a-database) |
| | a program that reads the reader's own file | [The reader's own file](#the-readers-own-file) |
| | a program that goes on with a query's rows | [A query and the program that reads it](#a-query-and-the-program-that-reads-it) |
| | a web page drawn beside its source | [A web page beside its source](#a-web-page-beside-its-source) |
| | the page and its stylesheet, each in an editor | [A page and its stylesheet](#a-page-and-its-stylesheet) |
| the developer of an app | an editor in React, Vue or Svelte, and its result in the app | [An editor inside an app](#an-editor-inside-an-app) |
| | buttons of your own | [A button of your own](#a-button-of-your-own) |
| | the readers' programs on your server | [Programs kept on your server](#programs-kept-on-your-server) |
| | two people in one program | [Two people in one program](#two-people-in-one-program) |
| | your own colours, light and dark | [A look of your own](#a-look-of-your-own) |
| anybody with a special place for it | a playground on a page that is not yours | [On somebody else's page](#on-somebody-elses-page) |
| | no build and no files of your own | [From a CDN, with no build](#from-a-cdn-with-no-build) |
| | a page that is opened as a file, with no network | [One file for a disk](#one-file-for-a-disk) |
| | a host that sends no headers | [On GitHub Pages](#on-github-pages) |
| | a language of many megabytes | [A heavy language, only on a press](#a-heavy-language-only-on-a-press) |
| | a language that runs in no browser | [A language on your server](#a-language-on-your-server) |
| | a page in another language than English | [A page in Japanese](#a-page-in-japanese) |

## Before you copy

The examples stand on the setup of [sites.md](sites.md#with-npm-and-a-web-server): a playgrounds directory at `/paidia/`,
with the languages that the example names. For SQL and Python that is:

```sh
npm install @paidia/core @paidia/lang-python @paidia/lang-sql
npx paidia site public/paidia --base /paidia/ node_modules/@paidia/lang-python node_modules/@paidia/lang-sql
```

An example that is no whole page goes into the `<body>` of this one:

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width">
    <meta name="color-scheme" content="light dark">
    <title>My page</title>
    <link rel="stylesheet" href="/paidia/element/static.css">
    <script type="module" src="/paidia/element/define.js"></script>
  </head>
  <body>
    …
  </body>
</html>
```

- **A block that begins with the name of a file** (`// slider.js`) is a file beside the page, at the top of your site.
- **An example that says "with a bundler"** imports from the npm packages, so a tool such as Vite builds its script.
- **Another language** is another word in `language="…"`. [The list](https://github.com/paidia-dev/languages#languages)
  has all of them.
- **In HTML, write `<` in code as `&lt;`** and `&` as `&amp;`.

## In a text

### A program in an article

A paragraph, then a program with a Run button. The reader changes a number, runs it again and sees what comes out.
Nothing of Python is downloaded before they press Run, and the button says how much it is.

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width">
    <meta name="color-scheme" content="light dark">
    <title>Coffee at night</title>
    <link rel="stylesheet" href="/paidia/element/static.css">
    <script type="module" src="/paidia/element/define.js"></script>
  </head>
  <body>
    <h1>Coffee at night</h1>
    <p>A cup of coffee has about 95 mg of caffeine. Five hours later half of it is still there.</p>
    <paidia-playground language="python">
      <pre><code>caffeine = 95
hours = 0
while caffeine > 10:
    caffeine = caffeine / 2
    hours = hours + 5
print(f"After {hours} hours: {caffeine:.0f} mg")</code></pre>
    </paidia-playground>
    <p>What if you drink two cups?</p>
  </body>
</html>
```

**For your own:** put your program between `<pre><code>` and `</code></pre>`, its first line right behind the tag. For a
text in which most readers only look, `editor="none"` shows the code with a Run button and loads no editor.

More: [playgrounds.md](playgrounds.md#only-a-run-button) on how much of a playground to show, and
[sites.md](sites.md#ready-before-the-reader-gets-there) on a language that is ready before the press.

### Only the result, with a slider

The reader moves a slider and reads the result. The program is in the page and not shown.

```html
<label>Years <input id="years" type="range" min="1" max="40" value="10"></label>
<paidia-output for="savings" output="run" controls></paidia-output>
<div hidden>
  <paidia-playground id="savings" language="python" editor="none" load="eager">
    <pre><code>years = 10
total = 0
for year in range(years):
    total = (total + 1200) * 1.03
print(f"100 a month at 3 % for {years} years: {total:,.0f}")</code></pre>
  </paidia-playground>
</div>
<script type="module" src="/savings.js"></script>
```

```js
// savings.js
const slider = document.querySelector("#years");
const program = document.querySelector("#savings");

slider.addEventListener("input", () => {
  program.value = program.value.replace(/^years = .*$/m, `years = ${slider.value}`);
  program.run("run");
});
```

**For your own:** the script replaces one line of the program, so give each number that the reader may change a line of
its own. The first move of the slider downloads the language: say beside it how much that is, or leave the first run to
the Run button that `controls` shows.

More: [playgrounds.md](playgrounds.md#a-slider-beside-the-program) shows the result in an element of your own.

### Before and after

Two versions stand side by side, or one below the other on a phone. The lines that went are red on the left, the new ones
green on the right, and both versions run.

```html
<link rel="stylesheet" href="/versions.css">
<div class="versions">
  <paidia-playground language="python" title="Before" markers="del={2-3}">
    <pre><code>words = ["pear", "fig", "apple"]
for i in range(len(words)):
    print(i + 1, words[i])</code></pre>
  </paidia-playground>
  <paidia-playground language="python" title="After" markers="ins={2-3}">
    <pre><code>words = ["pear", "fig", "apple"]
for number, word in enumerate(words, start=1):
    print(number, word)</code></pre>
  </paidia-playground>
</div>
```

```css
/* versions.css */
.versions {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(24rem, 100%), 1fr));
  gap: 1rem;
}
```

**For your own:** `markers` counts the lines from 1. To show the change in one block, write it as a patch with a `+`, a `-`
or a space before each line, and give the playground the attribute `diff`. The text after the change is what runs:

```html
<paidia-playground language="python" diff>
  <pre><code> words = ["pear", "fig", "apple"]
-for i in range(len(words)):
-    print(i + 1, words[i])
+for number, word in enumerate(words, start=1):
+    print(number, word)</code></pre>
</paidia-playground>
```

More: [fences.md](fences.md#marks) has the marks, also for single words.

### A program that draws a chart

The reader runs the program and sees its chart below the code. R draws without any package.

```html
<paidia-playground language="r">
  <pre><code># faithful comes with R: 272 eruptions of the geyser Old Faithful.
hist(faithful$waiting, breaks = 20, col = "steelblue", border = "white",
     main = "Waiting for Old Faithful", xlab = "Minutes between two eruptions")</code></pre>
</paidia-playground>
```

**For your own:** in Python the chart comes from matplotlib, which is not in the npm package of Python. A site that is
built with Nix [adds it](https://github.com/paidia-dev/languages/blob/main/docs/nix.md#python).

More: [Results that are there without a script](#results-that-are-there-without-a-script) puts the chart into the page
when the site builds.

### A picture that moves

The reader sees the animation below its source, and changes its speed or colour. A reader who asked their
system for less motion sees it stand still.

```html
<paidia-playground language="html" autorun>
  <pre><code>&lt;div class="planet">&lt;/div>
&lt;style>
  .planet {
    width: 2rem;
    height: 2rem;
    margin: 4rem auto;
    border-radius: 50%;
    background: steelblue;
    animation: orbit 3s linear infinite;
  }
  @keyframes orbit {
    from { transform: rotate(0deg) translateX(3rem); }
    to { transform: rotate(360deg) translateX(3rem); }
  }
  @media (prefers-reduced-motion: reduce) {
    .planet { animation: none; }
  }
&lt;/style></code></pre>
</paidia-playground>
```

**For your own:** `autorun` draws the picture when the reader scrolls to it. Leave it out to wait for a press. The scripts of
the drawn page do not run, so what moves is CSS or SVG. A program that draws picture after picture on a canvas, such as a
game, needs a language whose package can do it. None of the ready-made ones does today, and
[a language of your own](#a-small-language-of-your-own) can.

More: [playgrounds.md](playgrounds.md#an-output-that-is-a-web-page) on the drawn page, and
[on canvases](playgrounds.md#a-program-that-moves).

### A program that asks its reader

The program prints a question and waits. The reader types a line below the output, and it goes on.

```html
<paidia-playground language="python">
  <pre><code>import random

secret = random.randint(1, 20)
guess = 0
while guess != secret:
    guess = int(input("A number from 1 to 20? "))
    if guess &lt; secret:
        print("More.")
    if guess > secret:
        print("Less.")
print("Yes!")</code></pre>
</paidia-playground>
```

**For your own:** Python can wait only where the browser lets a program pause (JSPI). In another browser it runs without
input. For a program that must work everywhere, add `inputs="stdin"`: the reader then writes all lines into a field
before they press Run. Some languages, such as Java and Go, can wait in every browser
([which ones](https://github.com/paidia-dev/languages/blob/main/docs/languages.md#input)).

More: [playgrounds.md](playgrounds.md#input).

### Code that somebody else wrote

An answer of an AI, a comment or a forum post comes as Markdown. The reader sees its text, and each block of code as a
playground with a Run button.

```html
<div id="answer"></div>
<script type="module" src="/answer.js"></script>
```

````js
// answer.js
const answer = `A dictionary counts them:

\`\`\`python
text = "to be or not to be"
count = {}
for word in text.split():
    count[word] = count.get(word, 0) + 1
print(count)
\`\`\`

Each word is a key, and its number the value.`; // what the model, or your server, gave you

const place = document.querySelector("#answer");
const languages = ["python", "sql"]; // those that your site has
// Text, then a language and its code, then text again.
const parts = answer.split(/^```(\S*)[^\n]*\n(.*?)\n?^```$/ms);
for (let i = 0; i < parts.length; i += 3) {
  const [text, language, code] = parts.slice(i, i + 3);
  const paragraph = document.createElement("p");
  paragraph.textContent = text.trim();
  place.append(paragraph);
  if (code === undefined) continue;
  if (languages.includes(language)) {
    const playground = document.createElement("paidia-playground");
    playground.language = language;
    place.append(playground);
    const model = await playground.ready;
    model.loadText(code, { provenance: "foreign" }); // somebody else's: it runs on the reader's press alone
  } else {
    const listing = document.createElement("pre");
    listing.textContent = code;
    place.append(listing);
  }
}
````

**What `foreign` does.** Every program runs in a sandbox, with no network and no way to your page. With this word the
page also knows that the code is not yours: nothing of it runs before the reader presses Run, not even to check it as
they read, and your own script cannot start it. Always say it for a text that you did not write, an answer of an AI too.

**For your own:** where the answer arrives piece by piece, make the playground once its block has ended. For whole posts, use
your site's Markdown renderer and make playgrounds of its code blocks in the same way.

More: [sandbox.md](sandbox.md#programs-from-elsewhere), and [model.md](model.md) for a chat that draws everything itself.

## For teaching

### An exercise that checks itself

The reader finishes the function and presses Check, which shows a verdict for each test. Below the code they open one
hint after the other, or the solution as the lines that it changes.

```html
<p>A year is a leap year if 4 divides it. But if 100 divides it, it is one only if 400 does too.</p>
<paidia-playground id="leap" language="python">
  <pre><code>def leap(year):
    return year % 4 == 0

print(leap(2024))</code></pre>
  <template data-tests>
def test_every_fourth_year():
    assert leap(2024) and not leap(2023)

def test_not_a_new_century():
    assert not leap(1900)

def test_but_every_fourth_century():
    assert leap(2000)
  </template>
  <template data-hint>What does your function say for 1900?</template>
  <template data-hint>`and` and `or` join two questions, and brackets say which belong together.</template>
  <template data-solution>
def leap(year):
    return year % 4 == 0 and (year % 100 != 0 or year % 400 == 0)

print(leap(2024))
  </template>
</paidia-playground>
```

**For your own:** each test is written as people who write the language do it
([for each language](https://github.com/paidia-dev/languages/blob/main/docs/languages.md#tests)). The tests and the
solution are in the page's source, where a reader who looks finds them.

More: [playgrounds.md](playgrounds.md#exercises), also on what your page can do once an exercise is passed, such as
show the way to the next one.

### A gap in a given program

The reader sees a whole program and can change only its middle. What stands around it is shown, and is read-only.

```html
<paidia-playground language="java" shown="prelude after">
  <template data-prelude>
class Main {
    static int largest(int[] numbers) {
        int result = numbers[0];
  </template>
  <pre><code>        // Look at each number: is it larger than the result?</code></pre>
  <template data-after>        return result;
    }

    public static void main(String[] args) {
        int[] numbers = {3, 41, 12, 9};
        System.out.println(largest(numbers));
    }
}</template>
</paidia-playground>
```

**For your own:** leave the word `prelude` or `after` out of `shown` to fold that part. A folded part after the code needs
the attribute `notes` on the playground. Tests, hints and a solution go into the same element, as in
[an exercise](#an-exercise-that-checks-itself).

More: [playgrounds.md](playgrounds.md#fixed-code-around-the-readers).

### A notebook

Text and cells follow each other, and a cell uses what the ones before it made. The value of a cell's last line is shown,
as in Jupyter.

```html
<p>The temperatures of a week, in degrees Celsius:</p>
<paidia-playground id="week" language="python" session="weather">
  <pre><code>week = {"Mon": 18, "Tue": 21, "Wed": 24, "Thu": 19, "Fri": 17}
max(week, key=week.get)</code></pre>
</paidia-playground>
<p>How warm was it on average?</p>
<paidia-playground id="mean" language="python" session="weather" depends-on="week">
  <pre><code>mean = sum(week.values()) / len(week)
mean</code></pre>
</paidia-playground>
<p>Which days were warmer than that?</p>
<paidia-playground id="warm" language="python" session="weather" depends-on="mean">
  <pre><code>[day for day, degrees in week.items() if degrees > mean]</code></pre>
</paidia-playground>
```

**For your own:** `session` gives the cells one memory, and `depends-on` says which cells a cell needs. A reader who starts
with the last cell gets the earlier ones run first. Without `session`, a cell runs the code of those it names anew each
time, which works in every language; Python and OCaml have sessions
([the list](https://github.com/paidia-dev/languages/blob/main/docs/languages.md#sessions)).

More: [playgrounds.md](playgrounds.md#cells-that-build-on-earlier-cells), also for a notebook whose results are in the
page from the start.

### Slides for a lecture

Each slide fills the window, and Page Down goes to the next. The code is large enough for the back row, and Run answers
at once, since the language starts while you talk about the first slide.

```html
<link rel="stylesheet" href="/slides.css">
<section>
  <h1>Recursion</h1>
  <p>A function that calls itself.</p>
</section>
<section>
  <h2>How many ways up the stairs?</h2>
  <paidia-playground language="python" preload="engine" editor="basic">
    <pre><code>def ways(steps):
    if steps &lt; 2:
        return 1
    return ways(steps - 1) + ways(steps - 2)

print(ways(10))</code></pre>
  </paidia-playground>
</section>
<section>
  <h2>What does it cost?</h2>
  <p>Try 30 steps.</p>
</section>
```

```css
/* slides.css */
html {
  scroll-snap-type: y mandatory;
  font: 1.6rem/1.4 system-ui, sans-serif;
}
body {
  margin: 0;
}
section {
  box-sizing: border-box;
  min-block-size: 100dvh;
  padding: 2rem 8vw;
  scroll-snap-align: start;
}
paidia-playground {
  --pg-font-size-code: 1em;
}
```

**For your own:** the size of the page's text sets that of the code. `preload="engine"` downloads and starts the language
for everybody who opens the page, so use it for a page that you show yourself. It only downloads on a device with a touch
screen alone or with little memory.

More: [sites.md](sites.md#ready-before-the-reader-gets-there) on `preload`, and [styling.md](styling.md#tokens) for
the sizes.

### A worksheet to print

On the screen the exercises run. On paper each has its whole code and lines to write on, with no buttons and no output.

```html
<link rel="stylesheet" href="/worksheet.css">
<h1>Lists</h1>
<p>What does each program print? Write it down first, then run it.</p>
<ol>
  <li>
    <paidia-playground language="python" editor="none">
      <pre><code>numbers = [3, 1, 2]
print(sorted(numbers), numbers)</code></pre>
    </paidia-playground>
    <div class="lines"></div>
  </li>
  <li>
    <paidia-playground language="python" editor="none">
      <pre><code>numbers = [3, 1, 2]
print(numbers.sort(), numbers)</code></pre>
    </paidia-playground>
    <div class="lines"></div>
  </li>
</ol>
```

```css
/* worksheet.css */
.lines {
  display: none;
}
@media print {
  li {
    break-inside: avoid;
  }
  paidia-playground::part(tabs),
  paidia-playground::part(output) {
    display: none;
  }
  .lines {
    display: block;
    block-size: 4rem;
    border-block: 1px solid #999;
    margin-block: 2rem;
  }
}
```

**For your own:** leave out the rule with `::part(output)` to print the results that are on the screen. Code is
always printed whole and in light colours.

More: [styling.md](styling.md#printing).

### The steps of a run

The reader runs a small program for a RISC-V processor, opens the tab Steps, and goes through it an instruction at a time,
forward and back. Each step shows what it changed, and the instruction is marked in the code.

```html
<paidia-playground language="riscv">
  <pre><code># The sum of 5, 4, 3, 2 and 1.
        li t0, 5
        li a0, 0
loop:   add a0, a0, t0
        addi t0, t0, -1
        bnez t0, loop

        li a7, 1        # print the number in a0
        ecall
        li a7, 10       # end
        ecall</code></pre>
</paidia-playground>
```

**For your own:** the ARM and MIPS assemblies have such steps too, and the λ-calculus shows how a term is reduced. A
language of your own can send the steps of anything, such as a sort.

More: [playgrounds.md](playgrounds.md#the-steps-of-a-run).

### A recording with its words

A sentence of a language course, to be heard and read. The reader presses Play, and each word is marked while it is
said. A press on a word goes to where it is said.

```html
<p>Listen, then say it yourself.</p>
<paidia-output id="greeting"></paidia-output>
<script type="module" src="recording.js"></script>
```

```js
// recording.js
const file = await fetch("/good-morning.wav");
const bytes = new Uint8Array(await file.arrayBuffer());
const base64 = btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""));

document.querySelector("#greeting").items = [
  {
    kind: "audio/wav",
    data: {
      base64,
      alt: "A woman says good morning in Spanish.",
      cues: [
        { startMs: 0, text: "Buenos " },
        { startMs: 450, text: "días, " },
        { startMs: 1100, text: "señor." },
      ],
    },
  },
];
```

**For your own:** a cue says when it begins, in milliseconds, and what is said then. The texts stand one after the other,
so each brings its own space, or a line break (`\n`). The file is a WAV file of at most 9 MiB, which every sound editor
writes. With `<paidia-output id="greeting" view="wave">` the reader sees the wave of the recording instead of the words.
Two elements with the same `items`, one of them with the wave, are one player. Programs can make sounds too: a package
that sends such an item marks the place in the code that is heard.

More: [protocol.md](protocol.md#sounds), [guide.md](guide.md#sounds).

### A page that remembers, and one that does not

The first program is as the student left it, also tomorrow, on this computer and in this browser. The second begins anew
at each visit.

```html
<h2>Your project</h2>
<paidia-playground id="project" language="python" storage="local">
  <pre><code>print("My project")</code></pre>
</paidia-playground>

<h2>Scratch paper</h2>
<paidia-playground id="scratch" language="python">
  <pre><code>print(17 * 23)</code></pre>
</paidia-playground>
```

**For your own:** the page keeps a program under its address and the `id`, so do not change either. Nothing leaves the
browser. In a room where several students use one computer, keep nothing, or write `storage="session"`: then the
program is gone once the tab is closed. What else a page keeps, and how to keep none of it, is one table in
[sites.md](sites.md#what-stays-in-the-readers-browser).

More: [Programs kept on your server](#programs-kept-on-your-server), for a student who changes computers.

### Homework that is handed in

The student writes and runs the program, then presses Hand in, and your server gets it as a field of a form.

```html
<form method="post" action="/hand-in">
  <p><label>Your name <input name="student" required></label></p>
  <paidia-playground id="homework" name="program" language="python" storage="local">
    <pre><code># Print the even numbers up to 20.
</code></pre>
  </paidia-playground>
  <button>Hand in</button>
</form>
```

**For your own:** `name` is the name of the field, and your server reads it like that of a `<textarea>`. To give a grade, run
the tests on your server. What a browser says about them can be made up.

More: [playgrounds.md](playgrounds.md#code-in-a-form).

## In documentation

### The fences of a documentation site

A code block of your Markdown becomes a playground, and the others stay as they are. How little you add depends on
the generator.

**Astro, Starlight.** The integration makes a playground of each fence with the word `playground`. The whole project is on
one page, [course.md](course.md):

```js
// astro.config.mjs
import paidia from "@paidia/astro";
import { defineConfig } from "astro/config";

export default defineConfig({
  integrations: [paidia({ dir: "playgrounds", base: "/paidia/" })],
});
```

**MkDocs, Sphinx, mdBook, Hugo, Jekyll** and others that write plain code blocks. One script tag makes a playground of each
block whose language your site has. The selector says which blocks:

```html
<link rel="stylesheet" href="/paidia/element/static.css">
<script type="module" src="/paidia/element/define.js"
  data-upgrade="pre > code[class*='language-']"></script>
```

| Generator | Where the two tags go | The selector |
|---|---|---|
| MkDocs | the block `extrahead` in a file `main.html` of the theme's `custom_dir` | as above |
| Material for MkDocs | the same | `div.highlight > pre` |
| mdBook | `theme/head.hbs` | as above |
| Hugo | the `<head>` of your theme's base template, `baseof.html` | as above |
| Jekyll | the `<head>` of your theme's layout, often `_layouts/default.html` | `div.highlighter-rouge pre` |
| Sphinx | the block `extrahead` of `_templates/layout.html` | `div[class*='highlight-'] > .highlight > pre` |

Material names the language of a block only with this in `mkdocs.yml`:

```yaml
markdown_extensions:
  - pymdownx.highlight:
      pygments_lang_class: true
```

**VitePress, Eleventy** and others whose Markdown parser is markdown-it take a plugin for it, which reads `playground`
and all other words of a fence. Where the generator lets you configure the parser, add the plugin as here:

```js
// site.js
import { playgroundsPlugin } from "@paidia/core/markdown-it";
import markdownIt from "markdown-it";

const md = markdownIt().use(playgroundsPlugin, { dir: "public/paidia", base: "/paidia/" });
export const page = md.render("```python playground\nprint(6 * 7)\n```\n");
```

**For your own:** with the integration or the plugin, a fence says the rest. This one has a title, a marked line, and its
output in the page:

````md
```python playground title="Area" {2} precompute
r = 2
print(3.14159 * r ** 2)
```
````

The output comes from the build. Astro's does it by itself; after any other, run
`npx paidia pages <built site> public/paidia`, which runs your pages' code on your machine.

The script tag sees the code and its language, and none of these words. There, write the playground in HTML, as in the
other examples. mdBook and Hugo can also have their fences read by
[`paidia pages`](generators.md#with-a-fences-words).

More: [generators.md](generators.md#docs-generators) has the block and the selector of each generator, and
[fences.md](fences.md#the-plugins) the plugins.

### Your library in every example

Each example of the page can import your library. The reader sees only the line that uses it, and can open its source above
the code.

```html
<paidia-playground class="shapes" language="python">
  <pre><code>print(area(2, 3))</code></pre>
</paidia-playground>
<paidia-playground class="shapes" language="python">
  <pre><code>print(outline(2, 3))</code></pre>
</paidia-playground>
<script type="module" src="/library.js"></script>
```

```js
// library.js
const answer = await fetch("/shapes.py");
const files = [{ name: "shapes.py", text: await answer.text() }];
for (const playground of document.querySelectorAll(".shapes")) {
  playground.files = files;
  playground.prelude = "from shapes import *";
}
```

```python
# shapes.py
def area(width, height):
    return width * height


def outline(width, height):
    return 2 * (width + height)
```

**For your own:** give a library of several files as several entries of `files`. This works for a language that
[reads files](playgrounds.md#files-beside-the-code). Published packages, such as NumPy, are built into the language by a
site that uses Nix ([how](https://github.com/paidia-dev/languages/blob/main/docs/nix.md#add-libraries)).

More: [playgrounds.md](playgrounds.md#hidden-code) on code that runs before the reader's.

### The same in several languages

One example is shown at a time, under a row of tabs. A reader who chooses JavaScript here
has it in each group of the site that offers it.

```html
<paidia-tabs label="Language" sync="language">
  <paidia-playground language="python">
    <pre><code>words = "to be or not to be".split()
print(len(set(words)))</code></pre>
  </paidia-playground>
  <paidia-playground language="javascript">
    <pre><code>const words = "to be or not to be".split(" ");
console.log(new Set(words).size);</code></pre>
  </paidia-playground>
  <paidia-playground language="ruby">
    <pre><code>words = "to be or not to be".split
puts words.uniq.size</code></pre>
  </paidia-playground>
</paidia-tabs>
```

**For your own:** a tab has the name of its language, or the playground's `label`, such as `label="Version 2"` where the tabs
are versions. Only the language that the reader runs is downloaded.

More: [playgrounds.md](playgrounds.md#several-playgrounds-in-tabs), and [fences.md](fences.md#tabs) for Markdown.

### A page to try things and share them

A page that is one playground, and Expand makes it as large as the window. The reader picks one of the language's examples
or writes a program of their own, and Share gives a link that opens the page with that program in it.

```html
<paidia-playground id="try" language="lua" toolbar="default examples expand share" share storage="local" preload>
  <pre><code>for i = 1, 3 do
  print("Hello " .. i)
end</code></pre>
</paidia-playground>
```

**For your own:** the program is in the link itself, behind the `#`, so your server stores nothing and does not see it.
Somebody who opens such a link has to press Run, whatever the page says. `preload` downloads the language as soon as the page is there;
leave it out for a large one.

More: [playgrounds.md](playgrounds.md#the-editor) on `share` and `storage`.

### Results that are there without a script

The build of your site runs the program and writes what it printed into the page. A reader without scripts, a search engine
and a feed reader have the code and the result. For the others Run works as ever.

```html
<paidia-playground language="python" precompute>
  <pre><code>for n in range(1, 6):
    print(n, n ** 3)</code></pre>
</paidia-playground>
```

Run this after your site is built, each time, with the directory of your pages and that of the playgrounds:

```sh
npx paidia pages public public/paidia
```

**For your own:** the command runs every playground of the pages, and fails where a program ends with an error. So it
also tests your examples. It runs them on your machine and not in a sandbox: use it for your own pages, not for those of
strangers.

More: [building.md](building.md#a-built-sites-pages). With Astro, `precompute: "all"` does it ([course.md](course.md)).

## Languages and proofs

### A proof, step by step

The reader goes through a proof a sentence at a time, forward and back. The goals show what is left to prove at each
place, and the checked part of the code is marked.

```html
<paidia-playground language="rocq" toolbar="step-back step step-to reset">
  <pre><code>Lemma add_zero : forall n : nat, n + 0 = n.
Proof.
  intros n.
  induction n as [| k IH].
  - reflexivity.
  - simpl. rewrite IH. reflexivity.
Qed.</code></pre>
</paidia-playground>
```

**For your own:** Rocq is a large download. A page whose readers only step through proofs needs none of it: a fence with the
word `states` has the build write the goals after each sentence into the site, and Step shows them at once.

More: [playgrounds.md](playgrounds.md#proof-states).

### What a compiler makes of a program

The code is on the left. Once the reader turns to it, the right side shows the instructions that the compiler makes of it,
and they follow as the reader types.

```html
<link rel="stylesheet" href="/compiler.css">
<div class="compiler">
  <paidia-playground id="average" language="c" tabs="none" toolbar="default -run" start="focus">
    <pre><code>int average(int a, int b) {
    return (a + b) / 2;
}</code></pre>
  </paidia-playground>
  <paidia-output for="average" output="llvm-ir" controls></paidia-output>
</div>
```

```css
/* compiler.css */
.compiler {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(24rem, 100%), 1fr));
  gap: 1rem;
  align-items: start;
}
.compiler > * {
  margin: 0;
}
```

**For your own:** `output` is one of those that the language has: `wasm` or `llvm-ir` for C, `js` for TypeScript,
`bytecode` for Java, Lua and Ruby, `assembly` for Go, `tree` for R, Ruby and Fortran. The script line
`console.log(document.querySelector("paidia-playground").playground.language)` lists them for the one on your page.

More: [playgrounds.md](playgrounds.md#outputs-apart-marks-and-comparisons).

### A small language of your own

The language of your course, your thesis or your tool runs in the reader's browser like the ready-made ones: with its
colours, its errors under the code, and outputs of its own. Begin with a copy of a template, the λ-calculus in TypeScript or
in Rust:

```sh
nix flake init -t github:paidia-dev/paidia#typescript
```

In the copy, `npm install` and then `npm run build` write the package to `dist/`. The site takes it beside the others:

```sh
npx paidia site public/paidia --base /paidia/ ../my-language/dist node_modules/@paidia/lang-python
```

```html
<paidia-playground language="lambda-template">
  <pre><code>(\x. x) (\y. y)</code></pre>
</paidia-playground>
```

**For your own:** an interpreter in TypeScript or JavaScript runs in the browser as it is. One in another language needs a
build for WebAssembly, or [a server](#a-language-on-your-server).

More: [guide.md](guide.md).

### A demo of a language from a paper

Your readers try the language without installing it. They choose one of the paper's programs from the menu, change it, and
run it or go through its evaluation a step at a time. Beside the code stands what your elaborator makes of it, and it follows
as they type.

```html
<link rel="stylesheet" href="/demo.css">
<h1>Trying out the λ-calculus</h1>
<div class="demo">
  <paidia-playground id="term" language="lambda-template" tabs="run trace" toolbar="examples run stop reset" start="focus">
    <pre><code>id = \x. x;
two = \f. \x. f (f x);
two id</code></pre>
  </paidia-playground>
  <section aria-labelledby="core">
    <h2 id="core">Without names</h2>
    <paidia-output for="term" output="debruijn"></paidia-output>
  </section>
</div>
```

```css
/* demo.css */
.demo {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(24rem, 100%), 1fr));
  gap: 1rem;
  align-items: start;
}
.demo > * {
  margin: 0;
}
```

**For your own:** the λ-calculus of the template stands in for your language, and `run`, `trace` and `debruijn` for the outputs
that your package declares. The menu lists the package's examples that need nothing beside
their code.

To put the demo beside the paper, write the page [as one file](#one-file-for-a-disk). It opens with a double click, and needs
neither a server nor a network.

More: [guide.md](guide.md#a-language-from-research) says how little a first demo needs, and what to look at before a blind
review.

## Data and the web

### Questions to a database

The reader writes a query and sees its result as a table. The tables that it asks are yours. The reader opens them from
a line above the code.

```html
<paidia-playground language="sql">
  <template data-setup>
CREATE TABLE book (title TEXT, author TEXT, year INTEGER);
INSERT INTO book VALUES
  ('Emma', 'Austen', 1815),
  ('Persuasion', 'Austen', 1817),
  ('Middlemarch', 'Eliot', 1871),
  ('Dracula', 'Stoker', 1897);
  </template>
  <pre><code>SELECT author, count(*) AS books, min(year) AS earliest
FROM book
GROUP BY author
ORDER BY books DESC;</code></pre>
</paidia-playground>
```

**For your own:** each Run begins with a new database, so a reader can delete rows without harm. The dialect is SQLite's. The
tab Schema shows the tables and their columns.

More: [playgrounds.md](playgrounds.md#hidden-code).

### A query and the program that reads it

The reader asks a database in SQL, and a Python program reads the rows as a CSV file. Run on the program runs the query
first where it has changed.

```html
<paidia-playground id="books" language="sql">
  <template data-setup>
CREATE TABLE book (title TEXT, author TEXT, year INTEGER);
INSERT INTO book VALUES
  ('Emma', 'Austen', 1815),
  ('Persuasion', 'Austen', 1817),
  ('Middlemarch', 'Eliot', 1871),
  ('Dracula', 'Stoker', 1897);
  </template>
  <pre><code>SELECT title, year
FROM book
WHERE year > 1815;</code></pre>
</paidia-playground>
<paidia-playground id="ages" language="python" notes>
  <pre><code>import csv

with open("books.csv") as file:
    years = [int(row["year"]) for row in csv.DictReader(file)]
print(len(years), "books, from", min(years), "to", max(years))</code></pre>
  <template data-file="books.csv" data-from="books" data-output="run"></template>
</paidia-playground>
```

**For your own:** `data-from` is the `id` of the playground that makes the file, and `data-output` the output that is in it. With
`live="run"` on the second one its result follows each run of the first.

More: [playgrounds.md](playgrounds.md#a-file-that-another-playground-makes).

### The reader's own file

The reader picks a table from their disk, and the program reads it. Until then it reads yours.

```html
<label>Your own table (CSV) <input id="file" type="file" accept=".csv,text/csv"></label>
<paidia-playground id="table" language="python" notes>
  <pre><code>import csv

with open("data.csv") as file:
    rows = list(csv.DictReader(file))

for name in rows[0]:
    values = [row[name] for row in rows]
    print(f"{name}: {len(set(values))} different values, such as {values[0]}")</code></pre>
  <template data-file="data.csv">city,country,people
Lagos,Nigeria,15400000
Kano,Nigeria,4100000
Lima,Peru,10100000
</template>
</paidia-playground>
<script type="module" src="/file.js"></script>
```

```js
// file.js
document.querySelector("#file").addEventListener("change", async (event) => {
  const [file] = event.target.files;
  if (!file) return;
  document.querySelector("#table").files = [{ name: "data.csv", text: await file.text() }];
});
```

**For your own:** the file stays in the reader's browser. Tell them so, for people care where their data goes. It has to be
a text, so save a spreadsheet as CSV.

More: [playgrounds.md](playgrounds.md#a-file-of-the-readers).

### A web page beside its source

The reader changes the HTML on the left and sees the page change on the right as they type. The stylesheet is a file of
yours, which they can open.

```html
<link rel="stylesheet" href="/beside.css">
<div class="beside">
  <paidia-playground id="card" language="html" tabs="none" notes autorun>
    <pre><code>&lt;link rel="stylesheet" href="card.css">
&lt;article class="card">
  &lt;h2>Kiwi&lt;/h2>
  &lt;p>A bird that does not fly.&lt;/p>
  &lt;button>More&lt;/button>
&lt;/article></code></pre>
    <template data-file="card.css">.card {
  max-width: 18rem;
  padding: 1rem;
  border: 1px solid;
  border-radius: 1rem;
}
button {
  padding: 0.5rem 1rem;
}
</template>
  </paidia-playground>
  <paidia-output for="card" output="page"></paidia-output>
</div>
```

```css
/* beside.css */
.beside {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(22rem, 100%), 1fr));
  gap: 1rem;
  align-items: start;
}
.beside > * {
  margin: 0;
}
```

**For your own:** for a lesson on CSS take `language="css"`: the reader then writes the rules, and the HTML is the file beside
them. The page is drawn without its scripts, so JavaScript has a playground of its own (`language="javascript"`), whose output
is the console.

More: [playgrounds.md](playgrounds.md#an-output-that-is-a-web-page).

### A page and its stylesheet

The reader edits the HTML and the CSS, each in an editor of its own, and the drawn page follows both.

```html
<link rel="stylesheet" href="/both.css">
<div class="both">
  <paidia-playground id="page" language="html" tabs="none" notes autorun>
    <pre><code>&lt;link rel="stylesheet" href="card.css">
&lt;article class="card">
  &lt;h2>Kiwi&lt;/h2>
  &lt;p>A bird that does not fly.&lt;/p>
&lt;/article></code></pre>
    <template data-file="card.css" data-from="style"></template>
  </paidia-playground>
  <paidia-playground id="style" language="css" chrome="none">
    <pre><code>.card {
  max-width: 18rem;
  padding: 1rem;
  border: 1px solid;
  border-radius: 1rem;
}</code></pre>
  </paidia-playground>
  <paidia-output for="page" output="page"></paidia-output>
</div>
```

```css
/* both.css */
.both {
  display: grid;
  gap: 1rem;
}
.both > * {
  margin: 0;
}
@media (min-width: 60rem) {
  .both {
    grid-template-columns: 1fr 1fr;
  }
  .both > paidia-output {
    grid-area: 1 / 2 / span 2;
  }
}
```

**For your own:** a third editor is one more playground and one more `<template data-file>`. Give each file the name that your
program reads it by.

More: [playgrounds.md](playgrounds.md#a-file-that-another-playground-makes).

## In an app

### An editor inside an app

The user of your app writes a program, and your app has the text and the result as its own state. With a bundler, and the
package of your framework beside `@paidia/core`.

React (`npm install @paidia/react`):

```jsx
// App.jsx
import { itemsToText } from "@paidia/core/items";
import { Playground } from "@paidia/react";
import { useState } from "react";

export function App() {
  const [code, setCode] = useState("print(6 * 7)");
  const [result, setResult] = useState("");
  return (
    <main>
      <Playground
        language="python"
        value={code}
        onChange={setCode}
        onItems={({ output, items, final }) => {
          if (output === "run" && final) setResult(itemsToText(items));
        }}
      />
      <p>
        {code.length} characters. The last result: <output>{result}</output>
      </p>
      <button type="button" onClick={() => setCode("print('Hello')")}>
        Another program
      </button>
    </main>
  );
}
```

Vue (`npm install @paidia/vue`):

```vue
<!-- App.vue -->
<script setup>
import { itemsToText } from "@paidia/core/items";
import { Playground } from "@paidia/vue";
import { ref } from "vue";

const code = ref("print(6 * 7)");
const result = ref("");
function show({ output, items, final }) {
  if (output === "run" && final) result.value = itemsToText(items);
}
</script>

<template>
  <Playground language="python" v-model="code" @items="show" />
  <p>{{ code.length }} characters. The last result: <output>{{ result }}</output></p>
</template>
```

Svelte (`npm install @paidia/svelte`):

```svelte
<!-- App.svelte -->
<script>
  import { itemsToText } from "@paidia/core/items";
  import { Playground } from "@paidia/svelte";

  let code = $state("print(6 * 7)");
  let result = $state("");
  function show({ output, items, final }) {
    if (output === "run" && final) result = itemsToText(items);
  }
</script>

<Playground language="python" bind:value={code} onitems={show} />
<p>{code.length} characters. The last result: <output>{result}</output></p>
```

**For your own:** `toolbar`, `editor`, `tests` and all other attributes are props with the same names. The languages come
from `/paidia/` here too. With Vite, a plugin puts the directory there ([building.md](building.md#in-a-vite-site)).

More: [frameworks.md](frameworks.md#the-wrappers), also for Preact, Solid and Angular.

### A button of your own

The playground has no bar. The page's own buttons run the program and bring its text back, from wherever they stand.

```html
<paidia-playground id="poem" language="python" toolbar="none">
  <pre><code>print("Roses are red")</code></pre>
</paidia-playground>
<p>
  <paidia-control for="poem" name="run"><button type="button">Run the poem</button></paidia-control>
  <paidia-control for="poem" name="reset"><button type="button">Start over</button></paidia-control>
</p>
```

**For your own:** `name` is a control's: `stop`, `check`, `copy`, `share`, `download` and more. An empty
`<paidia-control>` draws the framework's button. Give a button of yours its `type="button"` and its own words, as here: without
them it runs your page's code, but no code that came by a link.

More: [playgrounds.md](playgrounds.md#buttons-of-your-own), and [styling.md](styling.md#the-toolbar-status-buttons-and-fitting-it-to-a-site)
to keep the bar and change it.

### Programs kept on your server

A user who has logged in finds their program on every computer. The page saves it to your server as they type. With a bundler.

```html
<paidia-playground id="lesson" language="python" storage-key="lesson-3">
  <pre><code>print("Lesson 3")</code></pre>
</paidia-playground>
<script type="module" src="/keep.js"></script>
```

```js
// keep.js, built with the site's bundler
import "@paidia/core/element/define";
import { httpStorage } from "@paidia/core";

document.querySelector("#lesson").storage = httpStorage("/api/");
```

Your server answers four requests:

| Request | Answer |
|---|---|
| `GET /api/programs/lesson-3` | the JSON that was saved, with an `ETag` for its version; 404 if there is none |
| `PUT /api/programs/lesson-3` | saves the JSON of the body and answers `{ "key", "updated", "version" }`, with the new `ETag`; 412, and saves nothing, where `If-Match` names another version than the one you have, or where you have a program and the request says `If-None-Match: *` |
| `DELETE /api/programs/lesson-3` | 204, for a reader who pressed Reset |
| `GET /api/programs?prefix=…` | `{ "entries": [] }`, the programs you have |

**For your own:** the page of this example must not have the script tag of `define.js` too: the bundle brings the elements. Your
server knows the user by its own session.

**Whose program it is.** Answer `GET` with `"provenance": "reader"` in a program that this user wrote; without it the page
takes the program for a stranger's. One that was saved with `"provenance": "foreign"` keeps that word: it came from
somebody else, by a link for example, and must not run before the user presses Run.

More: [model.md](model.md#where-edits-are-kept) has each request in full, and stores of other kinds.

### Two people in one program

Two people open the page, and each sees what the other types and the result of each run. With a bundler, and
`npm install yjs y-websocket`.

```html
<paidia-playground id="pair" language="python">
  <pre><code>print("Hello from both of us")</code></pre>
</paidia-playground>
<script type="module" src="/pair.js"></script>
```

```js
// pair.js, built with the site's bundler
import "@paidia/core/element/define";
import { bindShared } from "@paidia/core/shared";
import { WebsocketProvider } from "y-websocket";
import * as Y from "yjs";

const doc = new Y.Doc();
const provider = new WebsocketProvider("wss://edit.example.org", "pair-1", doc);
const code = doc.getText("code");

const playground = await document.querySelector("#pair").ready;
if (!provider.synced) await new Promise((resolve) => provider.once("sync", resolve));
if (code.length === 0) code.insert(0, playground.code);
bindShared(playground, { code, outputs: doc.getMap("outputs") });
```

**For your own:** you need a server that passes the changes on, such as that of `y-websocket`, and its address in place of
`wss://edit.example.org`. `pair-1` names the document: give each pair one. Two people who open a new
document at the same moment put the program in twice; where that can happen, put it in on your server. What the other person
typed runs only when the reader presses Run.

More: [shared.md](shared.md).

### A look of your own

The playgrounds have your site's colours, corners and font. They follow the page from light to dark, and a button changes it.

```html
<link rel="stylesheet" href="/look.css">
<button type="button" id="dark">Light or dark</button>
<paidia-playground language="python">
  <pre><code>print("Hello")  # in our colours</code></pre>
</paidia-playground>
<script type="module" src="/look.js"></script>
```

```css
/* look.css */
:root {
  color-scheme: light dark;
  --pg-accent: light-dark(#0b6e4f, #6fd6b0);
  --pg-accent-fg: light-dark(#fff, #10201a);
  --pg-code-bg: light-dark(#f4f1ea, #1d211f);
  --pg-border: light-dark(#cfc8b8, #3a423e);
  --pg-radius: 0;
  --pg-font-mono: "IBM Plex Mono", monospace;
}
:root.light {
  color-scheme: light;
}
:root.dark {
  color-scheme: dark;
}
```

```js
// look.js
const root = document.documentElement;
const system = matchMedia("(prefers-color-scheme: dark)");

document.querySelector("#dark").addEventListener("click", () => {
  const dark = root.className === "dark" || (root.className === "" && system.matches);
  root.className = dark ? "light" : "dark";
});
```

**For your own:** a ready look is one line: `<link rel="stylesheet" href="/paidia/element/themes/nord.css">`. There are twelve.

More: [styling.md](styling.md), with every token, the parts and the presets.

## In a special place

### On somebody else's page

A page that you can give no script, such as one of a wiki, a learning platform or a blog on WordPress or Ghost, shows your
playground in a frame. It has to take a piece of HTML.

```html
<iframe
  src="https://play.example.org/paidia/embed/#language=python&amp;code=print(6%20*%207)"
  title="A Python playground"
  width="100%"
  height="400"
></iframe>
```

The playgrounds are on a site of yours, here `play.example.org`, whose directory is built with one more word:

```sh
npx paidia site public/paidia --base /paidia/ --embed-page node_modules/@paidia/lang-python
```

**For your own:** the program stands in the address behind `code=`, written as an address is. In a browser's console,
`encodeURIComponent("print(6 * 7)")` gives it.

More: [framed-embed.md](framed-embed.md), also for a frame that is as high as what it shows.

### From a CDN, with no build

A page that is a single file, with no directory of playgrounds beside it. The CDN has the elements and the language, and the
page checks each file by its hash.

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width">
    <meta name="color-scheme" content="light dark">
    <title>One file</title>
    <script type="importmap">{"imports":{"@paidia/core/":"https://cdn.jsdelivr.net/npm/@paidia/core@VERSION/"}}</script>
    <link rel="stylesheet" crossorigin="anonymous" integrity="sha384-…"
      href="https://cdn.jsdelivr.net/npm/@paidia/core@VERSION/cdn/element/static.css">
    <script type="module" crossorigin="anonymous" integrity="sha384-…"
      src="https://cdn.jsdelivr.net/npm/@paidia/core@VERSION/cdn/embed.js"
      data-sources="https://cdn.jsdelivr.net/npm/@paidia/lang-python@VERSION/cdn/ sha256-…"
      data-upgrade="pre > code[class*='language-']"></script>
  </head>
  <body>
    <pre><code class="language-python">print("Hello")</code></pre>
  </body>
</html>
```

**For your own:** write the versions in place of `VERSION`, and in place of each `…` the hash that the release and the
language's README state.

More: [cdn.md](cdn.md).

### One file for a disk

A page that you hand out: the reader opens it with a double click, with no web server and no network.

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width">
    <meta name="color-scheme" content="light dark">
    <title>To take home</title>
    <link rel="stylesheet" href="paidia/element/static.css">
    <script src="paidia/pack.js"></script>
    <script type="module">
      import "@paidia/core/element/define";
    </script>
  </head>
  <body>
    <paidia-playground language="python"><pre><code>print("Hello from a disk")</code></pre></paidia-playground>
  </body>
</html>
```

```sh
npx paidia pack --page lesson.html to-take-home.html node_modules/@paidia/lang-python
```

`lesson.html` is the page above, and `to-take-home.html` the same page with Paidia and Python in it.

**For your own:** name each language that the page uses at the end of the command. A script of your own stands in the
page, as the one above does, since a browser reads no module from a disk.

More: [offline.md](offline.md), also for several pages with one pack, and for a page that a bundler builds.

### On GitHub Pages

GitHub Pages sends no headers, so the page carries its policy itself, as the first thing in its head. Playgrounds run as
everywhere, and [a few protections are lost](hosts.md#hosts-without-headers-github-pages).

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-src 'self'; img-src 'self' blob:">
    <meta name="viewport" content="width=device-width">
    <meta name="color-scheme" content="light dark">
    <title>On GitHub Pages</title>
    <link rel="stylesheet" href="paidia/element/static.css">
    <script type="module" src="paidia/element/define.js"></script>
  </head>
  <body>
    <paidia-playground language="python">
      <pre><code>print("Hello from GitHub Pages")</code></pre>
    </paidia-playground>
  </body>
</html>
```

For a site that is published from the directory `docs` of a branch, at `https://name.github.io/project/`:

```sh
npx paidia site docs/paidia node_modules/@paidia/lang-python
touch docs/.nojekyll
npx paidia verify docs --base /paidia/ --host none
```

**For your own:** the addresses in the page have no `/` in front, since the site is not at the top of its domain. The last
command says what is missing.

More: [hosts.md](hosts.md#hosts-without-headers-github-pages).

### A heavy language, only on a press

Haskell is a download of some 36 MB. The page shows the program and what it prints. The Run button says how large
the download is, and nothing of Haskell comes before the reader presses it.

```html
<p>The first ten prime numbers are 2, 3, 5, 7, 11, 13, 17, 19, 23 and 29.</p>
<paidia-playground language="haskell" editor="basic">
  <pre><code>isPrime :: Int -> Bool
isPrime n = and [n `mod` d /= 0 | d &lt;- [2 .. n - 1]]

main :: IO ()
main = print (take 10 (filter isPrime [2 ..]))</code></pre>
</paidia-playground>
```

**For your own:** every language waits for the press, unless the page says `preload` or `autorun`. `editor="basic"` leaves
out the language server, so typing downloads nothing either. On a page with very many playgrounds, `load="click"` keeps back
their own scripts too: each is then only its code, and its buttons come with the first click on it.

More: [sites.md](sites.md#ready-before-the-reader-gets-there) for the opposite, and
[Results that are there without a script](#results-that-are-there-without-a-script).

### A language on your server

Lean runs in no browser yet. The program goes to a server of yours, which runs it in a jail. The Run button names that
server, so the reader knows where their code goes.

```html
<paidia-playground language="lean" remote="lean">
  <pre><code>theorem swap (p q : Prop) (h : p ∧ q) : q ∧ p :=
  ⟨h.right, h.left⟩

#check swap</code></pre>
</paidia-playground>
<script type="module" src="/remote.js"></script>
```

```js
// remote.js
import { configure } from "/paidia/element/define.js";

configure({
  remotes: {
    lean: {
      url: "wss://run.example.org/remote/",
      // Here your site gives each reader a ticket, so that nobody else uses the server.
      ticket: "/ticket",
    },
  },
});
```

**For your own:** you need a Linux machine that holds nothing else of value, since it runs what strangers type. Its address
goes into the page's policy: `connect-src 'self' wss://run.example.org`.

More: [remote.md](remote.md), which begins with a trial on your own machine.

### A page in Japanese

The buttons, the messages and what a screen reader says are Japanese, because the page says that it is.

```html
<!doctype html>
<html lang="ja">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width">
    <meta name="color-scheme" content="light dark">
    <title>はじめてのPython</title>
    <link rel="stylesheet" href="/paidia/element/static.css">
    <script type="module" src="/paidia/element/define.js"></script>
  </head>
  <body>
    <h1>はじめてのPython</h1>
    <p>数字を変えて、もう一度実行してみましょう。</p>
    <paidia-playground language="python">
      <pre><code>for n in range(3):
    print("こんにちは")</code></pre>
    </paidia-playground>
  </body>
</html>
```

**For your own:** 28 languages are there, those that are written from right to left too. `lang="de"` on one playground, or on an element
around it, is for that part of the page. What a program or a compiler prints is not translated.

More: [styling.md](styling.md#strings-and-languages), also for words of your own.
