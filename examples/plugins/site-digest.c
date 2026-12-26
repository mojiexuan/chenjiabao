// 站点速览 · API 2。无标准库，使用 Zig cc 或 Clang 编译到 wasm32。
// 宿主生成紧凑 JSON。此例仅提取已知结构中的字符串，保留原有 JSON 转义。
// 编译时把全局数据放在 36864 之后，避开输入区 [32768, 36864)。
#include <stdint.h>

typedef const char *Cursor;
static Cursor end;
static char output[2048];
static unsigned used;

// 此处匹配的键都带首尾双引号和冒号，值内的转义引号不会匹配。
// 仅用于宿主的固定 API 2 格式，不适用于任意 JSON 文档。
static Cursor after(Cursor p, Cursor key) {
    if (!p) return 0;
    while (p < end) {
        Cursor s = p++, k = key;
        while (*k && s < end && *s == *k) ++s, ++k;
        if (!*k) return s;
    }
    return 0;
}

static int starts(Cursor p, Cursor value) {
    while (*value) {
        if (!p || p == end || *p++ != *value++) return 0;
    }
    return 1;
}

// 返回字符串结束引号之后的位置。
static Cursor skip_string(Cursor p) {
    if (!p || p == end || *p++ != '"') return 0;
    while (p < end) {
        if (*p == '"') return p + 1;
        if (*p++ == '\\' && p < end) ++p;
    }
    return 0;
}

static int granted(Cursor p, Cursor key) {
    while (p && p < end && *p == '"') {
        if (starts(p, key)) return 1;
        p = skip_string(p);
        if (!p || p == end || *p++ != ',') break;
    }
    return 0;
}

static void append(Cursor s) {
    while (*s && used < sizeof output) output[used++] = *s++;
}

static void quoted(Cursor p, unsigned limit, Cursor fallback) {
    Cursor q = skip_string(p);
    if (!q || q - p <= 2 || (unsigned)(q - p) > limit + 2) {
        append(fallback);
        return;
    }
    while (p < q && used < sizeof output) output[used++] = *p++;
}

static uint64_t result(void) {
    if (used >= sizeof output) return 0;
    return (uint64_t)(uintptr_t)output << 32 | used;
}

uint64_t render(Cursor input, unsigned length) {
    end = input + length;
    used = 0;
    Cursor kind = after(input, "\"kind\":");
    if (starts(kind, "\"event\"")) {
        Cursor topic = after(input, "\"topic\":");
        if (starts(topic, "\"comments.created\"")) append("{\"text\":\"收到新评论\"}");
        if (starts(topic, "\"links.submitted\"")) append("{\"text\":\"收到友链申请\"}");
        if (starts(topic, "\"posts.changed\"")) append("{\"text\":\"文章已变更\"}");
        return result();
    }

    Cursor data = after(input, "\"data\":{");
    Cursor permissions = after(input, "\"permissions\":[");
    Cursor site = after(after(data, "\"site\":{"), "\"name\":");
    Cursor posts = after(data, "\"posts\":[");
    Cursor latest = after(posts, "\"title\":");
    Cursor fallback = posts ? "\"还没有已发布的文章。\"" : "\"翻翻文章归档，看看最近的更新。\"";
    if (!granted(permissions, "\"ui.components\"")) {
        append("{\"text\":");
        quoted(latest, 96 * 6, fallback);
        append("}");
        return result();
    }

    int admin = starts(kind, "\"admin\"");
    append("{\"components\":[");
    if (admin) {
        append("{\"type\":\"metric\",\"label\":\"文章摘要\",\"value\":");
        append(granted(permissions, "\"data.posts\"") ? "\"已授权\"}," : "\"未授权\"},");
    }
    append("{\"type\":\"card\",\"title\":");
    // 最多 64 个站名字符、96 个标题字符，每个 JSON 转义最多 6 字节。
    quoted(site, 64 * 6, "\"最新文章\"");
    append(",\"text\":");
    quoted(latest, 96 * 6, fallback);
    append("},");
    if (admin) {
        append("{\"type\":\"notice\",\"tone\":\"info\","
               "\"text\":\"可在插件包管理中调整权限、查看事件记录。\"},");
    }
    append("{\"type\":\"link\",\"label\":\"浏览文章\",\"href\":\"/posts\"}]}");
    return result();
}
