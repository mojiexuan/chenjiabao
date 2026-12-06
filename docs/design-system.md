# 码界轩设计规范

这份文档是前台视觉的唯一标准。新增页面、改组件、调样式之前先读它，提交前按文末清单自检。
令牌的原子值在 `app/assets/css/main.css`，文章正文排版在 `app/assets/css/prose.css`。

## 1. 设计立意

**宣纸 · 墨 · 朱砂。** 站点像一本排得很讲究的中文刊物，不像一个 SaaS 后台。

- **版式先于装饰。** 层级靠字号跨度、留白和栅格建立，不靠色块、阴影和卡片框。
- **朱砂是印，不是油漆。** 整屏只允许少数几个朱砂点：编号、链接下划线、目录当前项、印章、圆相。按钮和选中态用墨色。
- **线代替框。** 内容分组用发丝线（`--line`）和强线（`--line-strong`），不套 `border + rounded + bg-card` 的盒子。
- **一个签名元素。** 圆相（`HomeEnsoMark`）用在首页 hero、404 和登录页，印章（`SharedSealStamp`）用在署名、作者卡和页脚。别再发明第三个视觉签名。
- **动效克制。** 动是为了交代「东西从哪来、能不能点」，不是为了炫技。

## 2. 色彩

只用语义变量（`var(--fg)`、`text-muted`……），**不要在组件里写十六进制色值或 `text-white/70` 这类透明度色**。唯一例外是叠在照片和深色遮罩上的文字（PostHero 有封面时、PhotoLightbox）。

| 变量 | 亮色 | 暗色 | 用途 | 对比度（亮 / 暗） |
| --- | --- | --- | --- | --- |
| `--bg` | `#f7f5ef` 宣纸 | `#141412` | 页面底色 | — |
| `--bg-2` | `#efebe2` | `#1c1b18` | 次级底：行内代码、标签、骨架 | — |
| `--fg` | `#141413` 墨 | `#e8e5dc` | 正文、标题、主按钮底 | 16.91 / 14.64 |
| `--fg-2` | `#55524c` | `#a9a59b` | 次要文字（`text-muted`） | 7.14 / 7.5 |
| `--fg-3` | `#736f67` | `#8f8b81` | 眉标、元信息（`text-faint`） | 4.59 / 5.43 |
| `--accent` | `#b4532f` 朱砂 | `#e5896a` | 编号、下划线、强调点 | 4.72 / 7.13 |
| `--on-accent` | `#fff` | `#141413` | 压在朱砂底上的字 | 4.98 / — |
| `--accent-bright` | `#d97757` | `#e5896a` | 只给大面积装饰（圆相、印章），不承载正文 | — |
| `--line` / `--line-strong` | `#e2ddd1` / `#cbc4b5` | `#2c2a24` / `#45423a` | 发丝线 / 章节切线、输入框下划线 | — |
| `--surface-ink*` | `#141413` | `#0c0c0b` | 页脚、登录页左栏、Toast、批量操作条等反相区块 | — |
| `--ok` | `#4f7a5a` 松绿 | `#7fae88` | 状态点：已发布、已通过、显示中 | 4.52 / 7.30 |
| `--warn` | `#9e7224` 赭黄 | `#d6a74f` | 状态点：待审核、未保存、风险提示的左竖线 | 3.94 / 8.34 |
| `--danger` | `#a8352b` 绛红 | `#e0705f` | 状态点：垃圾、拒绝；删除按钮底色 | 6.0 / 5.84 |
| `--on-danger` | `#fff` | `#141413` | 压在 danger 底上的字 | 6.54 / 5.84 |

规则：

- 所有承载信息的文字至少要有 **4.5:1** 的对比度。`--fg-3` 已经贴着下限，不要再给它降透明度。
- 分类色只能做 6px 的圆点或 4px 的色条，不能做文字色或整块底色。
- 状态色（`--ok` / `--warn` / `--danger`）只给 6px 圆点、2px 竖线和危险按钮底色，不做文字色和整块底色，含义由旁边的文字承载。
- 错误和危险一律用 `--danger`，不要用朱砂（朱砂不表示「错」），也不要用 Tailwind 的 `red-*`、`green-*`、`amber-*`。
- 生成式头像的底色固定用 `--avatar-1` … `--avatar-6`（`main.css`），不随明暗切换；六个值都按白字 ≥ 4.5:1 挑过。
- **组件里不要写 `border-hairline` 加断点前缀**（例如 `md:border-hairline`）。Tailwind 会把它解析成主题里的原子色 `--color-hairline`，暗色模式不跟着换。带前缀时写 `md:border-[var(--line)]`。

