---
audience: sites
kind: breaking
---

The React, Preact, Vue, Svelte and Angular wrappers bind the code as `value` (`defaultValue`, `onChange(value, detail)`, in Preact and Solid `onInput`; `v-model`, `bind:value`, `[(value)]`), and `@paidia/solid` is now a wrapper of the elements like the others. Setup and examples are props, slots are props, snippets or content, and a component re-renders only for the slice it reads. `StaticCode` takes tokens. See `docs/migrating.md`.
