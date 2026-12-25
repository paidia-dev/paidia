---
audience: languages
kind: fix
---

`FrameDecoder` of `@paidia/protocol` copies a message once, however small the pieces are that it comes in. A long message in many pieces took time that grew with the square of its length.
