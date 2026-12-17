---
audience: sites
kind: breaking
---

The npm package `@paidia/core` takes newer CodeMirror as peers: `@codemirror/commands` `^6.11.2`,
`@codemirror/search` `^6.7.3`, `@codemirror/view` `^6.44.3`; update yours to match. It depends on
`marked` 18 (was 15) and on `w3c-keyname`, which CodeMirror already uses. The frameworks' peer
ranges and the Node.js it needs (22.12) are as they were.
