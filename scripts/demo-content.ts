/**
 * 演示文章正文。单独放一个文件是因为它很长，
 * 混在 seed 脚本里会把插入逻辑埋掉。
 *
 * 内容刻意覆盖了排版管线的各种情况：多级标题（目录）、代码块（Shiki 高亮 +
 * 复制按钮）、表格、引用、有序/无序/任务列表、行内代码、图片、分隔线、粗斜体。
 */

/** 代码围栏。写成常量避免模板字符串里满屏转义反引号 */
const F = '```'

export type DemoPost = {
  slug: string
  title: string
  excerpt: string
  category: 'tech' | 'notes' | 'photography'
  tags: string[]
  status: 'draft' | 'published'
  /** 发布日期，负数表示未来（定时发布） */
  daysAgo: number
  featured?: boolean
  views: number
  cover?: string
  content: string
}

export const DEMO_POSTS: DemoPost[] = [
  {
    slug: 'nuxt-4-ssr-cache-tradeoffs',
    title: 'Nuxt 4 的 SSR 缓存：三种策略和各自的代价',
    excerpt:
      '把博客从纯 SSR 换成 SWR 之后，首屏从 380ms 降到 40ms。但缓存不是白拿的，这篇记下三种策略的适用边界和我踩的坑。',
    category: 'tech',
    tags: ['Nuxt', '性能优化', 'SSR'],
    status: 'published',
    daysAgo: 2,
    featured: true,
    views: 1284,
    cover: 'https://picsum.photos/seed/nuxt-cache/1600/900',
    content: `每次有人问「Nuxt 要不要开 SSR」，我都想反问一句：你的页面里有多少内容是**每个访客看到的都一样**的？这个比例决定了你该用哪种策略，而不是 SSR 或 SPA 的二选一。

## 三种策略的适用边界

Nuxt 4 的 \`routeRules\` 里能配的东西不少，实际用得上的就三种。

### SSR：每个请求都渲染

默认行为。数据永远是最新的，代价是每个请求都要跑一遍组件树和数据库查询。

适合**内容因人而异**的页面 —— 后台、个人中心、带登录态的列表。这些页面缓存了反而是 bug。

### SWR：过期后台重验证

\`swr: 300\` 的意思是：缓存 300 秒，过期后**先把旧的返回给用户**，同时在后台重新渲染一份。用户永远不用等渲染。

${F}ts
export default defineNuxtConfig({
  routeRules: {
    '/': { swr: 300 },
    '/posts/**': { swr: 300 },
    '/links': { swr: 3600 },
    // 后台纯客户端渲染，且不进搜索引擎索引
    '/admin/**': { ssr: false },
  },
})
${F}

这是内容站的默认答案。文章发出去之后半小时才更新，没人会介意；但首屏从 380ms 掉到 40ms，每个访客都感受得到。

### 预渲染：构建时生成

\`prerender: true\` 在构建时就把 HTML 生成好。最快，但内容改了必须重新构建 —— 对于要在后台改文章的站点，这条基本不可用。

## 我踩的三个坑

**第一个：Buffer 会被 JSON 序列化坏掉。**

分享图接口返回的是 PNG，我顺手给它加了 \`swr\`。结果第一次请求正常，第二次开始浏览器拿到的是这个：

${F}json
{ "type": "Buffer", "data": [137, 80, 78, 71, 13, 10, 26, 10] }
${F}

Content-Type 还是 \`image/png\`，所以排查时特别容易走错方向 —— 看响应头一切正常，只有把响应体 dump 出来才发现问题。Nitro 的缓存层用 JSON 存值，Buffer 过一遍 \`JSON.stringify\` 就变成了这个结构。

二进制响应要么别缓存，要么自己按 base64 存。

**第二个：\`useStorage('cache').clear()\` 对挂载点是空操作。**

后台改完设置要清缓存，我写的是：

${F}ts
// 这样写没有任何效果，键会原样留着
await useStorage('cache').clear('nitro:routes')
${F}

实测下来必须自己遍历：

${F}ts
const store = useStorage('cache')
const keys = await store.getKeys('nitro:routes')
await Promise.all(keys.map((k) => store.removeItem(k)))
${F}

**第三个：缓存失效要清干净，不然只清一半更糟。**

站点名称画在分享图上，所以改设置要清三处：进程内的设置缓存、SWR 路由缓存、分享图缓存。我一开始只清了前两个，结果页面标题更新了、分享出去的图还是旧名字 —— 这种不一致比整个都没更新更难被发现。

## 一张表总结

| 策略 | 首屏 | 数据新鲜度 | 适合 |
| --- | --- | --- | --- |
| SSR | 慢 | 实时 | 后台、个人中心 |
| SWR | 快 | 最多滞后 TTL | 文章、列表、首页 |
| 预渲染 | 最快 | 构建时快照 | 纯静态页 |

## 落地清单

- [x] 内容页统一走 SWR，TTL 按更新频率分档
- [x] 后台和 \`/me\` 保持 SSR 或 CSR，不进缓存
- [x] 二进制响应单独处理，不用 routeRules 的 swr
- [ ] 多实例部署时把缓存换成 Redis，现在是进程内的

> 缓存的难点从来不是怎么存，是怎么让它在正确的时机失效。

写代码之前先想清楚「这份数据什么时候会变、变了之后谁需要立刻知道」，比事后追查缓存不一致省事得多。`,
  },

  {
    slug: 'token-auth-over-sealed-cookie',
    title: '把密封 Cookie 换成 Token 鉴权，以及为什么角色不能存在 Token 里',
    excerpt:
      '密封 Cookie 够用，但它有个改不了的毛病：签发出去就无法吊销。换成数据库会话之后，退出登录和降权都能立刻生效。',
    category: 'tech',
    tags: ['安全', '认证', 'Nuxt'],
    status: 'published',
    daysAgo: 6,
    featured: true,
    views: 967,
    cover: 'https://picsum.photos/seed/token-auth/1600/900',
    content: `密封 Cookie（sealed cookie）的思路是把用户信息加密后整个塞进 Cookie，服务端不存任何东西。省了一张表，代价是**签发出去的凭据无法收回**。

## 无法吊销意味着什么

具体点说，这三件事你都做不到：

1. 用户点「退出登录」，你只能删掉浏览器里的 Cookie。如果凭据已经被复制走了，它在过期前一直有效
2. 后台把某人从管理员降成普通用户，他手里那份 Cookie 里写的还是管理员
3. 用户想看「我在哪些设备登录过」，没有数据可查

前两条是安全问题，第三条是功能缺失。

## 换成数据库会话

一张表就够：

${F}ts
export const sessions = pgTable('sessions', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').notNull().references(() => users.id, {
    onDelete: 'cascade',
  }),
  // 只存哈希，库被读走也无法拿去登录
  tokenHash: varchar('token_hash', { length: 64 }).notNull(),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
})
${F}

两个细节值得说：

**只存 \`SHA-256\`，不存明文。** 明文只在签发那一刻返回给客户端一次。数据库被拖走的话，攻击者拿到的是一堆哈希，没法直接用来登录。

**\`onDelete: 'cascade'\`。** 删用户时会话记录跟着删，他手里的 token 立刻失效，不需要额外写吊销逻辑。这种「让数据库帮你保证不变量」的地方能省很多心。

## 角色绝对不能存在 Token 里

这是我想重点说的一点。

Token 里塞 \`role\` 很诱人 —— 省一次 join。但这样一来，**后台把某人降权之后，要等他的 token 过期才生效**。有效期 7 天的话，就是最多 7 天的权限窗口。

正确做法是每次请求都从 \`users\` 表读：

${F}ts
const [row] = await db
  .select({
    id: users.id,
    email: users.email,
    // 角色每次都从 users 表读，不缓存在 token 里
    role: users.role,
  })
  .from(sessions)
  .innerJoin(users, eq(users.id, sessions.userId))
  .where(and(
    eq(sessions.tokenHash, tokenHash),
    isNull(sessions.revokedAt),
    gt(sessions.expiresAt, new Date()),
  ))
  .limit(1)
${F}

多一次 join 换来的是「权限变更立刻生效」。这笔交易在任何有后台的系统里都值得做。

### 顺带说滑动续期

固定 7 天过期的体验不好：每周都要重新登录一次，哪怕你天天在用。加个滑动续期就解决了，但别每个请求都写库：

${F}ts
const RENEW_AFTER_MS = 24 * 60 * 60_000

// 距上次活动不到一天，什么都不做
if (now - lastSeenAt.getTime() < RENEW_AFTER_MS) return
${F}

活跃用户永远不会被踢，数据库写入量也不会因为鉴权而膨胀。

## 拦截要放在入口，不是每个接口里

改造之前，每个后台接口开头都有一行 \`await requireAdmin(event)\`。这套能跑，但依赖开发者**每次都记得写**。漏一个就是一个越权漏洞，而漏掉的那个接口在测试里通常表现正常 —— 它确实能工作，只是谁都能调。

现在改成入口中间件按路径前缀拦：

${F}ts
const ADMIN_PREFIXES = ['/api/admin/']
const USER_PREFIXES = ['/api/me/']

export default defineEventHandler((event) => {
  const path = event.path.split('?')[0] ?? ''
  const user = getOptionalUser(event)

  if (ADMIN_PREFIXES.some((p) => path.startsWith(p))) {
    if (!user) throw createError({ statusCode: 401 })
    if (user.role !== 'super_admin') throw createError({ statusCode: 403 })
  }
})
${F}

新增接口只要放对目录就自动受保护。接口内的 \`requireAdmin()\` 保留作第二道 —— 目录约定之外的接口仍然需要就近校验。

> 安全设计的判断标准不是「能不能拦住」，是「会不会因为有人忘了写而失效」。

## 验证清单

光看代码觉得对，跑一遍才算数。我拿三种身份把权限矩阵过了一遍：

| 场景 | 期望 | 实际 |
| --- | --- | --- |
| 匿名打 \`/api/admin/*\` | 401 | 401 |
| 普通用户打 \`/api/admin/*\` | 403 | 403 |
| 伪造 token | 401 | 401 |
| \`/me\` PUT 带 \`role\` 字段 | 忽略 | 只有 name 生效 |
| 退出后用旧 token | 401 | 401 |

中间那档 —— **已登录但不是管理员** —— 才是越权的高发区。只测匿名和管理员的话，恰好会漏掉最容易出问题的那一类。`,
  },

  {
    slug: 'chinese-typography-in-web-design',
    title: '中文排版的几个细节：行高、标点、以及别用 overflow-hidden 做入场动画',
    excerpt:
      '同一套 CSS 拿来排中文，观感常常差一截。问题多半不在字体，在行高、标点和一些为拉丁文设计的取巧手法。',
    category: 'notes',
    tags: ['排版', 'CSS', '设计'],
    status: 'published',
    daysAgo: 11,
    views: 1502,
    cover: 'https://picsum.photos/seed/typography/1600/900',
    content: `照着英文站抄一套排版参数，放到中文页面上总觉得哪里不对。这篇记几个我实际调过的地方。

## 行高：1.2 是中文标题的下限

拉丁字母的视觉重心低、字身矮，标题给到 \`line-height: 1.05\` 依然清爽。中文是方块字，字面率高得多，同样的行高在**多行标题**上会挤成一团。

${F}css
/* 单行时看不出问题，一折行就糊 */
.title-en { line-height: 1.05; }

/* 中文标题的安全下限 */
.title-zh { line-height: 1.2; }
${F}

正文差别更大。英文正文 1.5 够用，中文我一般给 1.75 到 1.8 —— 中文没有词间空格，靠行距来提供呼吸感。

## 标点：全角符号自带空隙

中文的全角标点本身带着左右空白，所以**不要再手动加字距**。我见过给中文正文加 \`letter-spacing: 0.05em\` 的，逗号句号周围会出现明显的空洞。

需要处理的是**行首标点**。CSS 的 \`text-spacing-trim\` 能管这个，但支持度还不够，稳妥做法是接受它。

## 别用 overflow-hidden 做文字入场

这个坑我踩了两次，两个组件犯的是同一个错。

文字逐行上浮的入场动画，常见做法是给每行套一个 \`overflow: hidden\` 的容器，文字从下方滑进来时超出的部分被裁掉。

拉丁字母没问题。中文**有下沉笔画** —— 「墨」「河」「灵」这些字的下半部会被切掉。更麻烦的是它不是全局崩坏，只有部分字受影响，粗看之下容易以为是字体渲染问题。

正确做法是把可视区往下扩，再用等量负 margin 抵消布局影响：

${F}css
.split-line {
  overflow: hidden;
  /* 往下扩出可视区，容纳下沉笔画 */
  padding-bottom: 0.18em;
  /* 等量负 margin 抵消它对布局的影响 */
  margin-bottom: -0.18em;
}
${F}

拆行也要注意：按字符拆的话遮罩会加在每个字上，得按 \`'lines,chars'\` 拆，**遮罩加在行上**。

## 字体回退要写中文字体

这条很基础但经常被漏。\`font-family\` 里只写拉丁字体的话，中文会掉到系统默认（Windows 上通常是宋体），和你精心挑的英文字体放在一起会很割裂。

${F}css
:root {
  --font-serif: 'Newsreader', 'Noto Serif SC', Georgia, serif;
  --font-sans: 'Inter Tight', 'HarmonyOS Sans SC', system-ui, sans-serif;
}
${F}

顺序是：西文字体在前（数字和英文用它渲染），中文字体紧跟其后。反过来写的话数字会用中文字体的字形，通常会宽一截。

## 几个小结论

- 中文标题行高不低于 1.2，正文 1.75 起
- 全角标点不加字距
- 任何裁切类动画都拿有下沉笔画的字试一遍
- \`text-wrap: balance\` 用在标题上，\`pretty\` 用在正文
- 中文字体一定写进回退链

> 排版做得好的时候没人会提，做得不好每个人都能感觉到 —— 只是说不出为什么。`,
  },

  {
    slug: 'why-i-ditched-password-auth',
    title: '为什么我把密码登录换成了验证码',
    excerpt:
      '密码登录看起来是惯例，实际成本挺高：密码策略、找回流程、泄漏担忧。对个人站点来说，验证码反而是更简单的方案。',
    category: 'notes',
    tags: ['认证', '产品'],
    status: 'published',
    daysAgo: 15,
    views: 823,
    content: `个人站点要不要做密码登录，我前后改主意了三次。最后换成验证码，省掉了四页流程和一堆边界情况。

## 密码登录其实是个复杂系统

看起来很简单：一个字段、一次哈希、一次比对。但完整实现下来要处理这些：

- 密码强度策略（不要太弱、不要和邮箱一样、不要是常见密码）
- 注册时二次确认（不然用户打错了，下次登录进不来会骂你）
- 忘记密码流程（发邮件、验证链接、重新设置、时效性）
- 防暴力破解（登录失败次数限制、验证码、锁定账号）
- 敏感操作二次确认（改密码、删账号、改绑邮箱）

每一条单独看都有理有据，加起来就是一个小型子系统。而且最麻烦的是：你做了用户也不一定领情 —— 「注册这么麻烦」「忘记密码太难找了」。

## 验证码省掉了什么

邮箱验证码的思路是：**邮箱本身就是凭据**。能收到那个邮箱的邮件，就等于证明了身份。

于是上面那五条全不用做：

- 密码强度？没密码
- 二次确认？下次登录再发一次验证码而已
- 忘记密码？下次直接发验证码就是登录
- 防暴力破解？同邮箱 60 秒内只能发一次、同 IP 十分钟最多 8 次
- 敏感操作？已经用验证码登录了，不需要二次确认

整套流程变成两步：输邮箱、输验证码。注册和登录用的是同一个接口 —— 第一次输验证码自动创建账号，之后每次都是直接登录。

## 安全性没有变差

反对的声音通常是：「验证码不如密码安全」。但这个说法忽略了两点：

第一，**邮箱本身是弱点**。如果攻击者能看到邮件，密码登录一样可以通过「忘记密码」走邮件重置 —— 邮箱不安全的话，密码也保护不了什么。

第二，**用户实际的密码强度很低**。理论上密码可以设 32 位随机字符，实际上用户会设 \`password123\` 然后存在浏览器里。验证码的熵（6 位数字 100 万种可能）× 有效期（10 分钟）× 尝试次数限制（最多 5 次），反而更可控。

唯一的区别是：密码用户可以记在脑子里，验证码必须打开邮箱。但对个人站点来说，**根本没有什么东西值得你记住密码** —— 访客留言一次就走了，登录用户一周来一次，都是低频场景。

## 什么情况下不能这么做

高频低延迟场景。如果是那种「用户一天要登录 5 次、邮件送达有 3 秒延迟都会被骂」的产品，验证码不合适。

需要离线验证的场景。验证码必须走服务器验证，没法像 JWT 那样让客户端自己解开验证。

非常在意邮件送达率的场景。SMTP 可能进垃圾箱、可能被反垃圾邮件策略挡掉、可能用户邮箱满了。密码登录不依赖第三方服务。

## 给想换的人

实测下来改造成本比想象中低。核心逻辑只有两个接口：

\`/api/auth/send-code\`：生成 6 位数字、用会话密钥做 HMAC 存下来（连着盐和过期时间一起存）、发邮件。

\`/api/auth/verify-code\`：验证 HMAC、检查过期时间和尝试次数、用完即废。验证成功后签发 token，如果邮箱是第一次出现就创建用户。

限流加在 send-code 上：同邮箱 60 秒内最多一次、同 IP 十分钟最多 8 次。

前端甚至更简单 —— 只有一个表单：先输邮箱，点「发送验证码」之后输入框变成验证码输入框。两个状态切来切去，代码比密码登录的「注册/登录/忘记密码」三页还少。

> 能用第三方验证解决的问题，别自己做一套状态管理。`,
  },

  {
    slug: 'shooting-city-at-dawn',
    title: '清晨六点的城市，以及为什么我不再追日落',
    excerpt:
      '拍了两年日落之后换到清晨。光线其实差不多，区别在人 —— 早上的城市还没醒，你能拍到它本来的样子。',
    category: 'photography',
    tags: ['摄影', '城市', '随笔'],
    status: 'published',
    daysAgo: 9,
    views: 645,
    cover: 'https://picsum.photos/seed/dawn-cover/1600/900',
    content: `日落好拍。光线柔、颜色暖、天空有层次，随手一张都能看。问题是**人太多了** —— 江边的栏杆边站满举着手机的人，你想拍一条空的路，得等到天完全黑。

清晨没这个问题。

## 光线其实是一样的

摄影里说的「黄金时刻」是日出后和日落前的那一小时，两头的色温和角度基本对称。理论上早晚拍出来的片子差别不大。

实际差别在**空气**。城市白天积累的扬尘要到半夜才沉下去，所以清晨的通透度通常比傍晚好一档。远处的楼在傍晚是灰蒙蒙的一片，早上能看清轮廓。

## 真正的区别是人

早上六点的城市有一种「还没开始」的状态：

- 卷帘门大部分还是关着的
- 早餐摊刚生火，蒸笼冒着白气
- 环卫车刚过去，路面是湿的，会反光
- 偶尔有一两个跑步的人穿过画面

这些东西傍晚拍不到。傍晚的城市是**运转中**的样子 —— 车流、人群、亮起的招牌。好看，但每个人都见过。

清晨的城市是**准备中**的样子，大部分人没见过，因为他们在睡觉。

## 一些实际的经验

**别追具体的时间点。** 日出时刻表只是参考，实际最好的光通常在日出前 20 分钟到日出后 40 分钟这一段。天完全亮了就没什么可拍的了。

**带脚架，但别指望用它。** 早上光线不足，理论上需要脚架。实际上你会一直在走，架起来就意味着错过下一个路口。我一般把快门压到 1/60、ISO 拉到 1600，手持解决。

**多拍湿的地面。** 环卫车刚过的路面是最好的反光面，能把天光和招牌的颜色都映下来。这个窗口只有十几分钟。

**拍人要克制。** 早上出门的人不多，被镜头对着会很明显。我一般用等效 35mm 以上、隔着一段距离拍，拍到的是「有个人经过」而不是某个具体的人。

## 器材其实不重要

这两年拍下来我用得最多的组合是一机一镜，等效 28mm 定焦。原因很简单：早上六点，你不想带三个镜头出门，也不想在路口换镜头。

限制反而有好处。焦段固定之后你会**用脚去找构图**，而不是站在原地转变焦环。走过去的过程里通常还会发现别的东西。

> 最好的相机是你早上六点愿意带出门的那台。

## 缺点也说一下

冬天很难。六点还没亮、手会冻僵、拍完回去还得上班。我一年里大概只有三四十天真的爬起来了，其余时候都是躺回去睡。

日落随时可以拍，清晨要下决心。这大概也是清晨的片子看起来不一样的原因之一。`,
  },

  {
    slug: 'gsap-splittext-chinese-pitfall',
    title: 'GSAP SplitText 在中文标题上的裁切陷阱',
    excerpt: '标题逐行滑入的动画，字母能跑通、中文会掉笔画。问题出在哪、怎么改，这里记一下。',
    category: 'tech',
    tags: ['GSAP', '动效', 'CSS'],
    status: 'draft',
    daysAgo: 3,
    views: 0,
    content: `（草稿，待补充实测数据和动图对比）

SplitText 按行拆之后会给每行套一个 \`overflow: hidden\` 的容器，文字从下方滑进来时超出的部分被裁掉。拉丁字母的基线齐整，看不出问题；中文有下沉笔画 —— 「墨」「影」「想」「然」这些字的下半部会被切掉一截。

粗看以为是字体渲染 bug，实际是遮罩加错了地方。

解决方案：

1. 按 \`'lines,chars'\` 拆，让遮罩加在行上而不是每个字上
2. 给行容器加 \`padding-bottom\` 扩出下沉笔画的空间，再用等量负 margin 抵消它对布局的影响

代码已提交，待补动图验证。`,
  },

  {
    slug: 'scheduled-post-example',
    title: '下周发布：Drizzle ORM 的迁移脚本怎么写',
    excerpt: '定时发布测试。讲怎么管理 schema 改动、生成 SQL、线上回滚，以及一个差点把表删空的失误。',
    category: 'tech',
    tags: ['数据库', 'Drizzle', 'ORM'],
    status: 'published',
    daysAgo: -5,
    views: 0,
    content: `这是一篇定时发布的测试文章，内容还在写。正式版会包含：

## 计划目录

- Drizzle 的迁移文件是怎么生成的
- \`db:generate\` 和 \`db:migrate\` 各做了什么
- 怎么写安全的 down 脚本
- 一次差点删空 posts 表的失误复盘

发布时间设在几天后，可以用来验证定时发布功能是否正常。`,
  },

  {
    slug: 'image-lightbox-a11y',
    title: '给图片 Lightbox 加无障碍支持时踩的坑',
    excerpt: 'aria-label、焦点管理、键盘导航，以及为什么 dialog 比 div 更适合做遮罩层。',
    category: 'tech',
    tags: ['无障碍', 'a11y', 'Vue'],
    status: 'draft',
    daysAgo: 1,
    views: 0,
    content: `（草稿）Lighthouse 的无障碍评分一直是 95，最后 5 分卡在 Lightbox 上。补完之后是 100，但中间踩了三个坑。

待整理的点：
- \`<dialog>\` 自带焦点陷阱，\`<div role="dialog">\` 要自己管
- Esc 关闭、左右箭头切图要自己绑
- 图片的 alt 要同步到 Lightbox 的 aria-label
- 关闭后焦点要回到触发的那个图片

代码已提交，待补完文档。`,
  },
]
