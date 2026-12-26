# The tools of this repository in packages/build and what they compare with: no package holds them and
# no build of a site runs them, so a change to one reruns its own check alone (docs/plan.md D146). A list for a
# fileset: `fileSets.repositoryTools' of modules/node-modules.nix, and what the functions of `lib' leave
# out of the command they run.
[
  ../../packages/build/api-golden
  ../../packages/build/api-surface.ts
  ../../packages/build/dependency-licences.ts
  ../../packages/build/doc-paths.ts
  ../../packages/build/lock-sources.ts
  ../../packages/build/npm-budget.json
  ../../packages/build/npm-check.ts
  ../../packages/build/npm-golden
  ../../packages/build/npm-docs.ts
  ../../packages/build/npm-staged.ts
  ../../packages/build/release-notes.ts
  ../../packages/build/template-locks.ts
]