## 3. 字体与字号

| 角色 | 字体 | 用法 |
| --- | --- | --- |
| 衬线 `font-serif` | Newsreader + 思源宋体 | 所有标题、卡片标题、大号数字、引用 |
| 无衬线 `font-sans` | Inter Tight + 系统中文黑体 | 正文、UI 文字 |
| 等宽 `font-mono` | JetBrains Mono | 眉标、日期、编号、页码、代码 |
| 毛笔 `font-hand` | 马善政（按字切片） | 只用于署名「陈佳宝」，**不要拿来写别的** |

字号阶梯很陡，相邻两级至少差 1.6 倍：

- `text-hero`：`clamp(2.6rem, 7.4vw, 7.25rem)`，只用于首页口号。
- `text-display`：页面标题（`SharedPageHeader`）。
- `text-display-sm`：章节标题（`SharedSectionHeading`）、404 标题。
- `text-[clamp(2rem,4.2vw,3.5rem)]`：文章页 h1。
- 卡片标题：`font-serif text-xl` 到 `text-[1.375rem]`。
- 正文：16–18px，行高 1.8–1.9。
- **眉标 `.eyebrow`**：等宽 12px，字距 0.14em，大写，`--fg-3`。12px 是下限，不要再小。

中文排版规则：

- 标题字重 500。思源宋体 400 在大字号下发灰。
- 中文标题行高不低于 1.2，正文不低于 1.75。
- **不要用 `overflow-hidden` 做标题入场遮罩**，会把中文的下沿切掉。用 `MotionSplitHeading` 的 `.split-line`。
- 排比式短句（口号、页脚标语、登录页标语）用 clause-safe：按标点拆成 `whitespace-nowrap` 的 span，断行只能落在标点处。见 `MotionSplitHeading clause-safe`、`login.vue` 和 `SiteFooter.vue` 里的 `tagline`。
- 正文两端对齐，配合 `line-break: strict`。不要用 `text-justify: inter-character`，它会把拉丁字母拉开。
- 长标题加 `text-balance`。

## 4. 栅格、容器与留白

- `container-page`：最大 88rem，左右内边距 1.25 / 2.5 / 4rem（手机 / md / xl）。列表页、首页、页脚用它。
- `container-reading` + `prose-column`：文章页，正文列 45rem，右侧放目录。
- **12 栏编辑式栅格**：章节头和页面头一律「左 3 栏眉标或编号，右 9 栏标题」（`md:col-span-3` / `md:col-span-9`）。窄屏上下堆叠。
- 垂直节奏：
  - 页面头：`pt-14 md:pt-24`，`pb-12 md:pb-16`。
  - 章节之间：`space-y-28 md:space-y-36`。
  - 卡片网格：`gap-x-8 gap-y-16 lg:gap-x-10`。
  - 列表行：`py-7 md:py-9`。
- 留白宁多勿少。觉得空的时候先放大字号，不要先加东西。

## 5. 圆角

圆角按 iOS 的「固定尺度 + 同心嵌套」重做，不再只有三档：

- `--radius-ui-2xs` 4px：行内代码、极小徽标
- `--radius-ui-xs` 8px：小图标容器、缩略图
- `--radius-ui-sm` 12px：`--radius-media`，图片、封面
- `--radius-ui-md` 16px：中卡片、输入容器
- `--radius-ui-lg` 20px：`--radius-panel`，面板、浮层
- `--radius-ui-xl` 28px：`--radius-modal`，模态、抽屉
- `--radius-ui-2xl` 36px：全屏浮层/特殊容器
- `--radius-capsule` 999px：胶囊、圆形

嵌套时内半径按 `max(外层半径 − 间距, 最小值)` 计算，不要内外写同一个值。
`corner-shape: squircle` 作为连续圆角的渐进增强，不支持的浏览器自动退回普通圆角。
完整的几何公式、CSS 原语和自检清单见 [capsule-alignment.md](capsule-alignment.md)。

全站（包括后台和个人中心）不再出现 `rounded-lg`、`rounded-xl`、`rounded-2xl` 或 `rounded-[13px]` 这类散值。

## 6. 组件模式

### 按钮 `UiAppButton`

- `primary`：墨底纸字，悬停泛出朱砂。一屏最多一个。
- `secondary`：强线描边，悬停整颗填墨。
- `ghost`：纯文字。
- 带箭头的行动按钮加 `group`，箭头 `group-hover:translate-x-1`。

### 图标按钮

