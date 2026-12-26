# The remote as a program and as a NixOS service (docs/plan.md D71, docs/remote.md):
#
#   packages.remote-seccomp   the jail's seccomp filter (classic BPF), made by
#                             packages/remote/jail/seccomp-gen.c with libseccomp
#   packages.remote-landlock  the jail's first program, which gives it a Landlock
#                             ruleset and loads the filter (packages/remote/jail/landlock-exec.c),
#                             linked static so that a jail needs nothing more to run it
#   packages.remote           `bin/paidia-remote`: packages/remote on Node
#                             with `ws` (its one dependency), bubblewrap,
#                             prlimit, the filter and the Landlock launcher on its PATH
#                             and in its environment. AGPL-3.0-or-later (packages/remote/LICENSE).
#   packages.remote-world     the hosted world: `world-cli.ts` and what it
#                             imports, without npm packages. A hosted worker's
#                             command is `node <this>/…/world-cli.ts worker world …`,
#                             so a jail's closure holds this and Node, not the build tools.
#                             A native worker's is `node <this>/…/native-cli.ts worker exec|lsp …`
#                             (D99).
#   flake.nixosModules.default    `services.paidia-remote` (_remote/service.nix)
#
# A root module (nixpkgs and flake-parts only): the NixOS module and the packages
# it runs need nothing else, so a site that serves engines locks nothing more.
{ lib, self, ... }:
let
  # The files a derivation reads, without tests, fixtures and the VM test's own files.
  notShipped = lib.fileset.unions [
    (lib.fileset.fileFilter (f: lib.hasSuffix ".test.ts" f.name) ../packages)
    ../packages/remote/fixtures
    ../packages/remote/vm
    ../packages/remote/jail
  ];
  source =
    files:
    lib.fileset.toSource {
      root = ../.;
      fileset = lib.fileset.difference (lib.fileset.unions ([ ../package.json ] ++ files)) notShipped;
    };
  remoteSource = source [
    ../packages/protocol
    ../packages/remote
    # The table of its command, and the server of `--site`.
    ../packages/build/cli-table.ts
    ../packages/headers
    ../packages/sandbox/network/policy.ts
    ../packages/serve
  ];
  worldSource = source [
    ../packages/protocol
    ../packages/data/encoding.ts
    ../packages/data/printable.ts
    ../packages/frame/world.ts
    ../packages/frame/failure.ts
    ../packages/conformance/world-cli.ts
    ../packages/conformance/world-host.ts
    ../packages/conformance/node-host.ts
    ../packages/conformance/node-worker.ts
    ../packages/conformance/node-platform.ts
    ../packages/conformance/node-nested.ts
    ../packages/conformance/node-blobs.ts
    ../packages/conformance/findings.ts
    # The rows of `paidia worker`, which both programs read (`worker world` too).
    ../packages/build/cli-table.ts
    ../packages/build/worker-commands.ts
    # The native workers (`worker exec`, `worker lsp`, D99): the protocol layer and the worker library.
    ../packages/worker
    ../packages/build/native-cli.ts
    ../packages/build/native-exec.ts
    ../packages/build/native-files.ts
    ../packages/build/native-lsp.ts
  ];
in
{
  flake.nixosModules.default = import ./_remote/service.nix { inherit self; };

  perSystem =
    { config, pkgs, ... }:
    {
      packages = {
        # A file that `worldSource' lacks fails here, not in a jail. What throws for another reason
        # is a worker's program, which has no parent here.
        remote-world = pkgs.runCommand "paidia-remote-world" { nativeBuildInputs = [ config.nodejs ]; } ''
          cp -r ${worldSource} $out
          node --input-type=module -e '
            for (const file of process.argv.slice(1))
              await import(file).catch((error) => {
                if (error.code === "ERR_MODULE_NOT_FOUND") throw error;
              });
          ' $out/packages/conformance/{world-host,node-worker,node-nested}.ts \
            $out/packages/build/native-{exec,lsp}.ts
        '';
      }
      # The jail is Linux's: no seccomp or cgroups elsewhere.
      // lib.optionalAttrs pkgs.stdenv.hostPlatform.isLinux {
        remote-seccomp =
          pkgs.runCommandCC "paidia-seccomp.bpf"
            {
              buildInputs = [ pkgs.libseccomp ];
              meta.license = lib.licenses.agpl3Plus;
            }
            ''
              $CC -Wall -Werror -O2 ${../packages/remote/jail/seccomp-gen.c} -lseccomp -o gen
              ./gen $out
            '';

        remote-landlock =
          pkgs.runCommandCC "paidia-landlock-exec"
            {
              buildInputs = [ pkgs.glibc.static ];
              meta.license = lib.licenses.agpl3Plus;
            }
            ''
              mkdir -p $out/bin
              $CC -Wall -Wextra -Werror -O2 -static ${../packages/remote/jail/landlock-exec.c} \
                -o $out/bin/landlock-exec
            '';

        remote =
          pkgs.runCommand "paidia-remote"
            {
              nativeBuildInputs = [ pkgs.makeWrapper ];
              meta = {
                description = "Runs a site's engines in jails, for in-browser code playgrounds";
                license = lib.licenses.agpl3Plus;
                mainProgram = "paidia-remote";
              };
            }
            ''
              mkdir -p $out/lib $out/share
              cp -r ${remoteSource}/. $out/lib/
              # ws is the remote's one dependency.
              mkdir $out/lib/node_modules
              cp -rL ${config.packages.node-modules}/node_modules/ws $out/lib/node_modules/ws
              cp ${config.packages.remote-seccomp} $out/share/seccomp.bpf
              makeWrapper ${config.nodejs}/bin/node $out/bin/paidia-remote \
                --add-flags $out/lib/packages/remote/cli.ts \
                --set PAIDIA_SECCOMP $out/share/seccomp.bpf \
                --set PAIDIA_LANDLOCK ${config.packages.remote-landlock}/bin/landlock-exec \
                --set PAIDIA_BWRAP ${pkgs.bubblewrap}/bin/bwrap \
                --prefix PATH : ${
                  lib.makeBinPath [
                    pkgs.bash
                    pkgs.util-linux
                  ]
                }
            '';
      };
    };
}
