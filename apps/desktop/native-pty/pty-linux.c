#define _GNU_SOURCE
#include <node_api.h>
#include <fcntl.h>
#include <stdlib.h>
#include <unistd.h>
#include <sys/ioctl.h>
#include <termios.h>

static int number(napi_env env, napi_value value, int32_t *out) {
    return napi_get_value_int32(env, value, out) == napi_ok;
}

static int dimensions(int32_t cols, int32_t rows) {
    return cols >= 2 && cols <= 300 && rows >= 2 && rows <= 120;
}

static napi_value fail(napi_env env, const char *message) {
    napi_throw_error(env, NULL, message);
    return NULL;
}

static napi_value open_terminal(napi_env env, napi_callback_info info) {
    size_t argc = 2;
    napi_value argv[2], result, value;
    int32_t cols, rows;
    if (napi_get_cb_info(env, info, &argc, argv, NULL, NULL) != napi_ok || argc != 2 ||
        !number(env, argv[0], &cols) || !number(env, argv[1], &rows) || !dimensions(cols, rows))
        return fail(env, "invalid PTY geometry");

    int master = posix_openpt(O_RDWR | O_NOCTTY | O_NONBLOCK | O_CLOEXEC);
    if (master < 0) return fail(env, "cannot open devpts master");
    int slave = -1, writer = -1;
    char path[128];
    if (grantpt(master) || unlockpt(master) || ptsname_r(master, path, sizeof path)) goto error;
    slave = open(path, O_RDWR | O_NOCTTY | O_CLOEXEC | O_NOFOLLOW);
    if (slave < 0) goto error;
    writer = fcntl(master, F_DUPFD_CLOEXEC, 3);
    if (writer < 0) goto error;
    struct winsize size = { .ws_row = rows, .ws_col = cols };
    struct termios attrs;
    if (ioctl(master, TIOCSWINSZ, &size) || tcgetattr(slave, &attrs)) goto error;
    attrs.c_iflag |= IUTF8;
    if (tcsetattr(slave, TCSANOW, &attrs)) goto error;

    const int descriptors[] = { master, writer, slave };
    if (napi_create_array_with_length(env, 3, &result) != napi_ok) goto error;
    for (unsigned i = 0; i < 3; ++i) {
        if (napi_create_int32(env, descriptors[i], &value) != napi_ok ||
            napi_set_element(env, result, i, value) != napi_ok) goto error;
    }
    return result;
error:
    if (writer >= 0) close(writer);
    if (slave >= 0) close(slave);
    close(master);
    return fail(env, "cannot initialize devpts");
}

static napi_value resize_terminal(napi_env env, napi_callback_info info) {
    size_t argc = 3;
    napi_value argv[3], result;
    int32_t fd, cols, rows;
    if (napi_get_cb_info(env, info, &argc, argv, NULL, NULL) != napi_ok || argc != 3 ||
        !number(env, argv[0], &fd) || fd < 3 ||
        !number(env, argv[1], &cols) || !number(env, argv[2], &rows) || !dimensions(cols, rows))
        return fail(env, "invalid PTY resize arguments");
    struct winsize size = { .ws_row = rows, .ws_col = cols };
    if (ioctl(fd, TIOCSWINSZ, &size)) return fail(env, "cannot resize devpts");
    if (napi_get_undefined(env, &result) != napi_ok) return NULL;
    return result;
}

NAPI_MODULE_INIT() {
    const napi_property_descriptor ops[] = {
        { "open", NULL, open_terminal, NULL, NULL, NULL, napi_default, NULL },
        { "resize", NULL, resize_terminal, NULL, NULL, NULL, napi_default, NULL },
    };
    if (napi_define_properties(env, exports, sizeof ops / sizeof ops[0], ops) != napi_ok) return NULL;
    return exports;
}
