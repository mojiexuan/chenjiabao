import { and, count, eq, inArray } from 'drizzle-orm'
import type { z } from 'zod'

import type {
  albumInputSchema,
  categoryInputSchema,
  friendLinkInputSchema,
  photoInputSchema,
  PostInput,
  socialInputSchema,
  videoInputSchema,
} from '#shared/schemas/content'

import { db } from '../db'
import {
  albums,
  categories,
  comments,
  friendLinks,
  media,
  photos,
  posts,
  postsToTags,
  socialLinks,
  tags,
  users,
  videos,
} from '../db/schema'

/*
 * 后台写操作的模型层。接口层只管鉴权、校验、报错和拼返回值，
 * 这里只管读写库：命中与否用 boolean / null 交回去，404 由接口层决定。
 *
 * slug 冲突（唯一索引）的异常原样抛出，由接口层用 isUniqueViolation 翻成 409 ——
 * 报错文案里要带上 slug，放在接口层更直观。
 */

type AlbumInput = z.infer<typeof albumInputSchema>
type CategoryInput = z.infer<typeof categoryInputSchema>
type FriendLinkInput = z.infer<typeof friendLinkInputSchema>
type PhotoInput = z.infer<typeof photoInputSchema>
type SocialInput = z.infer<typeof socialInputSchema>
type VideoInput = z.infer<typeof videoInputSchema>

/* ---- 文章 ---- */

export async function createPost(input: PostInput, slug: string, tagIds: number[]) {
  const [created] = await db
    .insert(posts)
    .values(buildPostValues(input, slug))
    .returning({ id: posts.id, slug: posts.slug })

  if (created && tagIds.length) {
    await db.insert(postsToTags).values(tagIds.map((tagId) => ({ postId: created.id, tagId })))
  }

  await syncPostCovers(created!.id, input.extraCovers)
  return created!
}

/** 更新前要拿旧 slug 判断是否改名、拿旧 publishedAt 保留首发时间 */
export async function getPostSlugState(id: number) {
  const [current] = await db
    .select({ slug: posts.slug, publishedAt: posts.publishedAt })
    .from(posts)
    .where(eq(posts.id, id))
    .limit(1)
  return current ?? null
}

export async function updatePost(
  id: number,
  input: PostInput,
  slug: string,
  publishedAt: Date | null,
) {
  await db.update(posts).set(buildPostValues(input, slug, publishedAt)).where(eq(posts.id, id))

  // 标签关系整体重建，比逐个 diff 简单且不易出错
  const tagIds = await resolveTags(input.tagNames)
  await db.delete(postsToTags).where(eq(postsToTags.postId, id))
  if (tagIds.length) {
    await db.insert(postsToTags).values(tagIds.map((tagId) => ({ postId: id, tagId })))
  }

  await syncPostCovers(id, input.extraCovers)
}

/** 返回被删文章的 slug（接口层要拿去清缓存），没命中返回 null */
export async function deletePost(id: number) {
  const [deleted] = await db.delete(posts).where(eq(posts.id, id)).returning({ slug: posts.slug })
  return deleted?.slug ?? null
}

/** 列表页的快捷开关：发布/草稿、精选/取消。返回切换后的值，没命中返回 null */
export async function togglePostField(
  id: number,
  field: 'status' | 'featured',
): Promise<{ featured: boolean } | { status: 'draft' | 'published' } | null> {
  const [row] = await db
    .select({ status: posts.status, featured: posts.featured, publishedAt: posts.publishedAt })
    .from(posts)
    .where(eq(posts.id, id))
    .limit(1)
  if (!row) return null

  if (field === 'featured') {
    await db.update(posts).set({ featured: !row.featured }).where(eq(posts.id, id))
    return { featured: !row.featured }
  }

  const next = row.status === 'published' ? 'draft' : 'published'
  await db
    .update(posts)
    .set({
      status: next,
      publishedAt: next === 'published' ? (row.publishedAt ?? new Date()) : null,
    })
    .where(eq(posts.id, id))
  return { status: next }
}

