---
audience: sites
kind: fix
---

A playground is as tall with scripts off as once mounted. The static code scrolls sideways inside its box instead of wrapping (as the editor does; `editor="none"` and `editor="plain"` still wrap), only the first precomputed output is drawn, an output item that is only a line feed keeps its line, and the default toolbar stays on one row down to a 240 px column (the language's name is cut, Run drops its size). Rebuild a site that writes precomputed outputs, and link the new `@paidia/core/static.css`.
