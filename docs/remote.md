# Running a remote

For an operator who serves a site's engines (docs/plan.md D71): the machine that runs a
language package's workers when the reader's browser cannot. The wire is `docs/protocol.md`
§8; this is the machine's side. The language packages come from anywhere: a flake of their
own, a directory built by `paidia engines`. Nothing here names a language.

The page's side (the site names the remote in `configure({ remotes })`, a playground picks it with
`remote="name"`, the reader agrees before their code is sent, a playground marked `autorun` sends
the page's own text without asking) is in `docs/sandbox.md`, "Running on a remote"; below, what a
page may ask for. A page with marked playgrounds starts a session for each reader who scrolls to
one: size the limits for it. The page needs the remote's address in its `connect-src`
(`docs/hosts.md`, "A remote behind the proxy") and a `ticket` function that returns a fresh
ticket from the site's own server for each worker.

## What you are taking on

A remote runs code a stranger typed, on your machine. The jail makes that safe by stacking
fences, and none of them is a virtual machine: **every jail shares your kernel.** A bug in
the kernel's namespaces, cgroups, seccomp, Unix sockets, filesystems or any system call a
jail may still make can give a reader the whole machine. The filter shrinks that surface; it
does not remove it.

So:

- Run the remote on a machine that holds nothing else of value, or a virtual machine of its
  own, with no secrets, no credentials for other systems and no route to your private
  network. A machine you can wipe.
- Keep the kernel current. Most jail escapes in the world were kernel bugs, fixed in a point
  release.
- Do not start it on a host that runs other people's workloads without a VM between.
- gVisor, which puts a second kernel between a jail and yours, is planned (D71, S5) and not built.

## Requirements

- Linux with cgroups v2 (the unified hierarchy) and unprivileged user namespaces
  (`kernel.unprivileged_userns_clone` or `user.max_user_namespaces` not zero; Debian, Ubuntu
  24.04+ and others have an AppArmor rule to lift too). The jails use namespaces
  and nothing needs root.
- systemd, to delegate a cgroup to the service (`Delegate=`). Without it the remote can run
  as a plain command with `--cgroup <dir>` naming a directory it owns.
