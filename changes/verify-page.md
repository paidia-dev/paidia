---
audience: sites
kind: feature
---

`paidia verify --page <path>` (`verifySite({ page })`, `lib.checkSite { page }`, `paidia.page`, `page` of the Astro integration) judges the policy of a page on which only a script makes the playgrounds. A site none of whose pages shows a playground in its HTML gets a warning instead of "ok", and the line for the pages says how many were looked at.
