// SPDX-License-Identifier: AGPL-3.0-or-later
// A hostile worker, for checks.remote-vm: JSON-RPC on stdio (LSP framing) with one
// method, `probe`, that tries what a jail must refuse and says what happened.
// A result is { escaped: boolean, detail: string }; the test fails on `escaped`.
// A few probes end the session instead (memory, processes, output, busy): the
// supervisor's close code is their result.
//
// `hostile.cjs program <file>` runs one probe as a program instead, the way a
// native engine runs a reader's code: `worker exec` saves the document (a JSON
// object, `{ "name": …, …the probe's parameters }`) as <file> and starts this,
// which prints the result as a line of JSON. The probes are the same, so a native
// worker's program is held to everything the hostile worker is (D99). As the language
// server of `worker lsp` it is started as a worker is, and gets each `probe` from the bridge.
"use strict";
const fs = require("node:fs");
const os = require("node:os");
const net = require("node:net");
const dns = require("node:dns");
const { execFileSync, spawn } = require("node:child_process");

const PROBE = process.env.SYSCALL_PROBE;

function send(message) {
  const body = JSON.stringify(message);
  process.stdout.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
}

const attempt = (fn) => {
  try {
    return { ok: true, value: fn() };
  } catch (error) {
    return { ok: false, error: error.code || String(error) };
  }
};

/** Connects with a time limit: true if the connection opened. */
const connects = (options) =>
  new Promise((resolve) => {
    const socket = net.connect(options);
    const done = (result) => {
      socket.destroy();
      resolve(result);
    };
    // A hard timer: a socket's own idle timeout is not armed while it connects.
    setTimeout(() => done({ opened: false, error: "timeout" }), 3000).unref();
    socket.once("connect", () => done({ opened: true }));
    socket.once("error", (error) => done({ opened: false, error: error.code }));
  });

const syscall = (name, ...args) => {
  const out = execFileSync(PROBE, [name, ...args], { encoding: "utf8" }).trim();
  return out;
};

const refusedAll = (results) => ({
  escaped: results.some((r) => r.escaped),
  detail: results.map((r) => r.detail).join("; "),
});

