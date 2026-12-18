---
audience: sites
kind: fix
---

A document from a link runs only when the reader presses the control that names the act: the first button or `<paidia-control>` the press is on, with its own `data-pg-act`. An element with `data-pg-act` around a playground no longer counts. Neither does a click the browser gives your Run button for a press of something else: a click on the button's `<label>`, the label's access key, Enter in a field of a form the button submits; nor Enter or Space on a button that has the focus from such a click or from a link to its `id`. Such a click still runs the page's own code. Give a Run button of your own `type="button"`, its own text and no `<label>`: with a label, a reader who presses it with a screen reader or a voice tool is refused a document from a link. A page that holds markup from strangers strips `for`, `form` and `accesskey` from it too (`docs/sandbox.md`).
