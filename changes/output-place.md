---
audience: sites
kind: fix
---

A `<paidia-output for="…">` has its place from the first paint, with its toolbar where it has `controls`, if the page links `static.css`. It took none before its script had loaded, and then pushed down what is below it ([docs/playgrounds.md](docs/playgrounds.md)).
