---
audience: sites
kind: feature
---

The Markdown plugins (`@paidia/core/remark`, `/rehype`, `/markdown-it`) take
`allow` and `defaults`. `allow` names more options a fence may give (`toolbar`, `keymap`, `disable`,
`start`, `live`; the last two stay out unless named, because they decide when a reader's browser
downloads an engine and runs code), and `defaults` sets options for every fence. See
`docs/fences.md`.
