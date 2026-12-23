---
audience: sites
kind: fix
---

A drawn output with an element that is named like a member of the document (`<img name="body">`,
`<form name="title">`) is drawn and followed as any other, and its height is told. A page without a
`<title>` keeps its styles when its text changes. A link to `#über` written `#%C3%BCber` finds its place.
An SVG animation of `dur="500ms"` is not one that moves for more than five seconds.

A press of the middle button, or of a key, on a link of a drawn output opens no page. A jump to a part of
the page does not take the reader past the output's frame, and a page whose height changes with every frame
stops changing it after five seconds. The name of an output's frame has no mark that turns the direction.
