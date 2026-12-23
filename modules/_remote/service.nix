# `services.paidia-remote`: the engine remote of a site as a systemd
# service (docs/plan.md D71, docs/remote.md). A function of the flake (`self`),
# imported by modules/remote.nix as `nixosModules.default`.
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
# The control socket (`paidia remote status | drain | resume`) is a Unix socket
# in the unit's runtime directory, /run/<unit name>/control.sock, mode 0600 in a
# 0700 directory the service's user owns (D93).
#
# `Delegate=memory pids cpu` with `DelegateSubgroup=supervisor` gives the
# supervisor the unit's cgroup to divide, with the three controllers its jails
# are limited by (packages/remote/cgroup.ts): it lives in the leaf
# `supervisor`, and each jail gets a cgroup beside it (cgroup v2 allows a
# cgroup that holds processes no children that share a controller).
# `DynamicUser` owns that subtree.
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

  # The limits file's fields and bounds, as packages/remote/limits.ts reads them: the remote
  # refuses an unknown key or a number out of its range at start, so the option refuses them
  # when the system is evaluated. A field left `null` keeps the remote's default.
  limit =
    type:
    mkOption {
      type = types.nullOr type;
      default = null;
    };
  count = limit types.ints.unsigned;
  positive = limit types.ints.positive;
  timer = limit (types.ints.between 0 2147483647);
  seconds = minimum: limit (types.ints.between minimum 2147483);
  jail = mkOption {
    type = types.submodule {
      options = {
        memoryMiB = limit (types.ints.between 1 8589934592);
        cpuSeconds = seconds 1;
        wallSeconds = seconds 0;
        idleSeconds = seconds 0;
        busyMs = timer;
        pids = limit (types.ints.between 8 4194304);
      };
    };
    default = { };
  };
  limitsOptions = {
    jails = positive;
    perClient = positive;
    perMinute = positive;
    queueMax = count;
    queueMs = timer;
    preauthPerAddress = positive;
    preauthTotal = positive;
    up = positive;
    down = positive;
    helloMs = timer;
    idleMs = timer;
    sessionMs = timer;
    pingMs = limit (types.ints.between 1000 2147483647);
    framesPerSecond = positive;
    backlogBytes = count;
    outputPerSecond = count;
    outputSeconds = positive;
    outputBurstBytes = count;
    monitorMs = limit (types.ints.between 10 250);
    caps = jail;
    defaults = jail;
    floors = jail;
    maintenanceRetrySeconds = limit (types.ints.between 0 999999);
  };
  # What is set: no null, and no jail group left empty.
  limits = lib.filterAttrs (_: value: value != { }) (
    lib.filterAttrsRecursive (_: value: value != null) cfg.limits
  );
  limitsFile = pkgs.writeText "paidia-remote-limits.json" (builtins.toJSON limits);
  # Every jail at its cap of processes and threads, and the supervisor's own (`SUPERVISOR_TASKS`
  # and `caps.pids` of packages/remote/server.ts): what `TasksMax=` must hold, so that a jail meets
  # its own limit first. Known when `limits.jails` is set; else the remote starts no more jails
  # than `TasksMax=` holds.
  tasksOf = jails: jails * (if cfg.limits.caps.pids == null then 128 else cfg.limits.caps.pids) + 64;
  unit = name: extraArgs: {
    description = "Paidia remote: engines in jails";
    wantedBy = [ "multi-user.target" ];
    after = [ "network.target" ];
    serviceConfig = {
      ExecStart = lib.escapeShellArgs (
        [
          "${cfg.package}/bin/paidia-remote"
        ]
        ++ map toString cfg.engines
        ++ [
          "--sandbox"
          "bubblewrap"
          "--listen"
          cfg.listen
          "--public-url"
          cfg.publicUrl
        ]
        ++ lib.concatMap (o: [
          "--origin"
          o
        ]) cfg.origins
        ++ lib.concatMap (p: [
          "--trusted-proxy"
          p
        ]) cfg.trustedProxies
        ++ lib.concatMap (m: [
          "--mount"
          m
        ]) cfg.mounts
        ++ lib.optionals (limits != { }) [
          "--limits-file"
          "${limitsFile}"
        ]
        ++ lib.optionals (cfg.ticketSecretFile != null) [
          "--ticket-secret-file"
          "%d/ticket-secret"
        ]
        ++ [
          "--control"
          "/run/${name}/control.sock"
        ]
        ++ lib.optional cfg.maintenance "--maintenance"
        ++ extraArgs
      );
      LoadCredential = lib.optional (
        cfg.ticketSecretFile != null
      ) "ticket-secret:${cfg.ticketSecretFile}";
      Restart = "on-failure";
      # SIGTERM drains: no new sessions, 4512 to the rest after a few seconds.
      TimeoutStopSec = 30;

      DynamicUser = true;
      # The control socket's directory: the service's user owns it, nobody else enters.
      RuntimeDirectory = name;
      RuntimeDirectoryMode = "0700";
      Delegate = "memory pids cpu";
      DelegateSubgroup = "supervisor";
      MemoryMax = cfg.memoryMax;
      MemoryHigh = "infinity";
      MemorySwapMax = 0;
      CPUWeight = cfg.cpuWeight;
      TasksMax = cfg.tasksMax;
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
      IPAddressAllow = cfg.allowFrom;
    };
  };
