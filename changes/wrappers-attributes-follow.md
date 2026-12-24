---
audience: sites
kind: fix
---

A flag of a component (`wrap`, `share`, `controls`) that is set once the page has loaded reaches the element in React too, and in Solid every attribute follows its prop: before, it had the value of the first rendering for good.
