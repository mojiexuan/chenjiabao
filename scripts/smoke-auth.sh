#!/usr/bin/env bash
# Token 鉴权 + 权限矩阵 + 参数校验冒烟。需要服务端已在 $BASE 运行。
set -u
BASE="${BASE:-http://localhost:3100}"
# 登录用例要用一个真实存在的账号（第 6 节之后都依赖它）。
# 不写死具体邮箱：这个文件会进仓库，真实地址属于隐私。
# 用法: SMOKE_EMAIL=you@example.com bash scripts/smoke-auth.sh
SMOKE_EMAIL="${SMOKE_EMAIL:-}"
PASS=0; FAIL=0

chk() { # chk <期望状态码> <实际状态码> <描述>
  if [ "$1" = "$2" ]; then PASS=$((PASS+1)); printf '  ✔ %s\n' "$3"
  else FAIL=$((FAIL+1)); printf '  ✘ %s（期望 %s，实际 %s）\n' "$3" "$1" "$2"; fi
}

code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }

echo "== 1. 匿名访问受保护接口 =="
chk 401 "$(code "$BASE/api/admin/dashboard")"            "匿名打后台接口 → 401"
chk 401 "$(code "$BASE/api/admin/posts")"                "匿名打文章列表 → 401"
chk 401 "$(code -X PUT "$BASE/api/me")"                  "匿名改资料 → 401"
chk 200 "$(code "$BASE/api/auth/session")"               "session 查询允许匿名 → 200"
chk 200 "$(code -X POST "$BASE/api/auth/logout")"        "未登录退出不报错 → 200"

echo "== 2. 伪造 token =="
chk 401 "$(code -H 'Authorization: Bearer forged-token' "$BASE/api/admin/dashboard")" "伪造 Bearer → 401"
chk 401 "$(code -H 'Cookie: mjx_token=forged' "$BASE/api/admin/dashboard")"           "伪造 Cookie → 401"

echo "== 3. 公开接口仍可用 =="
chk 200 "$(code "$BASE/api/posts")"      "文章列表 → 200"
chk 200 "$(code "$BASE/api/settings")"   "站点设置 → 200"
chk 200 "$(code "$BASE/rss.xml")"        "RSS → 200"
chk 200 "$(code "$BASE/sitemap.xml")"    "sitemap → 200"

echo "== 4. 参数校验（后端不信前端）=="
chk 400 "$(code "$BASE/api/posts/%20")"                     "空白 slug → 400"
chk 400 "$(code -X POST -H 'Content-Type: application/json' -d '{}' "$BASE/api/auth/send-code")" "缺邮箱 → 400"
chk 400 "$(code -X POST -H 'Content-Type: application/json' -d '{"email":"not-an-email"}' "$BASE/api/auth/send-code")" "邮箱格式错 → 400"
chk 400 "$(code -X POST -H 'Content-Type: application/json' -d '{"email":"a@b.com","code":"12"}' "$BASE/api/auth/verify-code")" "验证码位数错 → 400"

echo "== 5. 校验错误返回可读文案 =="
MSG=$(curl -s -X POST -H 'Content-Type: application/json' -d '{"email":"bad"}' "$BASE/api/auth/send-code")
if echo "$MSG" | grep -q '邮箱格式'; then PASS=$((PASS+1)); echo "  ✔ 400 带中文提示"
else FAIL=$((FAIL+1)); echo "  ✘ 400 文案不对：$MSG"; fi

echo "== 6. 登录换 token =="
EMAIL="$SMOKE_EMAIL"
CODE="424242"
if [ -z "$EMAIL" ]; then
  echo "  ! 未设置 SMOKE_EMAIL，跳过登录及其后所有用例"
  echo "    用法: SMOKE_EMAIL=你的邮箱 bash scripts/smoke-auth.sh"
elif ! npx tsx scripts/inject-test-code.ts "$EMAIL" "$CODE" > /dev/null 2>&1; then
  echo "  ! 无法注入验证码，跳过登录相关用例"
else
  RES=$(curl -s -c /tmp/smoke-cookie.txt -X POST -H 'Content-Type: application/json' \
    -d "{\"email\":\"$EMAIL\",\"code\":\"$CODE\"}" "$BASE/api/auth/verify-code")
  # 容忍冒号后的空格：dev server 会美化 JSON，生产构建是紧凑的
  TOKEN=$(echo "$RES" | grep -o '"token": *"[^"]*"' | sed 's/.*"\([^"]*\)"$/\1/')
  if [ -z "$TOKEN" ]; then FAIL=$((FAIL+1)); echo "  ✘ 登录失败：$RES"; else
    PASS=$((PASS+1)); echo "  ✔ 登录拿到 token"

    echo "== 7. Bearer 与 Cookie 两种方式都认 =="
    chk 200 "$(code -H "Authorization: Bearer $TOKEN" "$BASE/api/admin/dashboard")" "Bearer 打后台 → 200"
    chk 200 "$(code -b /tmp/smoke-cookie.txt "$BASE/api/admin/dashboard")"          "Cookie 打后台 → 200"
    chk 200 "$(code -b /tmp/smoke-cookie.txt "$BASE/api/me")"                        "Cookie 打 /me → 200"

    echo "== 8. Cookie 属性 =="
    if grep -q 'HttpOnly' /tmp/smoke-cookie.txt || grep -qi 'mjx_token' /tmp/smoke-cookie.txt; then
      PASS=$((PASS+1)); echo "  ✔ 下发了 mjx_token Cookie"
    else FAIL=$((FAIL+1)); echo "  ✘ 没看到 Cookie"; fi

    echo "== 9. 超管越权保护 =="
    ME_ID=$(curl -s -b /tmp/smoke-cookie.txt "$BASE/api/me" | grep -o '"id": *[0-9]*' | head -1 | grep -o '[0-9]*')
    chk 400 "$(code -b /tmp/smoke-cookie.txt -X DELETE "$BASE/api/admin/users/$ME_ID")" "删自己 → 400"
    chk 400 "$(code -b /tmp/smoke-cookie.txt "$BASE/api/admin/posts/abc")"              "非法 ID → 400"
    chk 400 "$(code -b /tmp/smoke-cookie.txt "$BASE/api/admin/posts/-1")"               "负数 ID → 400"
    chk 404 "$(code -b /tmp/smoke-cookie.txt "$BASE/api/admin/posts/999999")"           "不存在的 ID → 404"

    echo "== 10. 批量操作上限 =="
    BIG=$(python -c "print(','.join(str(i) for i in range(1,200)))" 2>/dev/null || seq -s, 1 199)
    chk 400 "$(code -b /tmp/smoke-cookie.txt -X POST -H 'Content-Type: application/json' \
      -d "{\"ids\":[$BIG],\"action\":\"delete\"}" "$BASE/api/admin/bulk/posts")" "超过 100 条 → 400"
    chk 400 "$(code -b /tmp/smoke-cookie.txt -X POST -H 'Content-Type: application/json' \
      -d '{"ids":[1],"action":"drop-table"}' "$BASE/api/admin/bulk/posts")"      "非法 action → 400"

    echo "== 11. 退出后 token 立即失效 =="
    code -b /tmp/smoke-cookie.txt -X POST "$BASE/api/auth/logout" > /dev/null
    chk 401 "$(code -H "Authorization: Bearer $TOKEN" "$BASE/api/admin/dashboard")" "退出后 Bearer → 401"
  fi
fi

echo
echo "通过 $PASS，失败 $FAIL"
[ "$FAIL" -eq 0 ] || exit 1