`size-9 rounded-full border border-hairline text-muted`，悬停时 `hover:border-[var(--line-strong)]`，或者填墨 `hover:bg-[var(--fg)] hover:text-[var(--bg)]`。页头的搜索、主题、登录、返回，以及分享、复制代码、社交图标，都用这一个形态。**必须有 `aria-label`。**

### 胶囊筛选 / 标签

统一走 `.capsule` 原语：文字侧加光学补偿，图标侧按端部圆弧圆心定位。
典型写法是 `capsule capsule--sm`，选中态是墨底纸字，加 `aria-current`，计数用等宽的 `<sup>`。
不要再手拼 `h-9 rounded-full px-4`。参考 `PostFilters.vue` 和 [capsule-alignment.md](capsule-alignment.md)。

### 输入框

只有一条下划线，不套框：

```html
<input class="h-12 w-full border-b border-[var(--line-strong)] bg-transparent outline-none
              transition-colors placeholder:text-faint focus:border-[var(--fg)]" />
```

标签用 `.eyebrow`，补全 `autocomplete`。

验证码例外，用 `UiOtpInput` 的分格：`--bg-2` 底色的媒体圆角格子，当前格底部墨线展开加光标闪烁，出错时整排轻抖、底线变 `--danger`。它底下只有一个透明的真实 `<input>`，粘贴、`one-time-code` 自动填充和读屏都靠它，不要拆成 6 个输入框。

### 眉标与编号

- 眉标格式统一为「中文 / English」，例如 `目录 / Contents`、`作者 / Author`。只写英文时用单词，例如 `Writing`。
- 章节编号两位补零，朱砂色，后面跟一段 `h-px w-6` 短线再接眉标。见 `SharedSectionHeading :index`。补零一律用 `pad2()`（`shared/utils/format.ts`），不要再手写 `padStart`。
- 日期一律 `formatDate(x, DATE_DOT)`，即 `2026.07.29`，用等宽字体加 `tabular-nums`。`formatDate` 是自写的轻量版，只认 `yyyy MM M dd d HH mm ss` 八个记号。
- 元信息行的分隔竖线用 `.meta-sep`（竖线是每项的前缀），不要单独放 `<span class="w-px">`，否则折行时会挂出孤立的竖线。

### 列表与卡片

- 卡片没有边框、阴影和底色：上面是图，下面是字（`SharedPostCard`、相册卡、视频卡）。
- 卡片封面统一用 `SharedCoverImage`：加载时从模糊淡入清晰；没有图或加载失败时显示纸面首字（视频用墨面），不要直接把 `<NuxtImg>` 塞进卡片。
- 卡片标题只占一行（`truncate`），摘要固定占两行高（`line-clamp-2` + `min-h-[2lh]`，没有摘要也留空）；同一网格里的卡片底边因此对齐。
- 目录式列表（`HomePostIndex`、友链、关于页时间线）每行一条顶线或底线，前面带编号。
- 没有封面时用「字面封面」：标题首字放大，纸面留白。不要再加色条、图标或渐变，不要留空白占位。

### 外链卡片

`ProjectsProjectCard`：和文章卡同一结构，区别是右上角箭头常驻（告诉读者「会跳出站」）。卡内有第二个链接（源码）时，主链接用 `after:absolute after:inset-0` 铺满整卡，次链接 `relative z-10` 压在上面，不嵌套 `<a>`。

### 印章与圆相

- `SharedSealStamp`：传 `size`，内容是站名四字，三字名会补「印」。阅读顺序已经转换成网格顺序，不要再加 `writing-mode`。
- `HomeEnsoMark`：用 `--accent-bright` 画，是装饰元素（`aria-hidden`）。可以放大、出血、半出画面，但不能挡住正文。

### 空状态 / 分页

- `SharedEmptyState`：圆框图标、衬线标题，加一句有人味的话（「相机还在充电。」），不要只写「暂无数据」。
- `SharedAppPagination`：左「上一页」、中间两位数的圆形页码、右「下一页」，上方一条发丝线，带 `rel="prev/next"`。

## 7. 动效

