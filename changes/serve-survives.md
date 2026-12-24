---
audience: sites
kind: fix
---

`paidia serve`, `serveDirectory` and `toNodeHandler` no longer end on a request that is no URL: it
gets 400. A download that its reader breaks off closes its file, also before the first byte. A request over
HTTP/2 (Vite's development server with a certificate) is answered as one over HTTP/1.1; an answer
that a handler took from `fetch()` goes out without the headers of its connection. Every file has an `ETag`, and a
browser that has it already gets 304. A directory whose `headers.json` cannot be read is an error at the
start, no longer served without its headers. The command says in one line why it cannot serve: no such
directory, a port in use.
