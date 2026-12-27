---
audience: languages
kind: feature
---

A worker has a second to end a run the reader stops, where it had the rest of the run's time, and 250 ms where
the reader asks for another run meanwhile, if the stopped one had its turn a second ago or longer. A run's
time counts from its turn. After a restart that one run caused, the runs the worker had not taken up are
sent again. A worker says that a run begins with a `playground/items` of no items (`docs/protocol.md`
§4.4). `serve()` does it in a package built with this version. In one built before, Stop of a loop beside
a run that waits in silence still takes until that run's time is up. A worker that sends more than 5000
messages in a second that hold no item of a run is stopped (§4.5).
