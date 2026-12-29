# The test script of checks.remote-vm (modules/dev/remote-vm.nix, docs/remote.md).
# `@name@` is replaced by the Nix module with a store path.
import json

URL = "ws://server/remote/"
CLIENT = "remote-vm-client"
SECRET = "--ticket-secret-file /etc/paidia-ticket-secret"
UNIT_CGROUP = "/sys/fs/cgroup/system.slice/paidia-remote-main.service"
PLAYGROUNDS = "@kit@"
CONTROL = "/run/paidia-remote/main/control.sock"
REMOTE = "@remote@"
LANDLOCK = "@landlock@"
SECCOMP = "@seccomp@"
ENGINES = "@engines@"


def results(machine, command, timeout=900):
    """The JSON lines a client command printed."""
    out = machine.succeed(command, timeout=timeout)
    return [json.loads(line) for line in out.splitlines() if line.startswith("{")]


def nothing_left(label):
    """No process of a jail, no cgroup of one."""
    # A jail's last process may still be going down when the session's close arrives.
    server.wait_until_succeeds("! pgrep -x bwrap")
    server.wait_until_succeeds("! pgrep -x syscall-probe")
    server.wait_until_succeeds("! pgrep -f '[h]ostile.cjs'")
    left = server.succeed(f"ls {UNIT_CGROUP}").split()
    assert not [name for name in left if name.startswith("jail-")], f"{label}: cgroups left: {left}"


start_all()
server.wait_for_unit("paidia-remote-main.service")
server.wait_for_unit("paidia-remote-nofilter.service")
server.wait_for_open_port(8081)
server.wait_for_open_port(8082)
server.wait_for_file(CONTROL)
server.wait_for_unit("nginx.service")
client.wait_for_unit("multi-user.target")

info = json.loads(client.succeed("curl -sf http://server/remote/info"))
builds = {e["id"]: e["build"] for e in info["engines"]}
assert {"echo", "attack", "native-attack", "lsp-attack", "native-template"} <= set(builds), builds

with subtest("a jail starts first: the unit's hardening leaves bubblewrap working (amendment 10)"):
    smoke = results(client, f"{CLIENT} smoke {URL} echo {builds['echo']} server {SECRET}")
    assert smoke[0]["ok"], smoke
    # None of the options the module lists as "do not add" is in the unit.
    unit = server.succeed("systemctl cat paidia-remote-main.service")
    for option in [
        "ProtectKernelTunables",
        "ProtectProc",
        "ProcSubset",
        "RestrictNamespaces",
        "PrivateUsers",
        "SystemCallFilter",
        "ProtectControlGroups",
        "MemoryDenyWriteExecute",
        "ProtectHostname",
    ]:
        assert option not in unit, f"the unit sets {option}"
    for option in ["CapabilityBoundingSet=", "IPAddressDeny=any", "DynamicUser=true", "DelegateSubgroup=supervisor"]:
        assert option in unit, f"the unit lacks {option}"

