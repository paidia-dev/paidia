---
audience: sites
kind: fix
---

A program set with the line breaks `\r\n` or `\r` over the same text no longer gains blank lines, and a page's text with them keeps its notes and does not count as edited. The code now holds each line break as `\n` from the start, so `code` and `value` read back with `\n` where they were set with `\r\n`: a site that compares them with its own text makes that one's line breaks alike first ([docs/migrating.md](docs/migrating.md#one-kind-of-line-break-d38)).
