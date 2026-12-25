---
audience: languages
kind: fix
---

A run whose answer or items are longer than one message may be ends at once with `output-too-long`. It waited for
its time limit, and then its worker was restarted. Now that happens only if the long message was not the run's answer and the worker does not
answer the run within a second. An answer is known by how it begins: write `id` before `result`, as `serve()` does.