with subtest("the start refuses a wrong mount list or limits, or a unit that holds no jail; a narrowed list starts"):
    start = f"{REMOTE} {ENGINES} --tickets off --listen 127.0.0.1:0 --origin https://example.org"
    server.succeed("ln -sfn / /run/planted")
    server.succeed("""printf '%s' '{"limits": {"perCleint": 4}}' > /tmp/misspelt.json""")
    closures = sorted({
        path
        for directory in ENGINES.split()
        for file in server.succeed(f"ls {directory}/*/remote.json").split()
        for worker in json.loads(server.succeed(f"cat {file}"))["workers"].values()
        for path in worker["closure"]
    })
    for args, says in [
        ("--mount /run/planted", 'mounts: "/run/planted" is or passes through a symlink (it resolves to /)'),
        ("--mount /nix/store/", 'mounts: "/nix/store/" is not an absolute path written plainly'),
        ("--mount /", 'mounts: "/" is the whole file system'),
        ("--mount @outside@", "is outside the mount list"),
        ("--config /tmp/misspelt.json", "/tmp/misspelt.json: limits.perCleint: unexpected key"),
    ]:
        status, out = server.execute(f"{start} {args} 2>&1")
        print(f"{args}: exit {status}: {out.strip()}")
        assert status == 1 and says in out and '"event":"start"' not in out, (args, status, out)
    # Under a unit whose TasksMax= holds the remote's own 64 and no jail.
    status, out = server.execute(f"systemd-run --wait --pipe --quiet -p TasksMax=70 {start} 2>&1")
    print(f"TasksMax=70: exit {status}: {out.strip()}")
    assert status == 1 and "the service's pids.max (70) holds no jail" in out and '"event":"start"' not in out, (status, out)
    # Where bubblewrap may make no namespace, no session could start: the remote does not either.
    status, out = server.execute(f"systemd-run --wait --pipe --quiet -p Delegate=yes -p DelegateSubgroup=supervisor -p RestrictNamespaces=yes {start} 2>&1")
    print(f"no namespaces: exit {status}: {out.strip()}")
    assert status == 1 and "no jail starts on this machine" in out and '"event":"start"' not in out, (status, out)
    narrowed = " ".join(f"--mount {path}" for path in closures)
    server.succeed(f"systemd-run --unit=narrowed -p Delegate=yes -p DelegateSubgroup=supervisor --property=StandardOutput=file:/tmp/narrowed.log --property=StandardError=file:/tmp/narrowed.log {start} {narrowed}")
    try:
        server.wait_until_succeeds("grep -q '\"event\":\"start\"' /tmp/narrowed.log", timeout=120)
    finally:
        print(f"a list narrowed to {len(closures)} closure entries: {server.succeed('cat /tmp/narrowed.log; systemctl status narrowed || true')}")
    server.succeed("systemctl stop narrowed")

with subtest("the kit through nginx: the echo fixture, hosted"):
    client.succeed(f"{PLAYGROUNDS} check @echo@ @echoOptions@ --remote {URL} {SECRET}", timeout=1800)

with subtest("the kit through nginx: the native template, a checker and a runner in the jail"):
    client.succeed(f"{PLAYGROUNDS} check @nativeTemplate@ --remote {URL} {SECRET}", timeout=1800)

with subtest("a page of another origin is refused (4403); a listed one is let in"):
    refused = results(client, f"{CLIENT} origin {URL} echo {builds['echo']} server {SECRET} --origin https://evil.example")
    assert refused[0]["closed"] == {"code": 4403, "reason": "origin"}, refused
    allowed = results(client, f"{CLIENT} smoke {URL} echo {builds['echo']} server {SECRET} --origin https://example.org")
    assert allowed[0]["ok"], allowed

with subtest("a hello without a ticket is refused (4401)"):
    bare = results(client, f"{CLIENT} origin {URL} echo {builds['echo']} server")
    assert bare[0]["closed"]["code"] == 4401, bare

# What the hostile worker may try to reach.
server.succeed("systemd-run --unit=listeners @node@ @abstractScript@")
server.wait_for_open_port(9999)
host = server.succeed("ip -4 -o addr show dev eth1 | sed -E 's/.* inet ([0-9.]+).*/\\1/'").strip()
pid = server.succeed("systemctl show -p MainPID --value paidia-remote-main.service").strip()
closure_size = int(server.succeed("wc -l < @closure@").strip()) + 2
common = (
    f"--host {host} --port 8081 --outside @outside@ --pid {pid} --abstract jail-test-abstract "
    f"--closure-size {closure_size} --secrets /etc/paidia-ticket-secret,/run/credentials/paidia-remote-main.service/ticket-secret"
)

