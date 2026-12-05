---
audience: sites
kind: breaking
---

Each element now downloads its code when it comes within one viewport of the visible area, so a page whose playgrounds are below the fold loads only `define.js` (about 6 kB) until the reader scrolls near. Set `load="eager"` for the old behaviour, or `load="idle"` or `load="click"` to load later; a method call still loads at once. The built files lost their whitespace (about 8 % smaller), and Markdown's parser left the editor's chunk.
