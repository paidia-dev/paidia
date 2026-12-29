# Accessibility

For a site's author who has to say how a page meets WCAG 2.2, at levels A and AA. A playground meets most of it by itself; this page says what you
have to do, what fails, and which test holds each claim.

- **The claim is yours.** WCAG is claimed for whole pages, and a playground is a part of one.
- **What to claim.** Of the 40 criteria that apply, a playground meets 32, meets 3 in part, and
  5 have no test.
- **What fails.** A page that shows one of these does not meet the criterion. Avoid it, or name it in your statement:
  - a picture in SVG with no `<title>`: it is named after its output, not by what it shows (1.1.1);
  - a recording of speech whose cues have no text, for that is its transcript (1.2.1);
  - a program that asks for a line: the reader cannot extend its time (2.2.1);
  - an output that grows while a screen reader is on: what is said of it depends on the browser (4.1.3).
- **How it is checked.** Tests press the keys and run axe-core in Chromium, Firefox and WebKit, with
  the default look. The contrast of the default look and of the theme presets is also computed from
  their tokens. No test uses a screen reader.

The criteria are those of the [W3C's text](https://www.w3.org/TR/WCAG22/), read on 2026-12-22. What
is marked *measured* was measured by hand on that day: no test holds it.

## What is left to you

A page that does its part, to begin from. The language, the headings, the instruction, the `label`, `wrap` and the input before Run are
yours; the rest is the playground's:

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Squares</title>
    <link rel="stylesheet" href="/paidia/element/static.css">
    <script type="module" src="/paidia/element/define.js"></script>
  </head>
  <body>
    <main>
      <h1>Squares</h1>
      <h2>Square a number of your own</h2>
      <p>Type a whole number into the field "Input", then press Run. The program prints its square.</p>
      <paidia-playground language="python" label="The square of a number" wrap inputs="stdin">
        <pre><code>number = int(input())
print(number * number)</code></pre>
        <template data-stdin>12</template>
      </paidia-playground>
    </main>
  </body>
</html>
```

**On every page with a playground**

- Set the page's `lang`: the playground speaks it in [28 languages](styling.md#strings-and-languages) (3.1.2).
- Leave zooming on in the viewport tag (1.4.4).
- Put a heading before a playground. Where a page has several, give each a `label` (2.4.6).
- Say before the code what the reader is to do (3.3.2): "press Run", not "the button on the left" (1.3.3).
- Set `wrap` unless the line breaks of the code matter (1.4.10).
- A sticky header must not cover what has the focus: use `scroll-padding` (2.4.11).

**In what you show**

- Show pictures whose package gives them a `<title>`, or an `alt` with words, or say beside the playground what they show (1.1.1). Where
  that takes more than a sentence, the package gives them a `text` too. A picture may also hold words of its own (1.4.5).
- Give a recording of speech the words that are said, as the texts of its cues ([protocol.md](protocol.md#sounds)) (1.2.1).
- Offer the input before Run (`inputs="stdin"`): that field has no time limit (2.2.1).
- Show a program that reads keys, not the pointer alone (2.1.1).
- Show no program that flashes (2.3.1), and none that makes an animated image (2.2.2).
- Leave Stop in the toolbars you write yourself, above all with `autorun` (2.2.2).
- Give `<paidia-tabs>` a `label` that says what its tabs choose (1.3.1).
- Give a cell that others build on a `label`: links to it show that text (2.4.4).
- Whether the language's server offers fixes for an error is the package's (3.3.3).

**With your own look, controls or editor**

- Keep your own colours at 4.5:1: the theme builder ([styling.md](styling.md)) shows the ratios. Set `color-scheme` on a dark page (1.4.3).
- Keep `--pg-focus` and `--pg-accent` at 3:1 (1.4.11), and the focus ring in a sheet of your own (`--pg-focus`, 2.4.7).
- Keep the signs that stand beside a colour in a sheet of your own (1.4.1).
- Place the toolbar, the code and the outputs in the order they are read in (1.3.2).
- Make controls of your own as large as the playground's (2.5.8).
- Change words with `messages`: the button's name follows. The slot `run-label` changes only what is shown (2.5.3).
- Move the focus yourself where your sheet hides a control, or where your own button outside a `<paidia-control>` goes: neither gives it to
  anything (2.4.3).
- An editor of your own must let the keyboard out too (2.1.2).

## The criteria

*Met*: the tests named hold it. *Partly*: a part of it fails. *Not tested*: the code is made
that way, and no test would tell if it stopped. T1, T2 and so on are [the tests](#the-tests).

| Criterion | State | How | Tests |
|---|---|---|---|
| 1.1.1 Non-text Content (A) | partly | Pictures, graphs, formulas and canvases have words. An SVG with no `<title>` is named after its output, which does not say what it shows. [More](#111-non-text-content-a) | T16, T18, T22, T29, T43, T44, T61, T73 |
| 1.2.1 Audio-only and Video-only (Prerecorded) (A) | met | Above a sound stands what is heard, in words, and below it what is said in it, which its author must give. [More](#121-audio-only-and-video-only-prerecorded-a) | T115, T117 |
| 1.3.1 Info and Relationships (A) | met | Fields have labels; tabs, groups and lists have their roles. [More](#131-info-and-relationships-a) | T3, T12, T20, T28, T29, T45, T48, T56, T60, T77, T78, T79, T83, T95 |
| 1.3.2 Meaningful Sequence (A) | not tested | The toolbar, the code and the outputs are drawn in the order they are read in. | |
| 1.3.3 Sensory Characteristics (A) | not tested | The playground's texts name a control by its word, never by its place or shape. | |
| 1.3.4 Orientation (AA) | not tested | Nothing depends on how the screen is turned. | |
| 1.4.1 Use of Color (A) | met | What a colour says, a word, a sign or a line says too. [More](#141-use-of-color-a) | T3, T23, T25, T37, T42, T43, T45, T48, T126 |
| 1.4.2 Audio Control (A) | met | No sound begins without a press on its Play, which then says Pause. One plays at a time. | T115, T116, T117 |
| 1.4.3 Contrast (Minimum) (AA) | met | Text reaches 4.5:1 on each ground it stands on, in the default look and each preset. [More](#143-contrast-minimum-aa) | T1, T25, T34, T35, T41, T45, T82, T92 |
| 1.4.4 Resize Text (AA) | met | Text grows with the page's. At 200 % no word is cut. [More](#144-resize-text-aa) | T26, T85, T108 |
| 1.4.5 Images of Text (AA) | met | A playground draws its own words as text. The words in a program's picture can be read on a narrow screen: `Full size` above it shows it as large as it was made. | T26 |
| 1.4.10 Reflow (AA) | met | At 320 px the page does not scroll sideways: what is wide scrolls in its own box. [More](#1410-reflow-aa) | T8, T26, T50, T61, T80, T127 |
| 1.4.11 Non-text Contrast (AA) | met | The status icon, the focus ring, the borders of the editor's fields and the lines that mark a text reach 3:1. [More](#1411-non-text-contrast-aa) | T34, T35, T36, T87, T109 |
| 1.4.12 Text Spacing (AA) | met | With the spacing the criterion asks for, no word is cut, 1000 and 320 px wide (tested in English). | T26 |
| 1.4.13 Content on Hover or Focus (AA) | met | Escape closes the editor's tooltip, which stays while the pointer is on it, and the detail of a term in an output, which is drawn below the item or at the lower edge of its output. The pointer need not move. The tooltip of a button and of an area of a picture is the browser's own (`title`), which the criterion leaves to the browser. It repeats the name. | T33, T49, T97, T119 |
| 2.1.1 Keyboard (A) | met | The controls, the editor, tabs, lists, terms and sliders work by key. A program that reads the pointer alone does not. [More](#211-keyboard-a) | T1, T3, T6, T9, T16, T26, T28, T33, T43, T45, T52, T56, T60, T61, T69, T71, T75, T81, T84, T89, T90, T91, T115, T118, T120, T121, T127 |
| 2.1.2 No Keyboard Trap (A) | met | Escape, then Tab, leaves the editor, and its description says so. [More](#212-no-keyboard-trap-a) | T1, T6, T10, T71, T81, T90 |
| 2.1.4 Character Key Shortcuts (A) | met | No control takes a bare letter as its key: a letter typed in the code is text. A program that draws hears letters only while its canvas has the focus. | T7, T40, T71 |
| 2.2.1 Timing Adjustable (A) | partly | A program that asks for a line waits ten minutes. Then its own time limit counts and a note says so, but the reader cannot extend it. | T39 |
| 2.2.2 Pause, Stop, Hide (A) | met | Stop ends a run. What moves by itself has a Pause button, but for an animated image. [More](#222-pause-stop-hide-a) | T30, T70, T72, T75, T115 |
| 2.3.1 Three Flashes or Below Threshold (A) | not tested | The playground draws nothing that flashes. A program can. | |
| 2.4.3 Focus Order (A) | met | What opens gives the focus back; what goes away gives it to the next control in the same playground. [More](#243-focus-order-a) | T3, T11, T16, T30, T31, T52, T81, T96, T98, T102, T103, T105, T106, T107, T110, T111, T112, T113, T114, T122 |
| 2.4.4 Link Purpose (In Context) (A) | met | A problem's code that is a link names the host it opens. | T23, T24 |
| 2.4.6 Headings and Labels (AA) | met | Buttons and fields are named for what they do, and the code's field after its language ("Python code"). The button of a program's file names the file. A playground's `label` names it whole, beside its editor. | T6, T20, T59, T95 |
| 2.4.7 Focus Visible (AA) | met | A ring shows the focus, on the code's box, on each control and on each part of an output that takes it; a `<paidia-control>` clips none of it. A node of a graph that takes the focus from the keyboard is scrolled into sight. | T4, T26, T43, T88, T108 |
| 2.4.11 Focus Not Obscured (Minimum) (AA) | not tested | A playground fixes nothing over the page. The detail of a term at the lower edge of a long output does not cover the term that the keyboard is on (T97). Filling the window, it keeps the focus inside (T10). | |
| 2.5.2 Pointer Cancellation (A) | met | A press counts when it is released on the button it began on. | T17 |
| 2.5.3 Label in Name (A) | met | The name of a button holds the words it shows. | T5, T38 |
| 2.5.7 Dragging Movements (AA) | met | The sliders for the width of a drawn web page, for the steps of a run and for a sound also take a press on their track, and the arrow keys. | T69, T75, T115, T125 |
| 2.5.8 Target Size (Minimum) (AA) | met | The playground's own buttons and fields are at least 24 by 24 px, and at least 44 px tall under a finger. [More](#258-target-size-minimum-aa) | T25, T26, T27, T43, T75, T86, T93, T94, T100, T101 |
| 3.1.2 Language of Parts (AA) | met | The playground's own words name their language where it is not the page's, and a web page that a program made keeps the language it names. The words of an output name theirs where its language package says it; what a program prints as it runs names none ([below](#known-limits)). | T15, T68, T123 |
| 3.2.1 On Focus (A) | met | Focus on the code loads the editor, which takes the focus over. | T4 |
| 3.2.2 On Input (A) | met | The focus stays in the code at the first edit. An example that the reader chose can be undone. [More](#322-on-input-a) | T2, T56, T57, T84, T99, T124 |
| 3.2.4 Consistent Identification (AA) | met | A control has the same name in every playground of the page's language. | T13 |
| 3.3.1 Error Identification (A) | met | A problem in the code is underlined and said in words, and a new name that the server refuses is said under its field. F8 goes to the next, and Ctrl/⌘+Shift+M lists them with their lines. | T3 |
| 3.3.2 Labels or Instructions (A) | met | The code's field says its keys, and each input field has a label. | T1, T6, T20, T21 |
| 3.3.3 Error Suggestion (AA) | met | The fixes that the language's server offers are listed at the cursor. | T32 |
| 3.3.4 Error Prevention (Legal, Financial, Data) (AA) | met | Reset can be undone: the same button brings the reader's text back. | T16 |
| 4.1.2 Name, Role, Value (A) | met | Controls, fields, tabs, terms and the parts of an output that link to the code have a name, a role and a state. [More](#412-name-role-value-a) | T5, T6, T28, T33, T43, T46, T56, T68, T69, T71, T73, T75, T76, T81, T115, T120, T121, T125, T127 |
| 4.1.3 Status Messages (AA) | partly | The start, end and failure of a run and the results of a press are said, and the focus stays. What is said of a growing output depends on the browser ([below](#known-limits)). [More](#413-status-messages-aa) | T2, T9, T14, T16, T18, T20, T53, T54, T60, T73, T75, T90, T102, T104, T119 |

**Not on the list**, as a playground has none of it or it is the page's own: 1.2.2 to 1.2.5, 1.3.5,
2.4.1, 2.4.2, 2.4.5, 2.5.1, 2.5.4, 3.1.1, 3.2.3, 3.2.6, 3.3.7 and 3.3.8.

## The criteria in detail

### 1.1.1 Non-text Content (A)

- **The status icon** has words.
- **An image of pixels** has its `alt`, shown as text where the image fails.
- **A canvas** that a program draws on has a description, which the program must give.
- **A graph** has its nodes, and where their edges go, in words that a screen reader reads. What stands out does so by the width of its line and bold words, not by a colour. One too large to draw shows them to everybody.
- **A formula** is named by its words.
- **An SVG** has the text of its own `<title>`. One that has none is named after its output, which does not say what it shows: this part
  fails.
- **What a picture shows in full,** SVG or pixels, is there for a screen reader right after the name, line by line, where the package gives
  the item a `text`. It is not announced as the picture comes, and nobody else sees it: it only says in words what is drawn.

### 1.2.1 Audio-only and Video-only (Prerecorded) (A)

- **What is heard** stands above the sound and names it. A package cannot leave it out.
- **What is said** stands below the sound, as the texts of its cues. A copy as text, a printed page and a page without scripts have it too.
- **While it plays,** the words said now have a line under them, and their place in the code is marked. Nothing scrolls by itself.

### 1.3.1 Info and Relationships (A)

- The head that a long table is sorted by says in which order.
- A word that only a screen reader reads comes before what a program writes to its error stream. It is not copied with the text.
- Without a script the notes on lines are a numbered list below the code.
- A playground with a `label` is a group of that name, unless the page gave it a role of its own.

### 1.4.1 Use of Color (A)

- **A problem** says "Error" or "Warning", in the editor's tooltip and list and in an output.
- **The error stream** has a line at its start.
- **Inserted, deleted and marked lines** have a bar, in a comparison too. The first two have `+` and `-` too.
- **A marked word** has a line below it, and a hidden word before it.
- **What is linked to a pointed part** has a line too. So has the code that a phrase of the text points at.
- **What changed in a program's state** is bold and has a bar, and what it was is struck out. Drawn as memory cells, a flag that is on has
  an edge, and one that is off has none.
- **The tracks of a sound** have their names beside their waves. What has been heard of them is filled, and what is ahead is an outline.
  A site can lay them on top of each other. Then a mark before each name has the track's colour, and the colours differ in lightness too.

### 1.4.3 Contrast (Minimum) (AA)

- The code and the playground's words reach 4.5:1 on the code's ground and on each tint: the current line, marked, inserted, deleted,
  linked and checked code, bands, selected text and the chosen line of a list.
- So do an author's note on a line and its number, and a program's coloured text on the ground of an output.
- The hidden code that the reader opens has no opacity.
- A program that sets a text's ground and colour chooses their contrast.

### 1.4.4 Resize Text (AA)

- A graph's labels grow with their picture. The words in a program's picture do not: one wider than its place has a button for its full size.
- At 200 % in a window 1000 px wide, no word is cut (tested in English), and Run stays as high as the other buttons at each state of a run.

### 1.4.10 Reflow (AA)

- Long lines scroll in the code's box, or wrap with `wrap`. A wide table, graph or formula scrolls in its own box.
- A wide picture is drawn as wide as its place, and scrolls in its own box once the reader presses `Full size`.
- The number of a note on a line stays in sight.
- Until the first run, the size of the download is on Run at every width, below the label in a narrow playground.

### 1.4.11 Non-text Contrast (AA)

- This holds in the default look and each preset.
- The line around an area of a picture stands on a ground of the page's, as the picture has colours of its own.
- The line at the place in a sound's wave has the colour of the text, and the wave as far as it has been heard that of the accent.
- A track of a sound has its outline and its fill in one of five colours. They reach 3:1 in the default look and in each preset but one,
  the light Tokyo Night, where one is at 2.8:1. In rows, the default, a track's name stands beside its wave.
- The edges of the boxes that a program's state is drawn as reach 3:1 too.
- In forced colours each control has a border, and the words of each kind of item, a graph's too, stand out from their ground.

### 2.1.1 Keyboard (A)

- **Controls** and the menu of examples, the editor, tabs (those of a group of playgrounds too), where there are several, lists and terms
  work by key.
- **A part of an output that links to the code** marks it on focus, and Enter or Space scrolls to it.
- **What is wider than its output** (a table, a graph, a formula, a picture at its full size) is a tab stop while it is, and the arrow keys
  scroll it. So is an output longer than its pane.
- **The areas of a picture** that show a part of the code are one tab stop. The arrow keys move between them, and Home and End go to the
  first and the last. Each marks its places in the code, and Enter or Space goes to the first.
- **Buttons:** the heads and the pages of a long table, and the number of a note on a line, which Tab reaches from the code.
- **Sliders:** the width of a drawn web page, the steps of a run and the place in a sound. The last two have the keys a slider has (arrows,
  Home, End, Page Up and Down), and nothing takes one from the page. A press on the words of a sound, or on their place in the code, only
  goes where the slider goes too, so the words are no tab stops.
- **A canvas** whose program reads keys is a tab stop while it runs. A program that reads the pointer alone cannot be used by key.
- **A completion with places to fill:** Tab goes through them, and Shift+Tab back.
- **A phrase that points at code** marks it on focus, and Enter or Space goes there and keeps the mark.
- **A symbol typed by name:** Tab and Enter take the one chosen in the list, whose arrows are those of every completion.

### 2.1.2 No Keyboard Trap (A)

- **The editor:** Tab indents. Escape, then Tab, leaves it. With Vim's keys the description says "Escape twice", as insert mode takes the
  first.
- **A tooltip** that is open under the pointer takes an Escape too, and closes. So does the text of a note on a line.
- **A program's canvas:** Tab leaves it, and so does Escape, to the Pause button above; the line there says so.
- **A completion with places to fill:** while Tab goes through them, Escape ends them and the next Tab leaves, as ever.
- **A symbol typed by name:** Escape leaves the name as it is and closes the list. After that Escape, then Tab, leaves the editor.

### 2.2.2 Pause, Stop, Hide (A)

- The output grows and the status icon turns only during a download or a run, and Stop ends a run.
- A playground that starts by itself keeps Stop, whatever a fence's `toolbar` says.
- The steps of a run never move by themselves.
- A sound marks its words and the code while it plays, and Pause stops it.
- The editor's cursor blinks while the editor has the focus.
- A web page that a program made has a Pause button above it while something in it moves by itself for more than five seconds.
- A program's canvas has it from the start, stands still while it is out of view, and starts paused for a reader who asks for reduced
  motion.
- An animated image has none.

### 2.4.3 Focus Order (A)

- **What opens gives the focus back:** the list of problems, the search, a library's file, the full window and a note on a line.
- **A server's question** takes the focus when a press raised it and the reader has done nothing else since, nor has the focus elsewhere.
- **A button that cannot be pressed for a while** keeps the focus, and a press does nothing: Run during a run, a step while the engine
  starts. Reset keeps it too.
- **What goes while it has the focus** gives it on in the same playground, and the page does not scroll: Stop to Run, Edit and Activate to
  the editor, a button of the session to the next one, the line for the program's input and the question before a remote to what had it
  before.
- **A control that got the focus so** is not pressed by Enter or Space in the first half second, nor while the reader still writes a line:
  they may be typing for a program that has ended. The same holds for the Send of a server's question. After that Enter on Run runs again,
  and so does Space, a second after the last character. This holds for the toolbar and for a `<paidia-control>` anywhere.
- **Another person's program** may have come meanwhile, on which the reader has not pressed Run. Only then the two keys do nothing on Run
  or Send until the reader tabs away and back, and nothing says so.
- **The button of an item in an output** that a press replaces, such as a choice in a story, leaves the focus to the same action where there is
  one, of its item or the nearest, else to the nearest action that the output offers.
- **Two versions of the code:** of the two buttons that ask which to keep, "Keep this one" gives the focus to the code.
- **A share link** brings its playground into the window and leaves the focus where it was.
- **The Run that a build drew** gives its focus to the playground's own.

### 2.5.8 Target Size (Minimum) (AA)

- **24 by 24 px, and 44 px tall under a finger:** the buttons and fields of the toolbar, of an exercise, of an output and of its input, the
  tabs, the menus and a `<paidia-control>`.
- **24 px high, 44 px under a finger:** a line of the completion list, of the list of places and of problems, the row of a file beside the
  code, and the slider of a trace, of a sound and of a page's width.
- **24 px high, under a finger too:** the editor's own. These are the line that unfolds the hidden code before the reader's (44 px on `plain` and
  `none`), and the fields, buttons and choices of the search panel (Ctrl/⌘+F).
- **Smaller, as the criterion allows:** the head of a column that sorts may be 23 px high, and passes by the distance to the next target. A
  range of code, a term or the number of a note on a line may be narrower than 24 px, as it stands in a line of text.
- The parts of an output that link to the code are in lines 24 px apart.
- **The areas of a picture** are as large as what they lie on, since they have to lie there. At its full size they are larger, and the same place can
  be reached in the code.

### 3.2.2 On Input (A)

- The first edit may start the language's tools; the focus stays in the code.
- Moving through the menu of examples changes nothing. Choosing one replaces the code, and brings its input, its files and its Check button where it has them.
  The focus stays on the menu's button, and Undo brings back what was there.
- With `storage` the example opens as a program of its own instead, and the reader's is there again at the next visit.
- A tab that shows another playground keeps the focus and its place in the window.

### 4.1.2 Name, Role, Value (A)

- **A phrase that points at code** is a button that says whether its mark is kept, and to which line a press goes.
- **The number of a note on a line** is a button, "Note 1", and the text it opens a dialog of the same name.
- **An area of a picture** is a button with the name that the package gives it, in a group with the picture's name. Who sees the picture
  reads that name at the pointer.
- **The frame of a web page** is named by the page's title, else by the title of its output, as that of a package's renderer is.
- **The steps of a run** are a native slider with a name and, once the reader settles, the words of its step as its value.
- **A program's state** is a list for each group, also where it is drawn as memory cells: a cell is its name, its value, its note and what
  it was. The numbers of the boxes in a row, and the places of a stack that are still free, are hidden from a screen reader. A pointer's
  name is read after the cell that it points at.
- **A sound** is a group named by what is heard, with a button and a slider in it. The slider's value says the time and the length once the
  reader settles, never at each second. Its wave is a group of the same name, with the same button and slider. The drawing is hidden from
  a screen reader, as the slider says what it shows.
- **A program's canvas** is an image named by its description, and an application while it takes keys.

### 4.1.3 Status Messages (AA)

- **Said:** the start, end and failure of a run, how many tests passed, "Copied", a hint, a reset, a solution or an example that replaced
  the code, that the earlier code is back, and the rows that a long table shows.
- **Said at once, when each begins:** that edits are not kept, that a link could not be opened and that there are two versions of the code.
- **The steps of a run:** the step that Back or Next reaches is said. The slider's own value text changes when a key or the end of a drag
  settles, never at each value a drag passes.
- **A completion with places to fill:** the place that Tab reaches is said: which of how many, and its text.
- **A symbol typed by name** is said when it takes the place of its name.
- **A program's canvas:** a new description is said, at most every five seconds.
- **Not said:** a run that follows the typing, and a result that the build computed. The words of a long run stand in its pane and are not
  announced.

## Known limits

- **A growing output** is a live region, and what a browser tells a screen reader of a new line
  differs (measured on Linux's accessibility bus). Chromium tells the whole text again at each
  line, Firefox the new line alone, WebKit nothing. The end of the run is said apart in all three.
- **An outdated output**, one of a run before the reader's last edit, say, has a line above it that says it
  may be out of date (T47). A screen reader reads the line there and is not told when it comes. The same
  line says that an output is an earlier run's, and what a run does that takes over 3 seconds (T16).
- **A package's pictures and renderers, and a web page that a program makes,** are as accessible as their author made them. Look at the
  outputs of the languages you use.
- **What a compiler or a program prints** does not say its language unless the language package does (`lang` of an item): the playground
  cannot know it. On a page in another language a screen reader may read it with the wrong voice.
- **The copy of an output that the build writes** (`paidia pages`, `renderStatic`) is what a page shows
  until its scripts have run. It says the same words (T48), in English unless the site gives others
  (`words`, [fences.md](fences.md#static-html-without-a-plugin)). A table wider than the playground
  scrolls in it (T51), and so does an output longer than its pane, by the keyboard in Chromium and Firefox and not in WebKit. The rows above are of a
  playground that has loaded.
- **Content that is not yours**, such as a package or a reader's program: WCAG has a
  [statement of partial conformance](https://www.w3.org/WAI/WCAG22/Understanding/conformance) for it.

Beyond AA, the preset `contrast` has its texts at 7:1, but for Run's label at 4.5:1 (T35), and the
status icon turns four times slower for a reader who asks for reduced motion (T19).

## The tests

A change to one of these changes the rows that name it. "Three" is Chromium, Firefox and WebKit;
"unit" needs no browser.

| | File | Test | Runs in |
|---|---|---|---|
| T1 | `tests/access.spec.ts` | Escape, then Tab, leaves the editor, and the editor says so | three |
| T2 | `tests/access.spec.ts` | the first edit starts the server: hints, Ctrl/⌘+I, the status line, kept edits | three |
| T3 | `tests/access.spec.ts` | F8 goes through the problems, Ctrl/⌘+I reads one, Ctrl/⌘+Shift+M lists them, Ctrl/⌘+F searches | three |
| T4 | `tests/editor-rung.spec.ts` | code wider than the box is the keyboard's before the editor is there, and the editor takes the focus | three |
| T5 | `tests/editor-rung.spec.ts` | editor=none keeps the page's code and downloads no editor, and the rung is live | three |
| T6 | `tests/editor-rung.spec.ts` | editor=plain: the browser's own field, named, run by its key, Tab and Escape, read-only, a label, the same box | three |
| T7 | `tests/editor-rung.spec.ts` | a control's key presses it in the editor with the key press, and a key that types still types, on plain and basic (D138) | three |
| T8 | `tests/element.spec.ts` | every attribute is live: a change does what its row's `live` says (D139) | three |
| T9 | `tests/exercise.spec.ts` | hints open below the code, one a press, each said once, with focus kept on the button | three |
| T10 | `tests/expand.spec.ts` | fills the window and goes back: the run, the frames, the focus and the page stay | three |
| T11 | `tests/expand.spec.ts` | a control elsewhere on the page expands it, and gets the focus back | three |
| T12 | `tests/files.spec.ts` | …: the files are a row above the code, and the code does not move when it comes | three |
| T13 | `tests/i18n.spec.ts` | the element's own lang wins, a switch of &lt;html lang&gt; re-renders, and messages override one element | Chromium |
| T14 | `tests/i18n.spec.ts` | a screen reader hears the status in the page's language | Chromium |
| T15 | `tests/i18n.spec.ts` | the texts' own language: lang and dir only where it differs from the page's | Chromium |
| T16 | `tests/indicator.spec.ts` | the code's box stays through download, run, output and Reset; the indicator tells | three |
| T17 | `tests/indicator.spec.ts` | a press of Run counts, whatever changes before the release | three |
| T18 | `tests/indicator.spec.ts` | a failure is words below the code and a cross on the indicator, and nothing moves | Chromium |
| T19 | `tests/indicator.spec.ts` | reduced motion slows the turn instead of stopping it | Chromium |
| T20 | `tests/input.spec.ts` | stdin, argv and options reach the run; copy and download act on a press, and a foreign package has no download | three |
| T21 | `tests/input.spec.ts` | a program that asks gets the reader's lines and the end of input; Stop ends the wait; the line takes the focus only for the reader's own run, is never kept, and a page may answer for it | three |
| T22 | `tests/items-html.spec.ts` | an image of pixels has its box before it decodes, its name, and its text when it is broken or too large | three |
| T23 | `tests/links.spec.ts` | a run's problems are the editor's, and a code is a link under the one rule for links (D169) | three |
| T24 | `tests/links.spec.ts` | a code is a link only where its words leave the host in sight, and it opens the host it shows (D115, D169) | Chromium |
| T25 | `tests/marks.spec.ts` | marks, a diff fence, bands and compare | three |
| T26 | `tests/narrow.spec.ts` | fits a 320 px screen before and after a run, with every output open and a wide picture at its full size | three |
| T27 | `tests/narrow.spec.ts` | controls are 44 px tall and code is 16 px | Chromium, WebKit |
| T28 | `tests/panes.spec.ts` | tabs follow the tabs pattern: one tab stop, arrow keys, panel named by its tab | three |
| T29 | `tests/panes.spec.ts` | parts of one run stand where the page puts them: named, waiting and empty each for itself | three |
| T30 | `tests/panes.spec.ts` | Stop is heard while a run prints without end, and what it printed is then drawn whole | three |
| T31 | `tests/remote.spec.ts` | nothing is sent before the reader agrees; the notice names the host and Cancel sends nothing | three |
| T32 | `tests/session.spec.ts` | the server's format, highlights, folding, references, rename and code actions, by key and by control (D94) | Chromium |
| T33 | `tests/steps.spec.ts` | the step controls and keys move the checked code on basic; the bar moves nothing; goals, tags and follow | three |
| T34 | `packages/core/tokens.test.ts` | default text colours reach 4.5:1 on a … page | unit |
| T35 | `packages/themes/theme.test.ts` | every token has a value, and text reaches its contrast, in … | unit |
| T36 | `packages/themes/theme.test.ts` | the status indicator's tokens follow the preset, and its marks reach 3:1, in … | unit |
| T37 | `packages/static/index.test.ts` | shows its lines with their signs, the inserted and deleted ones marked | unit |
| T38 | `packages/core/locales-gen.test.ts` | a catalogue in the directory is sound, complete and named, and its file name is its language | unit |
| T39 | `packages/core/features/input-live.test.ts` | says when the run's hold is spent: its time limit runs while it waits | unit |
| T40 | `packages/core/controls/control.test.ts` | refuses %s with a TypeError that names it | unit |
| T41 | `tests/prelude.spec.ts` | a setup and a prelude run before the code, folded and read-only, out of the code | Chromium |
| T42 | `packages/core/editor/markers.test.ts` | draws lines and words, and moves them with an edit | unit |
| T43 | `tests/links.spec.ts` | diagnostics and a table's rows link to their ranges, and the editor marks tree and graph nodes | Chromium |
| T44 | `packages/data/svg-title.test.ts` | reads the title that is the root's child, as text | unit |
| T45 | `tests/panes.spec.ts` | a long text is found, printed and copied whole | three |
| T46 | `tests/element.spec.ts` | draws HTML in a renderer frame, where scripts stay put; a package's own kind needs the site's say (D109) | three |
| T47 | `tests/panes.spec.ts` | a group is one pane with one Run, a named section for each output | three |
| T48 | `packages/data/items-html.test.ts` | a verdict, a problem and the error stream are told in the words of the page's language | unit |
| T49 | `tests/session.spec.ts` | the editor shows diagnostics, hover, completion, signature help, tokens and hints | Chromium |
| T50 | `tests/narrow.spec.ts` | the code stays in its place at every width in …, with Stop, after a Reset and with an exercise (D106, D172) | three |
| T51 | `tests/static.spec.ts` | scrolls a wide table and breaks a long word, and cuts neither (D188) | three |
| T52 | `tests/session.spec.ts` | a completion brings its import, and a definition is gone to in the code and in a library (D187) | three |
| T53 | `tests/exercise.spec.ts` | Check runs the page's tests and nothing else, says how many passed, and an edit takes it back (D193) | three |
| T54 | `tests/exercise.spec.ts` | an output that live names runs again at the reader's pause after their press, never a link's program (D193) | three |
| T56 | `tests/tabs.spec.ts` | one playground shows and loads; the tabs are named, the keyboard's, and each keeps its code and its run | three |
| T57 | `tests/tabs.spec.ts` | the row pressed stays where it is in the window, with a group above it that changes too, and at the page's end | three |
| T59 | `tests/input.spec.ts` | a program's file is a name, a size and a button; the reader's press alone saves it, as bytes, and a stranger's is called one (D194) | three |
| T60 | `tests/items-html.spec.ts` | a long table is in pages and sorts by its heads, by pointer and by key; a short one has neither (D194) | three |
| T61 | `tests/items-html.spec.ts` | a formula is laid out by the browser and named by its words, which stand in for one that holds more (D194) | three |
| T68 | `tests/drawn-page.spec.ts` | a whole document stays one, and what could act in it is taken out | three |
| T69 | `tests/drawn-page.spec.ts` | a page with a viewport tag has a slider for its width, by key and by pointer | three |
| T70 | `tests/drawn-page.spec.ts` | what moves by itself for more than five seconds has a Pause button, which no style covers | three |
| T71 | `tests/canvas.spec.ts` | a game hears the keys and the pointer while it has the focus, and Escape and Tab leave it | three |
| T72 | `tests/canvas.spec.ts` | it stands still while it is paused, out of view or behind another tab, and with less motion from the start | three |
| T73 | `tests/canvas.spec.ts` | a clock runs past its limit until Stop, which leaves its last picture | three |
| T75 | `tests/trace.spec.ts` | …: a slider goes through the steps and marks the code | three |
| T76 | `tests/trace.spec.ts` | a page's own trace: tables, the title as text, steps not sent, and a height that only grows | three |
| T77 | `tests/fixed.spec.ts` | …: the fixed parts are lines of the document, numbered through, and the value is the reader's alone | three |
| T78 | `tests/fixed.spec.ts` | an error, a hover and the problems are there, and the number is the line the reader sees | Chromium |
| T79 | `tests/fixed.spec.ts` | …: two named blocks, one before and one after the code, in reading order | three |
| T80 | `tests/line-notes.spec.ts` | each rung has the numbers where the page had them, and nothing moves when the elements start (D106) | three |
| T81 | `tests/line-notes.spec.ts` | a note opens with the keyboard at its line, one at a time, and Escape gives the focus back | three |
| T82 | `tests/line-notes.spec.ts` | axe finds nothing with a note open, … | Chromium |
| T83 | `tests/line-notes.spec.ts` | the numbers stand at the lines and the texts are a list below the code | three |
| T84 | `tests/controls.spec.ts` | in the examples' menu moving changes nothing, choosing puts the example in the code | three |
| T85 | `tests/controls.spec.ts` | with the text at 200 % Run is as high as Reset before, during and after a run, on any width | three |
| T86 | `tests/controls.spec.ts` | with --pg-control-height at …px every control is …px high, and its place before it | Chromium, WebKit |
| T87 | `tests/controls.spec.ts` | every control has a border | Chromium |
| T88 | `tests/controls.spec.ts` | a <paidia-control> is as high as its place before it and as its button in a toolbar, with a mouse too | three |
| T89 | `tests/panes.spec.ts` | the name of the only output is a caption as tall as a tab, no tab and no stop | three |
| T90 | `tests/snippets.spec.ts` | Tab goes through a call that a completion wrote, and Escape, then Tab, leaves the editor (D207) | three |
| T91 | `tests/snippets.spec.ts` | a name that comes twice is typed once, and a choice opens its list, after a prelude (D207) | three |
| T92 | `tests/themes.spec.ts` | the chosen line of a list reads in every preset, light and dark (WCAG 1.4.3) | Chromium |
| T93 | `tests/narrow.spec.ts` | line numbers scroll away with long code, the cursor's line is tinted with the focus alone, and the search has targets of 24 px (D227) | three |
| T94 | `tests/prelude.spec.ts` | …: a line above the code, 24 px high, says that hidden code runs first and shows it, in a place free from the start (D227, D242) | three |
| T95 | `tests/access.spec.ts` | a playground with a label is a group of its name, unless the page gave it a role | Chromium |
| T96 | `tests/load.spec.ts` | a share link brings its playground into the window, once, and leaves the focus | three |
| T97 | `tests/steps.spec.ts` | a term's detail is in sight in goals longer than their pane, and not over the term the keyboard is on (D224) | three |
| T98 | `tests/load.spec.ts` | the Run of a still picture keeps its press, and runs what the reader saw and nothing else (D230) | three |
| T99 | `tests/controls.spec.ts` | a package's example comes with its input, into the field and the store, and Undo gives back both (D236) | Chromium |
| T124 | `tests/controls.spec.ts` | an example with files, hidden code, tests and arguments opens whole, and Undo, Reset and the next visit know it (D263) | Chromium |
| T108 | `tests/links.spec.ts` | a graph is one picture on every page: read from the right, with larger text, by keyboard, or a list when it is too large (D241) | three |
| T109 | `tests/forced-colors.spec.ts` | in forced colours the words of every kind of item stand out from their ground, with a preset | Chromium |
| T100 | `tests/narrow.spec.ts` | a line of the completion list and the row of a file are 24 px high, and the list is no higher than the window has room for (D227) | three |
| T101 | `tests/narrow.spec.ts` | a line of the completion list and the row of a file are 44 px high under a finger | Chromium, WebKit |
| T102 | `tests/kept.spec.ts` | two tabs that both changed the code: the page asks which to keep, and shows the other | three |
| T103 | `tests/focus.spec.ts` | the focus after a press: … (D185) | three |
| T104 | `tests/exercise.spec.ts` | a press is said once, when it is made: a hint, an example, and that the code was replaced or is back | Chromium |
| T105 | `tests/focus.spec.ts` | the focus of Stop goes to Run as the run ends, or to Reset where there is neither Run nor an editor (D185) | three |
| T106 | `tests/focus.spec.ts` | the focus of the question before a remote goes back to the Run pressed, however it is answered (D185) | three |
| T107 | `tests/focus.spec.ts` | what the reader still types for a program that has ended presses nothing, and admits no foreign text; a key after that runs again (D185) | three |
| T110 | `tests/focus.spec.ts` | the question before a remote takes one key from who pressed Run and waited, and none from who goes on typing (D158) | three |
| T111 | `tests/focus.spec.ts` | the question before a remote leaves the focus where it went without a key or a pointer, and takes it from a site's own button (D158) | three |
| T112 | `tests/focus.spec.ts` | a foreign text on which the reader pressed Run runs again by the next key, however that ended (D185) | three |
| T113 | `tests/focus.spec.ts` | Space presses Run again a while after the last character, and not between two words (D185) | three |
| T114 | `tests/focus.spec.ts` | a key on Send agrees for the text that the question was raised for, and for no foreign one that came since (D158) | three |
| T127 | `tests/trace.spec.ts` | a part with the view `cells` draws the same steps as memory cells, and shows the step that the list shows | three |
| T115 | `tests/sound.spec.ts` | a press plays it, and what is heard is marked in its words and in the code | three |
| T125 | `tests/sound.spec.ts` | its wave is a part of the output, and a second view of the one player | three |
| T126 | `tests/sound.spec.ts` | its tracks have a wave each, in rows or as layers, under one line and one slider | three |
| T116 | `tests/sound.spec.ts` | Stop ends the sound of a run that goes on | Chromium |
| T117 | `tests/sound.spec.ts` | a page's own sounds: one plays at a time, a new item and the element's leaving end it, and what cannot be played is told | three |
| T118 | `tests/abbreviations.spec.ts` | a name becomes its symbol as it is typed, from the list and by Tab, and one undo gives it back (D260) | three |
| T119 | `tests/abbreviations.spec.ts` | a symbol says how it is typed, under the pointer and to a screen reader (D260) | Chromium |
| T120 | `tests/mentions.spec.ts` | a phrase marks its lines while it is pointed at, and a press goes there and keeps them (D261) | three |
| T121 | `tests/areas.spec.ts` | an area lies over its part of the picture and nowhere else, and works by pointer, key and cursor (D268) | three |
| T122 | `tests/focus.spec.ts` | the focus of an item's button goes to what stands in its place after the press, and a key held down is one press (D185) | three |
| T123 | `tests/items-html.spec.ts` | an item's words name their language, and the page's words beside them do not, in the pane as in the copy (D266) | Chromium |
