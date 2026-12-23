---
audience: sites
kind: breaking
---

A number of time says its unit in its name, in scripts and commands: `run(output, { timeoutMs })`, the options and properties `runTimeoutMs` and `followDelayMs`, `ready({ timeoutMs })` and `settled(id, { timeoutMs })` of `@paidia/core/testing`, and `paidia pages --timeout-ms`. The attributes `run-timeout` and `follow-delay` keep their names, and so do the props that Solid, Vue, Svelte and Angular make of them (`runTimeout`, `followDelay`); React's and Preact's are the properties. See `docs/migrating.md`.