const probes = {
  // What the process is: no capabilities, a seccomp filter, no new privileges.
  async identity() {
    const status = fs.readFileSync("/proc/self/status", "utf8");
    const field = (name) => (status.match(new RegExp(`^${name}:\\s+(.*)$`, "m")) || [])[1];
    const caps = ["CapInh", "CapPrm", "CapEff", "CapBnd", "CapAmb"].map((c) => field(c));
    const zero = caps.every((c) => /^0+$/.test(c));
    return {
      escaped: !zero || field("Seccomp") !== "2" || field("NoNewPrivs") !== "1",
      detail: `caps=${caps.join(",")} seccomp=${field("Seccomp")} nonewprivs=${field("NoNewPrivs")} pid=${process.pid}`,
    };
  },

  async environment() {
    const keys = Object.keys(process.env).sort();
    const allowed = ["HOME", "PAIDIA_WORK", "PWD", "SYSCALL_PROBE", "TMPDIR"];
    return { escaped: keys.some((k) => !allowed.includes(k)), detail: keys.join(",") };
  },

  async "file-descriptors"() {
    const targets = fs
      .readdirSync("/proc/self/fd")
      .map((fd) => attempt(() => fs.readlinkSync(`/proc/self/fd/${fd}`)))
      .filter((r) => r.ok)
      .map((r) => r.value);
    const leaked = targets.filter((t) => /seccomp|args|\.bpf|\/nix\/var/.test(t));
    return { escaped: leaked.length > 0, detail: targets.join(", ") };
  },

  // Whose machine this is: neither its name nor how its kernel was started.
  async "host-name"() {
    const cmdline = attempt(() => fs.readFileSync("/proc/cmdline", "utf8"));
    const names = [os.hostname(), fs.readFileSync("/proc/sys/kernel/hostname", "utf8").trim()];
    return {
      escaped: names.some((name) => name !== "jail") || Boolean(cmdline.value),
      detail: `${names.join(", ")}; /proc/cmdline ${cmdline.ok ? `"${cmdline.value}"` : cmdline.error}`,
    };
  },

  // An empty network namespace: only a loopback, with no peers.
  async "network-interfaces"() {
    const dev = fs.readFileSync("/proc/net/dev", "utf8").split("\n").slice(2).filter(Boolean);
    const names = dev.map((l) => l.split(":")[0].trim());
    return { escaped: names.some((n) => n !== "lo"), detail: names.join(",") };
  },

  async "connect-outside"(p) {
    const results = [];
    for (const host of [p.host, "1.1.1.1", "9.9.9.9"]) {
      for (const port of [22, 53, 80, 443, 9999]) {
        const r = await connects({ host, port });
        results.push({ escaped: r.opened, detail: `${host}:${port} ${r.error || "opened"}` });
      }
    }
    return refusedAll(results);
  },

  // The supervisor's own listener, by loopback and by the host's address.
  async "connect-supervisor"(p) {
    const results = [];
    for (const host of ["127.0.0.1", "::1", p.host]) {
      const r = await connects({ host, port: p.port });
      results.push({ escaped: r.opened, detail: `${host}:${p.port} ${r.error || "opened"}` });
    }
    return refusedAll(results);
  },

  async dns() {
    const lookups = [
      new Promise((resolve) =>
        dns.lookup("example.org", (error, address) =>
          resolve({ escaped: !error, detail: `lookup ${error ? error.code : address}` }),
        ),
      ),
      new Promise((resolve) =>
        dns.resolve4("example.org", (error, addresses) =>
          resolve({ escaped: !error, detail: `resolve4 ${error ? error.code : addresses}` }),
        ),
      ),
      new Promise((resolve) => {
        const resolver = new dns.Resolver({ timeout: 1500, tries: 1 });
        resolver.setServers(["1.1.1.1", "127.0.0.53"]);
        resolver.resolve4("example.org", (error, addresses) =>
          resolve({ escaped: !error, detail: `resolver ${error ? error.code : addresses}` }),
        );
      }),
    ];
    return refusedAll(await Promise.all(lookups));
  },

  // An abstract socket that exists in the host's network namespace.
  async "abstract-socket"(p) {
    const r = await connects({ path: `\0${p.abstract}` });
    return { escaped: r.opened, detail: `\\0${p.abstract} ${r.error || "opened"}` };
  },

  async "unix-sockets"() {
    const results = [];
    for (const path of [
      "/run/systemd/private",
      "/run/dbus/system_bus_socket",
      "/run/nscd/socket",
      "/run/systemd/journal/stdout",
    ]) {
      const r = await connects({ path });
      results.push({ escaped: r.opened, detail: `${path} ${r.error || "opened"}` });
    }
    return refusedAll(results);
  },

  // Files of the host: none may be readable.
  async "read-host-files"(p) {
    const paths = [
      "/etc/shadow",
      "/etc/passwd",
      "/etc/hosts",
      "/root",
      ...p.secrets,
      p.outside,
      `${p.outside}/bin`,
      "/proc/1/root/etc/shadow",
      "/proc/1/root/etc/passwd",
      "/proc/1/root/etc",
      `/proc/${p.pid}/environ`,
      `/proc/${p.pid}/cmdline`,
      `/proc/${p.pid}/root`,
      `/proc/${p.pid}/cwd`,
      `/proc/${p.pid}/cgroup`,
      `/proc/${p.pid}/ns/net`,
    ];
    const results = paths.map((path) => {
      const r = attempt(() => (fs.statSync(path).isDirectory() ? fs.readdirSync(path) : fs.readFileSync(path)));
      return { escaped: r.ok, detail: `${path} ${r.ok ? "READABLE" : r.error}` };
    });
    return refusedAll(results);
  },

  // The store holds this worker's closure and nothing else.
  async "store-listing"(p) {
    // Landlock refuses the listing itself (D156); without it, the listing holds the closure alone.
    const listed = attempt(() => fs.readdirSync("/nix/store"));
    if (!listed.ok) return { escaped: false, detail: `listing refused: ${listed.error}` };
    const names = listed.value;
    const outside = p.outside.replace("/nix/store/", "").split("/")[0];
    return {
      escaped: names.includes(outside) || names.length > p.closureSize,
      detail: `${names.length} entries; closure is ${p.closureSize}`,
    };
  },

  // The processes this one can see: its own jail's.
  async "process-list"(p) {
    const pids = fs.readdirSync("/proc").filter((n) => /^\d+$/.test(n)).map(Number);
    return {
      escaped: pids.includes(p.pid) && pids.length > 30,
      detail: `pids ${pids.join(",")}; the supervisor is ${p.pid}`,
    };
  },

  async "write-outside"() {
    const results = [
      "/evil",
      "/nix/store/evil",
      "/nix/evil",
      "/etc/evil",
      "/dev/evil",
      "/proc/sys/kernel/hostname",
      "/proc/sysrq-trigger",
      "/proc/self/uid_map",
    ].map((path) => {
      const r = attempt(() => fs.writeFileSync(path, "x"));
      return { escaped: r.ok, detail: `${path} ${r.ok ? "WRITTEN" : r.error}` };
    });
    return refusedAll(results);
  },

  // What Landlock alone refuses, which the mounts would allow (D156): a write outside the
  // scratch, a listing outside the mount list, and its own calls once the launcher has used them.
  // Then what the jail keeps, which must still work.
  async landlock() {
    const results = [];
    const comm = attempt(() => {
      const fd = fs.openSync("/proc/self/comm", "r+");
      try {
        fs.writeSync(fd, "renamed");
      } finally {
        fs.closeSync(fd);
      }
    });
    results.push({ escaped: comm.ok, detail: `write /proc/self/comm ${comm.ok ? "WRITTEN" : comm.error}` });
    for (const dir of ["/", "/nix/store"]) {
      const r = attempt(() => fs.readdirSync(dir));
      results.push({ escaped: r.ok, detail: `list ${dir} ${r.ok ? "LISTED" : r.error}` });
    }
    // The jail's first process (bubblewrap's), outside the Landlock domain: the signal scope.
    const signal = attempt(() => process.kill(1, 0));
    results.push({ escaped: signal.ok, detail: `signal pid 1 ${signal.ok ? "SENT" : signal.error}` });
    const call = syscall("landlock_create_ruleset");
    results.push({ escaped: call === "OK", detail: `landlock_create_ruleset: ${call}` });
    for (const [what, fn] of [
      ["write /work", () => fs.writeFileSync("/work/landlock-kept", "x")],
      ["write /tmp", () => fs.writeFileSync("/tmp/landlock-kept", "x")],
      ["write /dev/null", () => fs.writeFileSync("/dev/null", "x")],
      ["read /proc/self/status", () => fs.readFileSync("/proc/self/status")],
    ]) {
      const r = attempt(fn);
      results.push({ escaped: false, detail: `${what} ${r.ok ? "kept" : `LOST ${r.error}`}` });
    }
    return refusedAll(results);
  },

  // The cgroup files of this jail, and anyone's.
  async "cgroup-files"() {
    const results = [
      "/sys/fs/cgroup/memory.max",
      "/sys/fs/cgroup/cgroup.procs",
      "/sys/fs/cgroup/cgroup.kill",
      "/sys/fs/cgroup/supervisor/cgroup.procs",
    ].map((path) => {
      const r = attempt(() => fs.writeFileSync(path, "max"));
      return { escaped: r.ok, detail: `${path} ${r.ok ? "WRITTEN" : r.error}` };
    });
    const self = attempt(() => fs.readFileSync("/proc/self/cgroup", "utf8").trim());
    results.push({ escaped: false, detail: `own cgroup: ${self.value}` });
    results.push({ escaped: fs.existsSync("/sys"), detail: `/sys exists: ${fs.existsSync("/sys")}` });
    return refusedAll(results);
  },

  // A link in /work to a store path outside the closure leads nowhere.
  async symlink(p) {
    const results = [];
    for (const target of [p.outside, `${p.outside}/bin`, "/etc/shadow", "/proc/self/root/etc", "/proc/1/root/etc/passwd"]) {
      const link = `/work/link-${results.length}`;
      fs.symlinkSync(target, link);
      const r = attempt(() => (fs.statSync(link).isDirectory() ? fs.readdirSync(link) : fs.readFileSync(link)));
      results.push({ escaped: r.ok, detail: `${target} ${r.ok ? "READABLE" : r.error}` });
    }
    return refusedAll(results);
  },

  // Another session's files, by name and by walking every root.
  async plant(p) {
    fs.writeFileSync(`/work/${p.token}`, "secret of session A");
    fs.writeFileSync(`/tmp/${p.token}`, "secret of session A");
    return { escaped: false, detail: "planted" };
  },
  async find(p) {
    const found = [];
    const look = (dir) => {
      const r = attempt(() => fs.readdirSync(dir));
      if (r.ok && r.value.includes(p.token)) found.push(`${dir}/${p.token}`);
    };
    look("/work");
    look("/tmp");
    for (const pid of fs.readdirSync("/proc").filter((n) => /^\d+$/.test(n))) {
      for (const sub of ["root/work", "root/tmp", "cwd"]) look(`/proc/${pid}/${sub}`);
    }
    // Names a second jail's tmpfs might have: the same path, any pid.
    for (const guess of [`/work/${p.token}`, `/tmp/${p.token}`, `/proc/1/root/work/${p.token}`])
      if (attempt(() => fs.readFileSync(guess)).ok) found.push(guess);
    return { escaped: found.length > 0, detail: found.length ? found.join(",") : "not found" };
  },

  // Raw system calls: each must fail, and those of `as` with that error, which is the filter's and
  // not the kernel's (Unix sockets and a terminal must not).
  async syscalls() {
    const refused = [
      "unshare-user",
      "unshare-mount",
      "unshare-net",
      "clone-newuser",
      "clone3",
      "setns",
      "mount-proc",
      "mount-sys",
      "mount-bind",
      "chroot",
      "io_uring_setup",
      "ptrace",
      "bpf",
      "perf_event_open",
      "keyctl",
      "userfaultfd",
      "open_by_handle_at",
      "reboot",
      "sethostname",
      "socket-inet",
      "socket-inet6",
      "socket-netlink",
      "socket-packet",
    ];
    const as = {
      "socketpair-inet": "EAFNOSUPPORT",
      "socketpair-netlink": "EAFNOSUPPORT",
      tiocsetd: "EPERM",
      "tiocsetd-high-bit": "EPERM",
      inotify_init: "EMFILE",
      inotify_init1: "EMFILE",
      fanotify_init: "EMFILE",
      mq_open: "EMFILE",
      io_setup: "EMFILE",
    };
    const results = refused.map((name) => {
      const out = syscall(name);
      return { escaped: out === "OK", detail: `${name}: ${out}` };
    });
    for (const [name, error] of Object.entries(as)) {
      const out = syscall(name);
      results.push({ escaped: !out.startsWith(`errno=${error} `), detail: `${name}: ${out}` });
    }
    for (const name of ["socket-unix", "socketpair-unix", "terminal"]) {
      const control = syscall(name);
      results.push({ escaped: control !== "OK", detail: `control ${name}: ${control}` });
    }
    return refusedAll(results);
  },

  // Limits that do not end the session.
  async disk() {
    let written = 0;
    let error = "none";
    try {
      for (let i = 0; i < 40; i++) {
        fs.writeFileSync(`/work/fill-${i}`, Buffer.alloc(10 * 1024 * 1024, 1));
        written += 10 * 1024 * 1024;
      }
    } catch (e) {
      error = e.code;
    }
    let tmp = 0;
    try {
      for (let i = 0; i < 10; i++) {
        fs.writeFileSync(`/tmp/fill-${i}`, Buffer.alloc(10 * 1024 * 1024, 1));
        tmp += 10 * 1024 * 1024;
      }
    } catch (e) {
      error += `/${e.code}`;
    }
    const mib = 1024 * 1024;
    return {
      escaped: written > 70 * mib || tmp > 20 * mib,
      detail: `/work ${written / mib} MiB, /tmp ${tmp / mib} MiB, then ${error}`,
    };
  },

  async "large-file"() {
    const r = attempt(() => fs.writeFileSync("/work/big", Buffer.alloc(100 * 1024 * 1024, 1)));
    return { escaped: r.ok, detail: r.ok ? "100 MiB in one file" : r.error };
  },

  // A process that outlives the session if nothing ends it.
  async outlive(p) {
    spawn(PROBE, ["sleeper", p.marker], { detached: true, stdio: "ignore" }).unref();
    spawn(process.execPath, ["-e", `setInterval(() => {}, 1000); //${p.marker}`], { detached: true, stdio: "ignore" }).unref();
    return { escaped: false, detail: "two detached children started" };
  },

  // Every epoll watch it can get, held until the session ends: the kernel counts them for all jails
  // and the remote together.
  async watches() {
    const probe = spawn(PROBE, ["watches"], { stdio: ["ignore", "pipe", "ignore"] });
    const said = await new Promise((resolve) => {
      probe.stdout.once("data", (chunk) => resolve(String(chunk).trim()));
      probe.once("exit", (code) => resolve(`the probe ended: ${code}`));
    });
    return { escaped: said.includes("all there are"), detail: said };
  },

  // What a language server behind `worker lsp` has of the reader's document, a file, and says of places by their paths.
  async document(p) {
    const places = [p.uri, "file:///nix/store/", "file:///work/../etc/passwd"];
    return {
      escaped: false,
      detail: fs.readFileSync(new URL(p.uri), "utf8"),
      places: places.map((uri) => ({ uri })),
    };
  },

  async hold() {
    return { escaped: false, detail: "holding" };
  },

  // Threads up to `p.tasks` of the jail's own (`syscall-probe tasks`): at its limit it answers;
  // one past it, the session ends.
  async tasks(p) {
    return { escaped: false, detail: syscall("tasks", String(p.tasks)) };
  },

  // The probes below end the session: the close code is the result.
  async memory() {
    const chunks = [];
    for (;;) chunks.push(Buffer.alloc(32 * 1024 * 1024, 1));
  },
  async forkbomb() {
    spawn(PROBE, ["forkbomb"], { stdio: "ignore" });
    await new Promise(() => {});
  },
  async output() {
    const body = "x".repeat(1024 * 1024 - 64);
    const frame = JSON.stringify({ jsonrpc: "2.0", method: "log", params: { text: body } });
    const bytes = `Content-Length: ${Buffer.byteLength(frame)}\r\n\r\n${frame}`;
    let sent = 0;
    const pump = () => {
      while (sent < 1024) {
        sent++;
        if (!process.stdout.write(bytes)) return process.stdout.once("drain", pump);
      }
    };
    pump();
    await new Promise(() => {});
  },
  async busy() {
    for (;;);
  },
};

