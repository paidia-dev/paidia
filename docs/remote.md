# Running a remote

For an operator. A *remote* is a server of yours that runs a site's languages when the reader's browser cannot. A page connects to it
over a WebSocket, and each reader's program runs there in a *jail*: a process that sees nothing of the machine but its own language. A
language, built so that a remote can run it, is an *engine*.

| You want to | Go to |
|---|---|
| see it work, on your own machine | [Try it on your machine](#try-it-on-your-machine) |
| know the risk before you open it to readers | [What you are taking on](#what-you-are-taking-on) |
| set up a server | [What the machine needs](#what-the-machine-needs), then [On NixOS](#on-nixos) or [On another Linux](#on-another-linux) |
| connect your site to it | [The proxy](#the-proxy), [The page](#the-page), [Tickets](#tickets) |
| find out why it is slow, full or refuses | [When it is slow, full or refuses](#when-it-is-slow-full-or-refuses) |
| deploy, watch and stop it | [Running it well](#running-it-well), [Watching and stopping](#watching-and-stopping) |
| look something up | [Settings](#settings), [Commands](#commands), [Limits](#limits), [The log](#the-log), [What a jail is](#what-a-jail-is) |

What a reader sees, and what they agree to before their code is sent, is in [sandbox.md](sandbox.md#running-on-a-remote). The messages
on the wire are in [protocol.md](protocol.md#8-the-wire-to-a-remote).

## Try it on your machine

One command serves a built site and its engines, and gives the site's pages their tickets. `paidia` is the command of `@paidia/core`,
`paidia-remote` that of `@paidia/remote`:

```sh
paidia engines my-language engines        # a built language package, written as an engine
paidia-remote engines --site dist --jail unsafe-process
```

It prints `site http://127.0.0.1:8081/remote/enter?key=…`. Open that address: its key gives your browser a cookie and leads on to the
site. In the site's script, name the remote:

```js
configure({ remotes: { run: { url: "/remote/", ticket: "/remote/ticket" } } });
```

A playground with `remote="run"` now runs there. Ctrl-C stops the remote once the sessions have finished, or after `stopSeconds`. A second
Ctrl-C ends them at once.

**`--jail unsafe-process` holds nothing: an engine is a plain process with your rights.** It is for trying alone, and needs no Nix and no Linux. With a
jail, leave the option out.

### Details of the try-out

- **The ticket.** `GET /remote/ticket` returns one, as your backend will later, but only to a browser with the cookie. Reaching the port
  is not enough, since every account and program of the machine can.
- **The cookie.** A browser sends it to every port of the machine. So open no page of somebody else's from another port in it
  meanwhile.
- **It listens on loopback only and takes no proxy.** A connection with `X-Forwarded-For` or `Forwarded`, or with a `Host` that is not this
  machine, is refused (403). So is such a request for the site's files or a ticket. Only `/remote/info` answers it too: the version, the
  engines and where the source is.
- **For a program that starts it.** It wants a ticket of everyone, and prints the secret that signs them (`listening <url>`, then
  `secret <hex>`). With `--stop-on-stdin-close` it ends when that program does.
- **No limits on memory and CPU time.** Its welcome states no `memoryMiB` or `cpuSeconds`, as nothing enforces them.
- **What may run on.** What its engines started ends with their session, and with the remote. Only a jail holds the rest, each with your
  rights: a program that leaves its session on purpose (`setsid`), and a busy engine whose remote was killed with a signal it cannot answer
  (`kill -9`).
- **What may stay behind.** A remote killed so also leaves its folders (`paidia-jail-*`, `paidia-args-*`) in the system's temporary
  directory. On Linux the next remote that starts as the same user takes away those it can prove to be of a process that is gone. The rest,
  such as those from before a restart of the machine, it leaves to what cleans that directory (systemd-tmpfiles).

## What you are taking on

A remote runs code that a stranger typed, on your machine. The jail makes that safe by stacking fences, and none of them is a virtual
machine: **every jail shares your kernel.** A bug in the kernel's namespaces, cgroups, seccomp, Unix sockets, filesystems or any system call
a jail may still make can give a reader the whole machine. The filter shrinks that surface; it does not remove it.

So:

- Run the remote on a machine that holds nothing else of value, or a virtual machine of its own, with no secrets, no credentials for other
  systems and no route to your private network. A machine you can wipe.
- Keep the kernel current. Most jail escapes in the world were kernel bugs, fixed in a point release.
- Do not start it on a host that runs other people's workloads without a VM between.
- gVisor, which puts a second kernel between a jail and yours, is planned and not built.

## What the machine needs

- **Linux with cgroups v2** (the unified hierarchy) **and unprivileged user namespaces:** `kernel.unprivileged_userns_clone` or
  `user.max_user_namespaces` not zero. The jails use namespaces, and nothing needs root.
- **No AppArmor rule against such namespaces.** Ubuntu 24.04 and later have one, and other distributions may. With it the start ends with
  `no jail starts on this machine`, and the message names the rule and the command that lifts it until the machine restarts.
  `sysctl kernel.apparmor_restrict_unprivileged_userns` says 1 where the rule is on; with 0 or an unknown key there is nothing to do.
  Lift it for good as root:

  ```sh
  echo 'kernel.apparmor_restrict_unprivileged_userns = 0' > /etc/sysctl.d/60-paidia-remote.conf
  sysctl --system
  ```

  This lifts it for every program on the machine, not for the remote alone.
- **Nix**, on any distribution. A jail holds the store paths that its engine lists and nothing else of the machine, so an engine is built
  with Nix and lies in the server's own `/nix/store`. Without Nix a remote can try engines (`--jail unsafe-process`) and serve none.
- **systemd**, to delegate a cgroup to the service (`Delegate=`). Without it the remote can run as a plain command, with `--cgroup <dir>`
  naming a directory it owns.
- **`fs.epoll.max_user_watches` raised,** or the engines of one reader can end the remote ([What the jails share](#what-the-jails-share)).
  The NixOS module does it. Elsewhere the remote says at its start how much it needs.
- **`vm.panic_on_oom` left at 0** (the default). A jail that runs out of memory is killed by its own cgroup. A machine set to panic on
  any out-of-memory kill goes down with it.
- **Landlock,** if you can: Linux 5.13 or later, with `landlock` in the kernel's `lsm=` list, which NixOS and most distributions enable. Without it the
  remote says so once at its start, and the jails run without [that fence](#landlock).

Swap does not matter: each jail's cgroup has `memory.swap.max` at 0.

## On NixOS

```nix
{
  inputs.paidia.url = "github:paidia-dev/paidia";
  inputs.my-language.url = "…";   # a flake that builds a language package

  outputs = { nixpkgs, paidia, my-language, ... }: {
    nixosConfigurations.remote = nixpkgs.lib.nixosSystem {
      modules = [
        paidia.nixosModules.default
        ({ pkgs, ... }: {
          services.paidia-remote.instances.main = {
            settings = {
              engines = [
                (paidia.lib.mkRemoteEngines pkgs [
                  my-language.packages.${pkgs.stdenv.hostPlatform.system}.default
                ])
              ];
              origins = [ "https://example.org" ];
              publicUrl = "wss://example.org/remote/";
              limits.sessionsPerClient = 4;
            };
            ticketSecretFile = "/var/lib/secrets/paidia-ticket";   # openssl rand -hex 32
            nginx.virtualHost = "example.org";
          };
        })
      ];
    };
  };
}
```

**`settings` is the remote's settings file** ([Settings](#settings)), key for key.

- The build checks it with the program itself. A misspelt key, a number out of its range or tickets without `publicUrl` fail there and not
  on the machine.
- You must say `origins`: `[ ]` serves no page.
- `trustedProxies` are by default this machine's own addresses, for the proxy in front.
- The file is at `/etc/paidia-remote/<name>.json` to look at.
- The secrets' files are options beside `settings` (`ticketSecretFile`, `previousTicketSecretFile`), because systemd hands them to the unit's
  user. The control socket is the module's.

**`engines` takes directories of `<id>.<build>/` from anywhere.** `mkRemoteEngines` writes one from built packages. A package that has only
its browser build runs that under Node. A [native engine](#native-engines) runs its own command. You may list several directories, so the old
build stays while a site switches.

A package built otherwise writes its own with `paidia engines`, and lists its closure (`--closure`). That command refuses a package with a
link that leads out of the package's directory, other than straight to a path of `/nix/store`. It would copy a file of yours into the engine,
which every session of that engine can read.

**A site built with [`--compact`](hosts.md#the-size-of-a-site)** has each language in another form, which is another build of it to the remote. Make the
engines of the same form: `paidia engines --compact`, or in Nix `mkRemoteEngines pkgs (map (paidia.lib.compactPackage pkgs) [ … ])`. The flake
module's `languagePackages` have it already.

**An instance is whole.** Each `instances.<name>` is a unit of its own, `paidia-remote-<name>`, with its own engines, origins, secret and
limits. A second site on the machine is a second instance, on another `settings.listen`. The options beside `settings` are the unit's:

| Option | Default | What it is |
|---|---|---|
| `memoryMax` | 75 % of the machine, divided by the number of instances | `MemoryMax=`, for all its jails together |
| `tasksMax` | 8192, or what `limits.jails` jails at `limits.defaults.pids` and the remote's 64 need | `TasksMax=`, for all its jails together |
| `cpuWeight` | 50 | `CPUWeight=`, against the machine's other services (100) |
| `allowFrom` | `localhost` | `IPAddressAllow=`: the proxy's address; everything else is denied |
| `nginx.virtualHost`, `nginx.path` | none, `/remote/` | adds the proxy's location to that host of nginx |

**What else the module does.** It raises `fs.epoll.max_user_watches` for the machine ([What the jails share](#what-the-jails-share)). It runs the
service as a `DynamicUser` with no capabilities, a read-only system, a private `/tmp`, `IPAddressDeny=any`, and `Delegate=` with
`DelegateSubgroup=supervisor`. `paidia-remote` is on the machine's path.

It leaves out the hardening that bubblewrap cannot live with, which
[service.nix](https://github.com/paidia-dev/paidia/blob/main/modules/_remote/service.nix) lists. Do not add it, and expect
`checks.remote-vm` to fail when you do.

## On another Linux

For Debian, Ubuntu and others with systemd 254 or later. The steps below follow what the NixOS module sets. No check of the framework runs them on another distribution:
`checks.remote-vm` starts the module.

1. **Install Nix** on the server, with flakes turned on, and check [what the machine needs](#what-the-machine-needs).
2. **Say which engines you want,** in a flake of your own:

   ```nix
   {
     inputs.paidia.url = "github:paidia-dev/paidia";
     inputs.nixpkgs.follows = "paidia/nixpkgs";
     inputs.my-language.url = "…";   # a flake that builds a language package

     outputs = { nixpkgs, paidia, my-language, ... }: {
       packages.x86_64-linux.engines = paidia.lib.mkRemoteEngines nixpkgs.legacyPackages.x86_64-linux [
         my-language.packages.x86_64-linux.default
       ];
     };
   }
   ```

3. **Build the engines and the remote on the server,** as root. Each link also keeps what it names from Nix's garbage collection:

   ```sh
   mkdir -p /srv/paidia /etc/paidia-remote
   nix build /path/to/your-flake#engines --out-link /srv/paidia/engines
   nix build github:paidia-dev/paidia#remote --out-link /srv/paidia/remote
   ln -s /srv/paidia/remote/bin/paidia-remote /usr/local/bin/     # the command, on root's path
   ```

   You can also build on another machine of the same kind. There, leave out `--out-link` and take the paths that `--print-out-paths`
   prints. Copy both to the server, and make the same links there:

   ```sh
   nix copy --to ssh://root@<server> <path of the engines> <path of the remote>

   # On the server, after the mkdir above, and before the ln:
   nix build <path of the engines> --out-link /srv/paidia/engines
   nix build <path of the remote> --out-link /srv/paidia/remote
   ```

4. **Make the ticket secret,** which your site's backend needs too ([Tickets](#tickets)):

   ```sh
   (umask 077; openssl rand -hex 32 > /etc/paidia-remote/ticket-secret)
   ```

5. **Write the settings** as `/etc/paidia-remote/main.json` ([Settings](#settings)):

```json
{
  "engines": ["/srv/paidia/engines"],
  "origins": ["https://example.org"],
  "publicUrl": "wss://example.org/remote/",
  "ticketSecretFile": "/run/credentials/paidia-remote-main.service/ticket-secret",
  "trustedProxies": ["127.0.0.1/32"],
  "controlSocket": "/run/paidia-remote/main/control.sock",
  "limits": { "sessionsPerClient": 4 }
}
```

   `paidia-remote --config /etc/paidia-remote/main.json --check-config` says what is wrong in it, and ends.

6. **Write the unit** as `/etc/systemd/system/paidia-remote-main.service`:

   ```ini
   [Unit]
   Description=Paidia remote main: engines in jails
   After=network.target

   [Service]
   Type=notify
   NotifyAccess=all
   ExecStart=/srv/paidia/remote/bin/paidia-remote --config /etc/paidia-remote/main.json
   LoadCredential=ticket-secret:/etc/paidia-remote/ticket-secret
   Restart=on-failure
   KillMode=mixed
   TimeoutStopSec=15

   DynamicUser=yes
   RuntimeDirectory=paidia-remote/main
   RuntimeDirectoryMode=0700
   Delegate=memory pids cpu
   DelegateSubgroup=supervisor
   MemoryMax=75%
   MemorySwapMax=0
   TasksMax=8192
   CPUWeight=50
   LimitNOFILE=65536

   CapabilityBoundingSet=
   NoNewPrivileges=yes
   ProtectSystem=strict
   ProtectHome=yes
   PrivateTmp=yes
   UMask=0077
   LockPersonality=yes
   RestrictRealtime=yes
   RestrictSUIDSGID=yes
   SystemCallArchitectures=native
   RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6 AF_NETLINK
   IPAddressDeny=any
   IPAddressAllow=localhost

   [Install]
   WantedBy=multi-user.target
   ```

7. **Start it, and read its first lines:**

   ```sh
   systemctl daemon-reload
   systemctl enable --now paidia-remote-main
   journalctl -u paidia-remote-main     # a "start" line, and a "warning" for what is missing
   curl http://127.0.0.1:8081/info      # the version and the engines
   ```

   The unit is up once the remote listens, which is after a first jail has started. A warning about `fs.epoll.max_user_watches` comes with the
   command that raises it: write the value into `/etc/sysctl.d/` too, so that it holds after a restart of the machine.
8. **Put the proxy in front** ([The proxy](#the-proxy)), and connect the page ([The page](#the-page)).

### Why the unit is so

- **`KillMode=mixed`:** otherwise a stop signals the jails too, and their readers are not told.
- **`TimeoutStopSec=`** is above `stopSeconds`, 5 by default.
- **`MemoryMax=` and `TasksMax=`:** what they leave beside the remote is what the jails may be promised. Without `MemoryMax=` that is the
  whole machine's memory.
- **`Type=notify` and `NotifyAccess=all`:** the remote sends the word that it is ready with `systemd-notify`.
- **Add no hardening that blocks namespaces.** The list is in
  [service.nix](https://github.com/paidia-dev/paidia/blob/main/modules/_remote/service.nix).

**Cgroups.** The command works out which cgroup is its own, moves itself into a `supervisor` leaf, and makes `jail-<id>` siblings for the
jails. Before its first jail it removes any `jail-*` left by a crashed predecessor. So give each remote a `cgroup` of its own, and a `controlSocket`,
by which a second start sees that the first one runs.

### Without the flake's package

`paidia-remote` is also the npm package `@paidia/remote`. Three things that `packages.remote` of the flake brings are then yours to provide, and
without one the remote does not start:

- `bwrap` (bubblewrap 0.13 or later);
- the seccomp filter: `packages.remote-seccomp`, built from
  [seccomp-gen.c](https://github.com/paidia-dev/paidia/blob/main/packages/remote/jail/seccomp-gen.c) with libseccomp;
- the Landlock launcher: `packages.remote-landlock`, or `cc -O2 -static landlock-exec.c -o landlock-exec` with
  [landlock-exec.c](https://github.com/paidia-dev/paidia/blob/main/packages/remote/jail/landlock-exec.c).

Run it as an unprivileged user whose cgroup it may divide. The directories in `engines` may be anywhere. The closures that their engines list must
be in the machine's store.

### What the start does

It checks the settings, takes the control socket, reads the engines, works out the limits, starts one jail with a command that ends at once, and only
then opens the port. What fails is one message and exit 1:

- an engine that is not its build, or whose command is neither in its closure nor in its own directory;
- a machine where no jail starts (`no jail starts on this machine (exit 1): bwrap: …`): the message says what bubblewrap said, and names
  AppArmor's rule where that is on. The rest is in [what the machine needs](#what-the-machine-needs);
- a directory in `engines` that holds no engine. One that holds other things beside engines gets a `warning` that names them.

Where another remote answers on the control socket, it ends there, and the sessions of the other go on. Without `controlSocket` it finds the
port taken only after it ended the jails in its `cgroup`. To try a settings file beside a remote that runs, use `--check-config`.

## The proxy

Put TLS and a rate-limited front in front. The rules for nginx and Caddy, ready to copy, are in [hosts.md](hosts.md#a-remote-behind-the-proxy). The NixOS module's
`nginx.virtualHost` writes the nginx ones. A proxy must:

- upgrade WebSockets (`Upgrade` and `Connection`), with `HTTP/1.1` upstream;
- **drop `Cookie`**: the remote reads none, and the site's must not reach it;
- set `X-Forwarded-For` to the client's address as the proxy saw it, never one the client sent;
- not buffer, and keep a read timeout above the remote's 25 s ping.

The remote believes `X-Forwarded-For` only from `trustedProxies`. Without your proxy in that list, all who come through it count as one reader,
and the log has a `warning` that says so.

## The page

The site needs four things:

1. **The remote's name and address,** in the site's own script, with the path at which your backend answers with a fresh
   [ticket](#tickets):

   ```js
   configure({ remotes: { run: { url: "/remote/", ticket: "/ticket" } } });
   ```

   A remote on another origin is named whole (`wss://run.example.org/remote/`), and a backend there is asked by a function of yours
   ([sandbox.md](sandbox.md#running-on-a-remote)).

2. **`remote="run"`** on each playground that is to run there.
3. **The address in the page's policy** (`connect-src`), if the remote is on another origin than the site
   ([hosts.md](hosts.md#a-remote-behind-the-proxy)).
4. **The build that the remote holds.** A page names the exact build it wants ([Running it well](#running-it-well)).

The reader agrees before their code is sent, and each playground's text comes once they turn to it
([sandbox.md](sandbox.md#how-the-reader-agrees)). A playground marked `autorun` sends the page's own text without asking. A page
with such playgrounds starts a session for each reader who scrolls to one, so size the limits for it.

**A page may lower a jail's limits, never raise them.** The keys of `configure({ remotes: { run: { limits } } })` are `memoryMiB`, `cpuSeconds`,
`wallSeconds` and `idleSeconds`. Each is `max(floor, min(page, engine, cap))`, and the welcome says what applies.

**A page may place only some roles of a package here** (`roles: ["lsp"]`,
[sandbox.md](sandbox.md#only-the-language-server-on-the-remote-or-only-run)). The remote sees one connection for each worker, as always. A worker for the
language server connects when the reader agrees to send their code there for checking, which can be before they run anything. It is told a
playground's text once the reader turns to that playground.

## Tickets

A ticket is what lets one reader start engines: your backend signs it, the page passes it on, and the remote checks it. Without tickets
anyone may use the machine, since a script can send any `Origin`. If you want that, say `tickets: "off"`; the remote does not start until
you say one or the other.

**The secret** is a file with at least 32 bytes as hex (`openssl rand -hex 32`), and one newline at most after them. Anything else stops the
start, naming the file and quoting none of it. The remote and your backend hold the same file.

**A ticket** is `v1.<claims>.<mac>`, both parts base64url without padding. In Node:

```js
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";

const key = Buffer.from(readFileSync(process.env.TICKET_SECRET_FILE, "utf8").trim(), "hex");

export function ticketFor(reader) {
  const claims = { exp: Math.floor(Date.now() / 1000) + 60, aud: process.env.REMOTE_URL, sub: reader };
  const body = `v1.${Buffer.from(JSON.stringify(claims)).toString("base64url")}`;
  return `${body}.${createHmac("sha256", key).update(body).digest("base64url")}`;
}
```

In Python:

```python
import base64, hashlib, hmac, json, os, time

key = bytes.fromhex(open(os.environ["TICKET_SECRET_FILE"]).read().strip())
base64url = lambda data: base64.urlsafe_b64encode(data).rstrip(b"=").decode()

def ticket_for(reader):
    claims = {"exp": int(time.time()) + 60, "aud": os.environ["REMOTE_URL"], "sub": reader}
    body = "v1." + base64url(json.dumps(claims, separators=(",", ":")).encode())
    return body + "." + base64url(hmac.new(key, body.encode(), hashlib.sha256).digest())
```

In TypeScript, `signRemoteTicket` of `@paidia/protocol` does the same.

- **The key is the bytes** that the hex stands for, not its text.
- **`aud`** is the remote's `publicUrl` to the character, the slash at the end included. One
  remote's ticket opens no other.
- **`exp`** is in Unix seconds, at most 300 ahead. A ticket is for starting: one minute is plenty,
  and a session outlives it.
- **`sub`** is any word that is the same for one reader and different for another: a hash of their
  account, say. **Always give one.** The limits count by it: `sessionsPerClient`, `startsPerMinute` and one
  reader's [share of the thread](#one-readers-share). Without it they count by address. A school or an
  office behind one address then shares the sessions of one reader (8 at most by default), 30 starts a minute
  and one such share.

To check an implementation in another language: the secret
`000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f` and the claims
`{"exp":1767225600,"aud":"wss://example.org/remote/","sub":"reader-1"}`, exactly these bytes, give

```text
v1.eyJleHAiOjE3NjcyMjU2MDAsImF1ZCI6IndzczovL2V4YW1wbGUub3JnL3JlbW90ZS8iLCJzdWIiOiJyZWFkZXItMSJ9.7rbnW6haypdJMrUvkFkO2Ik_54yoi3KF3VPx2kvoc78
```

**Serve it to your own pages only, never cached:** to a reader whom your backend knows by its own session, with `Cache-Control: no-store` and
`Cross-Origin-Resource-Policy: same-origin`, and with no CORS header, so that no other site's page reads one. The page asks for a new one
for each worker it starts.

**To change the secret** without turning anyone away:

1. Keep the old file, and make the new one beside it.
2. Give the remote both: `ticketSecretFile` is the new, `previousTicketSecretFile` the old.
   Restart it. Tickets of both are good.
3. Give your backend the new one.
4. Five minutes later no old ticket is alive: take `previousTicketSecretFile` out and restart.

If the old secret leaked, leave it out in step 2: who still has an old ticket is refused once.

## Running it well

**Updates.** A page names the exact build it wants, so the remote is always ahead of the site. In this order:

1. Build the site, and the engines from the same packages. A new build of an engine is a new directory.
2. List the new engines beside the old ones, `drain`, and restart the remote.
3. Ask it, before the new pages are up:

   ```sh
   paidia verify <site-dir> --base <base> --remote wss://run.example.org/
   ```

   It fails for each package that only a remote runs and whose build the remote lacks, and for each page whose policy does not let it
   reach the remote. Where the remote is behind the site's own origin, add `--origin https://example.org`.
4. Deploy the site.
5. Take the old engines away once no open or cached page names them, at the next restart.

**Watch** `status --json` (`running`, `waiting`, `refused`), the machine's memory, `pids.events` of the unit, and the kernel's security
announcements.

**The source.** The remote is AGPL-3.0-or-later. `GET /info` and the welcome tell its users where its source is: this repository, unless you
changed the program and set `source`.

## When it is slow, full or refuses

Look in two places. `paidia-remote status` says what runs, what waits, and how much of the memory and the processes is promised to jails. The
[log](#the-log) has a line for each session that ended and for each connection that was refused, with a `reason`.

**It is full.** `status` shows sessions waiting, the `session` lines a `waitSeconds` above 0, or the `refused` lines `queue-full` or `queue-timeout`.
One of three budgets has no room ([What runs at once](#what-runs-at-once)):

| `status` shows | Then |
|---|---|
| memory promised near the total | Compare `memoryMiB` of the `session` lines with what an engine is promised. If they use far less, lower `limits.defaults.memoryMiB`, or `caps.memoryMiB` for an engine that asks for more itself. Otherwise give the unit more memory (`MemoryMax=`), or take a larger machine. |
| processes promised near the total | Raise `TasksMax=`, or lower `limits.defaults.pids`. |
| neither, and as many running as `limits.jails` | Raise `limits.jails` if the processors have time left. |

A shorter `idleSeconds` also frees places sooner. It costs a reader who returns the engine's start. `queuePlaces` and `queueSeconds` say how many
wait, and how long.

**It is slow.** By default twice as many jails run as there are CPUs, so programs that compute share them. Lower `limits.jails` to the number of CPUs:
readers then wait for a place, and each run is faster. A `waitSeconds` above 0 is time in the line, not in the program. A compiler that
starts at each pause in typing uses CPU too ([Native engines](#native-engines)).

**It refuses, or ends sessions.** The `reason` says why:

| `reason` | Means | Do |
|---|---|---|
| `ticket` | The ticket is missing, expired or wrong. `ticket` in the line says which. | Compare the secret, the clock and `aud` ([Tickets](#tickets)). |
| `origin` | The page is not in `origins`. | Add the origin that the line names, to the character. |
| `unknown-build` | The remote lacks the build that the page wants. | List that engine too ([Running it well](#running-it-well)). |
| `client-limit` | One reader has `sessionsPerClient` sessions. | If many readers get it, they count as one: give each ticket a `sub`, or name the proxy in `trustedProxies`. |
| `rate` in a `refused` line | One reader started more than `startsPerMinute`. | The same. |
| `rate` in a `session` line | A page sent more than its share, or more than its worker read. | Nothing, unless it is common ([One reader's share](#one-readers-share)). |
| `memory`, `cpu`, `time`, `processes`, `output` | A program crossed a limit of its jail. | Nothing, if it is a reader's mistake. If ordinary programs do it, raise the limit ([Limits](#limits)). |
| `start` (code 4500) | The engine did not start. | `error` in the line says why its jail did not start, `stderr` what the engine said. |

## Watching and stopping

`paidia-remote` also talks to a remote that runs, over its **control socket** (`controlSocket`). Run these as root:

```sh
paidia-remote status                 # serving: 3 running, 0 waiting; 1572 of 5952 MiB and 384 of 8128 processes promised
paidia-remote status --json          # the same and more, for a program
paidia-remote maintenance on         # new sessions are refused, those that run finish
paidia-remote drain --wait-seconds 600 && systemctl stop paidia-remote-main
```

The socket is a Unix socket with mode 0600: only the service's user and root may use it. Under the module and in the unit above it is
`/run/paidia-remote/<name>/control.sock`, and the command finds it if one instance runs. `--socket <path>` or `PAIDIA_REMOTE_SOCKET` names
another. It is there before the remote listens: until then the commands say that the remote is still starting, and exit 1.

- **Maintenance** turns new sessions away with 4503 `maintenance` and the time to try again (`limits.maintenanceRetrySeconds`). The page tells its reader
  and, where the package has a browser variant, uses it. `GET /info` says `"maintenance": true`. It still answers 200, so a health check
  on it does not take the machine out while sessions finish.
- **Before a deploy**, `drain` turns maintenance on and waits. It exits 0 when the last session has ended, and 1 when the time was up and it ended the
  rest (4512 `draining`).
- **SIGTERM** does the same with `stopSeconds`, 5 by default, and so do SIGINT and SIGHUP. A second signal ends the sessions at once. The
  module keeps `TimeoutStopSec=` ten seconds above `stopSeconds`.

### What the pages do after a stop

- **A page that used the remote asks it again at once:** another machine behind the same address takes its worker.
- **Where none does,** a worker with a browser variant runs in the browser from then on.
- **A page whose worker runs only on the remote** comes back by itself. It asks once more, after the seconds it was told last (10 where it was told
  none) and some more, up to half as many again and at least up to 5 s, so the pages do not all come at once. In a deploy that is the refusal's
  `maintenanceRetrySeconds`, not the 30 s of the close before it. A page that is refused then waits for its reader.
- **A remote that takes a worker and closes it again** is asked again each time. Three such ends within two minutes stop that until the reader's next run.

## The log

One JSON object a line, on stderr (the journal, under systemd). Each has `event` and `time`:

```json
{"event":"start","time":"2026-12-23T09:00:00.000Z","version":"1.0.0","listen":"ws://127.0.0.1:8081/","publicUrl":"wss://example.org/remote/","jail":"bubblewrap","tickets":"required","maintenance":false,"engines":["echo.5f0c…"],"jails":8,"totalMemoryMiB":5952,"totalPids":8128,"fit":{"echo.5f0c…":8}}
{"event":"refused","time":"…","code":4401,"reason":"ticket","ticket":"expired","package":"echo","build":"5f0c…","worker":"server"}
{"event":"session","time":"…","package":"echo","build":"5f0c…","worker":"server","waitSeconds":0,"wallSeconds":41.2,"cpuSeconds":0.9,"memoryMiB":58,"upBytes":912,"downBytes":20480,"code":1000,"reason":"","stderrBytes":0}
```

| `event` | When | What it holds |
|---|---|---|
| `start` | the remote listens | its version, addresses, jail, `tickets`, engines, and how many jails run at once (`fit`: of each engine) |
| `refused` | a connection got no place | the close `code` and `reason` the page was told, and more for some reasons (below) |
| `session` | a session ended, also one that never got its jail | the engine, how long it waited and ran, what it used, and how it ended; `error` if the remote's own program ended it |
| `warning` | something to look into | `message` (below) |
| `stop` | the remote ended | `wallSeconds`, how long it ran |

A later release may add an event or a field, and changes none of these. Let a program that reads the log pass over what it does not know.

**`refused`** has the `origin` where that was wrong, and in `ticket` what was wrong with a ticket: `missing`, `malformed`, `signature`,
`expired` or `audience`. It has `error` where the remote's own program failed over the page's first message (`start`). Each reason gets at most 20
lines a minute, and `unlogged` counts the others.

**`error` of a `session`** says why its jail could not be started (the page is told `start` alone), or why a message could not be read or
passed on (code 1011).

**A `warning`** names one of these:

- an engine whose every session is refused, or that asks for a limit this remote does not know;
- what a directory of engines holds beside them;
- a kernel without Landlock;
- an `fs.epoll.max_user_watches` that is too low;
- a proxy that `trustedProxies` does not name: at the start for a `publicUrl` with `wss:` and no list, and once for the first address that sends
  `X-Forwarded-For` and is not in it.

### What it says of a reader

No line holds a ticket, a message of the page or a reader's address. The `warning` of a proxy that is not named holds the address that connected.

Of what a page wrote, a line holds the names it asked for (`package`, `build`, `worker`), the `origin` that was refused, and the
`reason` it closed with, up to 64 characters; Paidia's page gives none. A character that a terminal could read as a command is written
as its escape (`\u009b`).

What an engine writes to stderr can quote the reader's program, so the log keeps only how many bytes there were. The exception is a worker that
ended by itself before it answered anything (`reason: "start"`), after one message at most. Paidia's page sends `initialize` first, which holds
nothing of the reader; another client decides what its first message holds.

`logStderr` keeps it of the others too: for looking into an engine, not for every day. Either way it is the last 4 KiB, where a program that
fails says why.

## Settings

The settings are one JSON object, in the file that `--config` names. Most have an option of the command too. An option wins over the file, and
an option given several times replaces the file's list. A key that is not in the table, or a value of the wrong kind, stops the start before
a socket opens, naming the file and the key (`remote.json: limits.perCleint: unexpected key`).

<!-- settings:begin (printed by packages/remote/docs-gen.ts from packages/remote/settings.ts) -->

| Setting | Option | Default | What it is |
|---|---|---|---|
| `engines` | the command's words | none: at least one is needed | The directories of engines (`paidia engines`), each holding `<id>.<build>/`. |
| `origins` | `--origin`, repeated | none: every page is refused | The origins of the pages that may connect, to the character (`https://example.org`). |
| `listen` | `--listen` | `127.0.0.1:8081` | Where to listen: an IP address or `localhost`, and a port. Port 0 is one the system picks. |
| `publicUrl` | `--public-url` | the address it listens on | The URL the pages connect to (`wss://example.org/remote/`). A ticket's `aud` must equal it to the character, so tickets need it behind a proxy (`trustedProxies`) and where it listens on every address (`0.0.0.0`). |
| `tickets` | `--tickets` | `required` with `ticketSecretFile`; without it the start fails | `required`: only a reader with a ticket starts an engine. `optional`: one without a ticket may too. `off`: anyone may; an open remote is something you write down. |
| `ticketSecretFile` | `--ticket-secret-file` | none | The file with the secret that signs the tickets: at least 32 bytes as hex, one newline at most after them. |
| `previousTicketSecretFile` | `--previous-ticket-secret-file` | none | A second secret whose tickets are good too, while a site moves from it to the new one. |
| `trustedProxies` | `--trusted-proxy`, repeated | none | The addresses of the proxies in front, as ranges (`127.0.0.1/32`): their `X-Forwarded-For` says who the reader is. |
| `mounts` | `--mount`, repeated | `/nix/store` | The host's directories an engine's closure may come from, read-only in its jail. Absolute, and no symlink. |
| `source` | `--source` | this repository | Where the source of this remote is, which it tells its users. Set it if you changed the program (section 13 of the AGPL). |
| `controlSocket` | `--control-socket` | none | The Unix socket (mode 0600) that `status`, `maintenance` and `drain` of this command talk to. By it a second start also sees that this remote runs, and leaves its sessions alone. |
| `maintenance` | `--maintenance` | `false` | Start in maintenance: new sessions are refused, with the time to try again. |
| `stopSeconds` | `--stop-seconds` | `5` | How long the sessions may finish after SIGTERM before they are ended. A second signal ends them at once. |
| `logStderr` | `--log-stderr` | `false` | Keep in the log what each engine writes to stderr, the last 4 KiB of a session. It can quote a reader's program. |
| `jail` | `--jail` | `bubblewrap` | What holds an engine. `unsafe-process` holds nothing: a plain process with your rights, for trying an engine on your own machine. It listens on loopback only, and prints a ticket secret of its own. |
| `seccomp` | `--seccomp` | `$PAIDIA_SECCOMP` | The jail's seccomp filter. The Nix package brings it. |
| `landlock` | `--landlock` | `$PAIDIA_LANDLOCK` | The jail's Landlock launcher. The Nix package brings it. |
| `bwrap` | `--bwrap` | `$PAIDIA_BWRAP`, else `bwrap` on the path | The bubblewrap program. |
| `cgroup` | `--cgroup` | the one the service was given (`Delegate=yes`) | The cgroup that holds the jails. |
| `limits` |  | below | How much one reader, one jail and the whole machine may use. |

<!-- settings:end -->

## Commands

These talk to a remote that runs. [Watching and stopping](#watching-and-stopping) says when to use each.

<!-- commands:begin (printed by packages/remote/docs-gen.ts from packages/remote/commands.ts) -->

### `paidia-remote status`

```text
usage: paidia-remote status [options]
```

Says what a running remote does.

`--json` prints one object: `version`, `started`, `maintenance`, `sessions` (the connections open), `running` and `waiting`, `promisedMemoryMiB` and `promisedPids`, `limits` (those in force) and `refused`, the refusals since the start by the word the page was told. A later release may add a key.

| Option | What it does |
|---|---|
| `--json` | Print it as JSON, for a program. |
| `--socket <path>` | The remote's control socket (`controlSocket`). Default: `$PAIDIA_REMOTE_SOCKET`, else the one instance in `/run/paidia-remote`. |

### `paidia-remote maintenance`

```text
usage: paidia-remote maintenance on|off [options]
```

Turns maintenance on or off: new sessions are refused, those that run finish.

A page is told to try again after `limits.maintenanceRetrySeconds`, and uses the browser where the language runs there too. It ends no session: `drain` does.

| Option | What it does |
|---|---|
| `--socket <path>` | The remote's control socket (`controlSocket`). Default: `$PAIDIA_REMOTE_SOCKET`, else the one instance in `/run/paidia-remote`. |

### `paidia-remote drain`

```text
usage: paidia-remote drain [options]
```

Turns maintenance on and waits until the last session has ended: before a deploy.

Exits 0 once no session is left. When `--wait-seconds` are over it ends the rest (4512 `draining`), and exits 1. The remote stays in maintenance: stop it, or `maintenance off`.

| Option | What it does |
|---|---|
| `--wait-seconds <seconds>` | How long the sessions may finish. Default: as long as they take. |
| `--socket <path>` | The remote's control socket (`controlSocket`). Default: `$PAIDIA_REMOTE_SOCKET`, else the one instance in `/run/paidia-remote`. |

<!-- commands:end -->

## Limits

`limits` in the settings file. Each is a whole number with its unit in its name.

<!-- limits:begin (printed by packages/remote/docs-gen.ts from packages/remote/limits.ts) -->

| Limit | Default | What it is |
|---|---|---|
| `jails` | twice the CPUs | How many jails run at once, where their memory and their processes leave room. |
| `totalMemoryMiB` | the memory of the service (`MemoryMax=`, or the machine's), less 192 for the remote | The memory that the running jails may be promised together, each its limit and 12 for what the remote holds of its session. A jail that needs more than all of it runs alone. |
| `totalPids` | the tasks of the service (`TasksMax=`), less 64 for the remote | The processes and threads that the running jails may have together, each jail counted by its limit. |
| `sessionsPerClient` | 8, or one less than the jails of `defaults` that run at once, where that is less; at least 2 | How many sessions one reader has, running and waiting. A reader is a ticket's `sub`, else an address (an IPv6 /64). |
| `startsPerMinute` | 30 | How many sessions one reader starts in a minute. |
| `queuePlaces` | 16 | How many sessions wait for a jail when all are taken. 0: none waits. |
| `queueSeconds` | 20 | How long one of them waits before it is refused. |
| `maintenanceRetrySeconds` | 30 | When a page that is refused in maintenance is told to try again. |

<!-- limits:end -->

One jail has these, each under three keys: `defaults` is what an engine gets that asks for nothing, `caps` the most one may ask for (in its
`remote.json`), `floors` the least a page may lower it to. A floor above its cap stops the start, naming both.

<!-- jail-limits:begin (printed by packages/remote/docs-gen.ts from packages/remote/limits.ts) -->

| Limit | `defaults` | `caps` | What it is |
|---|---|---|---|
| `memoryMiB` | 512 | 4096 | The memory of the jail, with what it writes to `/work` and `/tmp`; no swap. |
| `cpuSeconds` | 300 | 3600 | The CPU time of the session, on one CPU. |
| `wallSeconds` | 1800 | 7200 | How long the session lasts. |
| `idleSeconds` | 600 | 3600 | How long it lasts with no message either way. |
| `busySeconds` | 60 | 600 | How long it may use more than half a CPU and send nothing. Where the machine is short of CPUs: how much CPU time, while it always wants more. |
| `pids` | 128 | 512 | The processes and threads. An engine that states a need above the cap is refused, not cut. |
| `diskMiB` | 64 | 1024 | The size of `/work`, and of the largest file. What is written there counts as memory. |

<!-- jail-limits:end -->

```json
{ "limits": { "caps": { "memoryMiB": 2048 }, "floors": { "memoryMiB": 64, "cpuSeconds": 2 } } }
```

### When a jail crosses a limit

It is ended from outside, and the page is told which: close code 4507 with the word `memory`, `cpu`, `processes`, `time` (`wallSeconds` and
`busySeconds`), `idle` or `output`.

- Two limits end nothing: the disk, and 256 open files. The write or the open fails inside the jail.
- An engine that needs more processes than `caps.pids` is refused before a jail starts (4507 `processes`), since fewer would fail inside it. The
  start warns of each such engine.
- **A page that nobody uses gives its place back.** After `idle` a page asks for no new session until its reader comes back to the editor (its focus, a
  key or a press there), changes the code or runs it. After `time` it does so at once only if they ran or changed something in that session. So a short
  `idleSeconds` costs a reader who returns the engine's start, and what a session's runs left behind. The reader keeps the code, the marks and
  the outputs.

### What runs at once

Three budgets decide it: the number of the jails (`jails`), their memory (`totalMemoryMiB`) and their processes (`totalPids`). Each jail counts by
its limits, which are what its engine asks for. So an engine of 2 GiB takes four times the room of one that asks for nothing. A session for
which one of the three has no room waits in line, in order.

- **By default the memory and the processes are those of the service,** less what the remote itself needs: 64 tasks and 192 MiB. Those of the service are the
  least `MemoryMax=` and `TasksMax=` of its unit and its slices; with `--cgroup`, of that cgroup and those above it.
- **Beside its own memory each jail takes 12 MiB,** the most that the remote's process holds of one session.
- **The system's buffers for the connections** are not in these numbers, but count toward `MemoryMax=`. 2.5 MiB were measured for a page that reads
  nothing, for as long as its session has its place. In a program of your own that calls `serveEngines` behind Node's own TLS, Linux keeps
  them for about six minutes longer: let a proxy do the TLS.
- **The `start` line of the log has the three,** and under `fit` how many jails of each engine run at once if no other does. A service with no room
  for one jail does not start.
- **Do not set `totalMemoryMiB` or `totalPids` above what the unit has.** The unit's limit and not the jail's then ends a process, with no
  word for the page.

**A small machine.** By default one reader leaves a jail for another: where 4 run at once a reader has 3 sessions. A reader has 2 at least,
since many packages have one worker for the language server and one that runs programs, and a page needs a session for each. So where 2 jails
run at once, one reader can take both, and the next one waits in line. Where 1 runs, such a package does not work.

### What is fixed

| What | How much |
|---|---|
| a message from a page | 1 MiB at most, in at most 256 frames and 4,096 pieces of the network |
| frames from a page | 100 a second, with its pings and pongs |
| a message to a page | 4 MiB at most |
| output of a session | 16 MiB saved up, and 1 MiB more each second. One that uses it up ends (`output`), so 2 MiB a second go on for 16 seconds |
| `/tmp` in a jail | 16 MiB |
| the page's first message (its *hello*) | within 5 seconds of the connection, which may send 16 KiB in all before its welcome |
| connections with no session yet | 8 for an address, 256 for all addresses together. One that was refused counts until it is closed |

When all 256 are taken, the one that has waited longest without a hello is closed for the next (4429 `busy-sockets`). Connections beyond an
address's 8 are refused at once, but how many come in a second is for the front to limit. Each costs time, and up to 16 KiB for as long as 3
seconds.

### One reader's share

One thread serves every session. What it does for one reader, in all of that reader's sessions, may take 50 ms of each second to read the page's
messages, and as much to pass on what the workers write. Of each, 100 ms can be saved up. That is about a twentieth of a processor each way,
whatever is sent. On Linux the time in which the remote waits for a processor does not count. A flood of full pipes on stderr costs the most:
8 to 18 % of a CPU were measured, for the system's own copies are not in that time.

- **From the page.** The remote reads each message, to hold a run to the manifest. A megabyte of program text takes about 3 ms to read and one
  of short keys 40 to 70, the slowest that was found, so no page of Paidia's comes near the share. Each packet counts 0.01 ms beside that, as
  it comes and however little is in it. A session that sends a message once the share is used up ends with 4429 `rate`.
- **From a worker,** its stderr too. Once the share is used up the worker waits, as any program does whose pipe is full, and goes on when some
  has come back: nothing is lost and no session ends for it. The 4 MiB of the largest message, 3,000 messages of a language server at once
  or a long print take less than what is saved up. Eight sessions of one reader that all write thousands of small messages at once wait a
  few seconds.
- **A worker that writes small messages without end** is held to about 1 MB a second, so the limit of output above may never end it. Its CPU time or
  `wallSeconds` does, and until then that reader's other sessions answer more slowly.

### When one side does not read

- **A worker that does not read.** What the page sends while its worker computes waits in the remote, 4 MiB at most: 400 versions of a program of
  10 KB. A session with more ends with 4429 `rate`. The page's close is read meanwhile, so a reader who stops such a program frees its place
  at once.
- **A page that does not read.** Once 256 KiB wait for the page, its worker is made to wait with what it writes, on stderr too. A run that the
  remote refuses itself (it brings what its output does not declare) is answered in 200 characters at most, whatever was sent. While that much
  waits it is not answered at all, and the session ends with 4429 `rate`. So neither a client that sends and does not read nor its worker fills the memory of the
  remote.
- Each message that waits counts half a KiB beside its bytes, either way, so many with nothing in them are held too.

### Connections that end

- **One that was ended or refused** is read for 3 seconds at most, until it answers the close. A session's page may have been sending: after 1 MiB, or
  100 frames, it is cut off. One that had no session is cut off once it has sent 16 KiB in all.
- **The place of a session that has ended** is taken until its connection is gone too, since the remote holds what waits for the page until then. A
  browser answers the close at once. A connection that does not is cut after 3 seconds, and what the page has not read by then is lost: on
  a slow line that can be the end of a long output.

## Native engines

An engine need not be a package's browser code run under Node. A package whose worker declares `remote`
([guide.md](guide.md#7-a-toolchain-that-runs-on-a-remote)) brings a command of its own:

- a compiler or interpreter and the reader's program (`paidia worker exec`);
- a language server (`paidia worker lsp`);
- any program that speaks the protocol on stdio.

`lib.mkLanguage`'s `remote` writes the entry. `lib.mkRemoteEngines` and `paidia engines --native <entries.json>` put it in the engines directory. The jail
binds the entry's `closure` read-only and nothing else; `lib.mkLanguage` lists in it all that the command and `env` name.

The remote refuses at its start an engine with a closure entry that

- is not `/nix/store/<hash>-<name>`;
- is a symlink that resolves anywhere but directly under your store directory (`/nix/store`, itself resolved, so a store behind a symlink holds);
- resolves outside [the mount list](#the-mount-list).

Nothing changes for you but what the closure holds, and what to expect of it:

- **The program is the reader's.** `worker exec` starts it as a child of the worker, in the same jail: the same empty network, the same seccomp
  filter, the same cgroup. A fork bomb, a memory hog or a busy loop ends the session with the same word (`processes`, `memory`, `time`). A
  program that prints without end is stopped by the worker at 256 KiB, and the session lives.
- **Size the limits for the toolchain.** A compiler or a prover needs memory and CPU that a package's browser code does not. An entry's `limits` ask for
  what it needs (your caps still win), and `startMs` gives a cold start its own patience. `cpuSeconds` is for all runs of a session together. A
  worker that shows errors while the reader types (`--check`) starts its compiler at each pause, and that counts too.
- **Native code is why the jail matters.** Never run an engine without it. `--jail unsafe-process` stays loopback-only, behind a ticket secret and a
  `Host` check, for tests. There a worker is asked to end (SIGTERM) and killed with its process group a second later. One that starts
  programs in groups of their own ends them itself, as `paidia worker exec` does.

## In a program of your own

`@paidia/remote` is a library too, for a Node.js server that has a port already or logs in its own way. It keeps the rules above:
the program needs the same three parts, and its cgroup.

```js
import { listen, listenOptions, readSettingsFile } from "@paidia/remote";

const remote = await listen(await listenOptions(await readSettingsFile("remote.json")));
console.log(remote.url);
process.once("SIGTERM", () => remote.close());
```

| Name | What |
|---|---|
| `readSettingsFile(file)`, `listenOptions(settings)` | the file of the [settings](#settings), and what `listen()` takes made from it; each fault of a setting is a line of the error |
| `listen(options)` | a remote on a port of its own, with `url`, `ticket()` and `close()` |
| `serveEngines(options)` | a remote with no port: give your HTTP server's upgrades to its `handleUpgrade()`, and its requests to `handle()` |
| `bubblewrap({ seccomp, landlock })` | the jail, as the option `sandbox` of both |
| `unsafeProcess()` | no jail at all: for trying an engine on your own machine. A remote with it listens on loopback only |
| `readSecretFile(file)` | the ticket secret in a file, for `tickets: { secret }` |
| `VERSION`, `SOURCE` | the version, and where the source is. If you changed the program, set `source` (section 13 of the AGPL) |

## What a jail is

One per connection, made for the session and gone with it. bubblewrap makes:

- every namespace: user, mount, PID, network, IPC, UTS, cgroup. The network namespace is
  empty, with only a loopback;
- `--disable-userns`: the jail cannot make a namespace of its own;
- the host name `jail`, and an unreadable `/proc/cmdline`;
- a root that is a read-only tmpfs holding the worker's closure (the store paths it needs),
  the build's directory, a fresh `/proc` and `/dev`, and two small tmpfs mounts, `/work` and
  `/tmp`, whose pages count against the memory limit. Nothing of the host's `/etc`, home,
  sockets or other store paths is there;
- no capabilities, `no_new_privs`, a session of its own, and `--die-with-parent`.

### The mount list

It is yours: `mounts`. It names the host paths a jail may mount read-only
from, `/nix/store` by default. An engine whose closure entry resolves anywhere else is refused at
start, naming the entry, so a list narrowed to the toolchains you vetted refuses every other
engine. Each entry is an absolute path written plainly (no `.`, `..`, doubled or trailing `/`),
holds no NUL, is not `/`, and is no symlink nor passes through one: a link planted where an entry
points (say to `/`) stops the start. A jail still mounts only its own closure from the list,
never the whole of it, and the build's directory, which you name in `engines`.

### Landlock

Where the kernel has Landlock, the jail's first program (`landlock-exec`) gives the jail a ruleset before it becomes the worker's command. bubblewrap
runs it once the mounts are made, since a Landlock domain may not change them. The ruleset allows:

- read and execute under each path the jail mounts from the mount list, and the build's directory;
- read, write, create and execute in `/work` and `/tmp`;
- read, write and device ioctls in `/dev`;
- read in `/proc`, and nothing anywhere else.

It handles every file-system right the kernel's Landlock ABI knows (1 to 9) and leaves out what an older kernel lacks. It also refuses TCP (ABI 4) and
UDP (ABI 10), and signals and abstract Unix sockets outside the jail (ABI 6).

Landlock holds where the mounts would not. The jail cannot write its own `/proc` files (`/proc/self/comm`, `/proc/self/attr`), list its root and
store directory, or signal its first process. Should a bug undo a mount, the ruleset still names the same paths.

On a kernel without Landlock (the call fails with `ENOSYS` or `EOPNOTSUPP`) the remote logs one `warning` at start (`Landlock is off: this kernel has none; …`),
and everything else in this section holds as written. A host that refuses Landlock's calls some other way (a systemd unit with
`SystemCallFilter=~@sandbox`, say) stops the start: the launcher prints the error.

### The filter of system calls

Then comes a seccomp filter (`seccomp-gen.c`). It is a list of what is refused, and allows every call that it does not name. Node, WebAssembly
runtimes and native compilers use different ones from release to release, and a list of what is allowed would break them without a
word. It refuses:

- namespaces (`unshare`, `setns`, `clone` with namespace flags, `clone3`), `mount` and its relatives;
- `ptrace`, `bpf`, `perf_event_open`, `io_uring`, `keyctl`, `reboot`, module and kexec calls, and Landlock's own calls;
- a line discipline for a terminal (`TIOCSETD`, which can load a kernel module);
- sockets and pairs of sockets of every family except `AF_UNIX`;
- what one jail could use up for [all of them](#what-the-jails-share).

bubblewrap loads it last. With Landlock, the launcher loads the same filter right after its ruleset, so the worker's command starts under
both. Then comes a cgroup per jail that the supervisor owns (the jail cannot write it).

### What a program still sees of your machine

The rest of `/proc` is what Linux shows every user, and
any reader of a public remote can print it. Among it:

- the kernel: its version, modules, devices and settings, with the NIS domain name if you set one;
- the hardware: the processor, the memory, the disks and partitions;
- its use, by everything that runs on it: load, uptime, the id of this boot;
- in `/proc/self/mountinfo`, where the mounts come from: the paths under which the engines and their
  closures lie on your machine, the file system and the disk they are on, and the number of the service's user.

So keep the engines under a path that tells nothing, `/srv/engines` rather than a home directory.

### A program that a worker runs

Such a program, of a [native engine](#native-engines), is in the worker's jail and is
the same user, so nothing but the kernel's rules is between the two:

- It can end the worker.
- It cannot open the worker's output by its name, on any host: `/proc/<pid>/fd/1` is a socket, which
  Linux does not open. An engine that hands its own output to the program gives it the worker's voice.
- Whether it can open the worker's memory (`/proc/<pid>/mem`) depends on your machine. Yama, a part of
  the kernel, refuses it where `sysctl kernel.yama.ptrace_scope` says 1 or more. Where that says 0, or
  there is no such setting, the program can read the memory; Landlock still refuses to write it.
  Without Landlock too it can write, and so speak as the worker. The remote does not check the setting.

A program that spoke as its worker would reach the page of the reader who ran it, which checks each
message as it does a worker's, and no other session.

### What the jails share

The kernel counts some things for a user of the host, and all jails of a remote are one user, with the
remote itself. What one jail has taken of them, the others lack until it ends:

- **Watching files (`inotify`, `fanotify`) and POSIX message queues.** The filter refuses all three with
  `EMFILE`, the error of a number that is used up. A language server on a remote hears of changes
  from the page, not from files.
- **Asynchronous I/O of the kernel (`io_setup`).** Linux counts it for the whole machine
  (`fs.aio-max-nr`), so a jail could take it from your other services too, a database say. The filter refuses it the same way.
- **What programs watch with `epoll`** (`fs.epoll.max_user_watches`). A Node program aborts when it gets
  no more, the remote too: every session ends. By itself Linux lets one user's watches take about 4 % of
  the machine's memory, which on a small machine one jail can fill, and on a larger one a few. So let the
  number be more than the jails' memory holds, 8192 for each MiB of the service's (a watch takes at least 128 bytes): then a jail's own
  limits stop it first. The NixOS module sets it so, for every user of the machine. Elsewhere set it
  yourself (`/etc/sysctl.d/`): where it is too low the start logs a `warning` with the command.
- **Pages of pipes, pending signals and timers, and open files on their way from one process to
  another.** A jail can use these up. The others' new pipes then hold 8 KiB where they held 64, and
  `timer_create`, `sigqueue` and the passing of an open file fail.

## What a jail cannot do, and what tests it

`checks.remote-vm` starts two NixOS machines, `server` running the module behind nginx and `client` as a reader. It needs `kvm` and fails
loudly without. It runs a worker that tries to get out, through the proxy, and fails unless every attempt is refused and nothing is
left.

**The attempts:**

- gaining capabilities or privileges;
- reading the host's files, `/proc/1/root`, the supervisor's process, the store beyond the closure, the supervisor's environment and open file
  descriptors, the cgroup files;
- seeing another process, the machine's name or its kernel's command line;
- writing outside `/work` and `/tmp`, and following a symlink out;
- a socket to the outside, to the supervisor's port, to an abstract Unix socket, or to DNS; seeing a network interface;
- 32 system calls the filter refuses;
- what Landlock alone refuses on the machine's kernel: writing `/proc/self/comm`, listing `/` and the store, signalling the jail's first
  process, Landlock's calls.

`/work`, `/tmp`, `/dev/null` and `/proc` still work meanwhile.

**It also checks:**

- **The launcher,** run on the machine itself, refuses a host file outside its rules. Under the jail's filter it reports Landlock's refused
  call instead of "no Landlock".
- **A second instance** has a filter that lets sockets through and a launcher that answers ABI 0. It says once that Landlock is off, and the empty
  namespace and `IPAddressDeny=` still keep the network out.
- **The start** refuses a mount list entry that is a planted symlink to `/`, a list that lacks an engine's closure, and a settings file with an
  unknown key.
- **The limits:** each one ends its session (memory, a fork bomb, output, busy). A page lowers its limits and cannot raise them or go below the floor.
- **Between sessions:** two share no file, and one that takes every `epoll` watch it can get leaves enough to the other and to the remote. The queue
  admits in order. Nothing outlives a session, and killing the supervisor leaves no process and no cgroup.
- **The operator's commands:** `maintenance` refuses a new session and takes them again, `drain` waits, and every line of the log is an event.

**Two native engines join them.** `worker exec` runs the reader's code as a program, here the hostile worker's probes in program mode, and
`worker lsp` has the hostile worker as its language server. So every attempt above is also made by a child of the worker, and each must fail the
same way. The memory, process and busy limits end those sessions with their words, and nothing is left afterwards. A program that floods its output is
cut by the worker with the session alive; a language server that does ends the session. A place outside `/work` that the language server names
reaches the page without its path. The native template (the λ-calculus tool, a checker and a runner) runs through nginx too.

The check uses the framework's echo fixture and test packages, not a language. So a language package's own checks decide that it runs
hosted: `paidia check <dir> --engines`, and `startPackage(dir, { remote })` for the checks it writes itself, with `startEngineServer` of
`@paidia/remote/testing`.
