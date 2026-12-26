---
audience: sites
kind: fix
---

Files beside the code that no disk can hold beside each other are refused with both names, by a build where it runs the code and by a run on the page: two that are one file (`a` twice, or `a` and `./a`), and one whose name is the other's directory (`a` and `a/b`). So is a name that is no file's (`../a`, `a/`). Of the option `files`, one with such a name and the second of two equal names were left out without a word; languages that write the files to a disk failed on the others, each in words of its own.
