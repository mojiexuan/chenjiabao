import { relations } from 'drizzle-orm'

import { albums, photos } from './album'
import { comments } from './comment'
import { posts, postCovers, postsToTags } from './post'
import { categories, tags } from './taxonomy'

export const postsRelations = relations(posts, ({ one, many }) => ({
  category: one(categories, {
    fields: [posts.categoryId],
    references: [categories.id],
  }),
  postsToTags: many(postsToTags),
  comments: many(comments),
  covers: many(postCovers),
}))

export const postCoversRelations = relations(postCovers, ({ one }) => ({
  post: one(posts, { fields: [postCovers.postId], references: [posts.id] }),
}))

export const categoriesRelations = relations(categories, ({ many }) => ({
  posts: many(posts),
}))

export const tagsRelations = relations(tags, ({ many }) => ({
  postsToTags: many(postsToTags),
}))

export const postsToTagsRelations = relations(postsToTags, ({ one }) => ({
  post: one(posts, { fields: [postsToTags.postId], references: [posts.id] }),
  tag: one(tags, { fields: [postsToTags.tagId], references: [tags.id] }),
}))

export const commentsRelations = relations(comments, ({ one, many }) => ({
  post: one(posts, { fields: [comments.postId], references: [posts.id] }),
  parent: one(comments, {
    fields: [comments.parentId],
    references: [comments.id],
    relationName: 'commentReplies',
  }),
  replies: many(comments, { relationName: 'commentReplies' }),
}))

export const albumsRelations = relations(albums, ({ many }) => ({
  photos: many(photos),
}))

export const photosRelations = relations(photos, ({ one }) => ({
  album: one(albums, { fields: [photos.albumId], references: [albums.id] }),
}))
