---
audience: sites
kind: fix
---

The docs' own Run buttons now name the act: give yours `data-pg-act="run"`, draw it inside `<paidia-control name="run">`, or give it `command="--run"`, and draw `control(pg, "run").state().act` as `data-pg-act`. A button without the act runs your page's code but never code from a link.
