---
audience: sites
kind: breaking
---

`paidia headers <dir>` takes `--host`, as `paidia verify` does, in place of `--for`, and `--json` in place
of `--for json`. It begins each file with the policy that a page with a playground needs, as a comment
(`docs/hosts.md`, "The page's policy"), and refuses an option that would do nothing. With `--cdn` it
also prints `img-src`, without which a strict page showed no image that a program drew.
