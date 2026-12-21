---
audience: languages
kind: feature
---

An output can show images of pixels: items of the kinds `image/png`, `image/jpeg` and `image/webp`, with the file in base64 (`base64`), its text alternative (`alt`, required) and, if you like, the `width` and `height` of its box. Send one only when `kinds` of `initialize` lists its kind (`ctx.host.kinds`), and `text/plain` otherwise.
