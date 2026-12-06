---
audience: sites
kind: breaking
---

`sandbox.consent` defaults to `"notice"`: the Run the framework draws reads "Run on host" until
the reader has sent code to that host, and pressing it sends. Your own button, or `run()` from
your script, asks the reader first. Set `consent: "ask"` to keep asking on every press.
