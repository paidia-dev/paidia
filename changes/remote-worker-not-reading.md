---
audience: operators
kind: breaking
---

What a remote's own process holds for each session has a bound that counts everything: 4 MiB that wait for a worker that does not read, 256 KiB for a page that does not, and half a KiB for each message among them. By default the remote keeps 192 MiB for itself, where it kept 256, and each jail counts with 12 MiB beside its own memory: under a `totalMemoryMiB` that you set, 1024 holds one jail of 512 MiB, and 1048 two. A session that has ended keeps its place until its connection is gone too, 3 seconds at most: then the connection is reset, and what the page has not read by then is lost.
