---
audience: sites
kind: fix
---

The recipes that set the frames' headers in [a server framework](docs/server-frameworks.md#the-headers-of-the-frames) stand before the framework's own sender of static files, so that they take effect. With Laravel the web server sets them.
