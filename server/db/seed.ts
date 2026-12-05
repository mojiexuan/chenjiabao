import 'dotenv/config'

import { drizzle } from 'drizzle-orm/node-postgres'
import pg from 'pg'

import { databaseUrl } from '../utils/env'
import * as schema from './schema'
import { categories, socialLinks, users } from './schema'

// pg 是 CJS 包，ESM 下只能默认导入再取属性
const pool = new pg.Pool({ connectionString: databaseUrl() })
const db = drizzle(pool, { schema })

/**
 * 只灌初始内容数据。
 * 管理员不在这里创建 —— 第一个用邮箱验证码登录的人自动成为超管。
 */
async function main() {
  const existingCats = await db.select({ id: categories.id }).from(categories).limit(1)
  if (existingCats.length) {
    console.log('· 已有分类，跳过')
  } else {
    await db.insert(categories).values([
      { name: '技术', slug: 'tech', color: '#D97757', order: 1, description: '代码、工具和踩过的坑' },
      { name: '随笔', slug: 'notes', color: '#CC785C', order: 2, description: '一些零散的想法' },
      { name: '影像', slug: 'photography', color: '#D4A27F', order: 3, description: '拍照和剪片的记录' },
    ])
    console.log('✔ 已创建 3 个默认分类')
  }

  const existingSocials = await db.select({ id: socialLinks.id }).from(socialLinks).limit(1)
  if (existingSocials.length) {
    console.log('· 已有社交账号，跳过')
  } else {
    await db.insert(socialLinks).values([
      { platform: 'github', label: 'GitHub', url: 'https://github.com', icon: 'github', order: 1 },
      {
        platform: 'email',
        label: '给我写信',
        url: 'mailto:hello@example.com',
        icon: 'mail',
        order: 2,
      },
    ])
    console.log('✔ 已创建 2 个示例社交账号（真实地址请在后台 /admin/socials 配置）')
  }

  const [existingUser] = await db.select({ id: users.id, email: users.email }).from(users).limit(1)
  if (existingUser) {
    console.log(`\n· 系统内已有用户，超管是 ${existingUser.email}`)
  } else {
    console.log('\n下一步：打开 /login，用你的邮箱获取验证码登录。')
    console.log('第一个登录成功的邮箱会自动成为超级管理员。')
  }
}

main()
  .catch((err) => {
    console.error('✖ 种子数据失败:', err.message)
    process.exitCode = 1
  })
  .finally(() => pool.end())
