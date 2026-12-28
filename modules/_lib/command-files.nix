# The files that `paidia' (packages/build/cli.ts) loads for the commands a derivation runs, read
# from their imports (./import-closure.nix): `import ./_lib/command-files.nix { inherit lib; }
# [ "site" "verify" ]' gives a list of paths, for a fileset. So a change to another command's own
# files reruns nothing.
#
# `modules' names what cli.ts imports for one command and not for all, as the functions of `lib' run
# it (without `--report', say). An import that is missing there is taken for every command, which
# costs a rebuild. A file named there that cli.ts comes to need for every command is missing from the
# derivations of the others, which then fail with "Cannot find module".
{ lib }:
commands:
let
  modules = {
    check = [
      ../../packages/conformance/kit.ts
      ../../packages/conformance/engines.ts
      ../../packages/build/module-report.ts
    ];
    engines = [ ../../packages/build/engines.ts ];
    exercises = [
      ../../packages/conformance/exercise-files.ts
      ../../packages/conformance/exercises.ts
    ];
    headers = [
      ../../packages/headers/index.ts
      ../../packages/build/site-file.ts
    ];
    pack = [ ../../packages/build/pack.ts ];
    package = [ ../../packages/build/npm-language.ts ];
    pages = [
      ../../packages/build/pages.ts
      ../../packages/conformance/engines.ts
    ];
    serve = [
      ../../packages/headers/index.ts
      ../../packages/serve/index.ts
    ];
    site = [ ../../packages/build/site.ts ];
    test-server = [ ../../packages/testing/serve.ts ];
    theme = [
      ../../packages/themes/theme.ts
      ../../packages/build/site.ts
    ];
    verify = [
      ../../packages/build/verify.ts
      ../../packages/build/verify-pack.ts
    ];
    worker = [
      ../../packages/conformance/world-host.ts
      ../../packages/build/native-exec.ts
      ../../packages/build/native-lsp.ts
    ];
  };
  closure = without: import ./import-closure.nix { inherit lib without; };
in
closure (lib.concatLists (lib.attrValues modules)) [ ../../packages/build/cli.ts ]
++ closure [ ] (lib.concatMap (command: modules.${command}) commands)