in
{
  options.services.paidia-remote = {
    enable = lib.mkEnableOption "the Paidia remote: engines of a site, run in jails";

    package = mkOption {
      type = types.package;
      default = self.packages.${pkgs.stdenv.hostPlatform.system}.remote;
      defaultText = lib.literalExpression "inputs.paidia.packages.\${system}.remote";
      description = "The remote (AGPL-3.0-or-later): `bin/paidia-remote`.";
    };

    engines = mkOption {
      type = types.listOf types.path;
      description = ''
        Directories of `<id>.<build>/` (`lib.mkRemoteEngines`, `paidia engines`).
        Several may be given, so that the old build stays while a site switches.
      '';
    };

    mounts = mkOption {
      type = types.nonEmptyListOf (types.strMatching "/.*");
      default = [ "/nix/store" ];
      example = [ "/nix/store" ];
      description = ''
        The host paths a jail may mount read-only from: an engine whose closure entry resolves
        anywhere else is refused at start. Each is an absolute path written plainly and no
        symlink, or the start fails naming it. A jail mounts only its own closure from them.
      '';
    };

    origins = mkOption {
      type = types.listOf types.str;
      example = [ "https://example.org" ];
      description = "The origins whose pages may open a connection: exact matches, never `*`.";
    };

    listen = mkOption {
      type = types.str;
      default = "127.0.0.1:8081";
      description = "Where the remote listens, `host:port`. Behind a proxy on this machine, loopback.";
    };

    publicUrl = mkOption {
      type = types.str;
      example = "wss://example.org/remote/";
      description = "The URL readers reach the remote at: a ticket's audience.";
    };

    trustedProxies = mkOption {
      type = types.listOf types.str;
      default = [
        "127.0.0.1/32"
        "::1/128"
      ];
      description = "CIDR ranges whose `X-Forwarded-For` is believed: the proxies in front.";
    };

    allowFrom = mkOption {
      type = types.listOf types.str;
      default = [ "localhost" ];
      description = ''
        `IPAddressAllow=`: the addresses the unit may talk to, everything else being denied.
        The proxy's address, as a peer of the listener.
      '';
    };

    ticketSecretFile = mkOption {
      type = types.nullOr types.path;
      default = null;
      description = ''
        A file holding the ticket secret: hex, at least 32 bytes (`openssl rand -hex 32`); the start fails otherwise. With it, a hello
        needs a ticket the site's backend signs; without, the remote is open to every
        page whose origin is listed. Loaded as a credential: the unit's user never sees the path.
      '';
    };

    limits = mkOption {
      type = types.submodule { options = limitsOptions; };
      default = { };
      example = {
        defaults.memoryMiB = 1024;
        caps.memoryMiB = 2048;
        floors.memoryMiB = 64;
        perClient = 4;
      };
      description = ''
        The remote's limits, written as its `--limits-file` (docs/remote.md); fields not
        given keep their defaults. `caps` is the most a jail may get, `floors` the least (a
        page may lower its limits down to them, never below; a floor above its cap fails the
        start). An unknown field, or a number out of its range, fails the evaluation.
      '';
    };

    maintenance = mkOption {
      type = types.bool;
      default = false;
      description = ''
        Start refusing new sessions (4503 `maintenance`); sessions that run finish. Setting
        it takes a restart; `paidia remote drain` and `resume` switch it at run time through
        the control socket, /run/paidia-remote/control.sock.
      '';
    };

    memoryMax = mkOption {
      type = types.str;
      default = "75%";
      description = "`MemoryMax=` of the unit: what the jails together may use. Admission is sized against it.";
    };

    cpuWeight = mkOption {
      type = types.int;
      default = 50;
      description = "`CPUWeight=` of the unit, against the machine's other services (default 100).";
    };

    tasksMax = mkOption {
      type = types.str;
      default =
        if cfg.limits.jails == null then "8192" else toString (lib.max 8192 (tasksOf cfg.limits.jails));
      defaultText = lib.literalMD "8192, or more when `limits.jails` times `limits.caps.pids` (128 by default) and the supervisor's 64 need it";
      description = ''
        `TasksMax=` of the unit: every jail's processes and threads together, and the
        supervisor's. With `limits.jails` set, a number below what they need fails the evaluation;
        unset, the remote starts no more jails than it holds.
      '';
    };

    extraInstances = mkOption {
      type = types.attrsOf (
        types.submodule {
          options = {
            listen = mkOption {
              type = types.str;
              description = "Where this instance listens, `host:port`.";
            };
            publicUrl = mkOption {
              type = types.str;
              description = "The URL readers reach this instance at.";
            };
            extraArgs = mkOption {
              type = types.listOf types.str;
              default = [ ];
              description = "More arguments for `paidia-remote`; a repeated flag overrides.";
            };
          };
        }
      );
      default = { };
      description = ''
        More instances of the same service (`paidia-remote-<name>`) with their own
        address: a second site on one machine, or a test of the unit's fence.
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

  config = lib.mkIf cfg.enable {
    assertions = [
      {
        assertion = cfg.ticketSecretFile == null || lib.hasPrefix "/" (toString cfg.ticketSecretFile);
        message = "services.paidia-remote.ticketSecretFile must be an absolute path, not a store path.";
      }
      {
        assertion = !(builtins.elem "*" cfg.origins);
        message = "services.paidia-remote.origins: list each origin; \"*\" is refused.";
      }
      {
        assertion =
          cfg.limits.jails == null
          || builtins.match "[0-9]+" cfg.tasksMax == null
          || lib.toInt cfg.tasksMax >= tasksOf cfg.limits.jails;
        message = "services.paidia-remote.tasksMax (${cfg.tasksMax}) is below what limits.jails jails at limits.caps.pids and the supervisor need (${
          toString (if cfg.limits.jails == null then 0 else tasksOf cfg.limits.jails)
        }).";
      }
    ];

    systemd.services = {
      paidia-remote = unit "paidia-remote" [ ];
    }
    // lib.mapAttrs' (
      name: instance:
      lib.nameValuePair "paidia-remote-${name}" (
        unit "paidia-remote-${name}" (
          [
            "--listen"
            instance.listen
            "--public-url"
            instance.publicUrl
          ]
          ++ instance.extraArgs
        )
      )
    ) cfg.extraInstances;

    services.nginx.virtualHosts = lib.mkIf (cfg.nginx != null) {
      ${cfg.nginx.virtualHost}.locations.${cfg.nginx.path} = {
        proxyPass = "http://${cfg.listen}/";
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
    };
  };
}
