This release lets pages and languages show more, and it closes a security hole. No setting was renamed or removed.

- **A page that needs no server.** `paidia pack` writes Paidia and the languages you choose into a folder that opens from a disk, or into one HTML file ([docs/offline.md](docs/offline.md)).
- **Text and pictures that point at code.** A phrase of your text marks its lines while the reader points at it ([docs/playgrounds.md](docs/playgrounds.md#words-of-the-text-that-point-at-code)). So does a part of a diagram, where the language says what belongs to it ([docs/guide.md](docs/guide.md#images)).
- **Playgrounds that work together.** A page can use the stylesheet of one playground, and a program can read the rows that a query in another one gives ([docs/playgrounds.md](docs/playgrounds.md#a-file-that-another-playground-makes)).
- **New outputs for a language.** A [sound](docs/guide.md#sounds), whose words are marked as they are said, and the [state of a program](docs/guide.md#the-steps-of-a-run) at each step: its registers, stack or variables.
- **Values that the reader sets.** A language declares parameters, such as a seed or a number of runs, and the page shows a field for each ([docs/playgrounds.md](docs/playgrounds.md#parameters-that-stand-in-no-code)).
- **Symbols typed by name.** A language with symbols that no keyboard has lets the reader write `\to` for `→` ([docs/guide.md](docs/guide.md#symbols-by-name)).

**The security hole** concerns you if both are true: your site uses a language package from a directory that is neither the elements' own nor listed in `configure({ sources })`, and one of your playgrounds builds on a playground of that language with `depends-on`. The code of an example from that package could then run in yours as if the site had written it: with `autorun` without a press, and with the network if you had allowed it. Update such a site now.
