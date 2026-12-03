#include <elf.h>
#include <linux/memfd.h>
#include <sys/statvfs.h>
#include <sys/wait.h>

/* Stable Linux UAPI values for builders with older headers. Keep both flags
 * mandatory at runtime: a kernel that rejects either still aborts the launch. */
#ifndef MFD_EXEC
#define MFD_EXEC 0x0010U
#endif
#ifndef F_SEAL_EXEC
#define F_SEAL_EXEC 0x0020
#endif

static int seal_shell_image(int source) {
    struct stat st;
    if (fstat(source, &st) || st.st_size <= 0 || st.st_size > 32 * 1024 * 1024)
        errx(125, "shell image size refused");
    int image = syscall(SYS_memfd_create, "ghost-shell", MFD_CLOEXEC | MFD_ALLOW_SEALING | MFD_EXEC);
    if (image < 0) err(125, "sealed shell image unavailable");
    char buffer[65536];
    for (off_t offset = 0; offset < st.st_size;) {
        size_t remaining = (size_t)(st.st_size - offset);
        ssize_t bytes = pread(source, buffer, remaining < sizeof buffer ? remaining : sizeof buffer, offset);
        if (bytes < 0 && errno == EINTR) continue;
        if (bytes <= 0) errx(125, "shell image read failed");
        for (ssize_t written = 0; written < bytes;) {
            ssize_t result = write(image, buffer + written, (size_t)(bytes - written));
            if (result < 0 && errno == EINTR) continue;
            if (result <= 0) err(125, "shell image write failed");
            written += result;
        }
        offset += bytes;
    }
    if (fchmod(image, 0500) ||
        fcntl(image, F_ADD_SEALS, F_SEAL_WRITE | F_SEAL_GROW | F_SEAL_SHRINK | F_SEAL_EXEC | F_SEAL_SEAL))
        err(125, "shell image sealing failed");
    return image;
}

static void system_file(int fd, int executable) {
    struct stat st;
    if (fd < 0 || fstat(fd, &st) || !S_ISREG(st.st_mode) || st.st_uid != 0 ||
        (st.st_mode & 06022) || (executable && !(st.st_mode & 0111)))
        errx(125, "system file ownership refused");
    if (executable) {
        struct statvfs fs;
        if (fstatvfs(fd, &fs) || (fs.f_flag & ST_NOEXEC)) errx(125, "system executable mount refused");
    }
}

static void system_directory(const char *path) {
    int fd = open(path, O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC | O_PATH);
    struct stat st;
    if (fd < 0 || fstat(fd, &st) || st.st_uid != 0 || (st.st_mode & 022))
        errx(125, "system directory ownership refused");
    close(fd);
}

static int open_system_file(const char *path, int executable) {
    struct open_how how = {
        .flags = O_RDONLY | O_NONBLOCK | O_CLOEXEC,
        .resolve = RESOLVE_NO_SYMLINKS | RESOLVE_NO_MAGICLINKS,
    };
    int fd = syscall(SYS_openat2, AT_FDCWD, path, &how, sizeof how);
    system_file(fd, executable);
    return fd;
}

static void system_loader(void) {
    system_directory("/");
    system_directory("/usr");
    system_directory("/usr/lib64");
    system_directory("/etc");
    int loader = open_system_file("/usr/lib64/ld-linux-x86-64.so.2", 1);
    struct stat canonical, alias;
    char target[32];
    ssize_t length = readlink("/lib64", target, sizeof target);
    if (length >= 0 && !((length == 9 && !memcmp(target, "usr/lib64", 9)) ||
                        (length == 10 && !memcmp(target, "/usr/lib64", 10))))
        errx(125, "system ELF interpreter alias refused");
    if (lstat("/lib64", &alias) || alias.st_uid != 0 || (S_ISLNK(alias.st_mode) && length < 0) ||
        (!S_ISLNK(alias.st_mode) && (!S_ISDIR(alias.st_mode) || (alias.st_mode & 022))) ||
        fstat(loader, &canonical) || stat("/lib64/ld-linux-x86-64.so.2", &alias) ||
        canonical.st_dev != alias.st_dev || canonical.st_ino != alias.st_ino)
        errx(125, "system ELF interpreter refused");
    close(loader);
    struct stat preload;
    if (!lstat("/etc/ld.so.preload", &preload) || errno != ENOENT)
        errx(125, "system loader preload configuration refused");
    int cache = open("/etc/ld.so.cache", O_RDONLY | O_CLOEXEC | O_NOFOLLOW | O_NONBLOCK);
    if (cache >= 0) {
        system_file(cache, 0);
        close(cache);
    } else if (errno != ENOENT) {
        errx(125, "system loader cache refused");
    }
}

