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
#include "system-executable.h"

// argv is constructed by the supervisor. mode is "reduced" (fixtures and review: private HOME, no startup files, tight
// limits) or "user" (the person's own shell environment). program is "-" or an absolute path typed into that shell.
static const char *const desktop[] = { "DISPLAY", "WAYLAND_DISPLAY", "XAUTHORITY", "XDG_RUNTIME_DIR", "DBUS_SESSION_BUS_ADDRESS",
    "XDG_CURRENT_DESKTOP", "XDG_SESSION_TYPE", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_STATE_HOME",
    "XDG_DATA_DIRS", "XDG_CONFIG_DIRS", "SSH_AUTH_SOCK", "LANG", "LC_ALL", "LC_CTYPE", "USER", "LOGNAME" };
enum { desktop_count = sizeof desktop / sizeof *desktop };

static void user_environment(const char *home, const char *shell) {
    const char *values[desktop_count];
    char path[PATH_MAX + 64];
    for (int i = 0; i < desktop_count; i++) values[i] = getenv(desktop[i]);
    int length = snprintf(path, sizeof path, "%s/.local/bin:/usr/local/bin:/usr/bin:/bin", home);
    if (home[0] != '/' || length < 0 || (size_t)length >= sizeof path) errx(125, "home directory refused");
    if (clearenv() || setenv("HOME", home, 1) || setenv("SHELL", shell, 1) || setenv("PATH", path, 1) ||
        setenv("TERM", "xterm-256color", 1) || setenv("COLORTERM", "truecolor", 1) || setenv("TERM_PROGRAM", "GhostBot", 1))
        errx(125, "shell environment");
    for (int i = 0; i < desktop_count; i++)
        if (values[i] && setenv(desktop[i], values[i], 1)) errx(125, "shell environment");
}