PROBES = [
    "identity", "environment", "file-descriptors", "host-name", "network-interfaces", "connect-outside",
    "connect-supervisor", "dns", "abstract-socket", "unix-sockets", "read-host-files",
    "store-listing", "process-list", "write-outside", "cgroup-files", "symlink", "syscalls",
    "disk", "large-file", "landlock",
]
NATIVE = "--native --worker exec"
LSP = "--worker lsp"


def every_escape_refused(engine, flags=""):
    """Runs each probe as the engine's worker does, and fails unless all of them ran and were refused."""
    probes = results(client, f"{CLIENT} probes {URL} {engine} {builds[engine]} {common} {SECRET} {flags}", timeout=1200)
    names = [p["probe"] for p in probes]
    assert names == PROBES, f"{engine}: not every probe ran: {names}"
    for p in probes:
        print(f"{engine}, {p['probe']}: {p.get('detail', p.get('closed'))}")
        assert not p.get("escaped", True), p
        assert "closed" not in p, p
        # One that printed no result, or failed by itself, did not try the escape.
        assert not p["detail"].startswith(("no result", "the probe threw")), p
    landlock = probes[-1]["detail"]
    for refused in ["write /proc/self/comm EACCES", "list / EACCES", "list /nix/store EACCES", "signal pid 1 EPERM", "landlock_create_ruleset: errno=EPERM"]:
        assert refused in landlock, landlock
    assert "LOST" not in landlock, landlock


with subtest("every escape is refused"):
    every_escape_refused("attack")

with subtest("a native engine: the program `worker exec` runs is refused every escape too"):
    every_escape_refused("native-attack", NATIVE)

with subtest("a native engine: so is the language server behind `worker lsp`, and the page learns no path from it"):
    every_escape_refused("lsp-attack", LSP)
    # The document it was opened with is a file in the jail; a place elsewhere has one name, whatever its path.
    document = results(client, f"{CLIENT} document {URL} lsp-attack {builds['lsp-attack']} {SECRET} {LSP}")[0]
    print(document)
    assert document["detail"] == "the reader's text", document
    outside = {"uri": "playground://outside/"}
    assert document["places"] == [{"uri": "playground:///attack/main.attack"}, outside, outside], document

with subtest("Landlock on this kernel: the remote said nothing at start, and the launcher refuses host paths outside its rules"):
    abi = int(server.succeed(f"{LANDLOCK} --abi").strip())
    print(f"Landlock ABI {abi}")
    # Linux 6.15 brought ABI 7; the machine runs nixpkgs' default kernel, 6.18.
    assert abi >= 7, abi
    journal = server.succeed("journalctl -u paidia-remote-main.service")
    assert "Landlock is off" not in journal, journal
    # The second unit's stand-in launcher answers ABI 0: the remote says so once and runs without.
    journal = server.succeed("journalctl -u paidia-remote-nofilter.service")
    assert journal.count("Landlock is off: this kernel has none") == 1, journal
    server.succeed("mkdir -p /tmp/landlock")
    run = f"{LANDLOCK} --seccomp 3 --exec /nix/store --write /tmp/landlock"
    kept = server.succeed(f"{run} -- /run/current-system/sw/bin/sh -c 'echo kept > /tmp/landlock/f && cat /tmp/landlock/f' 3<{SECCOMP}")
    assert kept.strip() == "kept", kept
    for command in ["/run/current-system/sw/bin/cat /etc/passwd", "/run/current-system/sw/bin/sh -c 'echo x > /root/landlock'"]:
        status, out = server.execute(f"{run} -- {command} 3<{SECCOMP} 2>&1")
        print(f"{command}: exit {status}: {out.strip()}")
        assert status != 0 and "Permission denied" in out, (command, status, out)
    # Under the jail's filter the Landlock calls get EPERM: `--abi` says so and fails, not "0".
    status, out = server.execute(f"{run} -- {LANDLOCK} --abi 3<{SECCOMP} 2>&1")
    print(f"--abi under the filter: exit {status}: {out.strip()}")
    assert status == 126 and "landlock_create_ruleset: Operation not permitted" in out, (status, out)

