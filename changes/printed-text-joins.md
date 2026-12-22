---
audience: sites
kind: breaking
---

What a program prints on one stream is one item and one block, however many pieces it was sent in:
no gap between two pieces, and no colour or character broken where they meet. A page that draws
`playground-items` itself draws the whole list each time, since the last item grows. An iteration of
a `Run` that lags skips to the newest batch of each output. See `docs/migrating.md`.
