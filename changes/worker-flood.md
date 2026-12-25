---
audience: sites
kind: fix
---

A program that sends the page long messages without end no longer holds up the page: its worker is stopped
within about a second, and the reader reads that the output was too long.
