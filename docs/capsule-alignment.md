# 胶囊控件与连续圆角规范

这份文档回答两个问题：**胶囊里的图标和文字怎么对齐**，以及**圆角怎么像 iOS 一样连续、同心**。
它是 [design-system.md](design-system.md) 的补充；视觉总原则仍以设计规范为准。

## 1. 从 Apple 的做法里抽出的规则

Apple 没有公开「灵动岛每个像素怎么摆」的实现文档，但 HIG 和系统组件给出了稳定的约束：

- **形状跟内容走。** 纯图标按钮用圆形，纯文字用圆角矩形/胶囊，图标 + 文字用胶囊（Buttons HIG）。
- **图标要做光学居中。** 几何居中不等于视觉居中，不对称图形（下载、播放、箭头）需要按视觉重量微调（Icons HIG）。
- **圆角是连续的，不是圆弧硬接直线。** iOS 使用连续曲率的 squircle；CSS 的普通 `border-radius` 只是在圆弧和直线之间做 C¹ 连接。
- **嵌套圆角要同心。** 内层圆角的圆心和外层圆角的圆心重合时，内半径 = 外半径 − 两者间距；计算值小于最小值时取最小值（ConcentricRectangle / concentric corner style）。
- **灵动岛给的是布局边界，不是尺寸模板。** 紧凑态把内容分成 sensor 左侧的 leading 和右侧的 trailing，展开态再分 leading / trailing / center / bottom；关键是每个区域独立计算位置，而不是把图标和文字当成一条居中的横排。Web 端对应的是「分区 + 安全区」：用独立 flex 区域和 `env(safe-area-inset-*)`，不要写死 59px。

参考：

