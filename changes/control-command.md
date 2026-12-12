---
audience: sites
kind: feature
---

A site's control may say `command: true`
(`defineControl({ name: "acme.submit", command: true, … })`): a button of the page with
`command="--acme.submit"` then presses it, as `command="--run"` presses Run. Without it no markup
presses a site's control. A site that shows markup from strangers gives it only to a control anyone
may press (`docs/sandbox.md`).
