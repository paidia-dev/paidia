---
audience: operators
kind: breaking
---

The remote's log is one JSON object a line, each with `event` and `time`: `start`, `refused`, `session`, `warning`, `stop`. What an engine writes to stderr can quote a reader's program, and is kept only of one that did not start, or with `logStderr`: the last 4 KiB. A character that a terminal could read as a command is escaped.
