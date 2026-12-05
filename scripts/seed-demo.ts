/**
 * 演示数据。灌一批像真的一样的内容，用来看设计效果和跑功能验证。
 *
 * 用法：
 *   pnpm db:seed:demo            # 追加；已有演示数据则跳过
 *   pnpm db:seed:demo --reset    # 先清空内容表再灌（保留用户、设置、社交账号）
 *
 * --reset 清的是：posts / comments / tags / videos / albums / photos /
 * friend_links / media / projects。**不动** users、site_settings、sessions ——
 * 清掉用户会连带删掉超管，站点就没人能进后台了。
 */
import 'dotenv/config'

import { sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/node-postgres'
import pg from 'pg'

import { excerptFrom, readingTime } from '../shared/utils/format'
import * as schema from '../server/db/schema'
import { databaseUrl } from '../server/utils/env'
import {
  albums,
  categories,
  comments,
  friendLinks,
  media,
  photos,
  posts,
  postsToTags,
  projects,
  siteSettings,
  socialLinks,
  tags,
  users,
  videos,
} from '../server/db/schema'

// pg 是 CJS 包，ESM 下只能默认导入再取属性
const pool = new pg.Pool({ connectionString: databaseUrl() })
const db = drizzle(pool, { schema })

const RESET = process.argv.includes('--reset')

/** n 天前。演示数据的时间要散开，列表和归档才像真的 */
function daysAgo(n: number, hour = 10): Date {
  const d = new Date()
  d.setDate(d.getDate() - n)
  d.setHours(hour, (n * 7) % 60, 0, 0)
  return d
}

/** n 天后，用于定时发布的文章 */
function daysLater(n: number): Date {
  return daysAgo(-n, 9)
}

async function main() {
  if (RESET) {
    console.log('\n🧹 清空内容表（保留用户、设置、会话）...')
    await db.delete(postsToTags)
    await db.delete(comments)
    await db.delete(posts)
    await db.delete(tags)
    await db.delete(photos)
    await db.delete(albums)
    await db.delete(videos)
    await db.delete(friendLinks)
    await db.delete(media)
    await db.delete(projects)
    console.log('✔ 已清空\n')
  }

  // 项目表是后加的：老库上文章已经灌过、下面会整体跳过，所以单独判断、单独补
  await seedProjects()

  // 检查是否已有演示数据
  const [existing] = await db
    .select({ slug: posts.slug })
    .from(posts)
    .where(sql`${posts.slug} LIKE 'nuxt-%' OR ${posts.slug} LIKE 'token-%'`)
    .limit(1)

  if (existing && !RESET) {
    console.log('· 已有演示数据，跳过（加 --reset 可强制重新灌）')
    return
  }

  console.log('📦 灌入演示数据...\n')

  // 确保有分类（首次 seed 可能还没有）
  const [tech, notes, photo] = await Promise.all([
    db.select({ id: categories.id }).from(categories).where(sql`slug = 'tech'`).limit(1),
    db.select({ id: categories.id }).from(categories).where(sql`slug = 'notes'`).limit(1),
    db.select({ id: categories.id }).from(categories).where(sql`slug = 'photography'`).limit(1),
  ])

  const categoryMap = {
    tech: tech[0]?.id ?? 1,
    notes: notes[0]?.id ?? 2,
    photography: photo[0]?.id ?? 3,
  }

  // 创建标签（去重）
  const { DEMO_POSTS } = await import('./demo-content')
  const allTags = [...new Set(DEMO_POSTS.flatMap((p) => p.tags))]
  const tagIds: Record<string, number> = {}

  for (const name of allTags) {
    const [row] = await db
      .insert(tags)
      .values({ name, slug: name.toLowerCase().replace(/\s+/g, '-') })
      .onConflictDoUpdate({ target: tags.slug, set: { name } })
      .returning({ id: tags.id })
    tagIds[name] = row!.id
  }

  console.log(`✔ 已创建/更新 ${allTags.length} 个标签`)

  // 获取超管 ID（评论时用）
  const [admin] = await db.select({ id: users.id }).from(users).where(sql`role = 'super_admin'`).limit(1)
  const adminId = admin?.id ?? 1

  // 插入文章
  let postCount = 0
  for (const p of DEMO_POSTS) {
    /*
     * 字段名必须和 schema 完全一致 —— Drizzle 对不存在的键**不报错**，
     * 直接静默丢掉。我第一版写了 `cover` 和 `authorId`，跑得好好的，
     * 但封面全是 null。只能靠核对库里的数据发现。
     */
    const publishedAt =
      p.status !== 'published' ? null : p.daysAgo > 0 ? daysAgo(p.daysAgo) : daysLater(-p.daysAgo)

    const [row] = await db
      .insert(posts)
      .values({
        slug: p.slug,
        title: p.title,
        content: p.content,
        excerpt: p.excerpt || excerptFrom(p.content),
        categoryId: categoryMap[p.category],
        status: p.status,
        publishedAt,
        featured: p.featured ?? false,
        views: p.views,
        coverImage: p.cover ?? null,
        // 和接口保持同一套算法，别在演示数据里写死
        readingTime: readingTime(p.content),
        createdAt: publishedAt ?? daysAgo(p.daysAgo > 0 ? p.daysAgo : 1),
        updatedAt: publishedAt ?? daysAgo(p.daysAgo > 0 ? p.daysAgo : 1),
      })
      .onConflictDoUpdate({
        target: posts.slug,
        set: {
          title: p.title,
          content: p.content,
          excerpt: p.excerpt || excerptFrom(p.content),
          coverImage: p.cover ?? null,
          readingTime: readingTime(p.content),
          views: p.views,
        },
      })
      .returning({ id: posts.id })

    // 关联标签
    const postId = row!.id
    for (const tagName of p.tags) {
      await db
        .insert(postsToTags)
        .values({ postId, tagId: tagIds[tagName]! })
        .onConflictDoNothing()
    }

    postCount++
  }

  console.log(`✔ 已创建/更新 ${postCount} 篇文章`)

  /*
   * 再造一个普通用户，用来演示「登录用户的评论」——
   * 前台会显示他的头像、评论里带 userId。
   * 注意：不能造第二个超管，数据库有部分唯一索引挡着。
   */
  const [reader] = await db
    .insert(users)
    .values({
      email: 'reader@example.com',
      name: '林一舟',
      role: 'user',
      bio: '前端开发，偶尔写点东西。',
      avatar: 'https://picsum.photos/seed/reader-avatar/200/200',
      lastLoginAt: daysAgo(2),
      createdAt: daysAgo(30),
    })
    .onConflictDoUpdate({ target: users.email, set: { name: '林一舟' } })
    .returning({ id: users.id })

  const readerId = reader!.id
  console.log('✔ 已创建示例普通用户 reader@example.com')

  const bySlug = new Map(
    (await db.select({ id: posts.id, slug: posts.slug }).from(posts)).map((p) => [p.slug, p.id]),
  )

  /**
   * 评论按「话题」组织，每条都针对具体文章的具体内容 ——
   * 通用的「写得很好已收藏」看不出嵌套层级和长文本换行的效果。
   * parent 用数组下标引用同一批里的前一条，插入时再换成真实 id。
   */
  type DemoComment = {
    slug: string
    name: string
    email: string
    website?: string
    content: string
    status: 'approved' | 'pending' | 'spam'
    daysAgo: number
    /** 回复的目标在本数组里的下标 */
    replyTo?: number
    /** 站长本人回复：免审核 + 带作者标记 */
    isAuthor?: boolean
    /** 登录用户发的 */
    asReader?: boolean
  }

  const DEMO_COMMENTS: DemoComment[] = [
    {
      slug: 'nuxt-4-ssr-cache-tradeoffs',
      name: '陈路',
      email: 'chenlu@example.com',
      website: 'https://chenlu.example',
      content:
        'Buffer 那个坑我也遇到过，当时排查了一下午。最气的是 Content-Type 还是对的，看响应头完全正常，最后是把响应体 dump 出来才发现是 JSON。',
      status: 'approved',
      daysAgo: 1,
    },
    {
      slug: 'nuxt-4-ssr-cache-tradeoffs',
      name: '站长',
      email: 'admin@local',
      content:
        '对，这个错误现象特别有误导性。我现在的做法是二进制响应一律不走 routeRules 的 swr，自己按 base64 缓存，宁可多写几行。',
      status: 'approved',
      daysAgo: 1,
      replyTo: 0,
      isAuthor: true,
    },
    {
      slug: 'nuxt-4-ssr-cache-tradeoffs',
      name: '林一舟',
      email: 'reader@example.com',
      content:
        '请教一下，多实例部署的时候 SWR 缓存是每个实例各存一份吗？如果是的话，两个实例的缓存过期时间不同步，用户刷新几次会看到内容跳变吧。',
      status: 'approved',
      daysAgo: 2,
      asReader: true,
    },
    {
      slug: 'nuxt-4-ssr-cache-tradeoffs',
      name: '站长',
      email: 'admin@local',
      content:
        '是的，默认是进程内存储，各实例独立。要一致就得把 Nitro 的 storage 挂到 Redis 上。我这站单实例所以还没做，已经记在待办里了。',
      status: 'approved',
      daysAgo: 2,
      replyTo: 2,
      isAuthor: true,
    },
    {
      slug: 'nuxt-4-ssr-cache-tradeoffs',
      name: '匿名访客',
      email: 'guest01@example.com',
      content: '这篇的表格很实用，收藏了。想问下 TTL 具体怎么分档，有经验值吗？',
      status: 'pending',
      daysAgo: 0,
    },
    {
      slug: 'token-auth-over-sealed-cookie',
      name: '周然',
      email: 'zhouran@example.com',
      content:
        '「角色不能存在 token 里」这条我很认同。之前项目里为了省一次查询把权限塞进 JWT，结果封号功能形同虚设，被封的人照样能用到过期。后来只能加一张黑名单表，等于又把状态加回来了，绕一圈还不如一开始就查库。',
      status: 'approved',
      daysAgo: 3,
    },
    {
      slug: 'token-auth-over-sealed-cookie',
      name: '站长',
      email: 'admin@local',
      content:
        '「加黑名单表等于把状态加回来」总结得很到位。无状态的收益在需要吊销的那一刻就还回去了。',
      status: 'approved',
      daysAgo: 3,
      replyTo: 5,
      isAuthor: true,
    },
    {
      slug: 'token-auth-over-sealed-cookie',
      name: '吴迪',
      email: 'wudi@example.com',
      content: '滑动续期那段有个疑问：如果用户一直活跃，会话是不是就永远不过期了？',
      status: 'approved',
      daysAgo: 4,
    },
    {
      slug: 'token-auth-over-sealed-cookie',
      name: 'crypto_spam_bot',
      email: 'spam@spam.example',
      website: 'https://buy-cheap-crypto.example',
      content: '限时优惠！点击链接领取加密货币空投，错过不再有！！！',
      status: 'spam',
      daysAgo: 2,
    },
    {
      slug: 'chinese-typography-in-web-design',
      name: '苏晴',
      email: 'suqing@example.com',
      content:
        'overflow-hidden 那个坑太真实了。我上次是「藏」字的下半部被切了一条，还以为是字体文件有问题，换了三个字体才想到是遮罩。',
      status: 'approved',
      daysAgo: 5,
    },
    {
      slug: 'chinese-typography-in-web-design',
      name: '林一舟',
      email: 'reader@example.com',
      content: '行高 1.2 是下限这条能不能再展开讲讲？我一直用 1.1，多行标题确实觉得挤但说不出为什么。',
      status: 'approved',
      daysAgo: 6,
      asReader: true,
    },
    {
      slug: 'why-i-ditched-password-auth',
      name: '何伟',
      email: 'hewei@example.com',
      content:
        '「邮箱不安全的话密码也保护不了什么」——这句话点醒我了。之前一直觉得验证码登录不够严肃，但仔细想想找回密码走的也是同一个邮箱。',
      status: 'approved',
      daysAgo: 7,
    },
    {
      slug: 'why-i-ditched-password-auth',
      name: '赵鑫',
      email: 'zhaoxin@example.com',
      content: '邮件送达率确实是个问题。我的站用的是自建 SMTP，进垃圾箱的比例大概 5%，后来换成第三方服务才好一些。',
      status: 'approved',
      daysAgo: 8,
    },
    {
      slug: 'shooting-city-at-dawn',
      name: '孟舒',
      email: 'mengshu@example.com',
      content:
        '「最好的相机是你早上六点愿意带出门的那台」——这句我要抄走了。去年买了套大三元，结果背两次之后就一直放家里，现在天天挂着一个饼干头。',
      status: 'approved',
      daysAgo: 8,
    },
    {
      slug: 'shooting-city-at-dawn',
      name: '站长',
      email: 'admin@local',
      content: '背过一次就知道了。重量这个东西没法靠意志力克服，只能靠减配。',
      status: 'approved',
      daysAgo: 8,
      replyTo: 13,
      isAuthor: true,
    },
    {
      slug: 'shooting-city-at-dawn',
      name: '林一舟',
      email: 'reader@example.com',
      content: '湿地面反光那条很实用，下次早起试试。请问一般几点出门比较合适？',
      status: 'approved',
      daysAgo: 7,
      asReader: true,
    },
  ]

  const insertedIds: number[] = []
  let commentCount = 0

  for (const [i, c] of DEMO_COMMENTS.entries()) {
    const postId = bySlug.get(c.slug)
    if (!postId) continue

    const [row] = await db
      .insert(comments)
      .values({
        postId,
        parentId: c.replyTo !== undefined ? (insertedIds[c.replyTo] ?? null) : null,
        userId: c.asReader ? readerId : c.isAuthor ? adminId : null,
        authorName: c.name,
        authorEmail: c.email,
        authorWebsite: c.website ?? null,
        content: c.content,
        status: c.status,
        isAuthor: c.isAuthor ?? false,
        createdAt: daysAgo(c.daysAgo, 14),
      })
      .returning({ id: comments.id })

    insertedIds[i] = row!.id
    commentCount++
  }

  const pending = DEMO_COMMENTS.filter((c) => c.status === 'pending').length
  const spam = DEMO_COMMENTS.filter((c) => c.status === 'spam').length
  const nested = DEMO_COMMENTS.filter((c) => c.replyTo !== undefined).length
  console.log(
    `✔ 已创建 ${commentCount} 条评论（${nested} 条嵌套回复、${pending} 条待审、${spam} 条垃圾）`,
  )

  // 添加视频
  const videoData = [
    {
      slug: 'gsap-page-transition',
      title: '用 GSAP Flip 做页面转场',
      videoUrl: 'https://www.bilibili.com/video/BV1xx411c7XD',
      provider: 'bilibili' as const,
      description: '从零实现一个卡片到详情页的形变转场，顺便讲讲 Flip 插件的取巧之处和它的边界。',
      duration: 1284,
      order: 1,
    },
    {
      slug: 'nuxt-4-whats-new',
      title: 'Nuxt 4 有哪些实际影响',
      videoUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      provider: 'youtube' as const,
      description: '目录结构变化、SSR 缓存策略、以及升级过程中会撞到的几个不兼容改动。',
      duration: 902,
      order: 2,
    },
    {
      slug: 'chinese-typography-walkthrough',
      title: '中文网页排版的十分钟检查清单',
      videoUrl: 'https://www.bilibili.com/video/BV1yy411a7BC',
      provider: 'bilibili' as const,
      description: '行高、标点、字体回退，逐条对着页面改一遍，前后对比。',
      duration: 615,
      order: 3,
    },
    {
      slug: 'hidden-video-draft',
      title: '未公开的录屏',
      videoUrl: 'https://www.bilibili.com/video/BV1zz411z7ZZ',
      provider: 'bilibili' as const,
      description: '还没剪完，用来验证 visible=false 在前台确实不出现。',
      visible: false,
      order: 9,
    },
  ]

  for (const v of videoData) {
    await db
      .insert(videos)
      .values({
        ...v,
        thumbnail: `https://picsum.photos/seed/${v.slug}/1280/720`,
        publishedAt: daysAgo(v.order * 6 + 2),
        createdAt: daysAgo(v.order * 6 + 2),
      })
      .onConflictDoUpdate({ target: videos.slug, set: { title: v.title } })
  }

  console.log(`✔ 已创建 ${videoData.length} 个视频（含 1 个隐藏）`)

  // 添加友链
  // 字段名对齐 schema：avatar 不是 logo、contactEmail 不是 email
  const linkData = [
    {
      name: '半山腰的信号',
      url: 'https://banshanyao.example',
      description: '写前端工程化和一些工具链的折腾记录',
      avatar: 'https://picsum.photos/seed/link-a/120/120',
      contactEmail: 'hi@banshanyao.example',
      status: 'approved' as const,
      order: 1,
    },
    {
      name: '设计笔记',
      url: 'https://design-notes.example',
      description: '交互与视觉，偶尔翻译点国外文章',
      avatar: 'https://picsum.photos/seed/link-b/120/120',
      contactEmail: 'hello@design-notes.example',
      status: 'approved' as const,
      order: 2,
    },
    {
      name: '深夜食堂日记',
      url: 'https://midnight-diner.example',
      description: '做饭、拍照、记录，和代码无关的地方',
      avatar: 'https://picsum.photos/seed/link-c/120/120',
      contactEmail: 'cook@midnight-diner.example',
      status: 'approved' as const,
      order: 3,
    },
    {
      name: '刚提交的申请',
      url: 'https://just-applied.example',
      description: '这条是待审核状态，用来看后台的审核流程和侧栏红点',
      contactEmail: 'apply@just-applied.example',
      status: 'pending' as const,
      order: 0,
    },
    {
      name: '被拒绝的站点',
      url: 'https://rejected.example',
      description: '内容不符，用来验证「已拒绝」这一档的显示',
      contactEmail: 'no@rejected.example',
      status: 'rejected' as const,
      order: 0,
    },
  ]

  for (const link of linkData) {
    await db
      .insert(friendLinks)
      .values({ ...link, createdAt: daysAgo(link.order * 4 + 1) })
      .onConflictDoNothing()
  }

  const pendingLinks = linkData.filter((l) => l.status === 'pending').length
  console.log(`✔ 已创建 ${linkData.length} 个友链（${pendingLinks} 个待审核）`)

  // 添加媒体库记录（模拟上传过的文件）
  const mediaData = [
    {
      key: 'uploads/2024/cover-nuxt-cache.jpg',
      filename: 'cover-nuxt-cache.jpg',
      mimeType: 'image/jpeg',
      size: 245678,
      url: 'https://picsum.photos/seed/nuxt-cache/1600/900',
      width: 1600,
      height: 900,
    },
    {
      key: 'uploads/2024/avatar-demo.png',
      filename: 'avatar-demo.png',
      mimeType: 'image/png',
      size: 15234,
      url: 'https://picsum.photos/seed/avatar/400/400',
      width: 400,
      height: 400,
    },
  ]

  for (const m of mediaData) {
    await db
      .insert(media)
      .values({
        ...m,
        createdAt: daysAgo(Math.floor(Math.random() * 15) + 1),
      })
      .onConflictDoNothing()
  }

  console.log(`✔ 已创建 ${mediaData.length} 个媒体文件`)

  /*
   * 相册和照片。图片用 picsum.photos —— 它按 seed 返回稳定的图，
   * 这样每次 seed 出来的相册内容一致，截图对比才有意义。
   * 尺寸刻意混了横竖幅，图片墙是 masonry 布局，全同尺寸看不出效果。
   */
  const ALBUMS = [
    {
      slug: 'city-walk-2026',
      title: '城市漫步',
      description: '周末在城里瞎走拍的一些片子，大部分是清晨和傍晚。',
      order: 1,
      photos: [
        { seed: 'walk-1', w: 1200, h: 1600, caption: '巷口的早餐摊', location: '杭州 · 小河直街' },
        { seed: 'walk-2', w: 1600, h: 1067, caption: '雨后的电线', location: '杭州 · 拱墅' },
        { seed: 'walk-3', w: 1600, h: 1067, caption: '傍晚的运河', location: '杭州 · 运河边' },
        { seed: 'walk-4', w: 1067, h: 1600, caption: '老楼的楼梯间', location: '杭州 · 湖墅南路' },
        { seed: 'walk-5', w: 1600, h: 900, caption: '桥下的光', location: '杭州 · 大关桥' },
        { seed: 'walk-6', w: 1200, h: 1500, caption: '晒着的被子', location: '杭州 · 小河直街' },
      ],
    },
    {
      slug: 'desk-setup',
      title: '桌面与器材',
      description: '工位的一些记录，顺便存一下设备的样子。',
      order: 2,
      photos: [
        { seed: 'desk-1', w: 1600, h: 1067, caption: '常驻的两块屏', location: null },
        { seed: 'desk-2', w: 1200, h: 1600, caption: '键盘和一杯凉了的咖啡', location: null },
        { seed: 'desk-3', w: 1600, h: 1067, caption: '深夜的显示器', location: null },
        { seed: 'desk-4', w: 1400, h: 1400, caption: '镜头们', location: null },
      ],
    },
    {
      slug: 'hidden-album-draft',
      title: '未整理的底片',
      description: '还没挑完，先不公开。用来验证「隐藏相册」在前台确实不出现。',
      order: 3,
      visible: false,
      photos: [{ seed: 'hidden-1', w: 1600, h: 1067, caption: '待挑选', location: null }],
    },
  ]

  let albumCount = 0
  let photoCount = 0

  for (const a of ALBUMS) {
    const [album] = await db
      .insert(albums)
      .values({
        slug: a.slug,
        title: a.title,
        description: a.description,
        coverImage: `https://picsum.photos/seed/${a.photos[0]!.seed}/1200/800`,
        visible: a.visible ?? true,
        order: a.order,
        createdAt: daysAgo(a.order * 9),
      })
      .onConflictDoUpdate({ target: albums.slug, set: { title: a.title } })
      .returning({ id: albums.id })

    for (const [i, ph] of a.photos.entries()) {
      await db.insert(photos).values({
        albumId: album!.id,
        url: `https://picsum.photos/seed/${ph.seed}/${ph.w}/${ph.h}`,
        width: ph.w,
        height: ph.h,
        caption: ph.caption,
        location: ph.location,
        order: i,
        takenAt: daysAgo(a.order * 9 + i),
        createdAt: daysAgo(a.order * 9),
      })
      photoCount++
    }
    albumCount++
  }

  console.log(`✔ 已创建 ${albumCount} 个相册、${photoCount} 张照片（含 1 个隐藏相册）`)

  /*
   * 站点设置。空表时全部走默认值，结果是作者卡没有简介、页脚没有备案信息，
   * 看起来像功能没做完。这里只填**演示需要**的几项，不动 notifyEmail
   * 和 analyticsScript（前者是真实邮箱、后者是 XSS 入口，都该由站长自己填）。
   */
  const SETTINGS: Record<string, string> = {
    siteDescription: '代码笔墨，心若星河，创意通灵。',
    footerTagline: '与亲近之人不要说气话，不要说反话，不要不说话。',
    siteKeywords: '前端, Nuxt, Vue, 全栈, 摄影, 技术博客',
    authorName: '陈佳宝',
    authorBio: '前端工程师，做过几年 Web 和一点点后端。喜欢把踩过的坑写下来，顺便拍照。',
    footerText: '内容除注明外均为原创，转载请注明出处。',
  }

  for (const [key, value] of Object.entries(SETTINGS)) {
    await db
      .insert(siteSettings)
      .values({ key, value })
      // 已经手动改过的设置不覆盖 —— 演示数据不该冲掉真实配置
      .onConflictDoNothing()
  }

  console.log(`✔ 已填 ${Object.keys(SETTINGS).length} 项站点设置（已有值的不覆盖）`)

  // 社交账号：seed.ts 建过就跳过，这里补齐到三个让作者卡和页脚不至于太空
  const socialData = [
    { platform: 'github', label: 'GitHub', url: 'https://github.com', icon: 'github', order: 1 },
    { platform: 'bilibili', label: '哔哩哔哩', url: 'https://space.bilibili.com', icon: 'bilibili', order: 2 },
    { platform: 'email', label: '给我写信', url: 'mailto:hello@example.com', icon: 'mail', order: 3 },
  ]
  const [hasSocial] = await db.select({ id: socialLinks.id }).from(socialLinks).limit(1)
  if (!hasSocial) {
    await db.insert(socialLinks).values(socialData)
    console.log(`✔ 已创建 ${socialData.length} 个社交账号`)
  } else {
    console.log('· 已有社交账号，跳过')
  }

  console.log('\n✨ 演示数据已就位，可以开始看效果了\n')
}

/** 演示项目。地址全是 .example，不指向任何真实站点 */
async function seedProjects() {
  const [has] = await db.select({ id: projects.id }).from(projects).limit(1)
  if (has) {
    console.log('· 已有项目，跳过')
    return
  }
  const data = [
    {
      name: '墨迹',
      description: '给中文写作者的极简 Markdown 编辑器，离线可用，自动按标点断行。',
      url: 'https://moji.example',
      repoUrl: 'https://github.com/example/moji',
      coverImage: 'https://picsum.photos/seed/proj-moji/1200/900',
      techStack: 'Vue, CodeMirror, IndexedDB',
      year: 2026,
      featured: true,
      order: 1,
    },
    {
      name: '节气',
      description: '二十四节气日历，每个节气配一首诗和一张当季的照片。',
      url: 'https://jieqi.example',
      repoUrl: null,
      coverImage: null,
      techStack: 'Nuxt, Satori',
      year: 2025,
      featured: true,
      order: 2,
    },
    {
      name: 'pg-slowlog',
      description: '把 PostgreSQL 慢查询日志整理成按指纹聚合的报表，一条命令跑完。',
      url: 'https://pg-slowlog.example',
      repoUrl: 'https://github.com/example/pg-slowlog',
      coverImage: 'https://picsum.photos/seed/proj-pg/1200/900',
      techStack: 'Node.js, PostgreSQL',
      year: 2025,
      featured: true,
      order: 3,
    },
    {
      name: '色卡',
      description: '从照片里取主色，生成一套带对比度标注的配色。',
      url: 'https://seka.example',
      repoUrl: 'https://github.com/example/seka',
      coverImage: 'https://picsum.photos/seed/proj-seka/1200/900',
      techStack: 'TypeScript, Canvas',
      year: 2024,
      featured: false,
      order: 4,
    },
    {
      name: '旧草稿',
      description: '隐藏状态的项目，用来验证前台不显示。',
      url: 'https://hidden.example',
      repoUrl: null,
      coverImage: null,
      techStack: null,
      year: 2023,
      featured: false,
      visible: false,
      order: 9,
    },
  ]
  await db.insert(projects).values(data)
  console.log(`✔ 已创建 ${data.length} 个项目（${data.filter((d) => d.visible === false).length} 个隐藏）`)
}

main()
  .catch((err) => {
    console.error('✖ 演示数据灌入失败:', err.message)
    process.exitCode = 1
  })
  .finally(() => pool.end())



