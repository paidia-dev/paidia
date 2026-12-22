---
audience: sites
kind: fix
---

A control's or an item's view written in React or Preact (`controlView`, `itemView`) that is drawn before the page has finished hydrating gets the site's contexts; before, it stayed outside them for good.
