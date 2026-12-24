---
audience: sites
kind: feature
---

The Nix library takes what the command takes, by the same names: `lib.mkPlaygrounds` and the flake module also
`messages`, `titles` and `embedPage`, `lib.checkSite` also `frameAncestors`, `xFrameOptions`, `embedAncestors` and
`threads`. `paidia site` and `paidia verify` read their options from a file with `--settings <file.json>`, in place of
`--sandbox <json>` ([docs/building.md](docs/building.md#with-nix)).