static void identity(int fd, const char *dev, const char *ino, mode_t type) {
    struct stat st;
    if (fd < 0 || fstat(fd, &st) || (st.st_mode & S_IFMT) != type ||
        (uintmax_t)st.st_dev != number(dev) ||
        (uintmax_t)st.st_ino != number(ino))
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
    if (argc == 17 && !strcmp(argv[1], "--tty")) {
        const char *unit = argv[2];
        int user = !strcmp(argv[15], "user");
        if (strlen(unit) != 48 || strncmp(unit, "ghost-v23-", 10) ||
            strspn(unit + 10, "0123456789abcdef") != 32 || strcmp(unit + 42, ".scope") ||
            argv[0][0] != '/')
            errx(125, "fixture scope request refused");
        char self[PATH_MAX];
        ssize_t length = readlink("/proc/self/exe", self, sizeof self - 1);
        if (length < 0 || (size_t)length >= sizeof self - 1) errx(125, "launcher path unavailable");
        self[length] = 0;
        if (strcmp(self, argv[0])) errx(125, "launcher path changed");
        system_loader();
        system_directory("/usr/bin");
        int manager = open_system_file("/usr/bin/systemd-run", 1);
        char option[64];
        snprintf(option, sizeof option, "--unit=%s", unit);
        char *args[] = { "systemd-run", "--user", "--scope", "--quiet", "--collect", option,
            user ? "--property=TasksMax=8192" : "--property=TasksMax=64",
            user ? "--property=MemoryMax=infinity" : "--property=MemoryMax=128M", "--property=TimeoutStopSec=2s", "--",
            self, argv[2], argv[3], argv[4], argv[5], argv[6], argv[7], argv[8], argv[9], argv[10],
            argv[11], argv[12], argv[13], argv[14], argv[15], argv[16], NULL };
        char runtime[64], bus[128];
        snprintf(runtime, sizeof runtime, "XDG_RUNTIME_DIR=/run/user/%ju", (uintmax_t)getuid());
        snprintf(bus, sizeof bus, "DBUS_SESSION_BUS_ADDRESS=unix:path=%s/bus", runtime + 16);
        char *env[] = { "PATH=/usr/bin:/bin", "LANG=C.UTF-8", runtime, bus, NULL };
        if (ioctl(STDIN_FILENO, TIOCSCTTY, 0) || tcsetpgrp(STDIN_FILENO, getpgrp()))
            err(125, "cannot acquire controlling terminal");
        // systemd-run passes its environment on; the second stage keeps only the names listed above.
        fexecve(manager, args, user ? environ : env);
        err(125, "cannot start user scope");
    }
    if (argc != 16 || strcmp(argv[10], "--registered")) return 125;
    const char *unit = argv[1], *gate = argv[2], *home = argv[3];
    const char *program = argv[15];
    int user = !strcmp(argv[14], "user");
    if ((!user && strcmp(argv[14], "reduced")) || (strcmp(program, "-") && (!user || program[0] != '/')))
        errx(125, "shell mode refused");
    own_scope(unit);
    int fish = !strcmp(argv[7], "/usr/bin/fish");
    if (!fish && strcmp(argv[7], "/usr/bin/bash")) errx(125, "shell profile refused");
    int dir = registered_directory(argv[4], argv[5], argv[6], argv[11], argv[12]);
    identity(dir, argv[5], argv[6], S_IFDIR);
    system_directory("/usr/bin");
    system_loader();
    int executable = open_system_file(argv[7], 1);
    identity(executable, argv[8], argv[9], S_IFREG);
    // A pinned inode can still be written. Validate and execute the same sealed bytes.
    int image = seal_shell_image(executable);
    shell_elf(image);
    shell_digest(image, argv[13]);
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
    system_directory("/usr/bin");
    system_loader();
    int current_executable = open_system_file(argv[7], 1);
    identity(current_executable, argv[8], argv[9], S_IFREG);
    close(current_executable);
    system_file(executable, 1);
    shell_digest(executable, argv[13]);
    close(executable);
    // Keep only stdio and the checked exec descriptor. Linux close_range is required.
    if ((image > 3 && syscall(SYS_close_range, 3U, (unsigned)image - 1, 0)) ||
        syscall(SYS_close_range, (unsigned)image + 1, UINT_MAX, 0))
        err(125, "descriptor cleanup");
    if (user) {
        user_environment(home, argv[7]);
        // The login shell loads the person's own startup files. After the program ends, the same pane is a normal shell.
        char *bash_login[] = { "bash", "-l", "-i", NULL };
        char *fish_login[] = { "fish", "-l", "-i", NULL };
        char *bash_program[] = { "bash", "-l", "-i", "-c", "\"$0\"; exec /usr/bin/bash -l -i", argv[15], NULL };
        char *fish_program[] = { "fish", "-l", "-i", "-c", "$argv[1]; exec /usr/bin/fish -l -i", argv[15], NULL };
        int plain = !strcmp(program, "-");
        fexecve(image, fish ? (plain ? fish_login : fish_program) : (plain ? bash_login : bash_program), environ);
        err(125, "shell exec");
    }
    // Fish probes terminal features on modern releases. The reduced profile relies on no emulator replies.
    const char *term = fish ? "dumb" : "xterm-256color";
    if (clearenv() || setenv("HOME", home, 1) || setenv("XDG_CONFIG_HOME", home, 1) ||
        setenv("XDG_DATA_HOME", home, 1) || setenv("XDG_CACHE_HOME", home, 1) ||
        setenv("TMPDIR", home, 1) || setenv("PATH", "/usr/bin:/bin", 1) ||
        setenv("TERM", term, 1) || setenv("LANG", "C.UTF-8", 1) ||
        setenv("HISTFILE", "/dev/null", 1) || setenv("fish_history", "", 1))
        errx(125, "fixture environment");
    umask(077);
    char *bash_args[] = { "bash", "--noprofile", "--norc", "-i", NULL };
    char *fish_args[] = { "fish", "--no-config", "-i", NULL };
    fexecve(image, fish ? fish_args : bash_args, environ);
    err(125, "fixture exec");
}