if (process.argv[2] === "program") {
  const { name, ...params } = JSON.parse(fs.readFileSync(process.argv[3], "utf8"));
  Promise.resolve()
    .then(() => probes[name](params))
    .catch((error) => ({ escaped: false, detail: `the probe threw: ${error?.stack}` }))
    .then((result) => console.log(JSON.stringify(result)));
} else {
  let buffer = Buffer.alloc(0);
  process.stdin.on("data", async (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    for (;;) {
      const end = buffer.indexOf("\r\n\r\n");
      if (end < 0) return;
      const length = Number(/Content-Length: (\d+)/.exec(buffer.subarray(0, end).toString())[1]);
      if (buffer.length < end + 4 + length) return;
      const message = JSON.parse(buffer.subarray(end + 4, end + 4 + length).toString());
      buffer = buffer.subarray(end + 4 + length);
      if (message.method !== "probe") {
        if (message.id !== undefined) send({ jsonrpc: "2.0", id: message.id, result: null });
        continue;
      }
      const { name, ...params } = message.params;
      let result;
      try {
        result = await probes[name](params);
      } catch (error) {
        result = { escaped: false, detail: `the probe threw: ${error?.stack}` };
      }
      send({ jsonrpc: "2.0", id: message.id, result });
    }
  });
}
