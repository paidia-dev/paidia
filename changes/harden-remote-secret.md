---
audience: operators
kind: fix
---

The ticket secret file must be hex of at least 32 bytes (one newline after it at most); a base64 secret, a `0x` prefix, an empty or a short file now stops the start, naming the file. A remote and `verifyRemoteTicket` refuse a secret under 16 bytes. A failure while reading a hello closes that session instead of ending the process.