export async function bulkPostAction(
  ids: number[],
  action: 'delete' | 'publish' | 'draft' | 'feature' | 'unfeature',
) {
  if (action === 'delete') {
    await db.delete(posts).where(inArray(posts.id, ids))
  } else if (action === 'publish' || action === 'draft') {
    await db
      .update(posts)
      .set({ status: action === 'publish' ? 'published' : 'draft', updatedAt: new Date() })
      .where(inArray(posts.id, ids))
  } else {
    await db
      .update(posts)
      .set({ featured: action === 'feature', updatedAt: new Date() })
      .where(inArray(posts.id, ids))
  }
}

/* ---- 分类 ---- */

function categoryValues(input: CategoryInput, slug: string) {
  return {
    name: input.name,
    slug,
    description: input.description || null,
    color: input.color,
    order: input.order,
  }
}

export async function createCategory(input: CategoryInput, slug: string) {
  const [row] = await db
    .insert(categories)
    .values(categoryValues(input, slug))
    .returning({ id: categories.id })
  return row!.id
}

export async function updateCategory(id: number, input: CategoryInput, slug: string) {
  await db.update(categories).set(categoryValues(input, slug)).where(eq(categories.id, id))
}

export async function countCategoryPosts(id: number) {
  const [used] = await db.select({ n: count() }).from(posts).where(eq(posts.categoryId, id))
  return used?.n ?? 0
}

export async function deleteCategory(id: number) {
  await db.delete(categories).where(eq(categories.id, id))
}

/* ---- 标签 ---- */

export async function createTag(name: string) {
  const [row] = await db
    .insert(tags)
    .values({ name, slug: slugify(name) })
    .returning({ id: tags.id })
  return row!.id
}

export async function updateTag(id: number, name: string) {
  await db.update(tags).set({ name, slug: slugify(name) }).where(eq(tags.id, id))
}

export async function deleteTag(id: number) {
  // posts_to_tags 有级联删除，直接删标签即可
  await db.delete(tags).where(eq(tags.id, id))
}

/* ---- 评论 ---- */

/** 后台回复只要求父评论在同一篇文章下，不管审核状态 */
export async function parentCommentExists(parentId: number, postId: number) {
  const [parent] = await db
    .select({ id: comments.id })
    .from(comments)
    .where(and(eq(comments.id, parentId), eq(comments.postId, postId)))
    .limit(1)
  return !!parent
}

/** 站长自己回复，标记为作者且免审核 */
export async function createAuthorReply(params: {
  postId: number
  parentId: number
  authorName: string
  authorEmail: string
  content: string
}) {
  await db.insert(comments).values({ ...params, status: 'approved', isAuthor: true })
}

export async function setCommentStatus(id: number, status: 'pending' | 'approved' | 'spam') {
  await db.update(comments).set({ status }).where(eq(comments.id, id))
}

export async function deleteComment(id: number) {
  await db.delete(comments).where(eq(comments.id, id))
}

export async function bulkCommentAction(
  ids: number[],
  action: 'delete' | 'approve' | 'spam' | 'pending',
) {
  if (action === 'delete') {
    await db.delete(comments).where(inArray(comments.id, ids))
  } else {
    const status = action === 'approve' ? 'approved' : action
    await db.update(comments).set({ status }).where(inArray(comments.id, ids))
  }
}

/* ---- 友链 ---- */

/** 站长手动添加的友链直接通过审核 */
export async function createFriendLink(input: FriendLinkInput) {
  const [row] = await db
    .insert(friendLinks)
    .values({
      name: input.name,
      url: input.url,
      avatar: input.avatar || null,
      description: input.description || null,
      order: input.order,
      status: 'approved',
    })
    .returning({ id: friendLinks.id })
  return row!.id
}

export async function setFriendLinkStatus(
  id: number,
  status: 'pending' | 'approved' | 'rejected',
) {
  await db.update(friendLinks).set({ status }).where(eq(friendLinks.id, id))
}

export async function deleteFriendLink(id: number) {
  await db.delete(friendLinks).where(eq(friendLinks.id, id))
}

/* ---- 社交链接 ---- */

export async function createSocialLink(input: SocialInput) {
  const [row] = await db.insert(socialLinks).values(input).returning({ id: socialLinks.id })
  return row!.id
}

export async function updateSocialLink(id: number, input: SocialInput) {
  await db.update(socialLinks).set(input).where(eq(socialLinks.id, id))
}

export async function deleteSocialLink(id: number) {
  await db.delete(socialLinks).where(eq(socialLinks.id, id))
}