static void shell_elf(int fd) {
    static const char interpreter[] = "/lib64/ld-linux-x86-64.so.2";
    Elf64_Ehdr elf;
    if (pread(fd, &elf, sizeof elf, 0) != sizeof elf || memcmp(elf.e_ident, ELFMAG, SELFMAG) ||
        elf.e_ident[EI_CLASS] != ELFCLASS64 || elf.e_ident[EI_DATA] != ELFDATA2LSB ||
        elf.e_machine != EM_X86_64 || (elf.e_type != ET_EXEC && elf.e_type != ET_DYN) ||
        elf.e_phentsize != sizeof(Elf64_Phdr) || elf.e_phnum > 128 || elf.e_phoff > 32 * UINT64_C(1024) * 1024)
        errx(125, "shell ELF format refused");
    int interpreters = 0;
    for (unsigned i = 0; i < elf.e_phnum; i++) {
        Elf64_Phdr ph;
        if (pread(fd, &ph, sizeof ph, (off_t)(elf.e_phoff + i * sizeof ph)) != sizeof ph)
            errx(125, "shell ELF header unreadable");
        if (ph.p_type == PT_INTERP) {
            char path[sizeof interpreter];
            if (++interpreters != 1 || ph.p_filesz != sizeof path || ph.p_offset > 32 * UINT64_C(1024) * 1024 ||
                pread(fd, path, sizeof path, (off_t)ph.p_offset) != sizeof path ||
                memcmp(path, interpreter, sizeof path))
                errx(125, "shell ELF interpreter refused");
        }
        if (ph.p_type == PT_DYNAMIC) {
            if (ph.p_filesz % sizeof(Elf64_Dyn) || ph.p_filesz > 65536 || ph.p_offset > 32 * UINT64_C(1024) * 1024)
                errx(125, "shell ELF dynamic table refused");
            for (uint64_t offset = 0; offset < ph.p_filesz; offset += sizeof(Elf64_Dyn)) {
                Elf64_Dyn entry;
                if (pread(fd, &entry, sizeof entry, (off_t)(ph.p_offset + offset)) != sizeof entry)
                    errx(125, "shell ELF dynamic table unreadable");
                if (entry.d_tag == DT_NULL) break;
                if (entry.d_tag == DT_RPATH || entry.d_tag == DT_RUNPATH ||
                    entry.d_tag == DT_AUDIT || entry.d_tag == DT_DEPAUDIT ||
                    entry.d_tag == DT_FILTER || entry.d_tag == DT_AUXILIARY)
                    errx(125, "shell ELF loader override refused");
            }
        }
    }
    if (interpreters != 1) errx(125, "shell ELF interpreter required");
}

static void shell_digest(int fd, const char *expected) {
    struct stat before, after;
    if (strlen(expected) != 64 || strspn(expected, "0123456789abcdef") != 64 ||
        fstat(fd, &before) || before.st_size <= 0 || before.st_size > 32 * 1024 * 1024 ||
        lseek(fd, 0, SEEK_SET) != 0)
        errx(125, "shell digest input refused");
    int hasher = open_system_file("/usr/bin/sha256sum", 1);
    int output[2];
    if (pipe2(output, O_CLOEXEC)) err(125, "shell digest pipe");
    pid_t child = fork();
    if (child < 0) err(125, "shell digest startup");
    if (child == 0) {
        if (dup2(fd, STDIN_FILENO) < 0 || dup2(output[1], STDOUT_FILENO) < 0 ||
            (hasher > 3 && syscall(SYS_close_range, 3U, (unsigned)hasher - 1, 0)) ||
            syscall(SYS_close_range, (unsigned)hasher + 1, UINT_MAX, 0))
            _exit(125);
        char *const args[] = { "sha256sum", NULL };
        char *const env[] = { "LANG=C", NULL };
        fexecve(hasher, args, env);
        _exit(125);
    }
    close(output[1]);
    close(hasher);
    char digest[69];
    size_t used = 0;
    while (used < sizeof digest) {
        ssize_t bytes = read(output[0], digest + used, sizeof digest - used);
        if (bytes < 0 && errno == EINTR) continue;
        if (bytes <= 0) break;
        used += (size_t)bytes;
    }
    close(output[0]);
    int status = 0;
    pid_t finished;
    do { finished = waitpid(child, &status, 0); } while (finished < 0 && errno == EINTR);
    if (finished != child || !WIFEXITED(status) || WEXITSTATUS(status) || used != 68 ||
        memcmp(digest, expected, 64) || memcmp(digest + 64, "  -\n", 4) ||
        fstat(fd, &after) || before.st_size != after.st_size ||
        before.st_ctim.tv_sec != after.st_ctim.tv_sec || before.st_ctim.tv_nsec != after.st_ctim.tv_nsec)
        errx(125, "shell executable content changed");
}
