// SPDX-License-Identifier: AGPL-3.0-or-later
/*
 * The first program in a jail (docs/plan.md D156, docs/remote.md): it gives
 * itself a Landlock ruleset, loads the jail's seccomp filter, and becomes the
 * worker's command. bubblewrap runs it once the jail's mounts are made (a
 * Landlock domain may not change mounts, so it cannot come first), with the
 * filter's file on a descriptor it does not read itself.
 *
 *   landlock-exec --abi
 *       prints the kernel's Landlock ABI version, 0 if it has none (ENOSYS,
 *       EOPNOTSUPP), and exits 0; any other error (a host's own seccomp filter
 *       refusing the call, say) is printed and exits 126
 *   landlock-exec --true
 *       does nothing and exits 0: the command of the jail that the remote starts
 *       first, to know that one starts (this program needs no other file)
 *   landlock-exec --seccomp FD [--exec PATH]… [--write PATH]… [--device PATH]…
 *                 [--read PATH]… -- COMMAND [ARG]…
 *
 *   --exec    read and execute: the closure and the build's directory
 *   --write   read, write, create, remove and execute: the jail's scratch
 *   --device  read, write and device ioctls: /dev
 *   --read    read: /proc
 *
 * Every other path is refused each file-system right the kernel's ABI knows:
 * the ruleset handles them all (ABI 1 to 9: up to `RESOLVE_UNIX`), and a right
 * an older kernel lacks is left out rather than failing. It also handles the
 * network rights, TCP (ABI 4) and UDP (ABI 10), and both scopes, signals and
 * abstract Unix sockets outside the jail (ABI 6), with no rule that allows
 * them: a fourth fence beside the empty network namespace, the seccomp
 * filter's refusal of sockets other than Unix ones, and the PID namespace.
 *
 * The filter is loaded after the ruleset, because it refuses the Landlock
 * calls; the descriptor is closed before the command starts. Any failure ends
 * the jail (exit 126): the remote starts the jail this way only after `--abi`
 * said the kernel has Landlock, so a jail never runs with less than it was
 * promised. A usage error exits 2.
 */
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <linux/filter.h>
#include <linux/landlock.h>
#include <linux/seccomp.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/prctl.h>
#include <sys/stat.h>
#include <sys/syscall.h>
#include <unistd.h>

#ifndef LANDLOCK_ACCESS_FS_REFER
#define LANDLOCK_ACCESS_FS_REFER (1ULL << 13)
#endif
#ifndef LANDLOCK_ACCESS_FS_TRUNCATE
#define LANDLOCK_ACCESS_FS_TRUNCATE (1ULL << 14)
#endif
#ifndef LANDLOCK_ACCESS_FS_IOCTL_DEV
#define LANDLOCK_ACCESS_FS_IOCTL_DEV (1ULL << 15)
#endif
#ifndef LANDLOCK_ACCESS_FS_RESOLVE_UNIX
#define LANDLOCK_ACCESS_FS_RESOLVE_UNIX (1ULL << 16)
#endif
#ifndef LANDLOCK_ACCESS_NET_BIND_TCP
#define LANDLOCK_ACCESS_NET_BIND_TCP (1ULL << 0)
#define LANDLOCK_ACCESS_NET_CONNECT_TCP (1ULL << 1)
#endif
#ifndef LANDLOCK_ACCESS_NET_BIND_UDP
#define LANDLOCK_ACCESS_NET_BIND_UDP (1ULL << 2)
#define LANDLOCK_ACCESS_NET_CONNECT_SEND_UDP (1ULL << 3)
#endif
#ifndef LANDLOCK_SCOPE_ABSTRACT_UNIX_SOCKET
#define LANDLOCK_SCOPE_ABSTRACT_UNIX_SOCKET (1ULL << 0)
#define LANDLOCK_SCOPE_SIGNAL (1ULL << 1)
#endif

/* The ruleset's first three fields, as every kernel since 5.13 reads them (a
 * kernel that knows fewer takes the rest when they are zero). Our own, so that
 * older headers build it. */
struct ruleset_attr {
  uint64_t handled_access_fs;
  uint64_t handled_access_net;
  uint64_t scoped;
};

