---
audience: operators
kind: fix
---

One reader's engines can no longer use up what the kernel counts for all jails and the remote together. With enough `epoll` watches they could end the remote and every session. The NixOS module now raises `fs.epoll.max_user_watches`; elsewhere set it yourself: the start logs a `warning` with the command where it is too low. In a jail, `inotify`, `fanotify`, POSIX message queues and `io_setup` fail with `EMFILE`.
