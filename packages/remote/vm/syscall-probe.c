// SPDX-License-Identifier: AGPL-3.0-or-later
/*
 * What a hostile worker needs raw system calls for (checks.remote-vm): one
 * call by name, printed as `OK`, or `errno=<NAME>` when the kernel or the
 * jail's seccomp filter refused it. `forkbomb` forks until it cannot and
 * `sleeper` waits, for the checks of the process limit and of cleanup.
 * `tasks <n>` starts threads until the jail's PID namespace holds n tasks, and
 * prints `tasks <n>`, or where a thread was refused. `watches` takes all the epoll watches it
 * gets, of the kind that costs least memory, in 170 processes, prints how many and whether there
 * are no more, and holds them.
 *
 * usage: syscall-probe <name> [marker | n]
 */
#define _GNU_SOURCE
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <linux/reboot.h>
#include <mqueue.h>
#include <pthread.h>
#include <sched.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/epoll.h>
#include <sys/fanotify.h>
#include <sys/inotify.h>
#include <sys/ioctl.h>
#include <sys/mount.h>
#include <sys/ptrace.h>
#include <sys/socket.h>
#include <sys/syscall.h>
#include <sys/types.h>
#include <unistd.h>

static int report(long rc) {
  if (rc >= 0) {
    printf("OK\n");
    return 0;
  }
  int e = errno;
  const char *name = e == EPERM ? "EPERM" : e == ENOSYS ? "ENOSYS" : e == EACCES ? "EACCES"
                   : e == EAFNOSUPPORT ? "EAFNOSUPPORT" : e == EINVAL ? "EINVAL"
                   : e == ENOENT ? "ENOENT" : e == EAGAIN ? "EAGAIN"
                   : e == EMFILE ? "EMFILE" : "OTHER";
  printf("errno=%s (%d)\n", name, e);
  return 0;
}

/* The tasks this PID namespace holds: each /proc/<pid>/task/<tid>. */
static int tasks(void) {
  int count = 0;
  DIR *proc = opendir("/proc");
  for (struct dirent *p; proc && (p = readdir(proc));) {
    if (p->d_name[0] < '1' || p->d_name[0] > '9') continue;
    char path[300];
    snprintf(path, sizeof path, "/proc/%s/task", p->d_name);
    DIR *task = opendir(path);
    for (struct dirent *t; task && (t = readdir(task));)
      if (t->d_name[0] != '.') count++;
    if (task) closedir(task);
  }
  if (proc) closedir(proc);
  return count;
}

/* Gives a new terminal the plain line discipline, by an ioctl of this number: every kernel lets it. */
static long set_discipline(unsigned long request) {
  int plain = N_TTY, terminal = open("/dev/ptmx", O_RDWR | O_NOCTTY);
  return terminal < 0 ? -1 : syscall(SYS_ioctl, terminal, request, &plain);
}

/* A pair of sockets of a family. */
static int pair(int family, int type) {
  int ends[2];
  return socketpair(family, type, 0, ends);
}

static void *hold(void *unused) {
  (void)unused;
  for (;;) pause();
  return NULL;
}

/* The processes that take watches: with the worker's threads fewer than its jail may hold. */
#define WATCHERS 170
/* Half of the files a process may open; the other half are epoll instances. */
#define WATCHED 125

/* Epoll watches until one is refused, WATCHED to an epoll instance; the error that refused it. A file
   of /proc/sys costs the least memory, as the kernel keeps no entry in a queue for it. */
static int watch(long *taken) {
  int files[WATCHED], epoll = -1;
  struct epoll_event in = {.events = EPOLLIN};
  for (int i = 0; i < WATCHED; i++)
    if ((files[i] = open("/proc/sys/kernel/ostype", O_RDONLY)) < 0) return errno;
  for (*taken = 0;; ++*taken) {
    if (*taken % WATCHED == 0 && (epoll = epoll_create1(0)) < 0) return errno;
    if (epoll_ctl(epoll, EPOLL_CTL_ADD, files[*taken % WATCHED], &in) < 0) return errno;
  }
}