#define FS_V1                                                                  \
  (LANDLOCK_ACCESS_FS_EXECUTE | LANDLOCK_ACCESS_FS_WRITE_FILE |                \
   LANDLOCK_ACCESS_FS_READ_FILE | LANDLOCK_ACCESS_FS_READ_DIR |                \
   LANDLOCK_ACCESS_FS_REMOVE_DIR | LANDLOCK_ACCESS_FS_REMOVE_FILE |            \
   LANDLOCK_ACCESS_FS_MAKE_CHAR | LANDLOCK_ACCESS_FS_MAKE_DIR |                \
   LANDLOCK_ACCESS_FS_MAKE_REG | LANDLOCK_ACCESS_FS_MAKE_SOCK |                \
   LANDLOCK_ACCESS_FS_MAKE_FIFO | LANDLOCK_ACCESS_FS_MAKE_BLOCK |              \
   LANDLOCK_ACCESS_FS_MAKE_SYM)

/* The rights a file (not a directory) can hold in a rule. */
#define FILE_RIGHTS                                                            \
  (LANDLOCK_ACCESS_FS_EXECUTE | LANDLOCK_ACCESS_FS_WRITE_FILE |                \
   LANDLOCK_ACCESS_FS_READ_FILE | LANDLOCK_ACCESS_FS_TRUNCATE |                \
   LANDLOCK_ACCESS_FS_IOCTL_DEV)

#define READ (LANDLOCK_ACCESS_FS_READ_FILE | LANDLOCK_ACCESS_FS_READ_DIR)
#define EXEC (READ | LANDLOCK_ACCESS_FS_EXECUTE)
#define DEVICE                                                                 \
  (READ | LANDLOCK_ACCESS_FS_WRITE_FILE | LANDLOCK_ACCESS_FS_TRUNCATE |        \
   LANDLOCK_ACCESS_FS_IOCTL_DEV)
/* Everything but making device nodes, device ioctls and reaching a Unix
 * socket made outside the jail. */
#define WRITE                                                                  \
  ((FS_V1 & ~(LANDLOCK_ACCESS_FS_MAKE_CHAR | LANDLOCK_ACCESS_FS_MAKE_BLOCK)) |   \
   LANDLOCK_ACCESS_FS_REFER | LANDLOCK_ACCESS_FS_TRUNCATE)

/* The largest filter the kernel takes (BPF_MAXINSNS instructions). */
#define FILTER_MAX (4096 * sizeof(struct sock_filter))

static int die(const char *what) {
  fprintf(stderr, "landlock-exec: %s: %s\n", what, strerror(errno));
  return 126;
}

static int usage(void) {
  fprintf(stderr, "usage: landlock-exec --abi | --true\n"
                  "       landlock-exec --seccomp FD [--exec|--write|--device|"
                  "--read PATH]... -- COMMAND [ARG]...\n");
  return 2;
}

/* The kernel's ABI version: 0 when it has no Landlock (not built, or not
 * enabled at boot), -1 after printing any other failure. */
static int abi(void) {
  int version = (int)syscall(SYS_landlock_create_ruleset, NULL, 0,
                             LANDLOCK_CREATE_RULESET_VERSION);
  if (version >= 0) return version;
  if (errno == ENOSYS || errno == EOPNOTSUPP) return 0;
  die("landlock_create_ruleset");
  return -1;
}

/* The network rights a kernel of this ABI version knows. */
static uint64_t handled_net(int version) {
  uint64_t rights = 0;
  if (version >= 4)
    rights |= LANDLOCK_ACCESS_NET_BIND_TCP | LANDLOCK_ACCESS_NET_CONNECT_TCP;
  if (version >= 10)
    rights |=
        LANDLOCK_ACCESS_NET_BIND_UDP | LANDLOCK_ACCESS_NET_CONNECT_SEND_UDP;
  return rights;
}

/* The file-system rights a kernel of this ABI version knows. */
static uint64_t handled(int version) {
  uint64_t rights = FS_V1;
  if (version >= 2) rights |= LANDLOCK_ACCESS_FS_REFER;
  if (version >= 3) rights |= LANDLOCK_ACCESS_FS_TRUNCATE;
  if (version >= 5) rights |= LANDLOCK_ACCESS_FS_IOCTL_DEV;
  if (version >= 9) rights |= LANDLOCK_ACCESS_FS_RESOLVE_UNIX;
  return rights;
}