| 场景 | 参数 |
| --- | --- |
| 图片悬停 | `scale-[1.035]`，`duration-[1200ms]`，`ease-[var(--ease-out-expo)]` |
| 箭头 | `translate-x-1`，或 `arrow-up-right` 加 `rotate-45`，500ms expo |
| 链接下划线 | `.link-line`：从左画入、向右收走，500ms |
| 颜色和边框过渡 | 300ms |
| 进场 | `MotionReveal`（`gsap-reveal` + ScrollTrigger batch），位移 ≤ 28px，0.8s，`power3.out`，stagger 0.06–0.1 |
| 标题进场 | `MotionSplitHeading`，按行或按字 |
| 跟随指针 | `gsap.quickTo`，0.6s，只在 `(hover: hover) and (pointer: fine)` 下启用 |
| 页脚站名 | `LayoutFooterBrand`：指针附近的字按高斯衰减抬起 ≤11%、偏转 ≤7°，朱色层淡入；进入时印章「盖」一下。触屏改为点按起波 |

规则：

- 只用两条缓动：`--ease-out-expo`（进入和反馈）和 `--ease-in-out-quart`（切换）。不用 `ease-in`。
- 只对 `transform`、`opacity`、颜色做动画，不对 `width`、`height`、`top` 做。
- **必须尊重 `prefers-reduced-motion`**。GSAP 逻辑走 `ensureGsap()` 和 `prefersReducedMotion()`（`app/utils/gsap.ts`），CSS 过渡用 `motion-safe:`。
- 动效不能是信息的唯一载体。
- **Logo（`SharedBrandMark`）不加悬停动效**，旋转、缩放都不要。它是身份标识，应该是全站最稳的东西。
- 动画里要变色时，叠一层目标色的副本调 `opacity`，不要让 GSAP 插值 `var(--x)`：它插值不了 CSS 变量，切主题时还会停在旧色上。

## 8. 微交互

- 每个可点的元素都要有悬停态和 `focus-visible` 态。全局焦点环是 2px 朱砂，不要用 `outline-none` 把它去掉。
- 按下反馈：按钮 `active:scale-[0.97]`。
- 加载中：图标换成 `lucide:loader-2 animate-spin`，文案改成「发送中…」，同时禁用按钮。
- 只在客户端才知道的能力（例如 `navigator.share`）用 `onMounted` 里置位的 ref 判断，**不要在模板里直接读 `window`、`navigator`**，否则会触发水合不匹配。

### 文字选择与图片拖拽

- 全站默认不可选（`html` 上 `user-select: none`，四种前缀写全）。只有内容区可选：文章正文、评论正文、后台的 Markdown 预览，以及所有 `input`、`textarea`、`contenteditable`。
- 新增的「内容」区域加 `.selectable` 类放开选择，不要在组件里写 `select-text`。
- 图片一律不能拖拽。Chromium 和 Safari 靠 `-webkit-user-drag: none`，Firefox 靠 `app/plugins/no-image-drag.client.ts` 拦截 `dragstart`。链接和文件拖放不受影响。

## 9. 响应式

需要验证的断点：390（手机）、820（平板）、1440（桌面）。

- 手机上多列信息改为「标题独占整行，元信息放到下一行」，不要让标题挤在 2.5rem 和日期之间。
- 统计、工具箱这类短条目在手机上保持两列，不要堆成一长列。
- 装饰元素（圆相、页脚印章）在小屏上缩小、移位或隐藏，不能挡住文字。
- 页头按钮在 `sm` 以下只留图标，宽度统一为 `size-9`。
- 主导航从 `lg`（1024）起显示；768–1023 收起为全屏目录 —— 六项导航在 820 宽会挤成每列一个字。
- 所有 `grid` 容器都要写基础列（`grid-cols-1`）。只写 `md:grid-cols-*` 时，隐式 auto 轨道会按内容的 max-content 撑开，卡片里一张长图就能让整页横向滚动。
- `@nuxt/icon` 的 `<Icon>` 自带 display，`max-md:hidden` 直接加在它上面会失效，要外包一层 span 再隐藏。
- 触屏设备上禁用跟随指针的效果。

## 10. 无障碍

- 文字对比度 ≥ 4.5:1，大字 ≥ 3:1。
- 纯装饰元素（编号、圆相、印章、分隔线）加 `aria-hidden="true"`。
- 图标按钮必须有 `aria-label`。折叠和展开用 `aria-expanded`，当前项用 `aria-current`。
- 外链加 `target="_blank" rel="noopener noreferrer"`。
- 表单补全 `autocomplete`，错误信息用 `role="alert"`。
- 这些只是基线。完整的 WCAG 合规需要用读屏软件人工测试，并请专业人员评审。

## 11. 该做 / 别做

