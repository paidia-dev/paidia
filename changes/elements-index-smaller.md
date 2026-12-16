---
audience: sites
kind: fix
---

`index.js` of the elements no longer loads the item kinds' schemas for `defineItemView()`: about
2 kB less for a page that imports it.