static int allow(int ruleset, const char *path, uint64_t rights) {
  int fd = open(path, O_PATH | O_CLOEXEC);
  if (fd < 0) return die(path);
  struct stat st;
  if (fstat(fd, &st)) return die(path);
  if (!S_ISDIR(st.st_mode)) rights &= FILE_RIGHTS;
  struct landlock_path_beneath_attr rule = {.allowed_access = rights,
                                            .parent_fd = fd};
  if (syscall(SYS_landlock_add_rule, ruleset, LANDLOCK_RULE_PATH_BENEATH, &rule,
              0))
    return die(path);
  close(fd);
  return 0;
}

/* Reads the whole filter from `fd`, closes it, and loads it. */
static int load_filter(int fd) {
  static unsigned char bytes[FILTER_MAX + 1];
  size_t size = 0;
  for (;;) {
    ssize_t n = read(fd, bytes + size, sizeof bytes - size);
    if (n < 0 && errno == EINTR) continue;
    if (n < 0) return die("reading the seccomp filter");
    if (n == 0) break;
    size += (size_t)n;
    if (size > FILTER_MAX) {
      fprintf(stderr, "landlock-exec: the seccomp filter is too large\n");
      return 126;
    }
  }
  close(fd);
  if (size == 0 || size % sizeof(struct sock_filter)) {
    fprintf(stderr, "landlock-exec: the seccomp filter is not whole\n");
    return 126;
  }
  struct sock_fprog program = {
      .len = (unsigned short)(size / sizeof(struct sock_filter)),
      .filter = (struct sock_filter *)bytes};
  if (prctl(PR_SET_SECCOMP, SECCOMP_MODE_FILTER, &program))
    return die("loading the seccomp filter");
  return 0;
}

int main(int argc, char **argv) {
  if (argc == 2 && !strcmp(argv[1], "--true")) return 0;
  if (argc == 2 && !strcmp(argv[1], "--abi")) {
    int version = abi();
    if (version < 0) return 126;
    printf("%d\n", version);
    return 0;
  }
  int version = abi();
  if (version < 0) return 126;
  if (version == 0) {
    fprintf(stderr, "landlock-exec: the kernel has no Landlock\n");
    return 126;
  }
  uint64_t known = handled(version);
  // Without it, neither the ruleset nor the filter may be applied unprivileged.
  if (prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0)) return die("no_new_privs");
  struct ruleset_attr attr = {
      .handled_access_fs = known,
      .handled_access_net = handled_net(version),
      .scoped = version >= 6 ? LANDLOCK_SCOPE_ABSTRACT_UNIX_SOCKET |
                                   LANDLOCK_SCOPE_SIGNAL
                             : 0};
  int ruleset =
      (int)syscall(SYS_landlock_create_ruleset, &attr, sizeof attr, 0);
  if (ruleset < 0) return die("landlock_create_ruleset");

  int filter = -1, i = 1;
  for (; i < argc; i++) {
    const char *flag = argv[i];
    if (!strcmp(flag, "--")) break;
    if (i + 1 >= argc) return usage();
    const char *value = argv[++i];
    uint64_t rights;
    if (!strcmp(flag, "--seccomp")) {
      char *end;
      long fd = strtol(value, &end, 10);
      if (*value == '\0' || *end != '\0' || fd < 3 || fd > 1023) return usage();
      filter = (int)fd;
      continue;
    } else if (!strcmp(flag, "--exec"))
      rights = EXEC;
    else if (!strcmp(flag, "--write"))
      rights = WRITE;
    else if (!strcmp(flag, "--device"))
      rights = DEVICE;
    else if (!strcmp(flag, "--read"))
      rights = READ;
    else
      return usage();
    int failed = allow(ruleset, value, rights & known);
    if (failed) return failed;
  }
  // A command, and a filter: a jail is never started without its filter.
  if (i + 1 >= argc || filter < 0) return usage();

  if (syscall(SYS_landlock_restrict_self, ruleset, 0))
    return die("landlock_restrict_self");
  close(ruleset);
  int failed = load_filter(filter);
  if (failed) return failed;
  execvp(argv[i + 1], argv + i + 1);
  return die(argv[i + 1]);
}
