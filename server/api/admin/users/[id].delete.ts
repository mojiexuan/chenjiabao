import { deleteUserAccount } from '~~/server/modules/users/users.service'

export default defineEventHandler(async (event) => {
  const admin = requireAdmin(event)

  const id = requireIdParam(event, 'id')

  const outcome = await deleteUserAccount(admin.id, id)

  if (outcome === 'self') {
    throw createError({ statusCode: 400, statusMessage: '不能删除当前登录的账号' })
  }
  if (outcome === 'not-found') {
    throw createError({ statusCode: 404, statusMessage: '用户不存在' })
  }
  /*
   * 超管不给删。数据库有部分唯一索引保证只存在一个超管，
   * 但索引管的是「不能有两个」，管不了「不能删掉最后一个」——
   * 删完站点就再也没人能进后台了，只能手动改库。所以这层必须在。
   */
  if (outcome === 'super-admin') {
    throw createError({ statusCode: 403, statusMessage: '不能删除超级管理员' })
  }

  return { ok: true }
})