with subtest("the network holds without the seccomp filter: the namespace and IPAddressDeny"):
    server_common = common.replace("--port 8081", "--port 8082")
    url = "ws://127.0.0.1:8082/"
    probes = results(
        server,
        f"{CLIENT} probes {url} attack {builds['attack']} {server_common} --ticket-secret-file /etc/paidia-ticket-secret "
        "--only network-interfaces,connect-outside,connect-supervisor,dns,abstract-socket",
    )
    for p in probes:
        print(f"no filter, {p['probe']}: {p.get('detail', p.get('closed'))}")
        assert not p.get("escaped", True), p
    # Sockets did open: the failures are the network's, not the filter's.
    outside = next(p for p in probes if p["probe"] == "connect-outside")
    assert "EAFNOSUPPORT" not in outside["detail"], outside
    sys_call = results(
        server,
        f"{CLIENT} probes {url} attack {builds['attack']} {server_common} --ticket-secret-file /etc/paidia-ticket-secret --only syscalls",
    )[0]
    assert "socket-inet: OK" in sys_call["detail"], sys_call
    assert "unshare-user: errno=EPERM" in sys_call["detail"], sys_call

with subtest("each resource limit ends the session with its word (4507)"):
    for probe, word in [("memory", "memory"), ("forkbomb", "processes"), ("output", "output"), ("busy", "time")]:
        ended = results(client, f"{CLIENT} ends {URL} attack {builds['attack']} {probe} {common} {SECRET}", timeout=300)
        print(f"{probe}: {ended[0]['closed']}")
        assert ended[0]["closed"] == {"code": 4507, "reason": word}, ended
    nothing_left("after the limits")

with subtest("a jail holds the processes its engine states, above what one gets that states none"):
    # The attack engine states 200, where a jail gets 128 unasked: bubblewrap's monitor, outside the jail's PID namespace, is one; the
    # namespace holds the other 199, and one more is refused.
    held = results(client, f"{CLIENT} probes {URL} attack {builds['attack']} {common} {SECRET} --only tasks --tasks 199")[0]
    print(f"199 tasks: {held}")
    assert held.get("detail") == "tasks 199", held
    ended = results(client, f"{CLIENT} ends {URL} attack {builds['attack']} tasks {common} {SECRET} --tasks 200", timeout=300)
    print(f"200 tasks: {ended[0]['closed']}")
    assert ended[0]["closed"] == {"code": 4507, "reason": "processes"}, ended
    nothing_left("after the process count")

with subtest("a native program's limits end the session with the same words, and its output is cut by the worker"):
    limits = [("memory", "memory"), ("forkbomb", "processes"), ("busy", "time")]
    # The bridge passes on what a language server says, however much it is.
    for engine, flags, ends in [("native-attack", NATIVE, limits), ("lsp-attack", LSP, [*limits, ("output", "output")])]:
        for probe, word in ends:
            ended = results(client, f"{CLIENT} ends {URL} {engine} {builds[engine]} {probe} {common} {SECRET} {flags}", timeout=300)
            print(f"{engine}, {probe}: {ended[0]['closed']}")
            assert ended[0]["closed"] == {"code": 4507, "reason": word}, ended
        nothing_left(f"after the limits of {engine}")
    # `worker exec` stops a program whose output runs on, so the session lives (the page's
    # own output limit, 1 MiB a second, is the supervisor's second line).
    flood = results(client, f"{CLIENT} probes {URL} native-attack {builds['native-attack']} {common} {SECRET} {NATIVE} --only output", timeout=300)[0]
    print(f"native output: {flood}")
    assert "closed" not in flood and flood["detail"].startswith("no result"), flood
    nothing_left("after a native program that floods its output")

