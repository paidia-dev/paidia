---
audience: sites
kind: feature
---

A share link on the page itself opens at once: with `<a href="#pg.lesson-1=…">Try it with a loop</a>` your text can put another program into the playground `lesson-1`, which has `share`. As with every link, it runs only when the reader presses Run. What the reader wrote stays, and a line below the code says that the link opens once they reload the page (`state.linkWaits`). Before, such a link did nothing until the page was reloaded ([docs/playgrounds.md](docs/playgrounds.md#share-the-readers-code)).
