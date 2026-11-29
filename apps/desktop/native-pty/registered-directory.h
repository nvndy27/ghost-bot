#include <linux/openat2.h>
#include <sys/sysmacros.h>

static uintmax_t number(const char *text) {
    if (!*text || strspn(text, "0123456789") != strlen(text))
        errx(125, "invalid numeric identity");
    errno = 0;
    uintmax_t value = strtoumax(text, NULL, 10);
    if (errno) errx(125, "invalid numeric identity");
    return value;
}

static int registered_directory(const char *path, const char *device, const char *inode,
                                const char *birth, const char *mount) {
    struct open_how how = {
        .flags = O_PATH | O_DIRECTORY | O_CLOEXEC,
        .resolve = RESOLVE_NO_SYMLINKS | RESOLVE_NO_MAGICLINKS,
    };
    if (path[0] != '/') errx(125, "absolute directory required");
    int fd = syscall(SYS_openat2, AT_FDCWD, path, &how, sizeof how);
    if (fd < 0) err(125, "registered directory unavailable");
    struct statx st;
    unsigned mask = STATX_TYPE | STATX_INO | STATX_BTIME | STATX_MNT_ID;
    if (statx(fd, "", AT_EMPTY_PATH, mask, &st) || (st.stx_mask & mask) != mask)
        errx(125, "registered directory identity unavailable");
    if (!S_ISDIR(st.stx_mode) || st.stx_ino != number(inode) ||
        makedev(st.stx_dev_major, st.stx_dev_minor) != number(device) ||
        st.stx_mnt_id != number(mount) || st.stx_btime.tv_sec < 0 ||
        (uintmax_t)st.stx_btime.tv_sec > (UINTMAX_MAX - st.stx_btime.tv_nsec) / UINT64_C(1000000000) ||
        (uintmax_t)st.stx_btime.tv_sec * UINT64_C(1000000000) + st.stx_btime.tv_nsec != number(birth))
        errx(125, "registered directory identity changed");
    return fd;
}
