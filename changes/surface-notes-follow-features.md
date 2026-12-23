---
audience: sites
kind: feature
---

`@paidia/core` exports the `notes` and `follow` features, `notesFeature` with `NotesApi` and `followFeature` with `FollowApi`, both keys of `FeatureApis`: a bundle of `createModel()` that wants `notes`, `after`, `files` or `followDelayMs` installs them with `use()`, and `await pg.feature("notes")` type-checks.
