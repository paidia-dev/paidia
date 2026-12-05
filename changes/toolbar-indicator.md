---
audience: sites
kind: breaking
---

The download, start and run status is a small indicator beside Run instead of a line above the code, so the code no longer jumps; a failure stays as words below the code. Buttons have parts for their label and size and slots for an icon or your own words; see "Fit the toolbar to a site" in `docs/styling.md` and the rows of `docs/migrating.md`. The message keys `runSized` and `activateSized` became `downloadSize` ("(2 kB)", without the language; the button's name and tooltip say it in `downloadWords`), and `loading` is gone: Run keeps its label while it loads.
