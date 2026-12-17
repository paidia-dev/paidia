---
audience: languages
kind: feature
---

A worker can check its document in steps: `playground/step`, `playground/checking`,
`playground/viewRange` and `playground/inspect`, tags on text and code items, and the goals kind
(`docs/protocol.md` §5.2.1). In `serve()`, give the server `step`, `inspect` or `viewRange`, and
call `checking()` on what `serve()` returns (it joins ranges that touch or overlap, and keeps a
message within the 100 ranges the host takes); declare the features in the variant's `features`.
The conformance kit checks them.
