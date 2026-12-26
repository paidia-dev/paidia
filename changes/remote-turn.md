---
audience: sites
kind: breaking
---

Where code runs on your server (`configure({ remotes })`), a playground's text now goes there only once the reader turns to that playground: by Run, by another button that checks its code, or by going into its editor. The playgrounds that it builds on (`depends-on`) go with it. Before, the reader's first agreement sent the text of every playground of the language, and what they typed in it. They are still asked once, or once about checking and once about running where they agreed to a check first. Where they answered "Not now" or Cancel, that playground asks until they agree in it; a question of your own says so with `decline()` of the feature `remote`, and `state.remote.declined` puts it away. Each playground's Run names your server until its own first Run, and the new `state.remote.namesHost` says when a button of yours should. Until the reader turns to a playground, your own `run()` in it ends with `remote-consent`. If your privacy notice says when code is sent, check that it still fits. `consent: "site"` still sends every text.
