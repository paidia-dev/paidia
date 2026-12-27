# `services.paidia-remote`: the engine remote of a site as a systemd
# service (docs/plan.md D71, docs/remote.md). A function of the flake (`self`),
# imported by modules/remote.nix as `nixosModules.default`.
#
# Each instance is whole: `instances.<name>` is the unit `paidia-remote-<name>`, with its own
# engines, origins, address and secret. Its `settings` are the program's settings file as it is
# (docs/remote.md, "Settings"), so no option here repeats one: the build writes the file and runs
# `paidia-remote --check-config` on it, and a misspelt key fails the build.
#
# The unit is hardened, but not with everything systemd offers. The jail needs
# what these options take away, so the module does NOT set (checks.remote-vm
# starts a jail first, so a change that breaks bubblewrap fails the check):
#
#   ProtectKernelTunables, ProtectProc=, ProcSubset=pid
#       bubblewrap mounts a fresh /proc in its PID namespace. The kernel refuses
#       that inside a user namespace when the host's /proc has mounts over it,
#       which these three make (decision amendment 10).
#   RestrictNamespaces, PrivateUsers, and a SystemCallFilter that blocks
#       unshare, clone, clone3 or mount: bubblewrap is made of those calls.
#   ProtectControlGroups: the supervisor writes its jails' cgroup files.
#   MemoryDenyWriteExecute: V8 and WebAssembly need writable code pages.
#   ProtectHostname: it blocks sethostname in a UTS namespace of its own.
#
# What it sets instead: no capabilities (a user namespace gives bubblewrap its
# own), a read-only system, a private /tmp, no new privileges, the address
# families a socket server needs (and netlink, which bubblewrap uses), and a network fence: `IPAddressDeny=any` with
# `IPAddressAllow=` the proxy's address only, which covers the supervisor and
# the jails' cgroups, a second line behind the jail's empty network namespace.
#
# The control socket (`paidia-remote status | maintenance | drain`) is a Unix socket in the unit's
# runtime directory, /run/paidia-remote/<name>/control.sock, mode 0600 in a 0700 directory the
# service's user owns (D93). The package is on the operator's path, and finds it there.
#
# `Delegate=memory pids cpu` with `DelegateSubgroup=supervisor` gives the
# supervisor the unit's cgroup to divide, with the three controllers its jails
# are limited by (packages/remote/cgroup.ts): it lives in the leaf
# `supervisor`, and each jail gets a cgroup beside it (cgroup v2 allows a
# cgroup that holds processes no children that share a controller).
# `DynamicUser` owns that subtree.
#
# docs/remote.md ("On another Linux") has this unit as a file: a setting changed here changes there.
{ self }:
{
  config,
  lib,
  pkgs,
  ...
}:
let
  cfg = config.services.paidia-remote;
  inherit (lib) mkOption types;
  json = pkgs.formats.json { };
  names = lib.attrNames cfg.instances;

  unitOf = name: "paidia-remote-${name}";

  # The tasks of `limits.jails` jails whose engines state no need, and the remote's own (`SUPERVISOR`
  # and the default of `defaults.pids` in packages/remote/limits.ts). The remote runs no more jails at
  # once than `TasksMax=` holds, whatever it is.
  tasksOf = limits: (limits.jails or 0) * (limits.defaults.pids or 128) + 64;

  # The settings file, checked by the program that reads it.
  fileOf =
    name: instance:
    let
      credential = file: "/run/credentials/${unitOf name}.service/${file}";
      file = json.generate "${unitOf name}.json" (
        instance.settings
        // {
          controlSocket = "/run/paidia-remote/${name}/control.sock";
        }
        // lib.optionalAttrs (instance.ticketSecretFile != null) {
          ticketSecretFile = credential "ticket-secret";
        }
        // lib.optionalAttrs (instance.previousTicketSecretFile != null) {
          previousTicketSecretFile = credential "previous-ticket-secret";
        }
      );
    in
    if pkgs.stdenv.buildPlatform.canExecute pkgs.stdenv.hostPlatform then
      pkgs.runCommand "${unitOf name}.json" { } ''
        ${lib.getExe cfg.package} --config ${file} --check-config
        cp ${file} $out
      ''
    else
      file;

  unit = name: instance: {
    description = "Paidia remote ${name}: engines in jails";
    wantedBy = [ "multi-user.target" ];
    after = [ "network.target" ];
    # `systemd-notify`, with which the remote says that it is ready.
    path = [ config.systemd.package ];
    serviceConfig = {
      # Ready once it listens, which is after an engine's jail has started: a unit that is up serves.
      # The word comes from a program that the remote starts; a jail has no path to the socket.
      Type = "notify";
      NotifyAccess = "all";
      ExecStart = lib.escapeShellArgs [
        (lib.getExe cfg.package)
        "--config"
        "${fileOf name instance}"
      ];
      LoadCredential =
        lib.optional (
          instance.ticketSecretFile != null
        ) "ticket-secret:${toString instance.ticketSecretFile}"
        ++ lib.optional (
          instance.previousTicketSecretFile != null
        ) "previous-ticket-secret:${toString instance.previousTicketSecretFile}";
      Restart = "on-failure";
      # SIGTERM drains: no new sessions, 4512 to the rest after `stopSeconds`. The ten above are
      # for the program to close those and stop.
      TimeoutStopSec = (instance.settings.stopSeconds or 5) + 10;
      # The signal is the supervisor's alone: sent to the whole unit, it would end every jail before
      # its reader is told. What is left at the end is killed.
      KillMode = "mixed";

      DynamicUser = true;
      # The control socket's directory: the service's user owns it, nobody else enters.
      RuntimeDirectory = "paidia-remote/${name}";
      RuntimeDirectoryMode = "0700";
      Delegate = "memory pids cpu";
      DelegateSubgroup = "supervisor";
      MemoryMax = instance.memoryMax;
      MemoryHigh = "infinity";
      MemorySwapMax = 0;
      CPUWeight = instance.cpuWeight;
      TasksMax =
        if instance.tasksMax == null then
          lib.max 8192 (tasksOf (instance.settings.limits or { }))
        else
          instance.tasksMax;
      LimitNOFILE = 65536;

      # Hardening that bubblewrap tolerates; the list above says what it does not.
      CapabilityBoundingSet = "";
      AmbientCapabilities = "";
      NoNewPrivileges = true;
      ProtectSystem = "strict";
      ProtectHome = true;
      PrivateTmp = true;
      UMask = "0077";
      LockPersonality = true;
      RestrictRealtime = true;
      RestrictSUIDSGID = true;
      SystemCallArchitectures = "native";
      RestrictAddressFamilies = [
        "AF_UNIX"
        "AF_INET"
        "AF_INET6"
        # bubblewrap brings up the loopback of a new network namespace over netlink.
        "AF_NETLINK"
      ];
      IPAddressDeny = "any";
      IPAddressAllow = instance.allowFrom;
    };
  };

  instance = {
    options = {
      settings = mkOption {
        type = types.submodule {
          freeformType = json.type;
          options = {
            listen = mkOption {
              type = types.str;
              default = "127.0.0.1:8081";
              description = "Where this instance listens: an IP address or `localhost`, and the port. Behind a proxy on this machine, loopback.";
            };
            trustedProxies = mkOption {
              type = types.listOf types.str;
              default = [
                "127.0.0.1/32"
                "::1/128"
              ];
              description = "CIDR ranges whose `X-Forwarded-For` is believed: the proxies in front.";
            };
          };
        };
        example = lib.literalExpression ''
          {
            engines = [ engines ];
            origins = [ "https://example.org" ];
            publicUrl = "wss://example.org/remote/";
            limits.sessionsPerClient = 4;
          }
        '';
        description = ''
          The remote's settings file: every key docs/remote.md lists, under the same name. The build
          checks it with `paidia-remote --check-config`, so an unknown key, a number out of its
          range or tickets without `publicUrl` fail there. Two keys are the module's to write:
          `controlSocket`, and the secrets' files, which are the options beside this one.
        '';
      };

      ticketSecretFile = mkOption {
        type = types.nullOr types.externalPath;
        default = null;
        description = ''
          A file holding the ticket secret: hex, at least 32 bytes (`openssl rand -hex 32`). With it, a
          reader needs a ticket the site's backend signs. Without it, say `settings.tickets = "off"`:
          every page of the listed origins may then start an engine. Loaded as a credential: the
          unit's user never sees the path.
        '';
      };

      previousTicketSecretFile = mkOption {
        type = types.nullOr types.externalPath;
        default = null;
        description = "The secret before it, whose tickets stay good while the site's backend moves to the new one.";
      };

      memoryMax = mkOption {
        type = types.str;
        default = "${toString (75 / lib.max 1 (lib.length names))}%";
        defaultText = lib.literalMD "75 % of the machine's memory, divided by the number of instances";
        description = "`MemoryMax=` of the unit: what its jails together may use. Admission is sized against it.";
      };

      cpuWeight = mkOption {
        type = types.int;
        default = 50;
        description = "`CPUWeight=` of the unit, against the machine's other services (default 100).";
      };

      tasksMax = mkOption {
        type = types.nullOr types.ints.positive;
        default = null;
        description = ''
          `TasksMax=` of the unit: every jail's processes and threads together, and the remote's
          64. `null` is 8192, or more where `limits.jails` times `limits.defaults.pids` needs it. The
          remote runs no more jails at once than it holds, each counted by its limit.
        '';
      };

      allowFrom = mkOption {
        type = types.listOf types.str;
        default = [ "localhost" ];
        description = ''
          `IPAddressAllow=`: the addresses the unit may talk to, everything else being denied.
          The proxy's address, as a peer of the listener.
        '';
      };

      nginx = mkOption {
        type = types.nullOr (
          types.submodule {
            options = {
              virtualHost = mkOption {
                type = types.str;
                description = "A `services.nginx.virtualHosts` name.";
              };
              path = mkOption {
                type = types.str;
                default = "/remote/";
                description = "The location that proxies to the remote, with a trailing slash.";
              };
            };
          }
        );
        default = null;
        description = ''
          Adds the proxy location to a virtual host: WebSocket upgrades, no `Cookie`,
          and `X-Forwarded-For` set to the client's address. Without it, add the same
          rules to your proxy (docs/hosts.md).
        '';
      };
    };
  };
