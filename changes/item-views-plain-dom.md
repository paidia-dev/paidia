---
audience: sites
kind: breaking
---

Every view the elements draw is plain DOM: `<paidia-output>`, `<paidia-items>`, the consent
question and each kind of item (code, table, tree, diagnostics, verdicts, graph, SVG, renderer
frame), each in a chunk loaded with the first item of its kind. A page whose outputs print text
loads none of them, and no framework code is in the elements' files. `@paidia/solid` no longer
exports `PlaygroundOutput`, `PlaygroundItems`, the item components or `linkerFor`; an item sits
in a `div.pg-item-body` inside its frame, so a rule on `.pg-item-frame > .pg-item` becomes
`.pg-item-frame .pg-item`.
