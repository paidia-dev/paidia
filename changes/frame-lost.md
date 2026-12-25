---
audience: sites
kind: fix
---

A program that takes too much memory can end the browser's process for the page's sandbox frames. A run in one of
them now ends within seconds and says that the engine was restarted, and the next Run of every playground works.
Before, each playground of the page stood still for minutes, or until the reader loaded the page again.
