---
audience: sites
kind: feature
---

Vercel and Firebase Hosting are hosts of `paidia headers` and `paidia verify`: `paidia headers dist/paidia --base /paidia/ --host vercel --into vercel.json` joins the header rules into the site's own file, and `verify`, the Astro and Vite integrations and `lib.checkSite` say when that file is out of date ([docs/hosts.md](docs/hosts.md#vercel-and-firebase-hosting)).