- Landlock (Linux 5.13 or later, `landlock` in the kernel's `lsm=` list), which NixOS and most
  distributions enable. Without it the remote says so once at start and the jails run without
  that fence (below).
- `vm.panic_on_oom` left at 0 (the default). A jail that runs out of memory is killed by its
  own cgroup; a machine set to panic on any out-of-memory kill goes down with it.
- Swap does not matter: each jail's cgroup has `memory.swap.max` at 0.

## With NixOS

```nix
{
  inputs.paidia.url = "github:paidia-dev/paidia";
  inputs.my-language.url = "…";   # a flake that builds a language package

  outputs = { nixpkgs, paidia, my-language, ... }: {
    nixosConfigurations.remote = nixpkgs.lib.nixosSystem {
      modules = [
        paidia.nixosModules.default
        ({ pkgs, ... }: {
          services.paidia-remote = {
            enable = true;
            engines = [
              (paidia.lib.mkRemoteEngines pkgs [
                my-language.packages.${pkgs.stdenv.hostPlatform.system}.default
              ])
            ];
            origins = [ "https://example.org" ];
            publicUrl = "wss://example.org/remote/";
            ticketSecretFile = "/var/lib/secrets/paidia-ticket";   # openssl rand -hex 32
            nginx.virtualHost = "example.org";
          };
        })
      ];
    };
  };
}
```

`engines` takes directories of `<id>.<build>/` from anywhere. `mkRemoteEngines` writes one
from built packages: a hosted worker runs the package's own browser build under Node, a native
one (`remote` of `lib.mkLanguage`, below) its own command. A package built otherwise writes its
own with `paidia engines` and lists its closure (`--closure`). Several directories may be
listed, so the old build stays while a site switches.

The module runs the service as a `DynamicUser` with no capabilities, a read-only system and a
private `/tmp`, `IPAddressDeny=any` (only `allowFrom` is reachable), `Delegate=` with
`DelegateSubgroup=supervisor`, and `MemoryMax`, `TasksMax` and `CPUWeight` for the jails
together (`memoryMax`, `tasksMax`, `cpuWeight`). `tasksMax` is 8192, or what `limits.jails` jails
at `limits.caps.pids` and the supervisor's 64 need when that is more; a lower one set with
`limits.jails` fails the evaluation. It leaves out the hardening that bubblewrap
cannot live with (`modules/_remote/service.nix` lists it); do not add it, and expect
`checks.remote-vm` to fail when you do. `nginx.virtualHost` adds the proxy location below.

Options: `listen` (default `127.0.0.1:8081`), `trustedProxies` (CIDRs whose `X-Forwarded-For`
is believed; loopback by default), `limits` (below), `mounts` (where a jail may mount its closure
from, below), `maintenance` (start refusing new sessions), `extraInstances` (more instances of the
service on other addresses).

## Without NixOS

`paidia serve` (the framework's CLI) is the built site and the remote on one port;
`paidia-remote` (`packages.remote`) is the remote alone. Both are the same program:

```sh
paidia-remote engines/ --sandbox bubblewrap --seccomp seccomp.bpf \
  --listen 127.0.0.1:8081 --origin https://example.org \
  --public-url wss://example.org/remote/ --ticket-secret-file ticket-secret \
  --trusted-proxy 127.0.0.1/32
```

It needs `bwrap` (bubblewrap 0.13 or later) and the seccomp filter (`packages.remote-seccomp`,
built from `packages/remote/jail/seccomp-gen.c` with libseccomp), and the Landlock launcher
(`--landlock <file>` or `PAIDIA_LANDLOCK`; `packages.remote-landlock`, or
`cc -O2 -static packages/remote/jail/landlock-exec.c -o landlock-exec`); without either it does not
start. On a kernel without Landlock it says so once at start and the jails run without it. Run it as an unprivileged
user whose cgroup it may divide: under systemd, a unit with `Delegate=memory pids cpu`,
`DelegateSubgroup=supervisor`, and no hardening that blocks namespaces (the list in
`modules/_remote/service.nix`). The command works out which cgroup is its own, moves itself
into a `supervisor` leaf, and makes `jail-<id>` siblings for the jails; before its first jail it
removes any `jail-*` left by a crashed predecessor.

`--sandbox unsafe-process` runs a plain process: it contains nothing, so it listens on
loopback only and is for developing against the wire. It takes no proxy: a request with
`X-Forwarded-For` or `Forwarded` is refused (403), and `--trusted-proxy` stops the start, because
a proxy on the same machine would make every client look like loopback. Its welcome states no
`memoryMiB` or `cpuSeconds`, as nothing enforces them.

No check runs a remote outside NixOS: `checks.remote-vm` (below) starts the NixOS module. The
commands and the unit above follow what the module sets, untested on other distributions.

## Native engines

An engine need not be a package's browser code run under Node. A package whose worker declares
`remote` (docs/guide.md §7) brings a command of its own: a compiler or interpreter and the reader's program
(`paidia worker exec`), a language server (`paidia worker lsp`), or any program that speaks the
protocol on stdio. `lib.mkLanguage`'s `remote` writes the entry, `lib.mkRemoteEngines` and `paidia
engines --native <entries.json>` put it in the engines directory, and the jail binds the entry's
`closure` read-only and nothing else. The remote refuses at start an engine whose closure entry is not `/nix/store/<hash>-<name>`, is a symlink that resolves anywhere but directly under the operator's store directory (`/nix/store`, itself resolved, so a store behind a symlink holds), or resolves outside the mount list (below).

Nothing changes for the operator but what the closure holds, and what to expect of it:

- **The program is the reader's.** `worker exec` starts it as a child of the worker, in the same
  jail: the same empty network, the same seccomp filter, the same cgroup. A fork bomb, a memory
  hog or a busy loop ends the session with the same word (`processes`, `memory`, `time`); a
  program that prints without end is stopped by the worker at 256 KiB, the session lives.
- **Size the limits for the toolchain.** A compiler or a prover needs memory and CPU a hosted worker does not:
  an entry's `limits` ask for what it needs (the operator's caps still win), `startMs` gives a cold
  start its own patience.
- **Native code is why the jail matters.** Never run an engine without it: `--sandbox
  unsafe-process` stays loopback-only, behind a ticket secret and a `Host` check, for tests.

## The proxy

Put TLS and a rate-limited front in front. The remote reads `Origin`, a ticket if you require
one, and `X-Forwarded-For`. A proxy must:

- upgrade WebSockets (`Upgrade` and `Connection`), with `HTTP/1.1` upstream;
- **drop `Cookie`**: the remote reads none, and the site's must not reach it;
- set `X-Forwarded-For` to the client's address as the proxy saw it, never one the client sent
  (a remote believes it only from `--trusted-proxy`);
- not buffer, and keep a read timeout above the remote's 25 s ping.

The rules for nginx and Caddy are in `docs/hosts.md`. The module's `nginx.virtualHost` writes
the nginx ones.

## What a jail is

One per connection, made for the session and gone with it. bubblewrap makes:

- every namespace: user, mount, PID, network, IPC, UTS, cgroup. The network namespace is
  empty, with only a loopback;
- `--disable-userns`: the jail cannot make a namespace of its own;
- a root that is a read-only tmpfs holding the worker's closure (the store paths it needs),
  the build's directory, a fresh `/proc` and `/dev`, and two small tmpfs mounts, `/work` and
  `/tmp`, whose pages count against the memory limit. Nothing of the host's `/etc`, home,
  sockets or other store paths is there;
- no capabilities, `no_new_privs`, a session of its own, and `--die-with-parent`.

**The mount list** is yours: `mounts` of the module, `--mount <path>` (repeated) of
`paidia-remote`, `mounts` of `serveEngines()`. It names the host paths a jail may mount read-only
from, `/nix/store` by default. An engine whose closure entry resolves anywhere else is refused at
start, naming the entry, so a list narrowed to the toolchains you vetted refuses every other
engine. Each entry is an absolute path written plainly (no `.`, `..`, doubled or trailing `/`),
holds no NUL, is not `/`, and is no symlink nor passes through one: a link planted where an entry
points (say to `/`) stops the start. A jail still mounts only its own closure from the list,
never the whole of it, and the build's directory, which you name in `engines`.

Then, where the kernel has Landlock, the jail's first program (`landlock-exec`, run by
bubblewrap once the mounts are made, since a Landlock domain may not change them) gives the jail a
ruleset before it becomes the worker's command: read and execute under each path it mounts from
the mount list and the build's directory, read, write, create and execute in `/work` and `/tmp`,
read, write and device ioctls in `/dev`, read in `/proc`, and nothing anywhere else. It handles
every file-system right the kernel's Landlock ABI knows (1 to 9) and leaves out what an older
kernel lacks; it also refuses TCP (ABI 4) and UDP (ABI 10), and signals and abstract Unix sockets
outside the jail (ABI 6). Landlock holds where the mounts would not: the jail cannot write its own `/proc`
files (`/proc/self/comm`, `/proc/self/attr`), list its root and store directory, or signal its
first process, and should a bug undo a mount, the ruleset still names the same paths. On a kernel
without Landlock (the call fails with `ENOSYS` or `EOPNOTSUPP`) the remote says so once at start
(`Landlock is off: this kernel has none; …`) and everything else in this section holds as written.
A host that refuses Landlock's calls some other way (a systemd unit with
`SystemCallFilter=~@sandbox`, say) stops the start: the launcher prints the error.

Then a seccomp filter (`seccomp-gen.c`) that allows what Node, WebAssembly and native
compilers use and refuses the rest: namespaces (`unshare`, `setns`, `clone` with namespace
flags, `clone3`), `mount` and its relatives, `ptrace`, `bpf`, `perf_event_open`,
`io_uring`, `keyctl`, `reboot`, module and kexec calls, Landlock's own calls, and every socket
family except `AF_UNIX`. bubblewrap loads it last; with Landlock, the launcher loads the same
filter right after its ruleset, so the worker's command starts under both. Then a cgroup per jail
that the supervisor owns (the jail cannot write it).

## Limits

An engine may ask for less than the operator's caps (`remote.json`); what it does not ask
gets the defaults. Its `pids` is what it needs: a need above `caps.pids` refuses the session
(4507 `processes`) before a jail starts, since fewer would fail inside it, and the start says so
once for each such engine. All are enforced from outside the jail. A jail that crosses one, other
than disk and open files, is ended, and the page is told which: close code 4507 with the word
`memory`, `cpu`, `processes`, `output`, `time` or `idle` (`busyMs` and the wall clock are both
`time`). Disk and open files end nothing: a write or an open past them fails inside the jail,
and the session goes on.

| Limit | Default | Cap | How |
|---|---|---|---|
| memory | 512 MiB | 4 GiB | `memory.max`, no swap, `memory.oom.group`; includes `/work` and `/tmp` |
| CPU | 300 s | 3600 s | the cgroup's usage, read every `monitorMs` (250 ms); one CPU at a time (`cpu.max`) |
| `busyMs` | 60 s | 600 s | the jail uses over half a CPU that long and sends no frame; on a host short of CPUs, it runs or waits for one all that time and has used `busyMs` of CPU time |
| processes | 128 | 128 | `pids.max`, threads included; bubblewrap's monitor and init count |
| disk | `/work` 64 MiB, `/tmp` 16 MiB, one file 64 MiB | | tmpfs sizes, `RLIMIT_FSIZE` |
| open files | 256 | | `RLIMIT_NOFILE` |
| output | 1 MiB/s for 5 s, or 32 MiB in one second | | counted at the supervisor |
| wall clock | 30 min | 2 h | per session |
| idle | 10 min | 1 h | no frame either way; also `idleMs` of the remote, if shorter |

### What a page may ask for

A page may also place only some roles of a package on this remote (`roles: ["lsp"]` in the
page's `configure({ remotes })`, `docs/sandbox.md`): the remote sees one hello per worker, as
always, so nothing on this side changes. A worker for the language server connects when the reader
agrees to send their code there for checking, which can be before they run anything.

A page (wire `paidia-remote.2`; in `configure({ remotes: { run: { limits } } })`, keys `memoryMiB`, `cpuSeconds`, `wallSeconds`, `idleSeconds`) may lower a jail's memory, CPU seconds, wall clock and idle
time, never raise one, and never below the operator's floor. Each limit is
`max(floor, min(page, engine, cap))`: the page's request, what the engine asks for (else the
default), the cap above, the floor below. `limits.floors` is the least a jail gets, whatever
anyone asks:

```nix
services.paidia-remote.limits = {
  caps.memoryMiB = 2048;
  floors = { memoryMiB = 64; cpuSeconds = 2; wallSeconds = 10; };
};
```

A floor above its cap fails the start, naming it, and so does a floor of `wallSeconds` or
`idleSeconds` above the remote's `sessionMs` or `idleMs`, which end a session first. The
welcome tells the page what applies
(`memoryMiB`, `cpuSeconds`, `sessionMs`, `idleMs`). A page on wire `.1` asks for nothing and
gets what the engine does.

Admission is one decision per hello: `jails` at once (default the lesser of twice the CPU
count and the memory over 512 MiB, never more than `MemoryMax` allows, and no more than
`TasksMax` holds at `caps.pids` each beside the supervisor's 64), and the memory the
running jails apply for (their `memoryMiB`, after the engine's request, the page's and the caps)
at most `jails` times `defaults.memoryMiB`: a jail that asks for two defaults takes two places,
and a hello that would not fit waits in the queue, in order. A jail above the whole budget runs
alone. If you set `jails` or `defaults.memoryMiB` higher than `MemoryMax` holds, the sum can
exceed it, and then the unit's limit, not the jail's, ends a process. A `jails` whose jails at
`caps.pids` and the supervisor's 64 tasks are more than `TasksMax` stops the start, naming both:
the unit's limit would fail a jail's process with no word for the page. `perClient` 8 and
`perMinute` 30 per address, a queue of 16 that waits at most 20 s (the page is told its place),
and sockets before their hello capped per address and in all. Set any of them in `limits`
(NixOS) or `--limits-file`: the fields of `RemoteLimits` in `packages/remote/server.ts`, with
`caps`, `defaults` and `floors` as partial objects. Each is a whole number. The least of
`jails`, `perClient`, `perMinute`, `preauthPerAddress`, `preauthTotal`, `up`, `down`,
`framesPerSecond`, `outputSeconds` and a jail's `memoryMiB` and `cpuSeconds` is 1, of `pingMs`
1000, of `monitorMs` 10, of a jail's `pids` 8; the rest (`queueMax`, `queueMs`, `helloMs`,
`idleMs`, `sessionMs`, `backlogBytes`, `outputPerSecond`, `outputBurstBytes`,
`maintenanceRetrySeconds` and a jail's `wallSeconds`, `idleSeconds` and `busyMs`) take 0. The
most: a timer holds up to 2^31 - 1 ms, a jail's `cpuSeconds`, `wallSeconds` and `idleSeconds` up
to 2147483, `monitorMs` 250, `memoryMiB` 2^33, `pids` 2^22 (what a cgroup's `pids.max` takes).
The reasons are in `packages/remote/limits.ts`.
A key the remote does not know, or a number out of its range, stops the start before a socket
opens, naming the file and the key (`limits.json: perCleint: unexpected key`); a file that is
not JSON is named and not quoted. The NixOS option refuses the same when the system is
evaluated.

## Maintenance

To take a remote out of service without cutting readers off, turn maintenance on: new
sessions are refused with close 4503 `maintenance; retry=30` (`maintenanceRetrySeconds` in
`limits`) and `GET /info` says `"maintenance": true`, while the sessions that run finish. The
page tells its reader and, where the package has a browser variant, uses it.

- At run time, `paidia remote drain` (on), `resume` (off) and `status` talk to the **control
  socket**, a Unix socket in the service's runtime directory (`/run/paidia-remote/control.sock`
  under the module; `--socket <path>` or `PAIDIA_REMOTE_SOCKET` names another). It is made with
  mode 0600 in a directory only the service's user may enter, so only that user (and root) can
  use it. It answers one line of JSON per request, `{"command":"status"|"drain"|"resume"}`;
  nothing else is reachable through it.
- At start, `maintenance = true` in the module (a restart), or `--maintenance`.
- The socket's path is `--control <socket>` of `paidia-remote` and of `paidia serve --engines`;
  without it there is no control socket.

Draining a machine for a deploy is `paidia remote drain`, waiting until `status` shows no
sessions, then stopping the service. Stopping does what the unit's `TimeoutStopSec` allows:
SIGTERM turns maintenance on, waits a few seconds and closes the sessions left with 4512.

## What a jail cannot do, and what tests it

`checks.remote-vm` starts two NixOS machines, `server` running the module behind nginx and
`client` as a reader. It needs `kvm` and fails loudly without. It runs a worker that tries
to get out, through the proxy, and fails unless every attempt is refused and nothing is left.
The attempts: gaining capabilities or privileges; reading the host's files, `/proc/1/root`,
the supervisor's process, the store beyond the closure, the supervisor's environment and open
file descriptors, the cgroup files; seeing another process; writing outside `/work` and
`/tmp`; following a symlink out; a socket to the outside, to the supervisor's port, to an
abstract Unix socket, or to DNS; seeing a network interface; 23 system
calls the filter refuses; and what Landlock alone refuses on the machine's kernel (writing
`/proc/self/comm`, listing `/` and the store, signalling the jail's first process, Landlock's
calls), while `/work`, `/tmp`, `/dev/null`
and `/proc` still work. The launcher run on the machine itself refuses a host file outside its
rules and, under the jail's filter, reports Landlock's refused call instead of "no Landlock"; the
second instance, with sockets let through and a launcher that answers ABI 0, says once that
Landlock is off and still keeps the network out. The start refuses a mount list entry that is a planted symlink to `/`, a list that
lacks an engine's closure, and a limits file with an unknown key, a negative number or a string. It also ends each limit (memory, a fork bomb, output, busy), checks
that two sessions share nothing, that the queue admits in order, that nothing outlives a
session, and that killing the supervisor leaves no process and no cgroup. It also checks that a
page lowers its limits and cannot raise them or go below the floor, and that a drain refuses a
new session (4503) while `resume` takes sessions again. A second instance
with a filter that allows sockets shows that the empty namespace and `IPAddressDeny=` hold
without it.

A native engine joins them: `worker exec` runs the reader's code as a program, here the hostile
worker's probes in program mode, so every attempt above is made by a child of the worker, and each
must fail the same way. The memory, process and busy limits end that session with their words,
a program that floods its output is cut by the worker with the session alive, and nothing is left
afterwards. The native template (the λ-calculus tool, a checker and a runner) runs through nginx too.

The check uses the framework's echo fixture and test packages, not a language, so a language
package's own checks decide that it runs hosted (`paidia check <dir> --engines`, and
`startPackage(dir, { remote })` for the checks it writes itself, with `startEngineServer` of
`@paidia/remote/testing`).

## Running it well

- **Logs** are one line per session: package, build, worker, time, CPU, peak memory, bytes each way,
  how it ended (the close code and reason: a word of the list, or the page's own reason cut to 64
  characters when the page closed first) and what the process wrote to stderr (up to 4 KiB, which
  can quote a reader's program, so treat the log as holding reader text). Never an address, a
  ticket, a session id or a message of the page. `GET /info` says what the remote serves.
- **Updates.** `paidia remote drain` first (above); `systemctl stop` then drains: no new
  sessions, then 4512 to the rest after a few seconds. A new build of an engine is a new directory; list both while pages that name the old
  build exist.
- **The ticket secret** signs what the site's backend hands a page. The file holds hex, at least
  32 bytes (`openssl rand -hex 32`), and one newline at most; anything else (base64, a `0x`
  prefix, a short key) stops the start, naming the file and quoting none of it, and the remote
  refuses a secret under 16 bytes however it is given. Rotate it by changing the
  file and restarting; a ticket's `aud` is `publicUrl`, so one remote's tickets do not open another.
- **Without tickets** any page whose origin is listed may use the remote, so anyone can, by
  sending that `Origin` from a script. Require tickets when the machine's CPU is worth taking.
- **Watch** the machine's memory, `pids.events` of the unit, and the kernel's security
  announcements.