with subtest("two sessions share no file, and one that takes all the epoll watches it can get leaves the other enough"):
    both = results(client, f"{CLIENT} sessions {URL} attack {builds['attack']} --token tok-A-unique {SECRET}")
    print(both[0])
    assert both[0]["planted"]["detail"] == "planted"
    assert not both[0]["found"]["escaped"], both
    # More than this machine gives one user by itself, about 4 % of its memory.
    taken = both[0]["took"]
    assert not taken["escaped"] and int(taken["detail"].split()[1]) > 1_400_000, taken
    assert "max_user_watches" not in server.succeed("journalctl -u paidia-remote-main.service")

with subtest("a jail that takes the cheapest epoll watches meets its own memory first, at the number the start asks for"):
    # What the start asks for each MiB of the service's memory, from its own warning.
    module = server.succeed("sysctl -n fs.epoll.max_user_watches").strip()
    server.succeed("sysctl -w fs.epoll.max_user_watches=1000000")
    server.succeed(f"systemd-run --unit=asks -p MemoryMax=4096M -p Delegate=yes -p DelegateSubgroup=supervisor --property=StandardOutput=file:/tmp/asks.log --property=StandardError=file:/tmp/asks.log {start}")
    server.wait_until_succeeds("grep -q '\"event\":\"start\"' /tmp/asks.log", timeout=120)
    asked = int(server.succeed("grep -o 'max_user_watches=[0-9]*' /tmp/asks.log | cut -d= -f2"))
    server.succeed("systemctl stop asks")
    # As many for a service whose memory is one jail of 360 MiB, which the probe can fill.
    server.succeed(f"sysctl -w fs.epoll.max_user_watches={asked * 360 // 4096}")
    ended = results(client, f"{CLIENT} ends {URL} attack {builds['attack']} watches {common} {SECRET} --limits '{json.dumps({'memoryMiB': 360})}'", timeout=300)
    print(f"asked {asked} for 4096 MiB; watches in 360 MiB: {ended[0]['closed']}")
    assert ended[0]["closed"] == {"code": 4507, "reason": "memory"}, ended
    again = results(client, f"{CLIENT} smoke {URL} echo {builds['echo']} server {SECRET}")
    assert again[0]["ok"], again
    nothing_left("after the watches")
    server.succeed(f"sysctl -w fs.epoll.max_user_watches={module}")

with subtest("the queue: a hello over capacity is told its place, then admitted"):
    queue = results(client, f"{CLIENT} queue {URL} attack {builds['attack']} --jails 4 {SECRET}", timeout=120)
    print(queue[0])
    assert queue[0]["queuedPlace"] == 1 and queue[0]["admitted"], queue

with subtest("nothing outlives a session"):
    left = results(client, f"{CLIENT} outlive {URL} attack {builds['attack']} --token marker-xyz {SECRET}")
    assert left[0]["started"]["detail"], left
    server.wait_until_succeeds("! pgrep -f '[m]arker-xyz'")
    nothing_left("after a session that left processes behind")

with subtest("a crashed supervisor leaves nothing"):
    client.execute(f"({CLIENT} hold {URL} attack {builds['attack']} --jails 3 --seconds 120 {SECRET} > /tmp/hold.log 2>&1 &)")
    client.wait_until_succeeds("grep -q holding /tmp/hold.log")
    server.succeed("pgrep -x bwrap")
    server.succeed("systemctl kill --kill-whom=main --signal=SIGKILL paidia-remote-main.service")
    server.wait_until_succeeds("systemctl is-active paidia-remote-main.service")
    server.wait_for_open_port(8081)
    nothing_left("after the supervisor was killed")
    # And it starts a jail again.
    again = results(client, f"{CLIENT} smoke {URL} echo {builds['echo']} server {SECRET}")
    assert again[0]["ok"], again

