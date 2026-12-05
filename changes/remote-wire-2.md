---
audience: operators
kind: feature
---
The remote speaks `paidia-remote.2` beside `.1`: a page may lower a jail's memory, CPU and time and never raise them, `limits.floors` sets the least a jail gets (a floor above its cap fails the start), and `maintenance = true` or `paidia remote drain` refuses new sessions with 4503 while running ones finish. A control socket (mode 0600, in the service's runtime directory) serves `paidia remote status | drain | resume`.
