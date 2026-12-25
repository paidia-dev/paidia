---
audience: operators
kind: fix
---

A remote counts every frame of a connection, pings and pongs too, from the handshake on: beyond 100 a second it ends with 4429 `rate`. A message comes in 256 frames and 4,096 pieces of the network at most, or it ends with 1008. Before its welcome a connection may send 16 KiB in all, and one that was refused or ended is cut off if it sends on. One connection without a ticket could keep the remote's thread busy, and some hundred could fill its memory.
