---
audience: sites
kind: fix
---

The rules for Caddy end with one that sends the playgrounds' files and runs none, so a site with `php_fastcgi` no longer runs a language package's `.php` file. The lines that left `/paidia/*` out can go. Of what keeps readers out, only `basic_auth` and `forward_auth` written in the site block itself come before the rule: it answers before `abort`, `error`, `respond` and `reverse_proxy`, and before a `route`, a `handle_path` or a `handle` for more than the folder with all that stands in them, a login too. Before you render the file again, give the site block a `handle` of its own for the folder (`docs/hosts.md`, "Caddy") if it keeps readers out by one of these, since they would get the playgrounds' folder, or if the directory lies in another folder or on another server, where its files would be a 404.
