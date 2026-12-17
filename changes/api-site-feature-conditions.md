---
audience: sites
kind: breaking
---

A site's feature declares a built-in feature's conditions: `when: { option, manifest, placement }`,
asked with frozen data (the playground's declarations and options, then the package's manifest and
where its engine runs), in place of one `when(declarations)` function. A playground made in script
names site features in `createPlayground({ features: ["acme.grader"] })`; an unregistered name is a
`TypeError`.
