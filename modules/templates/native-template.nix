# A C playground, the native template (templates/native, docs/plan.md D99): the
# reader's code is compiled and run natively on a remote the site operates, in
# its jail, by `paidia worker exec`. A language with a native toolchain starts
# from a copy of templates/native and of this file.
#
#   packages.native-template            the package, built by lib.mkLanguage: no browser
#                                       variant, one worker that declares `remote`; its entry
#                                       (the commands, the toolchain's closure) is
#                                       `passthru.native`, beside the package and never in it
#   checks.native-template-conformance  the conformance kit on the package, every worker
#                                       through a loopback remote (lib.checkLanguageRemote)
#
# The toolchain is nixpkgs' tinycc: a compiler small enough that its closure is
# nine store paths. A jail binds exactly those, read-only (docs/remote.md).
{ config, lib, ... }:
let
  inherit (config.flake.lib) mkLanguage checkLanguageRemote;
in
{
  perSystem =
    { config, pkgs, ... }:
    let
      dir = ../../templates/native;
      native-template = mkLanguage pkgs {
        id = "native-template";
        src = dir;
        source = lib.importJSON (dir + "/source.json");
        nodeModules = config.packages.node-modules;
        remote.exec = {
          # The reader's code is saved as main.c in the jail's working directory.
          exec = {
            file = "main.c";
            steps = [
              {
                name = "build";
                argv = [
                  "${lib.getBin pkgs.tinycc}/bin/tcc"
                  "-o"
                  "main"
                  "{file}"
                ];
                # tcc's `main.c:3: error: …` lines become diagnostics on the code.
                diagnostics = true;
              }
              {
                name = "run";
                argv = [ "./main" ];
              }
            ];
          };
          closure = [ (lib.getBin pkgs.tinycc) ];
          limits = {
            memoryMiB = 256;
            cpuSeconds = 20;
          };
        };
      };
    in
    {
      packages.native-template = native-template;
      checks.native-template-conformance = checkLanguageRemote pkgs native-template { };
    };
}
