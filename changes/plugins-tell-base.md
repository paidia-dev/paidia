---
audience: sites
kind: feature
---

The Vite plugin and the Astro integration tell the elements in the site's bundle where the playgrounds directory is, below the site's own `base`: a page of such a site no longer needs `configure({ base })`, whose value still wins.
