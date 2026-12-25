// SPDX-License-Identifier: AGPL-3.0-or-later
/*
 * Writes the seccomp filter of a jail as classic BPF, for bubblewrap's
 * `--seccomp FD` (docs/plan.md D71). Built with libseccomp (LGPL-2.1), which
 * resolves each name for every architecture it is built for; the program is
 * not part of the remote at run time, only the bytes it writes.
 *
 * A list of what is refused: whatever it does not name is allowed (D156 says why).
 * A listed call fails with EPERM, so that a runtime falls back
 * (and a test can tell). `clone3` fails with ENOSYS, so that glibc retries
 * with `clone`, whose namespace flags the filter checks (clone3 hides its
 * flags in a struct). A socket, or a pair of them, of any family but AF_UNIX fails with
 * EAFNOSUPPORT. What the kernel counts for all jails together fails with EMFILE, the answer
 * of a used-up count (D239). A call of another architecture kills the process.
 * bubblewrap loads the filter last: its own setup is not filtered.
 *
 * usage: seccomp-gen <output-file> [--allow-sockets]
 *
 * `--allow-sockets` leaves the socket rules out. That filter is for the VM
 * test alone: it shows that the empty network namespace and the unit's
 * `IPAddressDeny=` hold without the filter's help.
 */
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <sched.h>
#include <seccomp.h>
#include <stdio.h>
#include <string.h>
#include <sys/ioctl.h>
#include <sys/socket.h>
#include <unistd.h>

#ifndef CLONE_NEWTIME
#define CLONE_NEWTIME 0x00000080
#endif

static const char *const denied[] = {
    // Taking over or inspecting other processes.
    "ptrace", "process_vm_readv", "process_vm_writev", "kcmp", "pidfd_getfd",
    // Rebuilding the file system or the namespaces.
    "mount", "umount", "umount2", "pivot_root", "chroot", "unshare", "setns",
    "mount_setattr", "move_mount", "open_tree", "fsopen", "fsconfig", "fsmount",
    "fspick", "open_by_handle_at", "name_to_handle_at",
    // The kernel's own attack surface.
    "bpf", "perf_event_open", "userfaultfd", "io_uring_setup", "io_uring_enter",
    "io_uring_register", "keyctl", "add_key", "request_key", "init_module",
    "finit_module", "delete_module", "kexec_load", "kexec_file_load", "swapon",
    "swapoff", "reboot", "acct", "quotactl", "lookup_dcookie", "personality",
    "syslog", "iopl", "ioperm", "modify_ldt", "vm86", "vm86old", "settimeofday",
    "clock_settime", "clock_adjtime", "adjtimex", "sethostname", "setdomainname",
    "nfsservctl", "_sysctl", "uselib", "ustat", "sysfs",
    "landlock_create_ruleset",
    "landlock_add_rule", "landlock_restrict_self", "memfd_secret",
    "set_mempolicy", "mbind", "move_pages", "migrate_pages", "get_mempolicy",
};

// What the kernel counts by the host's user, who is the same for every jail, or for the whole machine
// (`io_setup`): one jail could take it all, and leave the others none.
static const char *const counted[] = {
    "inotify_init", "inotify_init1", "fanotify_init", "mq_open", "io_setup",
};

// The flags of clone that make a namespace: one rule each, since a rule
// compares for equality under a mask.
static const unsigned long ns_flags[] = {
    CLONE_NEWNS,  CLONE_NEWCGROUP, CLONE_NEWUTS, CLONE_NEWIPC,
    CLONE_NEWUSER, CLONE_NEWPID,   CLONE_NEWNET, CLONE_NEWTIME,
};

static int fail(const char *what, int rc) {
  fprintf(stderr, "%s: %s\n", what, strerror(-rc));
  return 1;
}

// Refuses each call of the list with `error`; 0, or 1 once it said why not.
static int refuse(scmp_filter_ctx ctx, const char *const *names, size_t count, int error) {
  for (size_t i = 0; i < count; i++) {
    int nr = seccomp_syscall_resolve_name(names[i]);
    // A call this architecture does not have needs no rule.
    if (nr == __NR_SCMP_ERROR) continue;
    int rc = seccomp_rule_add(ctx, SCMP_ACT_ERRNO(error), nr, 0);
    if (rc) return fail(names[i], rc);
  }
  return 0;
}

int main(int argc, char **argv) {
  if (argc != 2 && !(argc == 3 && !strcmp(argv[2], "--allow-sockets"))) {
    fprintf(stderr, "usage: seccomp-gen <output-file> [--allow-sockets]\n");
    return 2;
  }
  scmp_filter_ctx ctx = seccomp_init(SCMP_ACT_ALLOW);
  if (!ctx) return 1;
  int rc = seccomp_attr_set(ctx, SCMP_FLTATR_ACT_BADARCH, SCMP_ACT_KILL_PROCESS);
  if (rc) return fail("badarch", rc);

  if (refuse(ctx, denied, sizeof denied / sizeof *denied, EPERM) ||
      refuse(ctx, counted, sizeof counted / sizeof *counted, EMFILE))
    return 1;
  rc = seccomp_rule_add(ctx, SCMP_ACT_ERRNO(ENOSYS), SCMP_SYS(clone3), 0);
  if (rc) return fail("clone3", rc);
  for (size_t i = 0; i < sizeof ns_flags / sizeof *ns_flags; i++) {
    rc = seccomp_rule_add(ctx, SCMP_ACT_ERRNO(EPERM), SCMP_SYS(clone), 1,
                          SCMP_A0(SCMP_CMP_MASKED_EQ, ns_flags[i], ns_flags[i]));
    if (rc) return fail("clone", rc);
  }
  // A line discipline is a kernel module that a program could have loaded by naming it. The kernel
  // reads the request as 32 bits and the filter sees 64: the upper ones are left out.
  rc = seccomp_rule_add(ctx, SCMP_ACT_ERRNO(EPERM), SCMP_SYS(ioctl), 1,
                        SCMP_A1(SCMP_CMP_MASKED_EQ, 0xffffffff, TIOCSETD));
  if (rc) return fail("ioctl", rc);
  if (argc == 2) {
    rc = seccomp_rule_add(ctx, SCMP_ACT_ERRNO(EAFNOSUPPORT), SCMP_SYS(socket), 1,
                          SCMP_A0(SCMP_CMP_NE, AF_UNIX));
    if (rc) return fail("socket", rc);
    rc = seccomp_rule_add(ctx, SCMP_ACT_ERRNO(EAFNOSUPPORT), SCMP_SYS(socketpair), 1,
                          SCMP_A0(SCMP_CMP_NE, AF_UNIX));
    if (rc) return fail("socketpair", rc);
  }

  int fd = open(argv[1], O_WRONLY | O_CREAT | O_TRUNC, 0644);
  if (fd < 0) {
    perror(argv[1]);
    return 1;
  }
  rc = seccomp_export_bpf(ctx, fd);
  if (rc) return fail("export", rc);
  if (close(fd)) return 1;
  seccomp_release(ctx);
  return 0;
}