in
{
  options.services.paidia-remote = {
    package = mkOption {
      type = types.package;
      default = self.packages.${pkgs.stdenv.hostPlatform.system}.remote;
      defaultText = lib.literalExpression "inputs.paidia.packages.\${system}.remote";
      description = "The remote (AGPL-3.0-or-later): `bin/paidia-remote`.";
    };

    instances = mkOption {
      type = types.attrsOf (types.submodule instance);
      default = { };
      description = ''
        The remotes of this machine, one a site: each is the unit `paidia-remote-<name>`, and shares
        nothing with another. One is enough for a site; call it `main`.
      '';
    };
  };

  config = lib.mkIf (cfg.instances != { }) {
    assertions = [
      {
        assertion = lib.allUnique (lib.mapAttrsToList (_: i: i.settings.listen) cfg.instances);
        message = "services.paidia-remote.instances: two of them listen on one address; give each a `settings.listen` of its own.";
      }
    ]
    ++ lib.concatLists (
      lib.mapAttrsToList (
        name:
        { settings, ... }@instance:
        let
          at = "services.paidia-remote.instances.${name}";
        in
        [
          {
            assertion = !(settings ? ticketSecretFile || settings ? previousTicketSecretFile);
            message = "${at}.settings: the secrets' files are options beside `settings` (${at}.ticketSecretFile), which give them to the unit's user.";
          }
          {
            assertion = !(settings ? controlSocket);
            message = "${at}.settings.controlSocket: the module sets it.";
          }
          {
            assertion = (settings.jail or "bubblewrap") == "bubblewrap";
            message = "${at}.settings.jail: a service runs its engines under bubblewrap alone.";
          }
          {
            assertion = settings ? origins;
            message = "${at}.settings.origins: name the origins of the pages that may connect, as `[ \"https://example.org\" ]`; `[ ]` serves no page.";
          }
          {
            assertion = instance.nginx == null || instance.ticketSecretFile == null || settings ? publicUrl;
            message = "${at}.settings.publicUrl: tickets need the URL the pages connect to through nginx (`wss://example.org${instance.nginx.path}`).";
          }
        ]
      ) cfg.instances
    );

    # The operator's command: `paidia-remote status`, `maintenance`, `drain`.
    environment.systemPackages = [ cfg.package ];
    # How many files the processes of one user may watch with `epoll`; a remote and its jails are one
    # user. The kernel's default is so low that a jail or a few use it up, and Node, the remote too,
    # aborts when it gets no more. A watch counts as memory of its jail, at least 128 bytes, so this many
    # are more than a unit of 238 GiB can hold; a larger one says at its start what to set
    # (docs/remote.md, "What the jails share").
    boot.kernel.sysctl."fs.epoll.max_user_watches" = lib.mkDefault 2000000000;

    # What each instance runs with, to look at; its unit names the file in the store.
    environment.etc = lib.mapAttrs' (
      name: instance: lib.nameValuePair "paidia-remote/${name}.json" { source = fileOf name instance; }
    ) cfg.instances;

    systemd.services = lib.mapAttrs' (
      name: instance: lib.nameValuePair (unitOf name) (unit name instance)
    ) cfg.instances;

    services.nginx.virtualHosts = lib.mkMerge (
      lib.mapAttrsToList (
        _: instance:
        lib.mkIf (instance.nginx != null) {
          ${instance.nginx.virtualHost}.locations.${instance.nginx.path} = {
            proxyPass = "http://${instance.settings.listen}/";
            proxyWebsockets = true;
            extraConfig = ''
              # The remote reads no cookie, and the page's are not its business.
              proxy_set_header Cookie "";
              # The client's address, as the proxy saw it: never one the client sent.
              proxy_set_header X-Forwarded-For $remote_addr;
              proxy_buffering off;
              # The remote pings every 25 s; a quiet jail still has a live socket.
              proxy_read_timeout 120s;
              proxy_send_timeout 120s;
            '';
          };
        }
      ) cfg.instances
    );
  };
}
