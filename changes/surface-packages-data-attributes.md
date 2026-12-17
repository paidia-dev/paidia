---
audience: sites
kind: breaking
---

`ATTRIBUTES` of `@paidia/core/data` and `@paidia/data` holds each attribute's `type`, `values` and `content` and no longer its `live`, `property` and `option` (the elements' own); the other attribute tables, `GLOBAL_CONTENT` and the helpers `contentNames`, `parseAttribute`, `propertyOf` and `optionOf` are not exported.