- [Buttons](https://developer.apple.com/design/human-interface-guidelines/buttons)
- [Icons](https://developer.apple.com/design/human-interface-guidelines/icons)
- [ConcentricRectangle](https://developer.apple.com/documentation/swiftui/concentricrectangle)
- [concentric corner style](https://developer.apple.com/documentation/swiftui/edge/corner/style/concentric)
- [Live Activities](https://developer.apple.com/design/human-interface-guidelines/live-activities)

## 2. 胶囊几何

设：

- `H`：胶囊高度
- `R = H / 2`：端部半径
- `D`：图标尺寸
- `P0`：基础水平内边距
- `G`：图标和文字之间的间距

### 2.1 图标位置

图标的圆心对齐端部圆弧的圆心，而不是继续吃 `P0`：

```text
P_icon = (H − D) / 2
```

如果图标是 16px、胶囊 36px，则 `P_icon = 10px`；图标上下各留 10px，圆心正好在端部圆弧圆心。

### 2.2 文字侧光学补偿

端部是圆弧时，文字到圆角的视觉白边会比直角处小。按「圆弧面积与直角面积差」做一阶补偿：

```text
Δ = R × (1 − π/4) ≈ 0.2146R ≈ 0.1073H
P_text = P0 + Δ
```

这是工程近似，不是 Apple 公布的数值；它的作用是让文字侧和图标侧的视觉重量一致。

### 2.3 四种组合

| 组合 | 起始内边距 | 结束内边距 | 说明 |
| --- | --- | --- | --- |
| 纯文字 | `P0 + Δ` | `P0 + Δ` | 两侧都补偿 |
| 前置图标 | `(H − D)/2` | `P0 + Δ` | 文字从 `P_icon + D + G` 开始 |
| 后置图标 | `P0 + Δ` | `(H − D)/2` | 镜像 |
| 双图标 | `(H − D)/2` | `(H − D)/2` | 两端都以圆弧圆心为准 |
| 纯图标 | 0 | 0 | 宽度固定等于 `H`，必须是正方形触控区 |

### 2.4 垂直方向

- 用 `display: flex; align-items: center`，文字 `line-height: 1.2`。
- 不要用 `line-height: 1` 硬压：中文和拉丁字母的下伸部会被切，视觉上反而偏上。
- 对播放三角、下载箭头这类视觉重心明显偏一侧的图形，允许单点 `translate` 0.5–1px；不要给所有图标统一加 `translateY`。
- 刘海/灵动岛区域属于安全区问题：内容不能压进去。Web 端对应 `env(safe-area-inset-*)` 和 `padding-top`，不要用固定 59px 写死。

### 2.5 尺寸档位

| 档位 | 高度 | 基础 padding | 图标 | 间距 | 用途 |
| --- | --- | --- | --- | --- | --- |
| `xs` | 32px | 14px | 14px | 6px | 表格/评论内联操作 |
| `sm` | 36px | 16px | 16px | 6px | 页头、筛选、标签 |
| `md` | 40px | 20px | 16px | 8px | 主按钮、分页 |
| `lg` | 48px | 28px | 18px | 10px | 首屏 CTA |

图标约占高度 44%，和 SF Symbols 在胶囊按钮里的比例接近。

## 3. CSS 原语

实现集中在 `app/assets/css/components.css`，组件只写类名，不手拼 `rounded-full px-* gap-*`。

```html
<button class="capsule capsule--sm">
  <Icon name="lucide:search" />
  搜索
</button>
```

| 类 | 作用 |
| --- | --- |
| `.capsule` | 胶囊几何、光学补偿、默认尺寸 |
| `.capsule--xs/sm/md/lg` | 切换高度、padding、图标、间距 |
| `.capsule--icon` | 显式声明纯图标（宽度 = 高度，padding 0） |
| `.capsule--leading` | 图标前面还有装饰元素时，显式套用前置图标内边距 |
| `.capsule--trailing` | 图标后面还有元素时，显式套用后置图标内边距 |
| `.capsule--collapse-sm` | 小于 `sm` 断点时收成纯图标，隐藏非图标子节点 |
| `.chip` | 后台/筛选页签；文字侧已使用同一套光学补偿 |

规则：

- **不要用 `:only-child` 判断纯图标。** 文本节点不算元素子节点，「文字 + 一个 Icon」会被误判成纯图标。纯图标必须加 `.capsule--icon`。
- 图标必须是 `.capsule` 的直接子元素（Nuxt Icon 渲染为 `.iconify`），位置补偿才能生效；如果外面再包一层，给外层加 `capsule-icon` 并手动设定宽度。
- 图标前面有状态点/badge 时，`:first-child` 选不中，必须显式加 `.capsule--leading`；后面有元素时同理加 `.capsule--trailing`。
- 不要在 `.capsule` 上再写 `h-*`、`px-*`、`gap-*`、`rounded-*`，会破坏几何计算。需要改变尺寸就加档位类。
- 独立按钮的视觉高度可以小于 44px，但触控区必须至少 44×44；列表内联操作可以例外，但要有足够的行高。

## 4. 圆角系统

### 4.1 阶梯

| 令牌 | 值 | 用途 |
| --- | --- | --- |
| `--radius-ui-2xs` | 4px | 行内代码、极小徽标 |
| `--radius-ui-xs` | 8px | 小图标容器、缩略图 |
| `--radius-ui-sm` | 12px | 图片/封面（`--radius-media`） |
| `--radius-ui-md` | 16px | 中卡片、输入容器 |
| `--radius-ui-lg` | 20px | 面板、浮层（`--radius-panel`） |
| `--radius-ui-xl` | 28px | 模态、抽屉（`--radius-modal`） |
| `--radius-ui-2xl` | 36px | 全屏浮层/特殊容器 |
| `--radius-capsule` | 999px | 胶囊、圆形 |

不要写 `rounded-lg`、`rounded-2xl`、`rounded-[13px]` 这类散值。

### 4.2 连续圆角

iOS 的圆角是连续曲率；Web 上用 `corner-shape: squircle` 做渐进增强：

```css
@supports (corner-shape: squircle) {
  .radius-media,
  .radius-panel {
    corner-shape: squircle;
  }
}
```

项目还对现有的 `rounded-[var(--radius-media)]` / `rounded-[var(--radius-panel)]`
做了全局渐进增强；不支持的浏览器自动退回普通圆角，不影响布局。

注意：CSS 的 `squircle` 和 Apple 的 continuous corner 不是完全同一条曲线，只能算近似。需要像素级还原时要走 SVG 路径 / mask，不能只靠 `border-radius`。

### 4.3 同心嵌套

```text
R_inner = max(R_outer − gap, R_min)
```

例：外层 20px、间距 8px，内层应为 12px；不要内外都写 20px。

工具类：

```css
.radius-nested {
  border-radius: max(
    calc(var(--radius-outer) - var(--radius-inset)),
    var(--radius-ui-2xs)
  );
}
```

使用时在父级设置 `--radius-outer`、在子级设置 `--radius-inset`。

## 5. 已应用的控件

- `UiAppButton`（primary / secondary / ghost / danger，三档尺寸）
- 页头搜索、登录按钮、用户菜单项
- 文章筛选条、标签页标签、文章末尾标签
- 前后台分页的上一页/下一页
- 评论「回复」、评论加载更多、个人中心分页/下线设备
- 后台顶部搜索、批量操作条、封面添加、工具箱编辑器
- 后台侧栏导航项

仍保持原样的是纯装饰圆点、头像、纯图标按钮和状态点；它们不需要文字侧补偿，但圆角统一走 `--radius-capsule` 或对应语义令牌。

## 6. 自检

- [ ] 胶囊只写 `.capsule` + 档位类，没有 `rounded-full px-* gap-*`
- [ ] 带图标时图标是直接子元素，端部内边距是 `(H−D)/2`
- [ ] 纯文字胶囊两侧有约 `0.1073H` 的光学补偿
- [ ] 纯图标使用 `.capsule--icon`，不是靠 `:only-child`
- [ ] 没有新的散值圆角；嵌套圆角按 `outer − gap` 计算
- [ ] 44px 触控区、focus-visible、`prefers-reduced-motion` 都没有丢
- [ ] 390 / 820 / 1440 和暗色模式截图检查过
