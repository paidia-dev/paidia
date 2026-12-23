---
audience: sites
kind: feature
---

A built directory lists the files whose name stays when their content changes, in `fixed-names.txt`. A
deploy copies all others first (`docs/hosts.md`, "Deploying"). The message catalogues are among those
others now: they are under `blobs/`, named by their content, so a browser that keeps files for a
year cannot hold an old one.
