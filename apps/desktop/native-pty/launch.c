#define _GNU_SOURCE
#include <err.h>
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <stdint.h>
#include <inttypes.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/ioctl.h>
#include <sys/syscall.h>
#include <time.h>
#include <unistd.h>
#include "registered-directory.h"

// argv is constructed by the supervisor. Every path identifies a synthetic fixture.
static void identity(int fd, const char *dev, const char *ino, mode_t type) {
    struct stat st;
    if (fd < 0 || fstat(fd, &st) || (st.st_mode & S_IFMT) != type ||
        (uintmax_t)st.st_dev != strtoumax(dev, NULL, 10) ||
        (uintmax_t)st.st_ino != strtoumax(ino, NULL, 10))
        errx(125, "fixture identity changed");
}

static void own_scope(const char *expected) {
    FILE *file = fopen("/proc/self/cgroup", "re");
    char line[PATH_MAX];
    if (!file || !fgets(line, sizeof line, file)) errx(125, "scope unavailable");
    fclose(file);
    line[strcspn(line, "\n")] = 0;
    const char *last = strrchr(line, '/');
    if (strncmp(line, "0::/", 4) || !last || strcmp(last + 1, expected))
        errx(125, "scope admission refused");
}

int main(int argc, char **argv) {
    if (!getuid() || geteuid() != getuid()) return 125;
    if (argc >= 3 && !strcmp(argv[1], "--tty")) {
        // The supervisor starts this stage in a new POSIX session with the slave on all stdio.
        if (ioctl(STDIN_FILENO, TIOCSCTTY, 0) || tcsetpgrp(STDIN_FILENO, getpgrp()))
            err(125, "cannot acquire controlling terminal");
        execve("/usr/bin/systemd-run", &argv[2], environ);
        err(125, "cannot start user scope");
    }
    if (argc < 14 || strcmp(argv[10], "--registered")) return 125;
    const char *unit = argv[1], *gate = argv[2], *home = argv[3];
    own_scope(unit);
    const int shell = 13;
    int dir = registered_directory(argv[4], argv[5], argv[6], argv[11], argv[12]);
    identity(dir, argv[5], argv[6], S_IFDIR);
    int executable = open(argv[7], O_RDONLY | O_NOFOLLOW | O_NONBLOCK | O_CLOEXEC);
    identity(executable, argv[8], argv[9], S_IFREG);
    {
        struct stat shell_stat;
        if (fstat(executable, &shell_stat) || shell_stat.st_uid != 0 ||
            (shell_stat.st_mode & 06022) || !(shell_stat.st_mode & 0111))
            errx(125, "system shell identity refused");
    }
    int gatefd = open(gate, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC);
    if (gatefd < 0) err(125, "fixture gate");

    // Publish readiness only after both the project and executable have been pinned.
    int marker = openat(gatefd, "ready", O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW | O_CLOEXEC, 0600);
    if (marker < 0) err(125, "fixture readiness");
    close(marker);
    int release = -1;
    for (int i = 0; i < 500 && release < 0; ++i) {
        release = openat(gatefd, "release", O_PATH | O_NOFOLLOW | O_CLOEXEC);
        if (release >= 0) break;
        if (errno != ENOENT) err(125, "fixture release");
        nanosleep(&(struct timespec){ .tv_nsec = 10000000 }, NULL);
    }
    if (release < 0) errx(125, "fixture release expired");
    struct stat marker_stat, gate_stat;
    if (fstat(release, &marker_stat) || !S_ISREG(marker_stat.st_mode) ||
        marker_stat.st_uid != getuid() || marker_stat.st_nlink != 1 || (marker_stat.st_mode & 077) ||
        fstat(gatefd, &gate_stat) || gate_stat.st_uid != getuid() || (gate_stat.st_mode & 077))
        errx(125, "fixture release ownership");
    close(release);
    close(gatefd);
    own_scope(unit);

    {
        int current = registered_directory(argv[4], argv[5], argv[6], argv[11], argv[12]);
        close(current);
        if (fchdir(dir)) err(125, "registered cwd");
        close(dir);
    }
    int current_executable = open(argv[7], O_RDONLY | O_NOFOLLOW | O_NONBLOCK | O_CLOEXEC);
    identity(current_executable, argv[8], argv[9], S_IFREG);
    struct stat final_shell;
    if (fstat(executable, &final_shell) || final_shell.st_uid != 0 ||
        (final_shell.st_mode & 06022) || !(final_shell.st_mode & 0111))
        errx(125, "system shell identity refused");
    close(current_executable);
    // Keep only stdio and the checked exec descriptor. Linux close_range is required.
    if ((executable > 3 && syscall(SYS_close_range, 3U, (unsigned)executable - 1, 0)) ||
        syscall(SYS_close_range, (unsigned)executable + 1, UINT_MAX, 0))
        err(125, "descriptor cleanup");
    // Fish probes terminal features on modern releases. The reduced profile relies on no emulator replies.
    const char *term = !strcmp(argv[shell], "fish") ? "dumb" : "xterm-256color";
    if (clearenv() || setenv("HOME", home, 1) || setenv("XDG_CONFIG_HOME", home, 1) ||
        setenv("XDG_DATA_HOME", home, 1) || setenv("XDG_CACHE_HOME", home, 1) ||
        setenv("TMPDIR", home, 1) || setenv("PATH", "/usr/bin:/bin", 1) ||
        setenv("TERM", term, 1) || setenv("LANG", "C.UTF-8", 1) ||
        setenv("HISTFILE", "/dev/null", 1) || setenv("fish_history", "", 1))
        errx(125, "fixture environment");
    umask(077);
    fexecve(executable, &argv[shell], environ);
    err(125, "fixture exec");
}
