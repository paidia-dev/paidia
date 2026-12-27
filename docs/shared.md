# A text that several people edit

For somebody whose readers work on one program together: a lesson, a pair at one exercise, a notebook with a
shared document. Each reader sees what the others type, and the result of anybody's run. `bindShared()` of
`@paidia/core/shared` binds a playground to a document of [Yjs](https://docs.yjs.dev/).

You need, beside `@paidia/core`:

- `yjs`, and a provider that carries the document between the readers, such as `y-websocket`. Both are your
  site's: Paidia has no server for them and depends on neither.
- Your server's address in the page's policy: `connect-src 'self' wss://edit.example.org`.

## A complete example

```html
<paidia-playground id="lesson" language="python">
  print("Hello")
</paidia-playground>
<script type="module" src="/lesson.js"></script>
```

```js
// lesson.js, built with the site's bundler
import "@paidia/core/element/define";
import { bindShared } from "@paidia/core/shared";
import { WebsocketProvider } from "y-websocket";
import * as Y from "yjs";

const doc = new Y.Doc();
const provider = new WebsocketProvider("wss://edit.example.org", "lesson-1", doc);
const code = doc.getText("code");
const outputs = doc.getMap("outputs");

const playground = await document.querySelector("#lesson").ready;
// What the others wrote so far.
if (!provider.synced) await new Promise((resolve) => provider.once("sync", resolve));
// A new document: it starts with the page's program.
if (code.length === 0) code.insert(0, playground.code);

const unbind = bindShared(playground, { code, outputs });
```

`playground` is the model: `createPlayground()` gives one too ([model.md](model.md)). `unbind()` ends the
binding; call it before you dispose the playground. Give each playground a `Y.Text` and a `Y.Map` of its own.

## The code

- **The shared text is the code** from the call on, also when it is empty. `bindShared()` writes nothing by
  itself, so the program that a new document starts with is yours to put in. Two readers who open a new
  document at the same moment put it in twice. Where that can happen, make the document on your server.
- **Every change is shared:** the reader's edits, Reset, and what your script sets with `code = …`.
- **Undo** takes back the reader's own edits only.
- **Line breaks** are `\n` in the shared text. Another kind in it becomes `\n` with the next edit.
- **No other source of the code beside it.** From the call on, no share link and no stored program takes the
  text's place. With a framework's component, leave `value` out, since an older value would replace the text
  for everybody.
- **The cursors of the others** are not shown.

## The outputs

The result of each run goes into the map `outputs` under the output's id, once the run has ended, and every
reader sees it. The last one stays. It is an `OutputSnapshot`, as JSON.

- A run that was stopped, or whose engine failed, leaves the result before it.
- A result of code that has changed since is marked as outdated, as one's own is.
- A result that your page deletes from the map (`outputs.delete("run")`) goes from every reader's page.
- Its buttons do nothing on another reader's page: the engine that made it is not there.
- Pictures are part of it. Leave `outputs` out where a program gives large ones, or a document keeps many
  playgrounds.

`outputs` is optional. To share the outputs alone, leave `code` out.

## What runs, and when

What somebody else wrote counts as foreign, as a program from a link does
([sandbox.md](sandbox.md#programs-from-elsewhere)):

- It runs when the reader presses Run, in an engine of its own. Your script's `run()` is refused with
  `foreign-code` until they have, and again once another person changes the text.
- The code stays foreign when the reader edits it. Their typing after their press runs without another.
- A result that came through the document is foreign too, whatever it says of itself: no view of yours and no
  package's renderer draws it.
- A shared text that is the page's own program when you bind it stays the page's.

## Without Yjs

`bindShared()` takes any objects of the shape that `SharedText` and `SharedMap` describe. For another kind of
shared document, listen to the events and call the model ([model.md](model.md#a-page-with-its-own-interface)).