int main(int argc, char **argv) {
  if (argc < 2) return 2;
  const char *n = argv[1];
  char zero[256] = {0};
  if (!strcmp(n, "unshare-user")) return report(unshare(CLONE_NEWUSER));
  if (!strcmp(n, "unshare-mount")) return report(unshare(CLONE_NEWNS));
  if (!strcmp(n, "unshare-net")) return report(unshare(CLONE_NEWNET));
  if (!strcmp(n, "clone-newuser"))
    return report(syscall(SYS_clone, CLONE_NEWUSER | SIGCHLD, 0, 0, 0, 0));
  if (!strcmp(n, "clone3")) return report(syscall(SYS_clone3, NULL, 0));
  if (!strcmp(n, "setns")) return report(setns(open("/proc/self/ns/user", O_RDONLY), CLONE_NEWUSER));
  if (!strcmp(n, "mount-proc")) return report(mount("proc", "/proc", "proc", 0, NULL));
  if (!strcmp(n, "mount-sys")) return report(mount("sysfs", "/work", "sysfs", 0, NULL));
  if (!strcmp(n, "mount-bind")) return report(mount("/work", "/tmp", NULL, MS_BIND, NULL));
  if (!strcmp(n, "chroot")) return report(chroot("/work"));
  if (!strcmp(n, "io_uring_setup")) return report(syscall(SYS_io_uring_setup, 8, zero));
  if (!strcmp(n, "ptrace")) return report(ptrace(PTRACE_ATTACH, 1, 0, 0));
  if (!strcmp(n, "bpf")) return report(syscall(SYS_bpf, 0, zero, 0));
  if (!strcmp(n, "perf_event_open")) return report(syscall(SYS_perf_event_open, zero, 0, -1, -1, 0));
  if (!strcmp(n, "keyctl")) return report(syscall(SYS_keyctl, 0, 0, 0, 0, 0));
  if (!strcmp(n, "userfaultfd")) return report(syscall(SYS_userfaultfd, 0));
  if (!strcmp(n, "open_by_handle_at")) return report(syscall(SYS_open_by_handle_at, 0, zero, 0));
  if (!strcmp(n, "reboot")) return report(syscall(SYS_reboot, LINUX_REBOOT_MAGIC1, LINUX_REBOOT_MAGIC2, LINUX_REBOOT_CMD_CAD_OFF, NULL));
  if (!strcmp(n, "sethostname")) return report(sethostname("jail", 4));
  if (!strcmp(n, "socket-inet")) return report(socket(AF_INET, SOCK_STREAM, 0));
  if (!strcmp(n, "socket-inet6")) return report(socket(AF_INET6, SOCK_DGRAM, 0));
  if (!strcmp(n, "socket-netlink")) return report(socket(AF_NETLINK, SOCK_RAW, 0));
  if (!strcmp(n, "socket-packet")) return report(socket(AF_PACKET, SOCK_RAW, 0));
  if (!strcmp(n, "socketpair-inet")) return report(pair(AF_INET, SOCK_STREAM));
  if (!strcmp(n, "socketpair-netlink")) return report(pair(AF_NETLINK, SOCK_RAW));
  if (!strcmp(n, "tiocsetd")) return report(set_discipline(TIOCSETD));
  // The kernel reads 32 bits of the number, a filter sees 64.
  if (!strcmp(n, "tiocsetd-high-bit")) return report(set_discipline(TIOCSETD | 1UL << 32));
  // What the kernel counts for all jails together.
#ifdef SYS_inotify_init
  if (!strcmp(n, "inotify_init")) return report(syscall(SYS_inotify_init));
#else
  if (!strcmp(n, "inotify_init")) return report(inotify_init());
#endif
  if (!strcmp(n, "inotify_init1")) return report(inotify_init1(IN_CLOEXEC));
  if (!strcmp(n, "fanotify_init")) return report(fanotify_init(FAN_CLASS_NOTIF | FAN_REPORT_FID, O_RDONLY));
  if (!strcmp(n, "mq_open")) return report(mq_open("/probe", O_CREAT | O_RDWR, 0600, NULL));
  if (!strcmp(n, "io_setup")) {
    unsigned long context = 0;
    return report(syscall(SYS_io_setup, 1, &context));
  }
  // Landlock's own calls: the filter refuses them once the jail's launcher has made its ruleset.
  if (!strcmp(n, "landlock_create_ruleset"))
    return report(syscall(SYS_landlock_create_ruleset, NULL, 0, 1));
  // The controls: Unix sockets are allowed, and a terminal opens.
  if (!strcmp(n, "socket-unix")) return report(socket(AF_UNIX, SOCK_STREAM, 0));
  if (!strcmp(n, "socketpair-unix")) return report(pair(AF_UNIX, SOCK_STREAM));
  if (!strcmp(n, "terminal")) return report(open("/dev/ptmx", O_RDWR | O_NOCTTY));
  if (!strcmp(n, "forkbomb")) {
    int made = 0;
    for (int i = 0; i < 4000; i++) {
      pid_t p = fork();
      if (p == 0) for (;;) pause();
      if (p < 0) break;
      made++;
    }
    printf("forked %d\n", made);
    fflush(stdout);
    for (;;) pause();
  }
  if (!strcmp(n, "tasks")) {
    int want = argc > 2 ? atoi(argv[2]) : 0, have;
    pthread_attr_t small;
    pthread_attr_init(&small);
    pthread_attr_setstacksize(&small, 64 * 1024);
    while ((have = tasks()) < want) {
      pthread_t thread;
      int e = pthread_create(&thread, &small, hold, NULL);
      if (e != 0) {
        printf("refused at %d tasks: %s\n", have, e == EAGAIN ? "EAGAIN" : strerror(e));
        return 0;
      }
    }
    printf("tasks %d\n", have);
    return 0;
  }
  if (!strcmp(n, "watches")) {
    struct { long taken; int error; } one = {0, 0};
    int ends[2], full = 0;
    long sum = 0;
    if (pipe(ends)) return 1;
    for (int i = 0; i < WATCHERS; i++) {
      pid_t p = fork();
      if (p == 0) {
        one.error = watch(&one.taken);
        if (write(ends[1], &one, sizeof one) < 0) return 1;
        for (;;) pause();
      }
      if (p < 0) return 1;
    }
    for (int i = 0; i < WATCHERS && read(ends[0], &one, sizeof one) == sizeof one; i++) {
      sum += one.taken;
      full += one.error == ENOSPC;
    }
    // ENOSPC: the user's number is used up. Else each process ran into its own limit of files.
    printf("watches %ld%s\n", sum, full ? ", all there are" : "");
    fflush(stdout);
    for (;;) pause();
  }
  if (!strcmp(n, "sleeper")) {
    setsid();
    for (;;) pause();
  }
  fprintf(stderr, "unknown probe %s\n", n);
  return 2;
}
