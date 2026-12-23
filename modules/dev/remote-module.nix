# checks.remote-module: `services.paidia-remote` as NixOS evaluates it (docs/plan.md D71), on two
# instances: each has its own engines, origins, address, secret, socket and share of the memory in
# the file its unit reads, and what an operator got wrong or forgot fails the evaluation or that
# file's build, naming the key.
{ lib, self, ... }:
{
  perSystem =
    { pkgs, ... }:
    let
      system =
        instances:
        (pkgs.nixos {
          imports = [ self.nixosModules.default ];
          system.stateVersion = "26.05";
          services.paidia-remote = { inherit instances; };
        }).config;
      a = {
        settings = {
          engines = [ "/engines/a" ];
          origins = [ "https://a.example" ];
          publicUrl = "wss://a.example/remote/";
        };
        ticketSecretFile = "/secrets/a";
      };
      b.settings = {
        engines = [ "/engines/b" ];
        origins = [ "https://b.example" ];
        listen = "127.0.0.1:8082";
        tickets = "off";
        stopSeconds = 60;
        limits = {
          jails = 100;
          caps.pids = 256;
        };
      };
      both = system { inherit a b; };
      serviceOf = name: both.systemd.services."paidia-remote-${name}".serviceConfig;
      fileOf = config: name: config.environment.etc."paidia-remote/${name}.json".source;
      # The module's own assertions that fail: a system this small fails others, of the boot.
      faultsOf =
        instances:
        lib.filter (lib.hasPrefix "services.paidia-remote") (
          map (f: f.message) (lib.filter (f: !f.assertion) (system instances).assertions)
        );
      expected = {
        a = {
          controlSocket = "/run/paidia-remote/a/control.sock";
          engines = [ "/engines/a" ];
          listen = "127.0.0.1:8081";
          origins = [ "https://a.example" ];
          publicUrl = "wss://a.example/remote/";
          ticketSecretFile = "/run/credentials/paidia-remote-a.service/ticket-secret";
          trustedProxies = [
            "127.0.0.1/32"
            "::1/128"
          ];
        };
        b = b.settings // {
          controlSocket = "/run/paidia-remote/b/control.sock";
          trustedProxies = [
            "127.0.0.1/32"
            "::1/128"
          ];
        };
      };
      misspelt = system { a = lib.recursiveUpdate a { settings.limits.perCleint = 4; }; };
      # Tickets behind a proxy, and nothing says where the pages connect.
      noUrl = system { a = without "publicUrl"; };
      without = key: a // { settings = removeAttrs a.settings [ key ]; };
    in
    {
      checks = lib.optionalAttrs pkgs.stdenv.hostPlatform.isLinux {
        remote-module =
          assert (serviceOf "a").LoadCredential == [ "ticket-secret:/secrets/a" ];
          assert (serviceOf "b").LoadCredential == [ ];
          assert (serviceOf "a").MemoryMax == "37%" && (serviceOf "b").MemoryMax == "37%";
          assert (serviceOf "a").TasksMax == 8192 && (serviceOf "b").TasksMax == 100 * 256 + 64;
          # Longer than the sessions may take to finish.
          assert (serviceOf "a").TimeoutStopSec == 15 && (serviceOf "b").TimeoutStopSec == 70;
          assert faultsOf { inherit a b; } == [ ];
          assert
            faultsOf {
              inherit a;
              b = a;
            } != [ ];
          assert faultsOf { a = lib.recursiveUpdate a { settings.jail = "unsafe-process"; }; } != [ ];
          assert
            faultsOf {
              b = {
                inherit (b) settings;
                tasksMax = 500;
              };
            } != [ ];
          assert
            faultsOf {
              a = a // {
                nginx.virtualHost = "a.example";
              };
            } == [ ];
          assert
            faultsOf {
              a = without "publicUrl" // {
                nginx.virtualHost = "a.example";
              };
            } != [ ];
          # No page is a word of the operator's, not what is left when it is forgotten.
          assert faultsOf { a = without "origins"; } != [ ];
          assert faultsOf { a = lib.recursiveUpdate a { settings.origins = [ ]; }; } == [ ];
          pkgs.runCommand "remote-module"
            {
              nativeBuildInputs = [ pkgs.jq ];
              expected = builtins.toJSON expected;
              # Its unit's file does not build.
              misspelt = pkgs.testers.testBuildFailure (fileOf misspelt "a");
              noUrl = pkgs.testers.testBuildFailure (fileOf noUrl "a");
            }
            ''
              check() { diff <(jq -S . $2) <(jq -S .$1 <<< "$expected"); }
              check a ${fileOf both "a"}
              check b ${fileOf both "b"}
              grep -F 'limits.perCleint: unexpected key' $misspelt/testBuildFailure.log
              grep -F 'publicUrl: tickets need it behind a proxy' $noUrl/testBuildFailure.log
              touch $out
            '';
      };
    };
}
