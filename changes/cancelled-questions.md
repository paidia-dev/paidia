---
audience: languages
kind: feature
---

The editor cancels a question to the language server (`$/cancelRequest`) once a newer one of the same kind replaced it,
and asks for a signature at the reader's pause while the server still thinks about the one before. A slow server
answers what counts and not each key.
