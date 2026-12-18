---
audience: languages
kind: breaking
---

Every limit a worker keeps is a number named `MAX_*` and exported by `@paidia/protocol`: new are `MAX_INSPECT_CONTENTS_LENGTH` (a tag's detail), and published now `MAX_FEATURES` and `MAX_MESSAGE_LENGTH`. Three internal names are renamed: `INPUT_TEXT_MAX` is `MAX_INPUT_TEXT_LENGTH`, `INPUT_PROMPT_MAX` is `MAX_INPUT_PROMPT_LENGTH`, `VENDOR_KIND_MAX` is `MAX_VENDOR_KIND_LENGTH`, all three in `@paidia/protocol` too.
