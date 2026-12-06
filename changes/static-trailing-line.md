---
audience: sites
kind: fix
---

The static `<pre><code>` that the wrappers, `StaticCode` and `renderStatic` write now ends with one line feed after the code, so code that ends with a line feed shows its last empty line before the editor mounts, and the element's `value` equals the wrapper's. The editor-less view (`editor="none"`, and the box shown while the editor loads) draws that line too. A page that writes the `<pre>` by hand ends it the same way.