| 该做 | 别做 |
| --- | --- |
| 用线和留白分组 | 套 `rounded-2xl border bg-card shadow` 盒子 |
| 主按钮用墨色 | 满屏朱砂按钮 |
| 等宽眉标 + 两位编号 | 彩色徽章、渐变标签 |
| 衬线大标题，靠字号拉开层级 | 加粗加色来强调 |
| 图在上、字在下 | 标题压在图片的黑色渐变里 |
| 下划线输入框 | 灰底圆角输入框 |
| 写一句有温度的空状态 | 「暂无数据」 |
| 语义变量 | 十六进制色值、`text-white/70` |
| `.split-line` 做标题入场 | `overflow-hidden` 遮罩 |

## 12. 提交前自检清单

- [ ] 没有新增十六进制色值、散值圆角、阴影和卡片框，也没有 Tailwind 原色（`red-*`、`green-*`、`amber-*`）
- [ ] 后台和个人中心用的是 §13 的原语类，没有手拼输入框和状态胶囊
- [ ] 一屏内的朱砂点不超过 3–4 个，主按钮只有一个
- [ ] 标题用衬线，眉标用等宽 12px，日期用 `DATE_DOT`
- [ ] 章节头沿用 3 / 9 栏结构
- [ ] 中文标题没有被 `overflow-hidden` 切掉，口号断在标点处
- [ ] 390 / 820 / 1440 三个宽度和暗色模式都截图看过
- [ ] 悬停、焦点和按下三态齐全，`prefers-reduced-motion` 下没有位移动画
- [ ] 控制台没有水合警告（截图前先清掉 `.nuxt/cache/nitro/routes/*`，否则看到的是旧 HTML）
- [ ] `pnpm typecheck`、`pnpm check:components`、`pnpm build` 全部通过

## 13. 工具界面（后台 / 个人中心）

`/admin/*` 和 `/me` 用同一套语言，只是信息密度更高。几十处表单和列表散写 Tailwind 一定会走样，所以收成了 `main.css` 里的原语类，**新页面直接用这些类，不要再拼一长串 class**：

| 类 | 用途 |
| --- | --- |
| `.field` | 下划线输入框。`input`、`select`、`textarea` 都用它，textarea 自动放开高度。压小尺寸时用 `!h-8` |
| `.field-label` / `.field-hint` | 字段标签（等宽 12px）/ 字段下方的说明 |
| `.panel` | 新建和编辑表单展开时的区域：`--bg-2` 底色加面板圆角，没有边框和阴影。**工具界面里唯一允许的容器** |
| `.ledger` | 账目式列表：顶部一条强线，行间是发丝线，没有外框。行内边距用 `px-2 py-4 md:px-3` |
| `.ledger-empty` | 空列表和出错态，和 ledger 同一对线 |
| `.sheet` | 表单分区：一条强线切开，不套卡片 |
| `.chip` | 筛选页签。选中态用 `aria-current` 或 `aria-pressed`，墨底；计数放在 `<sup>` 里；几何和 `.capsule` 同一套 |
| `.capsule` + `.capsule--xs/sm/md/lg` | 胶囊按钮/标签/操作；图标和文字自动做光学对齐，详见 [capsule-alignment.md](capsule-alignment.md) |
| `.icon-btn` / `.icon-btn-danger` | 行内 32px 圆形图标按钮 / 悬停泛红的删除按钮 |
| `.overlay-btn` | 叠在图片上的图标按钮（配合 `.icon-btn`），半透明纸色圆片 |
| `.status` + `status-ok/wait/bad/off` | 状态：一个色点加等宽小字。`off` 是空心圈（草稿、已隐藏） |
| `.dropzone` | 上传落点：纸色底加媒体圆角，不用虚线框 |

页面结构：

- 页面头用 `AdminPageTitle`：眉标会自动取所在的导航分组，下面是衬线标题，再往下一条强线。紧接着的内容**不要再画顶线**，否则会出现双线（仪表盘统计格和设置页第一节都用负边距或 `first:border-t-0` 处理了）。
- 设置这类长表单沿用前台的 3 / 9 栅格：左栏放编号和衬线节标题，右栏放字段。
- 选中行用 `bg-subtle`，不用朱砂描边。
- 批量操作条（`AdminBulkBar`）和 Toast 都是墨色浮层。BulkBar 会就地翻转 `--fg` / `--bg`，所以塞进去的 `UiAppButton` 不用知道自己在深色底上。
- 危险操作走 `AdminDeleteButton`，两段式确认，确认态是 `--danger` 底色。
- 个人中心沿用前台的 `SharedPageHeader`。左 3 栏是竖排的编号页签，窄屏下收成一排胶囊。

截图验证：`node scripts/shot.mjs <token> <path> <out.png> [宽] [高]`，前面加 `SHOT_DARK=1` 截暗色。