/* ---- 视频 ---- */

function videoValues(input: VideoInput, slug: string) {
  return {
    title: input.title,
    slug,
    description: input.description || null,
    provider: input.provider,
    videoUrl: input.videoUrl,
    thumbnail: input.thumbnail || null,
    duration: input.duration ?? null,
    visible: input.visible,
    order: input.order,
  }
}

export async function createVideo(input: VideoInput, slug: string) {
  const [row] = await db
    .insert(videos)
    .values({ ...videoValues(input, slug), publishedAt: new Date() })
    .returning({ id: videos.id })
  return row!.id
}

export async function updateVideo(id: number, input: VideoInput, slug: string) {
  await db.update(videos).set(videoValues(input, slug)).where(eq(videos.id, id))
}

export async function deleteVideo(id: number) {
  await db.delete(videos).where(eq(videos.id, id))
}

/* ---- 相册 ---- */

function albumValues(input: AlbumInput, slug: string) {
  return {
    title: input.title,
    slug,
    description: input.description || null,
    coverImage: input.coverImage || null,
    visible: input.visible,
    order: input.order,
  }
}

export async function createAlbum(input: AlbumInput, slug: string) {
  const [row] = await db
    .insert(albums)
    .values(albumValues(input, slug))
    .returning({ id: albums.id })
  return row!.id
}

export async function updateAlbum(id: number, input: AlbumInput, slug: string) {
  await db.update(albums).set(albumValues(input, slug)).where(eq(albums.id, id))
}

export async function deleteAlbum(id: number) {
  // photos 有级联删除，相册删掉照片记录一起走
  await db.delete(albums).where(eq(albums.id, id))
}

export async function albumExists(id: number) {
  const [album] = await db.select({ id: albums.id }).from(albums).where(eq(albums.id, id)).limit(1)
  return !!album
}

export async function addAlbumPhotos(albumId: number, items: PhotoInput[]) {
  // 接在现有照片后面排序
  const [existing] = await db
    .select({ n: count() })
    .from(photos)
    .where(eq(photos.albumId, albumId))
  const offset = existing?.n ?? 0

  await db.insert(photos).values(
    items.map((p, i) => ({
      albumId,
      url: p.url,
      width: p.width,
      height: p.height,
      caption: p.caption || null,
      location: p.location || null,
      order: offset + i,
    })),
  )
}

export async function updatePhotoMeta(
  id: number,
  meta: { caption?: string; location?: string },
) {
  await db
    .update(photos)
    .set({
      caption: meta.caption?.trim() || null,
      location: meta.location?.trim() || null,
    })
    .where(eq(photos.id, id))
}

export async function deletePhoto(id: number) {
  await db.delete(photos).where(eq(photos.id, id))
}

/* ---- 媒体库 ---- */

export async function createMediaRecord(values: {
  url: string
  key: string
  filename: string
  mimeType: string
  size: number
  width: number | null
  height: number | null
}) {
  await db.insert(media).values(values)
}

export async function getMediaRecord(id: number) {
  const [row] = await db.select().from(media).where(eq(media.id, id)).limit(1)
  return row ?? null
}

export async function deleteMediaRecord(id: number) {
  await db.delete(media).where(eq(media.id, id))
}

/* ---- 用户 ---- */

export async function getUserById(id: number) {
  const [target] = await db.select().from(users).where(eq(users.id, id)).limit(1)
  return target ?? null
}

/** 返回更新后的 { id, name }，没命中返回 null */
export async function renameUser(id: number, name: string) {
  const [updated] = await db
    .update(users)
    .set({ name })
    .where(eq(users.id, id))
    .returning({ id: users.id, name: users.name })
  return updated ?? null
}

export async function deleteUser(id: number) {
  /*
   * comments.userId 是 onDelete: 'set null'，所以删用户不会带走评论。
   * 但评论里的 authorName/authorEmail 是当时的快照，保留它们，
   * 前台看起来就是一条正常的游客评论 —— 比让整条评论消失更合理。
   */
  await db.update(comments).set({ userId: null }).where(eq(comments.userId, id))
  // sessions 是 onDelete: 'cascade'，删用户会连带删掉他的会话记录，
  // 手里的 token 立刻失效，不需要额外吊销。
  await db.delete(users).where(eq(users.id, id))
}