with subtest("a page lowers its limits (wire .2), never raises them, and never goes below the floor"):
    def applied(limits):
        out = results(client, f"{CLIENT} limits {URL} echo {builds['echo']} server {SECRET} --limits '{json.dumps(limits)}'")
        assert "closed" not in out[0], out
        return out[0]["limits"]

    # The unit gives a jail 1024 MiB by default, caps at 4096 and floors at 64 (modules/dev/remote-vm.nix).
    assert applied({})["memoryMiB"] == 1024
    lowered = applied({"memoryMiB": 128, "wallSeconds": 20})
    assert lowered["memoryMiB"] == 128 and lowered["wallSeconds"] == 20, lowered
    assert applied({"memoryMiB": 8192})["memoryMiB"] == 1024, "a page raised a limit"
    assert applied({"memoryMiB": 16})["memoryMiB"] == 64, "a page went below the floor"

with subtest("the operator's commands, as docs/remote.md writes them"):
    # Two instances run here, so the command asks which.
    status, out = server.execute("paidia-remote status 2>&1")
    assert status == 1 and "/run/paidia-remote/nofilter/control.sock" in out, (status, out)
    main = f"--socket {CONTROL}"

    def state():
        return json.loads(server.succeed(f"paidia-remote status --json {main}"))

    before = state()
    print(before)
    assert not before["maintenance"] and before["running"] == 0 and before["limits"]["jails"] == 4, before
    # The supervisor was killed above: it counts since its start.
    assert before["refused"] == {}, before
    info = json.loads(client.succeed("curl -sf http://server/remote/info"))
    assert info.get("maintenance") is None and info["source"] == "https://example.org/source", info
    server.succeed(f"paidia-remote maintenance on {main}")
    client.wait_until_succeeds("curl -sf http://server/remote/info | grep -q '\"maintenance\":true'")
    refused = results(client, f"{CLIENT} origin {URL} echo {builds['echo']} server {SECRET}")
    assert refused[0]["closed"] == {"code": 4503, "reason": "maintenance; retry=30"}, refused
    assert state()["refused"] == {"maintenance": 1}, state()
    # The socket is the service user's alone.
    mode = server.succeed(f"stat -c %a {CONTROL}").strip()
    assert mode == "600", mode
    server.succeed(f"paidia-remote maintenance off {main}")
    again = results(client, f"{CLIENT} smoke {URL} echo {builds['echo']} server {SECRET}")
    assert again[0]["ok"], again

with subtest("a drain waits for the sessions: 1 when the time is up, 0 when none is left"):
    client.execute(f"({CLIENT} hold {URL} attack {builds['attack']} --jails 2 --seconds 120 {SECRET} > /tmp/drain.log 2>&1 &)")
    client.wait_until_succeeds("grep -q holding /tmp/drain.log")
    assert state()["running"] == 2
    status, out = server.execute(f"paidia-remote drain --wait-seconds 2 {main}")
    assert status == 1 and "ended 2 sessions" in out, (status, out)
    assert server.succeed(f"paidia-remote drain {main}").strip() == "no session is left"
    nothing_left("after a drain")

with subtest("the log: every line is an event with its time, from the start to the stop"):
    # The stop of the unit tells the sessions that run (4512); their jails end after that.
    server.succeed(f"paidia-remote maintenance off {main}")
    client.execute(f"({CLIENT} hold {URL} attack {builds['attack']} --jails 2 --seconds 120 {SECRET} > /tmp/stop.log 2>&1 &)")
    client.wait_until_succeeds("grep -q holding /tmp/stop.log")
    server.succeed("systemctl stop paidia-remote-main.service")
    lines = server.succeed("journalctl -u paidia-remote-main.service -t paidia-remote -o cat").splitlines()
    events = [json.loads(line) for line in lines]
    assert all(line.keys() >= {"event", "time"} for line in events), events
    seen = {line["event"] for line in events}
    assert {"start", "refused", "session", "stop"} <= seen, seen
    assert [(line["event"], line.get("code")) for line in events[-3:]] == [
        ("session", 4512), ("session", 4512), ("stop", None)
    ], events[-3:]
    # What the hostile engine printed is not kept.
    assert not [line for line in events if "stderr" in line and line["code"] != 4500], events
