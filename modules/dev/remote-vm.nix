# checks.remote-vm: the remote and its jails for real, on a NixOS machine
# (docs/plan.md D71, docs/remote.md; `requiredSystemFeatures` has `kvm`, so a
# builder without it fails loudly instead of skipping).
#
# Two machines. `server` runs `services.paidia-remote.instances.main` behind nginx, with
# the unit exactly as the module writes it, over a directory of engines: the
# echo fixture hosted (`lib.mkRemoteEngines`), and the hostile
# package, whose one worker tries to get out. `client` is a reader's machine:
# it runs the conformance kit and the escape probes through nginx.
#
# The test starts a jail before anything else, so that a change to the unit's
# hardening that breaks bubblewrap (the options modules/_remote/service.nix lists
# as "do not add") fails here and says so. Then it runs the kit through the
# proxy on the echo fixture (the framework's own test package, so that the check
# needs no built-in language), refuses every escape of docs/remote.md, ends each
# resource limit, and checks that nothing is left: no process, no cgroup, even
# after the supervisor is killed.
#
# Each jail starts with the Landlock launcher on the machine's kernel (D156): the hostile worker
# finds a write outside its scratch and a listing outside its mounts refused, which the mounts alone
# allow, and the launcher run on the host refuses a host path outside its rules.
#
# A jail holds the processes and threads its engine states, up to the operator's cap: the hostile
# engine states 200, above what a jail gets that states nothing (128).
#
# Two native engines (D99) join them: `worker exec` runs the reader's code as a program, the
# hostile worker's own probes in program mode, and `worker lsp` has the hostile worker itself as its
# language server. So everything the jail refuses a worker it refuses what a worker started, and the
# limits end the session from there too.
#
# The start refuses what the operator got wrong, and a machine where no jail starts, before it opens
# a socket: a mount list entry that
# is a planted symlink to `/` or not written plainly, a list that lacks an engine's closure, and a
# limits file with an unknown key, a negative number or a string, and a unit whose `TasksMax=` holds
# no jail; a list narrowed to exactly the engines' closures starts.
#
# A second instance, `paidia-remote-nofilter`, is the same remote whose seccomp
# filter does not stop sockets, and whose launcher is a stand-in that answers
# Landlock ABI 0, so its jails run without Landlock (and it says so once). The
# network probes run against it too: they show the empty network namespace and
# the unit's `IPAddressDeny=` hold without the filter's or Landlock's help.
{ lib, self, ... }:
{
  perSystem =
    { config, pkgs, ... }:
    let
      inherit (config) nodejs;
      vm = ../../packages/remote/vm;

      # The VM's own tools: the client (`ws` and the wire's token signer) and the
      # engine writer for the hostile package.
      vmSource = lib.fileset.toSource {
        root = ../../.;
        fileset = lib.fileset.unions (
          [ ../../package.json ]
          ++ import ../_lib/import-closure.nix { inherit lib; } [
            (vm + "/client.ts")
            (vm + "/make-engine.ts")
          ]
        );
      };
      vmTools = pkgs.runCommand "remote-vm-tools" { nativeBuildInputs = [ pkgs.makeWrapper ]; } ''
        mkdir -p $out/lib
        cp -r ${vmSource}/. $out/lib/
        mkdir $out/lib/node_modules
        cp -rL ${config.packages.node-modules}/node_modules/ws $out/lib/node_modules/ws
        makeWrapper ${nodejs}/bin/node $out/bin/remote-vm-client \
          --add-flags $out/lib/packages/remote/vm/client.ts
      '';

      syscallProbe = pkgs.runCommandCC "syscall-probe" { } ''
        mkdir -p $out/bin
        $CC -Wall -Werror -O2 -pthread ${vm + "/syscall-probe.c"} -o $out/bin/syscall-probe
      '';
      hostile = pkgs.runCommand "hostile-worker" { } ''
        mkdir $out
        cp ${vm + "/hostile.cjs"} $out/hostile.cjs
      '';
      closure = pkgs.closureInfo {
        rootPaths = [
          nodejs
          hostile
          syscallProbe
        ];
      };
      attackEngine =
        pkgs.runCommand "attack-engine"
          {
            nativeBuildInputs = [ nodejs ];
          }
          ''
            mkdir $out
            node ${vmSource}/packages/remote/vm/make-engine.ts ${vm + "/hostile"} $out \
              --worker attack \
              --command '${
                builtins.toJSON [
                  "${nodejs}/bin/node"
                  "${hostile}/hostile.cjs"
                ]
              }' \
              --env '${builtins.toJSON { SYSCALL_PROBE = "${syscallProbe}/bin/syscall-probe"; }}' \
              --limits '${
                builtins.toJSON {
                  # The probe `busy` runs into it. The probe `watches` computes for up to 5 seconds and must not.
                  busySeconds = 12;
                  # Above what a jail gets that states nothing, under the default cap.
                  pids = 200;
                }
              }' \
              --closure ${closure}/store-paths
          '';

      # The native engines (D99): the package in `source`, whose one worker is called as its way is, `exec`
      # or `lsp`. The command is the one `lib.mkLanguage`'s `remote` writes for such a worker, with
      # `arguments` last. The jail holds the worker and everything it starts.
      world = config.packages.remote-world;
      nativeClosure = pkgs.closureInfo {
        rootPaths = [
          nodejs
          hostile
          syscallProbe
          world
        ];
      };
      nativeEngine =
        source: way: arguments:
        pkgs.runCommand "native-${way}-attack-engine"
          {
            nativeBuildInputs = [ nodejs ];
          }
          ''
            mkdir $out
            node ${vmSource}/packages/remote/vm/make-engine.ts ${source} $out \
              --worker ${way} \
              --command '${
                builtins.toJSON (
                  [
                    "${nodejs}/bin/node"
                    "${world}/packages/build/native-cli.ts"
                    "worker"
                    way
                    "{engine}"
                    way
                  ]
                  ++ arguments
                )
              }' \
              --env '${builtins.toJSON { SYSCALL_PROBE = "${syscallProbe}/bin/syscall-probe"; }}' \
              --limits '{"busySeconds": 5}' \
              --closure ${nativeClosure}/store-paths
          '';
      # The reader's code is a hostile program (hostile.cjs in program mode, the same probes).
      programEngine = nativeEngine (vm + "/native-hostile") "exec" [
        "--file"
        "probe.json"
        "--step"
        (
          "run="
          + builtins.toJSON [
            "${nodejs}/bin/node"
            "${hostile}/hostile.cjs"
            "program"
            "{file}"
          ]
        )
      ];
      # The language server is hostile.
      lspEngine = nativeEngine (vm + "/lsp-hostile") "lsp" [
        "--"
        "${nodejs}/bin/node"
        "${hostile}/hostile.cjs"
      ];

      engines = [
        hosted
        attackEngine
        programEngine
        lspEngine
      ];

      hosted = self.lib.mkRemoteEngines pkgs [
        config.packages.echo
        # The native template (D99): a native tool runs in the jail on the reader's code.
        config.packages.native-template
      ];

      # The same filter, but sockets are not stopped by it.
      noSocketFilter =
        pkgs.runCommandCC "seccomp-no-sockets.bpf" { buildInputs = [ pkgs.libseccomp ]; }
          ''
            $CC -O2 ${../../packages/remote/jail/seccomp-gen.c} -lseccomp -o gen
            ./gen $out --allow-sockets
          '';

      # A launcher for a kernel without Landlock: the remote then runs its jails without one.
      # Static, as the launcher is: the remote's first jail runs it, and holds no other file.
      noLandlock = pkgs.runCommandCC "no-landlock" { buildInputs = [ pkgs.glibc.static ]; } ''
        cat > no-landlock.c <<'EOF'
        #include <stdio.h>
        #include <string.h>
        int main(int argc, char **argv) {
          if (argc == 2 && !strcmp(argv[1], "--true")) return 0;
          if (argc == 2 && !strcmp(argv[1], "--abi")) return puts("0") < 0;
          return 126;
        }
        EOF
        $CC -static no-landlock.c -o $out
      '';

      # A test value: the ticket secret of a machine that exists for minutes.
      secret = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

      common =
        { ... }:
        {
          environment.etc."paidia-ticket-secret".text = secret;
          environment.systemPackages = [
            vmTools
            pkgs.curl
          ];
        };

      script =
        builtins.replaceStrings
          [
            "@echoOptions@"
            "@echo@"
            "@nativeTemplate@"
            "@closure@"
            "@outside@"
            "@abstractScript@"
            "@node@"
            "@kit@"
            "@remote@"
            "@engines@"
            "@landlock@"
            "@seccomp@"
          ]
          [
            "${config.packages.echo-kit-options}"
            "${config.packages.echo}"
            "${config.packages.native-template}"
            "${closure}/store-paths"
            "${pkgs.hello}"
            "${pkgs.writeText "listeners.js" ''
              // Listeners on the host a jail must not reach: an abstract Unix socket
              // and a TCP port on every address. A client that drops its connection
              // (a probe ended by its session) is ignored, so the listeners stay up.
              const net = require("node:net");
              const reply = (c) => {
                c.on("error", () => {});
                c.end("reached");
              };
              net.createServer(reply).listen("\0jail-test-abstract");
              net.createServer(reply).listen(9999, "0.0.0.0");
            ''}"
            "${nodejs}/bin/node"
            "${config.packages.remote-kit}/bin/paidia"
            "${config.packages.remote}/bin/paidia-remote"
            (lib.concatMapStringsSep " " toString engines)
            "${config.packages.remote-landlock}/bin/landlock-exec"
            "${config.packages.remote-seccomp}"
          ]
          (builtins.readFile (vm + "/test.py"));
    in
    {
      # Linux only: the jail is, and a NixOS machine runs on its builder.
      checks = lib.optionalAttrs pkgs.stdenv.hostPlatform.isLinux {
        remote-vm = pkgs.testers.runNixOSTest {
          name = "remote-vm";
          # A builder without kvm refuses the check instead of skipping it.
          requiredFeatures.kvm = true;
          nodes = {
            server = {
              imports = [
                common
                self.nixosModules.default
              ];
              # The test machines panic on any out-of-memory kill, a jail's own included; a
              # host that runs jails must not (docs/remote.md).
              boot.kernel.sysctl."vm.panic_on_oom" = 0;
              virtualisation = {
                memorySize = 6144;
                cores = 4;
              };
              environment.systemPackages = [ pkgs.hello ];
              networking.firewall.allowedTCPPorts = [ 80 ];

              services.nginx = {
                enable = true;
                virtualHosts.server = { };
              };

              services.paidia-remote.instances = {
                main = {
                  settings = {
                    inherit engines;
                    origins = [ "https://example.org" ];
                    publicUrl = "ws://server/remote/";
                    source = "https://example.org/source";
                    limits = {
                      jails = 4;
                      sessionsPerClient = 32;
                      startsPerMinute = 1000;
                      defaults.memoryMiB = 1024;
                      floors.memoryMiB = 64;
                    };
                  };
                  ticketSecretFile = "/etc/paidia-ticket-secret";
                  # Room for the four jails of 1024 MiB: half the machine would hold three.
                  memoryMax = "75%";
                  nginx.virtualHost = "server";
                };

                # The same remote, with a filter that leaves sockets alone, on its own port.
                nofilter = {
                  settings = {
                    engines = [ attackEngine ];
                    origins = [ ];
                    listen = "127.0.0.1:8082";
                    publicUrl = "ws://127.0.0.1:8082/";
                    seccomp = "${noSocketFilter}";
                    landlock = "${noLandlock}";
                    limits.startsPerMinute = 1000;
                  };
                  ticketSecretFile = "/etc/paidia-ticket-secret";
                };
              };
            };

            client = {
              imports = [ common ];
            };
          };
          testScript = script;
        };
      };
    };
}
