---
audience: sites
kind: feature
---

`precompute` computes the playgrounds of one `session` together: they run in one environment, in the page's order, so a notebook's later cells show results that rest on the earlier ones before anything runs on the page. Until now each ran alone, and what it wrote lacked what the others defined. At the first cell that fails the build says which one, and leaves the later ones without results. It also says which cells a playground's `depends-on` leaves out, since a reader's Run runs only what it names ([docs/playgrounds.md](docs/playgrounds.md#a-notebook-with-its-results-in-the-page)).
