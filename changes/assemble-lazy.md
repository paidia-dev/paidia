---
audience: languages
kind: feature
---

A file of a variant can be lazy: `{ "path": …, "lazy": true }` beside a plain path in what `paidia package` (and
`lib.mkLanguage`) takes; the path may hold a `*`. The page downloads it when the worker first fetches it, not
before the first run, and Run's label does not count it. The worker's `fetch` waits for the file, the run's
time limit stands still meanwhile, and the page shows the download (`docs/guide.md`, "Your files").
