---
audience: sites
kind: fix
---

A foreign program (a share link, another user's text) runs or goes to the site's remote only for
the exact text the reader pressed for: admission is keyed by SHA-256, not by a short hash a chosen
text could share. A reader's agreement to the remote counts only when pressed after the text
appeared. The page's own engine refuses foreign code with the new error code `foreign-engine`.
